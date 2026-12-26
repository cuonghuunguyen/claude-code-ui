// @module-tag user-visible
// @module-tag slow
// Aside and Fork of a Codex session (docs/spec.md "Codex engine"): a real daemon and the fake `codex` binary (fixtures/codex/fake-codex-bin.mjs).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ORCHESTRATION_NOTICE } from "@claude-ui/protocol";
import { boot, script, THREAD, TURN, toolCall, until } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const CHILD = "00000000-0000-7000-8000-0000000000c1";
const CHILD_TURN = "00000000-0000-7000-8000-0000000000c2";
const READ_ONLY = { approvalPolicy: "on-request", sandboxPolicy: { type: "readOnly", networkAccess: false } };
const NOT_KEPT = "This tool is turned off or unknown in this session.";
const note = (method: string, params: object) => ({ notify: true as const, method, params });
const ask = { method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "/bin/zsh -lc 'touch a'" } };
const spawned = note("item/completed", { item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", status: "completed", senderThreadId: THREAD, receiverThreadIds: [CHILD] } });
const childTurn = [note("turn/started", { threadId: CHILD, turn: { id: CHILD_TURN } }), note("turn/completed", { threadId: CHILD, turn: { id: CHILD_TURN, status: "completed", items: [], error: null } })];

const ends = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "turn_result" || p.type === "turn_interrupted").length;
async function run(d: Daemon, id: string, ...texts: string[]) {
  for (const text of texts) {
    const n = ends(d, id);
    await d.prompt(id, text);
    await until(() => ends(d, id) > n && d.state(id) === "idle");
  }
  return d.parts(id).filter((p) => p.type === "user_text").map((p) => p.id as string);
}
const threads = (d: Daemon): any[] => JSON.parse(readFileSync(join(d.root, "threads.json"), "utf8"));
const ids = (d: Daemon) => threads(d).map((t) => t.id);
/** What another Codex does. */
const change = (d: Daemon, fn: (rows: any[]) => void) => {
  const rows = threads(d);
  fn(rows);
  writeFileSync(join(d.root, "threads.json"), JSON.stringify(rows));
};
/** A fork made by the Codex CLI. */
const cliFork = (d: Daemon, of: string, extra: object = {}) => {
  const hex = Date.now().toString(16).padStart(12, "0");
  const id = `${hex.slice(0, 8)}-${hex.slice(8)}-7fff-8000-000000000001`;
  change(d, (rows) => rows.push({ id, cwd: d.project, source: "cli", preview: "one", updatedAt: 1, forkedFromId: of, turns: rows.find((t) => t.id === of).turns.map((t: object) => ({ of, ...t })), ...extra }));
  return id;
};
const links = (d: Daemon) => JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"));
const subscribe = (d: Daemon, sessionId: string) => d.request({ type: "session.subscribe", sessionId, sinceSeq: 0 });
/** Opens an Aside and waits for its first turn; `card`: it waits for one. */
async function aside(d: Daemon, sessionId: string, text = "why?") {
  const r = await d.request({ type: "aside.open", sessionId, text });
  expect(r).toMatchObject({ type: "reply" });
  const id = r.result.session.id as string;
  await subscribe(d, id);
  await until(() => d.state(id) === "idle" && ends(d, id) > 0);
  return id;
}
const fork = (d: Daemon, sessionId: string, messageId?: string) => d.request({ type: "session.fork", sessionId, ...(messageId && { messageId }) });
const setMode = (d: Daemon, sessionId: string, mode: string) => d.request({ type: "session.setPermissionMode", sessionId, mode });
const del = (d: Daemon, sessionId: string) => d.request({ type: "session.delete", sessionId });
const listed = async (d: Daemon) => (await d.list()).sessions.filter((s) => s.engine === "codex").map((s) => s.id);
const turnsOf = (d: Daemon, id: string) => d.sent("turn/start").filter((p) => p.threadId === id);
const heirOf = async (d: Daemon, id: string) => {
  await d.prompt(id, "/clear");
  await until(() => d.parts(id).some((p) => p.type === "session_cleared"));
  return d.parts(id).find((p) => p.type === "session_cleared").sessionId as string;
};
const answers = (d: Daemon) => d.answers().map((a) => a.contentItems?.[0].text ?? a.decision);

describe("Codex aside", () => {
  it("is a read-only fork that asks nothing and has no tools of claude-ui; it shows Don't ask, and a picked mode ends that", async () => {
    const tools = [...toolCall("orchestration", "worker_list", {}, "t1"), ...toolCall("claude_ui", "terminal_list", {}, "t2")];
    const d = await boot({ allowBypass: true, settings: { orchestration: { enabled: true } }, script: ["plain", script([ask, ...tools]), script([ask])].join() });
    const id = await d.session("bypassPermissions");
    await run(d, id, "one");
    const a = await aside(d, id);
    expect(d.sent("thread/fork")).toEqual([{ threadId: id, cwd: d.project, excludeTurns: true, sandbox: "read-only", approvalPolicy: "on-request", approvalsReviewer: "user", config: d.sent("thread/start")[0].config }]);
    expect(d.sent("thread/name/set")).toEqual([{ threadId: a, name: "why?" }]);
    expect(turnsOf(d, a)).toEqual([expect.objectContaining({ ...READ_ONLY, input: [{ type: "text", text: "why?" }] })]);
    expect(answers(d)).toEqual(["decline", NOT_KEPT, NOT_KEPT]);
    expect(d.parts(a).filter((p) => p.type === "permission_request")).toEqual([]);
    expect(d.parts(a).find((p) => p.type === "tool_call" && p.id === "c1") ?? d.parts(a).find((p) => p.type === "notice")).toBeTruthy();
    expect(await d.request({ type: "session.bash", sessionId: a, command: "touch b" })).toMatchObject({ type: "error", message: "This aside is read-only. Choose another permission mode to run commands." });
    expect(d.sent("thread/shellCommand")).toEqual([]);
    expect(await listed(d)).toEqual([id]);
    // What the picker shows: every other mode is a change.
    expect((await subscribe(d, a)).result.session).toMatchObject({ permissionMode: "dontAsk" });
    expect(await setMode(d, a, "default")).toMatchObject({ type: "reply" });
    await d.prompt(a, "now do it");
    await d.respond(await d.card(a), "allow");
    await until(() => ends(d, a) === 2);
    expect(turnsOf(d, a)[1]).toMatchObject({ approvalPolicy: "untrusted", sandboxPolicy: { type: "workspaceWrite" } });
  });

  it("a mode picked while its turn runs holds from the next turn; the running one still changes nothing", async () => {
    const late = { method: "item/fileChange/requestApproval", params: { itemId: "f1" } };
    const file = note("item/started", { item: { type: "fileChange", id: "f1", status: "inProgress", changes: [{ path: "/p/a", kind: { type: "add" }, diff: "x\n" }] } });
    const d = await boot({ script: ["plain", script([{ client: true, method: "turn/interrupt", params: {} }, file, late], { open: true }), "plain"].join() });
    const id = await d.session();
    await run(d, id, "one");
    const a = (await d.request({ type: "aside.open", sessionId: id, text: "why?" })).result.session.id as string;
    await subscribe(d, a);
    await until(() => turnsOf(d, a).length === 1);
    const told = () => d.parts(a).filter((p) => p.type === "notice" && /mode/.test(p.text)).map((p) => p.text);
    await setMode(d, a, "default");
    expect(told()).toHaveLength(1);
    await setMode(d, a, "acceptEdits");
    expect(told().at(-1)).toContain("applies from the next turn");
    await d.prompt(a, "and now");
    await new Promise((r) => setTimeout(r, 200));
    // Wider than the turn: it joins, with the rules of the turn.
    expect(d.sent("turn/steer")).toHaveLength(1);
    await d.request({ type: "session.interrupt", sessionId: a });
    await until(() => d.answers().length === 1);
    expect(answers(d)).toEqual(["decline"]);
  });

  it("kept, it is a session like any other: listed, also after a restart, with the tools; read-only until a mode is picked", async () => {
    const settings = { orchestration: { enabled: true } };
    const d = await boot({ settings, script: "plain,plain" });
    const id = await d.session();
    await run(d, id, "one");
    const a = await aside(d, id);
    expect(await d.request({ type: "aside.keep", sessionId: a })).toMatchObject({ type: "reply" });
    expect((await listed(d)).sort()).toEqual([id, a].sort());
    d.close();
    const next = await boot({ root: d.root, settings, script: script(toolCall("orchestration", "worker_list", {}, "t1")) });
    for (let i = 0; i < 100 && !(await listed(next)).includes(a); i++) await new Promise((r) => setTimeout(r, 50));
    expect((await next.list()).sessions.find((s) => s.id === a)).toMatchObject({ title: "why?", permissionMode: "dontAsk" });
    await subscribe(next, a);
    await run(next, a, "go on");
    expect(turnsOf(next, a).at(-1)).toMatchObject(READ_ONLY);
    expect(next.answers()).toMatchObject([{ success: true }]);
    await setMode(next, a, "default");
    await run(next, a, "and now");
    expect(turnsOf(next, a).at(-1)).toMatchObject({ approvalPolicy: "untrusted", sandboxPolicy: { type: "workspaceWrite" } });
    // Now it is a fork that holds its owner.
    expect((await del(next, id)).message).toContain('"why?" was forked from it');
    // It holds nothing of the aside: a later fork of the owner does not either.
    await subscribe(next, id);
    expect(await fork(next, id)).toMatchObject({ type: "reply" });
    expect(await del(next, a)).toMatchObject({ type: "reply" });
  });

  it("closed, its fork is deleted; one that was open at a restart too, once Codex runs again", async () => {
    const d = await boot({ script: "plain,plain,plain" });
    const id = await d.session();
    await run(d, id, "one");
    const [first, second] = [await aside(d, id), await aside(d, id, "and?")];
    expect(await d.request({ type: "aside.close", sessionId: first })).toMatchObject({ type: "reply" });
    expect(ids(d)).toEqual([id, second]);
    d.close();
    await until(() => d.servers().length === 1);
    // It comes up on the port of the link.
    const next = await boot({ root: d.root });
    const { port } = next;
    writeFileSync(join(d.root, "sessions.json"), JSON.stringify({ ...links(d), [second]: { ...links(d)[second], port } }));
    next.close();
    const again = await boot({ root: d.root, port });
    await new Promise((r) => setTimeout(r, 300));
    expect(again.servers()).toHaveLength(1);
    await again.list();
    await until(() => ids(d).length === 1);
    expect(ids(d)).toEqual([id]);
    await until(() => !links(d)[second]);
  });

  it("left open, it stays an aside when a daemon without Codex runs in between", async () => {
    const d = await boot({ script: "plain,plain" });
    const id = await d.session();
    await run(d, id, "one");
    const a = await aside(d, id);
    d.close();
    await until(() => d.servers().length === 1);
    const off = await boot({ root: d.root, codex: false });
    await off.list();
    // The cleanup of the start probes the port of the link first.
    await new Promise((r) => setTimeout(r, 500));
    off.close();
    expect(links(d)[a]).toMatchObject({ ownerId: id });
    const next = await boot({ root: d.root });
    for (let i = 0; i < 100 && !(await listed(next)).length; i++) await new Promise((r) => setTimeout(r, 50));
    expect(await listed(next)).toEqual([id]);
    await until(() => ids(d).length === 1 && !links(d)[a]);
  });

  it("left open, it stays an aside while Codex is switched off, also over a restart, and goes when Codex runs again; no fork or aside is made meanwhile", async () => {
    const flip = (x: Daemon, enabled: boolean) => x.request({ type: "settings.set", patch: { codex: { enabled } } });
    const d = await boot({ codex: "switch", settings: { codex: { enabled: true } }, script: "plain,plain" });
    const id = await d.session();
    await run(d, id, "one");
    const a = await aside(d, id);
    expect(await flip(d, false)).toMatchObject({ type: "reply" });
    const message = "Codex is turned off in Settings › Engines.";
    expect(await fork(d, id)).toMatchObject({ type: "error", message });
    expect(await d.request({ type: "aside.open", sessionId: id, text: "and?" })).toMatchObject({ type: "error", message });
    for (const type of ["aside.close", "aside.keep"]) expect(await d.request({ type, sessionId: a })).toMatchObject({ type: "error", message });
    expect(ids(d).sort()).toEqual([id, a].sort());
    d.close();
    const next = await boot({ root: d.root, codex: "switch" });
    await next.list();
    // The cleanup of the start probes the port of the link first.
    await new Promise((r) => setTimeout(r, 500));
    expect(links(d)[a]).toMatchObject({ ownerId: id });
    expect(ids(d).sort()).toEqual([id, a].sort());
    await flip(next, true);
    for (let i = 0; i < 100 && !(await listed(next)).length; i++) await new Promise((r) => setTimeout(r, 50));
    expect(await listed(next)).toEqual([id]);
    await until(() => ids(d).length === 1 && !links(d)[a]);
  });

  it("kept while its owner is deleted, it stays, and so does the owner, still open", async () => {
    const d = await boot({ script: "plain,plain,plain,plain" });
    const id = await d.session();
    await run(d, id, "one");
    const first = await aside(d, id);
    const second = await aside(d, id, "and?");
    const deleted = del(d, id);
    await until(() => d.sent("thread/delete").length === 1);
    expect(await d.request({ type: "aside.keep", sessionId: first })).toMatchObject({ code: "not_an_aside" });
    expect(await d.request({ type: "aside.keep", sessionId: second })).toMatchObject({ type: "reply" });
    expect(await deleted).toMatchObject({ code: "delete_failed", message: expect.stringContaining('"and?" was forked from it') });
    expect(ids(d)).toEqual([id, second]);
    expect(d.sent("thread/delete")).toEqual([{ threadId: first }]);
    await run(d, id, "two");
  });

  it("a rewind and a /clear of its owner leave it; deleting the owner deletes it", async () => {
    const d = await boot({ script: "plain,plain,plain,plain" });
    const id = await d.session();
    const [, second] = await run(d, id, "one", "two");
    const a = await aside(d, id);
    expect(await d.request({ type: "session.rewind", sessionId: id, userMessageId: second, mode: "conversation" })).toMatchObject({ type: "reply" });
    const heir = await heirOf(d, id);
    await run(d, a, "go on");
    expect(turnsOf(d, a)[1]).toMatchObject(READ_ONLY);
    expect(threads(d).find((t) => t.id === a).turns).toHaveLength(4);
    expect(await del(d, id)).toMatchObject({ type: "reply" });
    expect(ids(d)).toEqual([]);
    expect(links(d)[a]).toBeUndefined();
    expect(await listed(d)).toEqual([heir]);
    expect(d.inbox).toContainEqual({ type: "sessions.changed", deleted: a });
  });

  it("needs a finished turn, and one that fails leaves no thread", async () => {
    const d = await boot({ script: script([ask]), env: { FAKE_CODEX_FAIL_ON: "thread/name/set" } });
    const id = await d.session();
    const open = () => d.request({ type: "aside.open", sessionId: id, text: "why?" });
    expect(await open()).toMatchObject({ code: "aside_unavailable", message: "An aside needs a message in this session first" });
    await d.prompt(id);
    const card = await d.card(id);
    expect(await open()).toMatchObject({ code: "aside_unavailable" });
    await d.respond(card, "deny");
    await d.idle(id);
    expect(await open()).toMatchObject({ code: "aside_failed", message: expect.stringContaining("failed") });
    expect(ids(d)).toEqual([id]);
    expect(links(d)[id]?.ownerId).toBeUndefined();
  });
});

it("while Codex is signed out an aside and its prompts are refused with the reason, and the first one leaves no thread; a fork is made, its prompt is refused", { tags: ["regression"] }, async () => {
  const d = await boot({ env: { FAKE_CODEX_PROVIDER: "openai", FAKE_CODEX_LOGINS: "[{}]", FAKE_CODEX_ACCOUNT: JSON.stringify({ account: { type: "apiKey" }, requiresOpenaiAuth: true }) } });
  const id = await d.session();
  await run(d, id, "one");
  const open = await aside(d, id);
  expect(await d.request({ type: "codex.logout" })).toMatchObject({ type: "reply" });
  const [before, saved, sent] = [ids(d), links(d), d.sent("turn/start").length];
  const message = "Codex is not signed in. Sign in in Settings › Engines › Codex.";
  expect(await d.request({ type: "aside.open", sessionId: id, text: "why?" })).toMatchObject({ code: "aside_failed", message });
  expect(ids(d)).toEqual(before);
  expect(links(d)).toEqual(saved);
  expect(await d.request({ type: "session.prompt", sessionId: open, text: "and?" })).toMatchObject({ code: "codex_signed_out", message });
  const f = (await fork(d, id)).result.session.id as string;
  expect(await listed(d)).toContain(f);
  expect(await d.request({ type: "session.prompt", sessionId: f, text: "go" })).toMatchObject({ code: "codex_signed_out", message });
  expect(d.sent("turn/start")).toHaveLength(sent);
  await d.request({ type: "codex.login", method: "apiKey", key: "mock-key-1234" });
  await aside(d, id);
  await subscribe(d, f);
  await run(d, f, "go");
});

describe("Codex fork", () => {
  it("holds the turns before a prompt, or all; while a turn runs all but that one, which goes on", async () => {
    const d = await boot({ script: ["plain", "plain", script([ask])].join() });
    const id = await d.session("acceptEdits");
    const [first, second] = await run(d, id, "one", "two");
    const texts = (sid: string) => threads(d).find((t) => t.id === sid).turns.map((t: any) => t.items[0].content[0].text);
    const at = (await fork(d, id, second)).result.session;
    expect(at).toMatchObject({ permissionMode: "acceptEdits", engine: "codex" });
    expect(texts(at.id)).toEqual(["one"]);
    await d.list();
    await until(() => d.inbox.some((m) => m.type === "sessions.changed"));
    expect((await d.list()).sessions.find((s) => s.id === at.id)).toMatchObject({ title: "one (fork)" });
    await d.prompt(id, "three");
    const card = await d.card(id);
    const whole = (await fork(d, id)).result.session.id;
    expect(texts(whole)).toEqual(["one", "two"]);
    await d.respond(card, "deny");
    await until(() => ends(d, id) === 3);
    expect(texts((await fork(d, id, first)).result.session.id)).toEqual([]);
    expect(texts(id)).toEqual(["one", "two", "three"]);
  });

  it("says why a message is no fork point", async () => {
    const joined = note("item/completed", { item: { type: "userMessage", id: "u2", clientId: "joined", content: [{ type: "text", text: "also" }] } });
    const d = await boot({ script: script([joined]) });
    const id = await d.session();
    expect(await fork(d, id)).toMatchObject({ code: "fork_unavailable", message: "The session has no messages to fork yet" });
    await run(d, id, "one");
    expect(await fork(d, id, "joined")).toMatchObject({ code: "fork_unavailable", message: expect.stringContaining("joined a running turn") });
    expect(await fork(d, id, "unknown")).toMatchObject({ code: "fork_unavailable", message: expect.stringContaining("never read") });
    expect(d.sent("thread/fork")).toEqual([]);
  });

  it("does not coordinate the workers of its source: it sees none, reaches none, and their events wake the source", async () => {
    const start = toolCall("orchestration", "worker_start", { name: "w1", engine: "claude", cwd: "/work/proj", prompt: "go" }, "t1");
    const tries = [...toolCall("orchestration", "worker_list", {}, "t3"), ...toolCall("orchestration", "worker_send", { worker: "w1", prompt: "hi" }, "t4")];
    const d = await boot({ allowBypass: true, settings: { orchestration: { enabled: true } }, script: [script([...start, ...toolCall("orchestration", "worker_wait", {}, "t2")]), script(tries), script([])].join() });
    execFileSync("git", ["init", "-q", d.project]);
    const id = await d.session("bypassPermissions");
    await run(d, id, "one");
    const f = (await fork(d, id)).result.session.id as string;
    await subscribe(d, f);
    await run(d, f, "two");
    const [, , list, send] = d.answers();
    expect(list.success).toBe(true);
    expect(answers(d)[2]).not.toContain("w1");
    expect(send.success).toBe(false);
    const w1 = (await d.list()).sessions.find((s) => s.workerName === "w1");
    expect(w1.coordinatorId).toBe(id);
    await d.prompt(w1.id, "more");
    await until(() => turnsOf(d, id).length >= 2);
    expect(turnsOf(d, id)[1].input[0].text).toContain(ORCHESTRATION_NOTICE);
    expect(turnsOf(d, f)).toHaveLength(1);
    await until(() => d.state(id) === "idle");
    await d.prompt(id, "/clear");
    const cleared = () => d.events(id).find((p) => p.type === "session_cleared");
    await until(() => !!cleared());
    expect((await d.list()).sessions.find((s) => s.workerName === "w1").coordinatorId).toBe(cleared()!.sessionId);
  });
});

describe("a fork or an aside of a session with a subagent", () => {
  const said = note("item/completed", { threadId: CHILD, item: { type: "agentMessage", id: "step", text: "deep" } });
  const runs = script([spawned, childTurn[0]!, said, note("turn/completed", { turn: { id: TURN, status: "completed", items: [], error: null } })], { open: true });

  it("shows the card and its steps, stops nothing in the source, and its delete keeps the subagent", async () => {
    const d = await boot({ script: `${runs},plain,plain` });
    const id = await d.session();
    await run(d, id, "one");
    const running = () => d.parts(id).find((p) => p.type === "subagent").status;
    expect(running()).toBe("running");
    const a = await aside(d, id);
    const f = (await fork(d, id)).result.session.id as string;
    await subscribe(d, f);
    for (const sid of [a, f]) {
      const parts = d.parts(sid);
      expect(parts.filter((p) => p.type === "subagent" || p.id === "step").map((p) => [p.type, p.parentId])).toEqual([["subagent", undefined], ["assistant_text", "spawn"]]);
      expect(parts.find((p) => p.type === "subagent").status).not.toBe("running");
      expect(await d.request({ type: "session.stopSubagent", sessionId: sid, subagentId: "spawn" })).toMatchObject({ type: "error" });
      await d.request({ type: "session.interrupt", sessionId: sid });
      // A mode change deletes subagents of a wider mode: never one of the source.
      await setMode(d, sid, "plan");
    }
    await run(d, f, "in the fork");
    expect(await d.request({ type: "aside.close", sessionId: a })).toMatchObject({ type: "reply" });
    expect((await del(d, id)).message).toContain("was forked from it");
    expect(running()).toBe("running");
    expect(await del(d, f)).toMatchObject({ type: "reply" });
    expect(running()).toBe("running");
    expect(ids(d)).toEqual([id, CHILD]);
    expect(d.sent("turn/interrupt")).toEqual([]);
    expect(await del(d, id)).toMatchObject({ type: "reply" });
    expect(d.sent("turn/interrupt")).toMatchObject([{ threadId: CHILD }]);
    expect(ids(d)).toEqual([]);
  });
});

describe("Codex keeps the source of a fork", () => {
  it("delete names the fork, also one of the CLI, and changes nothing; an open aside stays; without the fork both go", async () => {
    const d = await boot({ script: "plain,plain,plain" });
    const id = await d.session();
    await run(d, id, "one");
    const a = await aside(d, id);
    const f = (await fork(d, id)).result.session.id as string;
    expect(await del(d, id)).toMatchObject({ code: "delete_failed", message: 'Codex cannot delete this session: "one (fork)" was forked from it and needs its history. Delete the fork first, or archive this session.' });
    const cli = cliFork(d, id, { name: "Mine" });
    expect((await del(d, id)).message).toMatch(/"(Mine|one \(fork\))" and 1 more session were forked from it and need its history\. Delete the forks first/);
    expect(d.sent("thread/delete")).toEqual([]);
    expect(await d.request({ type: "session.archive", sessionId: cli, archived: true })).toMatchObject({ type: "reply" });
    expect((await del(d, id)).message).toContain("and 1 more session were forked");
    // Still open, like before.
    await run(d, id, "two");
    expect(ids(d)).toEqual([id, a, f, cli]);
    expect(await d.request({ type: "session.archive", sessionId: id, archived: true })).toMatchObject({ type: "reply" });
    expect(await del(d, f)).toMatchObject({ type: "reply" });
    change(d, (rows) => rows.splice(rows.findIndex((t) => t.id === cli), 1));
    expect(await del(d, id)).toMatchObject({ type: "reply" });
    expect(ids(d)).toEqual([]);
  });

  it("a fork that took all of another fork holds it, one that took a part does not; nor does an empty one hold its source", async () => {
    const d = await boot({ script: "plain,plain,plain,plain" });
    const id = await d.session();
    const [first, second] = await run(d, id, "one", "two");
    const forked = async (of: string, before?: string) => {
      const sid = (await fork(d, of, before)).result.session.id as string;
      await subscribe(d, sid);
      return sid;
    };
    const a = await forked(id);
    const all = await forked(a);
    expect((await del(d, a)).message).toContain('"one (fork) (fork)" was forked from it');
    expect(await del(d, all)).toMatchObject({ type: "reply" });
    const part = await forked(a, second);
    expect(await del(d, a)).toMatchObject({ type: "reply" });
    expect((await del(d, id)).message).toContain("was forked from it");
    // Nothing shows the fork once its source has none of its turns.
    expect(await d.request({ type: "session.rewind", sessionId: id, userMessageId: first, mode: "conversation" })).toMatchObject({ type: "reply" });
    expect((await del(d, id)).message).toBe("Codex cannot delete this session: another session was forked from it and needs its history. Archive this session instead.");
    expect(await del(d, part)).toMatchObject({ type: "reply" });
    await subscribe(d, id);
    const [again] = (await run(d, id, "again")).slice(-1);
    const empty = await forked(id, again);
    await run(d, empty, "own");
    expect(await del(d, id)).toMatchObject({ type: "reply" });
    expect(ids(d)).toEqual([empty]);
  });

  it("finds a fork whose own source is gone, and one of a subagent", async () => {
    const d = await boot({ script: ["plain", script([spawned, ...childTurn])].join() });
    const id = await d.session();
    await run(d, id, "one");
    // A fork of a fork that was deleted.
    const mine = cliFork(d, id, { forkedFromId: "gone", name: "Mine" });
    expect((await del(d, id)).message).toContain('"Mine" was forked from it');
    change(d, (rows) => rows.splice(rows.findIndex((t) => t.id === mine), 1));
    await run(d, id, "two");
    const sub = cliFork(d, CHILD, { name: "Of the subagent" });
    expect((await del(d, id)).message).toContain('"Of the subagent" was forked from a subagent of it');
    expect(ids(d)).toEqual([id, CHILD, sub]);
  });

  it("a wider subagent with a fork is not deleted before a stricter turn: it stays, with a notice, and so does the fork", async () => {
    const d = await boot({ allowBypass: true, script: [script([spawned, ...childTurn]), "plain"].join() });
    const id = await d.session("bypassPermissions");
    await run(d, id, "one");
    const cli = cliFork(d, CHILD);
    await setMode(d, id, "default");
    await run(d, id, "two");
    expect(ids(d)).toEqual([id, CHILD, cli]);
    expect(d.parts(id).filter((p) => p.type === "notice").map((p) => p.text)).toContain("Could not delete a subagent in Codex that ran, or may have run, with a wider permission mode; it is interrupted if it runs again: another session was forked from it and needs its history");
  });
});
