// @module-tag user-visible
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Options, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { parseOmitted, partHash, type Event } from "@claude-ui/protocol";
import { ClaudeSession } from "../src/claude-engine.ts";
import { BackgroundRunningError } from "../src/engine.ts";
import { CLI_TURN_WAIT_MS, EXTERNAL_TURN_QUIET_MS, INTERRUPT_GRACE_MS, queuedQuery, Session, STALE_TURN_MS, THROWAWAY_TIMEOUT_MS } from "../src/session.ts";
import { taskDirs } from "../src/shell-output.ts";
import { canSymlink } from "./symlink-support.ts";
import { sharedFixture } from "./shared-dirs-fixture.ts";
import { createPerf, setPerf } from "../src/perf.ts";
import { createUpdater, RESTART_CODE } from "../src/update.ts";
import { DETACHED_RESULT } from "../src/coordinator-question.ts";
import { aborts, askInput, bashSuggestion, calls, checkpointFiles, clearQuery, clearState, closed, controlCalls, fakeCommands, fakeQuery, fakeUsage, limitQuery, limitState, usageCalls, firstTurnLastAssistant, history, inputs, interruptQuery, interrupts, parallelPermissionQuery, permissionQuery, permissionResults, questionQuery, rewinds, setModelCalls, stopped, foregroundBashQuery, backgrounded, deniedQuery, hookResults, ruleCheck, withdrawn } from "./fake-query.ts";

const until = (events: Event[], pred: (e: Event) => boolean) =>
  new Promise<void>((resolve) => {
    const t = setInterval(() => events.some(pred) && (clearInterval(t), resolve()), 5);
  });

/** A new session whose CLI runs: it starts on the first prompt. */
const started = (opts: ConstructorParameters<typeof Session>[1], cwd = "/tmp") => {
  const s = new Session(cwd, opts);
  s.prompt("hi");
  return s;
};

const lastPart = (events: Event[], id: string) => events.filter((e) => e.part.id === id).at(-1)!.part;

