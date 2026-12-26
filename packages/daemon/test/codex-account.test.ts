// @module-tag user-visible
// The Codex login of Settings › Engines (docs/spec.md "Codex engine"), only against the fake `codex`: no login of a real one is ever run.
import { readFileSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createEngineArea } from "../src/area-engine.ts";
import { createCodexAccounts } from "../src/codex-account.ts";
import { createCodexRedact } from "../src/codex-redact.ts";
import { boot, OTHER_HOST, script, toolCall, until } from "./codex-boot.ts";

const CHATGPT = { state: "chatgpt", email: "alice@example.com", plan: "plus" };
const SIGNED_OUT = "Codex is not signed in. Sign in in Settings › Engines › Codex.";
type Daemon = Awaited<ReturnType<typeof boot>>;
const on = (logins: object[] = [{}], env: Record<string, string> = {}) => boot({ env: { FAKE_CODEX_LOGINS: JSON.stringify(logins), ...env } });
const pushes = (d: Daemon) => (d.inbox as any[]).filter((m) => m.type === "codex.account");
/** The push that ends sign-in `id`. */
const ended = async (d: Daemon, id: string) => {
  await until(() => pushes(d).some((m) => m.login?.id === id && m.login.ok !== undefined));
  return pushes(d).find((m) => m.login?.id === id && m.login.ok !== undefined);
};
const account = async (d: Daemon) => (await d.request({ type: "codex.account" })).result.account;

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => void (warn = vi.spyOn(console, "error").mockImplementation(() => {})));
afterEach(() => warn.mockRestore());

it.each([
  ["signed out", { account: null, requiresOpenaiAuth: true }, { state: "signedOut" }],
  ["ChatGPT", { account: { type: "chatgpt", email: "alice@example.com", planType: "plus" }, requiresOpenaiAuth: true }, CHATGPT],
  ["an API key", { account: { type: "apiKey" }, requiresOpenaiAuth: true }, { state: "apiKey" }],
  ["a provider without a login", { account: null, requiresOpenaiAuth: false }, { state: "provider" }],
  ["Bedrock", { account: { type: "amazonBedrock" }, requiresOpenaiAuth: true }, { state: "other" }],
])("names the login state: %s", async (_name, answer, state) => {
  const d = await on([{}], { FAKE_CODEX_ACCOUNT: JSON.stringify(answer) });
  expect((await d.request({ type: "codex.account", start: true })).result.account).toEqual(state);
});

it("asking for the account does not start Codex", async () => {
  const d = await on();
  expect(await account(d)).toEqual({ state: "stopped" });
  expect(d.log()).toEqual([]);
});

it("a browser sign-in ends signed in, for every page", async () => {
  const d = await on();
  const other = await d.connect();
  const { result } = await d.request({ type: "codex.login", method: "browser" });
  expect(result).toEqual({ loginId: expect.any(String), url: expect.stringContaining("https://auth.example.com/authorize") });
  expect(await ended(d, result.loginId)).toEqual({ type: "codex.account", account: CHATGPT, login: { id: result.loginId, ok: true } });
  await until(() => other.got.some((m: any) => m.type === "codex.account" && m.account?.state === "chatgpt"));
  expect(await account(d)).toEqual(CHATGPT);
});

it("a device code sign-in gives address and code; a page that missed the end asks for it", async () => {
  const d = await on();
  const { result } = await d.request({ type: "codex.login", method: "device" });
  expect(result).toEqual({ loginId: expect.any(String), url: "https://auth.example.com/device", code: "ABCD-1234" });
  expect(d.sent("account/login/start")).toEqual([{ type: "chatgptDeviceCode" }]);
  await ended(d, result.loginId);
  expect((await d.request({ type: "codex.account" })).result).toEqual({ account: CHATGPT, login: { id: result.loginId, ok: true } });
});

it("a sign-in that Codex completes before its answer counts, and is told after the reply", async () => {
  const d = await on([{ early: true }]);
  const { result } = await d.request({ type: "codex.login", method: "device" });
  expect(await ended(d, result.loginId)).toMatchObject({ login: { ok: true }, account: CHATGPT });
  const at = (f: (m: any) => boolean) => d.inbox.findIndex(f);
  expect(at((m) => m.type === "reply" && m.result?.loginId === result.loginId)).toBeLessThan(at((m) => m.login?.id === result.loginId));
});

