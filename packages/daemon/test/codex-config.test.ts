// @module-tag user-visible
// The MCP servers and Skills dialogs of a Codex session (docs/spec.md "Config dialogs"), against the fake `codex`. No sign-in of a real one is ever run.
import { expect, it } from "vitest";
import { boot, OTHER_HOST, until } from "./codex-boot.ts";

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
  const edit = (keyPath: string, value: unknown) => ({ edits: [{ keyPath, value, mergeStrategy: "replace" }], reloadUserConfig: true });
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
  expect(await phone.request({ type: "mcp.authenticate", cwd: d.project, engine: "codex", name: "web" })).toMatchObject({ type: "error", message: "Sign in on the computer that runs Codex: codex mcp login web" });
  expect(d.sent("mcpServer/oauth/login")).toEqual([]);
  expect(await ask(d, { type: "mcp.authenticate", name: "web" })).toMatchObject({ type: "error", message: "Codex gave no usable sign-in address." });
  for (const msg of [{ type: "mcp.clearAuth", name: "web" }, { type: "mcp.oauthCallback", name: "web", callbackUrl: "http://127.0.0.1/?code=1" }]) expect(await ask(d, msg)).toMatchObject({ type: "error", code: "config_unsupported" });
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

it("a dialog starts a stopped Codex once; a session list starts no MCP server; there is no Plugins dialog yet", async () => {
  const d = await on({ user: { good: { command: "node" } } });
  await d.list();
  expect(d.servers()).toEqual([]);
  await servers(d);
  await ask(d, { type: "skills.list" });
  await d.session();
  await d.list();
  expect(d.servers()).toHaveLength(1);
  expect(d.sent("mcpServerStatus/list")).toHaveLength(1);
  expect(await ask(d, { type: "plugins.list" })).toMatchObject({ type: "error", code: "config_unsupported" });
});
