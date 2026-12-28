// @module-tag user-visible
// The MCP servers and Skills dialogs of a Codex session (docs/spec.md "Config dialogs"), against the fake `codex`. No sign-in of a real one is ever run.
import { get } from "node:http";
import { expect, it, vi } from "vitest";
import { createConfigArea } from "../src/area-config.ts";
import { createCodexConfig } from "../src/codex-config.ts";
import { createCodexRedact } from "../src/codex-redact.ts";
import { boot, OTHER_HOST, script, until } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
// Codex sends the tools in another order each time.
const tools = { wipe: { name: "wipe", annotations: { destructiveHint: true } }, look: { name: "look", annotations: { readOnlyHint: true } } };
const AUTH = "MCP startup failed: handshaking with MCP server failed: Send message error Transport [codex_rmcp_client::tool_list_changes::ToolListChanges<rmcp::transport::worker::WorkerTransport<x>>] error: Auth required, when send initialize request";
const on = (mcp: object = {}, env: Record<string, string> = {}) => boot({ env: { FAKE_CODEX_MCP: JSON.stringify(mcp), ...env } });
const ask = (d: Daemon, msg: object) => d.request({ cwd: d.project, engine: "codex", ...msg });
const servers = async (d: Daemon, more: object = {}) => {
  const r = await ask(d, { type: "mcp.list", ...more });
  expect(r).toMatchObject({ type: "reply" });
  return r.result.servers as any[];
};
const changed = (d: Daemon, kind: string, cwd = d.project) => (d.inbox as any[]).filter((m) => m.type === "config.changed" && m.kind === kind && m.cwd === cwd).length;
const stdio = (name: string, config: object = {}) => ({ type: "mcp.add", name, scope: "user", config: { transport: "stdio", command: "npx", args: ["-y", "pkg"], env: ["K=v"], ...config } });

it("lists the servers with their status, where they are defined and their tools", async () => {
  const d = await on({
    user: { good: { command: "node", args: ["srv.mjs"] }, off: { command: "node", enabled: false }, web: { url: "https://alice:pw@example.com/mcp?key=q1&q2#f" }, gone: { command: "/nope" }, own: { command: "a" } },
    project: { ours: { command: "node" }, own: { command: "b" } },
    untrusted: { hidden: { command: "node" } },
    system: { fixed: { command: "node" } },
    status: { good: { tools }, web: { toolsError: AUTH, authStatus: "bearerToken" }, gone: { toolsError: "MCP startup failed: No such file or directory (os error 2)\nmore" }, plug: { plugin: "demo@acme" } },
  });
  // No session: Codex says nothing about the servers of the project.
  expect(await servers(d)).toEqual([
    { name: "fixed", status: "connected", scope: "managed", config: { type: "stdio", command: "node" }, serverInfo: { name: "srv", version: "1.2" }, tools: [] },
    { name: "good", status: "connected", scope: "user", config: { type: "stdio", command: "node" }, serverInfo: { name: "srv", version: "1.2" }, tools: [{ name: "look", readOnly: true }, { name: "wipe", destructive: true }] },
    { name: "off", status: "disabled", scope: "user", config: { type: "stdio", command: "node" } },
    { name: "web", status: "needs-auth", scope: "user", config: { type: "http", url: "https://***:***@example.com/mcp?key=***&***" } },
    { name: "gone", status: "failed", scope: "user", config: { type: "stdio", command: "/nope" }, error: "MCP startup failed: No such file or directory (os error 2)" },
    { name: "own", status: "connected", scope: "project", config: { type: "stdio", command: "b" }, serverInfo: { name: "srv", version: "1.2" }, tools: [] },
    { name: "ours", status: "unchecked", scope: "project", config: { type: "stdio", command: "node" } },
    { name: "plug", status: "connected", scope: "dynamic", source: "plugin", serverInfo: { name: "srv", version: "1.2" }, tools: [] },
  ]);
  const id = await d.session();
  expect((await servers(d, { sessionId: id })).find((s) => s.name === "ours")).toMatchObject({ status: "connected" });
});

