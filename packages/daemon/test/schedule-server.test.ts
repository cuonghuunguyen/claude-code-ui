// @module-tag user-visible
// GH-1448: a due Scheduled task starts a session in the daemon, with no browser connected.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { ScheduledRun, ScheduledTaskInput, ServerMessage } from "@claude-ui/protocol";
import { scheduledPromptOf, TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL } from "@claude-ui/protocol";
import { createDaemon } from "../src/server.ts";
import { createSettings } from "../src/settings.ts";
import { calls, clearQuery, fakeQuery, inputs, limitQuery, limitState, permissionQuery, permissionResults } from "./fake-query.ts";
import { claudeUi } from "./side-hub-harness.ts";
import { FINISH_DELAY_MS } from "../src/push.ts";

const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const servers: { close(): unknown }[] = [];
afterAll(() => servers.forEach((s) => s.close()));
vi.spyOn(console, "log").mockImplementation(() => {});
vi.spyOn(console, "warn").mockImplementation(() => {});

async function harness(extra: Partial<Parameters<typeof createDaemon>[0]> = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sched-server-")));
  const appSettings = createSettings({ file: join(dir, "settings.json") });
  const clock = { now: Date.parse("2027-03-01T00:30:00Z") };
  const http = createDaemon({ webRoot: dir, roots: [dir], query: fakeQuery as never, token, appSettings, claudeDir: join(dir, ".claude"), scheduler: { everyMs: 50, now: () => clock.now }, ...extra });
  servers.push(http);
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const port = (http.address() as AddressInfo).port;
  const connect = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
    const inbox: ServerMessage[] = [];
    ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
    await new Promise((r) => ws.once("open", r));
    const request = async (msg: object) => {
      const reqId = Math.random().toString(36);
      ws.send(JSON.stringify({ ...msg, reqId }));
      return vi.waitFor(() => inbox.find((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId) ?? Promise.reject(new Error("no reply")), { timeout: 5000 }) as unknown as Promise<{ type: string; result?: any; code?: string; message?: string }>;
    };
    return { request, inbox, close: () => ws.close() };
  };
  const client = await connect();
  const task = (o: Partial<ScheduledTaskInput> = {}) => ({ name: "Nightly check", prompt: `check ${Math.random()}`, cwd: dir, target: { kind: "main" }, schedule: { kind: "manual" }, timeZone: "UTC", ...o });
  const create = async (o: Partial<ScheduledTaskInput> = {}) => {
    const r = await client.request({ type: "schedule.create", task: task(o) });
    expect(r.type, r.message).toBe("reply");
    return r.result.task;
  };
  const history = async (taskId: string, c = client): Promise<ScheduledRun[]> => (await c.request({ type: "schedule.history", taskId })).result.runs;
  const ended = (taskId: string, n = 1, c = client) =>
    vi.waitFor(async () => {
      const runs = await history(taskId, c);
      expect(runs.filter((r) => r.endedAt)).toHaveLength(n);
      return runs;
    }, { timeout: 5000 });
  const sessions = async (c = client) => (await c.request({ type: "session.list" })).result.sessions as any[];
  return { dir, appSettings, clock, client, connect, task, create, history, ended, sessions };
}
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
/** A turn that ends while a subagent it started still runs: the session is idle and working. */
function backgroundQuery(a: Parameters<typeof fakeQuery>[0]) {
  let close = () => {};
  const closed = new Promise<void>((r) => (close = r));
  const stream = (async function* () {
    for await (const _ of a.prompt) {
      const base = { uuid: randomUUID(), session_id: a.options!.sessionId };
      yield { type: "system", subtype: "init", ...base };
      yield { type: "system", subtype: "background_tasks_changed", ...base, tasks: [{ task_id: "t1", task_type: "local_agent", description: "d" }] };
      yield { type: "system", subtype: "task_started", ...base, task_id: "t1", tool_use_id: "call1", description: "d", task_type: "local_agent" };
      yield { type: "result", subtype: "success", ...base, is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] };
      await closed;
      return;
    }
  })();
  const controls = Object.entries(fakeQuery(a)).filter(([k]) => !["next", "return", "throw"].includes(k));
  return Object.assign(stream, Object.fromEntries(controls), { close });
}
/** A turn that ends with `text`. */
const textQuery = (text: string) =>
  ((a: Parameters<typeof fakeQuery>[0]) => {
    const stream = (async function* () {
      for await (const m of a.prompt) {
        inputs.push(m);
        const base = { uuid: randomUUID(), session_id: a.options!.sessionId ?? a.options!.resume };
        yield { type: "system", subtype: "init", ...base };
        yield { type: "assistant", ...base, parent_tool_use_id: null, message: { id: "m1", role: "assistant", content: [{ type: "text", text }], usage: { input_tokens: 1, output_tokens: 1 } } };
        yield { type: "result", subtype: "success", ...base, is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] };
      }
    })();
    const controls = Object.entries(fakeQuery(a)).filter(([k]) => !["next", "return", "throw"].includes(k));
    return Object.assign(stream, Object.fromEntries(controls));
  }) as never;
