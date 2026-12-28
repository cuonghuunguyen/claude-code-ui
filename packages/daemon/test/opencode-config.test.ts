// @module-tag user-visible
// @module-tag slow
// The MCP servers dialog on OpenCode 1 (GH-864 slice 1) and OpenCode 2 (GH-864, the fake OpenCode 2 reads the project's config files as 2.3.0 does): reads and actions through the fake `opencode`, saved changes in the project's opencode.json(c).
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type ServerMessage } from "@claude-ui/protocol";
import { createProjects } from "../src/projects.ts";
import { createSettings } from "../src/settings.ts";
import type { CliRunner } from "../src/config.ts";
import { createDaemon } from "../src/server.ts";
import { fakeQuery } from "./fake-query.ts";
import { fileURLToPath, pathToFileURL } from "node:url";

const BIN = fileURLToPath(new URL("./fixtures/opencode/fake-opencode-bin.mjs", import.meta.url));
const BIN2 = fileURLToPath(new URL("./fixtures/opencode2/fake-opencode2-bin.mjs", import.meta.url));
const QUESTION_TURN = fileURLToPath(new URL("./fixtures/opencode/turn-question.json", import.meta.url));
const TEXT_TURN = fileURLToPath(new URL("./fixtures/opencode/turn-text.json", import.meta.url));
const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const until = async (cond: () => boolean, ms = 8000) => {
  for (let i = 0; i < ms / 25 && !cond(); i++) await new Promise((r) => setTimeout(r, 25));
  expect(cond()).toBe(true);
};
const REPLY_MS = process.platform === "win32" ? 60_000 : 8000;
const TEST_MS = process.platform === "win32" ? 90_000 : 30_000;
const cleanups: (() => void)[] = [];
// Last in, first out: a test's own env restore runs after the one of `boot`.
afterEach(() => cleanups.splice(0).reverse().forEach((c) => c()));

const FILE = `{
  // keep this comment
  "theme": "x",
  "mcp": {
    "echo": { "type": "local", "command": ["node", "echo.mjs"] },
    "broken": { "type": "local", "command": ["/nonexistent-bin"] },
    "off": { "type": "local", "command": ["node", "off.mjs"], "enabled": false },
    "oauthy": { "type": "remote", "url": "http://127.0.0.1:1/oauth" }
  }
}
`;

async function boot(o: { config?: object; file?: string; fileName?: string; env?: Record<string, string>; mcpWaitMs?: number; orchestration?: boolean; /** The fake OpenCode 2 binary. */ v2?: boolean; /** More of the fake's data file (OpenCode 2: `skills`). */ data?: object; /** The user's global config file (`<root>/xdg/opencode/<globalName>`, written before OpenCode starts). */ global?: string; globalName?: string; /** The Claude CLI of the daemon (default: the real binary). */ cli?: CliRunner; /** The browser is on another machine and uses `https://box.example.com`. */ remote?: boolean; /** Whether OpenCode 1 can listen on the port of a redirect address. */ portUsable?: boolean } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "occ-")));
  const project = join(root, "project");
  mkdirSync(project, { recursive: true });
  if (o.file !== undefined) writeFileSync(join(project, o.fileName ?? "opencode.jsonc"), o.file);
  const logFile = join(root, "fake.log");
  const dataFile = join(root, "data.json");
  writeFileSync(dataFile, JSON.stringify({ sessions: [], messages: {}, ...(o.config && { config: o.config }), ...o.data }));
  const env: Record<string, string> = { FAKE_OPENCODE_LOG: logFile, FAKE_OPENCODE_DATA: dataFile, FAKE_OPENCODE_SCRIPT: "", XDG_CONFIG_HOME: join(root, "xdg"), ...(o.v2 && { FAKE_OPENCODE2_DATA: dataFile, FAKE_OPENCODE2_SCRIPT: "", FAKE_OPENCODE2_PROJECT_CONFIG: "1" }), ...o.env };
  if (o.global !== undefined) {
    mkdirSync(join(root, "xdg", "opencode"), { recursive: true });
    writeFileSync(join(root, "xdg", "opencode", o.globalName ?? "opencode.jsonc"), o.global);
  }
  // The daemon reads the global config folder of its own process: never the real one.
  // A test that already set its own (a `.../occ-<x>/xdg` folder) keeps it.
  const prevXdg = process.env.XDG_CONFIG_HOME;
  if (!/[\\/]occ-[^\\/]+[\\/]xdg$/.test(prevXdg ?? "")) {
    process.env.XDG_CONFIG_HOME = join(root, "xdg");
    cleanups.push(() => (prevXdg === undefined ? delete process.env.XDG_CONFIG_HOME : (process.env.XDG_CONFIG_HOME = prevXdg)));
  }
  const appSettings = createSettings();
  appSettings.set({ terminalAccess: { enabled: false }, inlineTask: { enabled: false }, fork: { enabled: false }, ...(o.orchestration && { orchestration: { enabled: true, workerCap: 20 } }) } as never);
  const http = createDaemon({
    webRoot: root,
    roots: [root],
    query: fakeQuery as never,
    token,
    projects: (() => {
      const p = createProjects();
      p.open(project);
      return p;
    })(),
    appSettings,
    settingsFile: join(root, "sessions.json"),
    claudeDir: join(root, "claude"),
    projectsDir: join(root, "claude", "projects"),
    uploadSweepMs: 0,
    ...(o.remote && { hostnames: ["box.example.com"] }),
    modelListWaitMs: 0,
    ...(o.cli && { cli: o.cli }),
    opencode: { command: [process.execPath, o.v2 ? BIN2 : BIN], env: () => env, listWaitMs: 500, ...(o.mcpWaitMs !== undefined && { mcpWaitMs: o.mcpWaitMs }), ...(o.portUsable !== undefined && { portUsable: async () => o.portUsable! }) },
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const port = (http.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], o.remote ? { origin: "https://box.example.com", headers: { host: "box.example.com" } } : { origin: `http://127.0.0.1:${port}` });
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once("open", r));
  let n = 0;
  const request = async (msg: object) => {
    const reqId = `r${++n}`;
    ws.send(JSON.stringify({ ...msg, reqId }));
    await until(() => inbox.some((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId), REPLY_MS);
    return inbox.find((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId) as { type: "reply"; result: any } | { type: "error"; code: string; message: string };
  };
  const ok = async (msg: object) => {
    const r = await request(msg);
    if (r.type === "error") throw new Error(`${r.code}: ${r.message}`);
    return r.result;
  };
  const log = () => {
    try {
      return readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>);
    } catch {
      return [];
    }
  };
  const requests = (method: string, path: RegExp | string) => log().filter((l) => l.type === "request" && l.method === method && (typeof path === "string" ? l.path === path : path.test(l.path)));
  cleanups.push(() => (ws.close(), http.close()));
  const mcp = (msg: object) => ok({ cwd: project, engine: "opencode", ...msg });
  const plugins = (msg: object) => ok({ cwd: project, engine: "opencode", ...msg });
  const serverPort = () => log().find((l) => l.type === "start")!.port as number;
  const names = (r: { servers: { name: string }[] }) => r.servers.map((s) => s.name).sort();
  const starts = () => log().filter((l) => l.type === "start").length;
  /** The sign-in page sends the browser to claude-ui's callback page. */
  const comeBack = (query: string) =>
    new Promise<string>((resolve) =>
      get(`http://127.0.0.1:${port}/mcp/callback?${query}`, { headers: { host: "box.example.com" } }, (res) => {
        let body = "";
        res.on("data", (d) => (body += d));
        res.on("end", () => resolve(body));
      }),
    );
  return { comeBack, root, project, ok, request, starts, global: (f = "opencode.jsonc") => readFileSync(join(root, "xdg", "opencode", f), "utf8"), requests, inbox, log, mcp, plugins, port: serverPort, names, file: (f = "opencode.jsonc") => readFileSync(join(project, f), "utf8") };
}

