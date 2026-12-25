// @module-tag user-visible
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appBundle, clearQuarantine, onAppGone, desktopTarget, layoutPlan, tarCommand, prepareRuntime, pruneRuntimes, runtimeDir, runtimeParts, runtimeReady, translocated } from "../src/desktop-boot.ts";

const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));
const hasTar = spawnSync("tar", ["--version"]).status === 0 && process.platform !== "win32";

describe("desktop target", () => {
  it("supports macOS, Linux x64/arm64 and Windows x64; any other computer gets a sentence for the loader", () => {
    for (const [p, a] of [["darwin", "arm64"], ["darwin", "x64"], ["linux", "x64"], ["linux", "arm64"], ["win32", "x64"]]) expect(desktopTarget(p!, a!)).toBe(`${p}-${a}`);
    expect(() => desktopTarget("win32", "arm64")).toThrow(/win32, arm64.*not supported/);
    expect(() => desktopTarget("freebsd", "x64")).toThrow(/freebsd/);
  });

  it("downloads the SDK and the platform package of this target at the SDK version of the build", () => {
    expect(runtimeParts("darwin-arm64", "0.3.1").map((p) => p.registryPackage)).toEqual([
      { name: "@anthropic-ai/claude-agent-sdk", version: "0.3.1" },
      { name: "@anthropic-ai/claude-agent-sdk-darwin-arm64", version: "0.3.1" },
    ]);
    expect(runtimeParts("win32-x64", "0.3.1")[1]!.registryPackage!.name).toBe("@anthropic-ai/claude-agent-sdk-win32-x64");
  });
});

describe("runtime layout", () => {
  it("copies everything the daemon reads: nothing of a runtime points into the app folder, which an update replaces (\"web app not built\" after an update)", () => {
    const plan = layoutPlan("/res/app", "/run/app");
    expect(plan.find((s) => s.to === join("/run/app", "dist", "cli.js"))!.from).toBe(join("/res/app", "dist", "side", "cli.js"));
    for (const p of ["dist/cli-holder.js", "dist/web", "dist/plugins", "dist/docs", "dist/side", "package.json", "node_modules/node-pty"]) expect(plan.map((s) => s.to)).toContain(join("/run/app", p));
  });

  it("the runtime folder name carries the app and the SDK version, and is not ready without its marker", () => {
    const dir = tmp("rt-");
    expect(runtimeDir(dir, "1.10.0", "0.3.2")).toBe(join(dir, "desktop", "1.10.0-0.3.2"));
    mkdirSync(runtimeDir(dir, "1.10.0", "0.3.2"), { recursive: true });
    expect(runtimeReady(runtimeDir(dir, "1.10.0", "0.3.2"))).toBe(false);
  });
});

/** A `.tgz` of `package/package.json` (+ `package/claude` when `bin`), as npm makes them. */
function tgz(dir: string, name: string, bin = false) {
  const src = join(dir, `src-${name}`, "package");
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, "package.json"), JSON.stringify({ name }));
  if (bin) writeFileSync(join(src, "claude"), "#!/bin/sh\necho claude\n", { mode: 0o644 });
  const file = join(dir, `${name.replace(/\W/g, "_")}.tgz`);
  expect(spawnSync("tar", ["-czf", file, "-C", join(dir, `src-${name}`), "package"]).status).toBe(0);
  return readFileSync(file);
}

/** A registry that serves two packages: metadata at `<registry>/<name>/<version>`, tarballs at `https://t/<name>`. */
function fakeRegistry(files: Record<string, Buffer>, log: string[]): typeof fetch {
  return (async (url: string) => {
    log.push(url);
    const meta = /^https:\/\/r\/(.+)\/0\.3\.2$/.exec(url);
    if (meta) {
      const name = decodeURIComponent(meta[1]!);
      return new Response(JSON.stringify({ dist: { tarball: `https://t/${name}`, integrity: `sha512-${createHash("sha512").update(files[name]!).digest("base64")}` } }));
    }
    const body = files[decodeURIComponent(url.replace("https://t/", ""))];
    return body ? new Response(new Uint8Array(body)) : new Response("no", { status: 404 });
  }) as unknown as typeof fetch;
}

