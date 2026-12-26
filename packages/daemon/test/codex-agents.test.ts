// @module-tag user-visible
// @module-tag slow
// Subagents of a Codex session (docs/spec.md "Codex engine", "Subagents"): cards, their steps, Stop agent and the same after a restart, with a real daemon and the fake `codex` binary.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCodexServer } from "../src/codex-server.ts";
import { BIN, boot, script, THREAD, TURN, until, type Line } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const A = "00000000-0000-7000-8000-0000000000a1";
const B = "00000000-0000-7000-8000-0000000000b1";
const C = "00000000-0000-7000-8000-0000000000c1";
const note = (method: string, params: object): Line => ({ notify: true, method, params });
const item = (threadId: string, i: object, method = "item/completed") => note(method, { threadId, item: { status: "completed", ...i } });
/** Multi-agent v2: `parent` starts `child`. */
const spawn = (child: string, name: string, parent = THREAD) => item(parent, { type: "subAgentActivity", id: `spawn-${name}`, kind: "started", agentThreadId: child, agentPath: `/root/${name}`, startedAtMs: 1000 });
const turn = (threadId: string, id = `turn-${threadId}`) => note("turn/started", { threadId, turn: { id, rootTurnId: TURN } });
const say = (threadId: string, id: string, text: string) => item(threadId, { type: "agentMessage", id, text });
const done = (threadId: string, o: object = {}, id = `turn-${threadId}`) => note("turn/completed", { threadId, turn: { id, status: "completed", items: [], error: null, ...o } });
const call = (threadId: string, id: string, method = "item/started") => item(threadId, { type: "commandExecution", id, status: method === "item/started" ? "inProgress" : "completed", source: "unifiedExecStartup", command: "/bin/zsh -lc 'ls'", aggregatedOutput: "x", exitCode: 0 }, method);
const askFor = (threadId: string, itemId: string): Line => ({ method: "item/commandExecution/requestApproval", params: { threadId, itemId, command: "/bin/zsh -lc 'ls'" } });
const client = (method: string): Line => ({ client: true, method, params: {} });

const start = async (lines: Line[], o: { open?: true } = {}, mode?: string) => {
  const d = await boot({ script: script(lines, o), allowBypass: true });
  const id = await d.session(mode);
  await d.prompt(id);
  if (!o.open) await d.idle(id);
  return { d, id };
};
const cards = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "subagent");
const card = (d: Daemon, id: string, name: string) => cards(d, id).find((p) => p.description === name);
const result = (d: Daemon, id: string, of: string) => d.parts(id).find((p) => p.type === "tool_result" && p.toolUseId === of);
const stop = (d: Daemon, sessionId: string, subagentId: string) => d.request({ type: "session.stopSubagent", sessionId, subagentId });

