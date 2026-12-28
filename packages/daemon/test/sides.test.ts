// @module-tag user-visible
import { execFileSync, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { PassThrough } from "node:stream";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { NODE_MIN, TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type PushPayload, type ServerMessage } from "@claude-ui/protocol";
import { runGit } from "../src/git-runner.ts";
import { SideGone } from "../src/wsl-git.ts";
import { createProjects } from "../src/projects.ts";
import { createSettings, DEFAULTS } from "../src/settings.ts";
import { ROUTES } from "../src/side-routes.ts";
import { createDaemon } from "../src/server.ts";
import { checkMessage, checkScript, createRouter, createSides, dockerExecArgs, dockerSide, parseDistros, runSide, setupMessage, setupScript, wslArgs, wslSide, type SavedSide, type SideProcess } from "../src/sides.ts";
import { fakeQuery } from "./fake-query.ts";

const dir = (p: string) => realpathSync(mkdtempSync(join(tmpdir(), p)));
const webRoot = dir("web-");
writeFileSync(join(webRoot, "index.html"), "<h1>app</h1>");
const winRoot = dir("win-");
const wslRoot = dir("wsl-");
const sideSession = "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6";
const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";

/** A side daemon in this process, wired like the attach server of a Hub (`claude-ui side --attach`). */
function inProcessSide(root = wslRoot, session = sideSession, onDaemon?: (d: ReturnType<typeof createDaemon>) => void, query: unknown = fakeQuery): SideProcess {
  const side = createDaemon({
    openExternal: sideOpen,
    webRoot,
    token: "",
    roots: [root],
    appSettings: createSettings(),
    query: query as never,
    projects: createProjects(),
    history: {
      listSessions: (async () => [session, ...Object.keys(sideMessages)].map((id) => ({ sessionId: id, cwd: root, summary: "side work", lastModified: 1000 }))) as never,
      getSessionInfo: (async (id: string) => (id === session || id in sideMessages ? { sessionId: id, cwd: root } : undefined)) as never,
      getSessionMessages: (async (id: string) => sideMessages[id] ?? []) as never,
    },
  });
  onDaemon?.(side);
  const stdin = new PassThrough();
  stdin.on("data", (d) => void sideFrames.push(String(d)));
  const stdout = new PassThrough();
  const exit = new EventEmitter();
  const host = runSide({ ready: { schema: [1, 1], version: "1.0.0", startedBy: "attach" }, input: stdin, output: stdout, accept: side.accept, onEnd: () => exit.emit("exit", 0) });
  sidePush = host.push;
  return { stdin, stdout, stderr: new PassThrough(), kill: () => stdin.end(), on: (e, l) => exit.on(e, l) };
}
let sidePush: (p: PushPayload) => void = () => {};
/** Extra sessions of the side by id, with their transcript (GH-336 artifact parts). */
const sideMessages: Record<string, unknown[]> = {};
const artifactSession = "6e2f3a4b-5c6d-4e7f-8a81-92b3c4d5e6f7";
/** The side daemon's fs.openExternal option (a WSL daemon: `winPath` set); `run` records the commands. */
const sideRun = vi.fn(async (_c: { cmd: string; args: string[] }) => {});
const sideOpen = { run: sideRun, editors: () => new Map(), winPath: async (p: string) => "\\\\wsl.localhost\\Ubuntu" + p.replaceAll("/", "\\") };
/** What the hub wrote to the side's stdin. */
const sideFrames: string[] = [];

/** A side whose start script stops at a missing prerequisite. */
function failingSide(code: string): SideProcess {
  const stdout = new PassThrough();
  const exit = new EventEmitter();
  setTimeout(() => (stdout.write(`Welcome to Ubuntu\nCLAUDE_UI_SETUP ${code} v20.1.0\n`), setTimeout(() => exit.emit("exit", 3), 10)), 10);
  return { stdin: new PassThrough(), stdout, stderr: new PassThrough(), kill: () => {}, on: (e, l) => exit.on(e, l) };
}

const hasSh = spawnSync("sh", ["-c", "true"]).status === 0;

const pushes: PushPayload[] = [];
let saved: SavedSide[] = [];
const sides = createSides({
  targets: [wslSide("Ubuntu"), wslSide("Old")],
  spawn: (id) => (id === "wsl:Ubuntu" ? inProcessSide() : failingSide("node_old")),
  onPush: (p) => pushes.push(p),
  save: (x) => (saved = x),
  posixLocal: true,
});
const hub = createDaemon({ webRoot, token, roots: [winRoot], query: fakeQuery as never, projects: createProjects(), history: { listSessions: (async () => []) as never, getSessionInfo: (async () => undefined) as never, getSessionMessages: (async () => []) as never }, sides });
await new Promise<void>((r) => hub.listen(0, "127.0.0.1", r));
const { port } = hub.address() as AddressInfo;
afterAll(() => void (hub.close(), sides.close()));

const get = (url: string, headers: Record<string, string> = {}, method = "GET") =>
  new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }>((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port, path: url, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (d) => chunks.push(d));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });

async function client(p = port, host?: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${p}/ws`, [WS_PROTOCOL, TOKEN_PROTOCOL_PREFIX + token], host ? { origin: `https://${host}`, headers: { host } } : { origin: `http://127.0.0.1:${p}` });
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once("open", r));
  const waitFor = (pred: (m: ServerMessage) => boolean) =>
    new Promise<ServerMessage>((resolve) => {
      const t = setInterval(() => {
        const m = inbox.find(pred);
        if (m) clearInterval(t), resolve(m);
      }, 5);
    });
  const request = async (msg: object): Promise<any> => {
    const reqId = Math.random().toString(36);
    ws.send(JSON.stringify({ ...msg, reqId }));
    return waitFor((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId);
  };
  return { ws, inbox, waitFor, request };
}

