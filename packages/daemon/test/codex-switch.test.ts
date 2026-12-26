// @module-tag user-visible
// @module-tag slow
// The switch of Codex (Settings `codex.enabled`, docs/spec.md "Codex engine"): off costs nothing, acts without a restart and deletes nothing.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { codexPluginLimits } from "../src/codex-plugins.ts";
import { createCodexServer } from "../src/codex-server.ts";
import { WHILE_OFF, type SessionRequest } from "../src/engine-off.ts";
import { alive, boot, script, THREAD, TURN, until, type Line } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const OFF = "Codex is turned off in Settings › Engines.";
const refused = { type: "error", code: "engine_off", message: OFF };
const flip = (d: Daemon, enabled: boolean) => d.request({ type: "settings.set", patch: { codex: { enabled } } });
const saved = (d: Daemon) => JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"));
const threads = (d: Daemon) => JSON.parse(readFileSync(join(d.root, "threads.json"), "utf8")).map((t: { id: string }) => t.id);
const codexRows = async (d: Daemon) => (await d.list()).sessions.filter((s) => s.engine === "codex");
const engines = async (d: Daemon) => (await d.list()).engines.map((e) => e.engine);
const ON = { settings: { codex: { enabled: true } } };

it("off: no row, no process, not even `codex --version`; each request says that it is off", async () => {
  const d = await boot({ codex: "switch" });
  expect(await engines(d)).toEqual(["claude", "opencode"]);
  for (const msg of [
    { type: "session.create", cwd: d.project, engine: "codex" },
    { type: "codex.status" },
    { type: "codex.account", start: true },
    { type: "codex.login", method: "device" },
    { type: "codex.logout" },
    { type: "mcp.list", cwd: d.project, engine: "codex" },
    { type: "mcp.add", cwd: d.project, engine: "codex", name: "one", scope: "user", config: { transport: "http", url: "https://example.com/mcp" } },
    { type: "skills.list", cwd: d.project, engine: "codex" },
    { type: "plugins.list", cwd: d.project, engine: "codex", available: true },
    { type: "plugins.install", cwd: d.project, engine: "codex", pluginId: "a@b", scope: "user", handle: '["/x"]' },
    { type: "plugins.uninstall", cwd: d.project, engine: "codex", pluginId: "a@b", scope: "user" },
    { type: "plugins.setEnabled", cwd: d.project, engine: "codex", pluginId: "a@b", enabled: true },
    { type: "marketplace.list", cwd: d.project, engine: "codex" },
    { type: "marketplace.add", cwd: d.project, engine: "codex", source: "acme/tools" },
    { type: "marketplace.update", cwd: d.project, engine: "codex", name: "b" },
    { type: "marketplace.remove", cwd: d.project, engine: "codex", name: "b" },
  ])
    expect(await d.request(msg)).toMatchObject(refused);
  expect(await d.request({ type: "models.list", engine: "codex" })).toMatchObject({ type: "error", message: OFF });
  // Also with Codex as the engine of new sessions.
  await d.request({ type: "settings.set", patch: { sessions: { engine: "codex" } } });
  await d.list();
  expect(d.log()).toEqual([]);
  expect((await d.request({ type: "settings.get" })).result.daemon.codexForced).toBeUndefined();
});

it("turns on and off without a restart; a session is hidden, not changed, and comes back with its name and model", async () => {
  const d = await boot({ codex: "switch", script: script([], { open: true }) });
  expect(await flip(d, true)).toMatchObject({ type: "reply" });
  await until(() => d.inbox.some((m) => m.type === "sessions.changed"));
  expect(await engines(d)).toContain("codex");
  const id = await d.session("acceptEdits");
  await d.request({ type: "session.setModel", sessionId: id, model: "mock-model" });
  await d.prompt(id);
  await until(() => d.state(id) === "running");

  expect(await flip(d, false)).toMatchObject({ type: "error", code: "codex_busy", message: "A Codex session is running. Stop it first." });
  expect(d.appSettings.get().codex.enabled).toBe(true);
  await d.request({ type: "session.interrupt", sessionId: id });
  await d.idle(id);
  expect(await d.request({ type: "session.rename", sessionId: id, title: "Kept" })).toMatchObject({ type: "reply" });
  expect(await codexRows(d)).toMatchObject([{ id }]);
  await until(() => d.inbox.filter((m) => m.type === "sessions.changed").length > 1);
  const before = saved(d)[id];
  expect(before).toMatchObject({ model: "mock-model", permissionMode: "acceptEdits" });

  expect(await flip(d, false)).toMatchObject({ type: "reply" });
  await until(() => !alive(d.servers()[0]!));
  const calls = d.log().length;
  for (let i = 0; i < 2; i++) expect(await codexRows(d)).toEqual([]);
  expect(await engines(d)).not.toContain("codex");
  for (const msg of [{ type: "session.prompt", text: "hi" }, { type: "session.bash", command: "ls" }, { type: "session.delete" }, { type: "session.rename", title: "x" }, { type: "session.archive", archived: true }])
    expect(await d.request({ sessionId: id, ...msg })).toMatchObject(refused);
  expect(saved(d)[id]).toEqual(before);
  expect(threads(d)).toEqual([id]);
  expect(d.log()).toHaveLength(calls);

  await flip(d, true);
  // At once, also before Codex has answered.
  expect(await codexRows(d)).toMatchObject([{ id, title: "Kept", model: "mock-model", permissionMode: "acceptEdits" }]);
  await d.prompt(id, "again");
  await until(() => d.state(id) === "running");
  expect(d.sent("turn/start").at(-1)).toMatchObject({ threadId: id });
});