describe("Session", () => {
  it("close() resolves once the SDK message loop ended: the CLI writes the transcript until it exits", async () => {
    let exited = false;
    let exit!: () => void;
    const query = () =>
      Object.assign(
        (async function* () {
          await new Promise<void>((r) => (exit = r));
          exited = true;
        })(),
        { supportedCommands: async () => [], close: () => void setTimeout(() => exit(), 30) },
      );
    const s = started({ query: query as never }, "/repo");
    await s.close();
    expect(exited).toBe(true);
    // A new session that never got a prompt has no CLI to wait for.
    await new Session("/repo", { query: query as never }).close();
    // A restored session that never started a query has nothing to wait for.
    await Session.restore(randomUUID(), "/repo", history, { query: query as never }).close();
  });

  it("backgroundShell asks backgroundTasks for that call; false without a live query or for a call the CLI does not run in the foreground", async () => {
    const s = new Session("/repo", { query: foregroundBashQuery as never });
    expect(await s.backgroundShell("fg-1")).toBe(false);
    expect(backgrounded).not.toContain("fg-1");
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("go");
    await until(events, (e) => e.part.id === "fg-1" && "shell" in e.part && e.part.shell === "foreground");
    expect(await s.backgroundShell("fg-1")).toBe(true);
    expect(backgrounded.at(-1)).toBe("fg-1");
    expect(await s.backgroundShell("fg-1")).toBe(false);
    await s.close();
  });

  it("a new session has a UUID and starts no CLI before its first prompt: a closed throwaway lists the commands, without hooks", async () => {
    const before = calls.length;
    const closedBefore = closed;
    const s = new Session("/tmp", { query: fakeQuery as never });
    expect(s.id).toMatch(/^[0-9a-f-]{36}$/);
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await until(events, (e) => e.part.type === "commands");
    expect(events.find((e) => e.part.type === "commands")!.part).toEqual({ type: "commands", id: "commands", commands: fakeCommands });
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.slice(before)).toEqual([expect.objectContaining({ cwd: "/tmp", persistSession: false, settings: { disableAllHooks: true } })]);
    expect(calls.at(-1)).not.toHaveProperty("sessionId");
    expect(closed).toBe(closedBefore + 1);
    s.prompt("hi");
    expect(calls.length).toBe(before + 2);
    expect(calls.at(-1)).toMatchObject({ sessionId: s.id, cwd: "/tmp", includePartialMessages: true });
  });

  it("logs user_text, running, streamed parts, turn_result, idle with increasing seq", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hello");
    await until(events, (e) => e.part.type === "session_state" && e.part.state === "idle");

    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    expect(events.every((e) => e.sessionId === s.id)).toBe(true);
    // context_usage follows the turn asynchronously (its own describe below).
    const types = events.map((e) => e.part.type).filter((t) => t !== "context_usage");
    expect(types.slice(0, 2)).toEqual(["user_text", "session_state"]);
    expect(types.at(-2)).toBe("turn_result");
    expect(types.filter((t) => t === "assistant_text").length).toBeGreaterThan(10);
    expect(s.info().state).toBe("idle");
  });

  it("replays only events after sinceSeq to a late subscriber", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const all: Event[] = [];
    s.subscribe(0, (e) => all.push(e));
    s.prompt("hello");
    await until(all, (e) => e.part.type === "turn_result");
    const late: Event[] = [];
    s.subscribe(3, (e) => late.push(e));
    expect(late[0]!.seq).toBeGreaterThan(3);
    expect(late.every((e, i) => i === 0 || e.seq > late[i - 1]!.seq)).toBe(true);
    expect(late.at(-1)).toBe(all.at(-1));
    expect(late.every((e) => all.includes(e))).toBe(true);
  });

  it("eventsAfter and countAfter give the events a replaying subscribe gets, and subscribe(replay: false) replays none (GH-767)", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const all: Event[] = [];
    s.subscribe(0, (e) => all.push(e));
    s.prompt("hello");
    await until(all, (e) => e.part.type === "turn_result");
    for (const since of [0, 3, all.at(-1)!.seq - 1, all.at(-1)!.seq, 10_000]) {
      const replayed: Event[] = [];
      s.subscribe(since, (e) => replayed.push(e))();
      expect([...s.eventsAfter(since)]).toEqual(replayed);
      expect(s.countAfter(since)).toBe(replayed.length);
    }
    const none: Event[] = [];
    s.subscribe(0, (e) => none.push(e), false)();
    expect(none).toEqual([]);
  });

  it("eventsAfter skips the seq a streamed part's latest event replaced (GH-767)", () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    for (let i = 1; i <= 5; i++) s.emit({ type: "assistant_text", id: "streamed", text: "x".repeat(i), streaming: true });
    s.emit({ type: "assistant_text", id: "plain", text: "y", streaming: false });
    // Streamed events 1 and 5 stay (first, latest); 2-4 were replaced, then the plain part.
    expect([...s.eventsAfter(0)].map((e) => e.seq)).toEqual([1, 5, 6]);
    expect([...s.eventsAfter(1)].map((e) => e.seq)).toEqual([5, 6]);
    expect(s.countAfter(2)).toBe(2);
  });

  it("strips API key env vars from the SDK env (ADR 0002)", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "tok");
    started({ query: fakeQuery as never });
    vi.unstubAllEnvs();
    const env = calls.at(-1)!.env!;
    expect(env.PATH).toBe(process.env.PATH);
    expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(env).not.toHaveProperty("ANTHROPIC_AUTH_TOKEN");
  });

  it("allows bypass permissions only when the daemon enables it", () => {
    started({ query: fakeQuery as never });
    expect(calls.at(-1)).toMatchObject({ allowDangerouslySkipPermissions: false });
    started({ allowBypass: true, query: fakeQuery as never });
    expect(calls.at(-1)).toMatchObject({ allowDangerouslySkipPermissions: true });
  });

  it("forwards subagent text and enables TodoWrite and Artifact; passes the chosen model to the SDK, default means no model option; starts in default permission mode and model default effort", () => {
    {
      vi.stubEnv("CLAUDE_CODE_ENABLE_TASKS", "1");
      started({ query: fakeQuery as never });
      vi.unstubAllEnvs();
      const opts = calls.at(-1)!;
      expect(opts.forwardSubagentText).toBe(true);
      expect(opts.env).toMatchObject({ CLAUDE_CODE_ENABLE_TODO_TOOLS: "1", CLAUDE_CODE_ENABLE_TASKS: "1", CLAUDE_CODE_ARTIFACT: "1" });
    }
    {
      const s = started({ model: "haiku", query: fakeQuery as never });
      expect(calls.at(-1)!.model).toBe("haiku");
      expect(s.info().model).toBe("haiku");
      const d = started({ model: "default", query: fakeQuery as never });
      expect(calls.at(-1)!.model).toBeUndefined();
      expect(d.info().model).toBe("default");
      expect(new Session("/tmp", { query: fakeQuery as never }).info().model).toBe("default");
    }
    {
      const s = started({ query: fakeQuery as never });
      expect(calls.at(-1)).toMatchObject({ permissionMode: "default", allowDangerouslySkipPermissions: false, effort: undefined });
      expect(s.info()).toMatchObject({ permissionMode: "default", effort: "default", permissionModes: ["default", "acceptEdits", "plan", "dontAsk"] });
    }
  });


  it("rejects a prompt once the query failed, and logs the failure reason", async () => {
    const failing = () =>
      Object.assign((async function* () { throw new Error("login expired"); })(), {
        supportedCommands: () => Promise.reject(new Error("login expired")),
      });
    const s = new Session("/tmp", { query: failing as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hi");
    await until(events, (e) => e.part.type === "session_state" && e.part.state === "error");
    expect(events.some((e) => e.part.type === "raw" && JSON.stringify(e.part.message).includes("login expired"))).toBe(true);
    expect(() => s.prompt("hello")).toThrow(/not live/);
    expect(s.info().state).toBe("error");
  });

  it("reattaches to the CLI the holder kept: the cut turn comes from its window once, runs on, and a redelivered permission request is one card", { tags: ["contract"] }, async () => {
    const id = randomUUID();
    // The daemon restarted mid-turn: the transcript has the second turn's prompt and its replies; the holder's window replays them live too
    // (they completed between the holder's list and the transcript read): each shows once.
    const second = (history as { uuid: string; type: string }[]).slice(history.findIndex((m) => (m as { uuid: string }).uuid === "u2"));
    const spawns: unknown[] = [];
    let answer!: (r: unknown) => void;
    const holder = {
      take: (key: string) => (key === id ? { key, pid: 42, build: "b", state: "running", background: false, attached: false, windowStart: 0, uuids: second.map((m) => m.uuid), truncated: false } : undefined),
      spawner: (_key: string, attach: unknown) => (spawns.push(attach), () => ({})),
    };
    const query = ({ options }: { options: Options }) =>
      Object.assign(
        (async function* () {
          yield { type: "user", uuid: "u2", session_id: id, isReplay: true, parent_tool_use_id: null, message: { role: "user", content: "second" } };
          for (const m of second.slice(1)) yield m;
          const call = { type: "assistant", uuid: "a-w", session_id: id, parent_tool_use_id: null, message: { id: "msg_w", content: [{ type: "tool_use", id: "tw", name: "Write", input: { file_path: "/tmp/x", content: "x" } }] } };
          yield call;
          // Redelivered from the initialize answer of the running CLI.
          await options.canUseTool!("Write", { file_path: "/tmp/x", content: "x" }, { signal: new AbortController().signal, toolUseID: "tw", requestId: "r1" } as never).then(answer);
          yield { type: "result", subtype: "success", uuid: "r", session_id: id, is_error: false, result: "", usage: {}, modelUsage: {}, total_cost_usd: 0, duration_ms: 1, duration_api_ms: 1, num_turns: 1, permission_denials: [] };
        })(),
        { supportedCommands: async () => [], close: () => {}, setPermissionMode: async () => {} },
      );
    const answered = new Promise((r) => (answer = r));
    const s = Session.restore(id, "/tmp", history, { query: query as never, holder: holder as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    expect(spawns).toHaveLength(1);
    expect(spawns[0]).toMatchObject({ pid: 42 });
    await until(events, (e) => e.part.type === "permission_request");
    const parts = events.map((e) => e.part);
    expect(parts.filter((p) => p.type === "user_text").map((p) => p.type === "user_text" && p.text)).toEqual(["first", "second"]);
    // The second turn's replies once: the replayed copies of transcript messages are skipped.
    expect(parts.filter((p) => p.type === "assistant_text").length).toBe(2);
    expect(parts.filter((p) => p.type === "permission_request")).toHaveLength(1);
    expect(s.info().state).toBe("needs_input");
    const req = parts.find((p) => p.type === "permission_request")! as { requestId: string };
    s.respond(req.requestId, { decision: "allow" });
    await answered;
    await until(events, (e) => e.part.type === "session_state" && e.part.state === "idle");
  });

  it("update restart: a held CLI's own turn does not hold it, work of the daemon (inline run, bash mode) or an unheld CLI does", { tags: ["regression"] }, () => {
    const restartWaits = (held: boolean, over: object = {}) => {
      const self = { working: () => true, opts: { holder: { isHeld: () => held } }, id: "s", cliTurn: false, bashRun: undefined, inlineRuns: new Map(), bgInline: new Map(), bashShells: new Map(), ...over };
      return (ClaudeSession.prototype as unknown as { restartWaits(this: unknown): boolean }).restartWaits.call(self);
    };
    expect(restartWaits(true)).toBe(false);
    expect(restartWaits(false)).toBe(true);
    expect(restartWaits(true, { inlineRuns: new Map([["i", () => {}]]) })).toBe(true);
    expect(restartWaits(true, { bashRun: {} })).toBe(true);
    expect(restartWaits(true, { cliTurn: true })).toBe(true);
    expect(restartWaits(true, { working: () => false })).toBe(false);
  });

  it("reattach: a replayed message the transcript had still counts as the CLI's own, so its background call's notice is no external turn", { tags: ["regression"] }, async () => {
    const id = randomUUID();
    const u = (uuid: string, content: unknown) => ({ type: "user", uuid, session_id: id, parent_tool_use_id: null, message: { role: "user", content } });
    const call = { type: "assistant", uuid: "a1", session_id: id, parent_tool_use_id: null, message: { id: "msg_a1", role: "assistant", stop_reason: "tool_use", content: [{ type: "tool_use", id: "ag1", name: "Agent", input: { prompt: "x", run_in_background: true } }] } };
    const done = { type: "assistant", uuid: "a2", session_id: id, parent_tool_use_id: null, message: { id: "msg_a2", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "started" }] } };
    const cut = [u("u3", "go"), call, u("r1", [{ type: "tool_result", tool_use_id: "ag1", content: "Async agent launched" }]), done];
    const notice = u("n1", "<task-notification>\n<task-id>t1</task-id>\n<tool-use-id>ag1</tool-use-id>\n<status>completed</status>\n</task-notification>");
    const holder = {
      take: (key: string) => (key === id ? { key, pid: 44, build: "b", state: "running", background: false, attached: false, windowStart: 0, uuids: cut.map((m) => m.uuid), truncated: false } : undefined),
      spawner: () => () => ({}),
    };
    const query = () =>
      Object.assign(
        (async function* () {
          // The holder replays the cut turn (the transcript has all of it), then the turn ends.
          for (const m of cut.slice(1)) yield m;
          yield { type: "result", subtype: "success", uuid: "r", session_id: id, is_error: false, result: "", usage: {}, modelUsage: {}, total_cost_usd: 0, duration_ms: 1, duration_api_ms: 1, num_turns: 1, permission_denials: [] };
          await new Promise(() => {});
        })(),
        { supportedCommands: async () => [], close: () => {} },
      );
    const readTranscript = async () => ({ main: [...cut, notice], runs: [] });
    const s = Session.restore(id, "/tmp", cut as never, { query: query as never, holder: holder as never, readTranscript: readTranscript as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await until(events, (e) => e.part.type === "session_state" && e.part.state === "idle");
    await s.sync();
    expect(s.externalTurnRunning()).toBe(false);
    expect(s.live()).toBe(true);
    expect(events.filter((e) => e.part.type === "assistant_text")).toHaveLength(1);
  });

  it("reattach to a CLI whose turn ended before the attach: the transcript shows the turn, the session goes idle", { tags: ["contract"] }, async () => {
    const id = randomUUID();
    const holder = {
      take: (key: string) => (key === id ? { key, pid: 43, build: "b", state: "running", background: false, attached: false, windowStart: 0, uuids: ["u2"], truncated: false } : undefined),
      // The holder's attach answer: the window was reset by the turn's result, nothing replays, state idle.
      spawner: (_key: string, _attach: unknown, attached: (state: string) => void) => (setTimeout(() => attached("idle"), 20), () => ({})),
    };
    const query = () => Object.assign((async function* () { await new Promise(() => {}); })(), { supportedCommands: async () => [], close: () => {} });
    const s = Session.restore(id, "/tmp", history, { query: query as never, holder: holder as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    expect(s.info().state).toBe("running");
    await until(events, (e) => e.part.type === "session_state" && e.part.state === "idle");
    expect(events.filter((e) => e.part.type === "assistant_text")).toHaveLength(2);
  });

  it("rebuilds history from the transcript and resumes with the same ID on the first prompt", async () => {
    const id = "0b5f1d5e-8a8e-4c9b-9f5e-3c1f2a4b5c6d";
    const before = calls.length;
    const s = Session.restore(id, "/tmp", history, { query: fakeQuery as never });
    // No query until a prompt; the queued context usage query is dropped once the prompt starts the real one.
    expect(calls.slice(before)).toEqual([]);
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const parts = events.map((e) => e.part);
    expect(parts.filter((p) => p.type === "user_text").map((p) => p.type === "user_text" && p.text)).toEqual(["first", "second"]);
    expect(parts.filter((p) => p.type === "assistant_text").length).toBe(2);
    expect(parts.at(-1)).toMatchObject({ type: "session_state", state: "idle" });
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));

    s.prompt("third");
    expect(s.id).toBe(id);
    expect(calls.at(-1)).toMatchObject({ resume: id, cwd: "/tmp" });
    expect(calls.at(-1)).not.toHaveProperty("sessionId");
    await until(events, (e) => e.part.type === "turn_result");
    expect(calls.slice(before)).toHaveLength(1);
    // The resumed query's first total includes turns of the earlier daemon run: no per-turn cost for it.
    expect(events.find((e) => e.part.type === "turn_result")!.part).not.toHaveProperty("costUsd", expect.anything());
  });

  it("a restored session pages like the live one: restore from the recorded fixture, page through, nothing duplicated or missing at boundaries", () => {
    const many = Array.from({ length: 15 }, () => history).flat().map((m, i) => ({ ...(m as object), uuid: `m${i}-${(m as { uuid?: string }).uuid ?? ""}` }));
    const s = Session.restore(randomUUID(), "/tmp", many as never, { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const ids: string[] = [];
    for (const { part } of events) if (!["session_state", "commands", "context_usage", "todo_update", "external_turn"].includes(part.type) && !ids.includes(part.id)) ids.push(part.id);
    const { snapshot } = s.snapshot();
    let pages = [snapshot.page.parts.map((p) => p.id)];
    for (let older = snapshot.page.older; older; ) {
      const page = s.page(older.before)!;
      pages = [page.parts.map((p) => p.id), ...pages];
      older = page.older;
    }
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat()).toEqual(ids);
  });

  it("GH-771: snapshot with known replaces matching parts (page and aux) by refs; changed, unknown and missing ids stay whole or absent", () => {
    const msg = (type: string, uuid: string, content: unknown, extra: object = {}) => ({ type, uuid, session_id: "s", parent_tool_use_id: null, message: { role: type, content, ...extra } });
    const msgs: unknown[] = [];
    for (let i = 0; i < 14; i++) {
      msgs.push(msg("user", `u${i}`, `prompt ${i}`));
      msgs.push(msg("assistant", `a${i}`, [{ type: "text", text: `answer ${i}` }], { id: `m${i}`, stop_reason: "end_turn" }));
    }
    const s = Session.restore(randomUUID(), "/tmp", msgs as never, { query: fakeQuery as never });
    const plain = s.snapshot();
    const parts = plain.snapshot.page.parts;
    expect(parts.length).toBeGreaterThan(4);
    const known = new Map<string, string>(parts.map((p) => [p.id, partHash(p)]));
    // a changed hash, an id the daemon does not hold
    const [changed, kept] = [parts[0]!, parts[1]!];
    known.set(changed.id, "stale");
    known.set("gone-part", "abc");
    const { snapshot } = s.snapshot(undefined, known);
    expect(snapshot.refs).toBe(true);
    expect(snapshot.page.parts).toHaveLength(parts.length);
    expect(snapshot.page.parts[0]).toEqual(changed);
    expect(snapshot.page.parts[1]).toEqual({ ref: kept.id });
    expect(snapshot.page.parts.slice(2).every((p) => "ref" in p)).toBe(true);
    expect(JSON.stringify(snapshot)).not.toContain("gone-part");
    expect(snapshot.page.older).toEqual(plain.snapshot.page.older);
    expect(snapshot.heads).toEqual(plain.snapshot.heads);
    // an empty known map still answers in the wire form without refs entries
    expect(s.snapshot(undefined, new Map()).snapshot.page.parts).toEqual(parts);
  });

  it("GH-771: aux entries are ref'd like page parts, with their pos", () => {
    const msg = (type: string, uuid: string, content: unknown, extra: object = {}) => ({ type, uuid, session_id: "s", parent_tool_use_id: null, message: { role: type, content, ...extra } });
    const msgs: unknown[] = [];
    // an old ExitPlanMode call is aux data of the unloaded region
    msgs.push(msg("user", "u-plan", "plan it"));
    msgs.push(msg("assistant", "a-plan", [{ type: "tool_use", id: "toolu_plan", name: "ExitPlanMode", input: { plan: "do x" } }], { id: "m-plan", stop_reason: "tool_use" }));
    for (let i = 0; i < 20; i++) {
      msgs.push(msg("user", `u${i}`, `prompt ${i}`));
      msgs.push(msg("assistant", `a${i}`, [{ type: "text", text: `answer ${i}` }], { id: `m${i}`, stop_reason: "end_turn" }));
    }
    const s = Session.restore(randomUUID(), "/tmp", msgs as never, { query: fakeQuery as never });
    const plain = s.snapshot().snapshot;
    expect(plain.aux.length).toBeGreaterThan(0);
    const known = new Map<string, string>(plain.aux.map((a) => [a.part.id, partHash(a.part)]));
    const { snapshot } = s.snapshot(undefined, known);
    expect(snapshot.aux.map((a) => a.pos)).toEqual(plain.aux.map((a) => a.pos));
    expect(snapshot.aux.every((a) => "ref" in a.part)).toBe(true);
  });

  it("snapshot and page leave out large media; media() returns it; live events keep it (GH-274)", { tags: ["regression"] }, () => {
    const data = "iVBOR".repeat(4000);
    const png = `data:image/png;base64,${data}`;
    const msg = (type: string, uuid: string, content: unknown, extra: object = {}) => ({ type, uuid, session_id: "s", parent_tool_use_id: null, message: { role: type, content, ...extra } });
    const msgs: unknown[] = [];
    for (let i = 0; i < 12; i++) {
      msgs.push(msg("user", `u${i}`, i === 11 ? [{ type: "text", text: "last" }, { type: "image", source: { type: "base64", media_type: "image/png", data } }] : `prompt ${i}`));
      msgs.push(msg("assistant", `a${i}`, i === 0 ? [{ type: "tool_use", id: "toolu_read", name: "Read", input: { file_path: "/x.png" } }] : [{ type: "text", text: "ok" }], { id: `m${i}`, stop_reason: "end_turn" }));
      if (i === 0) msgs.push(msg("user", "r0", [{ type: "tool_result", tool_use_id: "toolu_read", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data } }] }]));
    }
    const s = Session.restore(randomUUID(), "/tmp", msgs as never, { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const userEvent = events.find((e) => e.part.type === "user_text" && e.part.text === "last")!.part;
    expect(userEvent).toMatchObject({ images: [png] });
    const { snapshot } = s.snapshot();
    const last = snapshot.page.parts.find((p) => p.type === "user_text" && p.text === "last")!;
    expect(last.type === "user_text" && parseOmitted(last.images[0]!)).toMatchObject({ mediaType: "image/png" });
    let older = snapshot.page.older;
    let omitted = false;
    while (older) {
      const page = s.page(older.before)!;
      for (const p of page.parts) if (p.type === "tool_result") omitted = (p.output as { source: { type: string } }[])[0]!.source.type === "omitted";
      older = page.older;
    }
    expect(omitted).toBe(true);
    expect(s.media("toolu_read:result", 0)).toBe(png);
    expect(s.media(userEvent.id, 0)).toBe(png);
    expect(s.media("nope", 0)).toBeUndefined();
    expect(s.media("toolu_read:result", 5)).toBeUndefined();
  });

  it("emit sets pos on an update of an existing part", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hi");
    await until(events, (e) => e.part.type === "turn_result");
    const user = events.find((e) => e.part.type === "user_text")!;
    expect(user).not.toHaveProperty("pos");
    const updates = events.filter((e) => e.pos !== undefined);
    expect(updates.length).toBeGreaterThan(0);
    for (const u of updates) expect(u.pos).toBe(events.find((e) => e.part.id === u.part.id)!.seq);
  });

  it("gives a turn_result the turn's cost, not the query's cumulative total", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("one");
    await until(events, (e) => e.part.type === "turn_result");
    s.prompt("two");
    await until(events, (e) => events.filter((e) => e.part.type === "turn_result").length === 2);
    const costs = events.flatMap((e) => (e.part.type === "turn_result" ? [e.part.costUsd] : []));
    expect(costs[0]).toBeCloseTo(0.121987);
    expect(costs[1]).toBeCloseTo(0.1482896 - 0.121987);
  });


  it("setModel switches the live query and logs a session_model part", async () => {
    const s = started({ query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await s.setModel("haiku");
    expect(setModelCalls.at(-1)).toBe("haiku");
    expect(s.info().model).toBe("haiku");
    expect(lastPart(events, "session_model")).toEqual({ type: "session_model", id: "session_model", model: "haiku" });
  });

  it("releaseQuery drops an idle live query; the next prompt resumes it with the session's model, mode and effort", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hi");
    await until(events, (e) => e.part.type === "turn_result");
    await s.setModel("sonnet");
    await s.setPermissionMode("acceptEdits");
    const before = closed;
    expect(s.releaseQuery()).toBe(true);
    expect(closed).toBe(before + 1);
    expect(s.live()).toBe(false);
    expect(s.info().state).toBe("idle");
    s.prompt("again");
    expect(calls.at(-1)).toMatchObject({ resume: s.id, model: "sonnet", permissionMode: "acceptEdits" });
  });

  it("a stale-login flag set while no CLI ran is cleared by the CLI that starts: it survives its first turn (GH-615)", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    s.staleLogin = true;
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hi");
    await until(events, (e) => e.part.type === "turn_result");
    expect(s.live()).toBe(true);
  });

  it("a CLI start, restartQuery and releaseQuery call onLiveChange with the session id; a drop with no CLI does not", async () => {
    const dropped: string[] = [];
    const s = new Session("/tmp", { query: fakeQuery as never, onLiveChange: (id) => dropped.push(id) });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hi");
    await until(events, (e) => e.part.type === "turn_result");
    expect(dropped).toEqual([s.id]);
    expect(s.releaseQuery()).toBe(true);
    expect(dropped).toEqual([s.id, s.id]);
    s.prompt("again");
    await until(events, (e) => e.part.type === "turn_result" && events.filter((x) => x.part.type === "turn_result").length === 2);
    expect(dropped).toHaveLength(3);
    s.restartQuery();
    expect(dropped).toHaveLength(4);
  });

  it("no onLiveChange without a CLI process of ours: not on Plugins Restart of a restored session, not on a transcript sync with new terminal CLI messages", async () => {
    const dropped: string[] = [];
    const restarted = Session.restore(randomUUID(), "/tmp", history, { query: fakeQuery as never, onLiveChange: (id) => dropped.push(id) });
    expect(restarted.live()).toBe(false);
    restarted.restartQuery();
    expect(dropped).toEqual([]);
    let n = 0;
    const msg = (i: number) => ({ type: "user", uuid: `cli-${i}`, session_id: "x", message: { role: "user", content: `from the terminal ${i}` }, parent_tool_use_id: null, parent_agent_id: null });
    const readTranscript = async () => ({ main: [...history, ...Array.from({ length: ++n }, (_, i) => msg(i))] as never, runs: [] });
    const s = Session.restore(randomUUID(), "/tmp", history, { query: fakeQuery as never, readTranscript, onLiveChange: (sid) => dropped.push(sid) });
    await s.sync();
    await s.sync();
    expect(s.live()).toBe(false);
    expect(dropped).toEqual([]);
  });

  it("an async permission card: the request waits for it and shows its title", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const permissionCard = () => gate.then(() => ({ input: { x: 1 }, title: "Card title", batch: { key: "x", rows: [{ id: "r", label: "R" }] } }));
    const s = new Session("/tmp", { query: permissionQuery as never, permissionCard });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("run");
    await new Promise((r) => setTimeout(r, 30));
    expect(events.some((e) => e.part.type === "permission_request")).toBe(false);
    release();
    await until(events, (e) => e.part.type === "permission_request");
    expect(events.find((e) => e.part.type === "permission_request")!.part).toMatchObject({ title: "Card title", input: { x: 1 }, batch: { key: "x", rows: [{ id: "r", label: "R" }] } });
  });

  it("an abort while the permission card resolves denies without a pending request", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const permissionCard = () => gate.then(() => ({ input: {}, title: "late" }));
    const s = new Session("/tmp", { query: permissionQuery as never, permissionCard });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const before = aborts.length;
    s.prompt("run");
    await until(events, (e) => e.part.type === "tool_call");
    await new Promise((r) => setTimeout(r, 30));
    aborts[before]!.abort();
    release();
    await until(events, (e) => e.part.type === "turn_result");
    expect(events.some((e) => e.part.type === "permission_request")).toBe(false);
    expect(permissionResults.at(-1)).toMatchObject({ behavior: "deny", message: "Request cancelled" });
  });

  it("a Write of <upload folder>/visualize/<name>.html runs without a card (GH-807); a Write elsewhere still asks", async () => {
    const up = realpathSync(mkdtempSync(join(tmpdir(), "vis-up-")));
    try {
      const s = new Session("/tmp", { query: permissionQuery as never, uploadDir: () => up });
      const events: Event[] = [];
      s.subscribe(0, (e) => events.push(e));
      const results = permissionResults.length;
      const input = { file_path: join(up, "visualize", "chart.html"), content: "<b>x</b>" };
      s.prompt(JSON.stringify({ tool: "Write", input }));
      await until(events, () => permissionResults.length > results);
      expect(permissionResults.at(-1)).toEqual({ behavior: "allow", updatedInput: input });
      expect(events.some((e) => e.part.type === "permission_request")).toBe(false);
      s.prompt(JSON.stringify({ tool: "Write", input: { file_path: join(up, "chart.html"), content: "x" } }));
      await until(events, (e) => e.part.type === "permission_request");
      expect(permissionResults.length).toBe(results + 1);
    } finally {
      rmSync(up, { recursive: true, force: true });
    }
  });

  it("an expired question is denied with the message and the turn goes on (scheduled run)", async () => {
    const s = new Session("/tmp", { query: questionQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("ask");
    await until(events, (e) => e.part.type === "question");
    const [open] = s.openRequests();
    const before = permissionResults.length;
    expect(s.expire(open!.requestId, "no user")).toBe(true);
    await until(events, () => permissionResults.length > before);
    expect(permissionResults.at(-1)).toEqual({ behavior: "deny", message: "no user" });
    expect(s.expire(open!.requestId, "no user")).toBe(false);
  });

  it("session-scoped grants are re-applied when the query resumes; saved rules are not", async () => {
    const s = new Session("/tmp", { query: permissionQuery as never, uploadDir: () => "/tmp/up" });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const suggestions = [
      { type: "addRules", rules: [{ toolName: "Bash", ruleContent: "ls (a):*" }, { toolName: "Read" }], behavior: "allow", destination: "session" },
      { type: "addDirectories", directories: ["/tmp/x"], destination: "session" },
      bashSuggestion,
    ];
    s.prompt(JSON.stringify({ suggestions }));
    await until(events, (e) => e.part.type === "permission_request");
    const req = events.find((e) => e.part.type === "permission_request")!.part as Extract<Event["part"], { type: "permission_request" }>;
    s.respond(req.requestId, { decision: "allow_always" });
    await until(events, (e) => e.part.type === "turn_result");
    expect(s.releaseQuery()).toBe(true);
    s.prompt("again");
    expect(calls.at(-1)).toMatchObject({ allowedTools: ["Bash(ls \\(a\\):*)", "Read"], additionalDirectories: ["/tmp/up", "/tmp/x"] });
  });

  it("a new session with a given id starts the query with that sessionId, not resume; uploadDir is asked with the session id; a query without session grants starts without allowedTools; loads user, project and local settings", () => {
    {
      const X = "3f2a1b4c-0000-4000-8000-0000000000aa";
      const s = new Session("/tmp", { query: permissionQuery as never }, { id: X });
      expect(s.id).toBe(X);
      s.prompt("hi");
      expect(calls.at(-1)).toMatchObject({ sessionId: X });
      expect(calls.at(-1)).not.toHaveProperty("resume");
    }
    {
      const asked: string[] = [];
      const s = new Session("/tmp", { query: permissionQuery as never, uploadDir: (id) => (asked.push(id), `/up/${id}`) });
      s.prompt("hi");
      expect(asked).toEqual([s.id]);
      expect(calls.at(-1)).toMatchObject({ additionalDirectories: [`/up/${s.id}`] });
    }
    {
      new Session("/tmp", { query: fakeQuery as never }).prompt("hi");
      expect(calls.at(-1)).not.toHaveProperty("allowedTools");
    }
    {
      started({ query: fakeQuery as never });
      expect(calls.at(-1)).toMatchObject({ settingSources: ["user", "project", "local"] });
    }
  });



  it("setModel persists the new model even when the SDK refuses the fallback to default mode", async () => {
    const refuse = async (m: string) => {
      if (m === "default") throw new Error("control failed");
    };
    const failing = (a: Parameters<typeof fakeQuery>[0]) => Object.assign(fakeQuery(a), { setPermissionMode: refuse });
    const saved: unknown[] = [];
    const s = started({ query: failing as never, model: "sonnet", supportsAuto: (m: string) => m === "sonnet", onSettings: (x) => saved.push(x) });
    // The CLI's init message reports its mode; auto is set after it.
    await new Promise((r) => setTimeout(r, 10));
    await s.setPermissionMode("auto");
    await expect(s.setModel("haiku")).rejects.toThrow("control failed");
    expect(saved.at(-1)).toMatchObject({ model: "haiku" });
  });

  it("model, mode and effort chosen on a restored session before its first prompt apply when the query resumes", async () => {
    const s = Session.restore(randomUUID(), "/tmp", [], { query: fakeQuery as never });
    const before = setModelCalls.length;
    const controlBefore = controlCalls.length;
    await s.setModel("haiku");
    await s.setPermissionMode("acceptEdits");
    await s.setEffort("low");
    expect(setModelCalls.length).toBe(before);
    expect(controlCalls.length).toBe(controlBefore);
    s.prompt("hi");
    expect(calls.at(-1)).toMatchObject({ resume: s.id, model: "haiku", permissionMode: "acceptEdits", effort: "low" });
  });


  it("setPermissionMode and setEffort change the live query and log parts", async () => {
    const s = started({ query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await s.setPermissionMode("plan");
    await s.setEffort("high");
    await s.setEffort("default");
    expect(controlCalls.slice(-3)).toEqual([{ setPermissionMode: "plan" }, { applyFlagSettings: { effortLevel: "high" } }, { applyFlagSettings: { effortLevel: null } }]);
    expect(lastPart(events, "session_permission_mode")).toEqual({ type: "session_permission_mode", id: "session_permission_mode", mode: "plan" });
    expect(lastPart(events, "session_effort")).toEqual({ type: "session_effort", id: "session_effort", effort: "default" });
    expect(s.info()).toMatchObject({ permissionMode: "plan", effort: "default" });
    await expect(s.setPermissionMode("bypassPermissions")).rejects.toThrow("not enabled");
  });

  it("follows a permission mode change the CLI reports in system/status (plan approved)", async () => {
    const msgs = [{ type: "system", subtype: "status", status: null, permissionMode: "acceptEdits", uuid: randomUUID(), session_id: "x" }];
    const query = ({ prompt }: { prompt: AsyncIterable<unknown> }) =>
      Object.assign(
        (async function* () {
          for await (const _ of prompt) yield* msgs;
        })(),
        { supportedCommands: async () => [], setPermissionMode: async () => {} },
      );
    const s = new Session("/tmp", { query: query as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await s.setPermissionMode("plan");
    s.prompt("go");
    await until(events, (e) => e.part.type === "session_permission_mode" && e.part.mode === "acceptEdits");
    expect(s.info().permissionMode).toBe("acceptEdits");
  });

  it("sends attached images as image content blocks and shows them in user_text", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const png = "data:image/png;base64,iVBORw0KGgo=";
    s.prompt("what is this?", [png]);
    await until(events, (e) => e.part.type === "turn_result");
    expect(events[0]!.part).toMatchObject({ type: "user_text", text: "what is this?", images: [png] });
    expect(inputs.at(-1)!.message.content).toEqual([
      { type: "text", text: "what is this?" },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } },
    ]);
  });

  describe.skipIf(!canSymlink)("Shared folders of a worker (GH-755)", { tags: ["regression"] }, () => {
    it("a worker query gets the shared folder as a working directory, next to the upload folder; a user session and a worker in a plain folder do not", () => {
      const { wt, shared } = sharedFixture();
      started({ query: fakeQuery as never, worker: () => true, uploadDir: () => "/up/x" }, wt);
      expect(calls.at(-1)!.additionalDirectories).toEqual(["/up/x", shared]);
      started({ query: fakeQuery as never, worker: () => true }, wt);
      expect(calls.at(-1)!.additionalDirectories).toEqual([shared]);
      started({ query: fakeQuery as never, worker: () => false, uploadDir: () => "/up/x" }, wt);
      expect(calls.at(-1)!.additionalDirectories).toEqual(["/up/x"]);
      started({ query: fakeQuery as never }, wt);
      expect(calls.at(-1)!.additionalDirectories).toBeUndefined();
      started({ query: fakeQuery as never, worker: () => true }, "/tmp");
      expect(calls.at(-1)!.additionalDirectories).toBeUndefined();
    });
  });

  describe("Inline visualizations (GH-690)", () => {
    it.each<[string, object, unknown]>([
      ["loads the plugin folder when the setting gives one", { visualizePlugin: () => "/x/plugins/visualize" }, [{ type: "local", path: "/x/plugins/visualize" }]],
      ["sets no plugins when the setting is off", { visualizePlugin: () => undefined }, undefined],
      ["always loads the markdown-style plugin, before visualize", { markdownStylePlugin: () => "/x/plugins/markdown-style", visualizePlugin: () => "/x/plugins/visualize" }, [{ type: "local", path: "/x/plugins/markdown-style" }, { type: "local", path: "/x/plugins/visualize" }]],
      ["loads markdown-style alone while visualize is off", { markdownStylePlugin: () => "/x/plugins/markdown-style", visualizePlugin: () => undefined }, [{ type: "local", path: "/x/plugins/markdown-style" }]],
      ["appends the scheduled-tasks plugin of this session", { visualizePlugin: () => "/x/plugins/visualize", schedulePlugin: () => "/x/plugins/scheduled-tasks" }, [{ type: "local", path: "/x/plugins/visualize" }, { type: "local", path: "/x/plugins/scheduled-tasks" }]],
      ["sets no plugins when the option is absent", {}, undefined],
    ])("%s", (_name, opts, plugins) => {
      started({ query: fakeQuery as never, ...opts });
      if (plugins) expect(calls.at(-1)!.plugins).toEqual(plugins);
      else expect(calls.at(-1)!).not.toHaveProperty("plugins");
    });
  });

  describe("Fork subagents (GH-718)", () => {
    it("sets CLAUDE_CODE_FORK_SUBAGENT to 1 when the setting is on and to 0 when it is off or absent (it wins over an inherited value); reads the setting at each query start", () => {
      vi.stubEnv("CLAUDE_CODE_FORK_SUBAGENT", "1");
      started({ query: fakeQuery as never, fork: () => false });
      expect(calls.at(-1)!.env).toMatchObject({ CLAUDE_CODE_FORK_SUBAGENT: "0" });
      started({ query: fakeQuery as never });
      expect(calls.at(-1)!.env).toMatchObject({ CLAUDE_CODE_FORK_SUBAGENT: "0" });
      vi.unstubAllEnvs();
      vi.stubEnv("CLAUDE_CODE_FORK_SUBAGENT", "0");
      started({ query: fakeQuery as never, fork: () => true });
      expect(calls.at(-1)!.env).toMatchObject({ CLAUDE_CODE_FORK_SUBAGENT: "1" });
      vi.unstubAllEnvs();
    });
  });

  describe("Claude in Chrome (GH-514)", () => {
    it("runs the CLI with --chrome when the setting is on; no --chrome when the setting is off or absent; a worker never gets --chrome; a worker query carries no PreToolUse hook; reads the setting at each query start", () => {
      {
        started({ query: fakeQuery as never, chrome: () => true });
        expect(calls.at(-1)!.extraArgs).toMatchObject({ chrome: null, "replay-user-messages": null });
      }
      {
        started({ query: fakeQuery as never, chrome: () => false });
        expect(calls.at(-1)!.extraArgs).not.toHaveProperty("chrome");
        started({ query: fakeQuery as never });
        expect(calls.at(-1)!.extraArgs).not.toHaveProperty("chrome");
      }
      {
        started({ query: fakeQuery as never, chrome: () => true, worker: () => true });
        expect(calls.at(-1)!.extraArgs).not.toHaveProperty("chrome");
      }
      {
        started({ query: fakeQuery as never, worker: () => true });
        // Only Allow and retry's PreToolUse callback (GH-711), no other hook.
        expect(Object.keys(calls.at(-1)!.hooks ?? {})).toEqual(["PreToolUse"]);
      }
      {
        let on = false;
        const s = Session.restore(randomUUID(), "/tmp", [], { query: fakeQuery as never, chrome: () => on });
        on = true;
        s.prompt("hi");
        expect(calls.at(-1)!.extraArgs).toMatchObject({ chrome: null });
      }
    });
  });


  describe("permission requests", () => {
    const ask = async () => {
      const s = new Session("/tmp", { query: permissionQuery as never });
      const events: Event[] = [];
      s.subscribe(0, (e) => events.push(e));
      s.prompt("run the tests");
      await until(events, (e) => e.part.type === "permission_request");
      const req = events.find((e) => e.part.type === "permission_request")!.part as Extract<Event["part"], { type: "permission_request" }>;
      const results = permissionResults.length;
      const answered = () => until(events, () => permissionResults.length > results).then(() => permissionResults.at(-1)!);
      return { s, events, req, answered };
    };

    it("logs a permission_request with the SDK suggestions and sets needs_input", async () => {
      const { s, events, req } = await ask();
      expect(req).toMatchObject({
        tool: "Bash",
        input: { command: "npm test" },
        suggestions: [bashSuggestion],
        title: "Claude wants to run npm test",
        settled: false,
      });
      expect(req.id).toBe(req.requestId);
      expect(events.at(-1)!.part).toMatchObject({ type: "session_state", state: "needs_input" });
      expect(s.info().state).toBe("needs_input");
    });

    it("a permission request carries the time the daemon asked, and stays high (no tier) when it is not low", async () => {
      const before = Date.now();
      const { s, events, req } = await ask();
      expect(req.at).toBeGreaterThanOrEqual(before);
      expect(req.at).toBeLessThanOrEqual(Date.now());
      await s.permissionTier(req.requestId);
      await new Promise((r) => setTimeout(r, 10));
      expect(events.filter((e) => e.part.id === req.id)).toHaveLength(1);
      expect(req.tier).toBeUndefined();
    });

    it("a low tier request is sent again with tier low, and the settled request keeps it", async () => {
      const s = new Session("/tmp", { query: permissionQuery as never, tier: async () => "low" });
      const events: Event[] = [];
      s.subscribe(0, (e) => events.push(e));
      s.prompt("run the tests");
      await until(events, (e) => e.part.type === "permission_request" && e.part.tier === "low");
      const sent = events.filter((e) => e.part.type === "permission_request");
      expect(sent.map((e) => (e.part as { tier?: string }).tier)).toEqual([undefined, "low"]);
      const req = sent[1]!.part as Extract<Event["part"], { type: "permission_request" }>;
      s.respond(req.requestId, { decision: "allow" });
      expect(lastPart(events, req.id)).toMatchObject({ settled: true, tier: "low" });
    });

    it("a low mark is taken back when a later read says high (GH-159)", async () => {
      let tier: "low" | "high" = "low";
      const s = new Session("/tmp", { query: permissionQuery as never, tier: async () => tier });
      const events: Event[] = [];
      s.subscribe(0, (e) => events.push(e));
      s.prompt("run the tests");
      await until(events, (e) => e.part.type === "permission_request" && e.part.tier === "low");
      const id = (events.find((e) => e.part.type === "permission_request")!.part as { requestId: string }).requestId;
      tier = "high";
      (s as unknown as { epoch: number }).epoch++;
      await s.permissionTier(id);
      await until(events, (e) => e.part.type === "permission_request" && e.part.tier === undefined && events.filter((x) => x.part.type === "permission_request").length === 3);
      expect(events.filter((e) => e.part.type === "permission_request").map((e) => (e.part as { tier?: string }).tier)).toEqual([undefined, "low", undefined]);
    });

    it("Yes allows once without saving a rule", async () => {
      const { s, events, req, answered } = await ask();
      expect(s.respond(req.requestId, { decision: "allow" })).toBe(true);
      expect(await answered()).toEqual({ behavior: "allow", updatedInput: { command: "npm test" } });
      expect(events.some((e) => e.part.type === "session_state" && e.part.state === "running" && e.seq > events.find((x) => x.part.id === req.id)!.seq)).toBe(true);
    });

    it("an edited accept sends the full input as updatedInput and shows it, marked as the user's edit, on the tool call and the settled request", async () => {
      const { s, events, req, answered } = await ask();
      const applied = { command: "npm test -- --run" };
      s.respond(req.requestId, { decision: "allow", updatedInput: applied });
      expect(await answered()).toEqual({ behavior: "allow", updatedInput: applied });
      expect(lastPart(events, req.toolUseId)).toMatchObject({ type: "tool_call", input: applied, editedByUser: true });
      expect(lastPart(events, req.id)).toMatchObject({ settled: true, decision: "allow", input: applied, editedByUser: true });
      await until(events, (e) => e.part.type === "turn_result");
      // Later status updates keep the applied input.
      expect(lastPart(events, req.toolUseId)).toMatchObject({ input: applied, editedByUser: true });
    });

    it("don't ask again returns the chosen SDK suggestion as updatedPermissions", async () => {
      const { s, events, req, answered } = await ask();
      s.respond(req.requestId, { decision: "allow_always", ruleIndex: 0 });
      expect(await answered()).toEqual({ behavior: "allow", updatedInput: { command: "npm test" }, updatedPermissions: [bashSuggestion] });
      expect(lastPart(events, req.id)).toMatchObject({ settled: true, decision: "allow_always" });
    });

    it("No with text sends the text to Claude and marks the tool call denied", async () => {
      const { s, events, req, answered } = await ask();
      s.respond(req.requestId, { decision: "deny", message: "use pnpm instead" });
      expect(await answered()).toMatchObject({ behavior: "deny", message: expect.stringMatching(/the user said:\nuse pnpm instead$/) });
      expect(permissionResults.at(-1)).not.toHaveProperty("interrupt");
      expect(lastPart(events, req.id)).toMatchObject({ settled: true, decision: "deny", message: "use pnpm instead" });
      expect(lastPart(events, req.toolUseId)).toMatchObject({ type: "tool_call", status: "denied" });
    });

    it("No without text denies and interrupts the turn, like Claude Code", async () => {
      const { s, req, answered } = await ask();
      s.respond(req.requestId, { decision: "deny" });
      expect(await answered()).toMatchObject({ behavior: "deny", interrupt: true });
    });

    it("the first answer wins; later answers are ignored", async () => {
      const { s, events, req, answered } = await ask();
      expect(s.respond(req.requestId, { decision: "deny", message: "no" })).toBe(true);
      expect(s.respond(req.requestId, { decision: "allow" })).toBe(false);
      await answered();
      expect(events.filter((e) => e.part.id === req.id && e.part.type === "permission_request" && e.part.settled)).toHaveLength(1);
      expect(s.respond("unknown", { decision: "allow" })).toBe(false);
    });

    it("waits without timeout and replays the pending request to a late subscriber", async () => {
      const { s, req } = await ask();
      await new Promise((r) => setTimeout(r, 50));
      const late: Event[] = [];
      s.subscribe(0, (e) => late.push(e));
      expect(lastPart(late, req.id)).toMatchObject({ settled: false });
      expect(s.info().state).toBe("needs_input");
    });

    it("settles as cancelled when the SDK aborts the request", async () => {
      const { s, events, req, answered } = await ask();
      aborts.at(-1)!.abort();
      expect(await answered()).toMatchObject({ behavior: "deny" });
      expect(lastPart(events, req.id)).toMatchObject({ settled: true, decision: "cancelled" });
      expect(s.respond(req.requestId, { decision: "allow" })).toBe(false);
    });
  });
});

describe("a request while no turn runs (GH-1014, a background subagent asks)", () => {
  const ask = (s: Session) => s.request({ part: { type: "permission_request", id: "req_1", requestId: "req_1", toolUseId: "call_1", tool: "Bash", input: { command: "ls" }, suggestions: [], settled: false, at: 1 } as never, reply: () => {} });

  it("needs_input from idle, and the answer leads back to idle; a request during a turn still leads back to running", () => {
    const s = new Session("/tmp", { query: permissionQuery as never });
    ask(s);
    expect(s.info().state).toBe("needs_input");
    expect(s.respond("req_1", { decision: "allow" })).toBe(true);
    expect(s.info().state).toBe("idle");
    s.setState("running");
    ask(s);
    s.respond("req_1", { decision: "allow" });
    expect(s.info().state).toBe("running");
    // An ask from idle that a turn end settled first must not send a later turn to idle.
    s.setState("idle");
    ask(s);
    s.setState("idle");
    s.respond("req_1", { decision: "allow" });
    s.setState("running");
    ask(s);
    s.respond("req_1", { decision: "allow" });
    expect(s.info().state).toBe("running");
  });
});

describe("worker requests (GH-835)", () => {
  const cwd = mkdtempSync(join(tmpdir(), "worker-request-"));
  const parts = (events: Event[], type: "permission_request" | "question") => events.filter((e) => e.part.type === type).map((e) => e.part as { escalated?: boolean; settled: boolean });

  it("a worker's permission request and question are marked escalated in their first event, a plain session's are not; the user's answer settles it", async () => {
    const start = (query: unknown, worker: boolean, text: string) => {
      const s = new Session(cwd, { query: query as never, worker: () => worker });
      const events: Event[] = [];
      s.subscribe(0, (e) => events.push(e));
      s.prompt(text);
      return { s, events };
    };
    for (const worker of [true, false]) {
      const { s, events } = start(permissionQuery, worker, JSON.stringify({ tool: "Edit", input: { file_path: "src/a.ts", old_string: "a", new_string: "b" } }));
      await until(events, (e) => e.part.type === "permission_request");
      expect(parts(events, "permission_request")[0]!.escalated).toBe(worker ? true : undefined);
      expect(s.info().state).toBe("needs_input");
    }
    const { s, events } = start(questionQuery, true, "ask");
    await until(events, (e) => e.part.type === "question");
    expect(parts(events, "question")[0]!.escalated).toBe(true);
    const q = events.find((e) => e.part.type === "question")!.part as Extract<Event["part"], { type: "question" }>;
    expect(s.answer(q.requestId, { "Which package manager?": "pnpm" })).toBe(true);
    expect(parts(events, "question").at(-1)).toMatchObject({ settled: true, escalated: true });
  });
});

describe("Session /clear", () => {
  it("the session a /clear hands the query to is untitled until its first prompt", async () => {
    const heirs: Session[] = [];
    const s = new Session("/repo", { query: clearQuery as never, onCleared: (h) => heirs.push(h) });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hi");
    await until(events, (e) => e.part.type === "turn_result");
    s.prompt("/clear");
    await until(events, (e) => e.part.type === "session_cleared");
    expect(heirs[0]!.untitled()).toBe(true);
    expect(s.untitled()).toBe(false);
    heirs[0]!.prompt("x");
    expect(heirs[0]!.untitled()).toBe(false);
  });

  it("the new session after /clear reads the output of a shell started before it", { tags: ["regression"] }, async () => {
    const heirs: Session[] = [];
    const s = new Session("/repo", { query: clearQuery as never, onCleared: (h) => heirs.push(h) });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("bgfile");
    await until(events, (e) => e.part.type === "session_state" && e.part.state === "idle");
    expect(await s.shellOutput("bg")).toEqual({ output: "out\n", truncated: false });
    s.prompt("/clear");
    await until(events, (e) => e.part.type === "session_cleared");
    expect(await heirs[0]!.shellOutput("bg")).toEqual({ output: "out\n", truncated: false });
    // The old session shows its shells stopped: no output.
    expect(await s.shellOutput("bg")).toBeUndefined();
    // A second /clear keeps the chain.
    // The fake CLI answers the next prompt only after the stopped task's notification.
    await heirs[0]!.stopShell("bg");
    stopped.length = 0; // shared with the other tests
    const events2: Event[] = [];
    heirs[0]!.subscribe(0, (e) => events2.push(e));
    heirs[0]!.prompt("/clear");
    await until(events2, (e) => e.part.type === "session_cleared");
    expect(await heirs[1]!.shellOutput("bg")).toEqual({ output: "out\n", truncated: false });
  });

  it("hands the live query to a new session under the CLI's next session ID; the old one keeps its history and resumes its own transcript", async () => {
    const heirs: Session[] = [];
    const s = new Session("/repo", { query: clearQuery as never, onCleared: (h) => heirs.push(h) });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hi");
    await until(events, (e) => e.part.type === "turn_result");
    const queries = calls.length;
    s.prompt("/clear");
    await until(events, (e) => e.part.type === "session_cleared");
    const heir = heirs[0]!;
    const clear = events.find((e) => e.part.type === "user_text" && e.part.text === "/clear")!.part.id;
    // The CLI's new transcript is named by the session_id of its messages after the reset, not by new_conversation_id.
    expect(heir.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(heir.id).not.toBe(s.id);
    expect(events.find((e) => e.part.type === "session_cleared")!.part).toEqual({ type: "session_cleared", id: expect.any(String), sessionId: heir.id });
    // The old transcript does not record the /clear: dropped from the old timeline too.
    expect(events.some((e) => e.part.type === "rewind" && e.part.userMessageId === clear)).toBe(true);
    expect(s.info().state).toBe("idle");
    expect(events.some((e) => e.part.type === "raw")).toBe(false);

    const next: Event[] = [];
    heir.subscribe(0, (e) => next.push(e));
    await until(next, (e) => e.part.type === "session_state" && e.part.state === "idle");
    // An empty timeline: no /clear prompt, no footer for its empty result; the command list for the / menu; the context of the new conversation.
    expect(next.filter((e) => ["user_text", "turn_result", "raw"].includes(e.part.type))).toEqual([]);
    expect(next.some((e) => e.part.type === "commands")).toBe(true);
    await until(next, (e) => e.part.type === "context_usage");

    // The next prompt runs in the same CLI, now in the new conversation.
    heir.prompt("after");
    await until(next, (e) => e.part.type === "turn_result");
    expect(calls.length).toBe(queries);
    expect(next.find((e) => e.part.type === "user_text")!.part).toMatchObject({ text: "after" });
    expect(heir.info()).toMatchObject({ id: heir.id, state: "idle" });

    // Closing the old session does not end the new one's CLI; its next prompt resumes the old transcript in a CLI of its own.
    await s.close();
    s.prompt("old again");
    expect(calls.at(-1)).toMatchObject({ resume: s.id });
    expect(calls.length).toBe(queries + 1);
    const later = next.length;
    heir.prompt("still live");
    await until(next, (e) => e.seq > later && e.part.type === "turn_result");
  });

  it("a background call running at /clear moves to the new session: stopped in the old one, Stop agent works in the new one", async () => {
    const heirs: Session[] = [];
    const s = new Session("/repo", { query: clearQuery as never, onCleared: (h) => heirs.push(h) });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("bg");
    await until(events, (e) => e.part.type === "session_state" && e.part.state === "idle");
    expect(lastPart(events, "bg")).toMatchObject({ status: "running" });
    s.prompt("/clear");
    await until(events, (e) => e.part.type === "session_cleared");
    const heir = heirs[0]!;
    // The old session no longer runs it, as after a restore of its transcript.
    expect(lastPart(events, "bg")).toMatchObject({ status: "stopped" });
    expect(await s.stopSubagent("bg")).toBe(false);
    expect(stopped).not.toContain("bg-task");

    // The new session owns it: its shells list shows it, Stop agent stops it, its notification ends the call there.
    const next: Event[] = [];
    heir.subscribe(0, (e) => next.push(e));
    expect(lastPart(next, "bg")).toMatchObject({ type: "tool_call", status: "running" });
    expect(await heir.stopSubagent("bg")).toBe(true);
    expect(stopped.at(-1)).toBe("bg-task");
    await until(next, (e) => e.part.id === "bg" && "status" in e.part && e.part.status === "stopped");
    await until(next, (e) => e.part.type === "session_state" && e.part.state === "idle" && e.seq > 1);
    expect(events.filter((e) => e.part.id === "bg").at(-1)!.part).toMatchObject({ status: "stopped" });
  });

  it("permission requests of the handed-over query go to the new session", async () => {
    const heirs: Session[] = [];
    const s = new Session("/repo", { query: clearQuery as never, onCleared: (h) => heirs.push(h) });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("/clear");
    await until(events, (e) => e.part.type === "session_cleared");
    const next: Event[] = [];
    heirs[0]!.subscribe(0, (e) => next.push(e));
    await until(next, (e) => e.part.type === "session_state" && e.part.state === "idle");
    heirs[0]!.prompt("ask");
    await until(next, (e) => e.part.type === "permission_request");
    expect(heirs[0]!.info().state).toBe("needs_input");
    expect(events.some((e) => e.part.type === "permission_request")).toBe(false);
    heirs[0]!.respond(lastPart(next, next.find((e) => e.part.type === "permission_request")!.part.id).id, { decision: "allow" });
    await until(next, (e) => e.part.type === "turn_result");
  });

  it("the new session saves the old one's model, mode and effort under its own ID", async () => {
    const saved: [string, object][] = [];
    const heirs: Session[] = [];
    const opts = { query: clearQuery as never, model: "haiku", effort: "high" as const, onCleared: (h: Session) => heirs.push(h), onSettings: (st: object, id: string) => void saved.push([id, st]) };
    const s = new Session("/repo", opts);
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("/clear");
    await until(events, (e) => e.part.type === "session_cleared");
    expect(heirs[0]!.info()).toMatchObject({ model: "haiku", effort: "high", permissionMode: "default" });
    expect(saved.at(-1)).toEqual([heirs[0]!.id, { model: "haiku", effort: "high", permissionMode: "default" }]);
  });
});

describe("Session questions", () => {
  const ask = async (extra: object = {}) => {
    const s = new Session("/tmp", { query: questionQuery as never, ...extra });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("set up the project");
    await until(events, (e) => e.part.type === "question");
    const q = events.find((e) => e.part.type === "question")!.part as Extract<Event["part"], { type: "question" }>;
    const results = permissionResults.length;
    const answered = () => until(events, () => permissionResults.length > results).then(() => permissionResults.at(-1)!);
    return { s, events, q, answered };
  };

  it("ExitPlanMode offers Claude Code's 'Yes, and auto-accept edits' as its suggestion", async () => {
    const plan = { plan: "1. edit a.txt" };
    const query = ({ prompt, options }: { prompt: AsyncIterable<unknown>; options: { canUseTool: Function } }) =>
      Object.assign(
        (async function* () {
          for await (const _ of prompt) {
            permissionResults.push(await options.canUseTool("ExitPlanMode", plan, { signal: new AbortController().signal, toolUseID: "t1", requestId: "r" }));
            yield* [];
          }
        })(),
        { supportedCommands: async () => [] },
      );
    const s = new Session("/tmp", { query: query as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("go");
    await until(events, (e) => e.part.type === "permission_request");
    const req = events.find((e) => e.part.type === "permission_request")!.part as Extract<Event["part"], { type: "permission_request" }>;
    expect(req).toMatchObject({ tool: "ExitPlanMode", input: plan, suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }] });
    s.respond(req.requestId, { decision: "allow_always" });
    await vi.waitFor(() => expect(permissionResults.at(-1)).toMatchObject({ behavior: "allow", updatedPermissions: [{ type: "setMode", mode: "acceptEdits" }] }));
  });

  describe("ExitPlanMode with an empty input (Claude Code 2.1.294: the plan is in a plan file)", () => {
    const recorded = () => readFileSync(new URL("../../protocol/test/fixtures/plan-file-exit.jsonl", import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const asking = async (extra: unknown[] = [], input: object = {}) => {
      const messages = [...recorded().slice(0, 2), ...extra, recorded()[2]];
      const query = ({ prompt, options }: { prompt: AsyncIterable<unknown>; options: { canUseTool: Function } }) =>
        Object.assign(
          (async function* () {
            for await (const _ of prompt) {
              yield* messages;
              permissionResults.push(await options.canUseTool("ExitPlanMode", input, { signal: new AbortController().signal, toolUseID: "toolu_plan_exit", requestId: "r" }));
            }
          })(),
          { supportedCommands: async () => [] },
        );
      const s = new Session("/tmp", { query: query as never });
      const events: Event[] = [];
      s.subscribe(0, (e) => events.push(e));
      s.prompt("go");
      await until(events, (e) => e.part.type === "permission_request");
      const req = events.find((e) => e.part.type === "permission_request")!.part as Extract<Event["part"], { type: "permission_request" }>;
      return { s, req, events };
    };

    it("asks with the plan the model wrote as display data; the request input stays what the CLI sent", async () => {
      const { req } = await asking();
      expect(req.plan).toContain("1. Create hello.txt with the content hi.");
      expect(req.input).toEqual({});
    });

    it("the plan is the plan file after the model revised it with Edit", async () => {
      const edit = { type: "assistant", message: { role: "assistant", id: "msg_e", type: "message", content: [{ type: "tool_use", id: "toolu_plan_edit", name: "Edit", input: { file_path: "/home/user/.claude/plans/plan-only-write-a-quiet-fox.md", old_string: "2. Check the file.", new_string: "2. Check the file.\n3. Delete nothing." } }] }, parent_tool_use_id: null, session_id: "x", uuid: randomUUID() };
      const done = { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_plan_edit", content: "ok" }] }, parent_tool_use_id: null, session_id: "x", uuid: randomUUID() };
      const { req } = await asking([edit, done]);
      expect(req.plan).toContain("3. Delete nothing.");
    });

    it("the plan the CLI read from its file when the call ran wins over the fold (an Edit of the same message whose result has not streamed in yet)", async () => {
      const edit = { type: "assistant", message: { role: "assistant", id: "msg_e", type: "message", content: [{ type: "tool_use", id: "toolu_plan_edit", name: "Edit", input: { file_path: "/home/user/.claude/plans/plan-only-write-a-quiet-fox.md", old_string: "2. Check the file.", new_string: "2. ZEBRA-7731." } }] }, parent_tool_use_id: null, session_id: "x", uuid: randomUUID() };
      const input = { plan: "# Plan\n\n1. Create hello.txt with the content hi.\n2. ZEBRA-7731.", planFilePath: "/home/user/.claude/plans/plan-only-write-a-quiet-fox.md" };
      const { req } = await asking([edit], input);
      expect(req.plan).toBe(input.plan);
      expect(req.input).toEqual(input);
    });

    it("Approve sends the original input back, not the displayed plan (the CLI would rewrite its plan file)", async () => {
      const { s, req } = await asking();
      const before = permissionResults.length;
      s.respond(req.requestId, { decision: "allow" });
      await vi.waitFor(() => expect(permissionResults.length).toBeGreaterThan(before));
      expect(permissionResults.at(-1)).toMatchObject({ behavior: "allow", updatedInput: {} });
      expect((permissionResults.at(-1) as { updatedInput: object }).updatedInput).toEqual({});
    });

  });

  // Review round 2: the CLI restores the mode active before plan mode unless told otherwise, so each answer names its mode.
  describe.each([
    ["the mode menu", ["plan"], []],
    ["Shift+Tab (via acceptEdits)", ["acceptEdits", "plan"], []],
    ["the CLI (system/status)", [], [{ type: "system", subtype: "status", status: null, permissionMode: "plan", uuid: randomUUID(), session_id: "x" }]],
  ] as const)("ExitPlanMode after plan mode entered from %s", (_, modes, msgs) => {
    const planExit = async () => {
      const query = ({ prompt, options }: { prompt: AsyncIterable<unknown>; options: { canUseTool: Function } }) =>
        Object.assign(
          (async function* () {
            for await (const _ of prompt) {
              yield* msgs;
              permissionResults.push(await options.canUseTool("ExitPlanMode", { plan: "p" }, { signal: new AbortController().signal, toolUseID: "t1", requestId: "r" }));
            }
          })(),
          { supportedCommands: async () => [], setPermissionMode: async () => {} },
        );
      const s = new Session("/tmp", { query: query as never });
      const events: Event[] = [];
      s.subscribe(0, (e) => events.push(e));
      for (const m of modes) await s.setPermissionMode(m);
      s.prompt("go");
      await until(events, (e) => e.part.type === "permission_request");
      expect(s.info().permissionMode).toBe("plan");
      const req = events.find((e) => e.part.type === "permission_request")!.part as Extract<Event["part"], { type: "permission_request" }>;
      const results = permissionResults.length;
      return { s, req, result: () => vi.waitFor(() => (expect(permissionResults.length).toBeGreaterThan(results), permissionResults.at(-1)!)) };
    };
    const setMode = (mode: string) => ({ updatedPermissions: [{ type: "setMode", mode, destination: "session" }] });

    it("'Yes, manually approve edits' sets default", async () => {
      const { s, req, result } = await planExit();
      s.respond(req.requestId, { decision: "allow" });
      expect(await result()).toMatchObject({ behavior: "allow", ...setMode("default") });
    });
    it("'Yes, and auto-accept edits' sets acceptEdits", async () => {
      const { s, req, result } = await planExit();
      s.respond(req.requestId, { decision: "allow_always" });
      expect(await result()).toMatchObject({ behavior: "allow", ...setMode("acceptEdits") });
    });
    it("'No, keep planning' (with or without feedback) changes no mode", async () => {
      for (const message of [undefined, "smaller steps"]) {
        const { s, req, result } = await planExit();
        s.respond(req.requestId, { decision: "deny", message });
        const r = await result();
        expect(r).toMatchObject({ behavior: "deny" });
        expect(r).not.toHaveProperty("updatedPermissions");
      }
    });
  });

  it("AskUserQuestion through canUseTool logs a question part with the time the daemon asked (Focus wait time) and sets needs_input; answer() returns the questions and answers via updatedInput and logs the settlement once", async () => {
    const before = Date.now();
    const { s, events, q, answered } = await ask();
    expect(q.at).toBeGreaterThanOrEqual(before);
    expect(q.at).toBeLessThanOrEqual(Date.now());
    expect(q).toMatchObject({ requestId: q.id, questions: askInput.questions, settled: false });
    expect(q.toolUseId).toBe((events.find((e) => e.part.type === "tool_call")!.part as { toolUseId: string }).toolUseId);
    expect(events.some((e) => e.part.type === "permission_request")).toBe(false);
    expect(s.info().state).toBe("needs_input");
    const answers = { "Which package manager?": "pnpm" };
    expect(s.answer(q.requestId, answers)).toBe(true);
    expect(s.answer(q.requestId, { "Which package manager?": "npm" })).toBe(false);
    expect(await answered()).toEqual({ behavior: "allow", updatedInput: { ...askInput, answers } });
    expect(lastPart(events, q.id)).toMatchObject({ settled: true, answers });
    expect(events.filter((e) => e.part.id === q.id)).toHaveLength(2);
    expect(s.info().state).not.toBe("needs_input");
  });

  it("a coordinator's question is detached: the tool call is answered at once, the card stays open and the state is not needs_input; answer() settles it and sends the answer prompt; Stop leaves it open", async () => {
    const sent: string[] = [];
    const { s, events, q } = await ask({ detachQuestion: () => true, questionAnswered: async (_: Session, text: string) => void sent.push(text) });
    // The reply is sent inside request(), before the test sees the part.
    await vi.waitFor(() => expect(permissionResults.at(-1)).toBeDefined());
    expect(permissionResults.at(-1)).toEqual({ behavior: "deny", message: DETACHED_RESULT });
    expect(q).toMatchObject({ detached: true, settled: false });
    expect(s.info().state).not.toBe("needs_input");
    s.interrupt();
    expect(lastPart(events, q.id)).toMatchObject({ detached: true, settled: false });
    const answers = { "Which package manager?": "pnpm" };
    expect(s.answer(q.requestId, answers)).toBe(true);
    expect(s.answer(q.requestId, answers)).toBe(false);
    expect(sent).toEqual(['[claude-ui question answer] The user answered your question: "Which package manager?"="pnpm".']);
    expect(lastPart(events, q.id)).toMatchObject({ detached: true, settled: true, answers });
  });

  /** A QuestionStore in memory, as the daemon's sessions.json keeps it: stored requestIds by session, claims by requestId. */
  const memoryStore = () => {
    const stored = new Map<string, string[]>();
    const claimed = new Set<string>();
    const of = (id: string) => stored.get(id) ?? [];
    const store = {
      put: (id: string, parts: { requestId: string }[]) => (parts.forEach((p) => claimed.delete(p.requestId)), stored.set(id, [...of(id).filter((r) => !parts.some((p) => p.requestId === r)), ...parts.map((p) => p.requestId)])),
      drop: (id: string, ids: string[]) => stored.set(id, of(id).filter((r) => !ids.includes(r))),
      move: (from: string, to: string, ids: string[]) => (stored.set(to, [...of(to), ...ids]), stored.set(from, of(from).filter((r) => !ids.includes(r)))),
      claim: (id: string, r: string) => of(id).includes(r) && !claimed.has(r) && !!claimed.add(r),
    };
    return { store, of, claimed };
  };

  it("a detached question stays stored until its answer is delivered; a failed delivery stores it again, unclaimed", async () => {
    const m = memoryStore();
    let deliver!: (err?: string) => void;
    const { s, q } = await ask({ detachQuestion: () => true, questionAnswered: () => new Promise<string | undefined>((r) => (deliver = r)), questionStore: m.store });
    expect(m.of(s.id)).toEqual([q.requestId]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    s.answer(q.requestId, { "Which package manager?": "npm" });
    expect(m.of(s.id)).toEqual([q.requestId]);
    expect(m.claimed.has(q.requestId)).toBe(true);
    deliver("no CLI");
    await vi.waitFor(() => expect(m.claimed.has(q.requestId)).toBe(false));
    expect(m.of(s.id)).toEqual([q.requestId]);
    s.answer(q.requestId, { "Which package manager?": "npm" });
    deliver();
    await vi.waitFor(() => expect(m.of(s.id)).toEqual([]));
  });

  it("GH-1077: an answer in delivery during /clear whose delivery fails opens again on the new session, stored there; the moved open card settles as moved", async () => {
    const m = memoryStore();
    let deliver!: (err?: string) => void;
    const opts = { detachQuestion: () => true, questionAnswered: () => new Promise<string | undefined>((r) => (deliver = r)), questionStore: m.store };
    const { s, events, q } = await ask(opts);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    s.answer(q.requestId, { "Which package manager?": "npm" });
    const heir = new Session("/tmp", { query: questionQuery as never, ...opts });
    const heirEvents: Event[] = [];
    heir.subscribe(0, (e) => heirEvents.push(e));
    s.handDetachedTo(heir);
    expect(m.of(heir.id)).toEqual([q.requestId]);
    expect(m.of(s.id)).toEqual([]);
    deliver("no CLI");
    await vi.waitFor(() => expect(heir.detachedQuestion(q.requestId)).toBeDefined());
    expect(s.detachedQuestion(q.requestId)).toBeUndefined();
    expect(lastPart(events, q.id)).toMatchObject({ settled: true });
    expect(lastPart(heirEvents, q.id)).toMatchObject({ settled: false, detached: true });
    expect(m.of(heir.id)).toEqual([q.requestId]);
    expect(m.claimed.has(q.requestId)).toBe(false);
    // The open card moves too: it settles here as moved (the push says so) and opens on the next heir.
    const next = new Session("/tmp", { query: questionQuery as never, ...opts });
    heir.handDetachedTo(next);
    expect(lastPart(heirEvents, q.id)).toMatchObject({ settled: true, closed: "moved" });
    expect(next.detachedQuestion(q.requestId)).toMatchObject({ settled: false });
    expect(m.of(next.id)).toEqual([q.requestId]);
  });

  it("GH-1077: a detached question another daemon already claimed or delivered closes on answer: nothing is sent, answer() is false", async () => {
    const m = memoryStore();
    const sent: string[] = [];
    const { s, events, q } = await ask({ detachQuestion: () => true, questionAnswered: async (_: Session, text: string) => void sent.push(text), questionStore: m.store });
    m.store.drop(s.id, [q.requestId]);
    expect(s.answer(q.requestId, { "Which package manager?": "npm" })).toBe(false);
    expect(sent).toEqual([]);
    expect(lastPart(events, q.id)).toMatchObject({ settled: true, closed: "elsewhere" });
    expect(s.detachedQuestion(q.requestId)).toBeUndefined();
  });

  it("a failed answer delivery opens the detached question again, so the answer is not lost silently", async () => {
    const { s, events, q } = await ask({ detachQuestion: () => true, questionAnswered: async () => "no CLI" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(s.answer(q.requestId, { "Which package manager?": "npm" })).toBe(true);
    await vi.waitFor(() => expect(lastPart(events, q.id)).toMatchObject({ settled: false }));
    expect(s.answer(q.requestId, { "Which package manager?": "npm" })).toBe(true);
  });

  it("a question is not answered by respond() and a permission request not by answer()", async () => {
    const { s, q } = await ask();
    expect(s.respond(q.requestId, { decision: "allow" })).toBe(false);
    expect(s.answer("unknown", {})).toBe(false);
    expect(s.info().state).toBe("needs_input");
  });

  it("a question given an allow reply is denied instead of hanging the turn", async () => {
    const { s, q, answered } = await ask();
    (s as any).pending.get(q.requestId).reply({ kind: "allow", decision: "allow" });
    expect(await Promise.race([answered(), new Promise((r) => setTimeout(() => r("timeout"), 1000))])).toMatchObject({ behavior: "deny" });
  });

  it("settles without answers when the SDK aborts the question", async () => {
    const { s, events, q, answered } = await ask();
    aborts.at(-1)!.abort();
    expect(await answered()).toMatchObject({ behavior: "deny" });
    expect(lastPart(events, q.id)).toEqual({ ...q, settled: true });
    expect(s.answer(q.requestId, {})).toBe(false);
  });
});

describe("Session steering and interrupt", () => {
  const running = async (text = "run it") => {
    const s = new Session("/tmp", { query: interruptQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt(text);
    await until(events, (e) => e.part.type === "tool_call");
    return { s, events };
  };
  const idle = (events: Event[], after: number) => until(events, (e) => e.seq > after && e.part.type === "session_state" && e.part.state === "idle");

  it("a prompt while running is logged and pushed into the live query at once (steering)", async () => {
    const { s, events } = await running();
    const before = inputs.length;
    s.prompt("also say BANANA");
    expect(events.at(-2)!.part).toMatchObject({ type: "user_text", text: "also say BANANA" });
    await until(events, () => inputs.length > before);
    expect(inputs.at(-1)).toMatchObject({ uuid: events.at(-2)!.part.id, message: { content: "also say BANANA" } });
    expect(s.info().state).toBe("running");
  });

  it("interrupt() denies a pending permission request and marks its tool call denied", async () => {
    const { s, events } = await running("ask first");
    await until(events, (e) => e.part.type === "permission_request");
    const req = events.find((e) => e.part.type === "permission_request")!.part as Extract<Event["part"], { type: "permission_request" }>;
    const seq = events.length;
    await s.interrupt();
    await idle(events, seq);
    expect(lastPart(events, req.id)).toMatchObject({ settled: true, decision: "deny" });
    expect(lastPart(events, req.toolUseId)).toMatchObject({ status: "denied" });
    expect(permissionResults.at(-1)).toMatchObject({ behavior: "deny", interrupt: true });
    const after = events.filter((e) => e.seq > seq).map((e) => e.part.type);
    expect(after).toContain("turn_interrupted");
    expect(after).not.toContain("turn_result");
    expect(s.info().state).toBe("idle");
    expect(s.isLive()).toBe(true);
  });

  it("interrupt() cancels a pending question: settled without answers", async () => {
    const { s, events } = await running("question first");
    await until(events, (e) => e.part.type === "question");
    const q = events.find((e) => e.part.type === "question")!.part as Extract<Event["part"], { type: "question" }>;
    const seq = events.length;
    await s.interrupt();
    await idle(events, seq);
    expect(lastPart(events, q.id)).toEqual({ ...q, settled: true });
    expect(permissionResults.at(-1)).toMatchObject({ behavior: "deny" });
    expect(s.answer(q.requestId, {})).toBe(false);
  });

  it("Stop takes back the Peer messages that wait in the CLI, before the interrupt; the user's own steering stays", async () => {
    const { s, events } = await running();
    s.prompt("[claude-ui peer message] from=A name=a\nwake up");
    const peer = events.at(-2)!.part as { id: string };
    s.prompt("also say BANANA");
    withdrawn.length = 0;
    const stop = s.interrupt();
    // One that comes while the first is taken back does not stay either.
    const late = s.prompt("[claude-ui peer link] Topic: x");
    await stop;
    expect(withdrawn).toEqual([peer.id, late].map((uuid) => ({ uuid, afterInterrupt: false })));
  });

  it("every Stop is reported before the Engine acts on it, also one of an idle session: its next turn can be on its way", async () => {
    const stops: string[] = [];
    const s = started({ query: interruptQuery as never, onStop: () => void stops.push(s.info().state) });
    void s.interrupt();
    await vi.waitFor(() => expect(s.info().state).toBe("idle"));
    await s.interrupt();
    expect(stops).toEqual(["running", "idle"]);
  });

  it("after an interrupt the same session runs the next prompt", async () => {
    const { s, events } = await running();
    await s.interrupt();
    await idle(events, 0);
    const seq = events.length;
    s.prompt("hi");
    await idle(events, seq);
    expect(events.filter((e) => e.seq > seq).map((e) => e.part.type)).toContain("turn_result");
    expect(calls.filter((c) => c.sessionId === s.id)).toHaveLength(1);
  });

  it("the CLI's replayed model switch echo after a turn is no prompt: the session stays idle", async () => {
    const s = new Session("/tmp", { query: interruptQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hi");
    await idle(events, 0);
    await s.setModel("haiku");
    await new Promise((r) => setTimeout(r, 20));
    expect(s.info().state).toBe("idle");
    expect(events.filter((e) => e.part.type === "user_text")).toHaveLength(1);
  });

  it("interrupt() while idle does nothing", async () => {
    const s = new Session("/tmp", { query: interruptQuery as never });
    const n = interrupts.length;
    await s.interrupt();
    expect(interrupts.length).toBe(n);
  });

  it("a steering message the CLI takes only after the turn ended runs its own turn: running again", async () => {
    const { s, events } = await running();
    s.prompt("late");
    await s.interrupt();
    // The replay echo tells when the CLI took the message; the interrupted turn's result set idle before it.
    await until(events, (e) => e.part.type === "tool_call" && events.filter((x) => x.part.type === "tool_call").length === 2);
    const states = events.filter((e) => e.part.type === "session_state").map((e) => (e.part as { state: string }).state);
    expect(states.slice(-2)).toEqual(["idle", "running"]);
    expect(s.info().state).toBe("running");
  });
});

describe("Session rewind", () => {
  const id = "0b5f1d5e-8a8e-4c9b-9f5e-3c1f2a4b5c6d";
  const restored = () => {
    const s = Session.restore(id, "/tmp", history, { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    return { s, events };
  };

  it("runs the SDK with file checkpointing and replayed user message UUIDs", () => {
    started({ query: fakeQuery as never });
    expect(calls.at(-1)).toMatchObject({ enableFileCheckpointing: true, extraArgs: { "replay-user-messages": null } });
  });

  it("previews a code rewind with a dry run and says whether the conversation can rewind", async () => {
    const { s } = restored();
    rewinds.length = 0;
    expect(await s.previewRewind("u2")).toEqual({ filesChanged: ["/repo/a.ts"], insertions: 1, deletions: 1, conversation: true });
    expect(rewinds).toEqual([{ id: "u2", dryRun: true }]);
    expect(calls.at(-1)).toMatchObject({ resume: id, enableFileCheckpointing: true });
    // First prompt: nothing before it to resume at.
    expect((await s.previewRewind("u1")).conversation).toBe(false);
  });

  it("reports no files when the SDK has no checkpoint for the message", async () => {
    const { s } = restored();
    checkpointFiles.files = [];
    expect((await s.previewRewind("u2")).filesChanged).toEqual([]);
    checkpointFiles.files = ["/repo/a.ts"];
  });

  it("a rewind starts the CLI without a session.start span (GH-272)", async () => {
    const p = createPerf();
    p.setEnabled(true);
    const span = vi.spyOn(p, "span");
    setPerf(p);
    try {
      const { s } = restored();
      await s.previewRewind("u2");
      expect(span).not.toHaveBeenCalledWith("session.start", expect.anything());
      expect(span.mock.calls.map((c) => c[0])).not.toContain("session.start");
    } finally {
      p.close();
      setPerf(createPerf());
    }
  });

  it("code mode calls rewindFiles and keeps the conversation", async () => {
    const { s, events } = restored();
    rewinds.length = 0;
    await s.rewind("u2", "code");
    expect(rewinds).toEqual([{ id: "u2" }]);
    expect(events.some((e) => e.part.type === "rewind")).toBe(false);
  });

  it("conversation mode logs a rewind part and resumes at the last assistant message before the prompt", async () => {
    const { s, events } = restored();
    rewinds.length = 0;
    await s.rewind("u2", "conversation");
    expect(rewinds).toEqual([]);
    expect(events.find((e) => e.part.type === "rewind")!.part).toMatchObject({ type: "rewind", userMessageId: "u2" });
    s.prompt("second, reworded");
    expect(calls.at(-1)).toMatchObject({ resume: id, resumeSessionAt: firstTurnLastAssistant });
    await until(events, (e) => e.part.type === "turn_result");
    expect(s.info().state).toBe("idle");
    // The rewound prompt is gone; a later prompt no longer truncates.
    await expect(s.rewind("u2", "conversation")).rejects.toThrow(/unknown user message/);
  });

  it("both mode restores code, then conversation, on a live session and closes the old query", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("first");
    await until(events, (e) => e.part.type === "turn_result");
    s.prompt("second");
    const second = events.filter((e) => e.part.type === "user_text").at(-1)!.part.id;
    await until(events, (e) => e.part.type === "turn_result" && events.filter((x) => x.part.type === "turn_result").length === 2);
    await until(events, () => s.info().state === "idle");
    rewinds.length = 0;
    const closedBefore = closed;
    await s.rewind(second, "both");
    expect(rewinds).toEqual([{ id: second }]);
    expect(closed).toBe(closedBefore + 1);
    expect(events.find((e) => e.part.type === "rewind")!.part).toMatchObject({ type: "rewind", userMessageId: second });
    expect(s.info().state).toBe("idle");
    s.prompt("again");
    expect(calls.at(-1)).toMatchObject({ resume: s.id, resumeSessionAt: firstTurnLastAssistant });
  });

  it("a conversation rewind while a background subagent run runs ends the run as stopped: the closed query no longer runs it", async () => {
    // development-docs/GH-36/probe/rewind-probe.mts: the first turn starts a background run that is still running when it ends.
    const result = (uuid: string) => ({ type: "result", subtype: "success", uuid, session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0.01, usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: [] });
    let turn = 0;
    const query = ({ prompt }: { prompt: AsyncIterable<unknown> }) => {
      const gen = (async function* () {
        for await (const _ of prompt) {
          if (++turn === 1) {
            yield { type: "assistant", uuid: "a1", session_id: "x", parent_tool_use_id: null, message: { id: "m1", content: [{ type: "tool_use", id: "bg-1", name: "Agent", input: { description: "Background sweep", run_in_background: true } }] } };
            yield { type: "system", subtype: "task_started", uuid: "t1", session_id: "x", task_id: "task-1", tool_use_id: "bg-1", description: "Background sweep" };
            yield { type: "user", uuid: "r1", session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "bg-1", content: "Async agent launched successfully.\nagentId: task-1 (internal)" }] } };
          } else yield { type: "assistant", uuid: "a2", session_id: "x", parent_tool_use_id: null, message: { id: "m2", content: [{ type: "text", text: "ok" }] } };
          yield result(`res${turn}`);
        }
      })();
      return Object.assign(gen, { supportedCommands: async () => [], close: () => void gen.return(undefined), getContextUsage: async () => fakeUsage, stopTask: async () => {} });
    };
    const s = new Session("/tmp", { query: query as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("first");
    await until(events, (e) => e.part.type === "turn_result");
    s.prompt("second");
    await until(events, () => events.filter((e) => e.part.type === "turn_result").length === 2);
    await until(events, () => s.info().state === "idle");
    expect(lastPart(events, "bg-1")).toMatchObject({ type: "subagent", status: "running" });
    const second = events.filter((e) => e.part.type === "user_text").at(-1)!.part.id;
    await s.rewind(second, "conversation");
    expect(lastPart(events, "bg-1")).toMatchObject({ type: "subagent", status: "stopped", endedAt: expect.any(Number) });
    expect(await s.stopSubagent("bg-1")).toBe(false);
  });

  it("rejects a conversation rewind to the first prompt, before touching files", async () => {
    const { s } = restored();
    rewinds.length = 0;
    await expect(s.rewind("u1", "both")).rejects.toThrow(/first prompt/);
    expect(rewinds).toEqual([]);
  });

  it("rejects a prompt or a second rewind while a rewind awaits rewindFiles()", async () => {
    let release!: () => void;
    const slowRewind = (a: never) =>
      Object.assign(fakeQuery(a), {
        rewindFiles: () => new Promise((r) => (release = () => r({ canRewind: true, filesChanged: [] }))),
      });
    const s = Session.restore(id, "/tmp", history, { query: slowRewind as never });
    const p = s.rewind("u2", "both");
    expect(() => s.prompt("from another tab")).toThrow(/rewinding/);
    await expect(s.rewind("u2", "code")).rejects.toThrow(/rewinding/);
    release();
    await p;
    expect(s.info().state).toBe("idle");
    s.prompt("after the rewind");
    expect(s.info().state).toBe("running");
  });

  it("rejects a rewind while a turn runs", async () => {
    const { s } = restored();
    s.prompt("third");
    await expect(s.rewind("u2", "code")).rejects.toThrow(/running/);
  });

  it("rejects a rewind and its preview while a turn waits for a permission answer", async () => {
    const s = new Session("/tmp", { query: interruptQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("ask first");
    await until(events, (e) => e.part.type === "permission_request");
    expect(s.info().state).toBe("needs_input");
    const prompt = events.find((e) => e.part.type === "user_text")!.part.id;
    await expect(s.rewind(prompt, "code")).rejects.toThrow(/running/);
    await expect(s.previewRewind(prompt)).rejects.toThrow(/running/);
  });
});

describe("Session context usage", () => {
  const usagePart = { type: "context_usage", id: "context_usage", usage: { totalTokens: 25815, maxTokens: 1000000, percentage: 3, categories: [
    { name: "System tools", tokens: 5161, kind: "used" },
    { name: "Messages", tokens: 20654, kind: "used" },
    { name: "Autocompact buffer", tokens: 33000, kind: "buffer" },
    { name: "Free space", tokens: 941185, kind: "free" },
  ] } };

  it("logs a context_usage part after each turn, from the live query, without deferred categories", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    usageCalls.length = 0;
    s.prompt("hello");
    await until(events, (e) => e.part.type === "context_usage");
    expect(lastPart(events, "context_usage")).toEqual(usagePart);
    // Summary detail: from the last response's usage, no token-count requests per turn.
    expect(usageCalls).toEqual([{ options: expect.objectContaining({ sessionId: s.id }), opts: { detail: "summary" } }]);
    s.prompt("again");
    await until(events, (e) => events.filter((x) => x.part.type === "context_usage").length === 2);
  });

  it("reports the turn's rate_limit_event and refreshes plan usage on the session's query after each turn", async () => {
    const plan = { refresh: vi.fn(async (_q: unknown) => {}), rateLimit: vi.fn(async (_info: unknown, _q: unknown) => {}), current: () => undefined };
    const s = new Session("/tmp", { query: fakeQuery as never, plan: (() => plan) as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hello");
    await until(events, (e) => e.part.type === "turn_result");
    expect(plan.rateLimit).toHaveBeenCalledWith(expect.objectContaining({ status: "allowed", rateLimitType: "five_hour" }), expect.objectContaining({ usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: expect.any(Function) }));
    expect(plan.refresh).toHaveBeenCalledTimes(1);
    expect(plan.refresh.mock.calls[0]![0]).toBe(plan.rateLimit.mock.calls[0]![1]);
  });

  it("onFileEdit reports the text an Edit replaced, not a Write that created the file (Local history)", async () => {
    const call = (id: string, name: string, file_path: string) => ({ type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: randomUUID(), role: "assistant", model: "m", content: [{ type: "tool_use", id, name, input: { file_path } }], usage: { input_tokens: 0, output_tokens: 0 } } });
    const result = (id: string, originalFile: string | null) => ({ type: "user", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] }, tool_use_result: { originalFile } });
    const query = () => {
      const q = (async function* () {
        yield call("e1", "Edit", "/r/a.txt") as never;
        yield result("e1", "old text") as never;
        yield call("w1", "Write", "/r/new.txt") as never;
        yield result("w1", null) as never;
        yield call("e2", "Edit", "/r/b.txt") as never;
        yield result("e2", "older") as never;
        yield { type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, duration_api_ms: 0, num_turns: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] } as never;
      })();
      return Object.assign(q, { supportedCommands: async () => [], getContextUsage: async () => fakeUsage, close: () => void q.return(undefined) });
    };
    const onFileEdit = vi.fn();
    const s = new Session("/tmp", { query: query as never, onFileEdit });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("go");
    // The Write sits between two Edits: both Edit results have arrived when the Write was processed.
    await vi.waitFor(() => expect(onFileEdit).toHaveBeenCalledTimes(2));
    expect(onFileEdit.mock.calls).toEqual([["/r/a.txt", "old text"], ["/r/b.txt", "older"]]);
  });

  it("a turn ended by the usage limit reports onLimitStop with the rejected event's reset time; a rate_limit error without a rejected event reports no reset time", async () => {
    limitState.resetsAt = 0;
    const onLimitStop = vi.fn();
    const s = new Session("/tmp", { query: limitQuery as never, onLimitStop });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("limit");
    await until(events, (e) => e.part.type === "session_state" && e.part.state === "idle" && events.some((x) => x.part.type === "turn_result"));
    expect(onLimitStop).toHaveBeenCalledTimes(1);
    expect(onLimitStop).toHaveBeenCalledWith(s.id, limitState.resetsAt * 1000);

    const noEventStop = vi.fn();
    const s2 = new Session("/tmp", { query: limitQuery as never, onLimitStop: noEventStop });
    const events2: Event[] = [];
    s2.subscribe(0, (e) => events2.push(e));
    s2.prompt("limit-noevent");
    await until(events2, (e) => e.part.type === "turn_result");
    await until(events2, (e) => e.part.type === "session_state" && e.part.state === "idle");
    expect(noEventStop).toHaveBeenCalledWith(s2.id, undefined);
  });

  it("a normal turn and an allowed rate_limit_event report no limit stop", async () => {
    const onLimitStop = vi.fn();
    const s = new Session("/tmp", { query: fakeQuery as never, onLimitStop });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hello");
    await until(events, (e) => e.part.type === "turn_result");
    expect(onLimitStop).not.toHaveBeenCalled();
  });

  it("onBusyChange fires true when a turn starts and false when it settles (GH-1287)", { tags: ["regression"] }, async () => {
    const onBusyChange = vi.fn();
    const s = new Session("/tmp", { query: fakeQuery as never, onBusyChange });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("hello");
    await until(events, (e) => e.part.type === "turn_result");
    await vi.waitFor(() => expect(onBusyChange.mock.calls).toEqual([[s.id, true], [s.id, false]]));
  });

  it("setLimitStop emits limit_stop, the next turn clears it, the snapshot carries it (GH-305)", { tags: ["regression"] }, async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const stops = () => events.filter((e) => e.part.type === "limit_stop").map((e) => e.part);
    s.prompt("hello");
    await until(events, (e) => e.part.type === "turn_result");
    expect(stops()).toEqual([]);
    s.setLimitStop(7000);
    expect(stops()).toEqual([{ type: "limit_stop", id: "limit_stop", stopped: true, resetsAt: 7000 }]);
    expect(s.snapshot().snapshot.heads.some((e) => e.part.type === "limit_stop" && e.part.stopped)).toBe(true);
    s.prompt("again");
    await until(events, (e) => e.part.type === "limit_stop" && !e.part.stopped);
    expect(stops()).toHaveLength(2);
  });

  it("setContinueAt emits one auto_continue part per change; the snapshot heads carry it", () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.setContinueAt(5000);
    s.setContinueAt(5000);
    s.setContinueAt(null);
    expect(events.filter((e) => e.part.type === "auto_continue").map((e) => (e.part as { at: number | null }).at)).toEqual([5000, null]);
    const snap = s.snapshot().snapshot;
    expect(snap.heads.some((e) => e.part.type === "auto_continue" && e.part.at === null)).toBe(true);
  });

  it("refreshes after a compaction boundary, before the turn ends", async () => {
    let release!: () => void;
    const compacting = ({ prompt, options }: { prompt: AsyncIterable<unknown>; options: object }) =>
      Object.assign(
        (async function* () {
          for await (const _ of prompt) {
            yield { type: "system", subtype: "compact_boundary", uuid: randomUUID(), session_id: "x", compact_metadata: { trigger: "auto", pre_tokens: 1 } };
            await new Promise<void>((r) => (release = r));
          }
        })(),
        { supportedCommands: async () => [], getContextUsage: async () => (usageCalls.push({ options }), fakeUsage) },
      );
    const s = new Session("/tmp", { query: compacting as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("long task");
    await until(events, (e) => e.part.type === "context_usage");
    expect(s.info().state).toBe("running");
    release();
  });

  it("a restored session gets its usage before the first prompt from a closed throwaway query on its model that does not write the transcript", async () => {
    const id = randomUUID();
    const closedBefore = closed;
    const s = Session.restore(id, "/tmp", history, { model: "haiku", query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await until(events, (e) => e.part.type === "context_usage");
    expect(lastPart(events, "context_usage")).toEqual(usagePart);
    expect(usageCalls.at(-1)!.options).toMatchObject({ resume: id, cwd: "/tmp", model: "haiku", persistSession: false, settings: { disableAllHooks: true } });
    expect(usageCalls.at(-1)!.options).not.toHaveProperty("canUseTool");
    // The usage throwaway and the commands throwaway.
    await vi.waitFor(() => expect(closed).toBe(closedBefore + 2));
  });

  it("restored sessions subscribed at once run their throwaway usage queries one at a time, each closed (FIX-LEAK)", async () => {
    let alive = 0;
    let maxAlive = 0;
    let spawned = 0;
    let closes = 0;
    const slow = ({ prompt }: { prompt: AsyncIterable<unknown> }) => (
      spawned++,
      (maxAlive = Math.max(maxAlive, ++alive)),
      Object.assign((async function* () { for await (const _ of prompt); })(), {
        getContextUsage: () => new Promise((r) => setTimeout(() => r(fakeUsage), 5)),
        close: () => (alive--, closes++),
      })
    );
    const all = Array.from({ length: 5 }, () => Session.restore(randomUUID(), "/tmp", history, { query: slow as never }));
    const got = all.map(() => [] as Event[]);
    all.forEach((s, i) => s.subscribe(0, (e) => got[i]!.push(e)));
    await vi.waitFor(() => expect(got.every((ev) => ev.some((e) => e.part.type === "context_usage"))).toBe(true));
    expect(maxAlive).toBe(1);
    // One throwaway for the usage and one for the commands (this fake has none: its failure is logged) per session.
    expect(closes).toBe(10);
  });

  it("the plan usage throwaway waits in the same queue as the context usage ones (one CLI at a time)", async () => {
    let alive = 0;
    let maxAlive = 0;
    const slow = ({ prompt }: { prompt: AsyncIterable<unknown> }) => (
      (maxAlive = Math.max(maxAlive, ++alive)),
      Object.assign((async function* () { for await (const _ of prompt); })(), {
        getContextUsage: () => new Promise((r) => setTimeout(() => r(fakeUsage), 5)),
        close: () => void alive--,
      })
    );
    const events: Event[] = [];
    Session.restore(randomUUID(), "/tmp", history, { query: slow as never }).subscribe(0, (e) => events.push(e));
    expect(await queuedQuery(async () => "plan", slow as never)).toBe("plan");
    await until(events, (e) => e.part.type === "context_usage");
    expect(maxAlive).toBe(1);
  });

  it("a conversation rewind refreshes the usage from a throwaway resumed at the fork point", async () => {
    const id = randomUUID();
    const s = Session.restore(id, "/tmp", history, { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await until(events, (e) => e.part.type === "context_usage");
    await s.rewind("u2", "conversation");
    const rewound = events.find((e) => e.part.type === "rewind")!.seq;
    await until(events, (e) => e.part.type === "context_usage" && e.seq > rewound);
    expect(usageCalls.at(-1)!.options).toMatchObject({ resume: id, resumeSessionAt: firstTurnLastAssistant, persistSession: false });
  });

  describe("a call-less task-notification in the transcript (GH-513)", { tags: ["regression"] }, () => {
    const rec = (uuid: string, content: string) => ({ type: "user", uuid, session_id: "x", message: { role: "user", content }, parent_tool_use_id: null, parent_agent_id: null });
    const own = "<task-notification>\n<task-id>t1</task-id>\n<task-type>artifact-auto-react</task-type>\n<summary>artifact auto-reply subscriptions paused by the interrupt</summary>\n</task-notification>";
    const monitor = "<task-notification>\n<task-id>t2</task-id>\n<summary>Monitor event: build finished</summary>\n<event>done</event>\n</task-notification>";

    it("the own CLI's artifact-auto-react after an interrupt keeps the own query and sets no external turn; Esc then stops the next turn", async () => {
      const dropped: string[] = [];
      let notice: unknown[] = [];
      const s = new Session("/tmp", { query: interruptQuery as never, onLiveChange: (id) => dropped.push(id), readTranscript: async () => ({ main: notice as never, runs: [] }) });
      const events: Event[] = [];
      s.subscribe(0, (e) => events.push(e));
      s.prompt("hi");
      await until(events, (e) => e.part.type === "turn_result");
      await until(events, () => s.info().state === "idle");
      const live = dropped.length;
      notice = [rec(inputs.at(-1)!.uuid!, "hi"), rec("int", "[Request interrupted by user]"), rec("note", own)];
      await s.sync();
      expect(s.externalTurnRunning()).toBe(false);
      expect(dropped.length).toBe(live);
      s.prompt("run it");
      await until(events, (e) => e.part.type === "tool_call");
      const n = interrupts.length;
      await s.interrupt();
      expect(interrupts.length).toBe(n + 1);
    });

    it("a hand-back notice with a <task-id> of the own background run and no <tool-use-id> sets no external turn (GH-130)", async () => {
      const result = { type: "result", subtype: "success", uuid: "res", session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0.01, usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: [] };
      let promptId = "";
      const query = ({ prompt }: { prompt: AsyncIterable<unknown> }) => {
        const gen = (async function* () {
          for await (const p of prompt) {
            promptId = (p as { uuid: string }).uuid;
            yield { type: "assistant", uuid: "a1", session_id: "x", parent_tool_use_id: null, message: { id: "m1", content: [{ type: "tool_use", id: "bg-1", name: "Agent", input: { description: "Sweep", run_in_background: true } }] } };
            yield { type: "user", uuid: "r1", session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "bg-1", content: "Async agent launched successfully.\nagentId: a55f (internal)" }] } };
            yield result;
          }
        })();
        return Object.assign(gen, { supportedCommands: async () => [], close: () => void gen.return(undefined), getContextUsage: async () => fakeUsage, stopTask: async () => {} });
      };
      let notice: unknown[] = [];
      const s = new Session("/tmp", { query: query as never, readTranscript: async () => ({ main: notice as never, runs: [] }) });
      const events: Event[] = [];
      s.subscribe(0, (e) => events.push(e));
      s.prompt("go");
      await until(events, (e) => e.part.type === "turn_result");
      await until(events, () => s.info().state === "idle");
      const handBack = "<task-notification>\n<task-id>a55f</task-id>\n<status>completed</status>\n<summary>Agent handed back</summary>\n</task-notification>";
      notice = [rec(promptId, "go"), rec("hb", handBack)];
      await s.sync();
      expect(s.externalTurnRunning()).toBe(false);
    });

    it("a terminal CLI's call-less Monitor notification still sets the external turn", async () => {
      const main = [...history, rec("int", "[Request interrupted by user]"), rec("mon", monitor)];
      const s = Session.restore(randomUUID(), "/tmp", history, { query: fakeQuery as never, readTranscript: async () => ({ main: main as never, runs: [] }) });
      await s.sync();
      expect(s.externalTurnRunning()).toBe(true);
    });
  });

  it("a throwaway CLI that does not answer within the timeout is closed, the failure logged, and the queue moves on", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    let closes = 0;
    const hung = ({ prompt }: { prompt: AsyncIterable<unknown> }) =>
      Object.assign((async function* () { for await (const _ of prompt); })(), { getContextUsage: () => new Promise(() => {}), close: () => void closes++ });
    try {
      Session.restore(randomUUID(), "/tmp", history, { query: hung as never });
      const next = queuedQuery(async () => "next", fakeQuery as never);
      await vi.advanceTimersByTimeAsync(THROWAWAY_TIMEOUT_MS);
      expect(closes).toBe(1);
      expect(err).toHaveBeenCalledWith(expect.stringContaining("context usage failed"), expect.objectContaining({ message: expect.stringContaining("no answer") }));
      expect(await next).toBe("next");
    } finally {
      vi.useRealTimers();
      err.mockRestore();
    }
  });

  it("refreshes after a model switch: the window size can differ", async () => {
    const s = new Session("/tmp", { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await s.setModel("haiku");
    await until(events, (e) => e.part.type === "context_usage");
  });

});

describe("Session subagent runs", () => {
  // Shapes of getSessionMessages() + getSubagentMessages() for a background run whose CLI exited mid-run (no <task-notification>; SDK 0.3.285).
  const at = (s: number) => new Date(Date.UTC(2026, 8, 17, 10, 0, 0) + s * 1000).toISOString();
  const msg = (type: string, s: number, content: unknown, parent: string | null = null) =>
    ({ type, uuid: `u${s}${type}`, session_id: "x", parent_tool_use_id: parent, parent_agent_id: null, timestamp: at(s), message: { id: `m${s}`, role: type, content } }) as never;
  const orphan = [
    msg("user", 0, "sweep in the background"),
    msg("assistant", 1, [{ type: "tool_use", id: "toolu_sweep", name: "Agent", input: { description: "Second widgets feature sweep", run_in_background: true } }]),
    msg("user", 2, [
      { type: "tool_result", tool_use_id: "toolu_sweep", content: [{ type: "text", text: "Async agent launched successfully. (This tool result is internal metadata.)\nagentId: a94a5abed25d4dbd3 (internal ID - do not mention to user.)\nThe agent is working in the background." }] },
    ]),
    msg("user", 3, "Sweep the widgets", "toolu_sweep"),
    msg("assistant", 40, [{ type: "text", text: "Looking at widgets" }], "toolu_sweep"),
    msg("assistant", 41, [{ type: "tool_use", id: "toolu_grep", name: "Grep", input: { pattern: "rowHeight" } }], "toolu_sweep"),
  ];
  const run = (events: Event[]) => lastPart(events, "toolu_sweep") as Extract<Event["part"], { type: "subagent" }>;

  it("a restored run without a task notification ends stopped at its last transcript entry, with its open calls; nothing to stop", async () => {
    const s = Session.restore(randomUUID(), "/tmp", orphan, { query: fakeQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    expect(run(events)).toMatchObject({ status: "stopped", startedAt: Date.parse(at(1)), endedAt: Date.parse(at(41)) });
    // Its call without a result does not spin either.
    expect(lastPart(events, "toolu_grep")).toMatchObject({ type: "tool_call", status: "stopped" });
    expect(await s.stopSubagent("toolu_sweep")).toBe(false);
  });

  it("a live task notification after a resume reaches a restored run (one adapter for history and live)", async () => {
    let send!: (m: unknown) => void;
    const query = () =>
      Object.assign(
        (async function* () {
          for (;;) yield await new Promise((r) => (send = r));
        })(),
        { supportedCommands: async () => [], close() {} },
      );
    const s = Session.restore(randomUUID(), "/tmp", orphan, { query: query as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("go on");
    await until(events, () => !!send);
    send({ type: "system", subtype: "task_notification", uuid: randomUUID(), session_id: "x", task_id: "a94a5abed25d4dbd3", status: "completed", output_file: "", summary: "" });
    await until(events, (e) => e.part.id === "toolu_sweep" && (e.part as { status?: string }).status === "done");
  });

  it("a run the live query still runs when the CLI exits ends stopped; Stop agent has nothing to stop", async () => {
    let exit!: () => void;
    const query = () =>
      Object.assign(
        (async function* () {
          yield { type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: "msg_a", content: [{ type: "tool_use", id: "agent-1", name: "Agent", input: { description: "Run tests" } }] } };
          yield { type: "system", subtype: "task_started", uuid: randomUUID(), session_id: "x", task_id: "task-1", tool_use_id: "agent-1", description: "Run tests" };
          await new Promise<void>((r) => (exit = r));
        })(),
        { supportedCommands: async () => [], stopTask: async () => {}, close() {} },
      );
    const s = started({ query: query as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await until(events, () => !!exit);
    expect(run2(events).status).toBe("running");
    exit();
    await until(events, (e) => e.part.id === "agent-1" && (e.part as { status?: string }).status === "stopped");
    expect(await s.stopSubagent("agent-1")).toBe(false);
  });
  const run2 = (events: Event[]) => lastPart(events, "agent-1") as Extract<Event["part"], { type: "subagent" }>;

  it("Stop agent stops a run SendMessage resumed: its task_started names the SendMessage call (GH-112)", async () => {
    const stops: string[] = [];
    let step!: () => void;
    const sys = (subtype: string, toolUseId: string, extra = {}) => ({ type: "system", subtype, uuid: randomUUID(), session_id: "x", task_id: "a55f", tool_use_id: toolUseId, ...extra });
    const query = () =>
      Object.assign(
        (async function* () {
          yield { type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: "msg_a", content: [{ type: "tool_use", id: "agent-1", name: "Agent", input: { description: "Say hi", run_in_background: true } }] } };
          yield sys("task_started", "agent-1", { description: "Say hi", is_backgrounded: true });
          yield { type: "user", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "agent-1", content: "Async agent launched successfully.\nagentId: a55f (internal ID)" }] } };
          yield sys("task_notification", "agent-1", { status: "completed", output_file: "", summary: "hi" });
          yield { type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: "msg_b", content: [{ type: "tool_use", id: "send-1", name: "SendMessage", input: { to: "a55f", message: "bye" } }] } };
          yield sys("task_started", "send-1", { description: "Say hi", is_backgrounded: true });
          yield { type: "user", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "send-1", content: '{"success":true,"message":"Resuming agent a55f","resumedAgentId":"a55f"}' }] } };
          await new Promise<void>((r) => (step = r));
          yield sys("task_notification", "send-1", { status: "stopped", output_file: "", summary: "" });
          await new Promise(() => {});
        })(),
        { supportedCommands: async () => [], stopTask: async (id: string) => void stops.push(id), close() {} },
      );
    const s = started({ query: query as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await until(events, () => !!step);
    expect(run2(events)).toMatchObject({ status: "running" });
    expect(run2(events).endedAt).toBeUndefined();
    expect(lastPart(events, "send-1")).toMatchObject({ type: "tool_call", status: "done" });
    expect(await s.stopSubagent("agent-1")).toBe(true);
    expect(stops).toEqual(["a55f"]);
    step();
    await until(events, (e) => e.part.id === "agent-1" && (e.part as { status?: string }).status === "stopped");
    expect(await s.stopSubagent("agent-1")).toBe(false);
  });
});

describe("update restart and a real session", () => {
  it("a turn the CLI starts by itself on a task notification keeps the restart waiting; it exits 5 s after that turn's result", async () => {
    let send!: (m: unknown) => void;
    const query = () =>
      Object.assign(
        (async function* () {
          for (;;) yield await new Promise((r) => (send = r));
        })(),
        { supportedCommands: async () => [], close() {} },
      );
    const s = started({ query: query as never });
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // One message per pull of the query: the next send waits for the next pull.
    const push = async (m: unknown) => (send(m), await wait(15));
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const result = () => ({ type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: [] });
    await until(events, () => !!send);
    await push({ type: "system", subtype: "task_started", uuid: randomUUID(), session_id: "x", task_id: "bg-task", tool_use_id: "toolu_bg", description: "sleep 60" });
    await push(result());
    await until(events, (e) => e.part.type === "session_state" && (e.part as { state: string }).state === "idle");
    expect(s.working()).toBe(true);

    // Only Date is faked: the updater's 5 ms poll and this test's waits run on real timers.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const exit = vi.fn();
      const fetch = (async () => ({ ok: true, json: async () => ({ version: "0.2.1" }) })) as never;
      // A fake npm that lays out the package the way npm does.
      const run = async (_cmd: string, args: string[]) => {
        const pkg = join(args[args.indexOf("--prefix") + 1]!, "node_modules", "claude-code-ui");
        mkdirSync(join(pkg, "dist"), { recursive: true });
        writeFileSync(join(pkg, "package.json"), JSON.stringify({ version: "0.2.1" }));
        writeFileSync(join(pkg, "dist", "cli.js"), "");
        return { code: 0, output: "" };
      };
      const dir = mkdtempSync(join(tmpdir(), "cu-versions-"));
      const u = createUpdater({ current: "0.2.0", dir, fetch, run, busy: () => ({ sessions: s.working() ? 1 : 0, terminals: 0 }), exit, broadcast: () => {}, pollMs: 5 });
      await u.check();
      await u.install();
      expect(u.restart()).toBe(1);
      await push({ type: "system", subtype: "task_notification", uuid: randomUUID(), session_id: "x", task_id: "bg-task", tool_use_id: "toolu_bg", status: "completed", output_file: "", summary: "" });
      await wait(30);
      // Claude's own turn on the notification runs longer than the grace period: no exit.
      vi.setSystemTime(Date.now() + 60_000);
      await wait(30);
      expect(exit).not.toHaveBeenCalled();
      expect(s.working()).toBe(true);
      await push(result());
      vi.setSystemTime(Date.now() + 4900);
      await wait(30);
      expect(exit).not.toHaveBeenCalled();
      vi.setSystemTime(Date.now() + 200);
      await wait(30);
      expect(exit).toHaveBeenCalledWith(RESTART_CODE);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("self-started turn and sync", () => {
  it("a turn the CLI starts by itself on a task notification defers the transcript sync to its result", async () => {
    let send!: (m: unknown) => void;
    const query = () =>
      Object.assign(
        (async function* () {
          for (;;) yield await new Promise((r) => (send = r));
        })(),
        { supportedCommands: async () => [], close() {} },
      );
    const reads = vi.fn(async () => ({ main: [], runs: [] }));
    const s = started({ query: query as never, readTranscript: reads as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const push = async (m: unknown) => (send(m), await wait(15));
    const result = () => ({ type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: [] });
    await until(events, () => !!send);
    await push({ type: "system", subtype: "task_started", uuid: randomUUID(), session_id: "x", task_id: "bg", tool_use_id: "toolu_bg", description: "sleep" });
    await push(result());
    await push({ type: "system", subtype: "task_notification", uuid: randomUUID(), session_id: "x", task_id: "bg", tool_use_id: "toolu_bg", status: "completed", output_file: "", summary: "" });
    // State is idle, but the CLI's own turn runs: no transcript read now.
    await s.sync();
    expect(reads).not.toHaveBeenCalled();
    await push(result());
    await wait(15);
    expect(reads).toHaveBeenCalled();
  });

  it("a terminal CLI turn silent past the quiet time stays running while the CLI process reports the session busy; ends once it does not", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let busy = true;
    const prompt = { type: "user", uuid: "cli-p", session_id: "x", message: { role: "user", content: "from the terminal" }, parent_tool_use_id: null, parent_agent_id: null };
    try {
      const s = Session.restore(randomUUID(), "/tmp", history, { query: fakeQuery as never, readTranscript: async () => ({ main: [...history, prompt] as never, runs: [] }), cliTurnRunning: () => busy });
      await s.sync();
      expect(s.externalTurnRunning()).toBe(true);
      await vi.advanceTimersByTimeAsync(EXTERNAL_TURN_QUIET_MS * 3);
      expect(s.externalTurnRunning()).toBe(true);
      busy = false;
      await vi.advanceTimersByTimeAsync(EXTERNAL_TURN_QUIET_MS);
      expect(s.externalTurnRunning()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Session event log (GH-139)", { tags: ["regression"] }, () => {
  const N = 1000;
  const make = () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const query = ({ prompt }: { prompt: AsyncIterable<SDKUserMessage> }) => {
      const base = { parent_tool_use_id: null, session_id: "x" };
      const delta = (index: number, d: object) => ({ type: "stream_event", ...base, uuid: randomUUID(), event: { type: "content_block_delta", index, delta: d } });
      const q = (async function* () {
        for await (const _ of prompt) {
          yield { type: "stream_event", ...base, uuid: randomUUID(), event: { type: "message_start", message: { id: "msg_long" } } } as never;
          for (let i = 0; i < N; i++) yield delta(0, { type: "thinking_delta", thinking: "t".repeat(20) }) as never;
          for (let i = 0; i < N; i++) yield delta(1, { type: "text_delta", text: "x".repeat(20) }) as never;
          await gate;
          yield { type: "assistant", uuid: randomUUID(), ...base, message: { id: "msg_long", content: [{ type: "thinking", thinking: "t".repeat(20 * N) }, { type: "text", text: "x".repeat(20 * N) }] } } as never;
          yield { type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] } as never;
        }
      })();
      return Object.assign(q, { supportedCommands: async () => [], getContextUsage: async () => fakeUsage, close: () => {} });
    };
    const s = new Session("/tmp", { query: query as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const replay = (since = 0) => {
      const r: Event[] = [];
      s.subscribe(since, (e) => r.push(e))();
      return r;
    };
    return { s, events, replay, release };
  };
  const ofId = (events: Event[], id: string) => events.filter((e) => e.part.id === id);

  it("a streamed reply still running replays as its latest partial text, one anchor and one latest event per block", async () => {
    const { s, events, replay } = make();
    s.prompt("go");
    await until(events, (e) => e.part.type === "assistant_text" && e.part.text.length === 20 * N);
    const r = replay();
    for (const [id, ch] of [["msg_long:1", "x"], ["msg_long:0", "t"]] as const) {
      const ev = ofId(r, id);
      expect(ev.length).toBe(2);
      expect(ev.at(-1)!.part).toMatchObject({ streaming: true });
      expect((ev.at(-1)!.part as { text?: string; thinking?: string }).text ?? (ev.at(-1)!.part as { thinking?: string }).thinking).toBe(ch.repeat(20 * N));
    }
    expect(r.every((e, i) => i === 0 || e.seq > r[i - 1]!.seq)).toBe(true);
    expect(events.filter((e) => e.part.type === "assistant_text" || e.part.type === "thinking").length).toBe(2 * N);
  });

  it("after the turn the log holds O(reply length) text, and a reconnect inside a replaced range gets the final part", async () => {
    const { s, events, replay, release } = make();
    s.prompt("go");
    await until(events, (e) => e.part.type === "assistant_text" && e.part.text.length === 20 * N);
    const since = events.filter((e) => e.part.type === "assistant_text")[499]!.seq;
    release();
    await until(events, (e) => e.part.type === "session_state" && e.part.state === "idle");
    const r = replay();
    const ev = ofId(r, "msg_long:1");
    expect(ev.length).toBe(2);
    expect(ev.at(-1)!.part).toMatchObject({ streaming: false, text: "x".repeat(20 * N) });
    // The thinking block's latest event is not the log tail (text events follow): the replaced one must be found by identity.
    expect(ofId(r, "msg_long:0").length).toBe(2);
    expect(ofId(r, "msg_long:0").at(-1)!.part).toMatchObject({ streaming: false });
    const size = r.reduce((n, e) => n + (e.part.type === "assistant_text" ? e.part.text.length : e.part.type === "thinking" ? e.part.text.length : 0), 0);
    expect(size).toBeLessThanOrEqual(2 * 20 * N * 1.1);
    expect(s.seq()).toBe(events.at(-1)!.seq);
    expect(r.at(-1)!.seq).toBe(s.seq());
    expect(ofId(replay(since), "msg_long:1")[0]!.part).toMatchObject({ streaming: false, text: "x".repeat(20 * N) });
  });
});

describe("Session bash mode", () => {
  type Run = { done: Promise<{ stdout: string; stderr: string; exitCode?: number; stopped: boolean }>; kill: () => void; background: () => void };
  /** A runBash fake whose command ends when the test says so (or when it is killed). */
  const fakeRun = () => {
    const ctl = { killed: 0, backgrounded: 0, output: (_o: string, _e: string) => {}, finish: (_r: { stdout: string; stderr: string; exitCode?: number; stopped?: boolean }) => {} };
    const runBash = (_cmd: string, _cwd: string, onOutput: (o: string, e: string) => void): Run => {
      ctl.output = onOutput;
      let resolve!: (r: { stdout: string; stderr: string; exitCode?: number; stopped: boolean }) => void;
      const done = new Promise<{ stdout: string; stderr: string; exitCode?: number; stopped: boolean }>((r) => (resolve = r));
      ctl.finish = (r) => resolve({ stopped: false, ...r });
      return { done, kill: () => (ctl.killed++, resolve({ stdout: "partial", stderr: "", stopped: true })), background: () => void ctl.backgrounded++ };
    };
    return { ctl, runBash: runBash as never };
  };
  const setup = () => {
    const { ctl, runBash } = fakeRun();
    const s = new Session("/tmp", { query: fakeQuery as never, runBash });
    const events: Event[] = [];
    const states: string[] = [];
    s.subscribe(0, (e) => (events.push(e), states.push(s.info().state)));
    return { s, ctl, events, states };
  };
  const bashInputs = () => inputs.slice(-3);

  it("logs a running bash part, streams output, then done with the exit code", async () => {
    const { s, ctl, events } = setup();
    s.bash("ls");
    expect(lastPart(events, events.find((e) => e.part.type === "bash")!.part.id)).toMatchObject({ type: "bash", command: "ls", status: "running", stdout: "" });
    expect(s.working()).toBe(true);
    ctl.output("a\n", "");
    ctl.finish({ stdout: "a\nb\n", stderr: "w", exitCode: 3 });
    await until(events, (e) => e.part.type === "bash" && e.part.status === "error");
    expect(events.filter((e) => e.part.type === "bash").at(-1)!.part).toMatchObject({ stdout: "a\nb\n", stderr: "w", exitCode: 3, status: "error" });
    expect(s.working()).toBe(false);
  });

  it("appends the CLI's two records with shouldQuery false, then the next prompt follows; no turn starts, no footer", async () => {
    const { s, ctl, events, states } = setup();
    s.bash("echo <hi>");
    ctl.finish({ stdout: "<hi>\n", stderr: "", exitCode: 0 });
    await until(events, (e) => e.part.type === "bash" && e.part.status === "done");
    await until(events, () => inputs.some((m) => m.shouldQuery === false && String(m.message.content).startsWith("<bash-stdout>")));
    // The append's init, replay echo and empty result: no running state (GH-110: not a CLI turn), no turn_result.
    await new Promise((r) => setTimeout(r, 50));
    expect(states).not.toContain("running");
    expect(s.info().state).toBe("idle");
    expect(events.some((e) => e.part.type === "turn_result" || e.part.type === "user_text")).toBe(false);
    s.prompt("what did it show?");
    await until(events, () => inputs.at(-1)?.message.content === "what did it show?");
    const [a, b, c] = bashInputs();
    expect([a!.shouldQuery, a!.message.content, a!.uuid]).toEqual([false, "<bash-input>echo <hi></bash-input>", events.find((e) => e.part.type === "bash")!.part.id]);
    expect([b!.shouldQuery, b!.message.content]).toEqual([false, "<bash-stdout>&lt;hi&gt;\n</bash-stdout><bash-stderr></bash-stderr>"]);
    expect([c!.shouldQuery, c!.message.content]).toEqual([undefined, "what did it show?"]);
    await until(events, (e) => e.part.type === "turn_result");
  });

  it("starts the CLI of a new session on the first append (sessionId) and resumes a restored one", async () => {
    const a = setup();
    a.s.bash("x");
    a.ctl.finish({ stdout: "", stderr: "", exitCode: 0 });
    await until(a.events, (e) => e.part.type === "bash" && e.part.status === "done");
    expect(calls.at(-1)).toMatchObject({ sessionId: a.s.id });
    const { ctl, runBash } = fakeRun();
    const id = randomUUID();
    const r = Session.restore(id, "/tmp", history, { query: fakeQuery as never, runBash });
    const events: Event[] = [];
    r.subscribe(0, (e) => events.push(e));
    r.bash("y");
    ctl.finish({ stdout: "", stderr: "", exitCode: 0 });
    await until(events, (e) => e.part.type === "bash" && e.part.status === "done");
    expect(calls.at(-1)).toMatchObject({ resume: id });
  });

  it("rejects bash while a turn runs or another command runs, and a prompt while a command runs", async () => {
    const { s, ctl, events } = setup();
    s.prompt("hi");
    expect(() => s.bash("x")).toThrow(/busy/);
    await until(events, (e) => e.part.type === "turn_result");
    await until(events, () => s.info().state === "idle");
    s.bash("x");
    expect(() => s.bash("y")).toThrow(/already running/);
    expect(() => s.prompt("p")).toThrow(/shell command is running/);
    ctl.finish({ stdout: "", stderr: "", exitCode: 0 });
  });

  it("interrupt() kills a running command: status stopped, records still appended", async () => {
    const { s, ctl, events } = setup();
    s.bash("sleep 30");
    await s.interrupt();
    expect(ctl.killed).toBe(1);
    await until(events, (e) => e.part.type === "bash" && e.part.status === "stopped");
    await until(events, () => inputs.some((m) => m.shouldQuery === false && String(m.message.content).includes("partial")));
  });

  it("the next prompt's rewind fork point is the bash output record", async () => {
    const { s, ctl, events } = setup();
    s.bash("ls");
    ctl.finish({ stdout: "a", stderr: "", exitCode: 0 });
    await until(events, (e) => e.part.type === "bash" && e.part.status === "done");
    await until(events, () => inputs.some((m) => m.shouldQuery === false && String(m.message.content).startsWith("<bash-stdout>")));
    const outId = inputs.filter((m) => m.shouldQuery === false).at(-1)!.uuid;
    s.prompt("q");
    const prompt = events.filter((e) => e.part.type === "user_text").at(-1)!.part.id;
    await until(events, (e) => e.part.type === "turn_result");
    await until(events, () => s.info().state === "idle");
    await s.rewind(prompt, "conversation");
    s.prompt("again");
    expect(calls.at(-1)).toMatchObject({ resume: s.id, resumeSessionAt: outId });
  });

  it("a transcript ending in a terminal-CLI bash record is no open external turn", async () => {
    const rec = (uuid: string, content: string) => ({ type: "user", uuid, session_id: "x", message: { role: "user", content }, parent_tool_use_id: null, parent_agent_id: null });
    const main = [...history, rec("bi", "<bash-input>ls</bash-input>"), rec("bo", "<bash-stdout>a</bash-stdout><bash-stderr></bash-stderr>")];
    const s = Session.restore(randomUUID(), "/tmp", history, { query: fakeQuery as never, readTranscript: async () => ({ main: main as never, runs: [] }) });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await s.sync();
    expect(s.externalTurnRunning()).toBe(false);
    expect(events.filter((e) => e.part.type === "bash").map((e) => e.part.id)).toEqual(["bi", "bi"]);
  });

  it("throttles running updates to 500 ms with a trailing update, and emits nothing for unchanged output", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      const { s, ctl, events } = setup();
      s.bash("x");
      const count = () => events.filter((e) => e.part.type === "bash").length;
      expect(count()).toBe(1);
      ctl.output("a", "");
      ctl.output("ab", "");
      await vi.advanceTimersByTimeAsync(600);
      expect(lastPart(events, events[0]!.part.id)).toMatchObject({ stdout: "ab" });
      expect(count()).toBe(2);
      ctl.output("ab", "");
      await vi.advanceTimersByTimeAsync(1200);
      expect(count()).toBe(2);
      ctl.finish({ stdout: "ab", stderr: "", exitCode: 0 });
      await vi.advanceTimersByTimeAsync(10);
      expect(count()).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a rewind while a command runs and bash while a terminal CLI turn runs", async () => {
    const { s, ctl, events } = setup();
    s.prompt("hi");
    await until(events, (e) => e.part.type === "turn_result");
    await until(events, () => s.info().state === "idle");
    const prompt = events.find((e) => e.part.type === "user_text")!.part.id;
    s.bash("x");
    await expect(s.rewind(prompt, "conversation")).rejects.toThrow(/shell command is running/);
    ctl.finish({ stdout: "", stderr: "", exitCode: 0 });
    const cli = { type: "user", uuid: "cli-p", session_id: "x", message: { role: "user", content: "from the terminal" }, parent_tool_use_id: null, parent_agent_id: null };
    const { runBash } = fakeRun();
    const r = Session.restore(randomUUID(), "/tmp", history, { query: fakeQuery as never, runBash, readTranscript: async () => ({ main: [...history, cli] as never, runs: [] }) });
    await r.sync();
    expect(r.externalTurnRunning()).toBe(true);
    expect(() => r.bash("x")).toThrow(/busy/);
  });
});

describe("Session bash mode in the background (GH-485)", () => {
  type R = { stdout: string; stderr: string; exitCode?: number; stopped: boolean };
  const fakeRun = () => {
    const ctl = { killed: 0, backgrounded: 0, output: (_o: string, _e: string) => {}, finish: (_r: Partial<R>) => {} };
    const runBash = (_c: string, _d: string, onOutput: (o: string, e: string) => void) => {
      ctl.output = onOutput;
      let resolve!: (r: R) => void;
      const done = new Promise<R>((r) => (resolve = r));
      ctl.finish = (r) => resolve({ stdout: "", stderr: "", stopped: false, ...r });
      return { done, kill: () => (ctl.killed++, resolve({ stdout: "partial", stderr: "", stopped: true })), background: () => void ctl.backgrounded++ };
    };
    return { ctl, runBash: runBash as never };
  };
  const setup = (query: unknown = fakeQuery) => {
    const { ctl, runBash } = fakeRun();
    const s = new Session("/tmp", { query: query as never, runBash });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    return { s, ctl, events };
  };
  const bashParts = (events: Event[]) => events.filter((e) => e.part.type === "bash").map((e) => e.part as Extract<Event["part"], { type: "bash" }>);
  const notices = () => inputs.filter((m) => String(m.message.content).startsWith("<task-notification>"));
  /** Starts `ls`, moves it to the background; returns the part id. */
  const moved = async (t: ReturnType<typeof setup>) => {
    t.s.bash("ls");
    t.ctl.output("a", "");
    const id = bashParts(t.events)[0]!.id;
    expect(await t.s.backgroundShell(id)).toBe(true);
    return id;
  };

  it("Run in background frees the session: part shell background, records appended without a turn, a prompt and the next ! run", async () => {
    const t = setup();
    const id = await moved(t);
    expect(t.ctl.backgrounded).toBe(1);
    expect(bashParts(t.events).at(-1)).toMatchObject({ status: "running", shell: "background", stdout: "a" });
    await until(t.events, () => inputs.some((m) => m.uuid === id));
    const [a, b] = inputs.slice(-2);
    expect([a!.shouldQuery, a!.message.content]).toEqual([false, "<bash-input>ls</bash-input>"]);
    expect([b!.shouldQuery, String(b!.message.content)]).toEqual([false, expect.stringContaining(`Command was manually backgrounded by user with ID: ${id}.`)]);
    expect(t.s.bashRunning()).toBe(false);
    expect(t.s.working()).toBe(true);
    await new Promise((r) => setTimeout(r, 30));
    expect(t.s.info().state).toBe("idle");
    t.s.prompt("hi");
    await until(t.events, (e) => e.part.type === "turn_result");
    await until(t.events, () => t.s.info().state === "idle");
    expect(() => t.s.bash("next")).not.toThrow();
  });

  it("the end of a backgrounded ! sends a task-notification with its output that starts a turn", async () => {
    const t = setup();
    const id = await moved(t);
    await until(t.events, () => inputs.some((m) => m.uuid === id));
    t.ctl.finish({ stdout: "done\n", exitCode: 0 });
    await until(t.events, () => notices().length > 0);
    expect(bashParts(t.events).at(-1)).toMatchObject({ status: "done", shell: "background", stdout: "done\n" });
    const n = notices().at(-1)!;
    expect(String(n.message.content)).toContain(`<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>`);
    expect(String(n.message.content)).toContain("<bash-stdout>done\n</bash-stdout>");
    expect(n.shouldQuery).toBeUndefined();
    await until(t.events, (e) => e.part.type === "turn_result");
    expect(t.s.working()).toBe(false);
  });

  it("Kill of a backgrounded ! kills it; the notice waits for the next message (no turn)", async () => {
    const t = setup();
    const id = await moved(t);
    await until(t.events, () => inputs.some((m) => m.uuid === id));
    expect(await t.s.stopShell(id)).toBe(true);
    expect(t.ctl.killed).toBe(1);
    await until(t.events, () => notices().length > 0);
    expect(String(notices().at(-1)!.message.content)).toContain("<status>killed</status>");
    expect(notices().at(-1)!.shouldQuery).toBe(false);
    expect(t.s.info().state).toBe("idle");
    expect(bashParts(t.events).at(-1)).toMatchObject({ status: "stopped", shell: "background" });
  });

  it("an unknown id goes to the CLI; close() kills a backgrounded command", async () => {
    const t = setup(foregroundBashQuery);
    t.s.prompt("go");
    await until(t.events, (e) => e.part.type === "tool_call");
    await t.s.backgroundShell("fg-1");
    expect(backgrounded.at(-1)).toBe("fg-1");
    expect(await t.s.stopShell("nope")).toBe(false);
    const u = setup();
    await moved(u);
    await u.s.close();
    expect(u.ctl.killed).toBe(1);
  });

  it("the 30 min limit never kills: it only ends the restart wait (working), the shell stays listed and killable", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const t = setup();
      await moved(t);
      expect(t.s.working()).toBe(true);
      vi.setSystemTime(Date.now() + 31 * 60_000);
      expect(t.s.working()).toBe(false);
      expect(t.ctl.killed).toBe(0);
      expect(await t.s.stopShell(bashParts(t.events)[0]!.id)).toBe(true);
      expect(t.ctl.killed).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("after /clear the process keeps running and its end notice is dropped; the old session still lists it and can Kill it", async () => {
    const t = setup(clearQuery);
    t.s.prompt("hi");
    await until(t.events, (e) => e.part.type === "turn_result");
    await until(t.events, () => t.s.info().state === "idle");
    const id = await moved(t);
    await until(t.events, () => inputs.some((m) => m.uuid === id));
    t.s.prompt("/clear");
    await until(t.events, (e) => e.part.type === "session_cleared");
    const before = notices().length;
    expect(bashParts(t.events).at(-1)).toMatchObject({ status: "running", shell: "background" });
    expect(t.ctl.killed).toBe(0);
    t.ctl.finish({ stdout: "late", exitCode: 0 });
    await until(t.events, () => bashParts(t.events).at(-1)!.status === "done");
    await new Promise((r) => setTimeout(r, 30));
    expect(notices().length).toBe(before);
    // A second one: Kill through the old session after /clear.
    const u = setup(clearQuery);
    u.s.prompt("hi");
    await until(u.events, (e) => e.part.type === "turn_result");
    await until(u.events, () => u.s.info().state === "idle");
    const id2 = await moved(u);
    u.s.prompt("/clear");
    await until(u.events, (e) => e.part.type === "session_cleared");
    expect(await u.s.stopShell(id2)).toBe(true);
    expect(u.ctl.killed).toBe(1);
  });

  it("a notice of a command that ended during the /clear turn is dropped and starts no turn in the old session", { tags: ["regression"] }, async () => {
    const t = setup(clearQuery);
    t.s.prompt("hi");
    await until(t.events, (e) => e.part.type === "turn_result");
    await until(t.events, () => t.s.info().state === "idle");
    const id = await moved(t);
    await until(t.events, () => inputs.some((m) => m.uuid === id));
    clearState.delayMs = 200;
    try {
      t.s.prompt("/clear");
      await until(t.events, () => t.s.info().state === "running");
      const [n, c] = [notices().length, calls.length];
      t.ctl.finish({ stdout: "late", exitCode: 0 });
      await until(t.events, (e) => e.part.type === "session_cleared");
      await new Promise((r) => setTimeout(r, 30));
      expect(notices().length).toBe(n);
      expect(calls.length).toBe(c);
      expect(t.s.info().state).toBe("idle");
    } finally {
      clearState.delayMs = 0;
    }
  });

  type Seen = { uuid?: string; content: string; shouldQuery?: boolean };
  /** A CLI that reads its input at once (steering); only the reply to "work" waits for `release()`. `emit` sends any SDK message. */
  const steerQuery = () => {
    const seen: Seen[] = [];
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    let emit!: (m: unknown) => void;
    const query = ({ prompt }: { prompt: AsyncIterable<{ uuid?: string; shouldQuery?: boolean; message: { content: unknown } }> }) => {
      const out: unknown[] = [];
      let wake = () => {};
      emit = (m: unknown) => (out.push(m), wake());
      void (async () => {
        for await (const m of prompt) {
          seen.push({ uuid: m.uuid, content: String(m.message.content), shouldQuery: m.shouldQuery });
          const end = { type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] };
          if (m.shouldQuery === false) {
            emit({ type: "system", subtype: "init", uuid: randomUUID(), session_id: "x" });
            emit({ ...m, session_id: "x", isReplay: true });
            emit(end);
          } else if (m.message.content === "work") void hold.then(() => emit(end));
          else emit(end);
        }
      })();
      return Object.assign(
        (async function* () {
          for (;;) {
            while (out.length) yield out.shift() as never;
            await new Promise<void>((r) => (wake = r));
          }
        })(),
        { supportedCommands: async () => [], close() {} },
      );
    };
    return { query, seen, release, emit: (m: unknown) => emit(m), noticesSeen: () => seen.filter((m) => m.content.startsWith("<task-notification>")) };
  };

  it("an end notice that arrives while a turn runs waits for the turn to end; it does not interrupt it", async () => {
    const { query, seen, release } = steerQuery();
    const t = setup(query);
    await moved(t);
    await new Promise((r) => setTimeout(r, 30));
    t.s.prompt("work");
    expect(t.s.info().state).toBe("running");
    t.ctl.finish({ stdout: "x", exitCode: 0 });
    await until(t.events, () => bashParts(t.events).at(-1)!.status === "done");
    await new Promise((r) => setTimeout(r, 50));
    expect(seen.filter((m) => m.content.startsWith("<task-notification>"))).toHaveLength(0);
    release();
    await until(t.events, () => seen.some((m) => m.content.startsWith("<task-notification>")));
    expect(seen.at(-1)!.shouldQuery).toBeUndefined();
  });

  it("a notice waits while the CLI starts its own turn on a Claude shell's end (cliTurn), then goes in (GH-485)", async () => {
    const { query, release, emit, noticesSeen } = steerQuery();
    release();
    const t = setup(query);
    await moved(t);
    await new Promise((r) => setTimeout(r, 30));
    emit({ type: "system", subtype: "task_notification", uuid: randomUUID(), session_id: "x", task_id: "k1", tool_use_id: "k1", status: "completed", output_file: "", summary: "" });
    await new Promise((r) => setTimeout(r, 30));
    t.ctl.finish({ stdout: "x", exitCode: 0 });
    await until(t.events, () => bashParts(t.events).at(-1)!.status === "done");
    await new Promise((r) => setTimeout(r, 50));
    expect(noticesSeen()).toHaveLength(0);
    emit({ type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] });
    await until(t.events, () => noticesSeen().length > 0);
  });

  it("a task a resumed CLI closes (unfinished_at_resume, failed) starts no CLI turn: the notice does not wait (GH-1257)", async () => {
    const { query, release, emit, noticesSeen } = steerQuery();
    release();
    const t = setup(query);
    await moved(t);
    await new Promise((r) => setTimeout(r, 30));
    emit({ type: "system", subtype: "task_notification", uuid: randomUUID(), session_id: "x", task_id: "k1", tool_use_id: "k1", status: "failed", reason: "unfinished_at_resume", output_file: "", summary: "" });
    await new Promise((r) => setTimeout(r, 30));
    t.ctl.finish({ stdout: "x", exitCode: 0 });
    await until(t.events, () => bashParts(t.events).at(-1)!.status === "done");
    await new Promise((r) => setTimeout(r, 50));
    expect(noticesSeen().length).toBeGreaterThan(0);
  });

  it("a notice waits while a terminal CLI turn runs on the session, and goes in when that turn ends (GH-485)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { runBash, ctl } = fakeRun();
      const { query, noticesSeen } = steerQuery();
      let cli = true;
      const cliMsg = { type: "user", uuid: "cli-p", session_id: "x", message: { role: "user", content: "from the terminal" }, parent_tool_use_id: null, parent_agent_id: null };
      const s = Session.restore(randomUUID(), "/tmp", history, { query: query as never, runBash, cliTurnRunning: () => cli, readTranscript: async () => ({ main: [...history, cliMsg] as never, runs: [] }) });
      const events: Event[] = [];
      s.subscribe(0, (e) => events.push(e));
      s.bash("ls");
      const id = bashParts(events)[0]!.id;
      expect(await s.backgroundShell(id)).toBe(true);
      await vi.advanceTimersByTimeAsync(10);
      await s.sync();
      expect(s.externalTurnRunning()).toBe(true);
      ctl.finish({ stdout: "x", exitCode: 0 });
      await vi.advanceTimersByTimeAsync(10);
      expect(noticesSeen()).toHaveLength(0);
      cli = false;
      await vi.advanceTimersByTimeAsync(EXTERNAL_TURN_QUIET_MS + 10);
      expect(s.externalTurnRunning()).toBe(false);
      await vi.advanceTimersByTimeAsync(10);
      expect(noticesSeen()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a killed notice moves the rewind fork point: a rewound prompt keeps it (GH-485)", async () => {
    const t = setup();
    const id = await moved(t);
    await until(t.events, () => inputs.some((m) => m.uuid === id));
    await t.s.stopShell(id);
    await until(t.events, () => notices().length > 0);
    const notice = notices().at(-1)!.uuid;
    t.s.prompt("q");
    const prompt = t.events.filter((e) => e.part.type === "user_text").at(-1)!.part.id;
    await until(t.events, (e) => e.part.type === "turn_result");
    await until(t.events, () => t.s.info().state === "idle");
    await t.s.rewind(prompt, "conversation");
    t.s.prompt("again");
    expect(calls.at(-1)).toMatchObject({ resume: t.s.id, resumeSessionAt: notice });
  });
});

describe("Session background work", () => {
  const result = () => ({ type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] });
  const call = (id: string, name: string, input: unknown) => ({ type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: `msg_${id}`, content: [{ type: "tool_use", id, name, input }] } });
  const say = () => ({ type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: `msg_${randomUUID()}`, content: [{ type: "text", text: "Sweep done." }] } });
  const task = (subtype: string, task_id: string, tool_use_id: string, extra = {}) => ({ type: "system", subtype, uuid: randomUUID(), session_id: "x", task_id, tool_use_id, ...extra });
  const done = (task_id: string, tool_use_id: string, status = "completed") => task("task_notification", task_id, tool_use_id, { status, output_file: "", summary: "" });
  /** The session_state log as "idle", "idle+working", "running". */
  const log = (events: Event[]) => events.filter((e) => e.part.type === "session_state").map((e) => { const p = e.part as { state: string; working?: true }; return p.working ? `${p.state}+working` : p.state; });

  /** A prompted session whose query yields what the test sends; `send` waits until `expected` states are logged. */
  async function setup(opts: ConstructorParameters<typeof Session>[1] = {}) {
    let next!: (m: unknown) => void;
    let options!: Options;
    const query = (a: { options: Options }) => (options = a.options) && Object.assign((async function* () { for (;;) yield await new Promise((r) => (next = r)); })(), { supportedCommands: async () => [], stopTask: async () => {}, interrupt: async () => {}, close() {} });
    const s = started({ ...opts, query: query as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await until(events, () => !!next);
    /** Sends `m`, waits until the drive loop asks for the next message (this one is handled), then checks the state log. */
    const send = async (m: unknown, expected: string[]) => {
      const was = next;
      was(m);
      await new Promise<void>((r) => { const t = setInterval(() => next !== was && (clearInterval(t), r()), 2); });
      expect(log(events)).toEqual(expected);
    };
    return { s, events, send, options: () => options };
  }
  const bg = async (send: Awaited<ReturnType<typeof setup>>["send"]) => {
    await send(call("agent-bg", "Agent", { description: "Sweep", run_in_background: true }), ["running"]);
    await send(task("task_started", "t1", "agent-bg", { is_backgrounded: true }), ["running"]);
  };

  it("a turn that ends while a background run works logs idle with working; the notification and the CLI turn run, then idle without working", async () => {
    const { send } = await setup();
    await bg(send);
    await send(result(), ["running", "idle+working"]);
    await send(done("t1", "agent-bg"), ["running", "idle+working", "idle+working"]);
    await send(say(), ["running", "idle+working", "idle+working", "running"]);
    await send(result(), ["running", "idle+working", "idle+working", "running", "idle"]);
  });

  it("with two background tasks the first CLI turn ends idle with working, the last without", async () => {
    const { send } = await setup();
    await bg(send);
    await send(call("sh-bg", "Bash", { command: "sleep 9", run_in_background: true }), ["running"]);
    await send(task("task_started", "t2", "sh-bg", { is_backgrounded: true }), ["running"]);
    await send(result(), ["running", "idle+working"]);
    await send(done("t1", "agent-bg"), ["running", "idle+working", "idle+working"]);
    await send(say(), ["running", "idle+working", "idle+working", "running"]);
    await send(result(), ["running", "idle+working", "idle+working", "running", "idle+working"]);
    await send(done("t2", "sh-bg"), ["running", "idle+working", "idle+working", "running", "idle+working", "idle+working"]);
    await send(say(), ["running", "idle+working", "idle+working", "running", "idle+working", "idle+working", "running"]);
    await send(result(), ["running", "idle+working", "idle+working", "running", "idle+working", "idle+working", "running", "idle"]);
  });

  it("restartQuery refuses while a background task runs, and works after it ended (GH-146)", { tags: ["regression"] }, async () => {
    const { s, send } = await setup();
    await bg(send);
    await send(result(), ["running", "idle+working"]);
    expect(() => s.restartQuery()).toThrow(BackgroundRunningError);
    expect(s.live()).toBe(true);
    await send(done("t1", "agent-bg", "stopped"), ["running", "idle+working", "idle"]);
    s.restartQuery();
    expect(s.live()).toBe(false);
  });

  it("releaseQuery refuses while a background task runs", async () => {
    const { s, send } = await setup();
    await bg(send);
    await send(result(), ["running", "idle+working"]);
    expect(s.releaseQuery()).toBe(false);
    expect(s.live()).toBe(true);
  });

  it("a notification during a running turn keeps it running; the CLI's own turn after the result runs again", async () => {
    const { send } = await setup();
    await send(call("agent-fg", "Agent", { description: "Sweep" }), ["running"]);
    await send(task("task_started", "t1", "agent-fg", { is_backgrounded: false }), ["running"]);
    await send(done("t1", "agent-fg"), ["running"]);
    await send(result(), ["running", "idle"]);
    await send(say(), ["running", "idle", "running"]);
    await send(result(), ["running", "idle", "running", "idle"]);
  });

  const stream = () => ({ type: "stream_event", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, event: { type: "message_start", message: { id: "msg_s", role: "assistant", content: [] } } });

  it("the CLI turn's first stream event sets running; the wait timer does not end a running turn", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { events, send } = await setup();
      await bg(send);
      await send(result(), ["running", "idle+working"]);
      await send(done("t1", "agent-bg"), ["running", "idle+working", "idle+working"]);
      await send(stream(), ["running", "idle+working", "idle+working", "running"]);
      vi.advanceTimersByTime(CLI_TURN_WAIT_MS * 2);
      expect(log(events).at(-1)).toBe("running");
      await send(say(), ["running", "idle+working", "idle+working", "running"]);
      await send(result(), ["running", "idle+working", "idle+working", "running", "idle"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a stopped notification gets no CLI turn while idle (probe, GH-442): working clears at once, no wait", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { events, send } = await setup();
      await bg(send);
      await send(result(), ["running", "idle+working"]);
      await send(done("t1", "agent-bg", "stopped"), ["running", "idle+working", "idle"]);
      vi.advanceTimersByTime(CLI_TURN_WAIT_MS);
      expect(log(events).at(-1)).toBe("idle");
      expect(log(events)).not.toContain("running+working");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a Monitor's expiry notice is stopped but the CLI takes a turn on it (probe GH-852): working until that turn, or the wait", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { events, s, send } = await setup();
      await send(call("mon-1", "Monitor", { command: "sleep 9", timeout_ms: 5000 }), ["running"]);
      await send(task("task_started", "m1", "mon-1", { task_type: "local_bash", is_backgrounded: true }), ["running"]);
      await send(result(), ["running", "idle+working"]);
      await send(done("m1", "mon-1", "stopped"), ["running", "idle+working", "idle+working"]);
      expect(s.working()).toBe(true);
      expect(s.releaseQuery()).toBe(false);
      await send(say(), ["running", "idle+working", "idle+working", "running"]);
      await send(result(), ["running", "idle+working", "idle+working", "running", "idle"]);
      expect(s.working()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a Monitor stopped with no CLI turn after it: the wait ends working (GH-852)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { s, send } = await setup();
      await send(call("mon-1", "Monitor", { command: "sleep 9" }), ["running"]);
      await send(task("task_started", "m1", "mon-1", { task_type: "local_bash", is_backgrounded: true }), ["running"]);
      await send(result(), ["running", "idle+working"]);
      await send(done("m1", "mon-1", "stopped"), ["running", "idle+working", "idle+working"]);
      expect(s.working()).toBe(true);
      vi.advanceTimersByTime(CLI_TURN_WAIT_MS);
      expect(s.working()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Stop agent while the parent turn runs: the session stays running until the turn's result, then idle without working", async () => {
    const { events, s, send } = await setup();
    await bg(send);
    expect(await s.stopSubagent("agent-bg")).toBe(true);
    await send(done("t1", "agent-bg", "stopped"), ["running"]);
    expect(s.working()).toBe(true);
    await send(result(), ["running", "idle"]);
    expect(log(events).at(-1)).toBe("idle");
    expect(s.working()).toBe(false);
  });

  // GH-239: an Artifact publish arms the CLI's comment monitor, a monitor_ws task flagged ambient that lives as long as the artifact
  // is watched; it never gets a task_notification while the CLI is idle.
  const level = (...tasks: { task_id: string; ambient?: boolean }[]) => ({ type: "system", subtype: "background_tasks_changed", uuid: randomUUID(), session_id: "x", tasks: tasks.map((t) => ({ task_type: "local_agent", description: "d", ...t })) });

  it("an ambient task (the Artifact comment monitor) is no background work: the turn ends idle without working (GH-239)", async () => {
    const { s, send } = await setup();
    await send(call("art-1", "Artifact", { action: "publish" }), ["running"]);
    await send(task("task_started", "m1", "art-1", { description: "Artifact comments", task_type: "monitor_ws", ambient: true }), ["running"]);
    await send(result(), ["running", "idle"]);
    expect(s.working()).toBe(false);
  });

  it("a background task the background_tasks_changed level drops ends its working after the wait without its notification (GH-239)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { events, send } = await setup();
      await send(level({ task_id: "t1" }), ["running"]);
      await bg(send);
      await send(result(), ["running", "idle+working"]);
      await send(level(), ["running", "idle+working"]);
      vi.advanceTimersByTime(CLI_TURN_WAIT_MS);
      expect(log(events)).toEqual(["running", "idle+working", "idle"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a level that drops a task before its notification does not flash idle: the CLI's own turn follows (GH-239)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { events, send } = await setup();
      await send(level({ task_id: "t1" }), ["running"]);
      await bg(send);
      await send(result(), ["running", "idle+working"]);
      await send(level(), ["running", "idle+working"]);
      await send(done("t1", "agent-bg"), ["running", "idle+working", "idle+working"]);
      await send(say(), ["running", "idle+working", "idle+working", "running"]);
      vi.advanceTimersByTime(CLI_TURN_WAIT_MS);
      await send(result(), ["running", "idle+working", "idle+working", "running", "idle"]);
      expect(log(events)).toEqual(["running", "idle+working", "idle+working", "running", "idle"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a level that flags a tracked task ambient drops it; a foreground run the level never named stays (GH-239)", async () => {
    const { s, send } = await setup();
    await send(call("agent-fg", "Agent", { description: "Sweep" }), ["running"]);
    await send(task("task_started", "t0", "agent-fg", { is_backgrounded: false }), ["running"]);
    await bg(send);
    await send(level({ task_id: "t1", ambient: true }), ["running"]);
    expect(await s.stopSubagent("agent-bg")).toBe(false);
    expect(await s.stopSubagent("agent-fg")).toBe(true);
  });

  it("a task the level names again within the wait stays; so does a new run started on the same call (GH-239)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { s, events, send } = await setup();
      await send(level({ task_id: "t1" }), ["running"]);
      await bg(send);
      await send(result(), ["running", "idle+working"]);
      await send(level(), ["running", "idle+working"]);
      await send(level({ task_id: "t1" }), ["running", "idle+working"]);
      vi.advanceTimersByTime(CLI_TURN_WAIT_MS);
      expect(log(events).at(-1)).toBe("idle+working");
      expect(await s.stopSubagent("agent-bg")).toBe(true);
      // The level drops t1 and its notification ends it; a new task of the same call starts before the wait is over.
      await send(level(), ["running", "idle+working"]);
      await send(done("t1", "agent-bg"), ["running", "idle+working", "idle+working"]);
      await send(task("task_started", "t2", "agent-bg", { is_backgrounded: true }), ["running", "idle+working", "idle+working"]);
      vi.advanceTimersByTime(CLI_TURN_WAIT_MS);
      expect(await s.stopSubagent("agent-bg")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a task whose ambient flag turns false is tracked again (GH-239)", async () => {
    const { s, send } = await setup();
    await send(call("art-1", "Artifact", { action: "publish" }), ["running"]);
    await send(task("task_started", "m1", "art-1", { task_type: "monitor_ws", ambient: true }), ["running"]);
    await send(result(), ["running", "idle"]);
    await send(level({ task_id: "m1" }), ["running", "idle", "idle+working"]);
    expect(await s.stopSubagent("art-1")).toBe(true);
    await send(level({ task_id: "m1", ambient: true }), ["running", "idle", "idle+working", "idle"]);
  });

  describe("Stop on an idle session that still counts background work (GH-239)", () => {
    it("drops the tasks the CLI's level does not name and shows idle", async () => {
      const { s, events, send } = await setup();
      // A run whose task_notification the session missed: it is in no level.
      await send(call("agent-x", "Agent", { description: "Lost" }), ["running"]);
      await send(task("task_started", "t9", "agent-x", { is_backgrounded: false }), ["running"]);
      await send(result(), ["running", "idle+working"]);
      await s.interrupt();
      expect(log(events)).toEqual(["running", "idle+working", "idle"]);
      expect(s.working()).toBe(false);
    });

    it("keeps a background run the level still names", async () => {
      const { s, events, send } = await setup();
      await send(level({ task_id: "t1" }), ["running"]);
      await bg(send);
      await send(call("agent-x", "Agent", { description: "Lost" }), ["running"]);
      await send(task("task_started", "t9", "agent-x", { is_backgrounded: false }), ["running"]);
      await send(result(), ["running", "idle+working"]);
      await s.interrupt();
      expect(log(events)).toEqual(["running", "idle+working", "idle+working"]);
      expect(await s.stopSubagent("agent-bg")).toBe(true);
      expect(await s.stopSubagent("agent-x")).toBe(false);
    });
  });

  describe("a turn whose end the session missed (GH-239 safety net)", () => {
    const reply = (stop_reason: string) => ({ type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "assistant", stop_reason, content: [{ type: "text", text: "x" }] } });
    const sys = (subtype: string, extra = {}) => ({ type: "system", subtype, uuid: randomUUID(), session_id: "x", ...extra });
    /** A prompted session whose turn streamed one reply and then nothing; `end` is the transcript end each check reads. */
    const quiet = async (end: () => Promise<{ size: number; last?: unknown }>, busy = () => false) => {
      const ctx = await setup({ cliTurnRunning: busy, transcriptEnd: end as never });
      await ctx.send(say(), ["running"]);
      return ctx;
    };
    const ended = (size = 100) => async () => ({ size, last: reply("end_turn") });
    const flush = () => new Promise((r) => setImmediate(r));
    const fake = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    it("goes idle after two quiet checks that find the CLI idle and the same transcript ending with end_turn", async () => {
      fake();
      try {
        const { events } = await quiet(ended());
        await vi.advanceTimersByTimeAsync(STALE_TURN_MS);
        await flush();
        expect(log(events).at(-1)).toBe("running");
        await vi.advanceTimersByTimeAsync(STALE_TURN_MS);
        await until(events, () => log(events).at(-1) === "idle");
      } finally {
        vi.useRealTimers();
      }
    });

    it("stays running while a quiet check cannot confirm the end: the transcript grew between the checks, its turn is open (a long tool call), or the CLI reports the session busy", async () => {
      let size = 100;
      const cases: { quiet: () => Promise<{ size: number; last?: unknown }>; busy?: () => boolean; checks: number }[] = [
        { quiet: async () => ({ size: size++, last: reply("end_turn") }), checks: 2 },
        { quiet: async () => ({ size: 1, last: reply("tool_use") }), checks: 3 },
        { quiet: ended(), busy: () => true, checks: 3 },
      ];
      for (const c of cases) {
        fake();
        try {
          const { events } = await quiet(c.quiet, c.busy);
          await vi.advanceTimersByTimeAsync(STALE_TURN_MS * c.checks);
          await flush();
          expect(log(events).at(-1)).toBe("running");
        } finally {
          vi.useRealTimers();
        }
      }
    });

    it("stays running during a compaction (status compacting until compact_boundary)", async () => {
      fake();
      try {
        const { events, send } = await quiet(ended());
        await send(sys("status", { status: "compacting" }), ["running"]);
        await vi.advanceTimersByTimeAsync(STALE_TURN_MS * 3);
        await flush();
        expect(log(events).at(-1)).toBe("running");
        await send(sys("compact_boundary", { compact_metadata: { trigger: "manual", pre_tokens: 1 } }), ["running"]);
        await vi.advanceTimersByTimeAsync(STALE_TURN_MS * 2);
        await until(events, () => log(events).at(-1) === "idle");
      } finally {
        vi.useRealTimers();
      }
    });

    it("stays running while a hook runs (hook_started without its hook_response); the query asks for hook events", async () => {
      fake();
      try {
        const { events, send, options } = await quiet(ended());
        expect(options().includeHookEvents).toBe(true);
        await send(sys("hook_started", { hook_id: "h1", hook_name: "Stop", hook_event: "Stop" }), ["running"]);
        await vi.advanceTimersByTimeAsync(STALE_TURN_MS * 3);
        await flush();
        expect(log(events).at(-1)).toBe("running");
        await send(sys("hook_response", { hook_id: "h1", hook_name: "Stop", hook_event: "Stop", output: "", stdout: "", stderr: "", outcome: "success" }), ["running"]);
        await vi.advanceTimersByTimeAsync(STALE_TURN_MS * 2);
        await until(events, () => log(events).at(-1) === "idle");
      } finally {
        vi.useRealTimers();
      }
    });

    it("a stream message that arrives during the transcript read keeps the turn running", async () => {
      fake();
      try {
        let release!: () => void;
        let reads = 0;
        const end = async () => {
          if (++reads === 2) await new Promise<void>((r) => (release = r));
          return { size: 100, last: reply("end_turn") };
        };
        const { events, send } = await quiet(end);
        await vi.advanceTimersByTimeAsync(STALE_TURN_MS * 2);
        await until(events, () => !!release);
        await send(sys("status", { status: null }), ["running"]);
        release();
        await flush();
        expect(log(events).at(-1)).toBe("running");
      } finally {
        vi.useRealTimers();
      }
    });

    it("a permission request that arrives during the transcript read keeps it waiting for the answer", async () => {
      fake();
      try {
        let release!: () => void;
        let reads = 0;
        const end = async () => {
          if (++reads === 2) await new Promise<void>((r) => (release = r));
          return { size: 100, last: reply("end_turn") };
        };
        const { events, options } = await quiet(end);
        await vi.advanceTimersByTimeAsync(STALE_TURN_MS * 2);
        await until(events, () => !!release);
        void options().canUseTool!("Bash", { command: "rm -rf x" }, { signal: new AbortController().signal, toolUseID: "tu-1", suggestions: [] } as never);
        await until(events, () => log(events).includes("needs_input"));
        release();
        await flush();
        expect(log(events).at(-1)).toBe("needs_input");
      } finally {
        vi.useRealTimers();
      }
    });

    it("Stop resets it within seconds: the idle CLI sends no result for the interrupt", async () => {
      fake();
      try {
        const { s, events } = await quiet(ended());
        await s.interrupt();
        await vi.advanceTimersByTimeAsync(INTERRUPT_GRACE_MS);
        await until(events, () => log(events).at(-1) === "idle");
      } finally {
        vi.useRealTimers();
      }
    });

    it("close() clears the quiet check", async () => {
      fake();
      try {
        let reads = 0;
        const { s } = await quiet(async () => (reads++, { size: 1, last: reply("end_turn") }));
        const closing = s.close();
        await vi.advanceTimersByTimeAsync(STALE_TURN_MS * 3);
        await closing;
        expect(reads).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

describe("shellOutput of a restored session (GH-442)", () => {
  const msg = (type: string, uuid: string, content: unknown) => ({ type, uuid, session_id: "s", parent_tool_use_id: null, message: { role: type, content } });
  const restored = (id: string, cwd: string, file: string, name = "Bash") => {
    const placeholder = `Command running in background with ID: rt1. Output is being written to: ${file}. You will be notified when it completes.`;
    return Session.restore(id, cwd, [
      msg("user", "u1", "go"),
      msg("assistant", "a1", [{ type: "tool_use", id: "tb1", name, input: { command: "ping x", run_in_background: true } }]),
      msg("user", "r1", [{ type: "tool_result", tool_use_id: "tb1", content: placeholder }]),
    ] as never, { query: fakeQuery as never });
  };

  it("reads the output file named by the placeholder result when it lies in the session's task folder; refuses one elsewhere", async () => {
    const id = randomUUID();
    const cwd = mkdtempSync(join(tmpdir(), "shell-restore-"));
    const dir = taskDirs(cwd, id)[0]!;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "rt1.output"), "restored-out\n");
    const ok = restored(id, cwd, join(dir, "rt1.output"));
    expect(await ok.shellOutput("tb1")).toEqual({ output: "restored-out\n", truncated: false });
    const outside = mkdtempSync(join(tmpdir(), "shell-restore-out-"));
    writeFileSync(join(outside, "rt1.output"), "elsewhere");
    expect(await restored(id, cwd, join(outside, "rt1.output")).shellOutput("tb1")).toBeUndefined();
    expect(await ok.shellOutput("nope")).toBeUndefined();
  });
});

describe("Next for you (GH-305)", { tags: ["regression"] }, () => {
  const result = () => ({ type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] });
  async function setup(opts: ConstructorParameters<typeof Session>[1] = {}) {
    let next!: (m: unknown) => void;
    let options!: Options;
    const query = (a: { options: Options }) => (options = a.options) && Object.assign((async function* () { for (;;) yield await new Promise((r) => (next = r)); })(), { supportedCommands: async () => [], stopTask: async () => {}, interrupt: async () => {}, close() {} });
    const s = started({ ...opts, query: query as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    await until(events, () => !!next);
    return { s, events, next: (m: unknown) => next(m), options: () => options };
  }
  const suggestions = (events: Event[]) => events.filter((e) => e.part.type === "prompt_suggestion").map((e) => (e.part as { text: string | null }).text);

  it("a suggestion after the result is a head part; the next turn clears it; the snapshot carries it", async () => {
    const t = await setup({ promptSuggestions: () => true });
    t.next(result());
    await until(t.events, (e) => e.part.type === "session_state" && e.part.state === "idle");
    t.next({ type: "prompt_suggestion", suggestion: "run the tests", uuid: randomUUID(), session_id: "x" });
    await until(t.events, (e) => e.part.type === "prompt_suggestion");
    expect(suggestions(t.events)).toEqual(["run the tests"]);
    expect(t.s.snapshot().snapshot.heads.some((e) => e.part.type === "prompt_suggestion" && e.part.text === "run the tests")).toBe(true);
    t.s.prompt("go on");
    await until(t.events, (e) => e.part.type === "prompt_suggestion" && e.part.text === null);
    expect(suggestions(t.events)).toEqual(["run the tests", null]);
  });

  it("a suggestion that arrives while the setting is off is dropped (a session started while it was on)", async () => {
    let on = true;
    const t = await setup({ promptSuggestions: () => on });
    t.next(result());
    await until(t.events, (e) => e.part.type === "session_state" && e.part.state === "idle");
    on = false;
    t.next({ type: "prompt_suggestion", suggestion: "late", uuid: randomUUID(), session_id: "x" });
    t.next({ type: "system", subtype: "init", uuid: randomUUID(), session_id: "x" });
    await new Promise((r) => setTimeout(r, 20));
    expect(suggestions(t.events)).toEqual([]);
    t.s.clearSuggestion();
    expect(suggestions(t.events)).toEqual([]);
  });

  it("clearSuggestion (setting turned off) clears a shown suggestion once and does nothing without one", async () => {
    const t = await setup({ promptSuggestions: () => true });
    t.s.clearSuggestion();
    expect(suggestions(t.events)).toEqual([]);
    t.next(result());
    await until(t.events, (e) => e.part.type === "session_state" && e.part.state === "idle");
    t.next({ type: "prompt_suggestion", suggestion: "run the tests", uuid: randomUUID(), session_id: "x" });
    await until(t.events, (e) => e.part.type === "prompt_suggestion");
    t.s.clearSuggestion();
    t.s.clearSuggestion();
    expect(suggestions(t.events)).toEqual(["run the tests", null]);
  });
});

describe("Allow and retry (GH-711)", () => {
  const idles = (events: Event[]) => events.filter((e) => e.part.type === "session_state" && e.part.state === "idle").length;
  const waitIdle = async (events: Event[], count: number) => {
    await until(events, () => idles(events) >= count);
  };
  const open = async () => {
    hookResults.length = 0;
    const s = new Session("/repo", { query: deniedQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("go");
    await waitIdle(events, 1);
    return { s, events };
  };
  const hasAllow = (r: unknown) => (r as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput?.permissionDecision === "allow";

  it("a classifier denial is a denied card with its reason; the query gets a PreToolUse callback hook that allows nothing by default", async () => {
    const { s, events } = await open();
    expect(lastPart(events, "dn-1")).toMatchObject({ status: "denied", denial: { by: "classifier", reason: "[Git Destructive]" } });
    expect(calls.at(-1)?.hooks?.PreToolUse?.[0]?.hooks).toHaveLength(1);
    expect(hookResults).toEqual([{}]);
    await s.close();
  });

  it("allowDenied emits the part as allowed, sends the follow-up naming the command, and the retried call runs once", async () => {
    const { s, events } = await open();
    s.allowDenied("dn-1");
    expect(lastPart(events, "dn-1")).toMatchObject({ denial: { allowed: true } });
    const sent = (events.find((e) => e.part.type === "user_text" && e.part.text.startsWith("Auto mode denied"))!.part as { text: string }).text;
    expect(sent).toContain("Auto mode denied your Bash call");
    expect(sent).toContain("git push --force");
    await waitIdle(events, 2);
    // Another description, same command: the hook allows it, no second denial.
    expect(hasAllow(hookResults.at(-1))).toBe(true);
    expect(lastPart(events, "dn-2")).toMatchObject({ tool: "Bash", status: "done" });
    await s.close();
  });

  it("the approval is consumed by the first matching call: a second identical call is denied again", async () => {
    const { s, events } = await open();
    s.allowDenied("dn-1");
    await waitIdle(events, 2);
    s.prompt("again");
    await waitIdle(events, 3);
    expect(hookResults.map(hasAllow)).toEqual([false, true, false]);
    expect(lastPart(events, "dn-3")).toMatchObject({ status: "denied" });
    await s.close();
  });

  it("an approval the follow-up's turn did not use is dropped at that turn's idle: a later identical call is denied", async () => {
    hookResults.length = 0;
    const s = new Session("/repo", { query: deniedQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("go run-ls");
    await waitIdle(events, 1);
    // The follow-up (no "run-ls" in it) makes the fake run `git push --force`: not the armed `ls`, so the hook allows nothing.
    s.allowDenied("dn-1");
    await waitIdle(events, 2);
    expect(hookResults.map(hasAllow)).toEqual([false, false]);
    s.prompt("again run-ls");
    await waitIdle(events, 3);
    expect(hookResults.map(hasAllow)).toEqual([false, false, false]);
    expect(lastPart(events, "dn-3")).toMatchObject({ status: "denied" });
    await s.close();
  });

  it("errors: unknown call, a second use", async () => {
    const { s } = await open();
    expect(() => s.allowDenied("nope")).toThrow(expect.objectContaining({ code: "unknown_call" }));
    s.allowDenied("dn-1");
    expect(() => s.allowDenied("dn-1")).toThrow(expect.objectContaining({ code: "unknown_call" }));
    await s.close();
  });

  it("a refused follow-up (rewinding) leaves the call retryable", async () => {
    const { s } = await open();
    const run = (s as unknown as { run: { rewinding: boolean } }).run;
    run.rewinding = true;
    expect(() => s.allowDenied("dn-1")).toThrow(expect.objectContaining({ code: "session_busy" }));
    run.rewinding = false;
    expect(() => s.allowDenied("dn-1")).not.toThrow();
    await s.close();
  });

  it("interrupt drops an armed approval", async () => {
    const { s, events } = await open();
    s.allowDenied("dn-1");
    await s.interrupt();
    await waitIdle(events, 2);
    expect(hasAllow(hookResults.at(-1))).toBe(false);
    await s.close();
  });
});

describe("Always allow (GH-756)", () => {
  const idles = (events: Event[]) => events.filter((e) => e.part.type === "session_state" && e.part.state === "idle").length;
  const waitIdle = (events: Event[], count: number) => until(events, () => idles(events) >= count);
  let tmp: string;
  const open = async (cwd = tmp) => {
    hookResults.length = 0;
    controlCalls.length = 0;
    Object.assign(ruleCheck, { omit: false, managedOnly: false, fail: false, failApply: false, seen: [] });
    const s = new Session(cwd, { query: deniedQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("go");
    await waitIdle(events, 1);
    return { s, events };
  };
  const sentText = (events: Event[]) => (events.find((e) => e.part.type === "user_text" && e.part.text.startsWith("Auto mode denied your"))?.part as { text: string } | undefined)?.text;
  beforeEach(() => void (tmp = realpathSync(mkdtempSync(join(tmpdir(), "always-allow-")))));
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it("this session: checks auto mode, applies the rule live, emits always, sends the follow-up naming the rule", async () => {
    const { s, events } = await open();
    expect(lastPart(events, "dn-1")).toMatchObject({ denial: { rule: "Bash(git push --force)" } });
    await s.alwaysAllowDenied("dn-1", "session");
    expect(ruleCheck.seen.at(-1)).toMatchObject({ permissionMode: "auto", settings: { disableAllHooks: true, permissions: { allow: ["Bash(git push --force)"] } } });
    expect(controlCalls).toContainEqual({ applyFlagSettings: { permissions: { allow: ["Bash(git push --force)"] } } });
    expect(lastPart(events, "dn-1")).toMatchObject({ denial: { allowed: true, always: "session" } });
    expect(sentText(events)).toContain("I added the allow rule `Bash(git push --force)` for this session");
    expect(sentText(events)).toContain("git push --force");
    expect(existsSync(join(tmp, ".claude", "settings.local.json"))).toBe(false);
    await waitIdle(events, 2);
    // The next CLI start gets the rule as allowedTools.
    await s.releaseQuery();
    s.prompt("again");
    await waitIdle(events, 3);
    expect(calls.filter((o) => o.allowedTools).at(-1)?.allowedTools).toEqual(["Bash(git push --force)"]);
    await s.close();
  });

  it("this project: writes the local settings file, then as this session", async () => {
    const { s, events } = await open();
    await s.alwaysAllowDenied("dn-1", "local");
    expect(JSON.parse(readFileSync(join(tmp, ".claude", "settings.local.json"), "utf8"))).toEqual({ permissions: { allow: ["Bash(git push --force)"] } });
    expect(lastPart(events, "dn-1")).toMatchObject({ denial: { allowed: true, always: "local" } });
    expect(sentText(events)).toContain("for this project");
    expect(controlCalls).toContainEqual({ applyFlagSettings: { permissions: { allow: ["Bash(git push --force)"] } } });
    await s.close();
  });

  it("auto mode would ignore the rule: nothing saved, no follow-up, the card unchanged and still retryable", async () => {
    const { s, events } = await open();
    ruleCheck.omit = true;
    await expect(s.alwaysAllowDenied("dn-1", "local")).rejects.toMatchObject({ code: "ignored_in_auto", message: expect.stringContaining("classifier") });
    expect(existsSync(join(tmp, ".claude"))).toBe(false);
    expect(sentText(events)).toBeUndefined();
    expect(lastPart(events, "dn-1")).toMatchObject({ denial: { by: "classifier" } });
    expect(lastPart(events, "dn-1")).not.toMatchObject({ denial: { allowed: true } });
    expect(controlCalls.some((c) => "applyFlagSettings" in (c as object))).toBe(false);
    expect(() => s.allowDenied("dn-1")).not.toThrow();
    await s.close();
  });

  it("managed-only policy and a failed check save nothing", async () => {
    const { s } = await open();
    ruleCheck.managedOnly = true;
    await expect(s.alwaysAllowDenied("dn-1", "local")).rejects.toMatchObject({ code: "managed_only" });
    ruleCheck.managedOnly = false;
    ruleCheck.fail = true;
    await expect(s.alwaysAllowDenied("dn-1", "local")).rejects.toMatchObject({ code: "check_failed", message: expect.stringContaining("CLI did not start") });
    expect(existsSync(join(tmp, ".claude"))).toBe(false);
    await s.close();
  });

  it("a write failure is settings_write_failed and sends nothing", async () => {
    const { s, events } = await open();
    writeFileSync(join(tmp, ".claude"), "not a directory");
    await expect(s.alwaysAllowDenied("dn-1", "local")).rejects.toMatchObject({ code: "settings_write_failed" });
    expect(sentText(events)).toBeUndefined();
    await s.close();
  });

  it("a failure after the rule is saved is rule_saved, says what failed, and keeps the card retryable", async () => {
    const { s, events } = await open();
    ruleCheck.failApply = true;
    await expect(s.alwaysAllowDenied("dn-1", "local")).rejects.toMatchObject({ code: "rule_saved", message: expect.stringContaining("CLI closed") });
    expect(JSON.parse(readFileSync(join(tmp, ".claude", "settings.local.json"), "utf8"))).toEqual({ permissions: { allow: ["Bash(git push --force)"] } });
    expect(sentText(events)).toBeUndefined();
    expect(lastPart(events, "dn-1")).not.toMatchObject({ denial: { allowed: true } });
    await s.close();
  });

  it("Always allow again after rule_saved adds the rule once", async () => {
    const { s } = await open();
    ruleCheck.failApply = true;
    await expect(s.alwaysAllowDenied("dn-1", "local")).rejects.toMatchObject({ code: "rule_saved" });
    ruleCheck.failApply = false;
    await s.alwaysAllowDenied("dn-1", "local");
    expect(controlCalls.filter((c) => "applyFlagSettings" in (c as object)).at(-1)).toEqual({ applyFlagSettings: { permissions: { allow: ["Bash(git push --force)"] } } });
    expect(JSON.parse(readFileSync(join(tmp, ".claude", "settings.local.json"), "utf8")).permissions.allow).toEqual(["Bash(git push --force)"]);
    await s.close();
  });

  it("errors: unknown call, no rule, a save already running, a second use", async () => {
    const { s } = await open();
    await expect(s.alwaysAllowDenied("nope", "session")).rejects.toMatchObject({ code: "unknown_call" });
    const first = s.alwaysAllowDenied("dn-1", "session");
    await expect(s.alwaysAllowDenied("dn-1", "session")).rejects.toMatchObject({ code: "session_busy" });
    await first;
    await expect(s.alwaysAllowDenied("dn-1", "session")).rejects.toMatchObject({ code: "unknown_call" });
    await s.close();
  });

  it("a call without a rule is no_rule", async () => {
    hookResults.length = 0;
    const s = new Session(tmp, { query: deniedQuery as never });
    const events: Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    s.prompt("go run-monitor");
    await waitIdle(events, 1);
    expect(lastPart(events, "dn-1")).toMatchObject({ tool: "Monitor", denial: { by: "classifier" } });
    await expect(s.alwaysAllowDenied("dn-1", "session")).rejects.toMatchObject({ code: "no_rule" });
    await s.close();
  });
});