describe("sides", () => {
  it("parses wsl.exe -l -q (UTF-16LE) without Docker Desktop's distros", () => {
    expect(parseDistros(Buffer.from("Ubuntu\r\ndocker-desktop\r\nrancher-desktop-data\r\nDebian\r\n\r\n", "utf16le"))).toEqual(["Ubuntu", "Debian"]);
    expect(parseDistros(Buffer.from("Ubuntu\n"))).toEqual(["Ubuntu"]);
  });

  it("passes the setup script to wsl.exe without quotes or newlines on the command line", () => {
    const args = wslArgs("Ubuntu", setupScript("C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\claude-code-ui", "1.2.3-1700000000000"));
    expect(args.slice(0, 5)).toEqual(["-d", "Ubuntu", "--exec", "bash", "-lic"]);
    expect(args[5]).not.toMatch(/["\n]/);
    const script = Buffer.from(/echo (\S+) \|/.exec(args[5]!)![1]!, "base64").toString();
    expect(script).toContain("wslpath -u 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\claude-code-ui'");
    expect(script).toContain('dir="$root/1.2.3-1700000000000"');
    expect(script).toContain('exec "${n:-node}" "$cli" side --attach --start');
  });

  it("the setup script installs into a temp folder, checks it, and only then moves it over the old install", () => {
    for (const kind of ["wsl", "docker"] as const) {
      const s = setupScript(kind === "docker" ? "/tmp/a.tgz" : "C:\\p", "1.2.3-1", kind);
      const at = (part: string) => { const i = s.indexOf(part); expect(i, part).toBeGreaterThan(-1); return i; };
      const order = [at('npm install --prefix "$new"'), at('[ -f "$new/node_modules/claude-code-ui/dist/cli.js" ]'), at('sdk "$new"'), at('node "$new/node_modules/claude-code-ui/dist/cli.js" --version'), at('mv "$dir" "$old"'), at('mv "$new" "$dir"')];
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(s).not.toContain('npm install --prefix "$dir"');
      expect(s).not.toMatch(/rm -rf "\$dir"; mkdir/);
      expect(s).toContain("install_failed");
      expect(s.split("\n").some((l) => /^ *\[ -e "\$dir" \]|if \[ -e "\$dir" \]/.test(l))).toBe(true);
    }
  });

  it("the docker setup script runs in plain sh: the tarball, no wslpath, roots from the working dir", () => {
    const s = setupScript("/tmp/claude-ui-side-0.2.0-1.tgz", "0.2.0-1", "docker");
    for (const part of ["src='/tmp/claude-ui-side-0.2.0-1.tgz'", 'CLAUDE_UI_ROOTS="$HOME:$PWD"', "say build_tools_missing", 'exec "${n:-node}" "$cli" side --attach --start', 'rm -f "$src"']) expect(s).toContain(part);
    expect(s).not.toContain("not_logged_in");
    for (const part of ["wslpath", "<(", "[[", "--install-links", "-exec"]) expect(s).not.toContain(part);
    expect(dockerExecArgs("dev", s)).toEqual(["exec", "-i", "dev", "sh", "-c", s]);
    if (hasSh) expect(spawnSync("sh", ["-n", "-c", s]).status).toBe(0);
  });

  // npm skips an optional dependency it could not fetch: a side without the SDK's Linux binary lists no models (no auto mode) and runs no prompt.
  describe.skipIf(!hasSh || process.platform === "win32")("the setup script and the SDK's Linux binary", () => {
    const key = "0.4.1-1";
    /** Runs the docker setup script with a fake npm (writes the package; the SDK binary only when `native`); the npm calls and the output. */
    function setup({ installed, native, fail, seed, broken }: { installed?: "complete" | "no-binary"; native: boolean; fail?: boolean; broken?: boolean; seed?: string[] }) {
      const home = dir("side-home-");
      const bin = dir("side-bin-");
      const log = join(home, "npm.log");
      const pkg = (prefix: string, withBinary: boolean) => {
        mkdirSync(join(prefix, "node_modules/claude-code-ui/dist"), { recursive: true });
        writeFileSync(join(prefix, "node_modules/claude-code-ui/dist/cli.js"), 'console.log("side started")');
        if (withBinary) mkdirSync(join(prefix, "node_modules/@anthropic-ai/claude-agent-sdk-linux-x64"), { recursive: true });
      };
      const sideDir = join(home, ".local/share/claude-ui/side", key);
      if (installed) pkg(sideDir, installed === "complete");
      const root = join(home, ".local/share/claude-ui/side");
      for (const s of seed ?? []) pkg(join(root, s), true);
      for (const tool of ["make", "python3", "g++"]) writeFileSync(join(bin, tool), "#!/bin/sh\n", { mode: 0o755 });
      // Like npm: an existing node_modules without the optional dependency does not get it.
      const writeBinary = native ? '[ "$fresh" = 1 ] && mkdir -p "$p/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64"' : "";
      const failNow = fail ? '\necho "npm ERR! network request failed" >&2\nexit 1' : "";
      const cliSource = broken ? "process.exit(1)" : 'console.log("side started")';
      const npm = `#!/bin/sh\nwhile [ "$1" != --prefix ]; do shift; done; p=$2\necho "$p" >> '${log}'\nfresh=1; [ -d "$p/node_modules" ] && fresh=0\nmkdir -p "$p/node_modules/claude-code-ui/dist"\n${fail ? 'echo partial > "$p/node_modules/partial"' : `echo '${cliSource}' > "$p/node_modules/claude-code-ui/dist/cli.js"`}${failNow}\n${writeBinary}\n`;
      writeFileSync(join(bin, "npm"), npm, { mode: 0o755 });
      // The host node is no "linux" node on macOS: a node that passes the usable_node rule and runs the rest on the host's.
      writeFileSync(join(bin, "node"), `#!/bin/sh\ncase "$1" in -e) echo claude-ui-node-ok;; -p) case "$2" in *execPath*) echo "$0";; *) exec '${process.execPath}' "$@";; esac;; *) exec '${process.execPath}' "$@";; esac\n`, { mode: 0o755 });
      const tgz = join(home, "side.tgz");
      writeFileSync(tgz, "");
      const r = spawnSync("sh", ["-c", setupScript(tgz, key, "docker")], { cwd: home, encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH}`, HOME: home, ANTHROPIC_API_KEY: "test" } });
      const prefixes = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [];
      const entries = existsSync(root) ? readdirSync(root).sort() : [];
      return { status: r.status, out: r.stdout, npmCalls: prefixes.length, prefixes, entries, root, sideDir };
    }
    const cliOf = (d: string) => join(d, "node_modules/claude-code-ui/dist/cli.js");
    const binOf = (d: string) => join(d, "node_modules/@anthropic-ai/claude-agent-sdk-linux-x64");

    it("installs into a temp folder, then swaps it in over an install without the binary, then starts", () => {
      const r = setup({ installed: "no-binary", native: true });
      expect(r.npmCalls).toBe(1);
      expect(r.prefixes[0]).not.toBe(r.sideDir);
      expect(r.prefixes[0]).toMatch(/\.new-\d+$/);
      expect(r.out).toContain("side started");
      expect(existsSync(binOf(r.sideDir))).toBe(true);
      expect(r.entries).toEqual([key]);
    });

    it.each([
      ["npm leaves the binary out of a first install", { native: false }, /Claude Agent SDK/, false],
      ["npm fails", { installed: "no-binary", native: true, fail: true }, /npm ERR! network/, true],
      ["npm leaves the binary out again", { installed: "no-binary", native: false }, /Claude Agent SDK/, true],
      ["the new install does not run", { installed: "no-binary", native: true, broken: true }, /does not start/, true],
    ] as const)("install_failed when %s: the old install, if any, stays", (_n, opts, msg, hadOld) => {
      const r = setup({ ...opts });
      expect(r.status).toBe(3);
      expect(r.out).toMatch(new RegExp(`^CLAUDE_UI_SETUP install_failed .*${msg.source}`, "m"));
      expect(r.out).not.toContain("side started");
      if (hadOld) {
        expect(existsSync(cliOf(r.sideDir))).toBe(true);
        expect(existsSync(binOf(r.sideDir))).toBe(false);
        expect(r.entries).toEqual([key]);
      } else {
        expect(existsSync(r.sideDir)).toBe(false);
        expect(r.entries).toEqual([]);
      }
    });

    it("a failed install leaves earlier versions alone; a successful one removes them", () => {
      const failed = setup({ installed: "no-binary", native: true, fail: true, seed: ["0.4.0-1"] });
      expect(failed.entries).toEqual(["0.4.0-1", key]);
      expect(existsSync(cliOf(join(failed.root, "0.4.0-1")))).toBe(true);
      const ok = setup({ installed: "no-binary", native: true, seed: ["0.4.0-1"] });
      expect(ok.entries).toEqual([key]);
    });

    it("sweeps the leftovers of a killed run after a successful install", () => {
      const r = setup({ installed: "no-binary", native: true, seed: [".new-123", ".old-456"] });
      expect(r.out).toContain("side started");
      expect(r.entries).toEqual([key]);
    });

    it("starts a complete install without npm", { tags: ["regression"] }, () => {
      const r = setup({ installed: "complete", native: true });
      expect(r.npmCalls).toBe(0);
      expect(r.out).toContain("side started");
    });
  });

  // node-gyp downloads the Node headers unless npm_config_nodedir names a folder with include/node (GH-260).
  describe.skipIf(!hasSh || process.platform === "win32")("the setup script and npm_config_nodedir", () => {
    const FAKE = "22.99.1";
    /** Runs the docker setup script with a fake node (prints FAKE) and a fake npm that records npm_config_nodedir; `headers`: node.h and node_version.h under <prefix>/include/node. */
    function run({ headers, version = FAKE, env = {}, symlinked, nodeH = true }: { headers?: "prefix" | "none"; version?: string; env?: Record<string, string>; symlinked?: boolean; nodeH?: boolean }) {
      const home = dir("nd-home-");
      const prefix = dir("nd-prefix-");
      const bin = join(prefix, "bin");
      mkdirSync(bin, { recursive: true });
      const tools = dir("nd-tools-");
      for (const tool of ["make", "python3", "g++"]) writeFileSync(join(tools, tool), "#!/bin/sh\n", { mode: 0o755 });
      const [maj, min, pat] = version.split(".");
      if (headers === "prefix") {
        mkdirSync(join(prefix, "include/node"), { recursive: true });
        if (nodeH) writeFileSync(join(prefix, "include/node/node.h"), "");
        writeFileSync(join(prefix, "include/node/node_version.h"), `#define NODE_MAJOR_VERSION ${maj}\n#define NODE_MINOR_VERSION ${min}\n#define NODE_PATCH_VERSION ${pat}\n`);
      }
      writeFileSync(join(bin, "node"), `#!/bin/sh\ncase "$1" in -v) echo v${FAKE};; -e) echo claude-ui-node-ok;; -p) case "$2" in *split*) echo 22;; *execPath*) echo "$(dirname "$(readlink -f "$0")")/node";; *) echo ${FAKE};; esac;; *) exec '${process.execPath}' "$@";; esac\n`, { mode: 0o755 });
      // symlinked: node reaches PATH through a link in a folder without headers (Volta, asdf, /usr/bin/node -> /opt/node/bin/node)
      let nodeBin = bin;
      if (symlinked) {
        const link = dir("nd-link-");
        mkdirSync(join(link, "bin"));
        symlinkSync(join(bin, "node"), join(link, "bin/node"));
        nodeBin = join(link, "bin");
      }
      const log = join(home, "nodedir.log");
      writeFileSync(join(tools, "npm"), `#!/bin/sh\nwhile [ "$1" != --prefix ]; do shift; done; p=$2\necho "\${npm_config_nodedir-unset}" >> '${log}'\nmkdir -p "$p/node_modules/claude-code-ui/dist" "$p/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64"\necho 'console.log("side started nodedir=" + process.env.npm_config_nodedir)' > "$p/node_modules/claude-code-ui/dist/cli.js"\n`, { mode: 0o755 });
      const tgz = join(home, "side.tgz");
      writeFileSync(tgz, "");
      const r = spawnSync("sh", ["-c", setupScript(tgz, "0.5.0-1", "docker")], { cwd: home, encoding: "utf8", env: { PATH: `${nodeBin}:${tools}:${process.env.PATH}`, HOME: home, ANTHROPIC_API_KEY: "test", ...env } });
      return { out: r.stdout, nodedir: readFileSync(log, "utf8").trim(), prefix };
    }

    it.each([
      ["the header is missing", { headers: "none" }],
      ["the headers are another version than the node", { headers: "prefix", version: "22.98.0" }],
      ["node_version.h exists but node.h is missing", { headers: "prefix", nodeH: false }],
    ] as const)("does not set npm_config_nodedir when %s", (_n, opts) => {
      const r = run({ ...opts });
      expect(r.out).toContain("side started");
      expect(r.nodedir).toBe("unset");
    });
    it("finds the headers of the real node when node on PATH is a symlink (process.execPath)", () => {
      const r = run({ headers: "prefix", symlinked: true });
      expect(r.nodedir).toBe(r.prefix);
    });
    it("the started side process does not get npm_config_nodedir", () => {
      const r = run({ headers: "prefix" });
      expect(r.nodedir).toBe(r.prefix);
      expect(r.out).toContain("side started nodedir=undefined");
    });
    it("keeps an npm_config_nodedir the environment already has", () => {
      expect(run({ headers: "prefix", env: { npm_config_nodedir: "/custom" } }).nodedir).toBe("/custom");
    });
  });

  it("a found Node.js that does not start claude-ui: the hub starts again once with the pinned one, with the reason as a note; no error", async () => {
    const calls: { pinned?: boolean }[] = [];
    const notes: (string | undefined)[] = [];
    let list: () => { nodeNote?: string; state: string }[] = () => [];
    const spawn = vi.fn(async (_id: string, o: { pinned?: boolean }) => {
      calls.push({ pinned: o.pinned });
      notes.push(list().find((x) => x.state === "starting")?.nodeNote);
      return o.pinned ? inProcessSide() : failingSide("node_unusable");
    });
    const two = createSides({ targets: [wslSide("Ubuntu")], spawn: spawn as never, posixLocal: true });
    list = () => two.list() as never;
    await two.start("wsl:Ubuntu");
    expect(calls).toEqual([{ pinned: undefined }, { pinned: true }]);
    expect(notes[1]).toMatch(/did not start claude-ui/);
    expect(two.list().find((x) => x.id === "wsl:Ubuntu")).toMatchObject({ state: "ready" });
    // The pinned start fails too: an error, no third try.
    spawn.mockClear();
    const three = createSides({ targets: [wslSide("Ubuntu")], spawn: (async () => failingSide("node_unusable")) as never, posixLocal: true });
    await expect(three.start("wsl:Ubuntu")).rejects.toThrow();
  });

  it("the minimum Node.js comes from engines.node: messages carry it, no script hard-codes a version", () => {
    for (const m of [setupMessage("node_missing", "", "X"), setupMessage("node_old", "v18", "X", true), checkMessage("node_missing", "X"), checkMessage("node_old", "X", { docker: true, detail: "v18" })]) expect(m).toContain(NODE_MIN);
    for (const s of [setupScript("/s", "k", "docker"), setupScript("C:\\p", "k", "wsl"), checkScript("k", "docker"), checkScript("k", "wsl", "C:\\p")]) expect(s).not.toMatch(/-ge 22|>= ?22/);
    expect(setupMessage("node_changed", "", "X")).toMatch(/changed while it started/);
    // Summary on the first line, the tool output after it: the sidebar shows the summary and hides the rest behind Details.
    expect(setupMessage("install_failed", "npm ERR! 403 Forbidden", "SSH: box", "host").split("\n")).toEqual(["Installing claude-ui in SSH: box failed. Check its network and npm, then retry.", "npm ERR! 403 Forbidden"]);
    expect(setupMessage("install_failed", "", "SSH: box", "host")).not.toContain("\n");
  });

  it("setup errors in a container name the container's next step", () => {
    expect(setupMessage("node_missing", "", "Docker: dev", true)).toBe("Node.js 22 or newer is not installed in Docker: dev. Use an image with Node.js 22+ (e.g. node:22) or install it in the container, then retry.");
    expect(setupMessage("build_tools_missing", "", "WSL: Ubuntu")).toBe("WSL: Ubuntu needs make, python3 and g++ to build the terminal support (node-pty). Install them there (Debian/Ubuntu: apt-get install -y make python3 g++; Alpine: apk add make python3 g++), then retry.");
  });

  it.skipIf(process.platform === "win32")("lists every side; a side's projects and sessions join the list once it is started", async () => {
    const c = await client();
    const before = await c.request({ type: "session.list" });
    expect(before.result.sides).toEqual([
      { id: "local", label: "Windows", state: "ready" },
      { id: "wsl:Ubuntu", label: "WSL: Ubuntu", state: "off" },
      { id: "wsl:Old", label: "WSL: Old", state: "off" },
    ]);
    expect(before.result.sessions).toEqual([]);

    expect(await c.request({ type: "side.start", side: "wsl:Ubuntu" })).toMatchObject({ type: "reply" });
    expect(saved.map((x) => x.id)).toEqual(["wsl:Ubuntu"]);
    // The side's folders, from the picker's side chooser.
    expect((await c.request({ type: "fs.list", side: "wsl:Ubuntu" })).result.entries).toEqual([{ name: wslRoot, path: wslRoot, isDir: true }]);
    expect((await c.request({ type: "fs.list" })).result.entries).toEqual([{ name: winRoot, path: winRoot, isDir: true }]);
    expect(await c.request({ type: "project.open", cwd: wslRoot, side: "wsl:Ubuntu" })).toMatchObject({ result: { cwd: wslRoot } });

    const after = await c.request({ type: "session.list" });
    expect(after.result.projects).toEqual([wslRoot]);
    expect(after.result.sessions).toMatchObject([{ id: sideSession, cwd: wslRoot, title: "side work" }]);
    expect(after.result.cwdSides).toEqual({ [wslRoot]: "wsl:Ubuntu" });
    expect(after.result.sides[1]).toEqual({ id: "wsl:Ubuntu", label: "WSL: Ubuntu", state: "ready", autoStart: true });
    c.ws.close();
  });

  it.skipIf(process.platform === "win32")("a clone on a side streams its progress before the reply and the new folder belongs to that side", async () => {
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    const seed = join(wslRoot, "clone-seed");
    mkdirSync(seed);
    const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd, stdio: "ignore" });
    git(seed, "init", "-q", "-b", "main");
    writeFileSync(join(seed, "a.txt"), "a");
    git(seed, "add", ".");
    git(seed, "commit", "-q", "-m", "one");
    const reqId = "clone-1";
    c.ws.send(JSON.stringify({ type: "project.clone", reqId, side: "wsl:Ubuntu", path: wslRoot, url: seed, name: "cloned", id: "k1" }));
    const reply = await c.waitFor((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId);
    expect(reply).toMatchObject({ type: "reply", result: { cwd: join(wslRoot, "cloned") } });
    const at = (m: ServerMessage) => c.inbox.indexOf(m);
    const progress = c.inbox.filter((m) => m.type === "project.clone.progress" && m.reqId === reqId);
    expect(progress.length).toBeGreaterThan(0);
    expect(at(progress[0]!)).toBeLessThan(at(reply));
    expect((await c.request({ type: "session.list" })).result.cwdSides[join(wslRoot, "cloned")]).toBe("wsl:Ubuntu");
    // The side daemon is shared with the next tests: the project goes again.
    await c.request({ type: "project.remove", side: "wsl:Ubuntu", cwd: join(wslRoot, "cloned") });
    c.ws.close();
  });

  it.skipIf(process.platform === "win32")("a transfer primitive with side goes to that side (GH-555)", async () => {
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    const f = join(wslRoot, "chunk.bin");
    expect(await c.request({ type: "fs.writeChunk", side: "wsl:Ubuntu", path: f, offset: 0, data: Buffer.from("hi").toString("base64") })).toMatchObject({ type: "reply", result: { size: 2 } });
    expect(readFileSync(f, "utf8")).toBe("hi");
    // The same path on the local daemon is outside its roots.
    expect(await c.request({ type: "fs.writeChunk", side: "local", path: join(wslRoot, "other.bin"), offset: 0, data: "" })).toMatchObject({ type: "error", code: "path_not_allowed" });
    c.ws.close();
  });

  it.skipIf(process.platform === "win32")("merges a side project's origin into the list without its credentials; a project without origin has no entry", async () => {
    // A folder of its own: the shared side root stays no git repository for the other tests.
    const repo = join(wslRoot, "origin-repo");
    mkdirSync(repo);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "ignore" });
    try {
      git("init", "-q", "-b", "main");
      git("remote", "add", "origin", "https://bob:tok3n-value@example.com/acme/repo.git");
      const c = await client();
      await c.request({ type: "side.start", side: "wsl:Ubuntu" });
      await c.request({ type: "project.open", cwd: repo, side: "wsl:Ubuntu" });
      const list = await c.request({ type: "session.list" });
      expect(list.result.origins).toEqual({ [repo]: "example.com/acme/repo" });
      expect(JSON.stringify(list)).not.toContain("tok3n-value");
      git("remote", "remove", "origin");
      const without = await c.request({ type: "session.list" });
      expect(without).toMatchObject({ type: "reply" });
      expect(without.result.origins ?? {}).toEqual({});
      c.ws.close();
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  // Routes by the path's form: a real WSL path is POSIX, while this test stands in for it with a native temp dir, which on a Windows host is a Windows path and so (correctly) local.
  // The in-process side needs that same path on the real filesystem, so these cannot run on Windows; they run on Linux and macOS.
  it.skipIf(process.platform === "win32")("routes a side project's sessions to the side: create, subscribe, prompt, events", { tags: ["regression"] }, async () => {
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "session.list" });
    const created = await c.request({ type: "session.create", cwd: wslRoot });
    const id = created.result.session.id;
    expect(created.result.session.cwd).toBe(wslRoot);
    await c.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    expect(await c.request({ type: "session.prompt", sessionId: id, text: "hi" })).toMatchObject({ type: "reply" });
    await c.waitFor((m) => m.type === "event" && m.sessionId === id && m.part.type === "turn_result");
    // A local project stays local.
    const local = await c.request({ type: "session.create", cwd: winRoot });
    expect(local.result.session.cwd).toBe(winRoot);
    // The side's own sessions are listed; the local one is not a side session.
    const list = await c.request({ type: "session.list" });
    expect(list.result.cwdSides[winRoot]).toBeUndefined();
    c.ws.close();
  });

  it("finds a side session by ID on a link before the list, and forwards the side's pushes", async () => {
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    sides.sessionSide.delete(sideSession);
    expect(await c.request({ type: "session.subscribe", sessionId: sideSession, sinceSeq: 0 })).toMatchObject({ result: { session: { id: sideSession, cwd: wslRoot } } });
    // The hub finds the session by asking the side for its IDs: no side frame names the ID before that (GH-328).
    const at = (re: RegExp) => sideFrames.findIndex((f) => re.test(f));
    expect(at(/"type":"session\.ids"/)).toBeGreaterThanOrEqual(0);
    expect(at(new RegExp(sideSession))).toBeGreaterThan(at(/"type":"session\.ids"/));
    sidePush({ sessionId: sideSession, title: "side work", body: "Finished" });
    await expect.poll(() => pushes).toEqual([{ sessionId: sideSession, title: "side work", body: "Finished" }]);
    c.ws.close();
  });

  it("finds a side session of a project that is not added on the side, and adds the project", async () => {
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "project.remove", cwd: wslRoot, side: "wsl:Ubuntu" });
    expect((await c.request({ type: "session.list" })).result.sessions.map((x: { id: string }) => x.id)).not.toContain(sideSession);
    sides.sessionSide.delete(sideSession);
    expect(await c.request({ type: "session.subscribe", sessionId: sideSession, sinceSeq: 0, addProject: true })).toMatchObject({ result: { session: { id: sideSession, cwd: wslRoot } } });
    expect(sides.sessionSide.get(sideSession)).toBe("wsl:Ubuntu");
    c.ws.close();
  });

  it("a side that cannot start says what to do; the error shows in the side list", async () => {
    const c = await client();
    const r = await c.request({ type: "side.start", side: "wsl:Old" });
    expect(r).toMatchObject({ type: "error", code: "side_failed" });
    expect(r.message).toBe("Node.js v20.1.0 in WSL: Old is too old: 22 or newer is needed. Update it there (e.g. nvm install 22), then retry.");
    const list = await c.request({ type: "session.list" });
    expect(list.result.sides[2]).toMatchObject({ id: "wsl:Old", state: "error", message: r.message });
    expect(await c.request({ type: "fs.list", side: "wsl:Old" })).toMatchObject({ type: "error", code: "side_not_ready" });
    c.ws.close();
  });

  it.skipIf(process.platform === "win32")("merges a side project's worktrees into the list and routes their paths to the side", async () => {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: wslRoot, stdio: "ignore" });
    git("init", "-q", "-b", "main");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init");
    git("worktree", "add", "-q", "-b", "feat", join(wslRoot, "wt"));
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    const list = await c.request({ type: "session.list" });
    expect(list.result.worktrees).toEqual({
      [wslRoot]: [
        { path: wslRoot, branch: "main", main: true },
        { path: join(wslRoot, "wt"), branch: "feat", main: false },
      ],
    });
    expect(list.result.cwdSides[join(wslRoot, "wt")]).toBe("wsl:Ubuntu");
    c.ws.close();
  });

  // Routes by the path's form: a real WSL path is POSIX, while this test stands in for it with a native temp dir, which on a Windows host is a Windows path and so (correctly) local.
  // The in-process side needs that same path on the real filesystem, so these cannot run on Windows; they run on Linux and macOS.
  const win32 = process.platform === "win32";
  it.skipIf(win32)("fs.media of a side path: the hub serves the side's bytes at its own /media URL; a local path is served", async () => {
    const big = Buffer.from(Array.from({ length: (1 << 20) + 10 }, (_, i) => i % 251));
    writeFileSync(join(wslRoot, "s.png"), big);
    writeFileSync(join(winRoot, "l.png"), "png");
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "session.list" });
    const r = await c.request({ type: "fs.media", path: join(wslRoot, "s.png") });
    expect(r).toMatchObject({ type: "reply", result: { mime: "image/png", size: 1048586 } });
    expect(r.result.url).toMatch(/^\/media\/[0-9a-f]{32}\/s\.png\?v=/);
    const all = await get(r.result.url);
    expect(all.status).toBe(200);
    expect(all.body.equals(big)).toBe(true);
    expect(all.headers).toMatchObject({ "content-type": "image/png", "x-content-type-options": "nosniff" });
    const rg = await get(r.result.url, { range: "bytes=1048570-1048585" });
    expect(rg.status).toBe(206);
    expect(rg.body.equals(big.subarray(1048570, 1048586))).toBe(true);
    const h = await get(r.result.url, {}, "HEAD");
    expect(h.status).toBe(200);
    expect(h.body.length).toBe(0);
    expect(sideFrames.join("")).toContain('"media.read"');
    const ok = await c.request({ type: "fs.media", path: join(winRoot, "l.png") });
    expect(ok).toMatchObject({ type: "reply", result: { mime: "image/png", size: 3 } });
    c.ws.close();
  });

  it.skipIf(win32)("fs.openExternal of a WSL side path runs explorer.exe in the side with the converted path", async () => {
    writeFileSync(join(wslRoot, "o.txt"), "x");
    sideRun.mockClear();
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "session.list" });
    const file = join(wslRoot, "o.txt");
    expect(await c.request({ type: "fs.openExternal", path: file, cwd: wslRoot, with: "reveal" })).toMatchObject({ type: "reply" });
    expect(sideRun).toHaveBeenCalledWith({ cmd: "explorer.exe", args: ["/select," + (await sideOpen.winPath(file))], ignoreExit: true, show: true });
    expect(await c.request({ type: "fs.openExternal", path: file, cwd: wslRoot, with: "idea" })).toMatchObject({ type: "error", code: "editor_missing" });
    c.ws.close();
  });

  it("session.list keeps the local project order: a just added project without sessions stays above older projects", { tags: ["regression"] }, async () => {
    const s = createSides({ targets: [], discoverMs: 0, discover: async () => [], spawn: () => scriptedSide(() => ({})) });
    await s.refresh();
    const sent: ServerMessage[] = [];
    const list = { sessions: [{ id: "a", cwd: "/old", lastActivity: 5 }, { id: "b", cwd: "/older", lastActivity: 9 }], projects: ["/new", "/old", "/older"], recentProjects: [] };
    const router = createRouter({ sides: s, send: (m) => sent.push(m), local: async () => {}, localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: list }), isLocalSession: async () => false });
    await router.handle({ type: "session.list", reqId: "r" } as never);
    expect((sent[0] as any).result.projects).toEqual(["/new", "/old", "/older"]);
  });

  it("session.list: a saved side that is not ready lists its cached sessions closed and not live, so a page does not follow them", async () => {
    const s = createSides({ targets: [wslSide("Ubuntu")], saved: [{ id: "wsl:Ubuntu" }], discoverMs: 0, discover: async () => [], spawn: () => scriptedSide(() => ({})) });
    await s.refresh();
    s.remember("wsl:Ubuntu", { sessions: [{ id: "y", cwd: "/y", lastActivity: 100, state: "idle" }], projects: ["/y"], recentProjects: [] });
    const sent: ServerMessage[] = [];
    const list = { sessions: [], projects: [], recentProjects: [] };
    const router = createRouter({ sides: s, send: (m) => sent.push(m), local: async () => {}, localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: list }), isLocalSession: async () => false });
    await router.handle({ type: "session.list", reqId: "r" } as never);
    expect((sent.find((m) => m.type === "reply") as any).result.sessions).toEqual([expect.objectContaining({ id: "y", live: false, state: "closed" })]);
  });

  it("session.list: a saved side that is not ready keeps its cached origins, so its project stays in the merged repository group", async () => {
    const s = createSides({ targets: [wslSide("Ubuntu")], saved: [{ id: "wsl:Ubuntu" }], discoverMs: 0, discover: async () => [], spawn: () => scriptedSide(() => ({})) });
    await s.refresh();
    s.remember("wsl:Ubuntu", { sessions: [], projects: ["/y"], recentProjects: [], origins: { "/y": "example.com/acme/repo" } });
    const sent: ServerMessage[] = [];
    const router = createRouter({ sides: s, send: (m) => sent.push(m), local: async () => {}, localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: { sessions: [], projects: [], recentProjects: [], origins: { "/x": "example.com/acme/repo" } } }), isLocalSession: async () => false });
    await router.handle({ type: "session.list", reqId: "r" } as never);
    expect((sent.find((m) => m.type === "reply") as any).result.origins).toEqual({ "/x": "example.com/acme/repo", "/y": "example.com/acme/repo" });
  });

  it("session.list: claiming the sessions of a side list asks the cached local scan, not one transcript lookup per ID", async () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({ id: `side-${i}`, cwd: "/y", lastActivity: i }));
    const s = createSides({ targets: [wslSide("Ubuntu")], discoverMs: 0, discover: async () => [], spawn: () => scriptedSide((m) => (m.type === "session.list" ? { sessions: rows, projects: ["/y"], recentProjects: [] } : {})) });
    await s.refresh();
    await s.start("wsl:Ubuntu");
    const sent: ServerMessage[] = [];
    const lookups: string[] = [];
    const list = { sessions: [{ id: "a", cwd: "/a", lastActivity: 1000 }], projects: ["/a"], recentProjects: [] };
    const router = createRouter({
      sides: s,
      send: (m) => sent.push(m),
      local: async () => {},
      localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: list }),
      isLocalSession: async (id) => (lookups.push(id), false),
      localSessionIds: async () => new Set(["a"]),
    });
    await router.handle({ type: "session.list", reqId: "r" } as never);
    expect((sent.find((m) => m.type === "reply") as any).result.sessions).toHaveLength(51);
    expect(lookups).toEqual([]);
  });

  it("session.list across sides: a side's session-less top project does not rise above local projects", async () => {
    const s = createSides({ targets: [wslSide("Ubuntu")], discoverMs: 0, discover: async () => [], spawn: () => scriptedSide((m) => (m.type === "session.list" ? { sessions: [{ id: "y", cwd: "/y", lastActivity: 100 }], projects: ["/x", "/y"], recentProjects: [] } : {})) });
    await s.refresh();
    await s.start("wsl:Ubuntu");
    const sent: ServerMessage[] = [];
    const list = { sessions: [{ id: "a", cwd: "/a", lastActivity: 1000 }], projects: ["/a"], recentProjects: [] };
    const router = createRouter({ sides: s, send: (m) => sent.push(m), local: async () => {}, localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: list }), isLocalSession: async () => false });
    await router.handle({ type: "session.list", reqId: "r" } as never);
    expect((sent.find((m) => m.type === "reply") as any).result.projects).toEqual(["/a", "/y", "/x"]);
  });

  it("fs.openExternal: custom on a WSL side is side_unsupported, nothing is forwarded (GH-646)", async () => {
    const s = createSides({ targets: [wslSide("Ubuntu")], discoverMs: 0, discover: async () => [], spawn: () => scriptedSide(() => ({})) });
    await s.refresh();
    const sent: ServerMessage[] = [];
    const router = createRouter({ sides: s, send: (m) => sent.push(m), local: async () => {}, localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: {} }), isLocalSession: async () => false });
    await router.handle({ type: "fs.openExternal", path: "/p/a", cwd: "/p", with: "custom", side: "wsl:Ubuntu", reqId: "r" } as never);
    expect(sent[0]).toMatchObject({ type: "error", code: "side_unsupported" });
  });

  // Hub-local data (Claude account, Jira token, launcher, updates) must never reach a Side machine, whatever routing field the message carries.
  const hubTypes = Object.entries(ROUTES).filter(([, r]) => r.by === "hub").map(([t]) => t);
  it.each(hubTypes)("a Hub-only type is answered by the Hub and never forwarded to a Side: %s", async (type) => {
    const frames: { type: string; reqId: string }[] = [];
    const s = createSides({ targets: [wslSide("Ubuntu")], discoverMs: 0, discover: async () => [], spawn: () => scriptedSide((m) => (frames.push(m as never), {})) });
    await s.refresh();
    await s.start("wsl:Ubuntu");
    s.sessionSide.set("side-session", "wsl:Ubuntu");
    s.terminalSide.set("side-terminal", "wsl:Ubuntu");
    s.claimCwd("wsl:Ubuntu", "/side/project");
    const sent: ServerMessage[] = [];
    const local: unknown[] = [];
    const router = createRouter({ sides: s, send: (m) => sent.push(m), local: async (m) => void local.push(m), localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: { settings: DEFAULTS } }), isLocalSession: async () => false });
    // The router's own handlers refuse an unknown side (nothing starts, no ssh config is touched).
    const side = type.startsWith("side.") ? "nope" : "wsl:Ubuntu";
    await router.handle({ type, reqId: "browser", side, sessionId: "side-session", cwd: "/side/project", path: "/side/project/a", terminalId: "side-terminal" } as never);
    expect(frames.filter((f) => f.reqId === "browser")).toEqual([]);
    expect(local.length + sent.filter((m) => "reqId" in m && m.reqId === "browser").length).toBeGreaterThan(0);
  });

  it("fs.openExternal: a WSL side is forwarded for any browser; a Docker side is side_unsupported (GH-1021)", async () => {
    const frames: { type: string }[] = [];
    const s = createSides({ targets: [wslSide("Ubuntu")], discoverMs: 0, discover: async () => [dockerSide("dev")], spawn: () => scriptedSide((m) => (frames.push(m), {})) });
    await s.refresh();
    await s.start("wsl:Ubuntu");
    const run = async (id: string) => {
      const sent: ServerMessage[] = [];
      const router = createRouter({ sides: s, send: (m) => sent.push(m), local: async () => {}, localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: {} }), isLocalSession: async () => false });
      await router.handle({ type: "fs.openExternal", path: "/p/a", cwd: "/p", with: "reveal", side: id, reqId: "r" } as never);
      return sent.find((m) => "reqId" in m && m.reqId === "r") as any;
    };
    expect(await run("docker:dev")).toMatchObject({ code: "side_unsupported" });
    expect(frames.filter((f) => f.type === "fs.openExternal")).toEqual([]);
    await run("wsl:Ubuntu");
    expect(frames.filter((f) => f.type === "fs.openExternal")).toHaveLength(1);
  });

  it.skipIf(win32)("artifact.preview of a side session: the hub serves the page and its supporting files, bytes read from the side (GH-336)", async () => {
    const site = join(wslRoot, "art336");
    mkdirSync(site, { recursive: true });
    const page = Buffer.concat([Buffer.from("<!doctype html><link rel=stylesheet href=style.css><p>"), Buffer.alloc((2 << 20) + 5, 97)]);
    writeFileSync(join(site, "page.html"), page);
    writeFileSync(join(site, "style.css"), "body{color:red}");
    writeFileSync(join(site, "a.png"), "png-bytes");
    writeFileSync(join(site, "x.exe"), "MZ");
    const call = { id: "toolu_p", name: "Artifact", input: { action: "publish", title: "T", file_path: join(site, "page.html"), files: { "style.css": join(site, "style.css"), "a.png": join(site, "a.png"), "x.exe": join(site, "x.exe"), "gone.css": join(site, "gone.css") } } };
    sideMessages[artifactSession] = [
      { type: "user", uuid: "u1", session_id: artifactSession, parent_tool_use_id: null, message: { role: "user", content: "publish" } },
      { type: "assistant", uuid: "a1", session_id: artifactSession, parent_tool_use_id: null, message: { id: "m1", role: "assistant", content: [{ type: "tool_use", ...call }], stop_reason: "tool_use" } },
      { type: "user", uuid: "r1", session_id: artifactSession, parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: "ok" }] } },
    ];
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "session.list" });
    const r = await c.request({ type: "artifact.preview", sessionId: artifactSession, partId: "toolu_p" });
    expect(r, JSON.stringify(r)).toMatchObject({ type: "reply" });
    expect(r.result.url).toMatch(/^\/artifact\/[0-9a-f]{32}\/page\.html\?v=\d/);
    expect(r.result.unavailable?.sort()).toEqual(["gone.css", "x.exe"]);
    expect(r.result).not.toHaveProperty("assets");
    const base = r.result.url.split("/page.html")[0];
    const g = await get(r.result.url, { "sec-fetch-dest": "iframe" });
    expect(g.status).toBe(200);
    expect(g.body.equals(page)).toBe(true);
    expect(String(g.headers["content-security-policy"])).toContain("sandbox allow-scripts");
    expect(String(g.headers["content-security-policy"])).toContain(`http://127.0.0.1:${port}${base}/`);
    const css = await get(`${base}/style.css`, { "sec-fetch-dest": "style", "sec-fetch-site": "cross-site" });
    expect(css.status).toBe(200);
    expect(String(css.headers["content-type"])).toContain("text/css");
    expect(css.body.toString()).toBe("body{color:red}");
    expect((await get(`${base}/x.exe`, { "sec-fetch-dest": "style", "sec-fetch-site": "cross-site" })).status).toBe(404);
    expect(sideFrames.some((f) => f.includes('"preview.read"'))).toBe(true);
    // A page swapped for a symlink after the URL was issued is refused by the side's rules.
    rmSync(join(site, "page.html"));
    symlinkSync(join(site, "style.css"), join(site, "page.html"));
    expect((await get(r.result.url, { "sec-fetch-dest": "iframe" })).status).toBe(404);
    // The nonce dies with the browser connection.
    delete sideMessages[artifactSession];
    c.ws.close();
    await vi.waitFor(async () => expect((await get(`${base}/style.css`, { "sec-fetch-dest": "style", "sec-fetch-site": "cross-site" })).status).toBe(404));
  });

  it.skipIf(win32)("fs.htmlPreview of a side file: the hub serves the page and its files by request path, each read from the side with the side's rules (GH-1020)", async () => {
    const proj = join(wslRoot, "html1020");
    mkdirSync(join(proj, "site", "css"), { recursive: true });
    mkdirSync(join(proj, "img"), { recursive: true });
    const out = dir("out1020-");
    writeFileSync(join(out, "o.css"), "SECRET");
    writeFileSync(join(proj, "site", "index.html"), "<!doctype html><p>side</p>");
    writeFileSync(join(proj, "site", "css", "a.css"), "a{x:1}");
    writeFileSync(join(proj, "img", "x.png"), "png-bytes");
    symlinkSync(join(out, "o.css"), join(proj, "site", "css", "link.css"));
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "session.list" });
    const r = await c.request({ type: "fs.htmlPreview", path: join(proj, "site", "index.html"), cwd: proj });
    expect(r, JSON.stringify(r)).toMatchObject({ type: "reply" });
    expect(r.result.url).toMatch(/^\/artifact\/[0-9a-f]{32}\/site\/index\.html\?v=\d/);
    expect(r.result).not.toHaveProperty("assets");
    expect(r.result).not.toHaveProperty("outside");
    const base = r.result.url.split("/site/index.html")[0];
    const g = await get(r.result.url, { "sec-fetch-dest": "iframe" });
    expect(g.status).toBe(200);
    expect(g.body.toString()).toContain("<p>side</p>");
    expect(String(g.headers["content-security-policy"])).toContain(`http://127.0.0.1:${port}${base}/`);
    const sub = (rest: string) => get(`${base}/${rest}`, { "sec-fetch-dest": "style", "sec-fetch-site": "cross-site" });
    const css = await sub("site/css/a.css");
    expect(css.status).toBe(200);
    expect(String(css.headers["content-type"])).toContain("text/css");
    expect(css.body.toString()).toBe("a{x:1}");
    expect((await sub("img/x.png")).body.toString()).toBe("png-bytes"); // ../img/x.png from the page
    expect((await sub("site/css/link.css")).status).toBe(404); // a link to outside the project
    expect((await sub("site/css/none.css")).status).toBe(404);
    expect(sideFrames.some((f) => f.includes('"preview.read"'))).toBe(true);
    c.ws.close();
  });

  it.skipIf(win32)("preview.read from a browser is refused: only the hub reads a side's preview (GH-336)", async () => {
    const c = await client();
    expect(await c.request({ type: "preview.read", nonce: "0".repeat(32), key: "a.html", offset: 0, length: 0 })).toMatchObject({ type: "error", code: "bad_request" });
    c.ws.close();
  });

  it.skipIf(win32)("fs.media of a side path keeps the side's rules: a symlink out of its roots path_not_allowed, .txt unsupported_type, missing not_found", async () => {
    const outside = join(dir("outside-"), "o.png");
    writeFileSync(outside, "png");
    symlinkSync(outside, join(wslRoot, "out.png"));
    writeFileSync(join(wslRoot, "n.txt"), "x");
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "session.list" });
    expect(await c.request({ type: "fs.media", path: join(wslRoot, "out.png") })).toMatchObject({ type: "error", code: "path_not_allowed" });
    expect(await c.request({ type: "fs.media", path: join(wslRoot, "sub", "..", "..", "x.png") })).toMatchObject({ type: "error" });
    expect(await c.request({ type: "fs.media", path: join(wslRoot, "n.txt") })).toMatchObject({ type: "error", code: "unsupported_type" });
    expect(await c.request({ type: "fs.media", path: join(wslRoot, "none.png") })).toMatchObject({ type: "error", code: "not_found" });
    c.ws.close();
  });

  it.skipIf(win32)("fs.media with cwd and hash of a side project is read in the side", async () => {
    const repo = join(wslRoot, "gitimg");
    mkdirSync(repo, { recursive: true });
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: repo, encoding: "utf8" }).trim();
    git("init", "-q");
    const committed = Buffer.from(Array.from({ length: 200 }, (_, i) => (i * 5) % 256));
    writeFileSync(join(repo, "p.png"), committed);
    git("add", "-A");
    git("commit", "-q", "-m", "one");
    const hash = git("rev-parse", "HEAD");
    writeFileSync(join(repo, "p.png"), "changed");
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "session.list" });
    const r = await c.request({ type: "fs.media", cwd: repo, hash, path: "p.png" });
    expect(r).toMatchObject({ type: "reply", result: { size: 200, mtime: 0 } });
    expect((await get(r.result.url)).body.equals(committed)).toBe(true);
    expect(await c.request({ type: "fs.media", cwd: repo, hash, path: "missing.png" })).toMatchObject({ type: "error", code: "not_found" });
    // `exact` reaches the side: a folder inside the repository is not its top.
    mkdirSync(join(repo, "inner"), { recursive: true });
    expect(await c.request({ type: "fs.media", cwd: join(repo, "inner"), hash, path: "p.png", exact: true })).toMatchObject({ type: "error", code: "not_git" });
    c.ws.close();
  });

  it.skipIf(win32)("a side nonce dies with the browser connection", async () => {
    writeFileSync(join(wslRoot, "d.png"), "png");
    const c = await client();
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "session.list" });
    const { url } = (await c.request({ type: "fs.media", path: join(wslRoot, "d.png") })).result;
    expect((await get(url)).status).toBe(200);
    c.ws.close();
    await vi.waitFor(async () => expect((await get(url)).status).toBe(404));
  });
});

