// @module-tag user-visible
// @module-tag slow
// The daemon's tools in a Codex session (docs/spec.md "Codex engine"): the daemon judges every call, and a refused or ended call never runs.
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { ORCHESTRATION_NOTICE } from "@claude-ui/protocol";
import { CodexMapper } from "../src/codex-parts.ts";
import { ToolCalls } from "../src/codex-tools.ts";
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
const OFF = "This tool is turned off or unknown in this session.";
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
    const d = await start({ script: script([...toolCall("orchestration", "worker_list", {}, "c1"), ...toolCall("claude_ui", "terminal_open", { title: "T" }, "c2"), ...startWorker("c3"), ...toolCall("orchestration", "worker_send", { name: "none", prompt: "x" }, "c4"), ...["output", "stop"].flatMap((t) => toolCall("claude_ui", `inline_task_${t}`, { id: "none" }, t))]) });
    const id = await d.session(mode);
    await d.prompt(id);
    for (let n = 1; n <= asked.length; n++) await d.respond(await d.card(id, n), "deny");
    await d.idle(id);
    expect(cards(d, id).map((c) => c.tool.split("__").at(-1))).toEqual(asked);
    // There is no worker or inline task `none`: that call fails where it runs, and is denied where it does not.
    expect(d.answers().map((a) => a.success)).toEqual([...ran, false, false, false]);
    expect((await terminals(d)).map((t) => t.title)).toEqual(ran[1] ? ["T"] : []);
    expect(await workers(d)).toHaveLength(ran[2] ? 1 : 0);
    expect(calls(d, id).filter((c) => c.status === "denied").map((c) => c.id)).toEqual([...["c1", "c2", "c3"].filter((_, n) => !ran[n]), ...(["plan", "dontAsk"].includes(mode) ? ["c4"] : [])]);
  });

  it("bypassPermissions: schedule_create still shows its card", async () => {
    const task = { name: "Triage", prompt: "Triage.", schedule: { kind: "manual" } };
    const d = await start({ script: script(toolCall("claude_ui", "schedule_create", task, "c1")) });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    const card = await d.card(id);
    expect(card).toMatchObject({ tool: "mcp__claude-ui__schedule_create", title: 'Create scheduled task "Triage"', suggestions: [] });
    await d.respond(card, "deny");
    await d.idle(id);
    expect((await d.request({ type: "schedule.list" })).result.tasks).toEqual([]);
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

  it("a call allowed after its tools were turned off is refused, and so is the next one", async () => {
    const run = (id: string) => toolCall("claude_ui", "terminal_run", { terminal: "x", command: "ls" }, id);
    const d = await start({ script: script([...run("c1"), ...run("c2")]) });
    const id = await d.session();
    await d.prompt(id);
    const card = await d.card(id);
    d.appSettings.set({ terminalAccess: { enabled: false } });
    await d.respond(card, "allow");
    await d.idle(id);
    expect(d.answers().map((a) => [a.success, text(a)])).toEqual([[false, OFF], [false, OFF]]);
    expect(cards(d, id)).toHaveLength(1);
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
        ...toolCall("orchestration", "no_such_tool", {}, "c3"),
        ...["constructor", "__proto__", "mcp__orchestration"].flatMap((ns, n) => toolCall(ns, "worker_start", worker(), `n${n}`)),
        ...toolCall("orchestration", "worker_start", ["w1"], "c2"),
      ]),
    });
    const id = await d.session();
    d.appSettings.set({ terminalAccess: { enabled: false } });
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers().map((a) => a.success)).toEqual([false, false, false, false, false, false]);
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

  it("a call stopped while git makes its worktree leaves nothing, and Codex reads that before the turn is interrupted", { tags: ["regression"], timeout: 30_000 }, async () => {
    // On a busy machine git can take longer than the 1 s that a Stop waits for the answer.
    const { setTimeout: real } = globalThis;
    vi.stubGlobal("setTimeout", (f: () => void, ms?: number) => real(f, ms === 1000 ? 25_000 : ms));
    onTestFinished(() => void vi.unstubAllGlobals());
    const d = await start({ script: script(startWorker("c1", {}, { cwd: undefined, project: "/work/proj", branch: "late" })) });
    const git = (...args: string[]) => execFileSync("git", args, { cwd: d.project, encoding: "utf8" });
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "one");
    // Git holds the new worktree until `go` exists.
    const [held, go] = [join(d.root, "held"), join(d.root, "go")];
    writeFileSync(join(d.project, ".git", "hooks", "post-checkout"), `#!/bin/sh\n: > "${held}"\nwhile [ ! -f "${go}" ]; do sleep 0.05; done\n`, { mode: 0o755 });
    const id = await d.session();
    await d.prompt(id);
    await d.respond(await d.card(id), "allow");
    await until(() => existsSync(held));
    const stop = d.request({ type: "session.interrupt", sessionId: id });
    writeFileSync(go, "");
    await stop;
    await d.idle(id);
    await until(() => !existsSync(join(d.project, ".claude", "worktrees", "late")));
    expect(d.answers()).toMatchObject([{ success: false }]);
    expect(text(d.answers()[0])).toBe("The call was stopped before it took effect.");
    const order = d.log().filter((l) => l.msg?.result?.contentItems || l.msg?.method === "turn/interrupt").map((l) => l.msg!.method ?? "answer");
    expect(order).toEqual(["answer", "turn/interrupt"]);
    expect(await workers(d)).toEqual([]);
    expect(git("branch", "--list", "late")).toBe("");
  });

  it("a second call with the id of an open one is refused; the first keeps its card", { tags: ["regression"] }, async () => {
    const [begin, call] = startWorker("c1");
    // The question keeps the turn open.
    const question = { method: "item/tool/requestUserInput", params: { itemId: "q", questions: [{ id: "a", header: "H", question: "Q?", options: [] }] } };
    const d = await start({ script: script([begin!, { ...call!, open: true }, startWorker("c1", {}, { name: "w2" })[1]!, question]) });
    const id = await d.session();
    await d.prompt(id);
    await d.card(id, 1, "question");
    await d.respond(await d.card(id), "allow");
    await until(() => d.answers().length === 2);
    expect(cards(d, id)).toHaveLength(1);
    const byId = d.log().filter((l) => l.msg?.result?.contentItems).map((l) => [l.msg!.id, l.msg!.result.success]);
    expect(byId).toEqual([[1, false], [0, true]]);
    expect((await workers(d)).map((w) => w.workerName)).toEqual(["w1"]);
  });

  it("worker_start over the worker limit asks nobody: the tool returns the limit", { tags: ["regression"] }, async () => {
    const d = await start({ settings: { orchestration: { enabled: true, workerCap: 1, closeFinished: false } }, script: script([...startWorker("c1"), ...startWorker("c2", {}, { name: "w2" })]) });
    const id = await d.session();
    await d.prompt(id);
    await d.respond(await d.card(id), "allow");
    await d.idle(id);
    expect(cards(d, id)).toHaveLength(1);
    expect(d.answers().map((a) => a.success)).toEqual([true, false]);
    expect(text(d.answers()[1])).toMatch(/cap|limit/i);
    expect(calls(d, id).at(-1)).toMatchObject({ id: "c2" });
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
    expect(terminalsOf.map((t: any) => t.name).sort()).toEqual(["fork", "inline_task", "inline_task_output", "inline_task_stop", "schedule_create", "schedule_delete", "schedule_pause", "schedule_read", "schedule_run", "schedule_update", "schedules_list", "terminal_close", "terminal_list", "terminal_open", "terminal_read", "terminal_run"]);
    expect(workersOf[0]).toMatchObject({ type: "function", description: expect.any(String), inputSchema: { type: "object", properties: { name: expect.any(Object) } } });
    expect(params.developerInstructions).toMatch(/^Answer in Latin\.\n\nTools to start and drive worker sessions\.[^]*terminal_list/);
  });

  it("a new session is told how to draw inline, with the drawing in the reply itself; not while that is off in Settings", async () => {
    const d = await start();
    await d.create();
    const text: string = d.sent("thread/start")[0].developerInstructions;
    expect(text).toMatch(/terminal_list[^]*```visualize[^]*directly in the fence/);
    expect(text).not.toContain("uploads/<session id>");
    await d.request({ type: "settings.set", patch: { chat: { visualize: false } } });
    await d.create();
    expect(d.sent("thread/start")[1].developerInstructions).not.toContain("```visualize");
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

  it("the session of a /clear has the same tools and takes the workers over: their events wake it, not the old one", async () => {
    const list = toolCall("orchestration", "worker_list", {}, "c3");
    const d = await start({ script: [script([...startWorker(), ...toolCall("orchestration", "worker_wait", {}, "c2")]), script([...list, ...toolCall("orchestration", "worker_wait", {}, "c4")]), script([])].join() });
    const id = await d.session("bypassPermissions");
    await d.prompt(id, "one");
    await d.idle(id);
    await d.prompt(id, "/clear");
    await until(() => d.parts(id).some((p) => p.type === "session_cleared"));
    const heir = d.parts(id).find((p) => p.type === "session_cleared").sessionId as string;
    await d.request({ type: "session.subscribe", sessionId: heir, sinceSeq: 0 });
    const [first, second] = d.sent("thread/start");
    expect(second.dynamicTools).toHaveLength(2);
    expect(second).toEqual(first);
    const [w1] = await workers(d);
    expect(w1).toMatchObject({ workerName: "w1", coordinatorId: heir });
    await d.prompt(w1.id, "more");
    await until(() => d.answers().length === 4);
    expect(d.answers().map((a) => a.success)).toEqual([true, true, true, true]);
    expect(text(d.answers()[2])).toContain("w1");
    expect(text(d.answers()[3])).toContain('"turn_end"');
    expect(d.sent("turn/start").map((p) => p.threadId)).toEqual([id, heir]);
    expect(d.parts(heir).find((p) => p.type === "user_text").text).toContain(ORCHESTRATION_NOTICE);
  });

  it("a turn that ends without reading the event gets the notice once more, in a turn of its own", { tags: ["regression"] }, async () => {
    // The second turn is the notice's; it reads nothing. The third is the repeated notice's.
    const d = await start({ script: `${script(startWorker())},${script([])},${script([])},${script([])}` });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    const notices = () => [...d.sent("turn/start"), ...d.sent("turn/steer")].filter((p) => JSON.stringify(p.input).includes("Worker w1: turn end"));
    await until(() => notices().length === 2);
    await d.idle(id);
    await new Promise((r) => setTimeout(r, 300));
    expect(notices()).toHaveLength(2);
    // Each turn runs and ends on its own: none starts while the one before still ends.
    expect(d.events(id).flatMap((p) => (p.type === "session_state" ? [p.state] : p.type === "turn_result" ? ["end"] : [])).join(" ")).toMatch(/^(idle )?running end idle running end idle running end idle$/);
    expect(d.state(id)).toBe("idle");
  });
});

it.each(["answer", "Stop"])("a repeated worker notice waits while a subagent's card is open after the turn; after the %s it starts a turn, not after a Stop", { tags: ["regression"], timeout: 30_000 }, async (how) => {
  const child = "00000000-0000-7000-8000-0000000000c1";
  const note = (method: string, params: object) => ({ notify: true as const, method, params });
  const steered = { type: "userMessage", id: "um", clientId: "x", content: [] };
  const d = await start({
    settings: ORCHESTRATION,
    allowBypass: true,
    script: [
      script([
        note("item/completed", { item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", status: "completed", senderThreadId: THREAD, receiverThreadIds: [child] } }),
        note("turn/started", { threadId: child, turn: { id: "child-turn" } }),
        { open: true as const, method: "item/commandExecution/requestApproval", params: { itemId: "k1", threadId: child, command: "/bin/zsh -lc 'touch child'" } },
        ...startWorker(),
        // The turn takes the notice, but the model does not call worker_wait: it is repeated at the turn's end.
        { client: true as const, method: "turn/steer", params: { threadId: THREAD, clientUserMessageId: "x" } },
        note("item/started", { item: steered }),
        note("item/completed", { item: steered }),
      ]),
      ...Array(6).fill(script([])),
    ].join(","),
  });
  const id = await d.session("bypassPermissions");
  await d.prompt(id);
  const card = await d.card(id);
  await until(() => d.events(id).some((p) => p.type === "turn_result"));
  await new Promise((r) => setTimeout(r, 300));
  const notices = () => d.events(id).filter((p) => p.type === "user_text" && p.text.startsWith(ORCHESTRATION_NOTICE)).length;
  expect([notices(), d.sent("turn/start").length, d.state(id)]).toEqual([2, 1, "needs_input"]);
  if (how === "answer") {
    await d.respond(card, "allow");
    await until(() => d.sent("turn/start").length === 2);
    return expect(d.sent("turn/start")[1].input[0].text).toContain(ORCHESTRATION_NOTICE);
  }
  await d.request({ type: "session.interrupt", sessionId: id });
  // Longer than the wait for the commands of the turn.
  await new Promise((r) => setTimeout(r, 3500));
  expect(d.sent("turn/start")).toHaveLength(1);
  expect(notices()).toBe(2);
});

describe("a stopped call that works already", { tags: ["regression"] }, () => {
  /** `ToolCalls` of one running turn with one tool, `worker_send`, that runs `handler`. */
  const host = (handler: (args: unknown, extra: { signal: AbortSignal }) => Promise<unknown>, opts: object = {}) => {
    const mapper = new CodexMapper((text) => text);
    const emitted: any[] = [];
    let asked: any;
    const session = { id: "S", emit: (p: any) => emitted.push(p), cancel: () => {}, request: (r: any) => (asked = r) };
    const tools = new ToolCalls({
      session: session as never,
      opts: { mcpServers: () => ({ orchestration: {} }), toolPolicy: () => "allow", daemonTools: { definitions: () => ({}), tools: () => [{ name: "worker_send", handler }] }, ...opts } as never,
      mapper,
      mode: () => "default",
      turnMode: () => "default",
      settled: () => {},
    });
    const item = { type: "dynamicToolCall", id: "c", namespace: "orchestration", tool: "worker_send", arguments: {}, status: "inProgress" };
    mapper.event("item/started", { item });
    tools.begin();
    const reply = vi.fn();
    tools.request({ callId: "c", namespace: "orchestration", tool: "worker_send", arguments: {}, turnId: "T" }, "S", reply);
    const results = () => emitted.filter((p) => p.type === "tool_result").map((p) => p.output);
    /** Codex ends an interrupted call without an answer. */
    const complete = () => mapper.event("item/completed", { item: { ...item, status: "failed", contentItems: null } });
    return { tools, reply, results, complete, asked: () => asked };
  };
  const ok = (text: string) => ({ content: [{ type: "text", text }] });

  it("says that it took effect, with its result, in the answer and on the card", async () => {
    // A handler past its effect: it returns when it is aborted, as terminal_run does.
    const h = host((_a, { signal }) => new Promise((r) => signal.addEventListener("abort", () => r(ok("delivered")))));
    await h.tools.endAll();
    const said = "The call was stopped, but it had taken effect already. Its result:\ndelivered";
    expect(h.reply.mock.calls).toEqual([[{ contentItems: [{ type: "inputText", text: said }], success: true }]]);
    expect(h.complete().find((p) => p.type === "tool_result")).toMatchObject({ output: said });
  });

  it("does not hold the Stop when it does not end: the answer says that the effect is not known, the card gets the result later", async () => {
    let finish!: (r: unknown) => void;
    const h = host(() => new Promise((r) => (finish = r)));
    await h.tools.endAll();
    expect(h.reply).toHaveBeenCalledTimes(1);
    expect(h.reply.mock.calls[0]![0]).toMatchObject({ success: false });
    expect(text(h.reply.mock.calls[0]![0])).toContain("may have taken effect");
    h.complete();
    finish(ok("delivered"));
    await vi.waitFor(() => expect(h.results().at(-1)).toContain("delivered"));
    expect(h.reply).toHaveBeenCalledTimes(1);
  });

  it("an error after Allow is the answer of the call", async () => {
    let broken = false;
    const h = host(async () => ok("ran"), { toolPolicy: () => { if (broken) throw new Error("settings unreadable"); } });
    await vi.waitFor(() => expect(h.asked()).toBeDefined());
    broken = true;
    h.asked().reply({ kind: "allow" });
    await vi.waitFor(() => expect(h.reply).toHaveBeenCalled());
    expect(h.reply.mock.calls).toEqual([[{ contentItems: [{ type: "inputText", text: "settings unreadable" }], success: false }]]);
  });
});