it("off after a restart: all that is saved of a session stays, also its links and its files; on again, it opens", async () => {
  const a = await boot({ codex: "switch", ...ON });
  const id = await a.session("plan");
  await a.prompt(id);
  await a.idle(id);
  await a.request({ type: "session.rename", sessionId: id, title: "Kept" });
  a.close();
  const file = join(a.root, "sessions.json");
  // Older than the grace period of the clean-up, with every link a Codex session can have.
  const entry = { ...saved(a)[id], saved: 1, coordinatorId: "00000000-0000-4000-8000-000000000001", name: "w1", watchedBy: "00000000-0000-4000-8000-000000000002", codexSubagents: { t1: { mode: "plan" } }, codexForks: { t2: { callId: "f1", turns: ["u1"] } } };
  const aside = { ownerId: "00000000-0000-4000-8000-000000000003", saved: 1 };
  const ASIDE = "00000000-0000-7000-8000-0000000000aa";
  writeFileSync(file, JSON.stringify({ [id]: entry, [ASIDE]: aside }));
  const uploads = join(a.root, "uploads");
  mkdirSync(join(uploads, id), { recursive: true });
  utimesSync(join(uploads, id), 1, 1);

  const d = await boot({ codex: "switch", root: a.root, uploadDir: uploads });
  await d.list();
  await d.list();
  await new Promise((r) => setTimeout(r, 200));
  expect(saved(d)).toEqual({ [id]: entry, [ASIDE]: aside });
  expect(existsSync(join(uploads, id))).toBe(true);
  expect(threads(d)).toEqual([id]);
  // The page keeps the tab: `unknown_session` would close it.
  expect(await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).toMatchObject(refused);
  expect(await d.request({ type: "session.delete", sessionId: id })).toMatchObject(refused);
  expect(d.log().filter((l) => l.argv).length).toBe(a.log().filter((l) => l.argv).length);

  await flip(d, true);
  expect(await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).toMatchObject({ type: "reply", result: { title: "Kept" } });
});

it("while off, each request about a session is refused or only reads and takes back, for a session and for an open aside; nothing changes", async () => {
  const d = await boot({ codex: "switch", ...ON, script: "plain,plain" });
  const id = await d.session();
  await d.prompt(id);
  await d.idle(id);
  const aside = (await d.request({ type: "aside.open", sessionId: id, text: "why?" })).result.session.id as string;
  await d.request({ type: "session.subscribe", sessionId: aside, sinceSeq: 0 });
  await until(() => d.state(aside) === "idle");
  await flip(d, false);
  const before = saved(d);
  const settings = structuredClone(d.appSettings.get());
  const calls = d.log().length;
  // What a request needs to be more than a bad one.
  const args: Partial<Record<SessionRequest, object>> = {
    "session.enqueue": { text: "later" },
    "session.rename": { title: "x" },
    "session.setModel": { model: "mock-model" },
    "session.setPermissionMode": { mode: "plan" },
    "worker.keepOpen": { keepOpen: true },
    "back.set": { partId: "p", title: "t" },
    "discussion.point": { partId: "p", title: "t", anchor: { text: "a" }, reply: "r", text: "q" },
    "fs.upload": { name: "a.txt", data: "eA==" },
  };
  for (const sessionId of [id, aside])
    for (const [type, rule] of Object.entries(WHILE_OFF)) {
      const r = await d.request({ type, sessionId, cwd: d.project, ...args[type as SessionRequest] });
      if (rule === "off") expect(r, type).toMatchObject(refused);
      else expect(r.code, type).not.toBe("engine_off");
    }
  expect(saved(d)).toEqual(before);
  expect(d.appSettings.get()).toEqual(settings);
  expect(d.log()).toHaveLength(calls);
  expect(threads(d).sort()).toEqual([id, aside].sort());
});