describe.skipIf(process.platform === "win32")("side media failures", () => {
  /** An own hub and side (the shared ones keep running): `tamper` edits the side's stdout text; `muteAfterPieces` stops the side reading after that many data pieces; `die` ends it as a crash would. */
  async function isolated(tamper: (line: string) => string = (l) => l, timeoutMs?: number, muteAfterPieces?: number) {
    let die = () => {};
    const own = createSides({
      targets: [wslSide("Ubuntu")],
      posixLocal: true,
      spawn: () => {
        const p = inProcessSide();
        const out = new PassThrough();
        let rest = "";
        let pieces = 0;
        p.stdout.on("data", (d) => {
          const lines = (rest + String(d)).split("\n");
          rest = lines.pop()!;
          for (const l of lines) {
            out.write(tamper(l) + "\n");
            // The side stops reading after this many data pieces: the next one is never answered.
            if (/"data":"[A-Za-z0-9+/=]+"/.test(l) && ++pieces === muteAfterPieces) (p.stdin as unknown as { pause(): void }).pause();
          }
        });
        const exits: ((code: number | null) => void)[] = [];
        die = () => ((p.stdin as unknown as { pause(): void }).pause(), exits.forEach((l) => l(1)));
        return { ...p, stdout: out, on: (e, l) => (exits.push(l), p.on(e, l)) };
      },
    });
    const h = createDaemon({ webRoot, token, roots: [winRoot], query: fakeQuery as never, projects: createProjects(), history: { listSessions: (async () => []) as never, getSessionInfo: (async () => undefined) as never, getSessionMessages: (async () => []) as never }, sides: own, sideCallTimeoutMs: timeoutMs });
    await new Promise<void>((r) => h.listen(0, "127.0.0.1", r));
    const p = (h.address() as AddressInfo).port;
    const c = await client(p);
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "session.list" });
    const getRaw = (url: string, headers: Record<string, string> = {}, onData?: () => void) =>
      new Promise<{ status: number; body: Buffer; complete: boolean }>((resolve) => {
        const chunks: Buffer[] = [];
        let status = 0;
        let complete = false;
        const done = () => resolve({ status, body: Buffer.concat(chunks), complete });
        const req = httpRequest({ host: "127.0.0.1", port: p, path: url, headers }, (res) => {
          status = res.statusCode!;
          res.on("data", (d) => (chunks.push(d), onData?.()));
          // `complete` is true only when the whole body (content-length) arrived.
          res.on("close", () => ((complete = res.complete), done()));
          res.on("error", () => {});
        });
        req.on("error", done);
        req.end();
      });
    const media = async (name: string, size: number) => {
      const f = join(wslRoot, name);
      const bytes = Buffer.from(Array.from({ length: size }, (_, i) => i % 249));
      writeFileSync(f, bytes);
      return { bytes, reply: await c.request({ type: "fs.media", path: f }) };
    };
    return { media, getRaw, die: () => die(), close: () => (c.ws.close(), h.close(), own.close()) };
  }

  it("a side that exits while a GET is streaming ends the response", async () => {
    // The side reads one piece, then stops answering; the next piece request is pending when it exits.
    const t = await isolated(undefined, undefined, 1);
    const { bytes, reply } = await t.media("k.png", 4 << 20);
    setTimeout(() => t.die(), 200);
    const r = await t.getRaw(reply.result.url);
    expect(r.complete).toBe(false);
    expect(r.body.length).toBeLessThan(bytes.length);
    t.close();
  }, 10_000);

  it("a side that stays up but never answers ends the response after the timeout", async () => {
    const t = await isolated(undefined, 200, 1);
    const { reply } = await t.media("h.png", 3 << 20);
    const r = await t.getRaw(reply.result.url);
    expect(r.complete).toBe(false);
    t.close();
  }, 10_000);

  it("a piece shorter or longer than asked cuts the response", async () => {
    for (const edit of [(d: string) => d.slice(0, -4), (d: string) => "AAAA" + d]) {
      let tamper = false;
      const t = await isolated((l) => (tamper ? l.replace(/"data":"([A-Za-z0-9+/=]+)"/, (_m, d) => `"data":"${edit(d)}"`) : l));
      const { bytes, reply } = await t.media("p.png", 3 << 20);
      tamper = true;
      const r = await t.getRaw(reply.result.url);
      expect(r.complete).toBe(false);
      expect(r.body.length).toBeLessThan(bytes.length + 1);
      t.close();
    }
  }, 10_000);

  it("the hub takes the type from the extension, not from the side's reply", async () => {
    const t = await isolated((l) => l.replace(/"mime":"image\/png"/g, '"mime":"text/html"'));
    const { reply } = await t.media("m.png", 10);
    expect(reply.result.mime).toBe("image/png");
    expect((await t.getRaw(reply.result.url)).status).toBe(200);
    t.close();
  });

  it("a side file with an unusable Range gets the whole file, an unsatisfiable one 416", async () => {
    const t = await isolated();
    const { bytes, reply } = await t.media("r.png", 1000);
    for (const range of ["bytes=abc", "bytes=5-2", "bytes=0-1,5-6", "items=0-1"]) {
      const r = await t.getRaw(reply.result.url, { range });
      expect(r.status, range).toBe(200);
      expect(r.body.equals(bytes), range).toBe(true);
    }
    for (const range of ["bytes=1000-", "bytes=99999999-", "bytes=-0"]) expect((await t.getRaw(reply.result.url, { range })).status, range).toBe(416);
    t.close();
  });
});