describe("OpenCode MCP servers dialog", { timeout: TEST_MS }, () => {
  it("mcp.list on an OpenCode session lists the project servers with status and scope and leaves out the daemon's own servers", async () => {
    const d = await boot({ file: FILE, orchestration: true });
    const id: string = (await d.ok({ type: "session.create", cwd: d.project, engine: "opencode" })).session.id;
    await until(() => d.requests("POST", "/mcp").some((r) => /^orchestration-/.test(r.body.name)));
    const r = await d.ok({ type: "mcp.list", cwd: d.project, sessionId: id });
    expect(d.names(r)).toEqual(["broken", "echo", "oauthy", "off"]);
    const by = Object.fromEntries(r.servers.map((s: any) => [s.name, s]));
    expect(by.echo).toMatchObject({ status: "connected", scope: "project", config: { type: "stdio", command: "node" } });
    expect(by.broken).toMatchObject({ status: "failed", error: "spawn failed" });
    expect(by.off.status).toBe("disabled");
    expect(by.oauthy).toMatchObject({ status: "needs-auth", config: { type: "http", url: "http://127.0.0.1:1/oauth" } });
  });

  it("mcp.list from the new-session tab with engine opencode reads OpenCode; without engine it reads Claude", async () => {
    const d = await boot({ file: FILE });
    await d.mcp({ type: "mcp.list" });
    expect(d.requests("GET", "/mcp")).toHaveLength(1);
    // No engine and no session: Claude's config query answers (or fails here), OpenCode is not asked again.
    await d.request({ type: "mcp.list", cwd: d.project });
    expect(d.requests("GET", "/mcp")).toHaveLength(1);
  });

  it("mcp.toggle off writes enabled false into opencode.json keeping its comments and disconnects at once", async () => {
    const d = await boot({ file: FILE });
    const r = await d.mcp({ type: "mcp.toggle", name: "echo", enabled: false });
    expect(d.requests("POST", "/mcp/echo/disconnect")).toHaveLength(1);
    expect(r.servers.find((s: any) => s.name === "echo").status).toBe("disabled");
    const text = d.file();
    expect(text).toContain("// keep this comment");
    expect(JSON.parse(text.replace(/^\s*\/\/.*$/gm, "")).mcp.echo).toMatchObject({ enabled: false });
    await d.mcp({ type: "mcp.toggle", name: "echo", enabled: true });
    expect(d.requests("POST", "/mcp/echo/connect")).toHaveLength(1);
  });

  it("mcp.add and mcp.remove edit the project file; remove disposes the folder only when no session is busy", async () => {
    const d = await boot({ file: FILE, fileName: "opencode.json" });
    const added = await d.mcp({ type: "mcp.add", name: "tool", scope: "project", config: { transport: "stdio", command: "node", args: ["t.mjs"], env: ["K=v"] } });
    expect(d.names(added)).toContain("tool");
    expect(JSON.parse(d.file("opencode.json").replace(/^\s*\/\/.*$/gm, "")).mcp.tool).toEqual({ type: "local", command: ["node", "t.mjs"], environment: { K: "v" } });
    expect(d.requests("POST", "/mcp").find((r) => r.body.name === "tool")!.body.config.command).toEqual(["node", "t.mjs"]);
    // Busy: the file is edited, no dispose, the server is hidden and the reply says it was not applied.
    const id: string = (await d.ok({ type: "session.create", cwd: d.project, engine: "opencode" })).session.id;
    await fetch(`http://127.0.0.1:${d.log().find((l) => l.type === "start")!.port}/__status`, { method: "POST", body: JSON.stringify({ sessionId: id, status: { type: "busy" } }) });
    const busy = await d.mcp({ type: "mcp.remove", name: "tool", scope: "project" });
    expect(JSON.parse(d.file("opencode.json").replace(/^\s*\/\/.*$/gm, "")).mcp.tool).toBeUndefined();
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
    expect(busy.applied).toBe(false);
    expect(d.names(busy)).not.toContain("tool");
    // Idle: a remove disposes.
    await fetch(`http://127.0.0.1:${d.log().find((l) => l.type === "start")!.port}/__status`, { method: "POST", body: JSON.stringify({ sessionId: id }) });
    const idle = await d.mcp({ type: "mcp.remove", name: "echo", scope: "project" });
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(1);
    expect(idle.applied).toBeUndefined();
    expect(d.names(idle)).not.toContain("echo");
  });

  const GLOBAL = `{
  // keep the user comment
  "mcp": { "gseed": { "type": "local", "command": ["node", "g.mjs"] } }
}
`;
  it("mcp.add and mcp.remove with scope user edit the global file keeping its comment, run the server in the folder and restart OpenCode so every folder reads the file", async () => {
    const d = await boot({ file: FILE, fileName: "opencode.json", global: GLOBAL });
    const listed = await d.mcp({ type: "mcp.list" });
    expect(listed.servers.find((s: any) => s.name === "gseed")).toMatchObject({ scope: "user", config: { type: "stdio", command: "node" } });
    expect(d.starts()).toBe(1);
    const project = d.file("opencode.json");
    const added = await d.mcp({ type: "mcp.add", name: "gnew", scope: "user", config: { transport: "http", url: "http://127.0.0.1:1/mcp", headers: [] } });
    expect(d.global()).toContain("// keep the user comment");
    expect(jsonOf(d.global()).mcp.gnew).toEqual({ type: "remote", url: "http://127.0.0.1:1/mcp" });
    expect(d.file("opencode.json")).toBe(project);
    expect(added.servers.find((s: any) => s.name === "gnew")).toMatchObject({ scope: "user", config: { type: "http", url: "http://127.0.0.1:1/mcp" } });
    expect(d.requests("POST", "/mcp").some((r) => r.body.name === "gnew")).toBe(true);
    expect(d.starts()).toBe(2);
    expect(await d.request({ type: "mcp.add", cwd: d.project, engine: "opencode", name: "gnew", scope: "user", config: { transport: "http", url: "http://127.0.0.1:1/m", headers: [] } })).toMatchObject({ type: "error", code: "already_exists" });
    const removed = await d.mcp({ type: "mcp.remove", name: "gseed", scope: "user" });
    expect(jsonOf(d.global()).mcp.gseed).toBeUndefined();
    expect(jsonOf(d.global()).mcp.gnew).toBeDefined();
    expect(d.global()).toContain("// keep the user comment");
    expect(d.names(removed)).not.toContain("gseed");
    expect(d.names(removed)).toContain("gnew");
    expect(d.starts()).toBe(3);
    expect(await d.request({ type: "mcp.remove", cwd: d.project, engine: "opencode", name: "echo", scope: "user" })).toMatchObject({ type: "error", code: "invalid_input" });
    expect(await d.request({ type: "mcp.add", cwd: d.project, engine: "opencode", name: "x", scope: "local", config: { transport: "http", url: "http://127.0.0.1:1/m", headers: [] } })).toMatchObject({ type: "error", code: "invalid_input" });
  });

  it("a global file that does not parse refuses a user-scope add and remove and is not written", async () => {
    const d = await boot({ file: FILE, fileName: "opencode.json", global: "{ broken", globalName: "config.json" });
    writeFileSync(join(d.root, "xdg", "opencode", "opencode.jsonc"), GLOBAL);
    for (const msg of [{ type: "mcp.add", name: "gseed", scope: "user", config: { transport: "http", url: "http://127.0.0.1:1/m", headers: [] } }, { type: "mcp.remove", name: "gseed", scope: "user" }])
      expect(await d.request({ cwd: d.project, engine: "opencode", ...msg })).toMatchObject({ type: "error", code: "config_invalid" });
    expect(d.global("opencode.jsonc")).toBe(GLOBAL);
  });

  it("mcp.add with scope user while a turn runs does not restart OpenCode (nothing is cancelled); it restarts when the turn ended and tells the dialogs", async () => {
    // The turn waits for the answer to a question: it runs until it is interrupted.
    const d = await boot({ file: FILE, fileName: "opencode.json", global: GLOBAL, env: { FAKE_OPENCODE_SCRIPT: QUESTION_TURN } });
    const id: string = (await d.ok({ type: "session.create", cwd: d.project, engine: "opencode" })).session.id;
    await d.ok({ type: "session.prompt", sessionId: id, text: "hi" });
    await d.mcp({ type: "mcp.add", name: "gnew", scope: "user", config: { transport: "http", url: "http://127.0.0.1:1/mcp", headers: [] } });
    expect(jsonOf(d.global()).mcp.gnew).toBeDefined();
    expect(d.starts()).toBe(1);
    await d.ok({ type: "session.interrupt", sessionId: id });
    await until(() => d.starts() === 2);
    await until(() => d.inbox.some((m) => m.type === "config.changed" && m.kind === "mcp" && m.cwd === d.project));
  });

  it("a restart of OpenCode waits while an MCP sign-in is in flight", async () => {
    const d = await boot({ file: FILE, fileName: "opencode.json", global: GLOBAL, env: { FAKE_OPENCODE_AUTH_MS: "60000" } });
    await d.mcp({ type: "mcp.list" });
    // The local sign-in answers "waiting for the browser" at once while OpenCode's request stays open.
    expect(await d.ok({ type: "mcp.authenticate", cwd: d.project, engine: "opencode", name: "oauthy", local: true })).toBeDefined();
    await d.mcp({ type: "mcp.add", name: "gnew", scope: "user", config: { transport: "http", url: "http://127.0.0.1:1/mcp", headers: [] } });
    expect(d.starts()).toBe(1);
  });

  it("a slow GET /mcp answers pending within the caller timer and is never aborted", async () => {
    const d = await boot({ file: FILE, env: { FAKE_OPENCODE_MCP_LOAD_MS: "1500" }, mcpWaitMs: 200 });
    const first = await d.mcp({ type: "mcp.list" });
    expect(first.servers.map((s: any) => [s.name, s.status]).sort()).toEqual([["broken", "pending"], ["echo", "pending"], ["oauthy", "pending"], ["off", "disabled"]]);
    // The read went on: the folder is not marked broken, a later list shows the real states.
    await new Promise((r) => setTimeout(r, 1600));
    const later = await d.mcp({ type: "mcp.list" });
    expect(later.servers.find((s: any) => s.name === "echo").status).toBe("connected");
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  it("mcp.oauthCallback sends the code of the pasted URL to OpenCode", async () => {
    const d = await boot({ file: FILE });
    await d.mcp({ type: "mcp.oauthCallback", name: "oauthy", callbackUrl: "http://127.0.0.1:19876/mcp/oauth/callback?code=abc123&state=fake" });
    expect(d.requests("POST", "/mcp/oauthy/auth/callback")[0]!.body).toEqual({ code: "abc123" });
    const bad = await d.request({ type: "mcp.oauthCallback", cwd: d.project, engine: "opencode", name: "oauthy", callbackUrl: "http://127.0.0.1:19876/x" });
    expect(bad.type).toBe("error");
  });

  const OAUTHY = { type: "remote", url: "http://127.0.0.1:1/oauth" };

  it("signs in through claude-ui's page and puts the server's configuration back", async () => {
    const d = await boot({ file: FILE, remote: true, portUsable: true });
    const auth = await d.mcp({ type: "mcp.authenticate", name: "oauthy" });
    expect(await d.comeBack("code=abc&state=fake")).toContain("Signed in");
    expect(await d.ok({ type: "mcp.authResult", id: auth.callback })).toEqual({ state: "done" });
    const posts = d.requests("POST", "/mcp").filter((r) => r.body.name === "oauthy").map((r) => r.body.config);
    expect(posts).toEqual([{ ...OAUTHY, oauth: { redirectUri: "https://box.example.com/mcp/callback" } }, OAUTHY]);
    expect(d.requests("POST", "/mcp/oauthy/auth/callback")[0]!.body).toEqual({ code: "abc" });
    expect(d.file()).toBe(FILE);
  });

  it("waits for a slow code exchange and restores the configuration after it", { tags: ["regression"] }, async () => {
    const d = await boot({ file: FILE, remote: true, portUsable: true, mcpWaitMs: 100, env: { FAKE_OPENCODE_CALLBACK_MS: "600" } });
    await d.mcp({ type: "mcp.authenticate", name: "oauthy" });
    expect(await d.comeBack("code=abc&state=fake")).toContain("Signed in");
    const order = d.log().filter((l) => l.type === "request" && l.method === "POST" && (l.path === "/mcp/oauthy/auth/callback" || (l.path === "/mcp" && l.body.name === "oauthy"))).map((l) => l.path);
    expect(order).toEqual(["/mcp", "/mcp/oauthy/auth/callback", "/mcp"]);
  });

  it("keeps the pasted address when OpenCode cannot listen on the port", async () => {
    const d = await boot({ file: FILE, remote: true, portUsable: false });
    const auth = await d.mcp({ type: "mcp.authenticate", name: "oauthy" });
    expect(auth).toEqual({ requiresUserAction: true, authUrl: "http://127.0.0.1:1/oauth/authorize?state=fake" });
    expect(d.requests("POST", "/mcp")).toHaveLength(0);
  });

  it("reports a sign-in OpenCode does not accept as an error", async () => {
    const d = await boot({ file: FILE, env: { FAKE_OPENCODE_AUTH_STATUS: "needs_auth" } });
    const r = await d.request({ type: "mcp.oauthCallback", cwd: d.project, engine: "opencode", name: "oauthy", callbackUrl: "http://127.0.0.1:19876/mcp/oauth/callback?code=bad&state=fake" });
    expect(r).toMatchObject({ type: "error", code: "login_failed" });
  });

  it("mcp.authenticate uses /authenticate for a browser on the daemon machine", async () => {
    const d = await boot({ file: FILE, env: { FAKE_OPENCODE_AUTH_MS: "1500" } });
    const r = await d.mcp({ type: "mcp.authenticate", name: "oauthy" });
    expect(r).toEqual({ requiresUserAction: true, opened: true });
    expect(d.requests("POST", "/mcp/oauthy/auth/authenticate")).toHaveLength(1);
    expect(d.requests("POST", "/mcp/oauthy/auth")).toHaveLength(0);
  });

  it("an edit never touches a project file that does not parse", async () => {
    const bad = `{ // mine\n  "mcp": { "a": \n`;
    const d = await boot({ file: bad });
    const r = await d.request({ type: "mcp.toggle", cwd: d.project, engine: "opencode", name: "a", enabled: false });
    expect(r).toMatchObject({ type: "error", code: "config_invalid" });
    expect(d.file()).toBe(bad);
  });

  it("an edit of a symlinked opencode.json updates the link target and keeps the link", async () => {
    const d = await boot();
    const target = join(d.root, "dotfiles-opencode.json");
    writeFileSync(target, FILE);
    symlinkSync(target, join(d.project, "opencode.json"));
    await d.mcp({ type: "mcp.toggle", name: "echo", enabled: false });
    expect(lstatSync(join(d.project, "opencode.json")).isSymbolicLink()).toBe(true);
    expect(readFileSync(target, "utf8")).toContain('"enabled": false');
  });

  it("mcp.list still answers when GET /config fails", async () => {
    const d = await boot({ file: FILE });
    await d.mcp({ type: "mcp.list" });
    const port = d.log().find((l) => l.type === "start")!.port;
    await fetch(`http://127.0.0.1:${port}/__fail`, { method: "POST", body: JSON.stringify({ path: "/config" }) });
    const r = await d.mcp({ type: "mcp.list" });
    expect(d.names(r)).toEqual(["broken", "echo", "oauthy", "off"]);
    expect(r.servers.find((s: any) => s.name === "echo").config).toBeUndefined();
  });

  it("mcp.add in a project without an opencode.json creates it", async () => {
    const d = await boot();
    await d.mcp({ type: "mcp.add", name: "tool", scope: "project", config: { transport: "http", url: "http://127.0.0.1:1/mcp", headers: [] } });
    expect(JSON.parse(d.file("opencode.json")).mcp.tool).toEqual({ type: "remote", url: "http://127.0.0.1:1/mcp" });
  });
});

const V2_FILE = `{
  "mcp": { "servers": {
    "echo": { "type": "local", "command": ["node", "echo.mjs"] },
    "off": { "type": "local", "command": ["node", "off.mjs"], "disabled": true }
  } },
  "permissions": [{ "action": "shell", "resource": "*", "effect": "ask" }]
}
`;
const USER_FILE = `{ "mcp": { "globalsrv": { "type": "remote", "url": "http://127.0.0.1:1/global" } } }\n`;
const jsonOf = (text: string) => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ""));

