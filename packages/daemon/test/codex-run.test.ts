// @module-tag user-visible
// @module-tag slow
// The `fork` tool of a Codex session (docs/spec.md "Codex engine", "Fork run"): its result, its card, its end, and what happens to its thread, with a real daemon and the fake `codex` binary.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { alive, boot, script, THREAD, toolCall, TURN, until, type Line } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const CHILD = "00000000-0000-7000-8000-0000000000c1";
const KEY = "sk-test-canary-0123456789abcdef";
const OPENAI = { FAKE_CODEX_PROVIDER: "openai", FAKE_CODEX_ACCOUNT: JSON.stringify({ account: { type: "apiKey" }, requiresOpenaiAuth: true }) };
const note = (method: string, params: object): Line => ({ notify: true, method, params });
const say = (text: string, id = `say-${text}`) => note("item/completed", { item: { type: "agentMessage", id, text } });
const ls = (method: string) => note(method, { item: { type: "commandExecution", id: "ls", status: method === "item/started" ? "inProgress" : "completed", source: "unifiedExecStartup", command: "/bin/zsh -lc 'ls'", aggregatedOutput: "a.txt", exitCode: 0 } });
const ended = (status: string, id: string, threadId = THREAD) => note("turn/completed", { threadId, turn: { id, status, items: [], error: null } });
const args = { description: "Read notes", prompt: "Read notes.txt" };
/** The parent calls the tool and goes on after its answer, as Codex stores it. */
const callFork = (o: { answer?: object; success?: boolean } = {}): Line[] => [
  ...toolCall("claude_ui", "fork", args, "f1"),
  note("item/completed", { item: { type: "dynamicToolCall", id: "f1", namespace: "claude_ui", tool: "fork", arguments: args, status: o.success === false ? "failed" : "completed", success: o.success ?? true, contentItems: [{ type: "inputText", text: JSON.stringify(o.answer ?? { status: "done", text: "Two notes." }) }] } }),
  say("parent goes on"),
];
const parent = script(callFork());
const works = script([say("Looking."), ls("item/started"), ls("item/completed"), say("Two notes.")]);
const hangs = script([say("Looking.")], { open: true });

async function start(fork: string, o: Parameters<typeof boot>[0] & { mode?: string; call?: string } = {}) {
  const { mode, call = parent, ...rest } = o;
  const d = await boot({ allowBypass: true, ...rest, script: [call, fork, "plain"].join() });
  const id = await d.session(mode);
  await d.prompt(id);
  return { d, id };
}
const threads = (d: Daemon): any[] => JSON.parse(readFileSync(join(d.root, "threads.json"), "utf8"));
/** What another Codex does. */
const change = (d: Daemon, fn: (rows: any[]) => void) => {
  const rows = threads(d);
  fn(rows);
  writeFileSync(join(d.root, "threads.json"), JSON.stringify(rows));
};
const attached = (d: Daemon) => threads(d).find((t) => t.attachedToThreadId);
const forkTurn = async (d: Daemon) => {
  await until(() => d.sent("turn/start").length === 2);
  return d.sent("turn/start")[1];
};
const answer = (d: Daemon) => {
  const a = d.answers().find((r) => r.contentItems);
  return a && { success: a.success, ...(a.contentItems[0].text.startsWith("{") ? JSON.parse(a.contentItems[0].text) : { text: a.contentItems[0].text }) };
};
const card = (d: Daemon, id: string) => d.parts(id).find((p) => p.type === "subagent");
const result = (d: Daemon, id: string) => d.parts(id).find((p) => p.type === "tool_result" && p.toolUseId === "f1");
/** All that the session shows of the call. */
const shown = (d: Daemon, id: string) => [card(d, id), ...d.parts(id).filter((p) => p.parentId === "f1" || (p.toolUseId === "f1" && p.type !== "subagent"))].map((p) => [p.type, p.status ?? "", p.text ?? p.output ?? p.tool ?? p.description, p.isError ?? false]);
const stop = (d: Daemon, id: string) => d.request({ type: "session.stopSubagent", sessionId: id, subagentId: "f1" });
const del = (d: Daemon, id: string) => d.request({ type: "session.delete", sessionId: id });
const stopsOf = (d: Daemon, threadId: string) => d.sent("turn/interrupt").filter((p) => p.threadId === threadId).length;
/** The daemon after a restart; `fn`: what another Codex did meanwhile. */
async function again(first: Daemon, id: string, fn: (rows: any[]) => void = () => {}, o: Parameters<typeof boot>[0] = {}) {
  first.close();
  change(first, fn);
  const d = await boot({ root: first.root, script: "plain", ...o });
  expect(await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).toMatchObject({ type: "reply" });
  return d;
}