describe("Codex subagents", () => {
  it("multi-agent v1: the card comes with the thread, named by the prompt; the prompt and the wait are no steps, the answer is the result", async () => {
    const d = await boot({ script: "subagent-v1" });
    const id = await d.session();
    await d.prompt(id);
    const ask = await d.card(id);
    expect(ask.title).toContain('Subagent "mock: shell! touch child.txt" asks');
    await d.respond(ask, "allow");
    await until(() => cards(d, id)[0]?.status === "done");
    await d.prompt(id);
    await until(() => d.parts(id).filter((p) => p.type === "turn_result").length === 2);
    const [run, ...others] = cards(d, id);
    expect(others).toEqual([]);
    expect(run).toMatchObject({ description: "mock: shell! touch child.txt", id: run.toolUseId });
    expect(run.parentId).toBeUndefined();
    expect(d.parts(id).filter((p) => p.parentId === run.id).map((p) => [p.type, p.tool ?? p.text ?? ""])).toEqual([["tool_call", "Bash"], ["tool_result", ""], ["assistant_text", "The child is done."]]);
    expect(result(d, id, run.id)).toMatchObject({ output: "The child is done.", isError: false });
    expect(d.parts(id).filter((p) => p.type === "tool_call" && !p.parentId)).toEqual([]);
  });

  it("Codex is not turned off while a subagent runs after the turn; off then keeps the card, readable, and on again finds it as it was", async () => {
    const d = await boot({ codex: "switch", settings: { codex: { enabled: true } }, script: script([spawn(A, "reader"), turn(A), note("turn/completed", { turn: { id: TURN, status: "completed", items: [], error: null } }), client("turn/interrupt"), done(A, { status: "interrupted" })], { open: true }) });
    const flip = (enabled: boolean) => d.request({ type: "settings.set", patch: { codex: { enabled } } });
    const id = await d.session();
    await d.prompt(id);
    await until(() => d.events(id).some((p) => p.type === "turn_result"));
    expect(card(d, id, "reader").status).toBe("running");
    expect(await flip(false)).toMatchObject({ type: "error", code: "codex_busy", message: "A Codex session is running. Stop it first." });
    expect(d.appSettings.get().codex.enabled).toBe(true);
    expect(await stop(d, id, card(d, id, "reader").id)).toMatchObject({ type: "reply" });
    await until(() => card(d, id, "reader").status === "stopped");
    expect(await flip(false)).toMatchObject({ type: "reply" });
    const before = JSON.stringify(card(d, id, "reader"));
    expect(await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).toMatchObject({ type: "reply" });
    expect(await stop(d, id, card(d, id, "reader").id)).toMatchObject({ type: "error" });
    await flip(true);
    await d.list();
    expect(JSON.stringify(card(d, id, "reader"))).toBe(before);
  });

  it("a subagent used again runs in the same card; the message to it is a row", async () => {
    const { d, id } = await start([spawn(A, "reader"), turn(A), say(A, "m1", "one"), done(A), item(THREAD, { type: "subAgentActivity", id: "again", kind: "interacted", agentThreadId: A }), turn(A, "t2"), say(A, "m2", "two"), done(A, {}, "t2")]);
    expect(d.events(id).filter((p) => p.type === "subagent").map((p) => [p.id, p.status, !!p.endedAt])).toEqual([["spawn-reader", "running", false], ["spawn-reader", "done", true], ["spawn-reader", "running", false], ["spawn-reader", "done", true]]);
    expect(result(d, id, "spawn-reader").output).toBe("two");
    expect(d.parts(id).find((p) => p.id === "again")).toMatchObject({ tool: "SendMessage", input: { to: "reader" } });
  });

  it("a failed subagent shows its error; a spawn that failed shows as a row", async () => {
    const { d, id } = await start([spawn(A, "reader"), turn(A), say(A, "m1", "half"), done(A, { status: "failed", error: { message: "No tokens left" } }), item(THREAD, { type: "collabAgentToolCall", id: "none", tool: "spawnAgent", status: "failed", prompt: "x", receiverThreadIds: [] })]);
    expect(card(d, id, "reader").status).toBe("error");
    expect(result(d, id, "spawn-reader")).toMatchObject({ output: "No tokens left", isError: true });
    expect(d.parts(id).find((p) => p.type === "turn_result").isError).toBe(false);
    expect(d.parts(id).find((p) => p.id === "none")).toMatchObject({ tool: "Agent", status: "error" });
  });

  it("steps that come before Codex names the thread are shown, also those of a subagent below it", async () => {
    // A turn without a known root names nobody.
    const early = (threadId: string) => note("turn/started", { threadId, turn: { id: `turn-${threadId}`, rootTurnId: "other" } });
    const { d, id } = await start([early(A), say(A, "m1", "early"), spawn(B, "inner", A), early(B), say(B, "m2", "deep"), spawn(A, "reader"), done(B), done(A)]);
    expect(cards(d, id).map((p) => [p.id, p.parentId, p.status])).toEqual([["spawn-reader", undefined, "done"], ["spawn-inner", "spawn-reader", "done"]]);
    expect(d.parts(id).filter((p) => p.type === "assistant_text").map((p) => [p.text, p.parentId])).toEqual([["early", "spawn-reader"], ["deep", "spawn-inner"]]);
  });

  it("a turn that is over before Codex names its thread is shown", async () => {
    const { d, id } = await start([note("turn/started", { threadId: A, turn: { id: "t", rootTurnId: "other" } }), say(A, "m1", "early"), done(A, { status: "failed", error: { message: "No tokens left" } }, "t"), spawn(A, "reader")]);
    expect(card(d, id, "reader").status).toBe("error");
    expect(d.parts(id).filter((p) => p.type === "assistant_text").map((p) => [p.text, p.parentId])).toEqual([["early", "spawn-reader"]]);
  });

  it("a turn that ended without a session is kept only for a thread that nobody named, and only for the last 20", { tags: ["contract"] }, async () => {
    const unknown = Array.from({ length: 21 }, (_, n) => `00000000-0000-7000-8000-0000000001${String(n).padStart(2, "0")}`);
    const use = (threadId: string) => item(THREAD, { type: "subAgentActivity", id: `use-${threadId}`, kind: "interacted", agentThreadId: threadId });
    const file = script([spawn(A, "reader"), client("thread/unsubscribe"), ...[...unknown, A].flatMap((t) => [turn(t), done(t)]), client("thread/unsubscribe"), ...[A, ...unknown].map(use)]);
    const server = createCodexServer({ path: () => "", command: [process.execPath, BIN], env: { FAKE_CODEX_SCRIPT: file } });
    const ended: string[] = [];
    const handler = { notify: (method: string, _: unknown, threadId: string) => void (method === "turn/completed" && ended.push(threadId)), ask: () => false, ran: () => false, ended: () => {} };
    try {
      const close = server.attach(THREAD, handler);
      await server.request("turn/start", { threadId: THREAD, input: [] });
      // The session closes and opens again: it reads the turns of its subagents itself.
      close();
      await server.request("thread/unsubscribe", {});
      // Its answer comes after all that the script sent.
      await server.request("thread/list", {});
      server.attach(THREAD, handler);
      await server.request("thread/unsubscribe", {});
      await until(() => ended.includes(THREAD));
      expect(ended).toEqual([...unknown.slice(1), THREAD]);
    } finally {
      await server.close();
    }
  });

  it("a turn that Codex reports before the spawn has its own card, which gets the name", async () => {
    const { d, id } = await start([turn(A), say(A, "m1", "first"), spawn(A, "reader"), say(A, "m2", "then"), done(A)]);
    const [run, ...others] = cards(d, id);
    expect([run.description, run.status, others]).toEqual(["reader", "done", []]);
    expect(d.parts(id).filter((p) => p.type === "assistant_text").map((p) => [p.text, p.parentId])).toEqual([["first", run.id], ["then", run.id]]);
  });

  it("a denied call of a subagent shows as denied under its card; what Codex's reviewer denied is told in the session", async () => {
    const { d, id } = await start([spawn(A, "reader"), turn(A), note("item/autoApprovalReview/completed", { threadId: A, reviewId: "r", review: { status: "denied", rationale: "risky" } }), call(A, "c1"), askFor(A, "c1")], {}, "dontAsk");
    expect(d.parts(id).filter((p) => p.type === "notice" && p.text.includes("risky")).map((p) => p.parentId)).toEqual([undefined]);
    expect(d.answers()).toEqual([{ decision: "decline" }]);
    expect(d.parts(id).find((p) => p.id === "c1")).toMatchObject({ status: "denied", parentId: "spawn-reader" });
  });

  it("a subagent that asks after the turn keeps the session at \"needs input\"; the answer leads to idle, still working", { tags: ["regression"] }, async () => {
    const d = await boot({ script: script([spawn(A, "reader"), turn(A), call(A, "c1"), { ...askFor(A, "c1"), open: true }]) });
    const id = await d.session();
    await d.prompt(id);
    const ask = await d.card(id);
    await until(() => d.parts(id).some((p) => p.type === "turn_result"));
    const { state, capabilities } = (await d.list()).sessions.find((s) => s.id === id);
    expect([state, capabilities.idleStop]).toEqual(["needs_input", true]);
    await d.respond(ask, "allow");
    await until(() => d.state(id) === "idle");
    expect(d.events(id).filter((p) => p.type === "session_state").at(-1)).toMatchObject({ state: "idle", working: true });
  });

  it("a card whose subagent ended is closed; the session is idle", async () => {
    const { d, id } = await start([spawn(A, "reader"), turn(A), call(A, "c1"), { ...askFor(A, "c1"), open: true }, call(A, "c1", "item/completed"), done(A, { status: "interrupted" })]);
    expect(d.parts(id).find((p) => p.type === "permission_request")).toMatchObject({ settled: true, decision: "cancelled" });
    expect(d.events(id).filter((p) => p.type === "session_state").at(-1).working).toBeFalsy();
  });

  it("Stop agent ends the run and what it started, closes its request and tells the thread that waits; the turn goes on", async () => {
    const lines = [spawn(C, "other"), turn(C), call(C, "c2"), { ...askFor(C, "c2"), open: true as const }, spawn(A, "reader"), turn(A), spawn(B, "inner", A), turn(B), call(B, "c1"), { ...askFor(B, "c1"), open: true as const }];
    const { d, id } = await start([...lines, client("turn/interrupt"), client("turn/interrupt"), call(B, "c1", "item/completed"), done(B, { status: "interrupted" }), done(A, { status: "interrupted" }), client("thread/inject_items"), askFor(THREAD, "end")], { open: true });
    await d.card(id, 2);
    expect((await stop(d, id, "spawn-reader")).type).toBe("reply");
    await d.card(id, 3);
    expect(d.sent("turn/interrupt")).toEqual([{ threadId: B, turnId: `turn-${B}` }, { threadId: A, turnId: `turn-${A}` }]);
    expect(cards(d, id).map((p) => [p.description, p.status])).toEqual([["other", "running"], ["reader", "stopped"], ["inner", "stopped"]]);
    // The request of the other subagent, of the stopped one and of the turn.
    expect(d.parts(id).filter((p) => p.type === "permission_request").map((p) => [p.toolUseId, p.settled])).toEqual([["c2", false], ["c1", true], ["end", false]]);
    expect(d.answers()).toEqual([{ decision: "decline" }]);
    // The card first: nobody can allow the command while the interrupt is on its way.
    const log = d.log().map((l) => l.msg);
    expect(log.findIndex((m) => m?.result?.decision)).toBeLessThan(log.findIndex((m) => m?.method === "turn/interrupt"));
    expect(d.sent("thread/inject_items")).toMatchObject([{ threadId: id, items: [{ role: "user", content: [{ text: expect.stringContaining('stopped the subagent "reader"') }] }] }]);
    expect(await stop(d, id, "spawn-reader")).toMatchObject({ type: "error", code: "unknown_subagent" });
    expect(d.sent("turn/interrupt")).toHaveLength(2);
  });

  it("a subagent that ended by itself, or that Codex did not stop, is not told as stopped", async () => {
    for (const [refused, status, more] of [[undefined, "done", [say(A, "m", "answer"), done(A)]], ["no active turn", "running", []]] as const) {
      const { d, id } = await start([spawn(A, "reader"), turn(A), { ...client("turn/interrupt"), error: refused }, ...more, askFor(THREAD, "end")], { open: true });
      await until(() => cards(d, id).length === 1);
      await stop(d, id, "spawn-reader");
      await d.card(id);
      expect(card(d, id, "reader").status).toBe(status);
      expect(d.sent("thread/inject_items")).toEqual([]);
    }
  });

  it("Stop agent of a nested subagent tells the one that started it", async () => {
    const { d, id } = await start([spawn(A, "reader"), turn(A), spawn(B, "inner", A), turn(B), client("turn/interrupt"), done(B, { status: "interrupted" }), client("thread/inject_items"), askFor(THREAD, "end")], { open: true });
    await until(() => cards(d, id).length === 2);
    await stop(d, id, "spawn-inner");
    await d.card(id);
    expect(d.sent("turn/interrupt")).toEqual([{ threadId: B, turnId: `turn-${B}` }]);
    expect(d.sent("thread/inject_items").map((p) => p.threadId)).toEqual([A]);
  });

  it("the background command of a subagent has its output and its Stop", async () => {
    const { d, id } = await start([spawn(A, "reader"), turn(A), call(A, "c1"), note("item/commandExecution/outputDelta", { threadId: A, itemId: "c1", delta: "tick\n" }), done(A)]);
    expect(d.parts(id).find((p) => p.id === "c1")).toMatchObject({ status: "running", shell: "background", parentId: "spawn-reader" });
    expect((await d.request({ type: "session.shellOutput", sessionId: id, toolUseId: "c1" })).result).toMatchObject({ output: "tick\n" });
    await d.request({ type: "session.stopShell", sessionId: id, toolUseId: "c1" });
    expect(d.sent("thread/backgroundTerminals/list")).toEqual([{ threadId: A }]);
  });

  it("an app-server that ends leaves no card and no step running", async () => {
    const { d, id } = await start([spawn(A, "reader"), turn(A), call(A, "c1")]);
    process.kill(d.servers()[0]!, "SIGKILL");
    await until(() => card(d, id, "reader").status === "stopped");
    expect(d.parts(id).find((p) => p.id === "c1").status).toBe("stopped");
  });
});