function bundledApp() {
  const res = join(tmp("res-"), "app");
  mkdirSync(join(res, "dist", "side"), { recursive: true });
  for (const d of ["web", "plugins", "docs"]) mkdirSync(join(res, "dist", d), { recursive: true });
  writeFileSync(join(res, "dist", "web", "index.html"), "<html>");
  writeFileSync(join(res, "dist", "side", "cli.js"), "// cli");
  writeFileSync(join(res, "dist", "side", "cli-holder.js"), "// holder");
  writeFileSync(join(res, "package.json"), JSON.stringify({ version: "1.10.0", type: "module" }));
  mkdirSync(join(res, "node_modules", "node-pty"), { recursive: true });
  writeFileSync(join(res, "node_modules", "node-pty", "package.json"), "{}");
  return res;
}

describe.skipIf(!hasTar)("first start", () => {
  it("downloads the SDK and Claude Code once, verifies them, builds a runtime the daemon runs from, and a second start fetches nothing", async () => {
    const cache = tmp("cache-");
    const work = tmp("tg-");
    const files = { "@anthropic-ai/claude-agent-sdk": tgz(work, "sdk"), "@anthropic-ai/claude-agent-sdk-darwin-arm64": tgz(work, "claude", true) };
    const log: string[] = [];
    const phases: string[] = [];
    const o = { res: bundledApp(), cache, target: "darwin-arm64" as const, appVersion: "1.10.0", sdkVersion: "0.3.2", registry: "https://r", platform: "linux" as const };
    const app = await prepareRuntime({ ...o, fetch: fakeRegistry(files, log), onDownload: () => phases.push("download") });
    expect(phases).toEqual(["download"]);
    expect(app).toBe(join(runtimeDir(cache, "1.10.0", "0.3.2"), "app"));
    expect(runtimeReady(runtimeDir(cache, "1.10.0", "0.3.2"))).toBe(true);
    // cli.js is a real file (not a link to the read-only bundle), next to the node_modules that hold the SDK and its claude binary.
    expect(lstatSync(join(app, "dist", "cli.js")).isFile()).toBe(true);
    expect(JSON.parse(readFileSync(join(app, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), "utf8")).name).toBe("sdk");
    expect(lstatSync(join(app, "node_modules", "@anthropic-ai", "claude-agent-sdk-darwin-arm64", "claude")).mode & 0o111).not.toBe(0);
    expect(existsSync(join(app, "node_modules", "node-pty", "package.json"))).toBe(true);
    // The verified tarballs are not kept after the unpack, and no partial folder is left.
    expect(readdirSync(join(cache, "desktop"))).toEqual(["1.10.0-0.3.2"]);

    log.length = 0;
    await prepareRuntime({ ...o, fetch: fakeRegistry({}, log), onDownload: () => phases.push("again") });
    expect(log).toEqual([]);
    expect(phases).toEqual(["download"]);

    // Another build with the same SDK gets its own copies (not the web app of the build before) without a download.
    writeFileSync(join(o.res, "dist", "web", "index.html"), "<html>2");
    const second = await prepareRuntime({ ...o, appVersion: "1.10.0-abcd1234", fetch: fakeRegistry({}, log), onDownload: () => phases.push("again") });
    expect(readFileSync(join(second, "dist", "web", "index.html"), "utf8")).toBe("<html>2");
    expect(existsSync(join(second, "node_modules", "@anthropic-ai", "claude-agent-sdk-darwin-arm64", "claude"))).toBe(true);
    expect([log, phases]).toEqual([[], ["download"]]);

    // An update removes the app folder while a daemon still runs from this runtime: the web app stays.
    rmSync(o.res, { recursive: true, force: true });
    expect(readFileSync(join(app, "dist", "web", "index.html"), "utf8")).toBe("<html>");
  });

  it("a checksum mismatch stops the start with a sentence and leaves no runtime", async () => {
    const cache = tmp("cache-");
    const work = tmp("tg-");
    const files = { "@anthropic-ai/claude-agent-sdk": tgz(work, "sdk"), "@anthropic-ai/claude-agent-sdk-linux-x64": tgz(work, "claude", true) };
    const evil: typeof fetch = (async (url: string) => {
      const r = await fakeRegistry(files, [])(url);
      return url.startsWith("https://t/") ? new Response("tampered") : r;
    }) as unknown as typeof fetch;
    await expect(prepareRuntime({ res: bundledApp(), cache, target: "linux-x64", appVersion: "1.10.0", sdkVersion: "0.3.2", registry: "https://r", fetch: evil, platform: "linux" })).rejects.toThrow(/does not match its checksum/);
    expect(runtimeReady(runtimeDir(cache, "1.10.0", "0.3.2"))).toBe(false);
  });
});