it("a fork and an Aside have the dialogs of their session", async () => {
  const d = await on({ user: { good: { command: "node" } }, project: { ours: { command: "node" } } }, { FAKE_CODEX_SCRIPT: script([]) });
  const id = await d.session();
  await d.prompt(id);
  await d.idle(id);
  const fork = (await d.request({ type: "session.fork", sessionId: id })).result.session.id as string;
  const aside = (await d.request({ type: "aside.open", sessionId: id, text: "why?" })).result.session.id as string;
  for (const sessionId of [fork, aside]) {
    // Without `engine`: the session tells it.
    const r = await d.request({ type: "mcp.list", cwd: d.project, sessionId });
    expect(r.result.servers).toMatchObject([{ name: "good", status: "connected" }, { name: "ours", status: "connected" }]);
    expect(d.sent("mcpServerStatus/list").at(-1)).toEqual({ threadId: sessionId });
    expect(await d.request({ type: "skills.list", cwd: d.project, sessionId })).toMatchObject({ type: "reply" });
  }
});

it("only a server of the user configuration can be changed", async () => {
  const d = await on({ project: { ours: { command: "node" } }, user: {} });
  for (const msg of [{ type: "mcp.remove", name: "ours", scope: "project" }, { type: "mcp.remove", name: "ours", scope: "user" }, { type: "mcp.toggle", name: "ours", enabled: false }, { ...stdio("mine"), scope: "project" }])
    expect(await ask(d, msg), JSON.stringify(msg)).toMatchObject({ type: "error", code: "config_unsupported", message: expect.stringContaining("only your user configuration") });
  expect(d.sent("config/batchWrite")).toEqual([]);
});

it("adds a server to the user configuration and tells the other projects", async () => {
  const d = await on();
  await servers(d, { cwd: d.other });
  expect(await ask(d, stdio("one"))).toMatchObject({ type: "reply" });
  expect(await ask(d, { type: "mcp.add", name: "two", scope: "user", config: { transport: "http", url: "https://example.com/mcp", headers: ["Authorization: Bearer abc"] } })).toMatchObject({ type: "reply" });
  const edit = (keyPath: string, value: unknown) => ({ edits: [{ keyPath, value, mergeStrategy: "replace" }], expectedVersion: expect.any(String), reloadUserConfig: true });
  expect(d.sent("config/batchWrite")).toEqual([
    edit('mcp_servers."one"', { command: "npx", args: ["-y", "pkg"], env: { K: "v" } }),
    edit('mcp_servers."two"', { url: "https://example.com/mcp", http_headers: { Authorization: "Bearer abc" } }),
  ]);
  expect((await servers(d)).map((s) => s.name)).toEqual(["one", "two"]);
  expect(changed(d, "mcp")).toBeGreaterThan(0);
  expect(changed(d, "mcp", d.other)).toBeGreaterThan(0);
});

it.each([
  ["a name with a space", stdio("a b"), "bad_request"],
  ["a name with a dot", stdio("a.b"), "bad_request"],
  ["a name of the user configuration", stdio("mine"), "already_exists"],
  ["a name of a project file, also of one that is not trusted", stdio("theirs"), "already_exists"],
  ["SSE", { type: "mcp.add", name: "s", scope: "user", config: { transport: "sse", url: "https://example.com", headers: [] } }, "config_unsupported"],
  ["an address that is none", { type: "mcp.add", name: "s", scope: "user", config: { transport: "http", url: "example", headers: [] } }, "bad_request"],
])("refuses to add %s", async (_name, msg, code) => {
  const d = await on({ user: { mine: { command: "x" } }, untrusted: { theirs: { command: "x" } } });
  expect(await ask(d, msg)).toMatchObject({ type: "error", code });
  expect(d.sent("config/batchWrite")).toEqual([]);
});

