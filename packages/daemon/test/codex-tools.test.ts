// @module-tag user-visible
// @module-tag slow
// The daemon's tools in a Codex session (docs/spec.md "Codex engine"): the daemon judges every call, and a refused or ended call never runs.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { boot, script, THREAD, toolCall, TURN, until, type Line } from "./codex-boot.ts";
import { calls as queries } from "./fake-query.ts";

const ORCHESTRATION = { orchestration: { enabled: true } };
type Daemon = Awaited<ReturnType<typeof boot>>;
const start = async (o: Parameters<typeof boot>[0] = {}) => {
  const d = await boot({ settings: ORCHESTRATION, allowBypass: true, ...o });
  execFileSync("git", ["init", "-q", d.project]);
  return d;
};
const workers = async (d: Daemon) => (await d.list()).sessions.filter((s) => s.engine !== "codex");
const terminals = async (d: Daemon) => (await d.request({ type: "terminal.list", cwd: d.project })).result.terminals as { title: string }[];
const calls = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "tool_call");
const cards = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "permission_request");
const text = (answer: any) => answer.contentItems[0].text as string;
/** `cwd` of a worker: the fake puts the project in. */
const worker = (extra: object = {}) => ({ name: "w1", engine: "claude", cwd: "/work/proj", prompt: "go", ...extra });
const startWorker = (callId = "c1", extra: object = {}, args: object = {}) => toolCall("orchestration", "worker_start", worker(args), callId, extra);

