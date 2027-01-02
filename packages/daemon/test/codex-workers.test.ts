// @module-tag user-visible
// @module-tag slow
// Workers on Codex (docs/spec.md "Orchestration", "Codex engine"): a real daemon and the fake `codex` binary.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { WORKER_ENGINES } from "@claude-ui/protocol";
import { boot, script, THREAD, TURN, toolCall, until, type Line } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof start>>;
type Boot = NonNullable<Parameters<typeof boot>[0]>;
const SERVER = { name: "orchestration", source: "sdk" };
const START = { sandbox: "read-only", approvalPolicy: "on-request", approvalsReviewer: "user" };
const note = (method: string, params: object): Line => ({ notify: true, method, params });
let n = 0;
const say = (text: string, ...more: Line[]) => script([...more, note("item/completed", { item: { type: "agentMessage", id: `m${++n}`, text } })]);
const git = (d: Daemon, ...args: string[]) => execFileSync("git", args, { cwd: d.project, encoding: "utf8" });

/** A daemon with orchestration on, in a repository with one commit. `script`: one entry per turn, in the order they start. */
async function start(o: Omit<Boot, "script" | "settings"> & { script?: string[]; orchestration?: object } = {}) {
  const { script: scripts, orchestration, ...rest } = o;
  const d = await boot({ allowBypass: true, ...rest, settings: { orchestration: { enabled: true, ...orchestration } }, ...(scripts && { script: scripts.join(",") }) });
  if (!existsSync(join(d.project, ".git"))) {
    execFileSync("git", ["init", "-q", "-b", "main", d.project]);
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "one"], { cwd: d.project });
  }
  return d;
}
/** A Claude session as coordinator, driven by its tools. */
async function claude(d: Daemon, mode = "default") {
  const id: string = (await d.request({ type: "session.create", cwd: d.project, engine: "claude" })).result.session.id;
  await d.request({ type: "session.setPermissionMode", sessionId: id, mode });
  return tools(d, id);
}
/** An OpenCode session as coordinator. */
async function opencode(d: Daemon, mode?: string) {
  const id: string = (await d.request({ type: "session.create", cwd: d.project, engine: "opencode" })).result.session.id;
  if (mode) expect(await d.request({ type: "session.setPermissionMode", sessionId: id, mode })).toMatchObject({ type: "reply" });
  return tools(d, id);
}
function tools(d: Daemon, id: string) {
  const call = async (name: string, args: object = {}, extra: object = {}) => {
    const r = (await d.daemon.orchestration.tools(id).find((t) => t.name === name)!.handler(args as never, extra)) as { content: { text: string }[]; isError?: boolean };
    return r.isError ? { error: r.content[0]!.text } : JSON.parse(r.content[0]!.text);
  };
  const worker = (extra: object = {}) => ({ name: "w1", engine: "codex", project: d.project, prompt: "go", ...extra });
  return {
    id,
    call,
    card: async (extra: object = {}) => (await d.daemon.orchestration.permissionCard(id, "mcp__orchestration__worker_start", worker(extra), SERVER))!,
    start: (extra: object = {}, more: object = {}) => call("worker_start", worker(extra), more),
    list: async (n = "w1") => (await call("worker_list")).workers.find((w: { name: string }) => w.name === n),
    /** The next event of a worker. */
    event: async (n = "w1") => (await call("worker_wait", { names: [n], timeoutMs: 8000 })).events[0],
  };
}
const threads = async (d: Daemon) => (await d.list()).sessions.filter((s) => s.engine === "codex");
const answer = (d: Daemon, n: number) => d.answers()[n].contentItems[0].text as string;