it("a browser on another machine cannot start the browser sign-in", async () => {
  const d = await on();
  const phone = await d.connect(OTHER_HOST);
  expect(await phone.request({ type: "codex.login", method: "browser" })).toMatchObject({ type: "error", code: "codex_login_remote" });
  expect(d.sent("account/login/start")).toEqual([]);
  expect(await phone.request({ type: "codex.login", method: "device" })).toMatchObject({ type: "reply" });
});

it("a failed sign-in keeps the reason and a second try works", async () => {
  const d = await on([{ error: "The code expired" }, {}]);
  const first = (await d.request({ type: "codex.login", method: "device" })).result.loginId;
  expect(await ended(d, first)).toMatchObject({ account: { state: "signedOut" }, login: { ok: false, error: "The code expired" } });
  const second = (await d.request({ type: "codex.login", method: "device" })).result.loginId;
  expect(await ended(d, second)).toMatchObject({ login: { ok: true } });
});

it("a second sign-in ends the first; a cancel is told to Codex once", async () => {
  const d = await on([{ hold: true }]);
  const first = (await d.request({ type: "codex.login", method: "device" })).result.loginId;
  const second = (await d.request({ type: "codex.login", method: "device" })).result.loginId;
  expect(await ended(d, first)).toMatchObject({ login: { ok: false, error: "Another sign-in was started." } });
  expect((await d.request({ type: "codex.account" })).result.login).toEqual({ id: second });
  for (const _ of [1, 2]) expect(await d.request({ type: "codex.loginCancel", loginId: second })).toMatchObject({ type: "reply" });
  expect(d.sent("account/login/cancel")).toEqual([{ loginId: first }, { loginId: second }]);
});

it("Codex ends during a sign-in: it failed, and the next one starts Codex again", async () => {
  const d = await on([{ hold: true }], { FAKE_CODEX_EXIT_ON: "model/list" });
  const { loginId } = (await d.request({ type: "codex.login", method: "device" })).result;
  await d.request({ type: "models.list", engine: "codex", cwd: d.project });
  expect(await ended(d, loginId)).toMatchObject({ account: { state: "stopped" }, login: { ok: false, error: "Codex stopped during the sign-in." } });
  expect(await d.request({ type: "codex.login", method: "device" })).toMatchObject({ type: "reply" });
  expect(d.servers()).toHaveLength(2);
});

it.each(["javascript:alert(1)", "http://evil.example/login", "no address"])("an unsafe sign-in address is refused: %s", async (url) => {
  const d = await on([{ url, hold: true }]);
  const r = await d.request({ type: "codex.login", method: "device" });
  expect(r).toMatchObject({ type: "error", code: "codex_login_failed" });
  expect(r.message).not.toContain(url);
  expect(d.sent("account/login/cancel")).toHaveLength(1);
});

it("an API key signs in; one with a line break or of the wrong type is refused without repeating it", async () => {
  const d = await on();
  for (const key of ["sk-test-first\nsecond", "short", 7]) {
    const r = await d.request({ type: "codex.login", method: "apiKey", key });
    expect(r).toMatchObject({ type: "error", code: "bad_request" });
    expect(r.message).not.toMatch(/first|second|short/);
  }
  expect(d.sent("account/login/start")).toEqual([]);
  expect((await d.request({ type: "codex.login", method: "apiKey", key: " sk-test-key-of-the-user " })).result).toEqual({ account: { state: "apiKey" } });
  expect(d.sent("account/login/start")).toEqual([{ type: "apiKey", apiKey: "sk-test-key-of-the-user" }]);
});

it("sign-out is refused while a session runs, else it ends signed out", async () => {
  const d = await boot({ script: "interrupt", env: { FAKE_CODEX_ACCOUNT: JSON.stringify({ account: { type: "apiKey" }, requiresOpenaiAuth: true }) } });
  const id = await d.session();
  await d.prompt(id);
  await until(() => d.state(id) === "running" && d.sent("turn/start").length === 1);
  expect(await d.request({ type: "codex.logout" })).toMatchObject({ type: "error", code: "codex_busy" });
  expect(d.sent("account/logout")).toEqual([]);
  await d.request({ type: "session.interrupt", sessionId: id });
  await d.idle(id);
  expect((await d.request({ type: "codex.logout" })).result).toEqual({ account: { state: "signedOut" } });
});