describe("OpenCode 2 MCP servers dialog", { timeout: TEST_MS }, () => {
  const bootV2 = async (file: string, fileName = "opencode.json", remote = false) => {
    const d = await boot({ v2: true, file, fileName, remote });
    mkdirSync(join(d.root, "xdg", "opencode"), { recursive: true });
    writeFileSync(join(d.root, "xdg", "opencode", "opencode.json"), USER_FILE);
    return d;
  };

  it("mcp.list reads the servers of both config shapes with status and scope, the user's servers as user scope, and no server of the daemon", async () => {
    const d = await bootV2(`{ "mcp": { "echo": { "type": "local", "command": ["node", "echo.mjs"] }, "broken": { "type": "local", "command": ["/nonexistent-bin"] }, "oauthy": { "type": "remote", "url": "http://127.0.0.1:1/oauth" }, "off": { "type": "local", "command": ["node", "x"], "enabled": false } } }`);
    const r = await d.mcp({ type: "mcp.list" });
    expect(d.names(r)).toEqual(["broken", "echo", "globalsrv", "oauthy", "off"]);
    const by = Object.fromEntries(r.servers.map((s: any) => [s.name, s]));
    expect(by.echo).toMatchObject({ status: "connected", scope: "project", config: { type: "stdio", command: "node" } });
    expect(by.broken).toMatchObject({ status: "failed", error: "spawn /nonexistent-bin ENOENT" });
    expect(by.off.status).toBe("disabled");
    expect(by.oauthy).toMatchObject({ status: "needs-auth", config: { type: "http", url: "http://127.0.0.1:1/oauth" } });
    expect(by.globalsrv).toMatchObject({ status: "connected", scope: "user" });
    expect(d.requests("GET", "/api/mcp")[0]!.query!["location[directory]"]).toBe(d.project);
  });

  it("mcp.list leaves out the daemon's own servers in OpenCode", async () => {
    const d = await boot({ v2: true, file: V2_FILE, fileName: "opencode.json", orchestration: true });
    await d.ok({ type: "session.create", cwd: d.project, engine: "opencode" });
    await until(() => d.requests("PUT", /^\/api\/experimental\/mcp\/orchestration-/).length > 0);
    expect(d.names(await d.mcp({ type: "mcp.list" }))).toEqual(["echo", "off"]);
  });

  it.each([
    ["an OpenCode 1 file", `{\n  // keep this comment\n  "mcp": { "echo": { "type": "local", "command": ["node", "echo.mjs"] } }\n}\n`, "opencode.jsonc", (t: any) => t.mcp.echo.enabled],
    ["an OpenCode 2 file", V2_FILE, "opencode.json", (t: any) => !t.mcp.servers.echo.disabled],
  ])("mcp.toggle in %s writes the switch into the file and connects or disconnects at once", async (_n, file, name, enabledIn) => {
    const d = await bootV2(file, name);
    const off = await d.mcp({ type: "mcp.toggle", name: "echo", enabled: false });
    expect(d.requests("POST", "/api/experimental/mcp/echo/disconnect")).toHaveLength(1);
    expect(off.servers.find((s: any) => s.name === "echo").status).toBe("disabled");
    const text = d.file(name);
    if (name === "opencode.jsonc") expect(text).toContain("keep this comment");
    expect(enabledIn(jsonOf(text))).toBe(false);
    await d.mcp({ type: "mcp.toggle", name: "echo", enabled: true });
    expect(d.requests("POST", "/api/experimental/mcp/echo/connect")).toHaveLength(1);
    expect(enabledIn(jsonOf(d.file(name)))).toBe(true);
    expect(d.requests("POST", "/api/location/reload")).toHaveLength(0);
  });

  it("mcp.toggle of a server of the user's config only switches it at runtime: OpenCode 2 drops a file entry that holds only the switch", async () => {
    const d = await bootV2(V2_FILE);
    const r = await d.mcp({ type: "mcp.toggle", name: "globalsrv", enabled: false });
    expect(r.servers.find((s: any) => s.name === "globalsrv").status).toBe("disabled");
    expect(d.requests("POST", "/api/experimental/mcp/globalsrv/disconnect")).toHaveLength(1);
    expect(d.file("opencode.json")).toBe(V2_FILE);
  });

  it.each([
    ["an OpenCode 1 file", `{ "mcp": { "echo": { "type": "local", "command": ["node", "echo.mjs"] } } }`, (t: any) => t.mcp],
    ["an OpenCode 2 file", V2_FILE, (t: any) => t.mcp.servers],
    ["no file", undefined, (t: any) => t.mcp],
  ])("mcp.add and mcp.remove in %s edit the project file with its own keys and use the runtime MCP routes, with no folder reload", async (_n, file, servers) => {
    const d = await bootV2(file ?? "{}", "opencode.json");
    await d.mcp({ type: "mcp.list" }); // the dialog lists first: OpenCode has loaded the folder before the file changes
    const added = await d.mcp({ type: "mcp.add", name: "tool", scope: "project", config: { transport: "stdio", command: "node", args: ["t.mjs"], env: ["K=v"] } });
    expect(servers(jsonOf(d.file("opencode.json"))).tool).toEqual({ type: "local", command: ["node", "t.mjs"], environment: { K: "v" } });
    expect(d.requests("PUT", "/api/experimental/mcp/tool")[0]!.body.config).toEqual({ type: "local", command: ["node", "t.mjs"], environment: { K: "v" } });
    // The first list after the add already has the server's type and command (the dialog's Authenticate reason needs the type), though OpenCode's documents were not read again.
    expect(added.servers.find((s: any) => s.name === "tool")).toMatchObject({ status: "connected", scope: "project", config: { type: "stdio", command: "node" } });
    const dup = await d.request({ type: "mcp.add", cwd: d.project, engine: "opencode", name: "tool", scope: "project", config: { transport: "http", url: "http://127.0.0.1:1/m", headers: [] } });
    expect(dup).toMatchObject({ type: "error", code: "already_exists" });
    const removed = await d.mcp({ type: "mcp.remove", name: "tool", scope: "project" });
    expect(servers(jsonOf(d.file("opencode.json"))).tool).toBeUndefined();
    expect(d.requests("DELETE", "/api/experimental/mcp/tool")).toHaveLength(1);
    expect(d.names(removed)).not.toContain("tool");
    expect(removed.applied).toBeUndefined();
    expect(d.requests("POST", "/api/location/reload")).toHaveLength(0);
  });

  it.each([
    ["an OpenCode 1 file", USER_FILE, (t: any) => t.mcp],
    ["an OpenCode 2 file", `{ "mcp": { "servers": { "globalsrv": { "type": "remote", "url": "http://127.0.0.1:1/global" } } } }\n`, (t: any) => t.mcp.servers],
  ])("mcp.add and mcp.remove with scope user edit the user's file in %s keys, use the runtime routes and ask the locations to reload", async (_n, text, servers) => {
    const d = await boot({ v2: true, file: V2_FILE, fileName: "opencode.json", global: text, globalName: "opencode.json" });
    const project = d.file("opencode.json");
    const listed = await d.mcp({ type: "mcp.list" });
    expect(listed.servers.find((s: any) => s.name === "globalsrv")).toMatchObject({ scope: "user" });
    const added = await d.mcp({ type: "mcp.add", name: "gtool", scope: "user", config: { transport: "stdio", command: "node", args: ["t.mjs"], env: [] } });
    expect(servers(jsonOf(d.global("opencode.json"))).gtool).toEqual({ type: "local", command: ["node", "t.mjs"] });
    expect(d.file("opencode.json")).toBe(project);
    expect(d.requests("PUT", "/api/experimental/mcp/gtool")).toHaveLength(1);
    expect(added.servers.find((s: any) => s.name === "gtool")).toMatchObject({ scope: "user", config: { type: "stdio", command: "node" } });
    expect(d.requests("POST", "/api/location/reload")).toHaveLength(1);
    const removed = await d.mcp({ type: "mcp.remove", name: "globalsrv", scope: "user" });
    expect(servers(jsonOf(d.global("opencode.json"))).globalsrv).toBeUndefined();
    expect(d.requests("DELETE", "/api/experimental/mcp/globalsrv")).toHaveLength(1);
    expect(d.names(removed)).not.toContain("globalsrv");
    expect(d.requests("POST", "/api/location/reload")).toHaveLength(2);
    expect(await d.request({ type: "mcp.remove", cwd: d.project, engine: "opencode", name: "globalsrv", scope: "user" })).toMatchObject({ type: "error", code: "invalid_input" });
  });

  it("an MCP server that needs sign-in is signed in through the OAuth attempt of its integration (authenticate gives the page, the list polls the attempt until it connects), and clearAuth signs it out", async () => {
    const d = await bootV2(`{ "mcp": { "servers": { "remote": { "type": "remote", "url": "http://127.0.0.1:1/oauth" } } } }`);
    const created = await d.ok({ type: "session.create", cwd: d.project, engine: "opencode" });
    expect(created.session.capabilities.config.gaps.mcpAuth).toBeUndefined();
    const status = async () => (await d.mcp({ type: "mcp.list" })).servers.find((s: any) => s.name === "remote").status;
    expect(await status()).toBe("needs-auth");
    const auth = await d.mcp({ type: "mcp.authenticate", name: "remote" });
    expect(auth).toMatchObject({ requiresUserAction: true, authUrl: expect.stringContaining("provider=mcp-remote") });
    expect(d.requests("POST", "/api/integration/mcp-remote/connect/oauth")).toHaveLength(1);
    expect(await status()).toBe("needs-auth"); // first read of the attempt: pending
    expect(await status()).toBe("connected"); // second: complete, the server connects
    expect(d.requests("POST", "/api/experimental/mcp/remote/connect").length).toBeGreaterThan(0);
    const out = await d.mcp({ type: "mcp.clearAuth", name: "remote" });
    expect(out.servers.find((s: any) => s.name === "remote").status).toBe("needs-auth");
    expect(d.requests("DELETE", /^\/api\/credential\//)).toHaveLength(1);
    expect(await d.request({ type: "mcp.authenticate", cwd: d.project, engine: "opencode", name: "echo" })).toMatchObject({ type: "error", code: "unsupported" });
  });

  const SIGN_IN = `{ "mcp": { "servers": { "remote": { "type": "remote", "url": "http://127.0.0.1:1/oauth" } } } }`;
  const PAGE = "https://box.example.com/mcp/callback";
  const complete = /^\/api\/integration\/mcp-remote\/connect\/oauth\/[^/]+\/complete$/;

  it("the whole pasted address goes to OpenCode 2", { tags: ["regression"] }, async () => {
    const d = await bootV2(SIGN_IN);
    await d.mcp({ type: "mcp.list" });
    await d.mcp({ type: "mcp.authenticate", name: "remote" });
    const pasted = "http://127.0.0.1:19877/mcp/oauth/callback?code=good&state=fake";
    await d.mcp({ type: "mcp.oauthCallback", name: "remote", callbackUrl: pasted });
    expect(d.requests("POST", complete)[0]!.body).toEqual({ code: pasted });
  });

  it("signs in through claude-ui's page and puts the server's configuration back", async () => {
    const d = await bootV2(SIGN_IN, "opencode.json", true);
    await d.mcp({ type: "mcp.list" });
    const auth = await d.mcp({ type: "mcp.authenticate", name: "remote" });
    expect(new URL(auth.authUrl).searchParams.get("redirect_uri")).toBe(PAGE);
    expect(await d.comeBack("code=good&state=fake")).toContain("Signed in");
    expect(await d.ok({ type: "mcp.authResult", id: auth.callback })).toEqual({ state: "done" });
    const puts = d.requests("PUT", "/api/experimental/mcp/remote").map((r) => r.body.config.oauth);
    expect(puts).toEqual([{ redirect_uri: PAGE, callback_port: expect.any(Number) }, undefined]);
    expect(d.file("opencode.json")).toBe(SIGN_IN);
  });

  it("shows why a sign-in attempt failed", async () => {
    const d = await bootV2(SIGN_IN);
    await d.mcp({ type: "mcp.list" });
    await d.mcp({ type: "mcp.authenticate", name: "remote" });
    const r = await d.request({ type: "mcp.oauthCallback", cwd: d.project, engine: "opencode", name: "remote", callbackUrl: "http://127.0.0.1:19877/mcp/oauth/callback?error=access_denied&state=fake" });
    expect(r).toMatchObject({ type: "error", code: "login_failed", message: "access_denied" });
  });

  it("mcp.reconnect disconnects and connects the server again", async () => {
    const d = await bootV2(V2_FILE);
    await d.mcp({ type: "mcp.reconnect", name: "echo" });
    expect(d.log().filter((l) => /\/mcp\/echo\/(dis)?connect$/.test(l.path ?? "")).map((l) => l.path)).toEqual(["/api/experimental/mcp/echo/disconnect", "/api/experimental/mcp/echo/connect"]);
  });
});

const SKILL_FILE = `{
  // keep this comment
  "permission": { "bash": "ask", "skill": { "*": "allow", "legacy": "deny", "team-docs": "allow", "team-*": "ask" } }
}
`;

describe("OpenCode skills dialog", { timeout: TEST_MS }, () => {
  /** A project with skills in the four places OpenCode reads; the user's global folder and ~/.claude/skills point into the test folder. */
  async function bootSkills(file: string | null = SKILL_FILE, mcpWaitMs?: number) {
    const d = await boot({ ...(file !== null && { file }), fileName: "opencode.jsonc", env: { FAKE_OPENCODE_CONFIG_CACHE: "1" }, ...(mcpWaitMs !== undefined && { mcpWaitMs }) });
    const home = join(d.root, "home");
    const xdg = join(d.root, "xdg");
    const saved = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME };
    process.env.HOME = home;
    process.env.XDG_CONFIG_HOME = xdg;
    cleanups.push(() => Object.entries(saved).forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v))));
    const places: [string, string[]][] = [
      [join(d.project, ".opencode/skills"), ["review", "legacy"]],
      [join(d.project, ".claude/skills"), ["team-docs"]],
      [join(xdg, "opencode/skills"), ["mine"]],
      [join(home, ".claude/skills"), ["shared"]],
    ];
    for (const [dir, names] of places)
      for (const n of names) {
        mkdirSync(join(dir, n), { recursive: true });
        writeFileSync(join(dir, n, "SKILL.md"), `---\nname: ${n}\n---\n`);
      }
    const skills = (msg: object = {}) => d.ok({ type: "skills.list", cwd: d.project, engine: "opencode", ...msg });
    const set = (name: string, state: string, msg: object = {}) => d.ok({ type: "skills.setState", cwd: d.project, engine: "opencode", name, state, ...msg });
    const states = (r: { skills: { name: string; state: string }[] }) => Object.fromEntries(r.skills.map((s) => [s.name, s.state]));
    const rules = () => JSON.parse(d.file().replace(/^\s*\/\/.*$/gm, "")).permission.skill as Record<string, string>;
    return { ...d, skills, set, states, rules };
  }

  it("skills.list on OpenCode shows where each skill comes from, no token count, and a denied skill as Off", async () => {
    const d = await bootSkills();
    const r = await d.skills();
    const by = Object.fromEntries(r.skills.map((s: any) => [s.name, s]));
    expect(by["customize-opencode"].source).toBe("built-in");
    expect([by.review.source, by.legacy.source, by["team-docs"].source]).toEqual(["project", "project", "project"]);
    expect(by.mine.source).toBe("user");
    expect(by.shared.source).toBe("external");
    expect(r.skills.some((s: any) => "tokens" in s)).toBe(false);
    // `*` allow, `legacy` deny, then `team-docs` allow and `team-*` ask: the last matching rule wins, so team-docs is Ask.
    expect(d.states(r)).toMatchObject({ review: "on", legacy: "off", "team-docs": "ask", mine: "on", "customize-opencode": "on" });
    expect(by.legacy).toMatchObject({ advertised: true, displayName: "legacy" });
  });

  it("skills.setState writes the skill rule last in opencode.json, keeps the file and the list shows the new state", async () => {
    const d = await bootSkills();
    const ask = await d.set("review", "ask");
    expect(d.states(ask).review).toBe("ask");
    expect(ask.confirmed).toBe(true);
    expect(Object.entries(d.rules()).at(-1)).toEqual(["review", "ask"]);
    expect(d.file()).toContain("// keep this comment");
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(1);
    // Off after Ask: the old exact rule is replaced, never duplicated.
    const off = await d.set("review", "off");
    expect(d.states(off).review).toBe("off");
    expect(Object.keys(d.rules()).filter((k) => k === "review")).toHaveLength(1);
    // On with `*` allow behind it: the exact rule is removed.
    const on = await d.set("review", "on");
    expect(d.states(on).review).toBe("on");
    expect(d.rules()).not.toHaveProperty("review");
    // On under a `team-*` ask pattern needs its own allow rule after the pattern (the old exact rule sat before it and lost).
    const team = await d.set("team-docs", "on");
    expect(d.states(team)["team-docs"]).toBe("on");
    expect(Object.entries(d.rules()).at(-1)).toEqual(["team-docs", "allow"]);
  });

  it("skills.setState refuses a file whose permission is one string and writes nothing", async () => {
    const d = await bootSkills(`{ "permission": "allow" }\n`);
    const r = await d.request({ type: "skills.setState", cwd: d.project, engine: "opencode", name: "review", state: "off" });
    expect(r).toMatchObject({ type: "error", code: "invalid_input" });
    expect(d.file()).toBe(`{ "permission": "allow" }\n`);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  it("skills.setState creates opencode.json when the project has none", async () => {
    const d = await bootSkills(null);
    const r = await d.set("review", "off");
    expect(d.states(r).review).toBe("off");
    expect(JSON.parse(d.file("opencode.json")).permission).toEqual({ skill: { review: "deny" } });
  });
  it("skills.list answers a retryable error within the caller timer and never aborts the read", async () => {
    const d = await bootSkills(SKILL_FILE, 200);
    // Warm up: a cold start of the fake OpenCode can take longer than the 200 ms wait, so its first lists may answer opencode_loading.
    for (let i = 0; (await d.request({ type: "skills.list", cwd: d.project, engine: "opencode" })).type === "error"; i++) expect(i).toBeLessThan(20);
    const port = d.log().find((l) => l.type === "start")!.port;
    await fetch(`http://127.0.0.1:${port}/__delay`, { method: "POST", body: JSON.stringify({ path: "/skill", ms: 800 }) });
    const t0 = Date.now();
    expect(await d.request({ type: "skills.list", cwd: d.project, engine: "opencode" })).toMatchObject({ type: "error", code: "opencode_loading" });
    expect(Date.now() - t0).toBeLessThan(700);
    // The read went on (no 499, no dispose): the next list answers.
    await new Promise((r) => setTimeout(r, 900));
    expect(d.states(await d.skills()).review).toBe("on");
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });
});