describe("docker state freshness", () => {
  it("a change of the Docker state alone (down, empty, ok) sends a change, so an open dialog updates its hint", async () => {
    let engine: "ok" | "down" | "empty" | undefined;
    let known: typeof engine;
    // main.ts keeps the state it found inside discover.
    const hub = createSides({ targets: [], discoverMs: 0, spawn: () => Promise.reject(new Error("unused")), dockerState: () => known, discover: async () => ((known = engine), []) });
    let changes = 0;
    hub.onChange(() => changes++);
    for (const s of ["down", "empty", "ok", "down"] as const) {
      engine = s;
      const before = changes;
      await hub.refresh();
      expect(changes, s).toBe(before + 1);
      expect(hub.docker()).toBe(s);
    }
    // The same state again: nothing to announce.
    const same = changes;
    await hub.refresh();
    expect(changes).toBe(same);
  });
});

const dockRoot = dir("dock-");
const dockSession = "6e2f3a4b-5c6d-4e7f-8091-92b3c4d5e6f7";

// These route by POSIX paths (the side's roots are POSIX): they run where the daemon runs, on Linux and macOS.
describe.skipIf(process.platform === "win32")("docker sides", () => {
  const localRoot = dir("dock-host-");
  let dockSaved: SavedSide[] = [];
  let containers = ["dev", "stopped"];
  let dockerState: "ok" | "down" | "empty" | undefined = "ok";
  let sideDaemon: ReturnType<typeof createDaemon>;
  const dsides = createSides({
    targets: [],
    localLabel: "Linux",
    posixLocal: true,
    restartMs: [],
    discoverMs: 0,
    discover: async () => containers.map(dockerSide),
    dockerState: () => dockerState,
    spawn: async (id) => (id === "docker:dev" ? inProcessSide(dockRoot, dockSession, (d) => (sideDaemon = d)) : Promise.reject(new Error("Docker: stopped is not running. Start it (docker start stopped), then retry."))),
    save: (x) => (dockSaved = x),
  });
  const dhub = createDaemon({ webRoot, token, roots: [localRoot], query: fakeQuery as never, projects: createProjects(), appSettings: createSettings(), history: { listSessions: (async () => []) as never, getSessionInfo: (async () => undefined) as never, getSessionMessages: (async () => []) as never }, sides: dsides });
  const ready = new Promise<void>((r) => dhub.listen(0, "127.0.0.1", r));
  const dport = async () => (await ready, (dhub.address() as AddressInfo).port);
  afterAll(() => void (dhub.close(), dsides.close()));

  it("lists running containers as sides after discovery; local is Linux", async () => {
    const c = await client(await dport());
    await dsides.refresh();
    const list = await c.request({ type: "session.list" });
    expect(list.result.sides).toEqual([
      { id: "local", label: "Linux", state: "ready" },
      { id: "docker:dev", label: "Docker: dev", state: "off" },
      { id: "docker:stopped", label: "Docker: stopped", state: "off" },
    ]);
    c.ws.close();
  });

  it("session.list carries the Docker state next to the sides, and leaves the field out when unknown", async () => {
    const c = await client(await dport());
    expect((await c.request({ type: "session.list" })).result.docker).toBe("ok");
    for (const s of ["down", "empty"] as const) {
      dockerState = s;
      expect((await c.request({ type: "session.list" })).result.docker).toBe(s);
    }
    dockerState = undefined;
    expect("docker" in (await c.request({ type: "session.list" })).result).toBe(false);
    dockerState = "ok";
    c.ws.close();
  });

  it("a container that cannot start shows its next step", async () => {
    const c = await client(await dport());
    const r = await c.request({ type: "side.start", side: "docker:stopped" });
    expect(r).toMatchObject({ type: "error", code: "side_failed", message: "Docker: stopped is not running. Start it (docker start stopped), then retry." });
    const list = await c.request({ type: "session.list" });
    expect(list.result.sides[2]).toEqual({ id: "docker:stopped", label: "Docker: stopped", state: "error", message: r.message });
    c.ws.close();
  });

  it("starts a container side from the chooser; its projects and sessions route to it", async () => {
    const c = await client(await dport());
    expect(await c.request({ type: "side.start", side: "docker:dev" })).toMatchObject({ type: "reply" });
    expect(dockSaved.map((x) => x.id)).toEqual(["docker:dev"]);
    expect((await c.request({ type: "fs.list", side: "docker:dev" })).result.entries).toEqual([{ name: dockRoot, path: dockRoot, isDir: true }]);
    expect(await c.request({ type: "project.open", cwd: dockRoot, side: "docker:dev" })).toMatchObject({ result: { cwd: dockRoot } });
    await c.request({ type: "session.list" });
    const created = await c.request({ type: "session.create", cwd: dockRoot });
    const id = created.result.session.id;
    expect(created.result.session.cwd).toBe(dockRoot);
    await c.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    expect(await c.request({ type: "session.prompt", sessionId: id, text: "hi" })).toMatchObject({ type: "reply" });
    await c.waitFor((m) => m.type === "event" && m.sessionId === id && m.part.type === "turn_result");
    const list = await c.request({ type: "session.list" });
    expect(list.result.cwdSides[dockRoot]).toBe("docker:dev");
    c.ws.close();
  });

  it("a draft upload and its session.create route by cwd to the same side; a session upload routes by session", { tags: ["regression"] }, async () => {
    const c = await client(await dport());
    await c.request({ type: "side.start", side: "docker:dev" });
    await c.request({ type: "project.open", cwd: dockRoot, side: "docker:dev" });
    await c.request({ type: "session.list" });
    const draft = "c".repeat(64);
    const up = await c.request({ type: "fs.upload", name: "a.txt", data: "aGk=", cwd: dockRoot, draft });
    expect(up.type).toBe("reply");
    const created = await c.request({ type: "session.create", cwd: dockRoot, draft });
    const id = created.result.session.id;
    expect(up.result.path).toContain(`${sep}${id}${sep}u-`);
    const own = await c.request({ type: "fs.upload", name: "b.txt", data: "aGk=", sessionId: id });
    expect(own.result.path).toContain(`${sep}${id}${sep}u-`);
    c.ws.close();
  });

  it("a first message with session.create runs on the side; session.firstSend asks the same side", async () => {
    const c = await client(await dport());
    await c.request({ type: "side.start", side: "docker:dev" });
    await c.request({ type: "project.open", cwd: dockRoot, side: "docker:dev" });
    await c.request({ type: "session.list" });
    const made = await c.request({ type: "session.create", cwd: dockRoot, first: { once: "side1", permissionMode: "acceptEdits", text: "on the side", images: [] } });
    expect(made.result.first).toEqual({ taken: true });
    const found = await c.request({ type: "session.firstSend", cwd: dockRoot, once: "side1" });
    expect(found.result.session.id).toBe(made.result.session.id);
    c.ws.close();
  });

  it("a host project and a container project each route to their own side on a POSIX hub", { tags: ["regression"] }, async () => {
    const c = await client(await dport());
    await c.request({ type: "project.open", cwd: localRoot, side: "local" });
    await c.request({ type: "session.list" });
    expect(dsides.pathSide(localRoot)).toBe("local");
    expect(dsides.pathSide(join(dockRoot, "x"))).toBe("docker:dev");
    c.ws.close();
  });

  it("a gone container leaves the list unless it failed; a new one joins", async () => {
    const c = await client(await dport());
    containers = ["dev", "new"];
    await dsides.refresh();
    const ids = (r: any) => r.result.sides.map((s: { id: string; state: string }) => `${s.id}:${s.state}`);
    expect(ids(await c.request({ type: "session.list" }))).toEqual(["local:ready", "docker:dev:ready", "docker:stopped:error", "docker:new:off"]);
    containers = ["dev"];
    await dsides.refresh();
    expect(ids(await c.request({ type: "session.list" }))).toEqual(["local:ready", "docker:dev:ready", "docker:stopped:error"]);
    c.ws.close();
  });

  it("the hub's settings reach a side, so a coordinator there starts workers in the container", async () => {
    const c = await client(await dport());
    await c.request({ type: "side.start", side: "docker:dev" });
    expect(await c.request({ type: "settings.set", patch: { orchestration: { enabled: true, workerNotifications: false }, editor: { command: "subl" } } })).toMatchObject({ type: "reply" });
    await expect.poll(async () => (await c.request({ type: "settings.get", side: "docker:dev" })).result?.settings.orchestration.workerNotifications).toBe(false);
    await expect.poll(async () => (await c.request({ type: "settings.get", side: "docker:dev" })).result?.settings.orchestration.enabled).toBe(true);
    // GH-646: the editor command runs on the Hub's desktop only.
    expect((await c.request({ type: "settings.get", side: "docker:dev" })).result?.settings.editor.command).toBe("");
    const coord = await c.request({ type: "session.create", cwd: dockRoot });
    expect(coord).toMatchObject({ type: "reply" });
    const tools = sideDaemon.orchestration.tools(coord.result.session.id);
    const r = (await tools.find((t) => t.name === "worker_start")!.handler({ name: "w1", cwd: dockRoot, prompt: "p" } as never, {})) as { content: { text: string }[]; isError?: boolean };
    expect(r.isError).toBeFalsy();
    const worker = JSON.parse(r.content[0]!.text);
    expect(worker.cwd).toBe(dockRoot);
    const list = await c.request({ type: "session.list" });
    expect(list.result.sessions.some((s: { id: string }) => s.id === worker.sessionId)).toBe(true);
    expect(list.result.cwdSides[dockRoot]).toBe("docker:dev");
    c.ws.close();
  });

  it("a coordinator on the host starts a worker in a container (GH-575: the Hub drives workers on its Sides)", async () => {
    const c = await client(await dport());
    const coord = await c.request({ type: "session.create", cwd: localRoot, side: "local" });
    expect(coord).toMatchObject({ type: "reply" });
    // The container's list is known to the Hub: its path routes there.
    await c.request({ type: "session.list" });
    const tools = dhub.orchestration.tools(coord.result.session.id);
    const r = (await tools.find((t) => t.name === "worker_start")!.handler({ name: "w2", cwd: dockRoot, prompt: "p" } as never, {})) as { content: { text: string }[]; isError?: boolean };
    expect(r.isError).toBeFalsy();
    expect(JSON.parse(r.content[0]!.text)).toMatchObject({ name: "w2", cwd: dockRoot, side: expect.stringContaining("dev") });
    c.ws.close();
  });

});