describe("a Codex worker", () => {
  it.each([
    ["all of it was made here: it goes", ["t1"], "t1"],
    ["another Codex used it: it stays, as a session", ["t1", "cli"], "t1"],
    ["Codex knows no thread of it (another CODEX_HOME): its link stays", [], undefined],
  ])("whose session another Codex deleted is removed; the thread of its inline task: %s", async (_, turns, linked) => {
    const RUN = "00000000-0000-7000-8000-0000000000c1";
    const a = await start({ script: [say("done")] });
    const before = await claude(a);
    const { sessionId } = await before.start();
    await before.event();
    a.daemon.close();
    writeFileSync(join(a.root, "threads.json"), JSON.stringify(linked ? [{ id: RUN, cwd: a.project, updatedAt: 1, turns: turns.map((id) => ({ id, status: "completed", items: [] })) }] : []));
    const file = join(a.root, "sessions.json");
    const saved = () => JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...saved(), [sessionId]: { ...saved()[sessionId], codexForks: { [RUN]: { callId: "i1", turns: ["t1"], inline: true } } } }));
    const d = await start({ root: a.root, transcripts: [before.id] });
    expect(await tools(d, before.id).call("worker_remove", { name: "w1" })).toMatchObject({ removed: true });
    expect(saved()[sessionId]).toEqual(linked ? undefined : { codexForks: { [RUN]: { callId: "i1", turns: ["t1"], inline: true } }, saved: expect.any(Number) });
    // The first list does not wait for Codex.
    await vi.waitFor(async () => expect((await threads(d)).map((s) => s.id)).toEqual(turns.length > 1 ? [RUN] : []));
    expect(JSON.parse(readFileSync(join(d.root, "threads.json"), "utf8"))).toHaveLength(turns.length > 1 ? 1 : 0);
  });

  it("of a Claude coordinator runs in a new worktree with its mode, model and effort, and its result comes as an event", async () => {
    const d = await start({ script: [say("RESULT: succeeded")] });
    const c = await claude(d, "acceptEdits");
    const args = { branch: "feat", mode: "plan", model: "mock-model", effort: "low" };
    expect((await c.card(args)).title).toMatch(/^Start Codex worker w1 in plan mode/);
    const w = await c.start(args);
    const cwd = join(d.project, ".claude", "worktrees", "feat");
    expect(w).toMatchObject({ name: "w1", engine: "codex", mode: "plan", cwd, branch: "feat" });
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "RESULT: succeeded", isError: false });
    expect(d.sent("thread/start")).toEqual([expect.objectContaining({ ...START, cwd })]);
    expect(d.sent("turn/start")).toEqual([expect.objectContaining({ threadId: w.sessionId, sandboxPolicy: { type: "readOnly", networkAccess: false }, collaborationMode: { mode: "plan", settings: expect.objectContaining({ model: "mock-model", reasoning_effort: "low" }) } })]);
    expect((await d.list()).sessions.find((s) => s.id === w.sessionId)).toMatchObject({ engine: "codex", coordinatorId: c.id, workerName: "w1", permissionMode: "plan" });
    expect(await c.call("worker_remove", { name: "w1" })).toMatchObject({ removed: true });
    expect(await threads(d)).toEqual([]);
  });

  it("of a Codex coordinator needs no engine, runs on the same app-server at the same time, and its events go to its coordinator", async () => {
    const begin = toolCall("orchestration", "worker_start", { name: "w1", cwd: "/work/proj", prompt: "go" }, "c1");
    const d = await start({ script: [script([...begin, ...toolCall("orchestration", "worker_wait", {}, "c2")]), say("RESULT: ok"), script([])] });
    const id = await d.session("acceptEdits");
    await d.prompt(id);
    const card = await d.card(id);
    expect(card.title).toMatch(/^Start Codex worker w1 in acceptEdits mode/);
    await d.respond(card, "allow");
    await until(() => d.answers().length === 2);
    expect(JSON.parse(answer(d, 0))).toMatchObject({ engine: "codex", mode: "acceptEdits" });
    expect(JSON.parse(answer(d, 1)).events).toMatchObject([{ name: "w1", type: "turn_end", result: "RESULT: ok" }]);
    await d.idle(id);
    expect(d.servers()).toHaveLength(1);
    expect((await threads(d)).filter((s) => s.id !== id)).toMatchObject([{ coordinatorId: id, permissionMode: "acceptEdits" }]);
  });

  it.each([
    ["an agent", { agent: "reviewer" }, "Codex has no agent types: put the role in the prompt."],
    ["a side", { side: "Ubuntu" }, "Codex workers run on this computer only: leave side out, or pass engine claude or opencode."],
    ["an unknown model", { model: "opus" }, "Unknown model opus. Valid values: default, mock-model, mock-code."],
    ["an effort that the model lacks", { model: "mock-code", effort: "high" }, "Effort high is not available for model mock-code. Valid values: default, low."],
  ])("with %s is refused before anything exists, and the card says so", async (_what, extra, error) => {
    const d = await start();
    const c = await claude(d);
    expect((await c.card({ branch: "feat", ...extra })).title).toBe(`Start Codex worker w1: ${error.replace(/\.$/, "")}, the call will fail`);
    expect(await c.start({ branch: "feat", ...extra })).toEqual({ error });
    expect(d.sent("thread/start")).toEqual([]);
    expect(git(d, "branch", "--list", "feat")).toBe("");
  });

  it.each([
    [undefined, "default"],
    ["plan", "plan"],
    ["acceptEdits", "acceptEdits"],
    ["bypassPermissions", "auto"],
  ])("of an OpenCode coordinator in %s runs in %s, reports to it and closes", async (mode, want) => {
    const d = await start({ opencode: {}, script: [say("RESULT: ok")] });
    const c = await opencode(d, mode);
    expect((await c.card()).title).toMatch(new RegExp(`^Start Codex worker w1 in ${want} mode`));
    expect(await c.start()).toMatchObject({ engine: "codex", mode: want });
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "RESULT: ok" });
    expect(d.sent("turn/start")[0].sandboxPolicy.type).toBe(want === "plan" ? "readOnly" : "workspaceWrite");
    expect(await c.call("worker_close", { name: "w1" })).toMatchObject({ closed: true });
    expect(await c.list()).toMatchObject({ live: false });
  });

  it("an OpenCode coordinator in Plan gives Claude and OpenCode workers plan too, and a wider mode needs the card", { tags: ["regression"] }, async () => {
    const d = await start({ opencode: {}, orchestration: { workerCap: 9 } });
    const c = await opencode(d, "plan");
    // Its own mode is the wider one below the plan agent.
    await d.request({ type: "session.setPermissionMode", sessionId: c.id, mode: "acceptEdits" });
    await d.request({ type: "session.setAgent", sessionId: c.id, agent: "plan" });
    expect((await c.start({ mode: "acceptEdits" })).error).toMatch(/needs the user's worker_start card.*start it in plan/);
    for (const engine of ["claude", "opencode"]) {
      expect((await c.card({ name: engine, engine })).title).toContain(`worker ${engine} in plan mode`);
      const w = await c.start({ name: engine, engine });
      expect(w).toMatchObject({ engine, mode: "plan" });
      // The fake Claude CLI reports its own mode.
      if (engine === "opencode") expect((await d.list()).sessions.find((s) => s.id === w.sessionId).agent).toBe("plan");
    }
    // Don't ask below the plan agent is still the ceiling.
    await d.request({ type: "session.setPermissionMode", sessionId: c.id, mode: "dontAsk" });
    expect((await c.start({ name: "w9", mode: "default" })).error).toMatch(/needs the user's worker_start card/);
  });

  it("an OpenCode worker in plan is refused where OpenCode has no plan agent: it would run as another agent", { tags: ["regression"] }, async () => {
    const d = await start({ opencode: { agents: [{ name: "build", mode: "primary", permission: [] }] } });
    const c = await claude(d, "plan");
    const error = `OpenCode has no plan agent in ${d.project}, so a worker cannot run in plan there. Pass another mode, or engine claude.`;
    expect((await c.card({ engine: "opencode", branch: "feat" })).title).toBe(`Start OpenCode worker w1: ${error.replace(/\.$/, "")}, the call will fail`);
    expect(await c.start({ engine: "opencode", branch: "feat" })).toEqual({ error });
    expect(git(d, "branch", "--list", "feat")).toBe("");
    expect((await d.list()).sessions.filter((s) => s.workerName)).toEqual([]);
    expect(await c.start({ engine: "opencode", mode: "default" })).toMatchObject({ mode: "default" });
  });

  it("an idle Codex session without a tab is released, the next prompt resumes it", async () => {
    const d = await start({ idleCloseMs: 300, script: [say("one"), say("two")] });
    const id: string = (await d.create()).result.session.id;
    await d.prompt(id);
    await until(() => d.sent("thread/unsubscribe").length === 1);
    expect((await threads(d))[0]).toMatchObject({ id, live: false });
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2);
    expect(d.sent("thread/resume")).toEqual([expect.objectContaining({ threadId: id, ...START })]);
  });

  it("a change of the Claude account keeps an idle Codex session, for all projects and for one", { tags: ["regression"] }, async () => {
    const d = await start({ orchestration: { closeFinished: false }, script: [say("one")] });
    const c = await claude(d);
    await c.start();
    await c.event();
    expect(await d.request({ type: "settings.set", patch: { projects: { overrides: { local: { [d.project]: { account: "cli" } } } } } })).toMatchObject({ type: "reply" });
    expect(await d.request({ type: "settings.set", patch: { claude: { account: "cli" }, projects: { overrides: { local: { [d.project]: { account: "" } } } } } })).toMatchObject({ type: "reply" });
    expect(await c.list()).toMatchObject({ live: true });
    expect(d.sent("thread/unsubscribe")).toEqual([]);
  });

  it("never gets more rights than its coordinator without the user's card; bypass gives auto, Don't ask is refused", async () => {
    const d = await start({ script: [say("a"), say("b")] });
    const c = await claude(d);
    expect((await c.start({ mode: "auto" })).error).toMatch(/needs the user's worker_start card/);
    expect(d.sent("thread/start")).toEqual([]);
    const card = await c.card({ mode: "auto" });
    expect(card.title).toMatch(/^Start Codex worker w1 in auto mode/);
    card.onAllow!();
    expect(await c.start({ mode: "auto" })).toMatchObject({ mode: "auto" });
    const wide = await claude(d, "bypassPermissions");
    expect(await wide.start()).toMatchObject({ mode: "auto" });
    for (const t of d.sent("turn/start")) expect(t).toMatchObject({ approvalsReviewer: "auto_review", sandboxPolicy: { type: "workspaceWrite" } });
    const strict = await claude(d, "dontAsk");
    expect(await strict.start()).toEqual({ error: "A Codex session in dontAsk could only read. Pass mode: plan, default, acceptEdits or auto." });
    expect((await strict.card()).title).toContain("the call will fail");
  });

  it("frees its place under the worker cap when it is closed, and worker_send takes it back, read-only until its turn starts", async () => {
    const d = await start({ orchestration: { workerCap: 1, closeFinished: false }, script: [say("one"), say("two"), say("three")] });
    const c = await claude(d, "acceptEdits");
    const w = await c.start();
    expect(await c.event()).not.toHaveProperty("closed");
    expect(await c.list()).toMatchObject({ state: "idle", live: true });
    expect((await c.start({ name: "w2" })).error).toMatch(/^Worker cap reached/);
    const told = () => d.inbox.filter((m) => (m as { type: string }).type === "sessions.changed").length;
    const before = told();
    expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    expect(await c.list()).toMatchObject({ live: false });
    await until(() => told() > before);
    expect(await c.start({ name: "w2" })).toMatchObject({ name: "w2" });
    await c.event("w2");
    expect((await c.call("worker_send", { name: "w1", text: "again" })).error).toMatch(/Worker cap reached/);
    await c.call("worker_close", { name: "w2" });
    expect(await c.call("worker_send", { name: "w1", text: "again" })).toMatchObject({ delivered: "new turn" });
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "three" });
    const order = d.log().filter((l) => l.msg?.params?.threadId === w.sessionId && /unsubscribe|resume|turn\/start/.test(l.msg?.method ?? "")).map((l) => l.msg!.method);
    expect(order).toEqual(["turn/start", "thread/unsubscribe", "thread/resume", "turn/start"]);
    expect(d.sent("thread/resume")).toEqual([expect.objectContaining(START)]);
    expect(await c.list()).toMatchObject({ live: true });
  });

  it("counts under the worker cap while its thread resumes", { tags: ["regression"] }, async () => {
    const d = await start({ env: { FAKE_CODEX_RESUME_MS: "600" }, orchestration: { workerCap: 1, closeFinished: true }, script: [say("one"), say("two"), say("three")] });
    const c = await claude(d, "acceptEdits");
    await c.start();
    await c.event();
    await c.start({ name: "w2" });
    await c.event("w2");
    expect(await c.call("worker_send", { name: "w1", text: "again" })).toMatchObject({ delivered: "new turn" });
    expect(await c.list()).toMatchObject({ live: true });
    expect((await c.call("worker_send", { name: "w2", text: "again" })).error).toMatch(/Worker cap reached/);
    expect((await c.start({ name: "w3" })).error).toMatch(/Worker cap reached/);
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "three" });
  });

  it.each(["worker_close", "worker_stop"])("with %s while its thread resumes stays closed and holds no place", { tags: ["regression"] }, async (stop) => {
    const d = await start({ env: { FAKE_CODEX_RESUME_MS: "400" }, orchestration: { workerCap: 1, closeFinished: false }, script: [say("one"), say("two")] });
    const c = await claude(d, "acceptEdits");
    const w = await c.start();
    await c.event();
    await c.call("worker_close", { name: "w1" });
    await c.call("worker_send", { name: "w1", text: "again" });
    await until(() => d.sent("thread/resume").length === 1);
    expect(await c.call(stop, { name: "w1" })).not.toHaveProperty("error");
    expect(await c.list()).toMatchObject({ state: "idle", live: false });
    // The resumed thread is released again.
    await until(() => d.sent("thread/unsubscribe").length === 2);
    expect(await c.list()).toMatchObject({ live: false });
    expect(d.sent("turn/start").filter((p) => p.threadId === w.sessionId)).toHaveLength(1);
    expect(await c.start({ name: "w2" })).toMatchObject({ name: "w2" });
  });

  it("counts under the worker cap while the user rewinds it, and cannot be closed until that ends", async () => {
    const d = await start({ env: { FAKE_CODEX_RESUME_MS: "600" }, orchestration: { workerCap: 1, closeFinished: false }, script: [say("one"), say("two")] });
    const c = await claude(d, "acceptEdits");
    const { sessionId } = await c.start();
    await c.event();
    await c.call("worker_close", { name: "w1" });
    await d.request({ type: "session.subscribe", sessionId, sinceSeq: 0 });
    const userMessageId = d.parts(sessionId).find((p) => p.type === "user_text").id;
    const cut = d.request({ type: "session.rewind", sessionId, userMessageId, mode: "conversation" });
    await until(() => d.sent("thread/resume").length === 1);
    expect(await c.list()).toMatchObject({ state: "idle", live: true });
    expect((await c.start({ name: "w2" })).error).toMatch(/^Worker cap reached/);
    expect((await c.call("worker_close", { name: "w1" })).error).toContain("session is busy: try again");
    expect(await d.request({ type: "worker.close", sessionId })).toMatchObject({ type: "error", message: expect.stringContaining("session is busy") });
    expect(await cut).toMatchObject({ type: "reply" });
    expect(d.sent("thread/unsubscribe")).toHaveLength(1);
    // Without a turn left it is closed and resumed like before.
    expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    expect(await c.list()).toMatchObject({ live: false });
    expect(await c.call("worker_send", { name: "w1", text: "again" })).toMatchObject({ delivered: "new turn" });
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "two" });
  });

  it.each(["closed", "live"])("that was %s stays a worker after a /clear: the new session has its own thread, place under the cap and close", async (was) => {
    const d = await start({ orchestration: { workerCap: 1, closeFinished: false }, script: [say("one"), say("two"), say("three")] });
    const c = await claude(d, "acceptEdits");
    const { sessionId: old } = await c.start();
    await c.event();
    if (was === "closed") await c.call("worker_close", { name: "w1" });
    await d.request({ type: "session.subscribe", sessionId: old, sinceSeq: 0 });
    await d.prompt(old, "/clear");
    await until(() => d.parts(old).some((p) => p.type === "session_cleared"));
    const heir: string = d.parts(old).find((p) => p.type === "session_cleared").sessionId;
    expect(await c.list()).toMatchObject({ sessionId: heir, state: "idle", live: false });
    expect(d.sent("thread/start")[1].dynamicTools).toEqual(d.sent("thread/start")[0].dynamicTools);
    // Its thread is new: no place under the cap yet, nothing to resume.
    expect(await c.start({ name: "w2" })).toMatchObject({ name: "w2" });
    await c.event("w2");
    expect((await c.call("worker_send", { name: "w1", text: "again" })).error).toMatch(/Worker cap reached/);
    await c.call("worker_close", { name: "w2" });
    expect(await c.call("worker_send", { name: "w1", text: "again" })).toMatchObject({ delivered: "new turn" });
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "three" });
    expect(await c.list()).toMatchObject({ sessionId: heir, live: true });
    expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    expect(await c.list()).toMatchObject({ live: false });
    await until(() => d.sent("thread/unsubscribe").some((p) => p.threadId === heir));
    const of = (method: string, id: string) => d.sent(method).filter((p) => p.threadId === id).length;
    expect([of("thread/unsubscribe", old), of("thread/unsubscribe", heir), of("thread/resume", old), of("thread/resume", heir)]).toEqual([was === "closed" ? 1 : 0, 1, 0, 0]);
  });

  it("has a fork and an aside that are no workers: no event, no place under the cap, no tools in the aside; the fork keeps it from being removed", async () => {
    const tries = script(toolCall("orchestration", "worker_start", { name: "w9", cwd: "/work/proj", prompt: "go" }, "t1"));
    const d = await start({ orchestration: { workerCap: 1, closeFinished: false }, script: [say("one"), say("forked"), tries, say("two")] });
    const c = await claude(d, "acceptEdits");
    const w = (await c.start()).sessionId as string;
    await c.event();
    const f = (await d.request({ type: "session.fork", sessionId: w })).result.session.id as string;
    await d.request({ type: "session.subscribe", sessionId: f, sinceSeq: 0 });
    await d.prompt(f);
    await until(() => d.parts(f).some((p) => p.type === "assistant_text" && p.text === "forked") && d.state(f) === "idle");
    const a = (await d.request({ type: "aside.open", sessionId: w, text: "why?" })).result.session.id as string;
    await until(() => d.answers().length === 1);
    expect(d.answers()[0]).toMatchObject({ success: false, contentItems: [{ text: "This tool is turned off or unknown in this session." }] });
    expect(await c.call("worker_wait", { timeoutMs: 1000 })).toEqual({ events: [] });
    expect((await c.call("worker_list")).workers.map((x: { sessionId: string }) => x.sessionId)).toEqual([w]);
    const row = (await threads(d)).find((s) => s.id === f);
    expect([row.coordinatorId, row.workerName]).toEqual([undefined, undefined]);
    // The fork is still live: only the worker held a place.
    await c.call("worker_close", { name: "w1" });
    expect(await c.start({ name: "w2" })).toMatchObject({ name: "w2" });
    expect((await c.call("worker_remove", { name: "w1" })).error).toMatch(/Codex cannot delete this session: ".*" was forked from it/);
    expect(await d.request({ type: "aside.close", sessionId: a })).toMatchObject({ type: "reply" });
    expect(await d.request({ type: "session.delete", sessionId: f })).toMatchObject({ type: "reply" });
    expect(await c.call("worker_remove", { name: "w1" })).toMatchObject({ removed: true });
  });

  it("wakes its coordinator with the event also when the user rewound that one after a restart", { tags: ["regression"] }, async () => {
    const begin = toolCall("orchestration", "worker_start", { name: "w1", cwd: "/work/proj", prompt: "go" }, "c1");
    const a = await start({ script: [script([...begin, ...toolCall("orchestration", "worker_wait", {}, "c2")]), say("one"), script([])] });
    const id = await a.session("bypassPermissions");
    await a.prompt(id);
    await until(() => a.answers().length === 2);
    await a.idle(id);
    await a.prompt(id, "second");
    await a.idle(id);
    const w = JSON.parse(answer(a, 0)).sessionId as string;
    a.close();
    const d = await start({ root: a.root, script: [say("two"), script(toolCall("orchestration", "worker_wait", {}, "c3"))] });
    await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    const userMessageId = d.parts(id).filter((p) => p.type === "user_text").at(-1).id;
    expect(await d.request({ type: "session.rewind", sessionId: id, userMessageId, mode: "conversation" })).toMatchObject({ type: "reply" });
    await d.request({ type: "session.subscribe", sessionId: w, sinceSeq: 0 });
    await d.prompt(w, "more");
    // The log goes on over the restart.
    await until(() => d.answers().length === 3);
    expect(d.sent("turn/start").slice(3).map((p) => p.threadId)).toEqual([w, id]);
    expect(JSON.parse(answer(d, 2)).events).toMatchObject([{ name: "w1", type: "turn_end", result: "two" }]);
  });

  it("whose turn fails, or whose app-server ends, reports why in the event and in worker_read (GH-1413)", { tags: ["regression"] }, async () => {
    const d = await start({ script: [script([], { failed: { message: "The model is overloaded." } }), script([], { open: true })] });
    const c = await claude(d);
    await c.start();
    expect(await c.event()).toMatchObject({ type: "turn_end", isError: true, result: "", error: "The model is overloaded." });
    expect(JSON.stringify(await c.call("worker_read", { name: "w1" }))).toContain('"error: The model is overloaded."');
    await c.call("worker_send", { name: "w1", text: "again" });
    await until(() => d.sent("turn/start").length === 2);
    process.kill(d.servers()[0]!, "SIGKILL");
    expect(await c.event()).toMatchObject({ type: "turn_end", isError: true, error: expect.stringMatching(/Codex stopped.*Send a prompt to continue\.$/s) });
  });

  it("is closed after its turn with Close finished workers; keepOpen keeps it", async () => {
    const d = await start({ orchestration: { workerCap: 2, closeFinished: true }, script: [say("one"), say("two"), say("three")] });
    const c = await claude(d);
    const w = await c.start();
    expect(await c.event()).toMatchObject({ type: "turn_end", closed: true, result: "one" });
    expect(await c.list()).toMatchObject({ live: false });
    await c.start({ name: "w2", keepOpen: true });
    expect(await c.event("w2")).not.toHaveProperty("closed");
    expect(await c.list("w2")).toMatchObject({ live: true });
    expect(await c.start({ name: "w3" })).toMatchObject({ name: "w3" });
    expect(d.sent("thread/unsubscribe")[0]).toEqual({ threadId: w.sessionId });
  });

  it("is closed in the middle of its first turn, and when its first prompt failed", async () => {
    const d = await start({ orchestration: { workerCap: 1, closeFinished: false }, script: [script([], { open: true }), "bash", say("after")] });
    const c = await claude(d);
    await c.start();
    await until(() => d.sent("turn/start").length === 1);
    expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    expect(await c.list()).toMatchObject({ state: "idle", live: false });
    // This recording has no turn: Codex refuses it, so the thread is not stored and must not be released.
    const w = await c.start({ name: "w2" });
    await until(() => d.sent("turn/start").length === 2);
    await c.event("w2");
    await c.call("worker_close", { name: "w2" });
    expect(await c.list("w2")).toMatchObject({ live: false });
    expect(d.sent("thread/unsubscribe").map((p) => p.threadId)).not.toContain(w.sessionId);
    expect(await c.call("worker_send", { name: "w2", text: "again" })).toMatchObject({ delivered: "new turn" });
    expect(await c.event("w2")).toMatchObject({ result: "after" });
  });

  const child = "00000000-0000-7000-8000-0000000000c1";
  const sleeps = { type: "commandExecution", id: "k1", status: "inProgress", command: "sleep 9", commandActions: [], cwd: "/work/proj" };
  // This Codex answers what stops them and never reports their end: the real one does that later.
  const childRuns = [note("item/completed", { item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", status: "completed", senderThreadId: THREAD, receiverThreadIds: [child] } }), note("turn/started", { threadId: child, turn: { id: "ct" } })];
  it.each([
    ["subagent", childRuns, "turn/interrupt"],
    ["command", [note("item/started", { item: sleeps })], "thread/backgroundTerminals/clean"],
    ["command of a subagent", [...childRuns, note("item/started", { threadId: child, turnId: "ct", item: sleeps })], "thread/backgroundTerminals/clean"],
  ])("is closed in the middle of a turn whose %s runs: once stopped, that is no background work", async (what, lines, method) => {
    const d = await start({ script: [script(lines, { open: true })] });
    const c = await claude(d);
    const w = await c.start();
    await until(() => d.sent("turn/start").length === 1);
    await new Promise((r) => setTimeout(r, 200));
    expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    await until(() => d.sent("thread/unsubscribe").length > 0); // not waited for by the call
    expect(d.sent(method)).toContainEqual(expect.objectContaining({ threadId: what === "command" ? w.sessionId : child }));
    expect(d.sent("thread/unsubscribe")).toEqual([{ threadId: w.sessionId }]);
    expect(await c.list()).toMatchObject({ live: false });
    // Codex tells a released thread's events to nobody: its card must not wait for them.
    if (what === "command") {
      await d.request({ type: "session.subscribe", sessionId: w.sessionId, sinceSeq: 0 });
      await until(() => d.parts(w.sessionId).some((p) => p.type === "tool_call" && p.status === "stopped"));
    }
  });

  it("with a command that still runs stays open: worker_close says so, Close finished workers waits", async () => {
    const d = await start({ orchestration: { closeFinished: true }, script: [say("bg", note("item/started", { item: sleeps }))] });
    const c = await claude(d);
    await c.start();
    expect(await c.event()).not.toHaveProperty("closed");
    expect((await c.call("worker_close", { name: "w1" })).error).toMatch(/still runs background work.*a turn_end comes only when it goes on by itself/);
    expect(await c.list()).toMatchObject({ live: true });
    expect(d.sent("thread/unsubscribe")).toEqual([]);
  });

  describe("with a background inline task", () => {
    const starts = [...toolCall("claude_ui", "inline_task", { prompt: "Look", run_in_background: true }, "i1"), note("item/completed", { item: { type: "agentMessage", id: "bg", text: "started" } })];
    const task = (d: Daemon) => d.sent("turn/start").find((p) => p.input[0].text === "Look")?.threadId;

    it("stays open until the turn for its end is over, then closes", async () => {
      const d = await start({ orchestration: { closeFinished: true }, env: { FAKE_CODEX_FORK_START_MS: "700" }, script: [script(starts), say("found"), say("RESULT: ok")] });
      const c = await claude(d, "acceptEdits");
      await c.start();
      const first = await c.event();
      expect(first).toMatchObject({ type: "turn_end", result: "started" });
      expect(first).not.toHaveProperty("closed");
      expect((await c.call("worker_close", { name: "w1" })).error).toMatch(/still runs background work/);
      expect(await c.event()).toMatchObject({ type: "turn_end", result: "RESULT: ok", closed: true });
      expect(await c.list()).toMatchObject({ live: false });
    });

    it("worker_close during its turn ends the task too, without a turn for it", async () => {
      const d = await start({ orchestration: { closeFinished: false }, script: [script(starts, { open: true }), script([], { open: true })] });
      const c = await claude(d, "acceptEdits");
      const w = await c.start();
      await until(() => !!task(d));
      expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
      expect(await c.list()).toMatchObject({ state: "idle", live: false });
      expect(d.sent("turn/interrupt").map((p) => p.threadId).sort()).toEqual([w.sessionId, task(d)].sort());
      expect(d.sent("turn/start")).toHaveLength(2);
    });
  });

  /** The turn is over, its subagent runs and asks; once answered it ends. */
  const asksLater = (text: string) =>
    script(
      [
        ...childRuns, note("item/completed", { item: { type: "agentMessage", id: "last", text } }), note("turn/completed", { turn: { id: TURN, status: "completed", items: [], error: null } }),
        { method: "item/commandExecution/requestApproval", params: { threadId: child, itemId: "c1", command: "/bin/zsh -lc 'ls'" } },
        note("turn/completed", { threadId: child, turn: { id: "ct", status: "completed", items: [], error: null } }),
      ],
      { open: true },
    );
  const childStops = (d: Daemon) => d.sent("turn/interrupt").filter((p) => p.threadId === child).length;

  it("whose subagent runs on after its turn reports the turn at once and stays open; when that ends without a new turn, it is told as idle", async () => {
    const d = await start({ orchestration: { closeFinished: true }, script: [asksLater("one"), say("two")] });
    const c = await claude(d);
    const w = await c.start();
    const end = await c.event();
    expect(end).toMatchObject({ type: "turn_end", result: "one" });
    expect(end).not.toHaveProperty("closed");
    await d.request({ type: "session.subscribe", sessionId: w.sessionId, sinceSeq: 0 });
    const ask = await d.card(w.sessionId);
    expect(await c.list()).toMatchObject({ state: "needs_input", live: true, waitingForUser: [{ kind: "permission" }] });
    expect((await c.call("worker_remove", { name: "w1" })).error).toMatch(/still running or waiting for input/);
    await d.respond(ask, "allow");
    await until(() => d.parts(w.sessionId).some((p) => p.type === "subagent" && p.status === "done"));
    expect([d.sent("thread/unsubscribe"), childStops(d)]).toEqual([[], 0]);
    d.daemon.orchestration.sweep(Date.now() + 24 * 3600_000);
    expect(await c.event()).toMatchObject({ type: "stalled", reason: "idle_waiting" });
    expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    expect(await c.list()).toMatchObject({ live: false });
  });

  it.each(["It ended.", ""])("that goes on by itself when its subagent ends gives a second turn_end with the new answer (%j), and is closed only then", async (reply) => {
    const own = (method: string, id: string, status: string) => note(method, { turn: { id, rootTurnId: TURN, status, items: [], error: null } });
    const text = (id: string, text: string) => note("item/completed", { item: { type: "agentMessage", id, text } });
    const lines = [
      ...childRuns, text("m1", "It runs."), own("turn/completed", TURN, "completed"),
      { method: "item/commandExecution/requestApproval", params: { threadId: child, itemId: "c1", command: "/bin/zsh -lc 'ls'" } },
      note("item/started", { item: { type: "subAgentActivity", id: "end", kind: "completed", agentThreadId: child } }), note("turn/completed", { threadId: child, turn: { id: "ct", status: "completed", items: [], error: null } }),
      own("turn/started", "report", "inProgress"), ...(reply ? [text("m2", reply)] : []), own("turn/completed", "report", "completed"),
    ];
    const d = await start({ orchestration: { closeFinished: true }, script: [script(lines, { open: true })] });
    const c = await claude(d);
    const w = await c.start();
    const end = await c.event();
    expect(end).toMatchObject({ type: "turn_end", result: "It runs." });
    expect(end).not.toHaveProperty("closed");
    await d.request({ type: "session.subscribe", sessionId: w.sessionId, sinceSeq: 0 });
    const ask = await d.card(w.sessionId);
    // A tab would keep it open.
    await d.request({ type: "session.unsubscribe", sessionId: w.sessionId });
    await d.respond(ask, "allow");
    expect(await c.event()).toMatchObject({ type: "turn_end", result: reply, closed: true });
    expect(d.sent("turn/interrupt")).toEqual([]);
    expect(await c.list()).toMatchObject({ state: "idle", live: false });
  });

  it("is closed while its subagent asks after the turn: the request is declined and the subagent stopped", async () => {
    const d = await start({ script: [asksLater("one")] });
    const c = await claude(d);
    const w = await c.start();
    await c.event();
    await d.request({ type: "session.subscribe", sessionId: w.sessionId, sinceSeq: 0 });
    await d.card(w.sessionId);
    expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    expect(d.answers()).toEqual([{ decision: "decline" }]);
    expect(childStops(d)).toBe(1);
    expect(await c.list()).toMatchObject({ state: "idle", live: false });
  });

  it("an idle session without a tab is not released while a subagent runs, but after that one is stopped", async () => {
    const runs = script([...childRuns, note("turn/completed", { turn: { id: TURN, status: "completed", items: [], error: null } })], { open: true });
    const d = await start({ idleCloseMs: 300, script: [runs] });
    const id: string = (await d.create()).result.session.id;
    await d.prompt(id);
    await until(() => d.log().some((l) => l.msg?.method === "turn/start"));
    await new Promise((r) => setTimeout(r, 1200));
    expect((await threads(d))[0]).toMatchObject({ state: "idle" });
    expect((await threads(d))[0]).not.toHaveProperty("live");
    expect(d.sent("thread/unsubscribe")).toEqual([]);
    expect(await d.request({ type: "session.stopSubagent", sessionId: id, subagentId: "spawn" })).toMatchObject({ type: "reply" });
    await until(() => d.sent("thread/unsubscribe").length === 1);
    expect((await threads(d))[0]).toMatchObject({ live: false });
  });

  it("with a running fork is at work: it is not released as idle, and worker_close stops the fork too", async () => {
    const call = script(toolCall("claude_ui", "fork", { description: "Read notes", prompt: "Read notes.txt" }, "f1"));
    const d = await start({ idleCloseMs: 300, script: [call, script([], { open: true })] });
    const c = await claude(d);
    const w = await c.start();
    await until(() => d.sent("turn/start").length === 2);
    const fork = d.sent("turn/start")[1].threadId;
    await new Promise((r) => setTimeout(r, 1200));
    expect(d.sent("thread/unsubscribe")).toEqual([]);
    expect((await threads(d)).map((s) => s.id)).toEqual([w.sessionId]);
    expect(await c.list()).toMatchObject({ state: "running", live: true });
    expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    await until(() => d.sent("turn/interrupt").some((p) => p.threadId === fork));
    await until(() => d.sent("thread/unsubscribe").length === 2);
    expect(await c.list()).toMatchObject({ live: false });
  });

  it("closed before Codex tells that its fork began: the fork is interrupted all the same", { tags: ["regression"] }, async () => {
    const call = script(toolCall("claude_ui", "fork", { description: "Read notes", prompt: "Read notes.txt" }, "f1"));
    const d = await start({ env: { FAKE_CODEX_FORK_START_MS: "3000" }, script: [call, script([], { open: true })] });
    const c = await claude(d);
    await c.start();
    await until(() => d.sent("turn/start").length === 2);
    const fork = d.sent("turn/start")[1].threadId;
    expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    const sent = () => d.log().filter((l) => l.msg?.params?.threadId === fork).map((l) => l.msg!.method);
    expect(sent()).toEqual(["turn/start"]);
    await until(() => sent().includes("thread/unsubscribe"));
    expect(sent()).toEqual(["turn/start", "turn/interrupt", "thread/backgroundTerminals/clean", "thread/unsubscribe"]);
  });

  it("after a /clear its subagent runs on in the old session; close ends only the new one", async () => {
    const runs = script([...childRuns, note("turn/completed", { turn: { id: TURN, status: "completed", items: [], error: null } })], { open: true });
    const d = await start({ orchestration: { closeFinished: false }, script: [runs, say("two")] });
    const c = await claude(d);
    const { sessionId: old } = await c.start();
    await c.event();
    await d.request({ type: "session.subscribe", sessionId: old, sinceSeq: 0 });
    const userMessageId = d.parts(old).find((p) => p.type === "user_text").id;
    expect(await d.request({ type: "session.rewind", sessionId: old, userMessageId, mode: "conversation" })).toMatchObject({ type: "error", message: expect.stringContaining("Background work still runs") });
    await d.prompt(old, "/clear");
    await until(() => d.parts(old).some((p) => p.type === "session_cleared"));
    expect(await c.call("worker_send", { name: "w1", text: "again" })).toMatchObject({ delivered: "new turn" });
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "two" });
    expect(await c.call("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    expect([d.sent("thread/unsubscribe").some((p) => p.threadId === old), childStops(d)]).toEqual([false, 0]);
    expect(d.parts(old).find((p) => p.type === "session_state")).toMatchObject({ state: "idle", working: true });
  });

  it("is not started by a subagent of its coordinator: the call is refused and shows under the subagent", async () => {
    const tries = toolCall("orchestration", "worker_start", { name: "w1", cwd: "/work/proj", prompt: "go" }, "c1", { threadId: child });
    const d = await start({ script: [script([...childRuns, ...tries, note("item/completed", { threadId: child, item: { type: "dynamicToolCall", id: "c1", namespace: "orchestration", tool: "worker_start", arguments: {}, status: "failed", success: false, contentItems: [{ type: "inputText", text: "refused" }] } })])] });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toMatchObject([{ success: false, contentItems: [{ text: "A subagent cannot use the tools of claude-ui; let the main thread call them." }] }]);
    expect(await threads(d)).toHaveLength(1);
    expect(d.parts(id).find((p) => p.type === "tool_call" && p.id === "c1")).toMatchObject({ status: "error", parentId: "spawn" });
  });

  it("sends to a Claude Peer and is woken by it; a stopped one is not", async () => {
    const d = await start({ script: [say("one"), say("two")] });
    const c = await claude(d);
    const codex = await c.start();
    await c.event();
    const other = await c.start({ name: "w2", engine: "claude", project: d.project, prompt: "go" });
    await c.event("w2");
    const task = { task: "t", when: "w" };
    await c.call("peer_link", { topic: "t", workers: [{ name: "w1", ...task }, { name: "w2", ...task }] });
    expect(await tools(d, other.sessionId).call("peer_send", { to: "w1", text: "port 4613" })).toMatchObject({ delivered: "wake" });
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "two", wokenBy: "w2" });
    expect(d.sent("turn/start").at(-1)!.input[0].text).toContain("port 4613");
    expect(await tools(d, codex.sessionId).call("peer_send", { to: "w2", text: "done" })).toMatchObject({ sessionId: other.sessionId });
  });

  it("survives a daemon restart: worker_send resumes it in its mode, and its coordinator gets the result", async () => {
    const a = await start({ script: [say("one")] });
    const before = await claude(a);
    const w = await before.start({ mode: "plan" });
    await before.event();
    a.daemon.close();
    const d = await start({ root: a.root, transcripts: [before.id], script: [say("two")] });
    const c = tools(d, before.id);
    expect(await c.list()).toMatchObject({ sessionId: w.sessionId, live: false });
    expect(await c.call("worker_send", { name: "w1", text: "again" })).toMatchObject({ delivered: "new turn" });
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "two" });
    expect(d.sent("turn/start").at(-1)).toMatchObject({ threadId: w.sessionId, sandboxPolicy: { type: "readOnly" } });
    expect((await c.call("worker_read", { name: "w1" })).entries.join("\n")).toMatch(/one[\s\S]*two/);
    expect(await c.call("worker_close", { name: "w1" })).toMatchObject({ closed: true });
    expect(await c.call("worker_remove", { name: "w1" })).toMatchObject({ removed: true });
  });

  it("starts workers of its own with the user's card in its own session, and its worker cannot start any", async () => {
    const begin = (name: string) => toolCall("orchestration", "worker_start", { name, cwd: "/work/proj", prompt: "go" }, `c-${name}`);
    const d = await start({ script: [script(begin("w2")), script(begin("w3"))] });
    const c = await claude(d);
    const w = await c.start();
    await d.request({ type: "session.subscribe", sessionId: w.sessionId, sinceSeq: 0 });
    const card = await d.card(w.sessionId);
    expect(card.title).toMatch(/^Start Codex worker w2 in default mode.*, started by worker w1$/);
    expect(await c.list()).toMatchObject({ state: "needs_input", waitingForUser: [{ kind: "permission" }] });
    await d.respond(card, "allow");
    await until(() => d.answers().length === 2);
    expect(d.answers().map((x) => x.success).sort()).toEqual([false, true]);
    expect(JSON.stringify(d.answers())).toMatch(/depth limit reached: you are a worker at depth 2/);
    expect((await d.list()).sessions.map((s) => s.workerName).filter(Boolean).sort()).toEqual(["w1", "w2"]);
  });

  it("whose worker_start is stopped at any check leaves no session, thread, worktree or branch", async () => {
    const d = await start({ script: [say("one")] });
    const c = await claude(d);
    let started = 0;
    for (let n = 1; n < 12 && !started; n++) {
      let reads = 0;
      const signal = { get aborted() { return ++reads >= n; }, addEventListener() {}, removeEventListener() {} };
      const r = await c.start({ branch: "feat" }, { signal });
      if (!r.error) started = n;
      else {
        expect(r.error).toBe("The call was stopped before it took effect.");
        expect(await c.list()).toBeUndefined();
        expect(await threads(d)).toEqual([]);
        expect(git(d, "branch", "--list", "feat")).toBe("");
        expect(existsSync(join(d.project, ".claude", "worktrees", "feat"))).toBe(false);
        expect(d.sent("turn/start")).toEqual([]);
      }
    }
    // Some of them came after the thread existed, and one came after the prompt.
    expect(d.sent("thread/start").length).toBeGreaterThan(1);
    expect(d.sent("thread/delete").length).toBe(d.sent("thread/start").length - 1);
    expect(started).toBeGreaterThan(2);
  });

  const signIn = async (d: Daemon) => {
    const { loginId } = (await d.request({ type: "codex.login", method: "device" })).result;
    await until(() => d.inbox.some((m: any) => m.type === "codex.account" && m.login?.id === loginId && m.login.ok));
  };
  const OPENAI = { FAKE_CODEX_PROVIDER: "openai" };
  const LOGIN = "Codex is not signed in. Sign in in Settings › Engines › Codex.";

  it("says at once that Codex is signed out, for its first prompt and the next ones; after the sign-in it takes a prompt", { tags: ["regression"] }, async () => {
    const d = await start({ orchestration: { workerCap: 1 }, env: OPENAI, script: [say("done")] });
    const c = await claude(d);
    expect((await c.start()).error).toBe(`Worker w1 was created but its first prompt failed: ${LOGIN}`);
    // It holds no place under the cap and waits for nothing.
    expect(await c.list()).toMatchObject({ state: "idle", live: false });
    expect(await c.call("worker_send", { name: "w1", text: "go" })).toEqual({ error: `Not sent to w1: ${LOGIN}` });
    expect(d.sent("turn/start")).toEqual([]);
    await signIn(d);
    expect(await c.call("worker_send", { name: "w1", text: "the task" })).toMatchObject({ delivered: "new turn" });
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "done" });
    expect(d.sent("turn/start").map((p) => p.input[0].text)).toEqual(["the task"]);
  });

  it("a Codex coordinator that was signed out gets one notice for all it missed after the sign-in", { tags: ["regression"] }, async () => {
    const wait = (n: number) => script(toolCall("orchestration", "worker_wait", { timeoutMs: 0 }, `c${n}`));
    const FAKE_CODEX_ACCOUNT = JSON.stringify({ account: { type: "apiKey" }, requiresOpenaiAuth: true });
    const d = await start({ env: { ...OPENAI, FAKE_CODEX_ACCOUNT }, script: [1, 2, 3, 4, 5, 6].map(wait) });
    const id = await d.session("auto");
    await d.prompt(id);
    await d.idle(id);
    const c = tools(d, id);
    const ids: string[] = [];
    for (const name of ["w1", "w2"]) ids.push((await c.start({ name, engine: "claude" })).sessionId);
    const read = () => d.answers().flatMap((a) => JSON.parse(a.contentItems[0].text).events.map((e: { name: string }) => e.name)).sort();
    await until(() => read().length === 2 && d.state(id) === "idle");
    await d.request({ type: "codex.logout" });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const w of ids) {
      await d.request({ type: "session.subscribe", sessionId: w, sinceSeq: 0 });
      await d.prompt(w, "again");
    }
    await until(() => warned.mock.calls.filter(([m]) => String(m).includes(LOGIN)).length === 2);
    warned.mockRestore();
    const sent = () => [...d.sent("turn/start"), ...d.sent("turn/steer")];
    const before = new Set(sent().map((p) => p.clientUserMessageId));
    await signIn(d);
    await until(() => read().length === 4 && d.state(id) === "idle");
    await new Promise((r) => setTimeout(r, 300));
    expect(read()).toEqual(["w1", "w1", "w2", "w2"]);
    expect(sent().filter((p) => !before.has(p.clientUserMessageId)).map((p) => p.input[0].text)).toEqual([expect.stringContaining("Call worker_wait")]);
  });

  const OFF = "Codex is turned off in Settings › Engines, and only the user turns it on. Use claude or opencode.";
  const flip = (d: Daemon, enabled: boolean) => d.request({ type: "settings.set", patch: { codex: { enabled } } });

  it("does not exist while Codex is off: the tool is as before and says why; the switch acts on the next load of the tools", { tags: ["contract"] }, async () => {
    const tool = (x: Daemon, id: string) => x.daemon.orchestration.tools(id).find((t) => t.name === "worker_start")!;
    const engines = (x: Daemon, id: string) => (tool(x, id).inputSchema as any).engine.unwrap().options;
    for (const codex of [false, "switch"] as const) {
      const d = await start({ codex });
      const c = await claude(d);
      expect((await c.start()).error).toContain(OFF);
      expect((await c.card()).title).toBe(`Start worker w1: ${OFF.replace(/\.$/, "")}, the call will fail`);
      expect(engines(d, c.id)).toEqual(WORKER_ENGINES);
      expect(tool(d, c.id).description).not.toMatch(/codex/i);
      if (!codex) continue;
      const loadedOff = tool(d, c.id);
      await flip(d, true);
      expect(engines(d, c.id)).toEqual([...WORKER_ENGINES, "codex"]);
      expect(tool(d, c.id).description).toMatch(/codex/);
      const call = async (t: typeof loadedOff) => ((await t.handler({ name: "w1", engine: "codex", project: d.project, prompt: "go" } as never, {})) as any).content[0].text;
      expect(await call(loadedOff)).toContain("Codex was turned on after your tools were loaded.");
      const loadedOn = tool(d, c.id);
      await flip(d, false);
      expect(await call(loadedOn)).toBe(OFF);
      expect(d.sent("thread/start")).toEqual([]);
    }
  });

  it("answers each tool with the reason while Codex is off, also after a restart, stays listed, and works again after", async () => {
    const OPEN = "Worker w1 cannot be opened: Codex is turned off in Settings › Engines.";
    const settled = async (c: Awaited<ReturnType<typeof claude>>, d: Daemon, id: string) => {
      const begin = Date.now();
      expect(await c.call("worker_send", { name: "w1", text: "again" })).toEqual({ error: expect.stringContaining("Codex is turned off in Settings › Engines.") });
      for (const [tool, args] of [["worker_close", {}], ["worker_keep_open", { keepOpen: true }]] as const) expect((await c.call(tool, { name: "w1", ...args })).error, tool).toContain("Codex is turned off in Settings › Engines.");
      expect((await c.call("worker_remove", { name: "w1" })).error).toContain("Codex is turned off in Settings › Engines.");
      expect(await c.list()).toMatchObject({ sessionId: id });
      expect(await c.call("worker_wait", { timeoutMs: 1 })).toMatchObject({ events: [] });
      expect(Date.now() - begin).toBeLessThan(5000);
    };
    const a = await start({ codex: "switch", script: [say("one")] });
    await flip(a, true);
    const before = await claude(a);
    const w = await before.start();
    await before.event();
    expect(await flip(a, false)).toMatchObject({ type: "reply" });
    await settled(before, a, w.sessionId);
    a.daemon.close();

    const d = await start({ codex: "switch", root: a.root, transcripts: [before.id], script: [say("two")] });
    const c = tools(d, before.id);
    await settled(c, d, w.sessionId);
    expect(await c.call("worker_read", { name: "w1" })).toEqual({ error: OPEN });
    await flip(d, true);
    expect(await c.call("worker_send", { name: "w1", text: "again" })).toMatchObject({ delivered: "new turn" });
    expect(await c.event()).toMatchObject({ type: "turn_end", result: "two" });
  });

  it("a Codex coordinator gets one notice for what it missed while Codex was off", async () => {
    const wait = (n: number) => script(toolCall("orchestration", "worker_wait", { timeoutMs: 0 }, `c${n}`));
    const d = await start({ codex: "switch", script: [1, 2, 3, 4].map(wait) });
    await flip(d, true);
    const id = await d.session("auto");
    await d.prompt(id);
    await d.idle(id);
    const w = (await tools(d, id).start({ engine: "claude" })).sessionId;
    const read = () => d.answers().flatMap((a) => JSON.parse(a.contentItems[0].text).events);
    await until(() => read().length === 1 && d.state(id) === "idle");
    expect(await flip(d, false)).toMatchObject({ type: "reply" });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    await d.request({ type: "session.subscribe", sessionId: w, sinceSeq: 0 });
    await d.prompt(w, "again");
    await until(() => warned.mock.calls.some(([m]) => String(m).includes("Codex is turned off")));
    warned.mockRestore();
    await flip(d, true);
    await until(() => read().length === 2 && d.state(id) === "idle");
    await new Promise((r) => setTimeout(r, 300));
    expect(read()).toHaveLength(2);
  });
});