const PLUGIN_FILE = `{
  // keep this comment
  "theme": "x",
  "plugin": [
    "listed-one",
    ["opts-plugin", { "k": 1 }],
    "listed-two"
  ]
}
`;
const strip = (text: string) => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ""));

describe("OpenCode Plugins dialog", { timeout: TEST_MS }, () => {
  it("plugins.install on OpenCode appends the spec to the project plugin list and plugins.uninstall removes only that entry", async () => {
    const d = await boot({ file: PLUGIN_FILE, fileName: "opencode.json" });
    const added = await d.plugins({ type: "plugins.install", pluginId: " new-plugin ", scope: "project" });
    expect(added.reload).toEqual({ reloaded: 0, failed: [], errorCount: 0 });
    expect(d.file("opencode.json")).toContain("// keep this comment");
    expect(strip(d.file("opencode.json")).plugin).toEqual(["listed-one", ["opts-plugin", { k: 1 }], "listed-two", "new-plugin"]);
    // Idle folder: disposed so OpenCode loads the new list.
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(1);
    expect((await d.plugins({ type: "plugins.list" })).installed.map((p: any) => p.id)).toContain("new-plugin");
    await d.plugins({ type: "plugins.uninstall", pluginId: "opts-plugin", scope: "project" });
    expect(strip(d.file("opencode.json")).plugin).toEqual(["listed-one", "listed-two", "new-plugin"]);
    expect(d.file("opencode.json")).toContain("// keep this comment");
  });

  it("plugins.uninstall with scope user removes the plugin from the global file only, keeps its comment and restarts OpenCode; a folder plugin is still refused", async () => {
    const d = await boot({ file: PLUGIN_FILE, fileName: "opencode.json", global: `{\n  // keep the user comment\n  "plugin": ["gone-plugin", ["stay-plugin", { "k": 1 }]]\n}\n` });
    mkdirSync(join(d.project, ".opencode", "plugins"), { recursive: true });
    writeFileSync(join(d.project, ".opencode", "plugins", "auto.js"), "export default {};\n");
    const { installed } = await d.plugins({ type: "plugins.list" });
    expect(installed.find((p: any) => p.id === "gone-plugin")).toMatchObject({ scope: "user" });
    const project = d.file("opencode.json");
    const r = await d.plugins({ type: "plugins.uninstall", pluginId: "gone-plugin", scope: "user" });
    expect(r.applied).toBeUndefined();
    expect(d.global()).toContain("// keep the user comment");
    expect(jsonOf(d.global()).plugin).toEqual([["stay-plugin", { k: 1 }]]);
    expect(d.file("opencode.json")).toBe(project);
    // The next request starts the new server, which reads the global file again.
    expect((await d.plugins({ type: "plugins.list" })).installed.map((p: any) => p.id)).not.toContain("gone-plugin");
    expect(d.starts()).toBe(2);
    const folder = installed.find((p: any) => p.scope === "folder")!.id;
    expect(await d.request({ type: "plugins.uninstall", cwd: d.project, engine: "opencode", pluginId: folder, scope: "folder" })).toMatchObject({ type: "error", code: "invalid_input" });
    expect(await d.request({ type: "plugins.uninstall", cwd: d.project, engine: "opencode", pluginId: "unlisted", scope: "user" })).toMatchObject({ type: "error", code: "invalid_input" });
  });

  it("plugins.list on OpenCode marks folder plugins and plugins no file lists as not removable", async () => {
    const d = await boot({ file: PLUGIN_FILE, fileName: "opencode.json", config: { plugin: ["global-one"] } });
    mkdirSync(join(d.project, ".opencode", "plugins"), { recursive: true });
    writeFileSync(join(d.project, ".opencode", "plugins", "auto.js"), "export default {};\n");
    const { installed, available, marketplaces } = await d.plugins({ type: "plugins.list" });
    const by = Object.fromEntries(installed.map((p: any) => [p.id, p.scope]));
    expect(by["listed-one"]).toBe("project");
    expect(by["opts-plugin"]).toBe("project");
    expect(by["global-one"]).toBe("user");
    expect(Object.entries(by).find(([id]) => id.startsWith("file://") && id.endsWith("/auto.js"))?.[1]).toBe("folder");
    expect([available, marketplaces]).toEqual([[], []]);
    const before = d.file("opencode.json");
    for (const [pluginId, scope] of [["global-one", "user"], [Object.keys(by).find((id) => id.startsWith("file://"))!, "folder"]] as const) {
      expect(await d.request({ type: "plugins.uninstall", cwd: d.project, engine: "opencode", pluginId, scope })).toMatchObject({ type: "error", code: "invalid_input" });
    }
    expect(d.file("opencode.json")).toBe(before);
  });

  it("plugins.list still answers from the config files when GET /config fails", async () => {
    const d = await boot({ file: PLUGIN_FILE, fileName: "opencode.json" });
    await d.plugins({ type: "plugins.list" });
    await fetch(`http://127.0.0.1:${d.port()}/__fail`, { method: "POST", body: JSON.stringify({ path: "/config" }) });
    const r = await d.plugins({ type: "plugins.list" });
    expect(r.installed.map((p: any) => p.id)).toEqual(["listed-one", "opts-plugin", "listed-two"]);
  });

  it("plugins.uninstall removes every occurrence of the plugin from every project file, whatever its position", async () => {
    const d = await boot({ file: `{ "plugin": ["a", "x", "b", ["x", { "k": 1 }], "c"] }\n`, fileName: "opencode.json" });
    writeFileSync(join(d.project, "opencode.jsonc"), `{\n  // second file\n  "plugin": ["x", "d"]\n}\n`);
    await d.plugins({ type: "plugins.uninstall", pluginId: "x", scope: "project" });
    expect(strip(d.file("opencode.json")).plugin).toEqual(["a", "b", "c"]);
    expect(strip(d.file("opencode.jsonc")).plugin).toEqual(["d"]);
    expect(d.file("opencode.jsonc")).toContain("// second file");
  });

  it("plugins.install refuses an empty, spaced or listed spec and turns a path into a file URL", async () => {
    const d = await boot({ file: PLUGIN_FILE, fileName: "opencode.json" });
    const before = d.file("opencode.json");
    for (const pluginId of ["   ", "two words", "listed-one"]) expect(await d.request({ type: "plugins.install", cwd: d.project, engine: "opencode", pluginId, scope: "project" })).toMatchObject({ type: "error" });
    expect(d.file("opencode.json")).toBe(before);
    // A relative path stays as typed (the repo works in another folder); an absolute one becomes the file URL OpenCode takes.
    await d.plugins({ type: "plugins.install", pluginId: "./plugins/mine.js", scope: "project" });
    await d.plugins({ type: "plugins.install", pluginId: join(d.project, "abs.js"), scope: "project" });
    expect(strip(d.file("opencode.json")).plugin.slice(-2)).toEqual(["./plugins/mine.js", pathToFileURL(join(d.project, "abs.js")).href]);
    expect(await d.request({ type: "plugins.install", cwd: d.project, engine: "opencode", pluginId: "./plugins/mine.js", scope: "project" })).toMatchObject({ type: "error", code: "already_exists" });
  });

  it("a relative path is saved relative to the config file that wins, and a listed one is refused as a duplicate", async () => {
    const d = await boot({ file: `{ "plugin": ["./plugins/rel.js"] }\n`, fileName: "opencode.json" });
    expect(await d.request({ type: "plugins.install", cwd: d.project, engine: "opencode", pluginId: "./plugins/../plugins/rel.js", scope: "project" })).toMatchObject({ type: "error", code: "already_exists" });
    mkdirSync(join(d.project, ".opencode"));
    writeFileSync(join(d.project, ".opencode", "opencode.json"), "{}\n");
    await d.plugins({ type: "plugins.install", pluginId: "./plugins/mine.js", scope: "project" });
    // OpenCode resolves the entry against `.opencode/`: it must still point at <project>/plugins/mine.js.
    expect(strip(d.file(".opencode/opencode.json")).plugin).toEqual(["../plugins/mine.js"]);
    // Without OpenCode's answer the list still treats the relative entries as project plugins.
    await fetch(`http://127.0.0.1:${d.port()}/__fail`, { method: "POST", body: JSON.stringify({ path: "/config" }) });
    const { installed } = await d.plugins({ type: "plugins.list" });
    expect(installed.map((p: any) => p.scope)).toEqual(["project", "project"]);
  });

  it("a relative plugin entry that OpenCode reports as a file URL is a project plugin and can be uninstalled", async () => {
    const d = await boot({ file: `{ "plugin": ["./plugins/rel.js", "other"] }\n`, fileName: "opencode.json" });
    const url = pathToFileURL(join(d.project, "plugins", "rel.js")).href;
    await d.plugins({ type: "plugins.list" });
    await fetch(`http://127.0.0.1:${d.port()}/__config`, { method: "POST", body: JSON.stringify({ config: { plugin: [url] } }) });
    const { installed } = await d.plugins({ type: "plugins.list" });
    expect(installed.find((p: any) => p.id === url)?.scope).toBe("project");
    await d.plugins({ type: "plugins.uninstall", pluginId: url, scope: "project" });
    expect(strip(d.file("opencode.json")).plugin).toEqual(["other"]);
  });

  it("plugins.install writes nothing into a file whose plugin key is not a list", async () => {
    const bad = `{ "plugin": "oops" }\n`;
    const d = await boot({ file: bad, fileName: "opencode.json" });
    expect(await d.request({ type: "plugins.install", cwd: d.project, engine: "opencode", pluginId: "x", scope: "project" })).toMatchObject({ type: "error", code: "config_invalid" });
    expect(d.file("opencode.json")).toBe(bad);
  });

  it("plugins.install in a project without an opencode.json creates it with the list", async () => {
    const d = await boot();
    await d.plugins({ type: "plugins.install", pluginId: "first", scope: "project" });
    expect(JSON.parse(d.file("opencode.json")).plugin).toEqual(["first"]);
  });
});