it("is not turned off while a plugin or marketplace is downloaded: the change is not cut in the middle", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "cxp-")), "plugins.json");
  writeFileSync(file, "{}");
  const d = await boot({ codex: "switch", ...ON, env: { FAKE_CODEX_PLUGINS: file } });
  const { slowMs } = codexPluginLimits;
  codexPluginLimits.slowMs = 1500;
  try {
    const added = d.request({ type: "marketplace.add", cwd: d.project, engine: "codex", source: "https://slow.example.com/x.git" });
    await until(() => d.sent("marketplace/add").length === 1);
    expect(await flip(d, false)).toMatchObject({ type: "error", code: "codex_busy", message: "Codex is downloading a plugin or marketplace. Wait until that is done." });
    expect(d.appSettings.get().codex.enabled).toBe(true);
    expect(await added).toMatchObject({ type: "error", code: "codex_failed" });
  } finally {
    codexPluginLimits.slowMs = slowMs;
  }
  expect(await flip(d, false)).toMatchObject({ type: "reply" });
  await until(() => d.servers().every((pid) => !alive(pid)));
  expect(readFileSync(file, "utf8")).toBe("{}");
});

const LOGIN = { env: { FAKE_CODEX_PROVIDER: "openai", FAKE_CODEX_ACCOUNT: JSON.stringify({ account: { type: "apiKey" }, requiresOpenaiAuth: true }) } };

it("a waiting message that starts to go while Codex is turned off stays with the reason, and goes out when it is on again", { tags: ["regression"] }, async () => {
  const a = await boot({ codex: "switch", ...ON, ...LOGIN });
  const id = await a.session();
  await a.prompt(id);
  await a.idle(id);
  a.close();
  // After a restart the login is read before the turn: Codex goes off in between.
  const d = await boot({ codex: "switch", ...ON, ...LOGIN, root: a.root });
  await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
  await flip(d, false);
  await flip(d, true);
  const turns = d.sent("turn/start").length;
  await d.request({ type: "session.enqueue", sessionId: id, text: "later" });
  expect(await flip(d, false)).toMatchObject({ type: "reply" });
  const queue = () => d.events(id).filter((p) => p.type === "prompt_queue").at(-1)?.items;
  await until(() => queue()?.[0]?.error === OFF);
  expect(d.parts(id).filter((p) => p.type === "user_text" && p.text === "later")).toEqual([]);
  await flip(d, true);
  await until(() => d.sent("turn/start").length > turns);
  expect(d.sent("turn/start").at(-1).input[0].text).toBe("later");
});

it("an aside left open is not tried for deletion while off, and a due reminder waits", { tags: ["regression"] }, async () => {
  const lines = vi.spyOn(console, "log").mockImplementation(() => {});
  const d = await boot({ codex: "switch", ...ON, script: "plain,plain", idleCloseMs: 200, remindMs: 50 });
  const id = await d.session();
  await d.prompt(id);
  await d.idle(id);
  const aside = (await d.request({ type: "aside.open", sessionId: id, text: "why?" })).result.session.id as string;
  await until(() => threads(d).includes(aside));
  for (let i = 0; i < 100 && (await flip(d, false)).type === "error"; i++) await new Promise((r) => setTimeout(r, 20));
  d.appSettings.changeMarks((m) => void (m[id] = [{ partId: "p", title: "t", at: 1, remindAt: 1 }]));
  await new Promise((r) => setTimeout(r, 900));
  const log = lines.mock.calls.map(([m]) => String(m)).filter((m) => m.includes("aside"));
  lines.mockRestore();
  expect(log).toEqual([]);
  const mark = () => d.appSettings.get().back.marks[id]?.[0];
  expect(mark()).toBeDefined();
  expect(mark()!.remindedAt).toBeUndefined();
  await flip(d, true);
  await until(() => !!mark()?.remindedAt);
});

it("CLAUDE_UI_EXPERIMENTAL_CODEX=1 keeps Codex on, whatever the setting says, and Settings is told", async () => {
  const d = await boot();
  expect((await d.request({ type: "settings.get" })).result).toMatchObject({ settings: { codex: { enabled: false } }, daemon: { codexForced: true } });
  const id = await d.session();
  await flip(d, false);
  await d.prompt(id);
  await d.idle(id);
});

it("a Claude session whose id looks like one of Codex is Claude's while Codex is off", { tags: ["regression"] }, async () => {
  const id = "0199aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee";
  const d = await boot({ codex: "switch", transcripts: [id] });
  expect(await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).toMatchObject({ type: "reply", result: { session: { engine: "claude" } } });
});

it("the process does not start while Codex is off, whoever asks", { tags: ["contract"] }, async () => {
  let off = true;
  const s = createCodexServer({ path: () => "", command: [process.execPath, "-e", "process.exit(3)"], off: () => off });
  await expect(s.request("x", {})).rejects.toThrow(OFF);
  off = false;
  await expect(s.request("x", {})).rejects.toThrow("Codex did not start");
  await s.close();
});