describe("a Fork run of a Codex session", () => {
  it("does its task in a hidden fork; its last message is the answer, its steps are under one card, also after a restart", async () => {
    const { d: live, id } = await start(works);
    await live.idle(id);
    expect(answer(live)).toEqual({ success: true, status: "done", text: "Two notes.", filesChanged: [] });
    const all = [["subagent", "done", "Read notes", false], ["assistant_text", "", "Looking.", false], ["tool_call", "done", "Bash", false], ["tool_result", "", "a.txt", false], ["assistant_text", "", "Two notes.", false], ["tool_result", "", "Two notes.", false]];
    const sorted = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).sort();
    expect(sorted(shown(live, id))).toEqual(sorted(all));
    expect(card(live, id)).toMatchObject({ id: "f1", agentType: "fork" });
    const fork = attached(live).id;
    expect(live.sent("turn/start")[1]).toMatchObject({ threadId: fork, input: [{ text: expect.stringMatching(/fork[^]*\n\nRead notes\.txt$/i) }] });
    // The model and effort of the session.
    expect(live.sent("turn/start")[1].collaborationMode).toEqual(live.sent("turn/start")[0].collaborationMode);
    expect(live.sent("turn/start")[1].collaborationMode).toMatchObject({ settings: { model: "mock-model" } });
    expect(live.sent("thread/unsubscribe")).toContainEqual({ threadId: fork });

    const d = await again(live, id);
    expect(sorted(shown(d, id))).toEqual(sorted(all));
    expect((await d.list()).sessions.map((s) => s.id)).toEqual([id]);
    for (const type of ["session.subscribe", "session.delete"]) expect(await d.request({ type, sessionId: fork, sinceSeq: 0 }), type).toMatchObject({ type: "error" });
    expect(attached(d).id).toBe(fork);

    // The user's fork of the session has the call in its history.
    const copy = (await d.request({ type: "session.fork", sessionId: id })).result.session.id;
    await d.request({ type: "session.subscribe", sessionId: copy, sinceSeq: 0 });
    expect(sorted(shown(d, copy))).toEqual(sorted(all));
  });

  it.each([
    ["default", undefined, "workspace-write"],
    ["bypassPermissions", undefined, "danger-full-access"],
    ["bypassPermissions", "plan", "read-only"],
    ["default", "plan", "read-only"],
    ["plan", "default", "read-only"],
    ["plan", "bypassPermissions", "read-only"],
  ])("a turn in %s, the session now in %s: the fork has the stricter rights", async (mode, now, sandbox) => {
    const { d, id } = await start(works, { mode, call: script([{ method: "item/commandExecution/requestApproval", params: { itemId: "c0", command: "/bin/zsh -lc 'ls'" } }, ...callFork()]) });
    if (mode !== "plan") await d.card(id);
    if (now) await d.request({ type: "session.setPermissionMode", sessionId: id, mode: now });
    for (const p of d.parts(id).filter((p) => p.type === "permission_request" && !p.settled)) await d.respond(p, "deny");
    if (mode === "plan" || now === "plan") {
      // The call itself asks in Plan.
      await until(() => d.parts(id).some((p) => p.type === "permission_request" && p.toolUseId === "f1"));
      await d.respond(d.parts(id).find((p) => p.toolUseId === "f1" && p.type === "permission_request"), "allow");
    }
    const turn = await forkTurn(d);
    const own = d.sent("turn/start")[0];
    if (!now) expect([turn.sandboxPolicy, turn.approvalPolicy, turn.approvalsReviewer]).toEqual([own.sandboxPolicy, own.approvalPolicy, own.approvalsReviewer]);
    expect(JSON.stringify(turn.sandboxPolicy).toLowerCase()).toContain(sandbox.replaceAll("-", ""));
    // Until its turn starts it may do nothing.
    expect(d.sent("thread/fork")[0]).toMatchObject({ threadId: id, attachToSource: true, sandbox: "read-only", approvalPolicy: "on-request" });
    await d.idle(id);
    // It has the stricter mode already: nothing stops it for its mode.
    expect(card(d, id).status).toBe("done");
    expect(stopsOf(d, attached(d).id)).toBe(0);
  });

  it("asks in the session, under its card, and cannot use the tools of claude-ui", async () => {
    const fork = script([...toolCall("claude_ui", "fork", args, "f2"), { method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "/bin/zsh -lc 'touch a'" } }, say("Asked.")]);
    const { d, id } = await start(fork);
    const ask = await d.card(id);
    expect(ask.title).toContain('Fork "Read notes" asks');
    expect(card(d, id).status).toBe("running");
    await d.respond(ask, "deny");
    await d.idle(id);
    const refused = d.answers().map((a) => a.contentItems?.[0].text ?? a.decision);
    expect(refused).toEqual([expect.stringContaining("cannot use the tools of claude-ui"), "decline", expect.stringContaining("Asked.")]);
    expect(d.sent("thread/fork")).toHaveLength(1);
  });

  it("Stop agent ends only the fork: its open request goes, the model gets what it had, the turn goes on", async () => {
    const fork = script([say("Looking."), { method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "/bin/zsh -lc 'touch a'" } }], { open: true });
    const { d, id } = await start(fork, { call: script(callFork({ answer: { status: "stopped", text: "Looking." } })) });
    await d.card(id);
    expect(await stop(d, id)).toMatchObject({ type: "reply" });
    await d.idle(id);
    expect(answer(d)).toMatchObject({ success: true, status: "stopped", text: "Looking." });
    expect(card(d, id).status).toBe("stopped");
    expect(d.parts(id).find((p) => p.type === "permission_request")).toMatchObject({ settled: true });
    expect(d.parts(id).filter((p) => p.type === "assistant_text" && !p.parentId).map((p) => p.text)).toEqual(["parent goes on"]);
    expect([stopsOf(d, attached(d).id), stopsOf(d, id)]).toEqual([1, 0]);
    const after = await again(d, id);
    expect(card(after, id).status).toBe("stopped");
  });

  it("Stop of the turn stops the fork too, once", async () => {
    const { d, id } = await start(hangs);
    await until(() => d.parts(id).some((p) => p.parentId === "f1"));
    await d.request({ type: "session.interrupt", sessionId: id });
    await d.idle(id);
    await until(() => d.sent("thread/unsubscribe").length > 0);
    expect(card(d, id).status).toBe("stopped");
    expect([stopsOf(d, attached(d).id), stopsOf(d, id)]).toEqual([1, 1]);
  });

  /** What the daemon sent about the fork, from its turn/start on. */
  const forFork = (d: Daemon, fork: string) => d.log().filter((l) => l.msg?.params?.threadId === fork && l.msg.method).map((l) => l.msg!.method);
  const stopBy = (d: Daemon, id: string, how: string) => (how === "Stop agent" ? stop(d, id) : d.request({ type: "session.interrupt", sessionId: id }));

  it.each(["Stop agent", "Stop"])("%s before Codex tells that the fork's turn began: it is interrupted once it began, and only then let go", { tags: ["regression"] }, async (how) => {
    const { d, id } = await start(hangs, { env: { FAKE_CODEX_FORK_START_MS: "400" } });
    const { threadId: fork } = await forkTurn(d);
    await until(() => !!card(d, id));
    await stopBy(d, id, how);
    await d.idle(id);
    await until(() => forFork(d, fork).includes("thread/unsubscribe"));
    expect(forFork(d, fork).filter((m) => m !== "thread/backgroundTerminals/clean")).toEqual(["turn/start", "turn/interrupt", "thread/unsubscribe"]);
    expect(card(d, id).status).toBe("stopped");
    expect(threads(d).find((t) => t.id === fork).turns[0].status).toBe("interrupted");
  });

  it("Stop while the fork is made: the card is stopped and shows no text that is for the model", async () => {
    const { d, id } = await start(works, { env: { FAKE_CODEX_HANG_ON: "thread/fork" } });
    await until(() => d.sent("thread/fork").length === 1);
    await d.request({ type: "session.interrupt", sessionId: id });
    await d.idle(id);
    expect(card(d, id).status).toBe("stopped");
    expect(result(d, id)).toMatchObject({ output: "", isError: false });
  });

  it("a stopped fork whose turn begins very late: the turn of the session goes on after 3 s, and the fork is still interrupted", { tags: ["regression"], timeout: 30_000 }, async () => {
    const { d, id } = await start(hangs, { env: { FAKE_CODEX_FORK_START_MS: "5000" }, call: script(callFork({ answer: { status: "stopped", text: "" } })) });
    const { threadId: fork } = await forkTurn(d);
    await until(() => !!card(d, id));
    await stop(d, id);
    await d.idle(id);
    expect(answer(d)).toMatchObject({ status: "stopped" });
    expect(card(d, id).status).toBe("stopped");
    expect(forFork(d, fork)).toEqual(["turn/start"]);
    await until(() => forFork(d, fork).includes("thread/unsubscribe"));
    expect(forFork(d, fork)).toEqual(["turn/start", "turn/interrupt", "thread/backgroundTerminals/clean", "thread/unsubscribe"]);
    expect(card(d, id).status).toBe("stopped");
    expect(d.state(id)).toBe("idle");
    // Its turn is linked: the session can be deleted.
    expect(await del(d, id)).toMatchObject({ type: "reply" });
    expect(threads(d)).toEqual([]);
  });

  it("Codex turned on only by its setting: it stays on while a fork works; turned off while a stopped fork is still watched, nothing starts Codex and the fork is kept", { timeout: 30_000 }, async () => {
    const { d, id } = await start(hangs, { codex: "switch", settings: { codex: { enabled: true } }, env: { FAKE_CODEX_FORK_START_MS: "20000" }, call: script(callFork({ answer: { status: "stopped", text: "" } })) });
    const off = () => d.request({ type: "settings.set", patch: { codex: { enabled: false } } });
    const { threadId: fork } = await forkTurn(d);
    await until(() => !!card(d, id));
    expect(await off()).toMatchObject({ type: "error", code: "codex_busy" });
    await stop(d, id);
    await d.idle(id);
    expect(forFork(d, fork)).toEqual(["turn/start"]);
    expect(await off()).toMatchObject({ type: "reply" });
    await until(() => d.servers().every((pid) => !alive(pid)));
    const calls = d.log().length;
    // Longer than the watcher waits between two interrupts.
    await new Promise((r) => setTimeout(r, 3_500));
    expect(d.log()).toHaveLength(calls);
    expect(JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"))[id].codexForks).toMatchObject({ [fork]: { callId: "f1" } });
    expect(threads(d).map((t) => t.id).sort()).toEqual([id, fork].sort());
    await d.request({ type: "settings.set", patch: { codex: { enabled: true } } });
    expect(await del(d, id)).toMatchObject({ type: "reply" });
    expect(threads(d)).toEqual([]);
  });

  it("a fork that is called after another daemon turned Codex off says that it is off", async () => {
    const { d, id } = await start(works, { codex: "switch", settings: { codex: { enabled: true } }, mode: "plan" });
    const ask = () => d.parts(id).find((p) => p.type === "permission_request" && p.toolUseId === "f1");
    await until(() => !!ask());
    // Its settings file is shared: this daemon gets no `settings.set`.
    d.appSettings.set({ codex: { enabled: false } });
    await d.respond(ask(), "allow");
    await until(() => !!answer(d));
    expect(answer(d)).toEqual({ success: false, text: "Codex is turned off in Settings › Engines." });
    expect(d.sent("thread/fork")).toEqual([]);
  });

  it("a subagent that the fork left running is stopped with it", async () => {
    const fork = script([note("item/completed", { item: { type: "subAgentActivity", id: "spawn", kind: "started", agentThreadId: CHILD, agentPath: "/root/reader", startedAtMs: 1 } }), note("turn/started", { threadId: CHILD, turn: { id: "ct", rootTurnId: TURN } }), say("Two notes."), ended("completed", TURN),
      { client: true, method: "turn/interrupt", params: { threadId: CHILD } }, ended("interrupted", "ct", CHILD)], { open: true });
    const { d, id } = await start(fork);
    await d.idle(id);
    expect(answer(d)).toMatchObject({ status: "done", text: "Two notes." });
    expect(stopsOf(d, CHILD)).toBe(1);
    expect(d.parts(id).find((p) => p.id === "spawn")).toMatchObject({ status: "stopped", parentId: "f1" });
  });

  it("a subagent that ends in the fork is no work of the session, and Codex starts no turn of the fork for it", async () => {
    const fork = script([note("item/completed", { item: { type: "subAgentActivity", id: "spawn", kind: "started", agentThreadId: CHILD, agentPath: "/root/reader", startedAtMs: 1 } }), note("turn/started", { threadId: CHILD, turn: { id: "ct", rootTurnId: TURN } }), ended("completed", "ct", CHILD),
      note("item/started", { item: { type: "subAgentActivity", id: "done", kind: "completed", agentThreadId: CHILD } }), say("Two notes.")]);
    const { d, id } = await start(fork);
    await d.idle(id);
    // A subagent of the session would hold it at work until its result is reported.
    expect(d.events(id).filter((p) => p.type === "session_state").map((p) => (p.working ? "working" : p.state)).slice(-2)).toEqual(["running", "idle"]);
    expect(d.sent("thread/start")[0].config).toMatchObject({ "features.wake_on_agent_messages": true });
    expect(d.sent("thread/fork")[0].config).toMatchObject({ "features.wake_on_agent_messages": false });
  });

  it("a fork whose turn Codex refuses says why and leaves no thread", async () => {
    const { d, id } = await start(script([], { method: "thread/compact/start" }), { call: script(callFork({ success: false })) });
    await d.idle(id);
    expect(answer(d)).toMatchObject({ success: false, text: expect.stringContaining("the script has no turn/start") });
    expect(card(d, id).status).toBe("error");
    await until(() => !attached(d));
    expect(JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"))[id]?.codexForks ?? {}).toEqual({});
  });

  it("a crash of Codex ends the fork; its card is closed", async () => {
    const { d, id } = await start(hangs);
    await until(() => d.parts(id).some((p) => p.parentId === "f1"));
    process.kill(d.servers()[0]!, "SIGKILL");
    await d.idle(id);
    expect(["stopped", "error"]).toContain(card(d, id).status);
  });
});