/** A turn that never ends. */
function hanging(a: Parameters<typeof fakeQuery>[0]) {
  let close = () => {};
  const closed = new Promise<void>((r) => (close = r));
  const stream = (async function* () {
    for await (const _ of a.prompt) {
      yield { type: "system", subtype: "init", uuid: randomUUID(), session_id: a.options!.resume ?? a.options!.sessionId };
      await closed;
      return;
    }
  })();
  const controls = Object.entries(fakeQuery(a)).filter(([k]) => !["next", "return", "throw"].includes(k));
  return Object.assign(stream, Object.fromEntries(controls), { close });
}
/** The options of the CLI that runs session `id`. */
const cliOf = (id: string) => [...calls].reverse().find((o) => (o.sessionId === id || o.resume === id) && o.persistSession !== false)!;
const hourly = { name: "Again", prompt: "again", schedule: { kind: "cron", expr: "0 * * * *" } };
const promptsSent = () => inputs.map((m) => JSON.stringify(m.message.content));

describe("scheduled tasks in the daemon", { timeout: 30_000 }, () => {
  it("starts a due task with no client connected, with its prompt, settings and name", async () => {
    const h = await harness();
    const t = await h.create({ schedule: { kind: "cron", expr: "0 * * * *" }, model: "haiku", effort: "low", mode: "plan" });
    h.client.close();
    h.clock.now = Date.parse("2027-03-01T01:00:00Z");
    await vi.waitFor(() => expect(promptsSent().some((p) => p.includes(t.prompt))).toBe(true), { timeout: 5000 });
    expect(calls.find((o) => o.cwd === h.dir && o.title)).toMatchObject({ model: "haiku", effort: "low", permissionMode: "plan", title: "Nightly check" });
    const c = await h.connect();
    const [run] = await h.ended(t.id, 1, c);
    expect(run).toMatchObject({ outcome: "finished", trigger: "schedule", cwd: h.dir });
    expect((await h.sessions(c)).find((s) => s.id === run!.sessionId)).toMatchObject({ scheduledTaskId: t.id });
  });

  it("uses the Project's model, effort and mode when the task sets none", async () => {
    const h = await harness();
    h.appSettings.setProject("local", h.dir, { model: "haiku", effort: "high", mode: "acceptEdits" });
    const t = await h.create();
    await h.client.request({ type: "schedule.run", taskId: t.id });
    await h.ended(t.id);
    expect(calls.find((o) => o.cwd === h.dir && o.title)).toMatchObject({ model: "haiku", effort: "high", permissionMode: "acceptEdits" });
  });

  it("makes a new worktree for each run, and deleting the task keeps the sessions", async () => {
    const h = await harness();
    git(h.dir, "init", "-q", "-b", "main");
    writeFileSync(join(h.dir, "a.txt"), "a");
    git(h.dir, "add", "a.txt");
    git(h.dir, "commit", "-qm", "first");
    const t = await h.create({ target: { kind: "worktree" } });
    for (const n of [1, 2]) {
      await h.client.request({ type: "schedule.run", taskId: t.id });
      await h.ended(t.id, n);
    }
    const runs = await h.history(t.id);
    expect(new Set([h.dir, ...runs.map((r) => r.cwd)]).size).toBe(3);
    expect((await h.client.request({ type: "schedule.delete", taskId: t.id })).type).toBe("reply");
    expect((await h.sessions()).map((s) => s.id)).toEqual(expect.arrayContaining(runs.map((r) => r.sessionId)));
    expect((await h.client.request({ type: "schedule.list" })).result).toEqual({ tasks: [], features: ["checkCommand", "permissionTimeout", "sessionTarget", "endTime", "notify"] });
  });

  it("records a run that cannot start as failed and leaves no session or worktree", async () => {
    const h = await harness();
    const sub = join(h.dir, "gone");
    mkdirSync(sub);
    const t = await h.create({ cwd: sub });
    rmSync(sub, { recursive: true });
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    expect(run).toMatchObject({ outcome: "failed", reason: { code: "folder_gone" } });
    expect(run!.sessionId).toBeUndefined();

  });

  it.each(["main", "worktree"] as const)("removes the new session (and worktree) when the prompt is not taken, target %s", async (kind) => {
    // The CLI of the run cannot start.
    const h = await harness({ query: ((a: Parameters<typeof fakeQuery>[0]) => { if (a.options?.title) throw new Error("no CLI"); return fakeQuery(a); }) as never });
    git(h.dir, "init", "-q", "-b", "main");
    git(h.dir, "commit", "-qm", "first", "--allow-empty");
    const t = await h.create({ target: { kind } });
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    expect(run).toMatchObject({ outcome: "failed", reason: { code: "prompt_failed" } });
    // The record must not point at the deleted session or folder.
    expect([run!.sessionId, run!.cwd]).toEqual([undefined, undefined]);
    expect(await h.sessions()).toEqual([]);
    expect(git(h.dir, "worktree", "list").trim().split("\n")).toHaveLength(1);
    expect(git(h.dir, "branch", "--list").trim().split("\n")).toHaveLength(1);
  });

  it("a deleted task whose session is deleted during background work does not hold the Grace period", { tags: ["regression"] }, async () => {
    const h = await harness({ query: backgroundQuery as never });
    const t = await h.create();
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const sessionId = await vi.waitFor(async () => {
      const [run] = await h.history(t.id);
      const s = (await h.sessions()).find((x) => x.id === run?.sessionId);
      expect(run?.startedAt && s?.state).toBe("idle");
      return run!.sessionId!;
    });
    expect((servers.at(-1) as unknown as { busy(): boolean }).busy()).toBe(true);
    expect((await h.client.request({ type: "schedule.delete", taskId: t.id })).type).toBe("reply");
    expect((await h.client.request({ type: "session.delete", sessionId })).type).toBe("reply");
    await vi.waitFor(() => expect((servers.at(-1) as unknown as { busy(): boolean }).busy()).toBe(false), { timeout: 5000 });
  });

  // GH-1448: closing a session brings no busy change, and the run stayed active until a daemon restart.
  it("ends the run of a session deleted while its background work runs", { tags: ["regression"] }, async () => {
    const h = await harness({ query: backgroundQuery as never });
    const t = await h.create();
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const sessionId = await vi.waitFor(async () => {
      const [run] = await h.history(t.id);
      const s = (await h.sessions()).find((x) => x.id === run?.sessionId);
      expect(run?.startedAt && s?.state).toBe("idle");
      return run!.sessionId!;
    });
    expect((await h.client.request({ type: "session.delete", sessionId })).type).toBe("reply");
    const [run] = await h.ended(t.id);
    expect(run).toMatchObject({ outcome: "stopped", reason: { code: "session_closed" } });
    expect((await h.client.request({ type: "schedule.run", taskId: t.id })).type).toBe("reply");
  });

  // GH-1448: an Engine that lists its new session late showed it as "New session".
  it("shows a run's session with its title before the store lists it", { tags: ["regression"] }, async () => {
    const h = await harness({ history: { listSessions: async () => [], getSessionInfo: async () => ({ summary: "Nightly check" }) } as never });
    const t = await h.create();
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    expect((await h.sessions()).find((s) => s.id === run!.sessionId)).toMatchObject({ title: "Nightly check", transcript: false });
  });

  it("does not move a task to a folder on a Side", async () => {
    const h = await harness({ sides: new Proxy({ pathSide: () => "ubuntu", list: () => [{ id: "ubuntu", label: "Ubuntu" }], ready: () => [], refresh: async () => {} } as Record<string, unknown>, { get: (o, k) => (k === "then" ? undefined : (o[k as string] ?? (() => undefined))) }) as never });
    // `side: "local"`: a create without it goes to the Side that has the folder (side-schedules.test.ts).
    const r = await h.client.request({ type: "schedule.create", side: "local", task: h.task() });
    expect(r).toMatchObject({ code: "side_unsupported", message: expect.stringContaining("Ubuntu") });
    // A model's create sets no check command, also from a Hub.
    expect(await h.client.request({ type: "schedule.create", side: "local", author: "agent", task: h.task({ checkCommand: "true" }) })).toMatchObject({ message: expect.stringContaining("Only the user") });
  });

  /** Records the pushes; `clock.now` moves with the real time, as the requests are stamped with it. */
  async function watched(extra: Partial<Parameters<typeof createDaemon>[0]> = {}) {
    const pushes: { sessionId: string; body: string }[] = [];
    let offset = 0;
    const h = await harness({ push: { send: async (p: { sessionId: string; body: string }) => void pushes.push(p) } as never, scheduler: { everyMs: 50, now: () => Date.now() + offset }, ...extra });
    return { ...h, pushes, later: (ms: number) => (offset += ms) };
  }
  const settle = () => new Promise((r) => setTimeout(r, FINISH_DELAY_MS + 500));
  it("denies an unanswered permission request after the timeout without ending the turn", async () => {
    const h = await watched({ query: permissionQuery as never });
    const t = await h.create({ permissionTimeoutMinutes: 1, mode: "default" });
    const before = permissionResults.length;
    await h.client.request({ type: "schedule.run", taskId: t.id });
    await vi.waitFor(() => expect(h.pushes).toMatchObject([{ body: expect.stringContaining("Needs input"), always: true }]), { timeout: 5000 });
    h.later(61_000);
    const [run] = await h.ended(t.id);
    expect(run).toMatchObject({ outcome: "finished", reason: { code: "permission_timeout" }, requestTimedOut: { minutes: 1 } });
    expect(permissionResults[before]).toMatchObject({ behavior: "deny", message: expect.stringContaining("within 1 minute,") });
    expect(permissionResults[before]).not.toHaveProperty("interrupt", true);
  });

  it.each([
    ["exit 1", "nothing_to_do", "nothing_to_do"],
    ["no_such_command_xyz", "failed", "check_failed"],
  ])("starts no session when the check command is `%s`", async (checkCommand, outcome, code) => {
    const h = await watched();
    const t = await h.create({ checkCommand });
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    expect(run).toMatchObject({ outcome, reason: { code } });
    expect(await h.sessions()).toEqual([]);
    expect(h.pushes).toHaveLength(outcome === "failed" ? 1 : 0);
  });

  it("sends no finished notification for a run with nothing to report and archives its session", async () => {
    const tagged: string[] = [];
    // The fake CLI writes no transcript: the archive call is what counts.
    const history = { listSessions: async () => [], getSessionInfo: async () => undefined, tagSession: async (id: string, tag: string | null) => void (tag && tagged.push(id)) };
    const h = await watched({ query: textQuery("All fine.\nNOTHING_TO_REPORT"), history: history as never });
    const t = await h.create({ checkCommand: "test -d ." });
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    expect(run).toMatchObject({ outcome: "nothing_to_report" });
    await vi.waitFor(() => expect(tagged).toEqual([run!.sessionId]), { timeout: 8000 });
    await settle();
    expect(h.pushes).toEqual([]);
  });

  it("notifies for a run with findings and leaves its session", async () => {
    const h = await watched({ query: textQuery("Two tests fail.") });
    const t = await h.create();
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    await settle();
    expect(h.pushes).toMatchObject([{ body: "Two tests fail.", always: true }]);
    expect((await h.sessions()).find((s) => s.id === run!.sessionId)!.archived).toBeFalsy();
  });

  it("sends no finished notification with notify off, but the one of a failure, which follows the desktop switch", async () => {
    const h = await watched({ query: textQuery("Two tests fail.") });
    const t = await h.create({ notify: false });
    await h.client.request({ type: "schedule.run", taskId: t.id });
    expect(await h.ended(t.id)).toMatchObject([{ outcome: "finished" }]);
    await settle();
    expect(h.pushes).toEqual([]);
    // The start fails: no session event tells it.
    const f = await h.create({ notify: false, checkCommand: "no-such-command-x" });
    await h.client.request({ type: "schedule.run", taskId: f.id });
    expect(await h.ended(f.id)).toMatchObject([{ outcome: "failed" }]);
    await settle();
    expect(h.pushes).toHaveLength(1);
    expect(h.pushes[0]).not.toHaveProperty("always");
  });

  /** A turn that ends with an error result: the session goes idle. */
  const failingQuery = (a: Parameters<typeof fakeQuery>[0]) => {
    const stream = (async function* () {
      for await (const _ of a.prompt) yield { type: "result", subtype: "error_during_execution", uuid: randomUUID(), session_id: a.options!.sessionId, is_error: true, duration_ms: 1, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [], errors: [] };
    })();
    return Object.assign(stream, Object.fromEntries(Object.entries(fakeQuery(a)).filter(([k]) => !["next", "return", "throw"].includes(k))));
  };
  it.each([
    ["an error", failingQuery, "turn_failed", {}],
    ["the usage limit", limitQuery, "usage_limit", { usageLimit: { autoContinue: false } }],
  ])("notifies of a turn that ends with %s, with notify off too", async (_, query, code, settings) => {
    Object.assign(limitState, { inSeconds: 60, resetsAt: 0 });
    const h = await watched({ query: query as never });
    h.appSettings.set(settings as never);
    for (const notify of [false, true]) {
      h.pushes.length = 0;
      const t = await h.create({ notify, prompt: "limit" });
      await h.client.request({ type: "schedule.run", taskId: t.id });
      expect(await h.ended(t.id)).toMatchObject([{ outcome: "failed", reason: { code } }]);
      await settle();
      expect(h.pushes).toHaveLength(1);
      expect(h.pushes[0]!.body).not.toBe("Finished");
      expect("always" in h.pushes[0]!).toBe(notify);
    }
  });

  // GH-1449: the archive of a quiet run was cancelled by a prompt, not by a queued message.
  it("keeps the session of a quiet run that the user goes on with through the queue", { tags: ["regression"] }, async () => {
    const tagged: string[] = [];
    const history = { listSessions: async () => [], getSessionInfo: async () => undefined, tagSession: async (id: string, tag: string | null) => void (tag && tagged.push(id)) };
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let turns = 0;
    const query = ((a: Parameters<typeof fakeQuery>[0]) => {
      const stream = (async function* () {
        for await (const _ of a.prompt) {
          const base = { uuid: randomUUID(), session_id: a.options!.sessionId };
          yield { type: "system", subtype: "init", ...base };
          const first = !turns++;
          if (first) await gate;
          yield { type: "assistant", ...base, parent_tool_use_id: null, message: { id: `m${turns}`, role: "assistant", content: [{ type: "text", text: first ? "NOTHING_TO_REPORT" : "Because." }], usage: { input_tokens: 1, output_tokens: 1 } } };
          yield { type: "result", subtype: "success", ...base, is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] };
        }
      })();
      const controls = Object.entries(fakeQuery(a)).filter(([k]) => !["next", "return", "throw"].includes(k));
      return Object.assign(stream, Object.fromEntries(controls));
    }) as never;
    const h = await watched({ query, history: history as never });
    const t = await h.create();
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const sessionId = await vi.waitFor(async () => {
      const [run] = await h.history(t.id);
      expect(run?.startedAt).toBeTruthy();
      return run!.sessionId!;
    });
    expect((await h.client.request({ type: "session.enqueue", sessionId, text: "why?", images: [] })).type).toBe("reply");
    release();
    await h.ended(t.id);
    await vi.waitFor(() => expect(turns).toBe(2));
    // Over the 2 s grace of the archive.
    await new Promise((r) => setTimeout(r, 2500));
    expect(tagged).toEqual([]);
  });

  it("sends one push, the pause, for the third failed turn", async () => {
    const h = await watched({
      query: ((a: Parameters<typeof fakeQuery>[0]) => {
        const stream = (async function* () {
          for await (const _ of a.prompt) {
            const base = { uuid: randomUUID(), session_id: a.options!.sessionId };
            yield { type: "system", subtype: "init", ...base };
            yield { type: "result", subtype: "error_during_execution", ...base, is_error: true, duration_ms: 1, total_cost_usd: 0, errors: ["broken"], usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] };
          }
        })();
        const controls = Object.entries(fakeQuery(a)).filter(([k]) => !["next", "return", "throw"].includes(k));
        return Object.assign(stream, Object.fromEntries(controls));
      }) as never,
    });
    const t = await h.create();
    for (const n of [1, 2, 3]) {
      await h.client.request({ type: "schedule.run", taskId: t.id });
      await h.ended(t.id, n);
      await settle();
    }
    expect(h.pushes).toHaveLength(3);
    expect(h.pushes[2]!.body).toMatch(/^Paused after 3 failed runs/);
  });

  it("keeps a run at the usage limit active until the turn after the continue ended", async () => {
    Object.assign(limitState, { inSeconds: 1, resetsAt: 0 });
    const h = await watched({ query: limitQuery as never, autoContinue: { graceMs: 20, gapMs: 20, retryMs: 50 } });
    const t = await h.create({ prompt: "limit" });
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    expect(run).toMatchObject({ outcome: "finished" });
    expect(promptsSent().filter((p) => p.includes("continue"))).not.toEqual([]);
  });
});