it("switches, reconnects and removes a server, also one with a dot in its name", async () => {
  const d = await on({ user: { "a.b": { command: "node" }, keep: { command: "node" } } });
  const off = await ask(d, { type: "mcp.toggle", name: "a.b", enabled: false });
  expect(off.result.servers).toMatchObject([{ name: "a.b", status: "disabled" }, { name: "keep", status: "connected" }]);
  expect((await ask(d, { type: "mcp.toggle", name: "a.b", enabled: true })).result.servers[0]).toMatchObject({ status: "connected" });
  const lists = d.sent("mcpServerStatus/list").length;
  expect((await ask(d, { type: "mcp.reconnect", name: "keep" })).result.servers).toHaveLength(2);
  expect(d.sent("config/mcpServer/reload")).toHaveLength(1);
  expect(d.sent("mcpServerStatus/list")).toHaveLength(lists + 1);
  expect(await ask(d, { type: "mcp.remove", name: "a.b", scope: "user" })).toMatchObject({ type: "reply" });
  expect((await servers(d)).map((s) => s.name)).toEqual(["keep"]);
  expect(await ask(d, { type: "mcp.remove", name: "a.b", scope: "user" })).toMatchObject({ type: "error", code: "not_found" });
});

it("two pages add one name at the same time: one gets it, the other is told", async () => {
  const d = await on();
  const both = await Promise.all([ask(d, stdio("same", { command: "first" })), ask(d, stdio("same", { command: "second" }))]);
  expect(both.map((r) => r.code ?? r.type).sort()).toEqual(["already_exists", "reply"]);
  expect(await servers(d)).toMatchObject([{ name: "same", config: { command: "first" } }]);
});

it("many quick clicks are all saved: each write waits for the one before", async () => {
  const names = ["a", "b", "c", "d", "e", "f"];
  const d = await on({ user: Object.fromEntries(names.map((n) => [n, { command: "node" }])) });
  const all = await Promise.all(names.map((name) => ask(d, { type: "mcp.toggle", name, enabled: false })));
  expect(all.map((r) => r.type)).toEqual(names.map(() => "reply"));
  expect((await servers(d)).map((s) => s.status)).toEqual(names.map(() => "disabled"));
});

it.each([
  ["an add does not replace a server of that name", stdio("x"), {}, { x: { command: "cli" } }, "already_exists", ["cli"]],
  ["an add keeps a server of another name", stdio("x"), {}, { y: { command: "cli" } }, undefined, ["cli", "npx"]],
  ["a switch keeps the new entry", { type: "mcp.toggle", name: "x", enabled: false }, { x: { command: "old" } }, { x: { command: "cli" } }, undefined, ["cli"]],
  ["a switch does not bring a removed server back", { type: "mcp.toggle", name: "x", enabled: false }, { x: { command: "old" } }, { x: null }, "not_found", []],
  ["a removal does not take a server that was changed", { type: "mcp.remove", name: "x", scope: "user" }, { x: { command: "old" } }, { x: { command: "cli" } }, "config_changed", ["cli"]],
  ["a removal keeps the other servers", { type: "mcp.remove", name: "x", scope: "user" }, { x: { command: "old" } }, { y: { command: "cli" } }, undefined, ["cli"]],
])("another program writes between the check and the write: %s", async (_name, msg, user, cli, code, commands) => {
  const d = await on({ user, cli: [cli] });
  const r = await ask(d, msg);
  expect(r.type === "error" ? r.code : undefined).toBe(code);
  expect((await servers(d)).map((s) => s.config.command)).toEqual(commands);
});

it("says when another configuration beats the switch", async () => {
  const d = await on({ user: { x: { command: "node" } }, overridden: "Overridden by managed config" });
  expect(await ask(d, { type: "mcp.toggle", name: "x", enabled: false })).toMatchObject({ type: "error", message: "Saved, but another configuration of Codex has priority: Overridden by managed config" });
});