describe("OpenCode 2 config dialogs routing", { timeout: TEST_MS }, () => {
  it("a plugins request without engine reaches Claude, not OpenCode 2", async () => {
    // A stand-in Claude CLI: the real binary takes seconds to start on a loaded machine (over the reply wait of the test).
    const calls: string[] = [];
    const cli: CliRunner = async (args) => (calls.push(args.join(" ")), { code: 0, stdout: args[1] === "marketplace" ? "[]" : JSON.stringify({ installed: [], available: [] }), stderr: "" });
    const d = await boot({ v2: true, file: `{ "plugins": ["listed-one"] }`, fileName: "opencode.json", cli });
    const r = await d.request({ type: "plugins.list", cwd: d.project });
    expect(r.type).toBe("reply");
    expect(JSON.stringify(r)).not.toContain("listed-one");
    expect(calls).toEqual(expect.arrayContaining(["plugin list --json --available", "plugin marketplace list --json"]));
  });
});

const HOLD = fileURLToPath(new URL("./fixtures/opencode2/turn-hold.json", import.meta.url));

describe("OpenCode 2 skills dialog", { timeout: TEST_MS }, () => {
  const SKILLS = `{ "permissions": [{ "action": "skill", "resource": "team-*", "effect": "ask" }, { "action": "skill", "resource": "legacy", "effect": "deny" }] }`;
  async function bootSkills(file: string | null = SKILLS, fileName = "opencode.json", env: Record<string, string> = {}) {
    const root0 = realpathSync(mkdtempSync(join(tmpdir(), "occ-skills-")));
    const saved = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME };
    process.env.HOME = join(root0, "home");
    process.env.XDG_CONFIG_HOME = join(root0, "xdg");
    cleanups.push(() => Object.entries(saved).forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v))));
    const d = await boot({ v2: true, ...(file !== null && { file }), fileName, env, data: { skills: [{ id: "skl_builtin", name: "builtin", description: "Built in", path: "skill://builtin/SKILL.md", content: "" }, { id: "skl_mine", name: "mine", path: join(root0, "xdg", "opencode", "skills", "mine", "SKILL.md"), content: "" }, { id: "skl_shared", name: "shared", path: join(root0, "home", ".claude", "skills", "shared", "SKILL.md"), content: "" }] } });
    for (const n of ["review", "legacy", "team-docs"]) {
      mkdirSync(join(d.project, ".opencode/skills", n), { recursive: true });
      writeFileSync(join(d.project, ".opencode/skills", n, "SKILL.md"), `---\nname: ${n}\n---\n`);
    }
    const skills = () => d.ok({ type: "skills.list", cwd: d.project, engine: "opencode" });
    await skills(); // the dialog lists first: OpenCode has loaded the folder before the file changes
    const set = (name: string, state: string) => d.ok({ type: "skills.setState", cwd: d.project, engine: "opencode", name, state });
    const states = (r: { skills: { name: string; state: string }[] }) => Object.fromEntries(r.skills.map((s) => [s.name, s.state]));
    return { ...d, skills, set, states };
  }

  it("skills.list gives each skill's source and the state of the last rule matching it in the default agent's rules; no rule means ask", async () => {
    const d = await bootSkills();
    const r = await d.skills();
    expect(d.states(r)).toEqual({ builtin: "on", mine: "on", shared: "on", review: "on", legacy: "off", "team-docs": "ask" });
    expect(Object.fromEntries(r.skills.map((s: any) => [s.name, s.source]))).toEqual({ builtin: "built-in", mine: "user", shared: "external", review: "project", legacy: "project", "team-docs": "project" });
    expect(r.skills.find((s: any) => s.name === "builtin")).toMatchObject({ description: "Built in", displayName: "builtin", advertised: true });
  });

  it.each([
    ["an OpenCode 2 file", SKILLS, "opencode.json", (t: any) => t.permissions.filter((x: any) => x.resource === "review")],
    ["an OpenCode 1 file", `// mine\n{ "permission": { "skill": { "legacy": "deny" } } }`, "opencode.jsonc", (t: any) => t.permission.skill.review],
    ["no file", null, "opencode.json", (t: any) => t.permission.skill.review],
  ])("skills.setState in %s writes the rule in the file's own keys, reloads the folder once and shows the new state", async (_n, file, name, found) => {
    const d = await bootSkills(file, name);
    const r = await d.set("review", "off");
    expect(r.confirmed).toBe(true);
    expect(d.states(r).review).toBe("off");
    const t = jsonOf(d.file(name));
    expect(found(t)).toEqual(name === "opencode.json" && file ? [{ action: "skill", resource: "review", effect: "deny" }] : "deny");
    expect(d.requests("POST", "/api/location/reload")).toHaveLength(1);
    // Back to On: the exact-name rule is replaced, not stacked.
    const on = await d.set("review", "on");
    expect(d.states(on).review).toBe("on");
    const again = jsonOf(d.file(name));
    expect(JSON.stringify(again).match(/"review"/g)).toHaveLength(1);
    // The other rules stay.
    expect(d.states(await d.skills()).legacy).toBe(file === SKILLS || file?.includes("legacy") ? "off" : "on");
  });

  it("a second save sent while OpenCode reloads the folder waits for the first: both are saved", async () => {
    const d = await bootSkills(SKILLS, "opencode.json", { FAKE_OPENCODE2_RELOAD_EMPTY_MS: "800" });
    const first = d.set("review", "off");
    await until(() => d.requests("POST", "/api/location/reload").length === 1);
    const second = d.set("legacy", "on");
    expect((await first).confirmed).toBe(true);
    expect((await second).confirmed).toBe(true);
    expect(d.states(await d.skills())).toMatchObject({ review: "off", legacy: "on" });
  });

  it("skills.setState of an unknown skill is refused and nothing is written", async () => {
    const d = await bootSkills();
    expect(await d.request({ type: "skills.setState", cwd: d.project, engine: "opencode", name: "nope", state: "off" })).toMatchObject({ type: "error", code: "bad_request" });
    expect(d.file("opencode.json")).toBe(SKILLS);
    expect(d.requests("POST", "/api/location/reload")).toHaveLength(0);
  });
});