// GH-1465: the tools of normal sessions.
describe("sessions that a schedule started", { timeout: 30_000 }, () => {
  const ran = async (h: Awaited<ReturnType<typeof harness>>) => {
    const t = await h.create();
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    return run!.sessionId!;
  };

  it("have no Scheduled task tools, nor do their forks and workers; a normal session has them", async () => {
    let n = 0;
    const history = {
      listSessions: async () => [],
      getSessionMessages: async () => [],
      listSubagents: async () => [],
      getSessionInfo: async (id: string) => ({ sessionId: id, summary: "s", cwd: dir, lastModified: 0 }),
      forkSession: async () => ({ sessionId: `22222222-3333-4444-8555-66666666666${n++}` }),
    };
    const h = await harness({ history: history as never, query: textQuery("done") });
    const dir = h.dir;
    h.appSettings.set({ orchestration: { enabled: true } } as never);
    const normal = (await h.client.request({ type: "session.create", cwd: dir })).result.session.id;
    await h.client.request({ type: "session.prompt", sessionId: normal, text: "hi", images: [] });
    const own = await claudeUi(await vi.waitFor(() => cliOf(normal) ?? Promise.reject(new Error("no CLI"))));
    expect([own.scheduleTools.length, own.plugin]).toEqual([7, true]);

    const scheduled = await ran(h);
    const run = await claudeUi(cliOf(scheduled));
    expect([run.scheduleTools, run.plugin]).toEqual([[], false]);
    const fork = (await h.client.request({ type: "session.fork", sessionId: scheduled })).result.session.id;
    await h.client.request({ type: "session.prompt", sessionId: fork, text: "hi", images: [] });
    const forked = await claudeUi(await vi.waitFor(() => cliOf(fork) ?? Promise.reject(new Error("no CLI"))));
    expect([forked.scheduleTools, forked.plugin]).toEqual([[], false]);

    const orchestration = (cliOf(scheduled).mcpServers!.orchestration as unknown as { instance: never }).instance;
    const worker = await claudeUi({ mcpServers: { "claude-ui": { instance: orchestration } } } as never);
    expect(await worker.call("worker_start", { name: "w1", prompt: "work", mode: "default", cwd: dir })).toContain('"w1"');
    const started = await vi.waitFor(async () => (await h.sessions()).find((s) => s.coordinatorId === scheduled) ?? Promise.reject(new Error("no worker")));
    const of = await claudeUi(await vi.waitFor(() => cliOf(started.id) ?? Promise.reject(new Error("no CLI"))));
    expect([of.scheduleTools, of.plugin]).toEqual([[], false]);
  });

  it("move a running server of a normal session to the heir on /clear", async () => {
    const modes = ((a: Parameters<typeof fakeQuery>[0]) => Object.assign(clearQuery(a), { setPermissionMode: async () => {} })) as never;
    const h = await harness({ query: modes });
    const id = (await h.client.request({ type: "session.create", cwd: h.dir })).result.session.id;
    await h.client.request({ type: "session.prompt", sessionId: id, text: "hi", images: [] });
    const cli = await vi.waitFor(() => cliOf(id) ?? Promise.reject(new Error("no CLI")));
    await vi.waitFor(async () => expect((await h.client.request({ type: "session.prompt", sessionId: id, text: "/clear", images: [] })).type).toBe("reply"));
    const heir = await vi.waitFor(async () => (await h.sessions()).find((s) => s.id !== id) ?? Promise.reject(new Error("no heir")));
    // A new task takes the mode of the session that calls.
    await h.client.request({ type: "session.subscribe", sessionId: heir.id, sinceSeq: 0 });
    const set = await h.client.request({ type: "session.setPermissionMode", sessionId: heir.id, mode: "plan" });
    expect(set.type, set.message).toBe("reply");
    expect(await (await claudeUi(cli)).call("schedule_create", { name: "n", prompt: "p", schedule: { kind: "manual" } })).toContain('"mode": "plan"');
  });

  it("stay refused after /clear: a CLI that starts later has no tools either", async () => {
    let n = 0;
    const history = { listSessions: async () => [], getSessionMessages: async () => [], listSubagents: async () => [], getSessionInfo: async (id: string) => ({ sessionId: id, summary: "s", cwd: dir0, lastModified: 0 }), forkSession: async () => ({ sessionId: `32222222-3333-4444-8555-66666666666${n++}` }) };
    const h = await harness({ history: history as never, query: clearQuery as never });
    const dir0 = h.dir;
    const id = await ran(h);
    await h.client.request({ type: "session.prompt", sessionId: id, text: "/clear", images: [] });
    const heir = await vi.waitFor(async () => (await h.sessions()).find((s) => s.id !== id) ?? Promise.reject(new Error("no heir")));
    await h.client.request({ type: "session.prompt", sessionId: heir.id, text: "hello", images: [] });
    const r = await vi.waitFor(async () => { const x = await h.client.request({ type: "session.fork", sessionId: heir.id }); if (x.type !== "reply") throw new Error(x.message); return x; }, { timeout: 8000 });
    expect(r.type, r.message).toBe("reply");
    const fork = r.result.session.id;
    await h.client.request({ type: "session.prompt", sessionId: fork, text: "hi", images: [] });
    const f = await claudeUi(await vi.waitFor(() => cliOf(fork) ?? Promise.reject(new Error("no CLI"))));
    expect([f.scheduleTools, f.plugin]).toEqual([[], false]);
  });
});