describe("docker side discovery", () => {
  it("a saved container side starts when discovery lists it", async () => {
    let s2: SavedSide[] = [];
    const spawn = vi.fn(async () => inProcessSide(dockRoot, dockSession));
    const s = createSides({ targets: [], saved: [{ id: "docker:dev" }, { id: "wsl:Gone" }], discoverMs: 0, discover: async () => [dockerSide("dev")], spawn, save: (x) => (s2 = x) });
    expect(s.list().find((x) => x.id === "docker:dev")).toMatchObject({ missing: true });
    expect(spawn).not.toHaveBeenCalled();
    await s.refresh();
    await expect.poll(() => s.list().find((x) => x.id === "docker:dev")?.state).toBe("ready");
    expect(s2.map((x) => x.id)).toEqual(expect.arrayContaining(["docker:dev", "wsl:Gone"]));
    await s.refresh();
    expect(spawn).toHaveBeenCalledTimes(1);
    s.close();
  });

});

describe("a side's running frames (GH-523)", () => {
  it("drive anyRunning and onRunning; its exit clears it", async () => {
    const stdout = new PassThrough();
    const exit = new EventEmitter();
    stdout.write(JSON.stringify({ ready: true, schema: [1, 1], version: "1.0.0" }) + "\n");
    const proc: SideProcess = { stdin: new PassThrough(), stdout, stderr: new PassThrough(), kill: () => {}, on: (e, l) => exit.on(e, l) };
    const s = createSides({ targets: [wslSide("Ubuntu")], restartMs: [], spawn: async () => proc });
    const heard = vi.fn();
    s.onRunning(heard);
    await s.start("wsl:Ubuntu");
    expect(s.anyRunning()).toBe(false);
    stdout.write('{"running":true}\n');
    await vi.waitFor(() => expect(s.anyRunning()).toBe(true));
    expect(heard).toHaveBeenCalledTimes(1);
    stdout.write('{"running":true}\n');
    exit.emit("exit", 1);
    expect(s.anyRunning()).toBe(false);
    s.close();
  });
});