it("a slow server shows as connecting, and the dialogs are told when the answer is there", { timeout: 15_000 }, async () => {
  const d = await on({ user: { slow: { command: "node" }, off: { command: "node", enabled: false } }, ms: [3600, 60_000] });
  expect((await servers(d)).map((s) => s.status)).toEqual(["pending", "disabled"]);
  // Another look joins the running question: each one starts the programs again.
  const second = servers(d);
  expect(await second).toMatchObject([{ status: "connected" }, { status: "disabled" }]);
  await until(() => changed(d, "mcp") === 1);
  // What the dialogs then ask is this answer.
  expect((await servers(d))[0]).toMatchObject({ status: "connected" });
  expect(d.sent("mcpServerStatus/list")).toHaveLength(1);
});

it("a sign-in opens its page, and the dialogs are told when it ends", async () => {
  const d = await on({ user: { web: { url: "https://example.com/mcp" } }, status: { web: { authStatus: "notLoggedIn", toolsError: AUTH } } });
  expect(await servers(d)).toMatchObject([{ status: "needs-auth" }]);
  expect((await ask(d, { type: "mcp.authenticate", name: "web" })).result).toEqual({ authUrl: "https://auth.example.com/authorize?state=fake-state", requiresUserAction: true });
  expect(d.sent("mcpServer/oauth/login")).toEqual([{ name: "web" }]);
  // The dialog asks every 2 s: that starts no server.
  await servers(d);
  expect(d.sent("mcpServerStatus/list")).toHaveLength(1);
  await until(() => changed(d, "mcp") > 0);
  expect(await servers(d)).toMatchObject([{ status: "connected" }]);
});

it("a sign-in that failed keeps its reason until the next one", async () => {
  const d = await on({ user: { web: { url: "https://example.com/mcp" } }, status: { web: { authStatus: "notLoggedIn", toolsError: AUTH } }, login: { error: "callback {URL} timed out" } });
  await ask(d, { type: "mcp.authenticate", name: "web" });
  await until(() => changed(d, "mcp") > 0);
  expect(await servers(d)).toMatchObject([{ status: "needs-auth", error: "The sign-in failed: callback [redacted] timed out" }]);
});

it("a sign-in needs a browser on the same computer and a safe page; the rest of it is not Codex's", async () => {
  const d = await on({ user: { web: { url: "https://example.com/mcp" } }, login: { url: "http://evil.example.com/?state=s" } });
  const phone = await d.connect(OTHER_HOST);
  expect(await phone.request({ type: "mcp.authenticate", cwd: d.project, engine: "codex", name: "web" })).toMatchObject({ type: "error", message: "Codex gave no usable sign-in address." });
  expect(await ask(d, { type: "mcp.authenticate", name: "web" })).toMatchObject({ type: "error", message: "Codex gave no usable sign-in address." });
  expect(await ask(d, { type: "mcp.clearAuth", name: "web" })).toMatchObject({ type: "error", code: "config_unsupported" });
  expect(await ask(d, { type: "mcp.oauthCallback", name: "web", callbackUrl: "http://127.0.0.1/?code=1" })).toMatchObject({ type: "error", message: "The sign-in expired. Start it again." });
});

it("a sign-in is refused for the Hub of a WSL Side: the page would open on the computer of the Hub", async () => {
  const mcp = vi.fn(async () => ({}));
  const at = process.cwd();
  const ctx = { allowed: () => at, missingInRoots: () => false, sessions: new Map(), catalogues: { byName: () => ({ config: { mcp } }) } };
  for (const fromHub of [false, true]) await createConfigArea(ctx as never, { sameHost: true, fromHub }).handlers["mcp.authenticate"]({ type: "mcp.authenticate", cwd: at, engine: "codex", name: "web" } as never, { reply: () => {}, fail: () => {} } as never);
  // OpenCode takes a request of the Hub as local (it has a paste field too).
  expect(mcp.mock.calls.map((c: unknown[]) => c[2])).toEqual([{ local: true, page: true }, { local: true, page: false }]);
  const request = vi.fn(async (method: string) => (method === "config/read" ? { config: { mcp_servers: { web: { url: "https://example.com/mcp" } } }, layers: [] } : { authorizationUrl: "https://auth.example.com/authorize?state=s" }));
  const server = { request, onGlobal: () => {}, onEnd: () => {}, env: () => ({}), redact: createCodexRedact() };
  const config = createCodexConfig(server as never, { changed: () => {}, runsIn: () => false });
  await expect(config.mcp({ type: "mcp.authenticate", cwd: at, name: "web" } as never, at, { local: true, page: false })).rejects.toMatchObject({ message: "Sign in on the computer that runs Codex: codex mcp login web" });
  expect(request).toHaveBeenCalledTimes(2);
});