// GH-1452: the target of a task is a session of the user's.
describe("a scheduled task in an existing session", { timeout: 30_000 }, () => {
  const ID = "11111111-2222-4333-8444-555555555555";
  /** A daemon with one stored session `ID`, as the store of the Engine has it. */
  async function stored(extra: Partial<Parameters<typeof createDaemon>[0]> = {}) {
    const store = { cwd: "", gone: false, deleted: [] as string[], tagged: [] as string[], renamed: [] as string[] };
    const history = {
      listSessions: async () => [],
      getSessionInfo: async (id: string) => (id === ID && !store.gone ? { sessionId: ID, summary: "Mine", cwd: store.cwd, lastModified: 0 } : undefined),
      getSessionMessages: async () => [],
      listSubagents: async () => [],
      deleteSession: async (id: string) => void (store.deleted.push(id), (store.gone = true)),
      tagSession: async (id: string, tag: string | null) => void (tag && store.tagged.push(id)),
      renameSession: async (id: string) => void store.renamed.push(id),
    };
    const h = await harness({ history: history as never, ...extra });
    store.cwd = h.dir;
    const make = (o: Partial<ScheduledTaskInput> = {}) => h.create({ target: { kind: "session", sessionId: ID }, ...o });
    const run = async (taskId: string, n = 1, c = h.client) => {
      expect((await c.request({ type: "schedule.run", taskId })).type).toBe("reply");
      return (await h.ended(taskId, n, c))[0]!;
    };
    return { ...h, store, make, run };
  }
  /** The CLIs that resumed it since `from`; a probe persists nothing. */
  const resumed = (from: number) => calls.slice(from).filter((o) => o.resume === ID && o.persistSession !== false);
  const sentTo = (prompt: string) => inputs.map((m) => m.message.content).map((c) => (typeof c === "string" ? c : c.map((b: any) => b.text ?? "").join(""))).filter((t) => t.includes(prompt));

  it("continues it with its own settings, twice, and marks the prompt", async () => {
    // Not the fake's recorded turns: they report a permission mode of their own.
    const h = await stored({ query: textQuery("done") });
    const t = await h.make();
    const before = calls.length;
    // The user's own choice in the session.
    expect((await h.client.request({ type: "session.setPermissionMode", sessionId: ID, mode: "plan" })).type).toBe("reply");
    await h.run(t.id);
    const last = await h.run(t.id, 2);
    expect(last).toMatchObject({ outcome: "finished", sessionId: ID, cwd: h.dir });
    expect(sentTo(t.prompt).map(scheduledPromptOf)).toEqual([{ text: t.prompt, task: "Nightly check" }, { text: t.prompt, task: "Nightly check" }]);
    // The CLI that resumed it, once; the model is the session's own.
    const started = resumed(before);
    expect(started).toHaveLength(1);
    expect(started[0]!.model).toBeUndefined();
    expect((await h.sessions()).find((s) => s.id === ID)).toMatchObject({ permissionMode: "plan" });
    expect(h.store.renamed).toEqual([]);
    expect((await h.sessions()).find((s) => s.id === ID)?.scheduledTaskId).toBeUndefined();
  });

  it.each([
    ["runs a turn", ((a: Parameters<typeof fakeQuery>[0]) => hanging(a)) as never],
    ["waits for the user", permissionQuery as never],
  ])("skips a due time while the session %s", async (_, query) => {
    const h = await stored({ query });
    expect((await h.client.request({ type: "session.prompt", sessionId: ID, text: "mine", images: [] })).type).toBe("reply");
    const t = await h.make();
    const run = await h.run(t.id);
    expect(run).toMatchObject({ outcome: "skipped", reason: { code: "session_busy" } });
    expect(sentTo(t.prompt)).toEqual([]);
  });

  it("skips a session that a terminal CLI drives", async () => {
    const h = await stored();
    mkdirSync(join(h.dir, ".claude", "sessions"), { recursive: true });
    writeFileSync(join(h.dir, ".claude", "sessions", `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: ID, entrypoint: "cli", status: "busy" }));
    const t = await h.make();
    expect(await h.run(t.id)).toMatchObject({ outcome: "skipped", reason: { code: "session_busy", message: "A terminal CLI turn is running in this session" } });
    expect(sentTo(t.prompt)).toEqual([]);
  });

  it("goes on in it after a daemon restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sched-restart-"));
    const first = await stored({ scheduler: { dir, everyMs: 0 }, settingsFile: join(dir, "sessions.json") });
    const t = await first.make();
    await first.run(t.id);
    const second = await stored({ scheduler: { dir, everyMs: 0 }, settingsFile: join(dir, "sessions.json"), roots: [first.dir] });
    second.store.cwd = first.dir;
    const before = calls.length;
    expect(await second.run(t.id, 2)).toMatchObject({ outcome: "finished", sessionId: ID });
    expect(resumed(before)).toHaveLength(1);
  });

  it("pauses the task when the session is deleted, and refuses a resume", async () => {
    const h = await stored();
    const t = await h.make();
    expect((await h.client.request({ type: "session.delete", sessionId: ID })).type).toBe("reply");
    const row = async () => (await h.client.request({ type: "schedule.list" })).result.tasks[0];
    await vi.waitFor(async () => expect(await row()).toMatchObject({ enabled: false, pauseReason: { code: "session_deleted" } }));
    expect(await h.client.request({ type: "schedule.update", taskId: t.id, patch: { enabled: true } })).toMatchObject({ code: "unknown_session" });
  });

  it("does not archive it, and sends no push, for a run with nothing to report", async () => {
    const pushes: unknown[] = [];
    const h = await stored({ query: textQuery("NOTHING_TO_REPORT"), push: { send: async (p: unknown) => void pushes.push(p) } as never });
    const t = await h.make();
    expect(await h.run(t.id)).toMatchObject({ outcome: "nothing_to_report" });
    // Over the 2 s grace of the archive.
    await new Promise((r) => setTimeout(r, 2500));
    expect(h.store.tagged).toEqual([]);
    expect(pushes).toEqual([]);
  });

  // Data loss: the failed start of a new session deletes it.
  it("leaves it alone when the prompt is not taken", async () => {
    const h = await stored({ query: (() => { throw new Error("no CLI"); }) as never });
    const t = await h.make();
    expect(await h.run(t.id)).toMatchObject({ outcome: "failed", reason: { code: "prompt_failed" }, sessionId: ID });
    expect([h.store.deleted, h.store.tagged, h.store.renamed]).toEqual([[], [], []]);
  });

  it("refuses a change of the tasks in the scheduled turn, and takes it in the user's next one", async () => {
    let end = () => {};
    // A turn that ends when the user stops it.
    const stoppable = (a: Parameters<typeof fakeQuery>[0]) => {
      const q = hanging(a);
      return Object.assign(q, { interrupt: async () => (end = () => q.close(), end()) });
    };
    const h = await stored({ query: stoppable as never });
    h.appSettings.set({ orchestration: { enabled: true } } as never);
    const t = await h.make();
    const before = calls.length;
    expect((await h.client.request({ type: "schedule.run", taskId: t.id })).type).toBe("reply");
    const cli = await vi.waitFor(() => resumed(before)[0] ?? Promise.reject(new Error("no CLI")));
    await vi.waitFor(async () => expect((await h.history(t.id))[0]?.startedAt).toBeDefined());
    const ui = await claudeUi(cli);
    expect(await ui.call("schedule_create", hourly)).toMatch(/started by a schedule/);
    // Refused before any card.
    expect(await cli.canUseTool!("mcp__claude-ui__schedule_create", hourly, { signal: new AbortController().signal, toolUseID: "u1", mcpServer: { name: "claude-ui", source: "sdk" } } as never)).toMatchObject({ behavior: "allow" });
    // A worker started now stays without the tools after the turn.
    const orchestration = (cli.mcpServers!.orchestration as unknown as { instance: never }).instance;
    const coordinator = await claudeUi({ mcpServers: { "claude-ui": { instance: orchestration } } } as never);
    expect(await coordinator.call("worker_start", { name: "w1", prompt: "work", mode: "default", cwd: h.dir })).toContain('"w1"');
    const worker = await vi.waitFor(async () => (await h.sessions()).find((s) => s.coordinatorId === ID) ?? Promise.reject(new Error("no worker")));
    expect((await claudeUi(await vi.waitFor(() => cliOf(worker.id) ?? Promise.reject(new Error("no CLI"))))).scheduleTools).toEqual([]);
    const stop = await h.client.request({ type: "session.interrupt", sessionId: ID });
    expect(stop.type, stop.message).toBe("reply");
    await h.ended(t.id);
    expect(await ui.call("schedule_create", hourly)).toContain('"taskId"');
  });

  it("moves the task to the session that /clear went on in", async () => {
    const h = await stored({ query: clearQuery as never });
    const t = await h.make();
    expect((await h.client.request({ type: "session.prompt", sessionId: ID, text: "hi", images: [] })).type).toBe("reply");
    await vi.waitFor(async () => expect((await h.client.request({ type: "session.prompt", sessionId: ID, text: "/clear", images: [] })).type).toBe("reply"));
    await vi.waitFor(async () => {
      const [row] = (await h.client.request({ type: "schedule.list" })).result.tasks;
      expect(row).toMatchObject({ id: t.id, target: { kind: "session", sessionId: expect.not.stringMatching(ID) } });
    });
  });
});

describe("a scheduled task in the Assistant", { timeout: 30_000 }, () => {
  it("starts a new Assistant session with the Assistant's tools; neither it nor a session it started changes tasks", async () => {
    const assistantDir = join(realpathSync(mkdtempSync(join(tmpdir(), "sched-asst-"))), "assistant");
    let cwd = "";
    const history = {
      listSessions: async () => [],
      getSessionMessages: async () => [],
      listSubagents: async () => [],
      getSessionInfo: async (id: string) => ({ sessionId: id, summary: "s", cwd, lastModified: 0 }),
      forkSession: async () => ({ sessionId: "33333333-3333-4444-8555-666666666666" }),
    };
    const h = await harness({ assistantDir, query: textQuery("done"), history: history as never });
    cwd = h.dir;
    const list = (await h.client.request({ type: "session.list" })).result;
    // The default Engine is one the Assistant cannot run on.
    h.appSettings.set({ sessions: { engine: "codex" } } as never);
    const t = await h.create({ cwd: list.assistant.cwd, mode: "acceptEdits" });
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    expect(run).toMatchObject({ outcome: "finished", cwd: assistantDir });
    const id = run!.sessionId!;
    expect((await h.sessions()).find((s) => s.id === id)).toMatchObject({ assistant: true, scheduledTaskId: t.id });
    const cli = cliOf(id);
    expect(cli).toMatchObject({ permissionMode: "acceptEdits", settingSources: ["user"], title: "Nightly check" });

    // Its tools: the Assistant's, with the access of each project.
    const project = (await h.client.request({ type: "session.create", cwd: h.dir })).result.session.id as string;
    const own = await claudeUi({ mcpServers: { "claude-ui": cli.mcpServers!.assistant } } as never);
    expect(own.scheduleTools).toHaveLength(7);
    expect(await own.call("session_start", { project: h.dir, prompt: "fix it" })).toContain("request_access");
    expect(await own.call("schedule_delete", { taskId: t.id })).toContain("cannot change scheduled tasks");
    await h.client.request({ type: "settings.project", side: "local", cwd: h.dir, overrides: { assistantAccess: "full" } });
    const child = JSON.parse(await own.call("session_start", { project: h.dir, prompt: "fix it" })).sessionId as string;
    expect(child).not.toBe(project);
    expect((await claudeUi(cliOf(child))).scheduleTools).toEqual([]);
    // A fork it makes of the user's session descends from the run too.
    await h.client.request({ type: "session.prompt", sessionId: project, text: "hi", images: [] });
    await vi.waitFor(async () => expect((await h.sessions()).find((s) => s.id === project)?.state).toBe("idle"));
    const fork = JSON.parse(await own.call("session_fork", { sessionId: project })).sessionId as string;
    await h.client.request({ type: "session.prompt", sessionId: fork, text: "hi", images: [] });
    expect((await claudeUi(await vi.waitFor(() => cliOf(fork) ?? Promise.reject(new Error("no CLI"))))).scheduleTools).toEqual([]);
  });

  it("refuses a worktree and Codex", async () => {
    const assistantDir = join(realpathSync(mkdtempSync(join(tmpdir(), "sched-asst-"))), "assistant");
    const h = await harness({ assistantDir });
    for (const o of [{ target: { kind: "worktree" } }, { engine: "codex" }] as const)
      expect(await h.client.request({ type: "schedule.create", task: h.task({ cwd: assistantDir, ...o }) })).toMatchObject({ type: "error" });
  });
});