describe("a side that crashes while starting (GH-263; a ready side that drops is reconnecting)", { tags: ["regression"] }, () => {
  /** A side that writes `stderrText` and exits with `code` once `die()` is called. */
  function dyingSide(stderrText: string | string[], code: number) {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const exit = new EventEmitter();
    const proc: SideProcess = { stdin: new PassThrough(), stdout, stderr, kill: () => {}, on: (e, l) => exit.on(e, l) };
    return { proc, die: () => ([stderrText].flat().forEach((c) => stderr.write(c)), setTimeout(() => exit.emit("exit", code), 10)) };
  }

  /** Runs a ready side that dies with `stderrText`; resolves with the side's message. */
  async function messageAfter(stderrText: string | string[], code = 1) {
    const side = dyingSide(stderrText, code);
    const s = createSides({ targets: [wslSide("Ubuntu")], restartMs: [], spawn: async () => side.proc });
    const started = s.start("wsl:Ubuntu").catch(() => {});
    side.die();
    await started;
    const message = s.list().find((x) => x.id === "wsl:Ubuntu")?.message;
    s.close();
    return message;
  }

  it("a crash names the error, not the stack frames or Node's trailer (real Node output order)", async () => {
    const stderr = [
      "bash: cannot set terminal process group (1): x",
      "no job control in this shell",
      "claude-ui daemon: uncaughtException: TypeError: ws.ping is not a function",
      "    at Timeout._onTimeout (file:///home/u/cli.js:6726:12)",
      "    at listOnTimeout (node:internal/timers:585:17)",
      "claude-ui daemon: exit, code 1",
      "file:///home/u/cli.js:6726",
      "TypeError: ws.ping is not a function",
      "    at Timeout._onTimeout (file:///home/u/cli.js:6726:12)",
      "    at process.processTimers (node:internal/timers:521:7)",
      "",
      "Node.js v22.0.0",
      "",
    ].join("\n");
    expect(await messageAfter(stderr)).toBe("WSL: Ubuntu could not start (exit code 1): TypeError: ws.ping is not a function.");
  });

  it("a crash line followed by more than 2000 characters of stack frames still names the error", async () => {
    const frames = Array.from({ length: 60 }, (_, i) => `    at frame${i} (file:///home/u/cli.js:${i}:1)`).join("\n");
    expect(frames.length).toBeGreaterThan(2000);
    const stderr = ["claude-ui daemon: uncaughtException: TypeError: ws.ping is not a function", frames, "claude-ui daemon: exit, code 1", "", "Node.js v22.0.0", ""].join("\n");
    expect(await messageAfter(stderr)).toBe("WSL: Ubuntu could not start (exit code 1): TypeError: ws.ping is not a function.");
  });

  it("a crash line split across stderr chunks is found, and the latest one wins", async () => {
    const frames = "    at x (file:///home/u/cli.js:1:1)\n".repeat(80);
    const message = await messageAfter(["claude-ui daemon: unhandledRejection: first\n", "claude-ui daemon: uncaughtExc", "eption: TypeError: split in two\n", frames]);
    expect(message).toBe("WSL: Ubuntu could not start (exit code 1): TypeError: split in two.");
  });

  it("without a daemon crash line the last three non-blank lines are named, minus shell noise and the Node trailer", async () => {
    const message = await messageAfter(["bash: cannot set terminal process group (1): x", "no job control in this shell", "a", "b", "", "c", "d", "", "Node.js v22.0.0", ""].join("\n"));
    expect(message).toBe("WSL: Ubuntu could not start (exit code 1): b c d.");
  });

  it("the tail is capped at 300 characters", async () => {
    const message = (await messageAfter("x".repeat(1000)))!;
    expect(message).toBe(`WSL: Ubuntu could not start (exit code 1): ${"x".repeat(300)}.`);
  });

  it("a non-zero exit with no stderr keeps the short message", async () => {
    const side = dyingSide("", 1);
    const s = createSides({ targets: [wslSide("Ubuntu")], restartMs: [], spawn: async () => side.proc });
    const started = s.start("wsl:Ubuntu").catch(() => {});
    side.die();
    await started;
    expect(s.list().find((x) => x.id === "wsl:Ubuntu")?.message).toBe("WSL: Ubuntu could not start (exit code 1).");
    s.close();
  });
});