describe("Codex subagents after a restart", { tags: ["contract"] }, () => {
  const shown = (d: Daemon, id: string) =>
    Object.fromEntries(d.parts(id).filter((p) => p.parentId || p.type === "subagent" || p.toolUseId?.startsWith("spawn")).map((p) => [`${p.type}:${p.id}`, [p.parentId, p.status, p.description, p.text, p.output]]));
  const runs = [
    spawn(A, "reader"), turn(A), call(A, "c1"), call(A, "c1", "item/completed"), spawn(B, "inner", A), turn(B), say(B, "m2", "deep"), done(B), say(A, "m1", "read"), done(A),
    spawn(C, "broken"), turn(C), done(C, { status: "failed", error: { message: "No tokens left" } }), say(THREAD, "end", "all ended"),
  ];
  const again = async (first: Daemon, id: string, change: (threads: any[]) => any[] = (t) => t) => {
    first.close();
    const file = join(first.root, "threads.json");
    writeFileSync(file, JSON.stringify(change(JSON.parse(readFileSync(file, "utf8")))));
    const before = first.log().length;
    const d = await boot({ root: first.root, script: script([]) });
    expect((await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).type).toBe("reply");
    await until(() => d.parts(id).some((p) => p.id === "end"));
    return { d, sent: () => new Set(d.log().slice(before).map((l) => l.msg?.method).filter(Boolean)) };
  };

  it("the cards, steps and results are those of the live run, in the page of their turn; opening only reads", async () => {
    const { d: live, id } = await start(runs);
    const { d, sent } = await again(live, id);
    expect(shown(d, id)).toEqual(shown(live, id));
    expect(d.parts(id).filter((p) => ["spawn-reader", "c1", "spawn-inner", "m2", "m1", "spawn-broken", "end"].includes(p.id)).map((p) => p.id)).toEqual(["spawn-reader", "c1", "spawn-inner", "m2", "m1", "spawn-broken", "end"]);
    expect([...sent()].filter((m) => !["initialize", "initialized", "thread/list", "thread/read", "thread/turns/list", "config/read", "account/read"].includes(m!))).toEqual([]);
    // The next prompt reads the thread again: nothing shows twice.
    const n = d.events(id).filter((p) => p.type === "subagent").length;
    await d.prompt(id);
    await d.idle(id);
    expect(d.events(id).filter((p) => p.type === "subagent")).toHaveLength(n);
  });

  it("a session that Codex forked shows the steps of its source's subagents, also of nested ones", async () => {
    const { d: live, id } = await start(runs);
    const { d } = await again(live, id, (threads) => threads.map((t) => (t.parentThreadId === id ? { ...t, parentThreadId: "00000000-0000-7000-8000-0000000000f1" } : t)));
    expect(shown(d, id)).toEqual(shown(live, id));
  });

  it("a turn of another Codex is shown without the steps that were shown before; a subagent of a turn that was cut has no card", async () => {
    const { d: live, id } = await start(runs);
    const shownCards = () => live.events(id).filter((p) => p.type === "subagent").length;
    const before = shownCards();
    const file = join(live.root, "threads.json");
    const threads: any[] = JSON.parse(readFileSync(file, "utf8"));
    const root = threads.find((t) => t.id === id);
    root.turns.push({ id: "cli", status: "completed", completedAt: 9, items: [{ type: "userMessage", id: "cli-ask", content: [{ type: "text", text: "ask" }] }, { type: "agentMessage", id: "cli-answer", text: "answer" }] });
    writeFileSync(file, JSON.stringify(threads));
    await live.request({ type: "session.rewindPreview", sessionId: id, userMessageId: "cli-ask" });
    await until(() => live.parts(id).some((p) => p.id === "cli-answer"));
    expect(shownCards()).toBe(before);
    const { d } = await again(live, id, (all) => all.map((t) => (t.id === id ? { ...t, turns: t.turns.map((x: any) => ({ ...x, items: x.items.filter((i: any) => i.id !== "spawn-broken") })) } : t)));
    expect(cards(d, id).map((p) => p.description)).toEqual(["reader", "inner"]);
  });

  it("a subagent whose steps Codex no longer has keeps its card and says so; one that never ended is stopped", async () => {
    const { d: live, id } = await start(runs);
    const { d } = await again(live, id, (threads) => threads.filter((t) => t.id !== A && t.id !== B).map((t) => (t.id === C ? { ...t, turns: [{ id: "x", status: "inProgress", completedAt: null, items: [] }] } : t)));
    expect(cards(d, id).map((p) => [p.id, p.status])).toEqual([["spawn-reader", "done"], ["spawn-broken", "stopped"]]);
    expect(result(d, id, "spawn-reader").output).toBe("The steps of this subagent could not be read.");
  });
});
