// @module-tag user-visible
// @module-tag slow
// Codex writes a commit message (docs/spec.md "Commit box"): what its thread may do, how it ends, and that nothing goes to another Engine, with a real daemon and the fake `codex` binary.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { alive, boot, script, until, type Line } from "./codex-boot.ts";
import { fakeQuery } from "./fake-query.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const KEY = "sk-test-canary-0123456789abcdef";
const say = (text: string): Line => ({ notify: true, method: "item/completed", params: { item: { type: "agentMessage", id: text, text, phase: "final_answer" } } });
const writes = script([say("```\nfeat: from codex\n```")]);
const hangs = script([], { open: true });
const CODEX = { git: { commitMessageEngine: "codex" as const } };
const login = (account: object | null) => ({ FAKE_CODEX_PROVIDER: "openai", FAKE_CODEX_ACCOUNT: JSON.stringify({ account, requiresOpenaiAuth: true }) });

/** A daemon with a changed file in its project. `claude`: each call of the Claude SDK. */
async function start(o: Parameters<typeof boot>[0] = {}) {
  const claude: unknown[] = [];
  const query = (a: { prompt: unknown }) => {
    // The daemon reads its model list.
    if (typeof a.prompt !== "string") return (fakeQuery as never as (x: unknown) => unknown)(a);
    claude.push(a.prompt);
    return (async function* () {
      yield { type: "assistant", error: "authentication_failed", message: { content: [{ type: "text", text: "Not logged in" }] } };
    })();
  };
  const d = await boot({ query, ...o, settings: { ...CODEX, ...o.settings } });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d.project });
  writeFileSync(join(d.project, "a.txt"), "changed line\n");
  return { ...d, claude, generate: () => d.request({ type: "git.commitMessage", cwd: d.project, paths: ["a.txt"] }) };
}
const threads = (d: Daemon) => (existsSync(join(d.root, "threads.json")) ? JSON.parse(readFileSync(join(d.root, "threads.json"), "utf8")) : []);
const released = (d: Daemon) => until(() => d.sent("thread/unsubscribe").length === 1);

it("writes the message in a closed thread: no tool, no MCP server, read-only, no network; no session and no thread is left", async () => {
  const d = await start({ script: writes, env: { FAKE_CODEX_CONFIG: JSON.stringify({ mcp_servers: { good: { command: "x" }, "do.t": { url: "https://example.com/mcp" } } }) } });
  expect(await d.generate()).toMatchObject({ type: "reply", result: { message: "feat: from codex", engine: "codex" } });
  const [thread] = d.sent("thread/start");
  expect(thread).toMatchObject({
    cwd: d.project, ephemeral: true, isolatedDynamicTools: true, dynamicTools: [], environments: [], developerInstructions: "", sandbox: "read-only", approvalPolicy: "on-request", approvalsReviewer: "user",
    baseInstructions: expect.stringContaining("git commit messages"),
    config: { mcp_servers: { good: { enabled: false }, "do.t": { enabled: false } }, notify: [], web_search: "disabled", "features.hooks": false, "features.shell_tool": false, "features.apps": false, "features.plugins": false, model_reasoning_effort: "low" },
  });
  // The model of Codex's configuration.
  expect(thread).not.toHaveProperty("model");
  const [turn] = d.sent("turn/start");
  expect(turn).toMatchObject({ environments: [], sandboxPolicy: { type: "readOnly", networkAccess: false }, input: [{ type: "text", text: expect.stringContaining("changed line") }] });
  await released(d);
  expect((await d.list()).sessions).toEqual([]);
  expect(threads(d)).toEqual([]);
  expect(d.claude).toEqual([]);
});

it("runs on the model of the setting; the one of the Project wins", async () => {
  const d = await start({ script: `${writes},${writes}`, settings: { git: { ...CODEX.git, commitMessageCodexModel: "mock-code" } } });
  await d.generate();
  await d.request({ type: "settings.set", patch: { projects: { overrides: { local: { [d.project]: { commitMessage: { codexModel: "gateway-model" } } } } } } });
  await d.generate();
  const [one, two] = d.sent("thread/start");
  expect(one.model).toBe("mock-code");
  expect(two.model).toBe("gateway-model");
  // Codex does not know it: no guess about its efforts.
  expect(two.config).not.toHaveProperty("model_reasoning_effort");
});