const PLUGINS2 = `{ "plugins": ["listed-one", { "package": "with-opts", "options": { "k": 1 } }, "broken-pkg"] }`;

describe("OpenCode 2 Plugins dialog", { timeout: TEST_MS }, () => {
  async function bootPlugins(file = PLUGINS2, name = "opencode.json") {
    const d = await boot({ v2: true, file, fileName: name });
    await d.plugins({ type: "plugins.list" }); // OpenCode has loaded the folder before the file changes
    return d;
  }

  it("plugins.list shows the packages OpenCode loaded without its built-in ones, a plugin that failed to load as not enabled with its error, and the scope", async () => {
    const d = await bootPlugins();
    mkdirSync(join(d.project, ".opencode", "plugins"), { recursive: true });
    const r = await d.plugins({ type: "plugins.list" });
    const by = Object.fromEntries(r.installed.map((p: any) => [p.id, p]));
    expect(Object.keys(by).sort()).toEqual(["broken-pkg", "listed-one", "with-opts"]);
    expect(by["listed-one"]).toMatchObject({ scope: "project", enabled: true, version: "1.0.0", updatable: false });
    expect(by["broken-pkg"]).toMatchObject({ scope: "project", enabled: false, description: "Failed to load: Plugin failed to load" });
    expect(r.available).toEqual([]);
  });

  it.each([
    ["an OpenCode 2 file", PLUGINS2, "opencode.json", (t: any) => t.plugins],
    ["an OpenCode 1 file", `// mine\n{ "plugin": ["listed-one"] }`, "opencode.jsonc", (t: any) => t.plugin],
  ])("plugins.install and uninstall in %s edit the plugin list with the file's own key and reload the folder", async (_n, file, name, list) => {
    const d = await bootPlugins(file, name);
    const added = await d.plugins({ type: "plugins.install", pluginId: "later-pkg", scope: "project" });
    expect(added.applied).toBeUndefined();
    expect(list(jsonOf(d.file(name)))).toContain("later-pkg");
    expect(d.requests("POST", "/api/location/reload")).toHaveLength(1);
    expect((await d.plugins({ type: "plugins.list" })).installed.map((p: any) => p.id)).toContain("later-pkg");
    expect(await d.request({ type: "plugins.install", cwd: d.project, engine: "opencode", pluginId: "later-pkg", scope: "project" })).toMatchObject({ type: "error", code: "already_exists" });
    await d.plugins({ type: "plugins.uninstall", pluginId: "later-pkg", scope: "project" });
    expect(list(jsonOf(d.file(name)))).not.toContain("later-pkg");
    expect(list(jsonOf(d.file(name)))).toContain("listed-one");
    expect((await d.plugins({ type: "plugins.list" })).installed.map((p: any) => p.id)).not.toContain("later-pkg");
  });

  it("a plugin installed with a wrong name shows its load error after the reload", async () => {
    const d = await bootPlugins();
    await d.plugins({ type: "plugins.install", pluginId: "broken-new", scope: "project" });
    expect((await d.plugins({ type: "plugins.list" })).installed.find((p: any) => p.id === "broken-new")).toMatchObject({ enabled: false, description: expect.stringContaining("Plugin failed to load") });
  });

  it("a package OpenCode reports as outdated offers Update: plugins.update posts the target, reloads the folder and the row is no longer updatable", async () => {
    const d = await bootPlugins(`{ "plugins": ["listed-one", "old-outdated-pkg"] }`);
    const by = async () => Object.fromEntries((await d.plugins({ type: "plugins.list" })).installed.map((p: any) => [p.id, p]));
    expect((await by())["old-outdated-pkg"].updatable).toBe(true);
    expect((await by())["listed-one"].updatable).toBe(false);
    const created = await d.ok({ type: "session.create", cwd: d.project, engine: "opencode" });
    expect(created.session.capabilities.config.gaps.pluginUpdate).toBeUndefined();
    expect(await d.plugins({ type: "plugins.update", pluginId: "old-outdated-pkg", scope: "project" })).toMatchObject({ outcome: "ok" });
    expect(d.requests("POST", "/api/plugin/update")[0]!.body).toEqual({ targets: ["old-outdated-pkg"] });
    expect(d.requests("POST", "/api/location/reload")).toHaveLength(1);
    expect((await by())["old-outdated-pkg"].updatable).toBe(false);
  });

  it("plugins.uninstall with scope user removes the plugin from the plugin and plugins lists of the user's file and reloads the locations", async () => {
    const d = await boot({ v2: true, file: PLUGINS2, fileName: "opencode.json", global: `{ "plugin": ["gplug"], "plugins": ["gplug2", "gkeep"] }\n`, globalName: "opencode.json" });
    const { installed } = await d.plugins({ type: "plugins.list" });
    expect(installed.find((p: any) => p.id === "gplug")).toMatchObject({ scope: "user" });
    const project = d.file("opencode.json");
    for (const pluginId of ["gplug", "gplug2"]) await d.plugins({ type: "plugins.uninstall", pluginId, scope: "user" });
    expect(jsonOf(d.global("opencode.json"))).toEqual({ plugin: [], plugins: ["gkeep"] });
    expect(d.file("opencode.json")).toBe(project);
    expect(d.requests("POST", "/api/location/reload")).toHaveLength(2);
    expect((await d.plugins({ type: "plugins.list" })).installed.map((p: any) => p.id)).toEqual(expect.not.arrayContaining(["gplug", "gplug2"]));
  });

  it("uninstall of a plugin that is not listed in the project is refused with the reason, and a switch is not offered", async () => {
    const d = await bootPlugins();
    expect(await d.request({ type: "plugins.uninstall", cwd: d.project, engine: "opencode", pluginId: "elsewhere" })).toMatchObject({ type: "error", code: "invalid_input", message: expect.stringContaining("plugins folder") });
    expect(await d.request({ type: "plugins.setEnabled", cwd: d.project, engine: "opencode", pluginId: "listed-one", enabled: false })).toMatchObject({ type: "error", code: "unsupported" });
    const created = await d.ok({ type: "session.create", cwd: d.project, engine: "opencode" });
    const gaps = created.session.capabilities.config.gaps;
    expect(gaps.pluginStatus).toBeUndefined();
    expect(gaps.pluginUpdate).toBeUndefined();
    expect(gaps.pluginSwitch).toBeDefined();
  });
});