it("a sign-in elsewhere names no command for a name that a shell reads otherwise", async () => {
  const d = await on({ user: { "x;touch y": { url: "https://example.com/mcp" } } });
  const phone = await d.connect(OTHER_HOST);
  expect(await phone.request({ type: "mcp.authenticate", cwd: d.project, engine: "codex", name: "x;touch y" })).toMatchObject({ type: "error", message: "Sign in on the computer that runs Codex, with codex mcp login." });
});

it("writes an environment value as it was sent", async () => {
  const d = await on();
  await ask(d, stdio("one", { env: ["S=  sp  "] }));
  expect(d.sent("config/batchWrite")[0].edits[0].value.env).toEqual({ S: "  sp  " });
});

const WEB = { user: { web: { url: "https://example.com/mcp" } } };
const comeBack = (d: Daemon, path: string) =>
  new Promise<string>((resolve) =>
    get(`http://127.0.0.1:${d.port}${path}`, { headers: { host: OTHER_HOST } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve(body));
    }),
  );
const starts = (d: Daemon) => d.log().filter((l: any) => l.argv?.includes("app-server")) as any[];
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

it("a sign-in from another computer runs in its own Codex with claude-ui's address, which is stopped after it", async () => {
  const d = await on(WEB);
  const phone = await d.connect(OTHER_HOST, "https");
  const r = (await phone.request({ type: "mcp.authenticate", cwd: d.project, engine: "codex", name: "web" })).result;
  const page = `https://${OTHER_HOST}/mcp/callback/cb1`;
  expect(new URL(r.authUrl).searchParams.get("redirect_uri")).toBe(page);
  const own = starts(d).at(-1)!;
  expect(own.argv).toContain(`mcp_oauth_callback_url=https://${OTHER_HOST}/mcp/callback`);
  expect(own.argv.some((a: string) => /^mcp_oauth_callback_port=\d+$/.test(a))).toBe(true);
  expect(await comeBack(d, "/mcp/callback/cb1?code=good&state=s1")).toContain("Signed in");
  expect((await phone.request({ type: "mcp.authResult", id: r.callback })).result).toEqual({ state: "done" });
  await until(() => !alive(own.pid));
});

it("a pasted address reaches only the listener Codex named; one of another sign-in is refused", async () => {
  const d = await on({ ...WEB, login: { listen: true } });
  const phone = await d.connect(OTHER_HOST);
  const at = { cwd: d.project, engine: "codex", name: "web" };
  expect((await phone.request({ type: "mcp.authenticate", ...at })).result).toMatchObject({ requiresUserAction: true });
  expect(await phone.request({ type: "mcp.oauthCallback", ...at, callbackUrl: "http://evil.example.com/x?code=good&state=other" })).toMatchObject({ type: "error", message: "This address belongs to another sign-in." });
  expect(await phone.request({ type: "mcp.oauthCallback", ...at, callbackUrl: "http://evil.example.com:9/other?code=good&state=s1" })).toMatchObject({ type: "reply" });
  expect(d.log().filter((l: any) => l.callback).map((l: any) => l.callback)).toEqual(["/callback?code=good&state=s1"]);
});