const send = (d: Daemon, id: string, text = "go") => d.request({ type: "session.prompt", sessionId: id, text });
const REFUSED = { type: "error", code: "codex_signed_out", message: SIGNED_OUT };

it("a signed-out prompt is refused with the way out and stays with the user; after the sign-in, and with another provider, it runs", async () => {
  const d = await on([{}], { FAKE_CODEX_PROVIDER: "openai" });
  const id = await d.session();
  expect(await send(d, id)).toMatchObject(REFUSED);
  // Codex keeps nothing of it, so the text must not leave the prompt box: a restart would lose it.
  expect(d.parts(id).filter((p) => p.type === "user_text" || p.type === "notice")).toEqual([]);
  expect(d.sent("turn/start")).toEqual([]);
  const { result } = await d.request({ type: "session.create", cwd: d.project, engine: "codex", first: { text: "go", once: "k1", permissionMode: "default" } });
  expect(result.first).toEqual({ error: { code: "codex_signed_out", message: SIGNED_OUT } });
  // A new session needs no login.
  expect(await send(d, id, "/clear")).toMatchObject({ type: "reply" });
  expect(await send(d, id, "/compact")).toMatchObject(REFUSED);
  await ended(d, (await d.request({ type: "codex.login", method: "device" })).result.loginId);
  await d.prompt(id, "again");
  await until(() => d.sent("turn/start").length === 1);

  const own = await on();
  const custom = await own.session();
  await own.prompt(custom);
  await own.idle(custom);
  expect(own.sent("turn/start")).toHaveLength(1);
});

it("a prompt whose account answer is older than the sign-in is not refused", { tags: ["regression"] }, async () => {
  const on = new Map<string, () => void>();
  const answers: ((r: object) => void)[] = [];
  const signedIn = vi.fn();
  const server = {
    redact: createCodexRedact(),
    running: () => true,
    onGlobal: (method: string, f: () => void) => void on.set(method, f),
    onEnd: () => {},
    env: () => ({}),
    request: (method: string) => (method === "account/read" ? new Promise((r) => answers.push(r)) : Promise.resolve({ config: {} })),
  };
  const accounts = createCodexAccounts(server as never, () => {}, () => false, signedIn);
  accounts.learn("t1", "openai");
  const out = { account: null, requiresOpenaiAuth: true };
  const first = accounts.check("t1", "/work/proj");
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  answers[0]!(out);
  await expect(first).rejects.toThrow(SIGNED_OUT);
  const second = accounts.check("t1", "/work/proj");
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  on.get("account/updated")!();
  await vi.waitFor(() => expect(answers).toHaveLength(3));
  answers[2]!({ account: { type: "apiKey" }, requiresOpenaiAuth: true });
  await vi.waitFor(() => expect(signedIn).toHaveBeenCalledTimes(1));
  answers[1]!(out);
  await expect(second).resolves.toBeUndefined();
});

it("a command with an image is a message: refused like one while Codex is signed out", { tags: ["regression"] }, async () => {
  const d = await on([{}], { FAKE_CODEX_PROVIDER: "openai" });
  const id = await d.session();
  expect(await d.request({ type: "session.prompt", sessionId: id, text: "/clear", images: ["data:image/png;base64,AAAA"] })).toMatchObject(REFUSED);
  expect(d.parts(id).filter((p) => p.type === "user_text")).toEqual([]);
});

it("a queued message refused for the login shows the reason and goes out after the sign-in", { tags: ["regression"] }, async () => {
  const d = await on([{}], { FAKE_CODEX_PROVIDER: "openai" });
  const id = await d.session();
  const queue = () => d.events(id).filter((p) => p.type === "prompt_queue").at(-1)?.items;
  await d.request({ type: "session.enqueue", sessionId: id, text: "queued" });
  await until(() => !!queue()?.[0]?.error);
  expect(queue()).toMatchObject([{ text: "queued", error: SIGNED_OUT }]);
  expect(d.sent("turn/start")).toEqual([]);
  await ended(d, (await d.request({ type: "codex.login", method: "device" })).result.loginId);
  await until(() => d.sent("turn/start").length === 1);
  expect(d.sent("turn/start")[0].input).toMatchObject([{ text: "queued" }]);
  expect(queue()).toEqual([]);
});