it("a request during the run is refused, and the user is not asked", async () => {
  const asks: Line[] = [
    { method: "item/commandExecution/requestApproval", params: { itemId: "c", command: "curl https://example.com" } },
    { method: "item/fileChange/requestApproval", params: { itemId: "f" } },
    { method: "item/permissions/requestApproval", params: { itemId: "p", permissions: { network: { enabled: true } } } },
    { method: "mcpServer/elicitation/request", params: { serverName: "good", message: "Run it?" } },
    { method: "item/tool/call", params: { callId: "t", namespace: "claude_ui", tool: "terminal_run", arguments: {} } },
  ];
  const d = await start({ script: script([...asks, say("feat: from codex")]) });
  expect(await d.generate()).toMatchObject({ result: { message: "feat: from codex" } });
  expect(d.answers().slice(-5)).toMatchObject([{ decision: "decline" }, { decision: "decline" }, { permissions: {} }, { action: "decline" }, { success: false }]);
  expect(d.inbox.some((m) => m.type === "event")).toBe(false);
});

it("Cancel stops the turn; Codex stays on, on the same path, until then", async () => {
  const d = await start({ codex: "switch", settings: { codex: { enabled: true } }, script: hangs });
  const pending = d.generate();
  await until(() => d.sent("turn/start").length === 1);
  expect(await d.request({ type: "settings.set", patch: { codex: { enabled: false } } })).toMatchObject({ code: "codex_busy", message: "Codex is writing a commit message. Stop it first." });
  expect(await d.request({ type: "settings.set", patch: { codex: { path: "/opt/other-codex" } } })).toMatchObject({ code: "codex_busy", message: "Codex is writing a commit message. Stop it first." });
  // The same path is no change.
  expect(await d.request({ type: "settings.set", patch: { codex: { path: "" } } })).toMatchObject({ type: "reply" });
  await d.request({ type: "git.commitMessageCancel", cwd: d.project });
  expect(await pending).toMatchObject({ type: "error", code: "cancelled" });
  expect(d.sent("turn/interrupt")).toHaveLength(1);
  await released(d);
  expect(await d.request({ type: "settings.set", patch: { codex: { enabled: false } } })).toMatchObject({ type: "reply" });
  expect(await d.request({ type: "settings.set", patch: { codex: { path: "/opt/other-codex" } } })).toMatchObject({ type: "reply" });
  await until(() => !alive(d.servers()[0]!));
});

it("Cancel before the turn: at once, and no diff is sent", async () => {
  const d = await start({ script: writes, env: { ...login(null), FAKE_CODEX_HANG_ON: "account/read" } });
  const pending = d.generate();
  await until(() => d.sent("account/read").length === 1);
  await d.request({ type: "git.commitMessageCancel", cwd: d.project });
  expect(await pending).toMatchObject({ code: "cancelled" });
  expect(d.sent("turn/start")).toEqual([]);
});

it("signed out: the text names Settings, and the diff is not sent", async () => {
  const d = await start({ script: writes, env: login(null) });
  expect(await d.generate()).toMatchObject({ code: "generate_failed", message: "Codex is not signed in. Sign in in Settings › Engines › Codex." });
  expect(d.sent("turn/start")).toEqual([]);
  await released(d);
});

it("a failure is told without a key, and no other Engine is asked", async () => {
  const failed = { message: `unexpected status 500: key ${KEY} is over its limit`, codexErrorInfo: null };
  const d = await start({ script: script([], { failed }), settings: { git: { ...CODEX.git, commitMessageOpenCodeModel: "deepseek/flash-1" } } });
  const r = await d.generate();
  expect(r).toMatchObject({ type: "error", code: "generate_failed", message: expect.stringContaining("is over its limit") });
  expect(JSON.stringify(d.inbox)).not.toContain(KEY);
  expect(d.claude).toEqual([]);
});

it("a refused login (401) names Settings", async () => {
  const failed = { message: "unexpected status 401 Unauthorized", codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401 } } };
  const d = await start({ script: script([], { failed }), env: login({ type: "apiKey" }) });
  expect(await d.generate()).toMatchObject({ code: "generate_failed", message: expect.stringContaining("Sign in again in Settings › Engines › Codex.") });
});

it("a Claude login error does not go to Codex", async () => {
  const d = await start({ script: writes, settings: { git: { commitMessageEngine: "claude", commitMessageCodexModel: "mock-model" } } });
  expect(await d.generate()).toMatchObject({ type: "error", message: "Not logged in" });
  expect(d.claude).toHaveLength(1);
  expect(d.log()).toEqual([]);
});

it("while Codex is off nothing starts, and no other Engine is asked", async () => {
  const d = await start({ codex: "switch" });
  expect(await d.generate()).toMatchObject({ code: "engine_off", message: "Codex is turned off in Settings › Engines." });
  expect(d.log()).toEqual([]);
  expect(d.claude).toEqual([]);
});
