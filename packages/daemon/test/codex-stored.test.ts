// @module-tag user-visible
// @module-tag slow
// The stored sessions of Codex (docs/spec.md "Codex engine"): listed, opened after a restart, renamed, archived, deleted, and what they may do then.
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCodexEngine } from "../src/codex-engine.ts";
import { Session } from "../src/session.ts";
import { alive, boot, script, THREAD, until } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const id7 = (n: number) => `01a2ae61-37c6-7953-82d1-${String(n).padStart(12, "0")}`;
const CLI = id7(1);
const CHILD = id7(2);
const say = (n: number, text: string) => ({ id: id7(n), status: "completed", completedAt: 1, items: [{ type: "userMessage", id: id7(n + 1), clientId: null, content: [{ type: "text", text: `ask ${text}` }] }, { type: "agentMessage", id: id7(n + 2), text }] });
const threads = (d: Daemon): any[] => JSON.parse(readFileSync(join(d.root, "threads.json"), "utf8"));
const write = (d: Daemon, rows: object[]) => writeFileSync(join(d.root, "threads.json"), JSON.stringify(rows));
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
    await act({ type: "session.archive", archived: false });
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
    expect(d.parts(CLI).find((p) => p.type === "notice").text).toBe("This session is open in another Codex. Close it there and send again.");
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
    write(a, [...threads(a), child(a, id), ...extra(a, id)]);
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
    for (const m of ["initialize", "initialized", "thread/list", "thread/read", "thread/turns/list"]) asked.delete(m);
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
    expect(saved(d)[id].codexSubagents).toEqual({ [CHILD]: { modes: ["bypassPermissions"], turn: "ct" } });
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
    expect(saved(d)[id].codexSubagents[CHILD]).toMatchObject({ foreign: true });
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
  const stub = (list: () => Promise<unknown>, o: { records?: { saved: any }; mode?: string; held?: Promise<unknown>; turns?: string[] } = {}) => {
    let handler!: { notify(method: string, p: object, threadId: string): void; ended(err: Error): void };
    const calls: string[] = [];
    const server = {
      attach: (_: string, h: never) => ((handler = h), () => {}),
      adopt: () => {},
      running: () => true,
      request: (method: string, p: { ancestorThreadId?: string; archived?: boolean }) => {
        calls.push(method);
        if (method === "thread/list" && p.ancestorThreadId) return p.archived ? Promise.resolve({ data: [] }) : list();
        if (method === "turn/interrupt" && o.held) return o.held;
        return Promise.resolve(method === "config/read" ? { config: { model: "m" } } : method === "turn/start" ? { turn: { id: o.turns?.shift() ?? "own" } } : { data: [] });
      },
    };
    const records = o.records && { get: () => o.records!.saved, set: (_: string, v: unknown) => void (o.records!.saved = v) };
    const session = Session.restore(CLI, tmpdir(), [], { engine: createCodexEngine(server as never, undefined, records as never), permissionMode: o.mode, allowBypass: true } as never);
    const say = (method: string, id: string, threadId = CHILD) => handler.notify(method, { turn: { id, status: "completed", rootTurnId: "own" } }, threadId);
    return { calls, session, handler: () => handler, say };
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
    const records = { saved: { [CHILD]: { modes: ["default"] } } as any };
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
    ["an object without modes", {}],
    ["a number", 5],
    ["null", null],
    ["a list", ["default"]],
    ["a text as modes", { modes: "default" }],
    ["no mode", { modes: [] }],
    ["an unknown mode", { modes: ["default", "yolo"] }],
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
    const b = stub(() => Promise.resolve({ data: [{ id: CHILD, parentThreadId: CLI }] }), { records: { saved: { [CHILD]: { modes: ["bypassPermissions"] } } }, mode: "bypassPermissions", held: new Promise((r) => (release = r)) });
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
    const b = stub(() => (hold ? new Promise((r) => (release = r)) : Promise.resolve(rows)), { records: { saved: { [CHILD]: { modes: ["bypassPermissions"] } } }, mode: "bypassPermissions" });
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

  it("a subagent once marked as used by the CLI stays so after a restart", async () => {
    const b = stub(() => Promise.resolve({ data: [{ id: CHILD, parentThreadId: CLI }] }), { records: { saved: { [CHILD]: { modes: ["bypassPermissions"], foreign: true } } }, mode: "default" });
    b.session.prompt("b");
    await tick();
    expect(b.calls).toContain("turn/start");
    expect(b.calls).not.toContain("thread/delete");
  });

  /** Turn `own` ran in the first mode and ended, `next` runs in the second one. */
  const twoTurns = async (first: string, second: "default" | "bypassPermissions") => {
    const records = { saved: undefined as any };
    const s = stub(() => Promise.resolve({ data: [] }), { records, mode: first, turns: ["own", "next"] });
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
    wide.started("own");
    expect(wide.modes()).toContain("bypassPermissions");
    await tick();
    expect(wide.calls).toContain("thread/delete");
    const strict = await twoTurns("default", "bypassPermissions");
    strict.started("own");
    expect(strict.modes()).toEqual(["default"]);
  });

  it("one that Codex unloaded takes the mode of the turn that loads it again, also when that is reported late", async () => {
    const s = await twoTurns("bypassPermissions", "default");
    s.started("next");
    expect(s.modes()).toEqual(["default"]);
    s.handler().notify("thread/closed", {}, CHILD);
    s.handler().notify("thread/status/changed", { status: { type: "active" } }, CHILD);
    s.started("own");
    expect(s.modes()).toContain("bypassPermissions");
  });
});