it("the notice of a worker that a signed-out coordinator could not take goes out after the sign-in", { tags: ["regression"] }, async () => {
  const wait = (callId: string) => script(toolCall("orchestration", "worker_wait", {}, callId));
  const start = script(toolCall("orchestration", "worker_start", { name: "w1", engine: "claude", cwd: "/work/proj", prompt: "go" }, "c1"));
  const env = { FAKE_CODEX_PROVIDER: "openai", FAKE_CODEX_ACCOUNT: JSON.stringify({ account: { type: "apiKey" }, requiresOpenaiAuth: true }) };
  const d = await boot({ settings: { orchestration: { enabled: true } }, allowBypass: true, script: [start, wait("c2"), wait("c3")].join(","), env });
  const id = await d.session("bypassPermissions");
  await d.prompt(id);
  await until(() => d.answers().length === 2);
  await d.idle(id);
  const worker = (await d.list()).sessions.find((s) => s.workerName === "w1")!.id as string;
  expect(await d.request({ type: "codex.logout" })).toMatchObject({ type: "reply" });
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
  await d.request({ type: "session.subscribe", sessionId: worker, sinceSeq: 0 });
  await d.prompt(worker, "again");
  await until(() => warned.mock.calls.some(([m]) => String(m).includes("notice to coordinator")));
  warned.mockRestore();
  const turns = d.sent("turn/start").length;
  await ended(d, (await d.request({ type: "codex.login", method: "device" })).result.loginId);
  await until(() => d.sent("turn/start").length > turns);
  expect(d.sent("turn/start").at(-1)!.input[0].text).toContain("Worker w1: turn end");
});

it.each([
  ["another address of OpenAI in the config", { FAKE_CODEX_CONFIG: JSON.stringify({ openai_base_url: "http://gateway.example.com/v1" }) }],
  ["a config that could not be read", { FAKE_CODEX_CONFIG: "error" }],
  ["a key in the environment", { OPENAI_API_KEY: "placeholder" }],
])("a signed-out prompt goes out when Codex could still work: %s", { tags: ["regression"] }, async (_name, env) => {
  const d = await on([{}], { FAKE_CODEX_PROVIDER: "openai", ...env });
  const id = await d.session();
  await d.prompt(id);
  await d.idle(id);
  expect(d.sent("turn/start")).toHaveLength(1);
});

it("a prompt during a sign-out waits for its end", async () => {
  const d = await on([{}], { FAKE_CODEX_PROVIDER: "openai", FAKE_CODEX_ACCOUNT: JSON.stringify({ account: { type: "apiKey" }, requiresOpenaiAuth: true }), FAKE_CODEX_LOGOUT_MS: "300" });
  const id = await d.session();
  await d.request({ type: "codex.account" });
  const out = d.request({ type: "codex.logout" });
  await until(() => d.sent("account/logout").length === 1);
  expect(await send(d, id)).toMatchObject(REFUSED);
  await out;
  expect(d.sent("turn/start")).toEqual([]);
});

it("a session whose first prompt Codex did not take has no name and no archive yet", { tags: ["regression"] }, async () => {
  const file = script([]);
  writeFileSync(file, readFileSync(file, "utf8").replaceAll("turn/start\"", "turn/none\""));
  const d = await boot({ script: file });
  const id = await d.session();
  await d.prompt(id);
  await d.idle(id);
  const reason = "Send a prompt first: Codex keeps no session without one.";
  expect(await d.request({ type: "session.rename", sessionId: id, title: "Named" })).toMatchObject({ type: "error", message: reason });
  expect(await d.request({ type: "session.archive", sessionId: id, archived: true })).toMatchObject({ type: "error", message: reason });
  await d.prompt(id, "again");
  await until(() => d.sent("turn/start").length === 2);
  await d.idle(id);
  await until(() => d.state(id) === "idle" && d.parts(id).some((p) => p.type === "assistant_text"));
  expect(await d.request({ type: "session.rename", sessionId: id, title: "Named" })).toMatchObject({ type: "reply" });
});