describe("the login of Codex and a Fork run", () => {
  const REFUSED = { message: `unexpected status 401: Incorrect API key provided: ${KEY}`, codexErrorInfo: { responseStreamConnectionFailed: { httpStatusCode: 401 } } };

  it("a 401 names Settings and no credential, also after a restart", async () => {
    const { d: live, id } = await start(script([], { failed: REFUSED }), { env: OPENAI, call: script(callFork({ success: false })) });
    await live.idle(id);
    expect(result(live, id)).toMatchObject({ isError: true, output: expect.stringContaining("Settings › Engines › Codex") });
    expect(answer(live)).toMatchObject({ success: false, text: expect.stringContaining("Settings › Engines › Codex") });
    const d = await again(live, id, undefined, { env: OPENAI });
    expect(result(d, id)).toMatchObject({ isError: true, output: expect.stringContaining("Settings › Engines › Codex") });
    for (const x of [live, d]) expect(JSON.stringify([x.inbox, x.answers()])).not.toContain(KEY);
  });

  it("another error of the fork is redacted, live and after a restart", async () => {
    const { d: live, id } = await start(script([], { failed: { message: `bad key ${KEY}`, codexErrorInfo: "other" } }), { call: script(callFork({ success: false })) });
    await live.idle(id);
    const d = await again(live, id);
    for (const x of [live, d]) {
      expect(result(x, id)).toMatchObject({ isError: true, output: expect.stringContaining("bad key [redacted]") });
      expect(JSON.stringify([x.inbox, x.answers()])).not.toContain(KEY);
    }
  });

  it("the error of a fork that did not run is redacted as Codex stored it, live and after a restart", async () => {
    const stored = { ...callFork({ success: false }).at(-2)! } as any;
    stored.params = { item: { ...stored.params.item, contentItems: [{ type: "inputText", text: `Codex refused the request: bad key ${KEY}` }] } };
    const { d: live, id } = await start(script([], { method: "thread/compact/start" }), { call: script([...toolCall("claude_ui", "fork", args, "f1").slice(0, 1), stored, say("parent goes on")]) });
    await live.idle(id);
    const d = await again(live, id);
    for (const x of [live, d]) {
      expect(result(x, id)).toMatchObject({ isError: true, output: "Codex refused the request: bad key [redacted]" });
      expect(JSON.stringify(x.inbox)).not.toContain(KEY);
    }
  });

  it("signed out while the turn runs: no fork is made, and the text names Settings", async () => {
    const left = [note("account/updated", { authMode: null, planType: null }), { method: "item/commandExecution/requestApproval", params: { itemId: "c0", command: "/bin/zsh -lc 'ls'" } }];
    const { d, id } = await start(works, { env: OPENAI, call: script([...left, ...callFork({ success: false })]) });
    await d.respond(await d.card(id), "deny");
    await d.idle(id);
    expect(answer(d)).toMatchObject({ success: false, text: expect.stringContaining("Sign in in Settings › Engines › Codex") });
    expect(d.sent("thread/fork")).toEqual([]);
  });
});