describe("OpenCode config saved while a session of the folder is busy", { timeout: TEST_MS }, () => {
  const COMBINED = `{
  "mcp": { "echo": { "type": "local", "command": ["node", "echo.mjs"] } },
  "plugin": ["listed-one"],
  "permission": { "skill": { "legacy": "allow" } }
}
`;
  it.each([
    ["a skill state", "skills", { type: "skills.setState", name: "review", state: "off" }, (r: any) => r.confirmed],
    ["an MCP server removal", "mcp", { type: "mcp.remove", name: "echo", scope: "project" }, (r: any) => r.applied !== false],
    ["a plugin install", "plugins", { type: "plugins.install", pluginId: "later", scope: "project" }, (r: any) => r.applied !== false],
  ])("%s is applied when the folder's sessions are idle: the folder is reloaded then and config.changed is sent", async (_name, kind, msg, applied) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "occ-home-")));
    const saved = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME };
    process.env.HOME = join(root, "home");
    process.env.XDG_CONFIG_HOME = join(root, "xdg");
    cleanups.push(() => Object.entries(saved).forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v))));
    const d = await boot({ file: COMBINED, fileName: "opencode.jsonc", env: { FAKE_OPENCODE_CONFIG_CACHE: "1", FAKE_OPENCODE_SCRIPT: TEXT_TURN } });
    mkdirSync(join(d.project, ".opencode/skills/review"), { recursive: true });
    writeFileSync(join(d.project, ".opencode/skills/review/SKILL.md"), "---\nname: review\n---\n");
    const id: string = (await d.ok({ type: "session.create", cwd: d.project, engine: "opencode" })).session.id;
    const status = (body: object) => fetch(`http://127.0.0.1:${d.port()}/__status`, { method: "POST", body: JSON.stringify({ sessionId: id, ...body }) });
    await status({ status: { type: "busy" } });
    const r = await d.ok({ cwd: d.project, engine: "opencode", ...msg });
    expect(applied(r)).toBe(false);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
    // OpenCode still has the old rule until a dispose: the list keeps showing what the user saved.
    if (kind === "plugins") expect(strip(d.file("opencode.jsonc")).plugin).toContain("later");
    if (kind === "skills") expect((await d.ok({ type: "skills.list", cwd: d.project, engine: "opencode" })).skills.find((s: any) => s.name === "review").state).toBe("off");
    // The turn ends: the session is idle and the folder is reloaded without another change of the user.
    await status({});
    await d.ok({ type: "session.prompt", sessionId: id, text: "hi" });
    await until(() => d.requests("POST", "/instance/dispose").length === 1);
    await until(() => d.inbox.some((m) => m.type === "config.changed" && m.kind === kind && m.cwd === d.project));
  });
});

