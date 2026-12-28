// @module-tag user-visible
// @module-tag slow
// The stored sessions of Codex (docs/spec.md "Codex engine"): listed, opened after a restart, renamed, archived, deleted, and what they may do then.
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCodexEngine } from "../src/codex-engine.ts";
import { Session } from "../src/session.ts";
import { alive, boot, script, THREAD, toolCall, until } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const id7 = (n: number) => `01a2ae61-37c6-7953-82d1-${String(n).padStart(12, "0")}`;
const CLI = id7(1);
const CHILD = id7(2);
const say = (n: number, text: string) => ({ id: id7(n), status: "completed", completedAt: 1, items: [{ type: "userMessage", id: id7(n + 1), clientId: null, content: [{ type: "text", text: `ask ${text}` }] }, { type: "agentMessage", id: id7(n + 2), text }] });
const threads = (d: Daemon): any[] => JSON.parse(readFileSync(join(d.root, "threads.json"), "utf8"));
const write = (d: Daemon, rows: object[]) => writeFileSync(join(d.root, "threads.json"), JSON.stringify([...new Map((rows as { id: string }[]).map((r) => [r.id, r])).values()]));
const cliThread = (d: Daemon, extra: object = {}) => ({ id: CLI, cwd: d.project, source: "cli", modelProvider: "other", preview: "\n made in the CLI\nmore", updatedAt: 5, turns: [say(10, "one")], ...extra });
const child = (d: Daemon, parent = CLI) => ({ id: CHILD, cwd: d.project, parentThreadId: parent, modelProvider: "other", preview: "sub", updatedAt: 1, turns: [] });
/** A daemon that uses Codex, with the threads `rows` stored by another Codex. */
const withThreads = async (rows: (d: Daemon) => object[], o: Parameters<typeof boot>[0] = {}) => {
  const d = await boot(o);
  d.appSettings.set({ sessions: { engine: "codex" } });
  write(d, rows(d));
  return d;
};
const row = async (d: Daemon, id: string) => (await d.list()).sessions.find((s) => s.id === id);
/** The first list of a daemon does not wait for Codex. */
const listed = async (d: Daemon, id: string) => {
  for (let i = 0; i < 100 && !(await row(d, id)); i++) await new Promise((r) => setTimeout(r, 50));
  return row(d, id);
};
const open = (d: Daemon, sessionId: string) => d.request({ type: "session.subscribe", sessionId, sinceSeq: 0 });
const texts = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "user_text" || p.type === "assistant_text").map((p) => p.text);
const methods = (d: Daemon) => d.log().map((l) => l.done ?? l.msg?.method);