describe("a turn that Codex starts for the end of a background subagent", { tags: ["user-visible"], timeout: 30_000 }, () => {
  const KID = "00000000-0000-7000-8000-0000000000c1";
  const note = (method: string, params: object): Line => ({ notify: true, method, params });
  const over = (threadId: string, id: string, status = "completed") => note("turn/completed", { threadId, turn: { id, status, items: [], error: null, durationMs: 1 } });
  /** The turn of the prompt ended and its subagent asks; `report()` answers: the subagent ends, and Codex starts the turn "report" by itself. */
  async function waiting() {
    const lines: Line[] = [
      note("item/completed", { item: { type: "subAgentActivity", id: "spawn", kind: "started", agentThreadId: KID, agentPath: "/root/reader", startedAtMs: 1 } }),
      note("turn/started", { threadId: KID, turn: { id: "kid", rootTurnId: TURN } }),
      over(THREAD, TURN),
      { method: "item/commandExecution/requestApproval", params: { threadId: KID, turnId: "kid", itemId: "c1", command: "/bin/zsh -lc 'touch a'" } },
      over(KID, "kid"),
      note("item/started", { item: { type: "subAgentActivity", id: "done", kind: "completed", agentThreadId: KID } }),
      note("turn/started", { turn: { id: "report", rootTurnId: TURN } }),
      { client: true, method: "turn/interrupt", params: {} },
      over(THREAD, "report", "interrupted"),
    ];
    const d = await boot({ codex: "switch", ...ON, script: script(lines, { open: true }) });
    const id = await d.session();
    await d.prompt(id);
    const card = await d.card(id);
    await until(() => d.parts(id).some((p) => p.type === "turn_result"));
    return { d, id, report: () => d.respond(card, "allow") };
  }

  it("Codex cannot be turned off until it is over", async () => {
    const { d, id, report } = await waiting();
    expect(await flip(d, false)).toMatchObject({ type: "error", code: "codex_busy" });
    await report();
    await until(() => d.state(id) === "running");
    expect(await flip(d, false)).toMatchObject({ type: "error", code: "codex_busy" });
    await d.request({ type: "session.interrupt", sessionId: id });
    await until(() => d.state(id) === "idle");
    expect(d.sent("turn/interrupt").map((p) => p.turnId)).toEqual(["report"]);
    expect(await flip(d, false)).toMatchObject({ type: "reply" });
  });

  it("does not run when another daemon turned Codex off meanwhile", async () => {
    const { d, id, report } = await waiting();
    // The settings file is shared: this daemon gets no `settings.set`.
    d.appSettings.set({ codex: { enabled: false } });
    await report();
    await until(() => d.sent("turn/interrupt").length === 1);
    await until(() => d.state(id) === "idle");
    expect(d.parts(id).filter((p) => p.type === "notice").map((p) => p.text)).toEqual([`Codex started a turn for the result of a subagent. It was stopped: ${OFF} The model gets the result during your next prompt, or only with the one after it.`]);
  });
});

it("another daemon turned Codex off while a turn runs here: Stop still ends it, its command and its subagents, and Stop agent tells the parent", { tags: ["regression"] }, async () => {
  const item = (method: string, item: object): Line => ({ notify: true, method, params: { item } });
  const kid = (threadId: string) => [item("item/completed", { type: "subAgentActivity", id: threadId, kind: "started", agentThreadId: threadId, agentPath: "/root/reader", startedAtMs: 1 }), { notify: true, method: "turn/started", params: { threadId, turn: { id: `turn-${threadId}`, rootTurnId: TURN } } } as Line];
  const lines = [...kid("kid"), item("item/started", { type: "commandExecution", id: "c1", status: "inProgress", source: "unifiedExecStartup", command: "/bin/zsh -lc 'sleep 60'" })];
  const d = await boot({ codex: "switch", ...ON, script: script(lines, { open: true }) });
  const id = await d.session();
  await d.prompt(id);
  await until(() => d.parts(id).some((p) => p.type === "tool_call" && p.status === "running"));
  d.appSettings.set({ codex: { enabled: false } });
  await d.request({ type: "session.stopSubagent", sessionId: id, subagentId: "kid" });
  expect(d.sent("thread/inject_items")).toMatchObject([{ threadId: id }]);
  await d.request({ type: "session.interrupt", sessionId: id });
  await until(() => d.state(id) === "idle");
  expect(d.sent("turn/interrupt").map((p) => p.threadId)).toEqual(["kid", id]);
  await until(() => d.sent("thread/backgroundTerminals/clean").some((p) => p.threadId === id));
  expect(d.parts(id).filter((p) => p.type === "notice")).toEqual([]);
  expect(d.servers()).toHaveLength(1);
});