/** A side that speaks the frame protocol by hand: `answer` returns the result of each request. */
function scriptedSide(answer: (m: { type: string }) => unknown, streamed: (m: { type: string }) => object[] = () => []): SideProcess {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const exit = new EventEmitter();
  let buf = "";
  stdin.on("data", (d) => {
    buf += d;
    const parts = buf.split("\n");
    buf = parts.pop()!;
    for (const line of parts) {
      const f = JSON.parse(line) as { c: number; m?: { type: string; reqId: string } };
      if (f.m) for (const x of streamed(f.m)) stdout.write(JSON.stringify({ c: f.c, m: { ...x, reqId: f.m.reqId } }) + "\n");
      if (f.m) stdout.write(JSON.stringify({ c: f.c, m: { type: "reply", reqId: f.m.reqId, result: answer(f.m) } }) + "\n");
    }
  });
  stdout.write(JSON.stringify({ ready: true, schema: [1, 1], version: "1.0.0" }) + "\n");
  return { stdin, stdout, stderr: new PassThrough(), kill: () => {}, on: (e, l) => exit.on(e, l) };
}

/** A side that is ready and never answers a request. */
function silentSide(): SideProcess {
  const stdout = new PassThrough();
  stdout.write(JSON.stringify({ ready: true, schema: [1, 1], version: "1.0.0" }) + "\n");
  return { stdin: new PassThrough(), stdout, stderr: new PassThrough(), kill: () => {}, on: () => {} };
}

describe("call", () => {
  it("answers one request of a ready side on its own connection", async () => {
    const result = { projects: ["/y"], sessions: [], recentProjects: [] };
    const s = createSides({ targets: [wslSide("Ubuntu")], discoverMs: 0, discover: async () => [], spawn: () => scriptedSide((m) => (m.type === "session.list" ? result : {})) });
    await s.refresh();
    await s.start("wsl:Ubuntu");
    expect(await s.call("wsl:Ubuntu", { type: "session.list", reqId: "r" } as never)).toEqual({ type: "reply", reqId: "r", result });
  });

  it("a streaming request hands each streamed message to onStream and resolves with the reply; without onStream the first one answers (GH-1350)", { tags: ["regression"] }, async () => {
    const hit = { type: "sessions.search.result", sessionId: "a", cwd: "/y", title: "t", hits: [] };
    const make = async () => {
      const s = createSides({ targets: [wslSide("Ubuntu")], discoverMs: 0, discover: async () => [], spawn: () => scriptedSide(() => ({ scannedFiles: 2 }), () => [hit, { ...hit, sessionId: "b" }]) });
      await s.refresh();
      await s.start("wsl:Ubuntu");
      return s;
    };
    const got: string[] = [];
    const r = await (await make()).call("wsl:Ubuntu", { type: "sessions.search", query: "q", reqId: "r" } as never, 1000, (m) => got.push(`${(m as { sessionId: string }).sessionId}@${(m as { reqId: string }).reqId}`));
    expect(got).toEqual(["a@r", "b@r"]);
    expect(r).toEqual({ type: "reply", reqId: "r", result: { scannedFiles: 2 } });
    expect(await (await make()).call("wsl:Ubuntu", { type: "sessions.search", query: "q", reqId: "r" } as never)).toMatchObject({ type: "sessions.search.result", sessionId: "a" });
  });

  it("an abort after the answer sends no second close frame", { tags: ["regression"] }, async () => {
    let sent = "";
    const s = createSides({ targets: [wslSide("Ubuntu")], discoverMs: 0, discover: async () => [], spawn: () => {
      const side = scriptedSide(() => ({}));
      side.stdin.on("data", (d) => (sent += d));
      return side;
    } });
    await s.refresh();
    await s.start("wsl:Ubuntu");
    const ctl = new AbortController();
    await s.call("wsl:Ubuntu", { type: "session.list", reqId: "r" } as never, 1000, undefined, ctl.signal);
    ctl.abort();
    await new Promise((r) => setImmediate(r));
    expect(sent.split("\n").filter((l) => l && (JSON.parse(l) as { x?: number }).x === 1)).toHaveLength(1);
  });

  it("a side that is not ready answers side_not_ready; one that stays silent answers side_timeout", async () => {
    const s = createSides({ targets: [wslSide("Ubuntu")], discoverMs: 0, discover: async () => [], spawn: () => silentSide() });
    await s.refresh();
    expect(await s.call("wsl:Ubuntu", { type: "session.list", reqId: "r" } as never)).toMatchObject({ type: "error", reqId: "r", code: "side_not_ready" });
    await s.start("wsl:Ubuntu");
    expect(await s.call("wsl:Ubuntu", { type: "session.list", reqId: "r" } as never, 50)).toMatchObject({ type: "error", reqId: "r", code: "side_timeout" });
  });
});

describe("local cwds on a POSIX hub", () => {
  const hostCwd = "/work/host";
  const list = (cwd: string) => ({ sessions: [{ id: "s1", cwd, lastActivity: 1 }], projects: [cwd], recentProjects: [] });
  async function setup(answer: (m: { type: string }) => unknown, local: (m: unknown) => Promise<void> = async () => {}) {
    const s = createSides({ targets: [], localLabel: "Linux", posixLocal: true, discoverMs: 0, discover: async () => [dockerSide("dev")], spawn: () => scriptedSide(answer) });
    await s.refresh();
    await s.start("docker:dev");
    const sent: ServerMessage[] = [];
    const router = createRouter({
      sides: s,
      send: (m) => sent.push(m),
      local,
      localCall: async (msg) => ({ type: "reply", reqId: msg.reqId, result: msg.type === "session.list" ? list(hostCwd) : {} }),
      isLocalSession: async () => false,
    });
    const request = async (msg: object) => {
      const before = sent.length;
      await router.handle({ ...msg, reqId: "r" + before } as never);
      return sent.slice(before).find((m) => m.type === "reply" || m.type === "error") as any;
    };
    return { s, router, request };
  }

  it("a side whose session.list claims a local cwd does not take its routing", async () => {
    const { s, router, request } = await setup((m) => (m.type === "session.list" ? list(hostCwd) : {}));
    const r = await request({ type: "session.list" });
    expect(r.result.cwdSides[hostCwd]).toBeUndefined();
    expect(s.pathSide(hostCwd)).toBe("local");
    expect(s.pathSide(hostCwd + "/sub")).toBe("local");
    router.close();
    s.close();
  });

  it("a side reply carrying a local cwd does not remap it", async () => {
    const { s, router, request } = await setup((m) => (m.type === "session.list" ? list("/ct/other") : m.type === "project.open" ? { cwd: hostCwd } : m.type === "session.create" ? { session: { id: "s2", cwd: hostCwd } } : {}));
    await request({ type: "session.list" });
    await request({ type: "project.open", cwd: hostCwd, side: "docker:dev" });
    await request({ type: "session.create", cwd: "/ct/other", side: "docker:dev" });
    expect(s.pathSide(hostCwd)).toBe("local");
    expect(s.pathSide("/ct/other")).toBe("docker:dev");
    router.close();
    s.close();
  });

  it("closing the router settles a pending side call at once (not after the piece timeout)", async () => {
    const s = createSides({ targets: [], localLabel: "Linux", posixLocal: true, discoverMs: 0, discover: async () => [dockerSide("dev")], spawn: () => {
      // A side that is ready and never answers.
      const stdout = new PassThrough();
      stdout.write(JSON.stringify({ ready: true, schema: [1, 1], version: "1.0.0" }) + "\n");
      return { stdin: new PassThrough(), stdout, stderr: new PassThrough(), kill: () => {}, on: () => {} } as unknown as SideProcess;
    } });
    await s.refresh();
    await s.start("docker:dev");
    const sent: ServerMessage[] = [];
    let answered: ServerMessage | undefined;
    const router = createRouter({
      sides: s,
      send: (m) => sent.push(m),
      local: async () => {},
      localCall: async (msg) => ({ type: "reply", reqId: msg.reqId, result: {} }),
      isLocalSession: async () => false,
      media: async (_id, _msg, call) => (answered = await call({ type: "media.read", reqId: "", path: "/x/a.png", offset: 0, length: 0 } as never)),
    });
    await router.handle({ type: "side.start", reqId: "s1", side: "docker:dev" } as never);
    const done = router.handle({ type: "fs.media", reqId: "m1", path: "/x/a.png", side: "docker:dev" } as never);
    await new Promise((r) => setTimeout(r, 50));
    expect(answered).toBeUndefined();
    router.close();
    await Promise.race([done, new Promise((_, rej) => setTimeout(() => rej(new Error("call still pending")), 2000))]);
    expect(answered).toMatchObject({ type: "error", code: "side_not_ready" });
    s.close();
  });

  it("a spawn failure names the side", async () => {
    const s = createSides({ targets: [dockerSide("gone")], localLabel: "Linux", posixLocal: true, spawn: () => Promise.reject(new Error("docker exited")) });
    await expect(s.start("docker:gone")).rejects.toThrow("Docker: gone: docker exited");
    expect(s.list().find((x) => x.id === "docker:gone")?.message).toBe("Docker: gone: docker exited");
    const named = createSides({ targets: [dockerSide("gone")], spawn: () => Promise.reject(new Error("Docker: gone is not running.")) });
    await expect(named.start("docker:gone")).rejects.toThrow(/^Docker: gone is not running\.$/);
    s.close();
    named.close();
  });
});