describe("Codex stored sessions", () => {
  it("lists the threads of the open folders, also those of the CLI, and no subagent; a folder outside the roots is not listed nor opened", async () => {
    const outside = id7(3);
    const elsewhere = id7(4);
    const d = await withThreads((d) => [cliThread(d), child(d), { ...cliThread(d), id: outside, cwd: tmpdir() }, { ...cliThread(d), id: elsewhere, cwd: d.root, name: "Named" }]);
    // The first list does not wait for Codex: its answer is told.
    expect((await d.list()).sessions).toEqual([]);
    await until(() => d.inbox.some((m) => m.type === "sessions.changed"));
    expect(await row(d, CLI)).toMatchObject({ engine: "codex", title: "made in the CLI", cwd: d.project, lastActivity: 5000, archived: false, state: "closed", permissionMode: "default" });
    expect((await d.list()).sessions.map((s) => s.id)).toEqual([CLI]);
    for (const id of [outside, CHILD]) expect(await open(d, id)).toMatchObject({ type: "error" });
    // Inside the roots, in a folder that is no project: a link opens it.
    expect((await open(d, elsewhere)).result.session).toMatchObject({ cwd: d.root, engine: "codex" });
  });

  it("opens after a restart with the same parts and without a resume; the first prompt resumes read-only and runs in the saved mode and effort", async () => {
    const a = await boot({ script: "edit" });
    const id = await a.session("acceptEdits");
    expect(await a.request({ type: "session.setEffort", sessionId: id, effort: "low" })).toMatchObject({ type: "reply" });
    await a.prompt(id, "Edit it.");
    await a.idle(id);
    const shown = (d: Daemon) => d.parts(id).filter((p) => ["user_text", "assistant_text", "thinking", "tool_call", "tool_result"].includes(p.type)).map(({ type, id, text, tool, input, output, status }) => ({ type, id, text, tool, input, output, status }));
    const before = shown(a);
    a.close();

    const d = await boot({ root: a.root, script: "plain" });
    expect(await listed(d, id)).toMatchObject({ title: "Edit it.", permissionMode: "acceptEdits", effort: "low" });
    const since = d.log().length;
    expect((await open(d, id)).result.session).toMatchObject({ state: "idle", permissionMode: "acceptEdits", effort: "low" });
    await until(() => shown(d).length === before.length);
    expect(shown(d)).toEqual(before);
    expect(methods(d).slice(since)).not.toContain("thread/resume");
    await d.prompt(id);
    await until(() => d.state(id) === "idle" && d.sent("turn/start").length === 2);
    expect(d.sent("thread/resume")).toEqual([expect.objectContaining({ threadId: id, sandbox: "read-only", approvalPolicy: "on-request", approvalsReviewer: "user" })]);
    expect(d.sent("turn/start")[1]).toMatchObject({ approvalPolicy: "on-request", sandboxPolicy: { type: "workspaceWrite" }, collaborationMode: { settings: { reasoning_effort: "low" } } });
  });

  it.each([
    ["bypassPermissions", false, "default"],
    ["bypassPermissions", true, "bypassPermissions"],
    ["dontAsk", false, "dontAsk"],
    ["config", false, "default"],
  ])("a saved mode %s opens as offered (bypass allowed: %s): %s", async (saved, allowBypass, want) => {
    const d = await withThreads((d) => [cliThread(d)], { allowBypass });
    writeFileSync(join(d.root, "sessions.json"), JSON.stringify({ [CLI]: { model: "default", permissionMode: saved, effort: "default" } }));
    expect(await listed(d, CLI)).toMatchObject({ permissionMode: want });
    expect((await open(d, CLI)).result.session.permissionMode).toBe(want);
  });

  it("renames, archives, unarchives and deletes, also an archived one", async () => {
    const d = await withThreads((d) => [cliThread(d)]);
    await listed(d, CLI);
    const act = async (msg: object) => expect(await d.request({ sessionId: CLI, ...msg })).toMatchObject({ type: "reply" });
    await act({ type: "session.rename", title: "First" });
    expect(await row(d, CLI)).toMatchObject({ title: "First", archived: false });
    await act({ type: "session.archive", archived: true });
    await act({ type: "session.rename", title: "Second" });
    expect(await row(d, CLI)).toMatchObject({ title: "Second", archived: true });
    // A Scheduled task reads the archive state from the store.
    const task = { type: "schedule.create", task: { name: "n", prompt: "p", cwd: d.project, target: { kind: "session", sessionId: CLI }, schedule: { kind: "manual" } } };
    expect(await d.request(task)).toMatchObject({ type: "error", code: "session_archived" });
    await act({ type: "session.archive", archived: false });
    expect(await d.request(task)).toMatchObject({ type: "reply" });
    expect(await row(d, CLI)).toMatchObject({ archived: false });
    // Codex is started again for it: else the thread would come back with the next list.
    process.kill(d.servers()[0]!, "SIGKILL");
    await until(() => !alive(d.servers()[0]!));
    await act({ type: "session.delete" });
    expect(threads(d)).toEqual([]);
    expect(await row(d, CLI)).toBeUndefined();
  });

  it("a session without a prompt is not renamed or archived: Codex would lose it; it can be deleted", async () => {
    const d = await boot();
    const id = await d.session();
    for (const msg of [{ type: "session.rename", title: "x" }, { type: "session.archive", archived: true }]) expect(await d.request({ sessionId: id, ...msg })).toMatchObject({ type: "error", message: "Send a prompt first: Codex keeps no session without one." });
    expect(await d.request({ type: "session.delete", sessionId: id })).toMatchObject({ type: "reply" });
    expect((await d.list()).sessions).toEqual([]);
  });

  it("a run without the engine keeps the saved modes", async () => {
    const a = await boot({ codex: false });
    writeFileSync(join(a.root, "sessions.json"), JSON.stringify({ [CLI]: { model: "default", permissionMode: "plan", effort: "default" } }));
    await a.list();
    a.close();
    const d = await boot({ root: a.root });
    write(d, [cliThread(d)]);
    expect(await listed(d, CLI)).toMatchObject({ permissionMode: "plan" });
  });

  it("a session that runs is not archived: Codex would end its turn", async () => {
    const d = await boot({ script: "allow" });
    const id = await d.session();
    await d.prompt(id);
    await d.card(id);
    expect(await d.request({ type: "session.archive", sessionId: id, archived: true })).toMatchObject({ type: "error", message: "Stop the session before you archive it." });
    expect(d.sent("thread/archive")).toEqual([]);
  });

  it("a prompt in an archived session takes it out of the archive", async () => {
    const d = await withThreads((d) => [cliThread(d, { archived: true })]);
    expect(await listed(d, CLI)).toMatchObject({ archived: true });
    await open(d, CLI);
    await d.prompt(CLI);
    await until(() => texts(d, CLI).includes("Rivers carry water to the sea."));
    expect(await row(d, CLI)).toMatchObject({ archived: false });
  });

  it("a session open in the CLI can be read, not written; its later turns show before the next prompt", async () => {
    const two = say(20, "two");
    const running = { ...two, status: "interrupted", completedAt: null, items: two.items.slice(0, 1) };
    const d = await withThreads((d) => [cliThread(d, { locked: true, turns: [say(10, "one"), running] })]);
    await listed(d, CLI);
    await open(d, CLI);
    await until(() => texts(d, CLI).length === 3);
    // The CLI's turn still runs: Codex reports it as interrupted.
    expect(d.parts(CLI).some((p) => p.type === "turn_interrupted")).toBe(false);
    await d.prompt(CLI, "mine");
    await until(() => d.parts(CLI).some((p) => p.type === "notice"));
    expect(d.parts(CLI).find((p) => p.type === "notice").text).toBe("This session is open in another Codex. Close it there and try again.");
    expect(await d.request({ type: "session.archive", sessionId: CLI, archived: true })).toMatchObject({ type: "error", message: expect.stringContaining("open in another Codex") });
    write(d, [cliThread(d, { turns: [say(10, "one"), say(20, "two"), say(30, "three")] })]);
    await d.prompt(CLI, "again");
    await until(() => texts(d, CLI).includes("Rivers carry water to the sea."));
    expect(texts(d, CLI)).toEqual(["ask one", "one", "ask two", "mine", "two", "ask three", "three", "again", "Rivers carry water to the sea."]);
  });

  it("a Codex that does not answer does not hold the list, and the sessions listed before stay", async () => {
    const d = await withThreads((d) => [cliThread(d)]);
    await listed(d, CLI);
    process.kill(d.servers()[0]!, "SIGKILL");
    d.env.FAKE_CODEX_HANG_ON = "initialize";
    await new Promise((r) => setTimeout(r, 300));
    const at = Date.now();
    expect(await row(d, CLI)).toMatchObject({ title: "made in the CLI" });
    expect(Date.now() - at).toBeLessThan(5000);

    const never = await withThreads((d) => [cliThread(d)], { env: { FAKE_CODEX_HANG_ON: "initialize" } });
    const start = Date.now();
    expect((await never.list()).engines).toHaveLength(3);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe("the subagents of a stored Codex session", { tags: ["contract"] }, () => {
  const order = (d: Daemon) => d.log().filter((l) => l.done || ["turn/start", "thread/resume"].includes(l.msg?.method ?? "")).map((l) => l.done ?? l.msg!.method);
  const note = (method: string, params: object) => ({ notify: true as const, method, params });
  const spawned = note("item/completed", { item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", status: "completed", senderThreadId: THREAD, receiverThreadIds: [CHILD] } });
  const childTurn = note("turn/started", { threadId: CHILD, turn: { id: "ct" } });
  const childDone = note("turn/completed", { threadId: CHILD, turn: { id: "ct", status: "completed" } });
  const saved = (d: Daemon) => JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"));
  const notices = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "notice").map((p) => p.text);
  const STOPPED = "A subagent was stopped: its history is of another Codex, and it may have a wider permission mode than this session. Ask for a new subagent instead.";
  /** The CLI's session with a subagent, opened in `mode`; the first turn uses the subagent. */
  const cli = async (mode: string, o: Parameters<typeof boot>[0] = {}) => {
    const d = await withThreads((d) => [cliThread(d), child(d)], { allowBypass: true, script: script([childTurn]), ...o });
    writeFileSync(join(d.root, "sessions.json"), JSON.stringify({ [CLI]: { model: "default", permissionMode: mode, effort: "default" } }));
    await listed(d, CLI);
    await open(d, CLI);
    return d;
  };
  /** A session of claude-ui whose turn in `mode` started a subagent, after a restart of the daemon. */
  const restarted = async (mode: string, extra: (d: Daemon, id: string) => object[] = () => []) => {
    const a = await boot({ script: script([spawned, childTurn, childDone]), allowBypass: true });
    const id = await a.session(mode);
    await a.prompt(id);
    await a.idle(id);
    write(a, [...threads(a), { ...child(a, id), turns: [{ id: "ct", status: "completed", items: [] }] }, ...extra(a, id)]);
    a.close();
    const d = await boot({ root: a.root, allowBypass: true });
    await listed(d, id);
    await open(d, id);
    return { d, id };
  };
  const setMode = (d: Daemon, sessionId: string, mode: string) => d.request({ type: "session.setPermissionMode", sessionId, mode });

  it("a CLI session that is listed, opened and read changes nothing in Codex", async () => {
    const d = await cli("default");
    await setMode(d, CLI, "plan");
    await until(() => texts(d, CLI).length === 2);
    const asked = new Set(d.log().map((l) => l.msg?.method).filter(Boolean));
    for (const m of ["initialize", "initialized", "thread/list", "thread/read", "thread/turns/list", "config/read", "account/read"]) asked.delete(m);
    expect([...asked]).toEqual([]);
  });

  it.each(["default", "plan", "dontAsk", "acceptEdits", "auto"])("%s: a subagent of the CLI is never deleted; one the model uses is interrupted, with the reason", async (mode) => {
    const d = await cli(mode);
    await d.prompt(CLI);
    await until(() => d.sent("turn/interrupt").length > 0 && notices(d, CLI).length > 0);
    await d.idle(CLI);
    expect(d.sent("turn/interrupt")).toContainEqual({ threadId: CHILD, turnId: "ct" });
    expect(notices(d, CLI)).toEqual([STOPPED]);
    expect(d.sent("thread/delete")).toEqual([]);
    expect(threads(d).map((t) => t.id)).toContain(CHILD);
  });

  it("bypass lets the model use a subagent of the CLI; a stricter mode stops it and keeps its history", async () => {
    const d = await cli("bypassPermissions");
    await d.prompt(CLI);
    await d.idle(CLI);
    expect(d.sent("turn/interrupt")).toEqual([]);
    await setMode(d, CLI, "acceptEdits");
    await until(() => notices(d, CLI).length > 0);
    expect(notices(d, CLI)).toEqual([STOPPED]);
    expect(d.sent("turn/interrupt")).toContainEqual({ threadId: CHILD, turnId: "ct" });
    expect(d.sent("thread/delete")).toEqual([]);
  });

  it("a subagent of the CLI that Codex closed and loaded again is still not deleted", async () => {
    const d = await cli("bypassPermissions", { script: script([childTurn, childDone, note("thread/closed", { threadId: CHILD }), childTurn, childDone]) });
    await d.prompt(CLI);
    await d.idle(CLI);
    await setMode(d, CLI, "default");
    expect(d.sent("thread/delete")).toEqual([]);
  });

  it("a wider subagent of claude-ui is deleted before the first turn after a restart; the record of it goes too", async () => {
    const { d, id } = await restarted("bypassPermissions");
    expect(saved(d)[id].codexSubagents).toEqual({ [CHILD]: { modes: ["bypassPermissions"], turns: ["ct"] } });
    await setMode(d, id, "default");
    // Not before the prompt: an opened session takes nothing from Codex.
    expect(d.sent("thread/delete")).toEqual([]);
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2);
    expect(order(d).slice(-3)).toEqual(["thread/resume", "thread/delete", "turn/start"]);
    expect(d.sent("thread/delete")).toEqual([{ threadId: CHILD }]);
    expect(notices(d, id)).toEqual([expect.stringContaining("Codex deleted 1 subagent")]);
    expect(saved(d)[id].codexSubagents).toEqual({});
  });

  it("a subagent of claude-ui with the mode of the session stays after a restart", async () => {
    const { d, id } = await restarted("acceptEdits");
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2);
    expect(d.sent("thread/list").some((p) => p.ancestorThreadId === id)).toBe(true);
    expect(d.sent("thread/delete")).toEqual([]);
  });

  it("a wider subagent of claude-ui with a subagent of the CLI below it is not deleted: Codex would delete both", async () => {
    const { d, id } = await restarted("bypassPermissions", (d) => [{ ...child(d, CHILD), id: id7(3) }]);
    await setMode(d, id, "default");
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2);
    expect(d.sent("thread/delete")).toEqual([]);
  });

  it("a wider subagent of claude-ui with turns of the CLI is not deleted, also when claude-ui used it after them", async () => {
    const turns = (...ids: string[]) => ids.map((id) => ({ id, status: "completed", items: [] }));
    const { d, id } = await restarted("bypassPermissions");
    write(d, threads(d).map((t) => (t.id === CHILD ? { ...t, turns: turns("ct", "cli") } : t)));
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2);
    await until(() => d.state(id) === "idle");
    write(d, threads(d).map((t) => (t.id === CHILD ? { ...t, turns: turns("ct", "cli", "ct") } : t)));
    await setMode(d, id, "default");
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 3);
    expect(d.sent("thread/delete")).toEqual([]);
  });

  /** A session of claude-ui with a finished bypass subagent; then the CLI starts one below it. */
  const nested = async (between: (d: Daemon) => Promise<unknown>) => {
    const d = await boot({ script: script([spawned, childTurn, childDone]), allowBypass: true });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    write(d, [...threads(d), child(d, id)]);
    await between(d);
    write(d, [...threads(d), { ...child(d, CHILD), id: id7(3) }]);
    await setMode(d, id, "default");
    await new Promise((r) => setTimeout(r, 500));
    return { d, id };
  };

  it("a mode change deletes nothing while the thread is not loaded: the CLI may have used it since; the next prompt decides", async () => {
    const { d, id } = await nested(async (d) => {
      process.kill(d.servers()[0]!, "SIGKILL");
      await new Promise((r) => setTimeout(r, 700));
    });
    expect(d.sent("thread/delete")).toEqual([]);
    // Codex is not started for it.
    expect(d.servers()).toHaveLength(1);
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2);
    expect(threads(d).map((t) => t.id)).toEqual(expect.arrayContaining([CHILD, id7(3)]));
  });

  it("a mode change on a loaded thread reads the subagents again before it deletes one", async () => {
    const { d } = await nested(async () => {});
    expect(d.sent("thread/delete")).toEqual([]);
  });

  it("a stopped app-server does not make a known subagent wider: one of the same mode stays", async () => {
    const d = await boot({ script: script([spawned, childTurn, childDone]), allowBypass: true });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    write(d, [...threads(d), child(d, id)]);
    process.kill(d.servers()[0]!, "SIGKILL");
    await new Promise((r) => setTimeout(r, 700));
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2);
    expect(d.sent("thread/list").some((p) => p.ancestorThreadId === id)).toBe(true);
    expect(d.sent("thread/delete")).toEqual([]);
  });

  // Stubbed servers: what no ordinary run of Codex does.
  const stub = (list: () => Promise<unknown>, o: { records?: { saved: any }; mode?: string; held?: Promise<unknown>; turns?: string[]; stored?: (threadId: string) => Promise<unknown> } = {}) => {
    let handler!: { notify(method: string, p: object, threadId: string): void; ended(err: Error): void };
    const calls: string[] = [];
    const server = {
      attach: (_: string, h: never) => ((handler = h), () => {}),
      adopt: () => {},
      closed: () => false,
      running: () => true,
      request: (method: string, p: { ancestorThreadId?: string; archived?: boolean; threadId?: string }) => {
        calls.push(method);
        if (method === "thread/list" && p.ancestorThreadId) return p.archived ? Promise.resolve({ data: [] }) : list();
        if (method === "turn/interrupt" && o.held) return o.held;
        if (method === "thread/turns/list" && p.threadId !== CLI && o.stored) return o.stored(p.threadId!);
        return Promise.resolve(method === "config/read" ? { config: { model: "m" } } : method === "turn/start" ? { turn: { id: o.turns?.shift() ?? "own" } } : { data: [] });
      },
    };
    const records = o.records && { get: () => o.records!.saved, set: (_: string, v: unknown) => void (o.records!.saved = v) };
    const session = Session.restore(CLI, tmpdir(), { turns: [], children: [] } as never, { engine: createCodexEngine(server as never, undefined, records as never), permissionMode: o.mode, allowBypass: true } as never);
    const say = (method: string, id: string, threadId = CHILD) => handler.notify(method, { turn: { id, status: "completed", rootTurnId: "own" } }, threadId);
    const item = (method: string, params: object, threadId = CLI, turnId = "own") => handler.notify(method, { threadId, turnId, item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", senderThreadId: threadId, ...params } }, threadId);
    const spawn = (id = CHILD, threadId = CLI) => item("item/completed", { receiverThreadIds: [id] }, threadId);
    return { calls, session, handler: () => handler, say, item, spawn };
  };
  const tick = () => new Promise((r) => setTimeout(r, 30));

  it("when they cannot be read, no turn starts", async () => {
    const { calls, session } = stub(() => Promise.reject(new Error("no list")));
    session.prompt("a");
    await tick();
    expect(calls).toContain("thread/resume");
    expect(calls).not.toContain("turn/start");
    expect(session.currentState()).toBe("idle");
  });

  it("one that is heard of before they are read is interrupted, not deleted", async () => {
    // The session was closed and opened again; its old subagent still runs on the same app-server.
    const { calls, session, handler } = stub(() => Promise.resolve({ data: [] }));
    handler().notify("turn/started", { turn: { id: "t" } }, CHILD);
    await tick();
    expect(calls).toContain("turn/interrupt");
    session.prompt("a");
    await tick();
    expect(calls).toContain("turn/start");
    expect(calls).not.toContain("thread/delete");
  });

  it("the wider mode of a subagent with one of the CLI below it is saved: after a close and reopen it is stopped", async () => {
    const records = { saved: { [CHILD]: { modes: ["default"], turns: [] } } as any };
    const below = () => Promise.resolve({ data: [{ id: CHILD, parentThreadId: CLI }, { id: id7(3), parentThreadId: CHILD }] });
    const a = stub(below, { records, mode: "bypassPermissions" });
    a.session.prompt("a");
    await tick();
    a.say("turn/started", "c1");
    a.say("turn/completed", "c1");
    a.say("turn/completed", "own", CLI);
    await a.session.close();
    expect(records.saved[CHILD].modes).toEqual(["default", "bypassPermissions"]);
    const b = stub(below, { records, mode: "default" });
    b.session.prompt("b");
    await tick();
    b.say("turn/started", "c2");
    await tick();
    expect(b.calls).toContain("turn/interrupt");
    expect(b.calls).not.toContain("thread/delete");
  });

  it.each([
    ["an object without modes", { turns: [] }],
    ["a number", 5],
    ["null", null],
    ["a list", ["default"]],
    ["a text as modes", { modes: "default", turns: [] }],
    ["no mode", { modes: [], turns: [] }],
    ["an unknown mode", { modes: ["default", "yolo"], turns: [] }],
    ["no turns", { modes: ["default"] }],
    ["a turn that is no text", { modes: ["default"], turns: [5] }],
  ])("a damaged record (%s) counts as missing: the subagent is stopped, not deleted", async (_, bad) => {
    const b = stub(() => Promise.resolve({ data: [{ id: CHILD, parentThreadId: CLI }] }), { records: { saved: { [CHILD]: bad } }, mode: "acceptEdits" });
    b.session.prompt("b");
    await tick();
    expect(b.calls).toContain("turn/start");
    b.say("turn/started", "c");
    await tick();
    expect(b.calls).toContain("turn/interrupt");
    expect(b.calls).not.toContain("thread/delete");
  });

  it("an app-server that ends while a subagent is stopped: the delete that would follow is not sent to the next one", async () => {
    let release!: (v: unknown) => void;
    const b = stub(() => Promise.resolve({ data: [{ id: CHILD, parentThreadId: CLI }] }), { records: { saved: { [CHILD]: { modes: ["bypassPermissions"], turns: [] } } }, mode: "bypassPermissions", held: new Promise((r) => (release = r)) });
    b.session.prompt("a");
    await tick();
    b.say("turn/started", "c");
    b.say("turn/completed", "own", CLI);
    void b.session.setPermissionMode("default");
    await tick();
    expect(b.calls).toContain("turn/interrupt");
    b.handler().ended(new Error("gone"));
    release({});
    await tick();
    expect(b.calls).not.toContain("thread/delete");
  });

  it("a thread that is unloaded while the subagents are read again: nothing is deleted", async () => {
    let release: ((v: unknown) => void) | undefined;
    let hold = false;
    const rows = { data: [{ id: CHILD, parentThreadId: CLI }] };
    const b = stub(() => (hold ? new Promise((r) => (release = r)) : Promise.resolve(rows)), { records: { saved: { [CHILD]: { modes: ["bypassPermissions"], turns: [] } } }, mode: "bypassPermissions" });
    b.session.prompt("a");
    await tick();
    b.say("turn/completed", "own", CLI);
    hold = true;
    void b.session.setPermissionMode("default");
    await tick();
    b.handler().notify("thread/closed", {}, CLI);
    release!(rows);
    await tick();
    expect(b.calls).not.toContain("thread/delete");
  });

  /** Turn `own` ran in the first mode and ended, `next` runs in the second one. */
  const twoTurns = async (first: string, second: "default" | "bypassPermissions") => {
    const records = { saved: undefined as any };
    const s = stub(() => Promise.resolve({ data: [{ id: CHILD, parentThreadId: CLI }] }), { records, mode: first, turns: ["own", "next"] });
    s.session.prompt("a");
    await tick();
    s.say("turn/completed", "own", CLI);
    await s.session.setPermissionMode(second);
    s.session.prompt("b");
    await tick();
    const started = (rootTurnId: string) => s.handler().notify("turn/started", { turn: { id: "child", rootTurnId } }, CHILD);
    return { ...s, started, modes: () => records.saved[CHILD].modes };
  };

  it("one that is reported late is saved with the mode of the turn that started it, not with the one of now", async () => {
    const wide = await twoTurns("bypassPermissions", "default");
    wide.spawn();
    wide.started("own");
    expect(wide.modes()).toContain("bypassPermissions");
    await tick();
    expect(wide.calls).toContain("thread/delete");
    const strict = await twoTurns("default", "bypassPermissions");
    strict.spawn();
    strict.started("own");
    expect(strict.modes()).toEqual(["default"]);
    strict.handler().notify("thread/closed", {}, CHILD);
    strict.started("own");
    expect(strict.modes()).toEqual(["default"]);
  });

  it("one that Codex unloaded takes the mode of the turn that loads it again, also when that is reported late", async () => {
    const s = await twoTurns("bypassPermissions", "default");
    s.item("item/completed", { receiverThreadIds: [CHILD] }, CLI, "next");
    s.started("next");
    expect(s.modes()).toEqual(["default"]);
    s.handler().notify("thread/closed", {}, CHILD);
    s.handler().notify("thread/status/changed", { status: { type: "active" } }, CHILD);
    s.started("own");
    expect(s.modes()).toContain("bypassPermissions");
  });

  it.each([[true, ["ct", "cli", "ct2"]], [false, ["cli", "ct"]]])("history of the CLI in a subagent that was used here again on a loaded thread is not deleted (started here: %s)", async (own, stored) => {
    const again = [note("thread/closed", { threadId: CHILD }), note("turn/started", { threadId: CHILD, turn: { id: "ct2" } }), note("turn/completed", { threadId: CHILD, turn: { id: "ct2", status: "completed" } })];
    const d = await boot({ script: script([...(own ? [spawned] : []), childTurn, childDone, ...(own ? again : [])]), allowBypass: true });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    write(d, [...threads(d), { ...child(d, id), turns: stored.map((id) => ({ id, status: "completed", items: [] })) }]);
    await setMode(d, id, "default");
    await new Promise((r) => setTimeout(r, 600));
    expect(d.sent("thread/delete")).toEqual([]);
  });

  /** A session on a loaded thread whose bypass turn started a subagent; `rows` and `stored`: what Codex lists. Then the mode is default. */
  const narrowed = async (rows: object[], stored: (threadId: string) => Promise<unknown>, spawn: (b: ReturnType<typeof stub>) => void = (b) => b.spawn()) => {
    const records = { saved: undefined as any };
    let read = false;
    const b = stub(() => Promise.resolve({ data: read ? rows : [] }), { records, mode: "bypassPermissions", stored });
    b.session.prompt("a");
    await tick();
    spawn(b);
    b.say("turn/started", "c1");
    b.say("turn/completed", "c1");
    b.say("turn/completed", "own", CLI);
    read = true;
    await b.session.setPermissionMode("default");
    await tick();
    return { ...b, records };
  };
  const listing = (...ids: string[]) => Promise.resolve({ data: ids.map((id) => ({ id })) });
  const ROW = { id: CHILD, parentThreadId: CLI };
  const BELOW = { id: id7(3), parentThreadId: CHILD };

  it("a subagent is deleted only with proof for all of it: its spawn, and every stored turn of it and of those below it, was seen here", async () => {
    const seen = await narrowed([ROW], () => listing("c1"));
    expect(seen.calls.slice(-2)).toEqual(["thread/turns/list", "thread/delete"]);
    const kept = {
      "no spawn seen": await narrowed([ROW], () => listing("c1"), () => {}),
      "only a use seen": await narrowed([ROW], () => listing("c1"), (b) => b.item("item/completed", { tool: "resumeAgent", receiverThreadIds: [CHILD] })),
      "a turn not seen": await narrowed([ROW], () => listing("cli", "c1")),
      "one below not seen": await narrowed([ROW, BELOW], () => listing("c1")),
      "not listed": await narrowed([], () => listing("c1")),
      "a parent not listed": await narrowed([ROW, { ...BELOW, parentThreadId: id7(4) }], () => listing("c1")),
      "a failed read": await narrowed([ROW], () => Promise.reject(new Error("no rollout found"))),
    };
    for (const [why, b] of Object.entries(kept)) expect(b.calls, why).not.toContain("thread/delete");
  });

  it("a read of the subagents that takes too long deletes nothing", async () => {
    const b = await narrowed([ROW], () => new Promise((r) => setTimeout(() => r({ data: [{ id: "c1" }] }), 2300)));
    await new Promise((r) => setTimeout(r, 2500));
    expect(b.calls).toContain("thread/turns/list");
    expect(b.calls).not.toContain("thread/delete");
  }, 15_000);

  it("all pages of the stored turns count", async () => {
    let n = 0;
    const b = await narrowed([ROW], () => Promise.resolve(n++ ? { data: [{ id: "cli" }] } : { data: [{ id: "c1" }], nextCursor: "2" }));
    expect(n).toBe(2);
    expect(b.calls).not.toContain("thread/delete");
  });

  const inDefault = async (rows: object[] = [], stored?: (threadId: string) => Promise<unknown>, records?: { saved: any }) => {
    const b = stub(() => Promise.resolve({ data: rows }), { mode: "default", stored, records });
    b.session.prompt("a");
    await tick();
    return b;
  };

  it("one without a seen spawn counts as the widest, also on a loaded thread: it is interrupted when it starts", async () => {
    const b = await inDefault();
    b.item("item/completed", { tool: "resumeAgent", receiverThreadIds: [CHILD] });
    b.say("turn/started", "c");
    await tick();
    expect(b.calls).toContain("turn/interrupt");
  });

  it.each([
    ["turns of the CLI", () => listing("c0", "cli")],
    ["turns that cannot be read", () => Promise.reject(new Error("broken"))],
  ])("one started here in the same mode, with %s, is interrupted when it starts", async (_, stored) => {
    const b = await inDefault([ROW], stored, { saved: { [CHILD]: { modes: ["default"], turns: ["c0"] } } });
    expect(b.calls).toContain("turn/start");
    b.say("turn/started", "c");
    await tick();
    expect(b.calls).toContain("turn/interrupt");
    expect(b.calls).not.toContain("thread/delete");
  });

  it("one whose turn is reported before its spawn is not interrupted; without a spawn in the end it is", async () => {
    // Real Codex, multi-agent v1: 1 of 24 spawns under load.
    const own = await inDefault();
    own.item("item/started", { receiverThreadIds: [] });
    own.say("turn/started", "c");
    await tick();
    own.spawn();
    await new Promise((r) => setTimeout(r, 100));
    expect(own.calls).not.toContain("turn/interrupt");
    const other = await inDefault();
    other.item("item/started", { receiverThreadIds: [] });
    other.say("turn/started", "c");
    await tick();
    other.spawn(id7(3));
    await new Promise((r) => setTimeout(r, 100));
    expect(other.calls).toContain("turn/interrupt");
    // A spawn that never ends does not outlive its turn.
    const stopped = await inDefault();
    stopped.item("item/started", { receiverThreadIds: [] });
    stopped.say("turn/completed", "own", CLI);
    stopped.say("turn/started", "c");
    await new Promise((r) => setTimeout(r, 100));
    expect(stopped.calls).toContain("turn/interrupt");
  });

  it("one started by a subagent is known by the item of that subagent", async () => {
    const b = await inDefault();
    b.spawn();
    b.say("turn/started", "c");
    b.handler().notify("item/started", { threadId: CHILD, turnId: "c", item: { type: "subAgentActivity", id: "x", kind: "started", agentThreadId: id7(3) } }, CHILD);
    b.say("turn/started", "g", id7(3));
    await tick();
    expect(b.calls).not.toContain("turn/interrupt");
  });

  it("the saved record of the subagents is bounded: the ones not used for the longest time go first", async () => {
    const records = { saved: undefined as any };
    const b = await inDefault([], undefined, records);
    b.spawn(id7(3));
    b.say("turn/started", "g", id7(3));
    b.spawn();
    for (let i = 0; i < 990; i++) b.say("turn/started", `c${i}`);
    expect(Object.keys(records.saved)).toEqual([id7(3), CHILD]);
    for (let i = 990; i < 999; i++) b.say("turn/started", `c${i}`);
    expect(Object.keys(records.saved)).toEqual([CHILD]);
    expect(records.saved[CHILD].turns).toHaveLength(999);
    b.say("turn/started", "one too many");
    expect(records.saved).toEqual({});
  });
});