describe("pruning", () => {
  it("keeps the current and the previous runtime, removes older ones and old leftovers, never a young partial", () => {
    const cache = tmp("cache-");
    const root = join(cache, "desktop");
    const mk = (name: string, ageH: number, ready = true) => {
      mkdirSync(join(root, name), { recursive: true });
      if (ready) writeFileSync(join(root, name, "ready"), "");
      const t = new Date(Date.now() - ageH * 3_600_000);
      utimesSync(join(root, name), t, t);
    };
    mk("1.0.0-1", 100);
    mk("1.1.0-1", 50);
    mk("1.2.0-1", 1);
    mk("1.3.0-1", 0);
    mk("1.0.0-1.partial-old", 5, false);
    mk("1.3.0-1.partial-young", 0, false);
    pruneRuntimes(cache, "1.3.0-1", 1);
    expect(readdirSync(root).sort()).toEqual(["1.2.0-1", "1.3.0-1", "1.3.0-1.partial-young"]);
  });
});

describe("tar command", () => {
  it("is the system tar.exe on Windows (a GNU tar of Git for Windows reads C: as a host), tar elsewhere", () => {
    expect(tarCommand("win32", "C:\\Windows", () => true)).toMatch(/System32[\\/]tar\.exe$/);
    expect(tarCommand("win32", "C:\\Windows", () => false)).toBe("tar");
    expect(tarCommand("linux", undefined, () => true)).toBe("tar");
  });
});

describe("macOS quarantine (unsigned build: Gatekeeper blocked pty.node and the daemon exited)", () => {
  it("finds the app bundle of the resources folder and tells a translocated app", () => {
    expect(appBundle("/Applications/Claude UI.app/Contents/Resources/app")).toBe("/Applications/Claude UI.app");
    expect(appBundle("/repo/packages/claude-ui")).toBeUndefined();
    expect(translocated("/private/var/folders/x/T/AppTranslocation/ABC/d/Claude UI.app")).toBe(true);
    expect(translocated("/Applications/Claude UI.app")).toBe(false);
  });

  it.runIf(process.platform === "darwin")("removes the quarantine flag from every file of a folder", () => {
    const dir = tmp("quarantine-");
    mkdirSync(join(dir, "build", "Release"), { recursive: true });
    const pty = join(dir, "build", "Release", "pty.node");
    writeFileSync(pty, "x");
    spawnSync("xattr", ["-w", "com.apple.quarantine", "0081;00000000;Safari;", pty]);
    const flagged = () => spawnSync("xattr", ["-p", "com.apple.quarantine", pty]).status === 0;
    expect(flagged()).toBe(true);
    clearQuarantine([dir, join(dir, "missing")]);
    expect(flagged()).toBe(false);
  });
});

describe("the app's end of stdin", () => {
  /** A process that watches its stdin like desktop-boot.js and has `work` ms of other work. */
  const start = (work: number) => {
    const module = new URL("../src/desktop-boot.ts", import.meta.url).href;
    const code = `import(${JSON.stringify(module)}).then((m) => { m.onAppGone(process.stdin, () => process.exit(7)); console.log("ready"); setTimeout(() => {}, ${work}); })`;
    const child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "-e", code], { stdio: ["pipe", "pipe", "inherit"] });
    return { child, ready: new Promise((r) => child.stdout.once("data", r)), code: new Promise((r) => child.on("exit", r)) };
  };

  it("closed (the app crashed or was force-quit): the daemon is told to end", async () => {
    const p = start(60_000);
    await p.ready;
    p.child.stdin.end();
    expect(await p.code).toBe(7);
  });

  it("open: does not keep the boot script alive when the daemon has ended (the app would wait for a port retry that never comes)", async () => {
    expect(await start(50).code).toBe(0);
  });
});