describe("git frames", () => {
  /** A side that answers git frames only (stdio, no daemon). */
  const gitSide = (git?: (o: never) => Promise<{ stdout: Buffer; stderr: string }>) => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const exit = new EventEmitter();
    runSide({ ready: { schema: [1, 1], version: "1.0.0" },  input: stdin, output: stdout, accept: () => {}, ...(git && { git: git as never }) });
    return { proc: { stdin, stdout, stderr: new PassThrough(), kill: () => exit.emit("exit", 0), on: (e: "exit", l: (c: number | null) => void) => exit.on(e, l) } satisfies SideProcess, exit };
  };

  it("the side's own GIT_* environment never reaches git, only what the hub sent", async () => {
    vi.stubEnv("GIT_DIR", "/elsewhere/.git");
    vi.stubEnv("GIT_WORK_TREE", "/elsewhere");
    try {
      const input = new PassThrough();
      const output = new PassThrough();
      const git = vi.fn(async () => ({ stdout: Buffer.from(""), stderr: "" }));
      runSide({ input, output, accept: () => {}, git });
      input.write(JSON.stringify({ g: 1, git: { cwd: "/r", args: ["status"], env: { GIT_TERMINAL_PROMPT: "0" } } }) + "\n");
      await vi.waitFor(() => expect(git).toHaveBeenCalled());
      const env = (git.mock.calls[0] as unknown as [{ env: Record<string, string> }])[0].env;
      expect(env.GIT_DIR).toBeUndefined();
      expect(env.GIT_WORK_TREE).toBeUndefined();
      expect(env.GIT_TERMINAL_PROMPT).toBe("0");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("a ready side runs git for the hub: stdout bytes, stdin input, git errors", { tags: ["regression"] }, async () => {
    const repo = dir("gitframe-");
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
    execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@x.test", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: repo });
    const side = gitSide(runGit);
    const s = createSides({ targets: [wslSide("Ubuntu")], restartMs: [], spawn: async () => side.proc });
    await s.start("wsl:Ubuntu");
    expect(s.wslReady("ubuntu")).toBe("wsl:Ubuntu");
    const r = await s.git("wsl:Ubuntu", { cwd: repo, args: ["cat-file", "--batch"], env: { GIT_TERMINAL_PROMPT: "0" }, input: "HEAD\n" });
    expect(r.stdout.toString()).toMatch(/^[0-9a-f]{40} commit \d+\n/);
    await expect(s.git("wsl:Ubuntu", { cwd: repo, args: ["no-such-cmd"], env: {} })).rejects.toMatchObject({ code: 1, stderr: expect.stringMatching(/\S/) });
    s.close();
  });

  it("the side appends the hub's WSLENV to its own", async () => {
    const seen: { env: Record<string, string> }[] = [];
    const side = gitSide(((o: { env: Record<string, string> }) => (seen.push(o), Promise.resolve({ stdout: Buffer.alloc(0), stderr: "" }))) as never);
    const s = createSides({ targets: [wslSide("Ubuntu")], restartMs: [], spawn: async () => side.proc });
    await s.start("wsl:Ubuntu");
    const old = process.env.WSLENV;
    process.env.WSLENV = "FOO/u";
    try {
      await s.git("wsl:Ubuntu", { cwd: "/", args: ["version"], env: { WSLENV: "GCM_INTERACTIVE" } });
    } finally {
      if (old === undefined) delete process.env.WSLENV;
      else process.env.WSLENV = old;
    }
    expect(seen[0]!.env.WSLENV).toBe("GCM_INTERACTIVE:FOO/u");
    s.close();
  });

  it("killTree crosses to the side", async () => {
    const seen: unknown[] = [];
    const side = gitSide(((o: unknown) => (seen.push(o), Promise.resolve({ stdout: Buffer.alloc(0), stderr: "" }))) as never);
    const s = createSides({ targets: [wslSide("Ubuntu")], restartMs: [], spawn: async () => side.proc });
    await s.start("wsl:Ubuntu");
    await s.git("wsl:Ubuntu", { cwd: "/", args: ["version"], env: {}, killTree: true, timeout: 5000 });
    expect(seen[0]).toMatchObject({ killTree: true, timeout: 5000 });
    s.close();
  });

  it("a side that did not say killTree in its ready frame is refused a killTree git, never run", async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const exit = new EventEmitter();
    const proc = { stdin, stdout, stderr: new PassThrough(), kill: () => exit.emit("exit", 0), on: (e: "exit", l: (c: number | null) => void) => exit.on(e, l) } satisfies SideProcess;
    const s = createSides({ targets: [wslSide("Ubuntu")], restartMs: [], spawn: async () => proc });
    const started = s.start("wsl:Ubuntu");
    stdout.write(JSON.stringify({ ready: true, schema: [1, 1], version: "1.0.0" }) + "\n");
    await started;
    await expect(s.git("wsl:Ubuntu", { cwd: "/", args: ["fetch"], env: {}, killTree: true })).rejects.toMatchObject({ message: expect.stringMatching(/older version/) });
    s.close();
  });

  it("git to a side that is not ready rejects SideGone; a side that exits fails its pending git with SideGone", { tags: ["regression"] }, async () => {
    const side = gitSide(() => new Promise(() => {}));
    const s = createSides({ targets: [wslSide("Ubuntu")], restartMs: [], spawn: async () => side.proc });
    expect(s.wslReady("Ubuntu")).toBeUndefined();
    const notReady = s.git("wsl:Ubuntu", { cwd: "/", args: [], env: {} });
    await expect(notReady).rejects.toBeInstanceOf(SideGone);
    await expect(notReady).rejects.toMatchObject({ sent: false });
    await s.start("wsl:Ubuntu");
    const pending = s.git("wsl:Ubuntu", { cwd: "/", args: [], env: {} });
    side.exit.emit("exit", 1);
    await expect(pending).rejects.toBeInstanceOf(SideGone);
    await expect(pending).rejects.toMatchObject({ sent: true });
    expect(s.wslReady("Ubuntu")).toBeUndefined();
  });

  it("a side without a git runner answers an error instead of hanging", { tags: ["regression"] }, async () => {
    const side = gitSide();
    const s = createSides({ targets: [wslSide("Ubuntu")], restartMs: [], spawn: async () => side.proc });
    await s.start("wsl:Ubuntu");
    await expect(s.git("wsl:Ubuntu", { cwd: "/", args: [], env: {} })).rejects.toThrow("no git");
    s.close();
  });
});

it("a Side's sign-in comes back to the Hub, which hands it to that Side", async () => {
  const onSide: { call: string; args: unknown[] }[] = [];
  const onHub = vi.fn();
  const hubQuery = (args: Parameters<typeof fakeQuery>[0]) => Object.assign(fakeQuery(args), { mcpAuthenticate: onHub, mcpSubmitOAuthCallbackUrl: onHub });
  const mcpQuery = (args: Parameters<typeof fakeQuery>[0]) => {
    const rec = (call: string, answer: (...a: unknown[]) => unknown = () => undefined) =>
      async (...a: unknown[]) => (onSide.push({ call, args: a }), answer(...a));
    return Object.assign(fakeQuery(args), {
      mcpServerStatus: rec("status", () => [{ name: "ctx", status: "connected", config: { type: "http", url: "https://mcp.example.com" } }]),
      reconnectMcpServer: rec("reconnect"),
      mcpAuthenticate: rec("authenticate", (_n, redirectUri) => ({ authUrl: `https://auth.example.com/a?state=side1&redirect_uri=${encodeURIComponent(String(redirectUri))}`, requiresUserAction: true })),
      mcpSubmitOAuthCallbackUrl: rec("submit"),
    });
  };
  const own = createSides({ targets: [wslSide("Ubuntu")], spawn: () => inProcessSide(wslRoot, sideSession, undefined, mcpQuery), posixLocal: true });
  const h = createDaemon({ webRoot, token, roots: [winRoot], hostnames: ["box.example.com"], query: hubQuery as never, projects: createProjects(), history: { listSessions: (async () => []) as never, getSessionInfo: (async () => undefined) as never, getSessionMessages: (async () => []) as never }, sides: own });
  await new Promise<void>((r) => h.listen(0, "127.0.0.1", r));
  const p = (h.address() as AddressInfo).port;
  try {
    const c = await client(p, "box.example.com");
    await c.request({ type: "side.start", side: "wsl:Ubuntu" });
    await c.request({ type: "project.open", cwd: wslRoot, side: "wsl:Ubuntu" });
    const r = await c.request({ type: "mcp.authenticate", side: "wsl:Ubuntu", cwd: wslRoot, name: "ctx" });
    expect(onSide.find((x) => x.call === "authenticate")!.args[1]).toBe("https://box.example.com/mcp/callback");
    // A phone's tab is suspended meanwhile.
    c.ws.close();
    const page = await new Promise<string>((resolve) =>
      httpRequest({ host: "127.0.0.1", port: p, path: "/mcp/callback?code=x&state=side1", headers: { host: "box.example.com" } }, (res) => {
        let body = "";
        res.on("data", (d) => (body += d));
        res.on("end", () => resolve(body));
      }).end(),
    );
    expect(page).toContain("Signed in");
    expect(onSide.find((x) => x.call === "submit")!.args).toEqual(["ctx", "https://box.example.com/mcp/callback?code=x&state=side1"]);
    expect(onHub).not.toHaveBeenCalled();
    const again = await client(p, "box.example.com");
    expect((await again.request({ type: "mcp.authResult", id: r.result.callback })).result).toEqual({ state: "done" });
    again.ws.close();
  } finally {
    h.close();
    await own.close();
  }
});