it("the late end of an older sign-in leaves the newer one waiting", { tags: ["regression"] }, async () => {
  const older = `https://auth.example.com/authorize?redirect_uri=${encodeURIComponent("http://127.0.0.1:1/callback")}&state=old`;
  const d = await on({ ...WEB, login: { url: older, error: "timed out", ms: 1500 } });
  const at = { cwd: d.project, engine: "codex", name: "web" };
  const plain = await d.connect(OTHER_HOST);
  await plain.request({ type: "mcp.authenticate", ...at, manual: true });
  const secure = await d.connect(OTHER_HOST, "https");
  const r = (await secure.request({ type: "mcp.authenticate", ...at })).result;
  await new Promise((res) => setTimeout(res, 2000));
  expect(await comeBack(d, "/mcp/callback/cb1?code=good&state=s1")).toContain("Signed in");
  expect((await secure.request({ type: "mcp.authResult", id: r.callback })).result).toEqual({ state: "done" });
});

const SKILLS = [
  { name: "mine", path: "/work/proj/.agents/skills/mine/SKILL.md", scope: "repo", description: "Does mine." },
  { name: "mine", path: "/home/alice/.codex/skills/mine/SKILL.md", scope: "user" },
  { name: "deep", path: "/work/proj/a/skills/deep/SKILL.md", scope: "repo" },
  { name: "deep", path: "/work/proj/b/skills/deep/SKILL.md", scope: "repo" },
  { name: "imagegen", path: "/home/alice/.codex/skills/.system/imagegen/SKILL.md", scope: "system", enabled: false },
  { name: "hi", path: "/plug/hi/SKILL.md", scope: "user", pluginId: "demo@acme" },
];
const skill = (env: Record<string, string> = {}) => boot({ env: { FAKE_CODEX_SKILLS: JSON.stringify(SKILLS), ...env } });

it("lists the skills; two with one name are told apart and switch alone", async () => {
  const d = await skill({ FAKE_CODEX_SKILL_ERRORS: JSON.stringify([{ path: "/work/proj/.agents/skills/bad/SKILL.md", message: "missing field `description`\nmore" }]) });
  const r = (await ask(d, { type: "skills.list" })).result;
  expect(r.errors).toEqual([{ path: "/work/proj/.agents/skills/bad/SKILL.md", message: "missing field `description`" }]);
  expect(r.skills.map((s: any) => [s.displayName, s.source, s.state])).toEqual([
    ["mine (project)", "project", "on"],
    ["mine (user)", "user", "on"],
    ["deep (/work/proj/a/skills/deep)", "project", "on"],
    ["deep (/work/proj/b/skills/deep)", "project", "on"],
    ["imagegen", "built-in", "off"],
    ["hi", "demo@acme", "on"],
  ]);
  expect(r.skills[0]).toEqual({ name: "mine", displayName: "mine (project)", description: "Does mine.", source: "project", state: "on", advertised: true, handles: { path: SKILLS[0]!.path } });
  const set = await ask(d, { type: "skills.setState", name: "mine", state: "off", handles: { path: SKILLS[1]!.path } });
  expect(set.result.confirmed).toBe(true);
  expect(set.result.skills.slice(0, 2).map((s: any) => s.state)).toEqual(["on", "off"]);
  expect(d.sent("skills/config/write")).toEqual([{ path: SKILLS[1]!.path, enabled: false }]);
  expect(changed(d, "skills")).toBe(1);
});

it.each([
  ["a name that two skills have", { name: "mine", state: "off" }, "bad_request"],
  ["an unknown name", { name: "nope", state: "off" }, "not_found"],
  ["an unknown path", { name: "mine", state: "off", handles: { path: "/etc/passwd" } }, "not_found"],
  ["a state Codex does not have", { name: "hi", state: "ask" }, "bad_request"],
])("refuses to switch %s", async (_name, msg, code) => {
  const d = await skill();
  expect(await ask(d, { type: "skills.setState", ...msg })).toMatchObject({ type: "error", code });
  expect(d.sent("skills/config/write")).toEqual([]);
});

it("a dialog starts a stopped Codex once; a session list starts no MCP server", async () => {
  const d = await on({ user: { good: { command: "node" } } });
  await d.list();
  expect(d.servers()).toEqual([]);
  await servers(d);
  await ask(d, { type: "skills.list" });
  await d.session();
  await d.list();
  expect(d.servers()).toHaveLength(1);
  expect(d.sent("mcpServerStatus/list")).toHaveLength(1);
});