describe("delete of a Codex session with Fork runs", () => {
  const ran = async () => {
    const { d, id } = await start(works);
    await d.idle(id);
    return { d, id, fork: attached(d).id as string };
  };

  it("deletes them with it, also after a restart", async () => {
    const { d: live, id } = await ran();
    const d = await again(live, id);
    expect(await del(d, id)).toMatchObject({ type: "reply" });
    expect(threads(d)).toEqual([]);
  });

  it.each([
    ["attached a thread to it", (rows: any[], id: string) => void rows.push({ id: `${id.slice(0, -1)}0`, cwd: "/x", updatedAt: 1, attachedToThreadId: id, turns: [] })],
    ["used the fork", (rows: any[]) => void rows.find((t) => t.attachedToThreadId).turns.push({ id: "cli", status: "completed", items: [] })],
    ["attached a thread to the fork", (rows: any[], id: string) => void rows.push({ id: `${id.slice(0, -1)}0`, cwd: "/x", updatedAt: 1, attachedToThreadId: rows.find((t) => t.attachedToThreadId).id, turns: [] })],
  ])("is refused when another Codex %s, and nothing is deleted", async (_, other) => {
    const { d, id } = await ran();
    change(d, (rows) => other(rows, id));
    const before = threads(d).map((t) => t.id);
    expect(await del(d, id)).toMatchObject({ type: "error", message: expect.stringMatching(/no proof.*Archive/) });
    expect(threads(d).map((t) => t.id)).toEqual(before);
  });

  it.each([["goes", false], ["stays when another Codex used it", true]])("the session is gone from Codex and its fork is not: after the next list the fork %s", async (_, used) => {
    const { d: live, id } = await start(works);
    await live.idle(id);
    live.close();
    change(live, (rows) => {
      rows.splice(rows.findIndex((t) => t.id === id), 1);
      if (used) rows[0].turns.push({ id: "cli", status: "completed", items: [] });
    });
    const d = await boot({ root: live.root, script: "plain" });
    await d.list();
    await until(() => !JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"))[id]);
    expect(threads(d)).toHaveLength(used ? 1 : 0);
    expect((await d.list()).sessions).toEqual([]);
  });

  it("is refused while another Codex has the session open, and the forks stay", async () => {
    const { d: live, id } = await ran();
    const d = await again(live, id, (rows) => void (rows.find((t) => t.id === id).locked = true));
    expect(await del(d, id)).toMatchObject({ type: "error" });
    expect(threads(d)).toHaveLength(2);
  });
});