describe("daemon tools in a Codex session", () => {
  it.each([
    ["default", ["worker_start"], [true, true, false]],
    ["acceptEdits", ["worker_start"], [true, true, false]],
    ["auto", ["worker_start"], [true, true, false]],
    ["plan", ["terminal_open", "worker_start", "worker_send"], [true, false, false]],
    ["dontAsk", [], [true, false, false]],
    ["bypassPermissions", [], [true, true, true]],
  ])("%s: reads run, the rest asks or is refused; what was refused left nothing behind", async (mode, asked, ran) => {
    const d = await start({ script: script([...toolCall("orchestration", "worker_list", {}, "c1"), ...toolCall("claude_ui", "terminal_open", { title: "T" }, "c2"), ...startWorker("c3"), ...toolCall("orchestration", "worker_send", { name: "none", prompt: "x" }, "c4")]) });
    const id = await d.session(mode);
    await d.prompt(id);
    for (let n = 1; n <= asked.length; n++) await d.respond(await d.card(id, n), "deny");
    await d.idle(id);
    expect(cards(d, id).map((c) => c.tool.split("__").at(-1))).toEqual(asked);
    // There is no worker `none`: that call fails where it runs, and is denied where it does not.
    expect(d.answers().map((a) => a.success)).toEqual([...ran, false]);
    expect((await terminals(d)).map((t) => t.title)).toEqual(ran[1] ? ["T"] : []);
    expect(await workers(d)).toHaveLength(ran[2] ? 1 : 0);
    expect(calls(d, id).filter((c) => c.status === "denied").map((c) => c.id)).toEqual([...["c1", "c2", "c3"].filter((_, n) => !ran[n]), ...(["plan", "dontAsk"].includes(mode) ? ["c4"] : [])]);
  });

  it("worker_start runs once, in the mode its card names", async () => {
    const d = await start({ script: script(startWorker()) });
    const id = await d.session("acceptEdits");
    await d.prompt(id);
    const card = await d.card(id);
    expect(card).toMatchObject({ tool: "mcp__orchestration__worker_start", toolUseId: "c1", input: worker({ cwd: d.project, mode: "acceptEdits" }) });
    expect(card.title).toContain("Start worker w1 in acceptEdits mode");
    // Wider than the card says: the approved mode counts.
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "bypassPermissions" });
    await d.respond(card, "allow");
    await d.idle(id);
    expect(d.answers()).toMatchObject([{ success: true }]);
    expect(JSON.parse(text(d.answers()[0]))).toMatchObject({ name: "w1", mode: "acceptEdits" });
    expect(await workers(d)).toMatchObject([{ coordinatorId: id, workerName: "w1" }]);
    expect(queries.filter((q) => q.cwd === d.project && q.permissionMode).map((q) => q.permissionMode)).toEqual(["acceptEdits"]);
  });

  it("a call allowed after a change to Don't ask is refused", async () => {
    const d = await start({ script: script(startWorker()) });
    const id = await d.session();
    await d.prompt(id);
    const card = await d.card(id);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "dontAsk" });
    await d.respond(card, "allow");
    await d.idle(id);
    expect(d.answers()).toMatchObject([{ success: false }]);
    expect(calls(d, id)).toMatchObject([{ status: "denied" }]);
    expect(await workers(d)).toEqual([]);
  });

  it("the message typed with No reaches Codex", async () => {
    const d = await start({ script: script(startWorker()) });
    const id = await d.session();
    await d.prompt(id);
    await d.respond(await d.card(id), "deny", "use the main thread");
    await d.idle(id);
    expect(d.answers()).toMatchObject([{ success: false }]);
    expect(text(d.answers()[0])).toContain("use the main thread");
    expect(calls(d, id)).toMatchObject([{ status: "denied" }]);
  });

  it("a subagent's call is refused without a card, also in bypass mode", async () => {
    const CHILD = "00000000-0000-7000-8000-0000000000c1";
    const spawned: Line = { notify: true, method: "item/completed", params: { item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", status: "completed", senderThreadId: THREAD, receiverThreadIds: [CHILD] } } };
    const d = await start({ script: script([spawned, ...startWorker("c1", { threadId: CHILD }), ...startWorker("c2", { threadId: "00000000-0000-7000-8000-00000000ffff" })]) });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toMatchObject([{ success: false }, { success: false }]);
    expect(text(d.answers()[0])).toContain("subagent");
    expect(cards(d, id)).toEqual([]);
    expect(await workers(d)).toEqual([]);
  });

  it("a tool that is off, an unknown group and arguments that are no object are refused without a card", async () => {
    const d = await start({
      script: script([
        ...toolCall("claude_ui", "terminal_run", { terminal: "x", command: "ls" }, "c1"),
        ...["constructor", "__proto__", "mcp__orchestration"].flatMap((ns, n) => toolCall(ns, "worker_start", worker(), `n${n}`)),
        ...toolCall("orchestration", "worker_start", ["w1"], "c2"),
      ]),
    });
    const id = await d.session();
    d.appSettings.set({ terminalAccess: { enabled: false } });
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers().map((a) => a.success)).toEqual([false, false, false, false, false]);
    expect(text(d.answers()[0])).toContain("turned off");
    expect(cards(d, id)).toEqual([]);
  });

  it.each(["Stop", "a crash", "the end of the call in Codex", "the end of the turn"])("%s withdraws the card; a late Allow starts nothing", async (how) => {
    const [begin, call] = startWorker();
    const ended: Line = { notify: true, method: "item/completed", params: { item: { type: "dynamicToolCall", id: "c1", namespace: "orchestration", tool: "worker_start", arguments: worker(), status: "failed", contentItems: null, success: false } } };
    const gate: Line = { client: true, method: "thread/backgroundTerminals/terminate", params: {} };
    const d = await start({ script: script(how.startsWith("the") ? [begin!, { ...call!, open: true }, { method: "item/tool/requestUserInput", params: { itemId: "q", questions: [{ id: "a", header: "H", question: "Q?", options: [] }] } }, ...(how.endsWith("turn") ? [] : [ended, gate])] : [begin!, call!]) });
    const id = await d.session();
    await d.prompt(id);
    const card = await d.card(id);
    if (how === "Stop") await d.request({ type: "session.interrupt", sessionId: id });
    else if (how === "a crash") process.kill(d.servers().at(-1)!, "SIGKILL");
    else {
      const q = await d.card(id, 1, "question");
      await d.request({ type: "question.respond", requestId: q.requestId, answers: { "Q?": "x" } });
    }
    await until(() => cards(d, id)[0].settled);
    await d.respond(card, "allow");
    await new Promise((r) => setTimeout(r, 300));
    expect(await workers(d)).toEqual([]);
  });

  it("Stop ends a worker_wait, and a call that comes after it is refused", async () => {
    const late = toolCall("claude_ui", "terminal_open", { title: "late" }, "c2");
    const d = await start({ script: script([...toolCall("orchestration", "worker_wait", {}, "c1"), ...late, { client: true, method: "turn/interrupt", params: { threadId: THREAD, turnId: TURN } }]) });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await until(() => calls(d, id).length === 1);
    await d.request({ type: "session.interrupt", sessionId: id });
    await d.idle(id);
    await until(() => d.answers().length === 2);
    expect(d.answers().map((a) => a.success)).toEqual([false, false]);
    expect(await terminals(d)).toEqual([]);
  });

  it("two calls at once each get their own card and answer", async () => {
    const [begin, call] = startWorker("c1");
    const d = await start({ script: script([begin!, { ...call!, open: true }, ...startWorker("c2", {}, { name: "w2", mode: "acceptEdits" })]) });
    const id = await d.session();
    await d.prompt(id);
    await d.card(id, 2);
    const byCall = (callId: string) => cards(d, id).find((c) => c.toolUseId === callId);
    await d.respond(byCall("c1"), "deny", "not this");
    await d.respond(byCall("c2"), "allow");
    await d.idle(id);
    const answers = d.log().filter((l) => l.msg?.result?.contentItems).map((l) => [l.msg!.id, l.msg!.result.success]);
    expect(answers).toEqual([[0, false], [1, true]]);
    expect((await workers(d)).map((w) => w.workerName)).toEqual(["w2"]);
  });

  it("a new session gets the tools that are on, and their instructions after the user's own", async () => {
    const d = await start({ env: { FAKE_CODEX_INSTRUCTIONS: "Answer in Latin." } });
    await d.create();
    const [params] = d.sent("thread/start");
    expect(params.dynamicTools.map((t: any) => [t.type, t.name])).toEqual([["namespace", "orchestration"], ["namespace", "claude_ui"]]);
    // Codex takes at most 1024 characters.
    for (const t of params.dynamicTools) expect(t.description.length).toBeLessThanOrEqual(1024);
    const [workersOf, terminalsOf] = params.dynamicTools.map((t: any) => t.tools);
    expect(workersOf.map((t: any) => t.name)).toContain("worker_start");
    expect(terminalsOf.map((t: any) => t.name).sort()).toEqual(["terminal_close", "terminal_list", "terminal_open", "terminal_read", "terminal_run"]);
    expect(workersOf[0]).toMatchObject({ type: "function", description: expect.any(String), inputSchema: { type: "object", properties: { name: expect.any(Object) } } });
    expect(params.developerInstructions).toMatch(/^Answer in Latin\.\n\nTools to start and drive worker sessions\.[^]*terminal_list/);
  });

  it("a question of a session with workers is answered at once with where the answer comes from", async () => {
    const question = { method: "item/tool/requestUserInput", params: { itemId: "q", questions: [{ id: "a", header: "H", question: "Which?", options: [{ label: "x" }] }] } };
    const d = await start({ script: script([...startWorker(), question]) });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()[1].answers.a.answers[0]).toMatch(/\S/);
    expect((await d.card(id, 1, "question")).settled).toBe(false);
  });

  it("a worker's event wakes the session, which reads it, also after a Stop of a worker_wait", async () => {
    const d = await start({ script: `${script(toolCall("orchestration", "worker_wait", {}, "c0"))},${script(startWorker())},${script(toolCall("orchestration", "worker_wait", {}, "c2"))}` });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await until(() => calls(d, id).length === 1);
    await d.request({ type: "session.interrupt", sessionId: id });
    await d.idle(id);
    await d.prompt(id);
    await until(() => d.answers().length === 3);
    expect(JSON.stringify([...d.sent("turn/start"), ...d.sent("turn/steer")])).toContain("Worker w1: turn end");
    expect(d.answers()[2]).toMatchObject({ success: true });
    expect(text(d.answers()[2])).toContain('"turn_end"');
  });
});