describe("OpenCode 2 config saved while a session is running", { timeout: TEST_MS }, () => {
  it.each([
    ["a skill state", "skills", { type: "skills.setState", name: "review", state: "off" }, (r: any) => r.confirmed],
    ["a plugin install", "plugins", { type: "plugins.install", pluginId: "later", scope: "project" }, (r: any) => r.applied !== false],
  ])("%s is saved, not applied, until no session runs: the locations are reloaded then and config.changed is sent", async (_n, kind, msg, applied) => {
    const root0 = realpathSync(mkdtempSync(join(tmpdir(), "occ-busy-")));
    const saved = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME };
    process.env.HOME = join(root0, "home");
    process.env.XDG_CONFIG_HOME = join(root0, "xdg");
    cleanups.push(() => Object.entries(saved).forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v))));
    const d = await boot({ v2: true, file: `{ "plugins": ["listed-one"] }`, fileName: "opencode.json", env: { FAKE_OPENCODE2_SCRIPT: HOLD, FAKE_OPENCODE2_RELOAD_EMPTY_MS: "900" } });
    mkdirSync(join(d.project, ".opencode/skills/review"), { recursive: true });
    writeFileSync(join(d.project, ".opencode/skills/review/SKILL.md"), "---\nname: review\n---\n");
    await d.ok({ type: "skills.list", cwd: d.project, engine: "opencode" });
    const id: string = (await d.ok({ type: "session.create", cwd: d.project, engine: "opencode" })).session.id;
    await d.ok({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    await d.ok({ type: "session.prompt", sessionId: id, text: "work" });
    await until(() => JSON.stringify(d.inbox).includes('"working"'));
    const r = await d.ok({ cwd: d.project, engine: "opencode", ...msg });
    expect(applied(r)).toBe(false);
    // The pending state shows meanwhile.
    if (kind === "skills") expect((await d.ok({ type: "skills.list", cwd: d.project, engine: "opencode" })).skills.find((s: any) => s.name === "review").state).toBe("off");
    expect(d.requests("POST", "/api/location/reload")).toHaveLength(0);
    await d.ok({ type: "session.interrupt", sessionId: id });
    await until(() => d.requests("POST", "/api/location/reload").length === 1);
    const reloaded = Date.now();
    await until(() => d.inbox.some((m) => m.type === "config.changed" && m.kind === kind && m.cwd === d.project));
    // OpenCode lists nothing for 900 ms after a reload: config.changed is sent once the folder lists again, so a dialog's read at once is full.
    expect(Date.now() - reloaded).toBeGreaterThanOrEqual(700);
  });
});