describe("the daemon's tools in a stored Codex session", () => {
  const settings = { orchestration: { enabled: true } };
  const wait = (callId: string) => script(toolCall("orchestration", "worker_wait", {}, callId));

  it.each([false, true])("a coordinator opened after a restart is woken by its worker and reads the event (after a bash command: %s)", async (bash) => {
    const start = script(toolCall("orchestration", "worker_start", { name: "w1", engine: "claude", cwd: "/work/proj", prompt: "go" }, "c1"));
    const a = await boot({ settings, allowBypass: true, script: [start, wait("c2"), wait("c3")].join(",") });
    const id = await a.session("bypassPermissions");
    await a.prompt(id);
    // The worker ended its turn and the coordinator read that.
    await until(() => a.answers().length === 2);
    await a.idle(id);
    const worker = (await a.list()).sessions.find((s) => s.workerName === "w1")!.id as string;
    a.close();

    const d = await boot({ root: a.root, settings, allowBypass: true, transcripts: [worker], script: [...(bash ? ["shell"] : []), wait("c4"), wait("c5")].join(",") });
    const before = d.answers().length;
    await listed(d, id);
    // Codex has the thread's tools: the list shows a session that does not run, not one without them.
    expect((await open(d, id)).result.session.state).toBe("idle");
    expect(await row(d, id)).toMatchObject({ live: false });
    if (bash) {
      expect(await d.request({ type: "session.bash", sessionId: id, command: "ls" })).toMatchObject({ type: "reply" });
      await until(() => d.sent("thread/shellCommand").length === 1 && d.state(id) === "idle");
    }
    await open(d, worker);
    await d.prompt(worker, "again");
    await until(() => d.answers().length > before);
    expect(d.sent("turn/start").at(-1)!.input[0].text).toContain("Worker w1: turn end");
    expect(d.answers()[before]).toMatchObject({ success: true });
    expect(d.answers()[before].contentItems[0].text).toContain('"turn_end"');
    expect(await row(d, id)).not.toHaveProperty("live");
    // Codex keeps the tools with the thread and takes none here.
    const [resume] = d.sent("thread/resume");
    expect(resume).toMatchObject({ threadId: id });
    for (const key of ["dynamicTools", "developerInstructions"]) expect(resume).not.toHaveProperty(key);
  });

  it("a session of the CLI gets no tools: it is told nothing of them, takes prompts, and a call would still be judged", async () => {
    const d = await withThreads((d) => [cliThread(d)], { settings, script: `${script([])},${script(toolCall("orchestration", "worker_start", { name: "w1", engine: "claude", cwd: "/work/proj", prompt: "go" }, "c1"))}` });
    await listed(d, CLI);
    await open(d, CLI);
    await d.prompt(CLI);
    await d.idle(CLI);
    for (const params of [...d.sent("thread/resume"), ...d.sent("turn/start")]) expect(JSON.stringify(params)).not.toMatch(/dynamicTools|developerInstructions|worker_/);
    expect(d.sent("thread/start")).toEqual([]);
    await d.prompt(CLI);
    await d.respond(await d.card(CLI), "deny");
    await until(() => d.answers().length === 1);
    expect(d.answers()[0]).toMatchObject({ success: false });
    expect((await d.list()).sessions.map((s) => s.id)).toEqual([CLI]);
  });

  it("the history shows a call with the name of the tool and its answer; a refused one is an error with the reason", async () => {
    const item = (id: string, tool: string, success: boolean, text: string) => ({ type: "dynamicToolCall", id, namespace: "orchestration", tool, arguments: {}, status: success ? "completed" : "failed", contentItems: [{ type: "inputText", text }], success });
    const d = await withThreads((d) => [cliThread(d, { turns: [{ ...say(10, "one"), items: [item("c1", "worker_list", true, "[]"), item("c2", "worker_start", false, "The user refused this call.")] }] })], { settings });
    await listed(d, CLI);
    await open(d, CLI);
    await until(() => d.parts(CLI).filter((p) => p.type === "tool_result").length === 2);
    expect(d.parts(CLI).filter((p) => p.type === "tool_call").map((p) => [p.tool, p.status])).toEqual([["mcp__orchestration__worker_list", "done"], ["mcp__orchestration__worker_start", "error"]]);
    expect(d.parts(CLI).filter((p) => p.type === "tool_result").map((p) => [p.output, p.isError])).toEqual([["[]", false], ["The user refused this call.", true]]);
  });
});