it("a page behind a Hub does not get the browser sign-in", async () => {
  const at: unknown[] = [];
  const engineRequests = new Map([["codex.login", async (_m: unknown, _r: unknown, _f: unknown, ctx: unknown) => void at.push(ctx)]]);
  for (const fromHub of [false, true]) await createEngineArea({ engineRequests } as never, { sameHost: true, fromHub }).handlers["codex.login"]({ type: "codex.login", method: "browser" } as never, {} as never);
  expect(at).toEqual([{ local: true }, { local: false }]);
});

it("a sign-in nobody finishes ends after 15 minutes", async () => {
  vi.useFakeTimers();
  try {
    const sent: string[] = [];
    const told: any[] = [];
    const server = {
      redact: createCodexRedact(),
      running: () => true,
      onGlobal: () => () => {},
      onEnd: () => () => {},
      env: () => ({}),
      request: async (method: string) => (sent.push(method), method === "account/login/start" ? { loginId: "l1", verificationUrl: "https://auth.example.com/device", userCode: "ABCD-1234" } : { account: null, requiresOpenaiAuth: true }),
    };
    const accounts = createCodexAccounts(server as never, (r) => told.push(r), () => false, () => {});
    await accounts.login({ type: "codex.login", method: "device" } as never, { local: true });
    await vi.advanceTimersByTimeAsync(15 * 60_000 - 1);
    expect(sent).not.toContain("account/login/cancel");
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toContain("account/login/cancel");
    expect(told.at(-1)).toMatchObject({ login: { id: "l1", ok: false, error: "The sign-in took too long." } });
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["openai", { httpConnectionFailed: { httpStatusCode: 401 } }, "OpenAI refused the login of Codex (401). Sign in again in Settings › Engines › Codex."],
  ["openai", "unauthorized", "OpenAI refused the login of Codex (401). Sign in again in Settings › Engines › Codex."],
  ["acme", { responseTooManyFailedAttempts: { httpStatusCode: 401 } }, "The model provider refused the login of Codex (401)."],
])("a 401 of %s at the end of a turn names the way out, also after a restart", async (provider, codexErrorInfo, text) => {
  const error = { message: "unexpected status 401 Unauthorized, url: https://api.example.com/v1?k=1", codexErrorInfo };
  const child = "00000000-0000-7000-8000-0000000000c1";
  const agent = [
    { notify: true as const, method: "item/completed", params: { item: { type: "subAgentActivity", id: "spawn", kind: "started", agentThreadId: child, agentPath: "/root/reader", startedAtMs: 1 } } },
    { notify: true as const, method: "turn/started", params: { threadId: child, turn: { id: "ct" } } },
    { notify: true as const, method: "turn/completed", params: { threadId: child, turn: { id: "ct", status: "failed", items: [], error } } },
  ];
  const file = script([...agent, { notify: true, method: "error", params: { error, willRetry: false } }], { failed: error });
  const env = { FAKE_CODEX_PROVIDER: provider, FAKE_CODEX_ACCOUNT: JSON.stringify({ account: { type: "apiKey" }, requiresOpenaiAuth: true }) };
  const d = await boot({ script: file, env });
  const id = await d.session();
  await d.prompt(id);
  await d.idle(id);
  const notices = (x: Daemon) => x.parts(id).filter((p) => p.type === "notice").map((p) => p.text);
  const ofAgent = (x: Daemon) => x.parts(id).filter((p) => p.type === "tool_result").map((p) => [p.toolUseId, p.output]);
  expect(notices(d)).toEqual([text]);
  expect(ofAgent(d)).toEqual([["spawn", text]]);
  d.close();
  const again = await boot({ root: d.root, env });
  await again.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
  await until(() => again.parts(id).some((p) => p.type === "user_text"));
  expect(JSON.stringify(again.inbox)).toContain(text);
  expect(JSON.stringify(again.inbox)).not.toContain("api.example.com");
});
