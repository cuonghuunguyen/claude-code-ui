// @module-tag user-visible
// GH-1448: when a Scheduled task runs, how often, and what is recorded of it.
import { mkdirSync, mkdtempSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ScheduledRun, ScheduledTaskRow, ScheduleSpec } from "@claude-ui/protocol";
import { createScheduleStart, ScheduleError } from "../src/schedule-start.ts";
import { runNote } from "../src/schedule-rules.ts";
import { createScheduleStore } from "../src/schedule-store.ts";
import { createScheduler, type SchedulerDeps } from "../src/scheduler.ts";
import { createSettings } from "../src/settings.ts";

const at = (iso: string) => Date.parse(iso);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const dead = new Set<number>();
let pids = 1000;

/** One daemon over the config folder `dir`; `start` is a fake that opens the session `s<n>`. */
function daemon(dir: string, clock: { now: number }, o: { fail?: string; nothing?: string; busy?: Set<string>; limit?: Map<string, "continues" | "stopped">; stored?: (id: string) => Promise<{ cwd: string; archived: boolean } | undefined> } = {}) {
  const pid = ++pids;
  const starts: { name: string; runId: string; sessionId: string }[] = [];
  const busy = o.busy ?? new Set<string>();
  const limit = o.limit ?? new Map<string, "continues" | "stopped">();
  const requests = new Map<string, { id: string; at: number; what: string }[]>();
  const expired: string[] = [];
  const archived: string[] = [];
  const notes: string[] = [];
  const deps: SchedulerDeps = {
    store: createScheduleStore(dir),
    start: async (task, run, hooks) => {
      if (o.fail) throw new ScheduleError(o.fail, "it failed");
      if (o.nothing) return { nothing: o.nothing };
      const existing = task.target.kind === "session" ? task.target.sessionId : undefined;
      if (existing !== undefined) {
        const at = await deps.sessions.stored(existing);
        if (at?.archived) throw new ScheduleError("session_archived", "The session is archived");
      }
      const sessionId = existing ?? `s-${pid}-${starts.length + 1}`;
      await hooks.session(sessionId, task.cwd, existing !== undefined ? true : undefined);
      busy.add(sessionId);
      if (existing !== undefined) s.observe({ id: sessionId }, { part: { type: "user_text", id: "u", text: `${task.prompt}\n\n${runNote(task.name)}` } as never });
      starts.push({ name: task.name, runId: run.id, sessionId });
      return { sessionId, local: false };
    },
    allowed: (p) => p as string,
    visible: () => true,
    sideOf: () => undefined,
    isAssistantDir: () => false,
    isRepo: () => true,
    sessionState: (id) => (busy.has(id) ? "here" : undefined),
    sessions: { has: () => true, stored: o.stored ?? (async () => ({ cwd: dir, archived: false })) },
    changed: () => {},
    requests: (id) => requests.get(id) ?? [],
    expire: (id, requestId) => {
      expired.push(requestId);
      requests.set(id, (requests.get(id) ?? []).filter((r) => r.id !== requestId));
      return true;
    },
    limit: (id) => limit.get(id),
    archive: (id) => void archived.push(id),
    targetable: () => undefined,
    inTurn: (id) => busy.has(id),
    notify: (n) => void notes.push(n.body),
    now: () => clock.now,
    everyMs: 0,
    pid,
    live: (c) => !!c && !dead.has(c.pid),
  };
  const s = createScheduler(deps);
  const create = async (schedule: ScheduleSpec, extra: object = {}) => {
    const r = await s.create({ name: "t", prompt: "p", cwd: dir, target: { kind: "main" }, schedule, timeZone: "UTC", ...extra }, "user");
    if ("code" in r) throw new Error(`${r.code}: ${r.message}`);
    return r;
  };
  const row = (id: string): ScheduledTaskRow => s.list().tasks.find((t) => t.id === id)!;
  const history = (id: string): ScheduledRun[] => {
    const r = s.history(id);
    if ("code" in r) throw new Error(r.code);
    return r.runs;
  };
  const end = async (sessionId: string) => (busy.delete(sessionId), await s.busyChanged(sessionId, false));
  const run = async (id: string) => (await s.runNow(id), await s.settled());
  return { s, pid, starts, busy, limit, requests, expired, archived, notes, run, create, row, history, end, tick: async () => (await s.tick(), await s.settled()) };
}
const fresh = () => ({ dir: mkdtempSync(join(tmpdir(), "sched-")), clock: { now: at("2027-03-01T00:30:00Z") } });
const hourly: ScheduleSpec = { kind: "cron", expr: "0 * * * *" };

describe("scheduler", () => {
  it("catches up only the latest of several missed times", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly);
    clock.now += 3 * HOUR;
    await d.tick();
    await d.tick();
    expect(d.starts).toHaveLength(1);
    expect(d.history(t.id)).toMatchObject([{ trigger: "catchup", outcome: "running", due: at("2027-03-01T03:00:00Z"), reason: { code: "missed" } }]);
  });

  it("runs nothing for a time missed more than 7 days ago", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create({ kind: "cron", expr: "0 0 2 3 *" });
    clock.now = at("2027-03-10T00:00:01Z");
    await d.tick();
    expect(d.history(t.id)).toEqual([]);
  });

  it("does not catch up the time a task was paused", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly);
    await d.s.update(t.id, { enabled: false });
    expect(d.row(t.id).nextRuns).toEqual([]);
    clock.now += 3 * HOUR;
    await d.s.update(t.id, { enabled: true });
    await d.tick();
    expect(d.starts).toHaveLength(0);
  });

  it("records a due time during an active run as skipped and starts nothing", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly);
    clock.now = at("2027-03-01T01:00:00Z");
    await d.tick();
    clock.now = at("2027-03-01T02:00:00Z");
    await d.tick();
    expect(d.starts).toHaveLength(1);
    expect(d.history(t.id).map((r) => [r.outcome, r.reason?.code])).toEqual([["skipped", "run_active"], ["running", undefined]]);
    await d.end(d.starts[0]!.sessionId);
    expect(d.history(t.id)[1]).toMatchObject({ outcome: "finished", endedAt: clock.now });
    expect(d.row(t.id).active).toBeUndefined();
  });

  it.each([
    ["finished", undefined, []],
    ["stopped", undefined, [{ type: "turn_interrupted", id: "a" }]],
    ["failed", "turn_failed", [{ type: "turn_result", id: "a", durationMs: 1, usage: {}, isError: true }]],
  ])("records the end of a run as %s", async (outcome, code, parts) => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create({ kind: "manual" });
    await d.s.runNow(t.id);
    await d.s.settled();
    for (const part of parts) d.s.observe({ id: d.starts[0]!.sessionId }, { part: part as never });
    await d.end(d.starts[0]!.sessionId);
    expect([d.history(t.id)[0]!.outcome, d.history(t.id)[0]!.reason?.code]).toEqual([outcome, code]);
  });

  it("starts one run when two daemons on one config folder tick together", async () => {
    const { dir, clock } = fresh();
    const a = daemon(dir, clock);
    const b = daemon(dir, clock);
    const t = await a.create(hourly);
    clock.now = at("2027-03-01T01:00:00Z");
    await Promise.all([a.tick(), b.tick()]);
    expect(a.starts.length + b.starts.length).toBe(1);
    expect(b.history(t.id)).toHaveLength(1);
  });

  it("starts a claim of a stopped daemon that has no session once more, and stops one that has a session", async () => {
    const { dir, clock } = fresh();
    const a = daemon(dir, clock);
    const hung = await a.create(hourly, { name: "claimed" });
    // The daemon stops between the claim and the session.
    const deps = createScheduleStore(dir);
    await deps.lock(() => deps.runs.change((d) => (d.tasks[hung.id] = { handled: clock.now, runs: [{ id: "r1", due: clock.now, at: clock.now, trigger: "schedule", outcome: "starting", owner: { pid: a.pid, at: 1 }, attempts: 1 }] })));
    const started = await a.create({ kind: "manual" }, { name: "started" });
    await a.s.runNow(started.id);
    await a.s.settled();
    dead.add(a.pid);
    const b = daemon(dir, clock);
    await b.tick();
    expect(b.starts.map((s) => [s.name, s.runId])).toEqual([["claimed", "r1"]]);
    expect(b.history(started.id)[0]).toMatchObject({ outcome: "stopped", reason: { code: "daemon_stopped" } });
  });

  it("records a failed start and leaves the last run as it was", async () => {
    const { dir, clock } = fresh();
    const good = daemon(dir, clock);
    const t = await good.create({ kind: "manual" });
    await good.s.runNow(t.id);
    await good.s.settled();
    await good.end(good.starts[0]!.sessionId);
    const lastRun = good.row(t.id).lastRun;
    const bad = daemon(dir, clock, { fail: "folder_gone" });
    await bad.s.runNow(t.id);
    await bad.s.settled();
    expect(bad.history(t.id)[0]).toMatchObject({ outcome: "failed", reason: { code: "folder_gone", message: "it failed" } });
    expect(bad.history(t.id)[0]!.startedAt).toBeUndefined();
    expect(bad.row(t.id).lastRun).toEqual(lastRun);
  });

  it("runs a one-time task once and turns it off; a new instance has the task and its history", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create({ kind: "once", at: "2027-03-01T01:00" });
    clock.now = at("2027-03-01T01:00:05Z");
    await d.tick();
    await d.end(d.starts[0]!.sessionId);
    await d.tick();
    const again = daemon(dir, clock);
    await again.tick();
    expect(again.starts).toEqual([]);
    expect(again.row(t.id).enabled).toBe(false);
    expect(again.history(t.id)).toMatchObject([{ trigger: "schedule", outcome: "finished" }]);
    expect(await again.s.update(t.id, { enabled: true })).toMatchObject({ code: "bad_schedule" });
    expect(await again.s.update(t.id, { name: "renamed" })).toMatchObject({ name: "renamed", enabled: false });
  });

  it("records a one-time task that is more than 7 days late as skipped", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create({ kind: "once", at: "2027-03-01T01:00" });
    clock.now += 8 * DAY;
    await d.tick();
    expect(d.history(t.id)).toMatchObject([{ outcome: "skipped", reason: { code: "missed_too_old" } }]);
    expect(d.row(t.id).enabled).toBe(false);
  });

  it("Run now runs a paused task and is refused while a run is active", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly, { enabled: false });
    expect(await d.s.runNow(t.id)).toMatchObject({ trigger: "manual", outcome: "starting" });
    await d.s.settled();
    expect(await d.s.runNow(t.id)).toMatchObject({ code: "run_active" });
    expect(d.starts).toHaveLength(1);
  });

  it("starts nothing when the claim cannot be saved", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly);
    clock.now = at("2027-03-01T01:00:00Z");
    mkdirSync(join(dir, `scheduled-runs.json.${process.pid}.tmp`));
    expect(await d.s.runNow(t.id)).toMatchObject({ code: "save_failed" });
    await d.tick();
    expect(d.starts).toEqual([]);
    rmdirSync(join(dir, `scheduled-runs.json.${process.pid}.tmp`));
    await d.tick();
    expect(d.starts).toHaveLength(1);
  });

  it("keeps the defaults of a field that a patch unsets", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly, { enabled: false });
    expect(await d.s.update(t.id, { timeZone: null, enabled: null })).toMatchObject({ timeZone: expect.any(String), enabled: true });
  });

  it("does not send the prompt when the session did not take the task's mode", async () => {
    const { dir } = fresh();
    const sent: string[] = [];
    const deleted: string[] = [];
    const start = createScheduleStart({
      settings: () => createSettings().get(),
      catalogue: () => ({ startMode: async () => "default" }) as never,
      allowed: (p) => p,
      sessions: {
        create: async () => ({ id: "s1", info: () => ({ permissionMode: "default" }) }) as never,
        prompt: async (_s, text) => void sent.push(text),
        remove: async (id) => void deleted.push(id),
        stored: async () => undefined,
        open: async () => ({ session: ({}) as never }),
        busy: () => undefined,
      },
      isAssistantDir: () => false,
      createWorktree: async () => undefined,
      link: () => {},
    });
    const task = { id: "t", name: "t", prompt: "p", cwd: dir, target: { kind: "main" }, schedule: { kind: "manual" }, mode: "plan" } as never;
    await expect(start(task, { id: "r" }, { session: async () => {}, wanted: () => true, signal: new AbortController().signal })).rejects.toMatchObject({ code: "set_failed" });
    expect([sent, deleted]).toEqual([[], ["s1"]]);
  });

  it.each([
    ["a missing name", { name: "" }, "bad_request"],
    ["an unknown field", { nope: 1 }, "bad_request"],
    ["a check command from anyone but the user", { checkCommand: "true" }, "bad_request"],
    ["a timeout that is not a whole number", { permissionTimeoutMinutes: 1.5 }, "bad_request"],
    ["bypass without the flag", { mode: "bypassPermissions" }, "bad_request"],
    ["a bad expression", { schedule: { kind: "cron", expr: "x" } }, "bad_schedule"],
    ["an existing session from anyone but the user", { target: { kind: "session", sessionId: "a" } }, "bad_request"],
    ["an end time that has passed", { endAt: "2027-01-01T00:00" }, "bad_schedule"],
  ])("refuses %s", async (_, extra, code) => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    expect(await d.s.create({ name: "t", prompt: "p", cwd: dir, target: { kind: "main" }, schedule: hourly, ...extra })).toMatchObject({ code });
    vi.restoreAllMocks();
  });

  const MIN = 60_000;
  const request = (at: number) => [{ id: "q1", at, what: "Bash: rm x" }];

  it("denies a request that nobody answered in time, records it and runs the next due time", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly, { permissionTimeoutMinutes: 5 });
    clock.now = at("2027-03-01T01:00:00Z");
    await d.tick();
    const session = d.starts[0]!.sessionId;
    d.requests.set(session, request(clock.now));
    clock.now += 4 * MIN;
    await d.tick();
    expect(d.expired).toEqual([]);
    clock.now += MIN;
    await d.tick();
    expect(d.expired).toEqual(["q1"]);
    d.s.observe({ id: session }, { part: { type: "assistant_text", id: "a", text: "NOTHING_TO_REPORT" } as never });
    await d.end(session);
    // A denied step is never quiet.
    expect(d.history(t.id)[0]).toMatchObject({ outcome: "finished", reason: { code: "permission_timeout" }, requestTimedOut: { minutes: 5, what: "Bash: rm x" } });
    expect(d.archived).toEqual([]);
    clock.now = at("2027-03-01T02:00:00Z");
    await d.tick();
    expect(d.starts).toHaveLength(2);
  });

  it("waits without limit for a task with timeout 0", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create({ kind: "manual" }, { permissionTimeoutMinutes: 0 });
    await d.run(t.id);
    d.requests.set(d.starts[0]!.sessionId, request(clock.now));
    clock.now += 7 * DAY;
    await d.tick();
    expect(d.expired).toEqual([]);
  });

  it.each([
    ["the marker alone", "NOTHING_TO_REPORT", [], "nothing_to_report"],
    ["the marker after a summary, in bold", "All fine.\n\n**NOTHING_TO_REPORT**\n", [], "nothing_to_report"],
    ["the marker in the middle", "NOTHING_TO_REPORT\nbut one file is broken", [], "finished"],
    ["the marker and an error", "NOTHING_TO_REPORT", [{ type: "turn_result", id: "r", durationMs: 1, usage: {}, isError: true }], "failed"],
    ["findings", "Two tests fail.", [], "finished"],
  ])("ends a run whose last text is %s", async (_, text, parts, outcome) => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create({ kind: "manual" });
    await d.run(t.id);
    const id = d.starts[0]!.sessionId;
    for (const part of [{ type: "assistant_text", id: "a", text }, ...parts]) d.s.observe({ id }, { part: part as never });
    expect(d.s.quietEnd(id)).toBe(outcome === "nothing_to_report");
    await d.end(id);
    expect(d.history(t.id)[0]!.outcome).toBe(outcome);
    expect(d.archived).toEqual(outcome === "nothing_to_report" ? [id] : []);
  });

  it("pauses a task after 3 failed runs in a row with one notification; a resume resets the count", async () => {
    const { dir, clock } = fresh();
    const bad = daemon(dir, clock, { fail: "folder_gone" });
    const idle = daemon(dir, clock, { nothing: "code 1" });
    const t = await bad.create(hourly);
    await bad.run(t.id);
    await idle.run(t.id);
    await bad.run(t.id);
    expect(bad.row(t.id).enabled).toBe(true);
    expect(idle.notes).toEqual([]);
    await bad.run(t.id);
    expect(bad.row(t.id).enabled).toBe(false);
    expect(bad.notes).toEqual(["Failed · it failed", "Failed · it failed", "Paused after 3 failed runs · it failed"]);
    expect(bad.history(t.id)[0]!.reason?.message).toBe("it failed. The task was paused after 3 failed runs in a row");
    await bad.s.update(t.id, { enabled: true });
    await bad.run(t.id);
    expect(bad.row(t.id).enabled).toBe(true);
  });

  it("does not archive a session that got a prompt while the end of its run was saved", { tags: ["regression"] }, async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create({ kind: "manual" });
    await d.run(t.id);
    const id = d.starts[0]!.sessionId;
    d.s.observe({ id }, { part: { type: "assistant_text", id: "a", text: "NOTHING_TO_REPORT" } as never });
    const ended = d.end(id);
    await Promise.resolve();
    await Promise.resolve();
    await d.s.busyChanged(id, true);
    await ended;
    expect(d.history(t.id)[0]!.outcome).toBe("nothing_to_report");
    expect(d.archived).toEqual([]);
  });

  it("starts the count again after a run that succeeded", async () => {
    const { dir, clock } = fresh();
    const bad = daemon(dir, clock, { fail: "folder_gone" });
    const good = daemon(dir, clock);
    const t = await bad.create({ kind: "manual" });
    await bad.run(t.id);
    await bad.run(t.id);
    await good.run(t.id);
    await good.end(good.starts[0]!.sessionId);
    await bad.run(t.id);
    await bad.run(t.id);
    expect(bad.row(t.id).enabled).toBe(true);
  });

  it.each([
    ["finished once the continue ran", "cleared", "finished"],
    ["failed when the continue is cancelled", "cancelled", "failed"],
  ])("keeps a run at the usage limit active: %s", async (_, then, outcome) => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly);
    clock.now = at("2027-03-01T01:00:00Z");
    await d.tick();
    const id = d.starts[0]!.sessionId;
    d.limit.set(id, "continues");
    await d.end(id);
    clock.now = at("2027-03-01T02:00:00Z");
    await d.tick();
    expect(d.history(t.id).map((r) => r.outcome)).toEqual(["skipped", "running"]);
    d.limit.delete(id);
    if (then === "cancelled") await d.tick();
    else {
      await d.s.busyChanged(id, true);
      await d.end(id);
    }
    expect(d.history(t.id)[1]).toMatchObject({ outcome, ...(outcome === "failed" && { reason: { code: "usage_limit" } }) });
  });

  it("fails a run at the usage limit that does not continue", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create({ kind: "manual" });
    await d.run(t.id);
    d.limit.set(d.starts[0]!.sessionId, "stopped");
    await d.end(d.starts[0]!.sessionId);
    expect(d.history(t.id)[0]).toMatchObject({ outcome: "failed", reason: { code: "usage_limit" } });
  });

  it("lets only the user set a check command or move the folder of a task that has one", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create({ kind: "manual" }, { checkCommand: "true" });
    for (const patch of [{ checkCommand: "false" }, { checkCommand: null }, { cwd: tmpdir() }]) expect(await d.s.update(t.id, patch)).toMatchObject({ code: "bad_request" });
    expect(await d.s.update(t.id, { name: "renamed" })).toMatchObject({ name: "renamed", checkCommand: "true" });
  });

  it("keeps the real runs when many checks found nothing to do", async () => {
    const { dir, clock } = fresh();
    const good = daemon(dir, clock);
    const idle = daemon(dir, clock, { nothing: "code 1" });
    const t = await good.create({ kind: "manual" });
    await good.run(t.id);
    await good.end(good.starts[0]!.sessionId);
    for (let i = 0; i < 101; i++) await idle.run(t.id);
    expect(idle.history(t.id).filter((r) => r.outcome === "finished")).toHaveLength(1);
    expect(idle.history(t.id)[0]).toMatchObject({ outcome: "nothing_to_do", reason: { code: "nothing_to_do", message: "code 1" } });
  });

  it("does not start a stored bypass task on a daemon without the flag", async () => {
    const { dir } = fresh();
    const created: string[] = [];
    const start = createScheduleStart({
      settings: () => createSettings().get(),
      catalogue: () => ({ startMode: async () => "default" }) as never,
      allowed: (p) => p,
      sessions: {
        create: async () => (created.push("s"), {}) as never,
        prompt: async () => undefined,
        remove: async () => {},
        stored: async () => undefined,
        open: async () => ({ session: ({}) as never }),
        busy: () => undefined,
      },
      isAssistantDir: () => false,
      createWorktree: async () => undefined,
      link: () => {},
    });
    const task = { id: "t", name: "t", prompt: "p", cwd: dir, target: { kind: "main" }, schedule: { kind: "manual" }, mode: "bypassPermissions" } as never;
    await expect(start(task, { id: "r" }, { session: async () => {}, wanted: () => true, signal: new AbortController().signal })).rejects.toMatchObject({ code: "bypass_not_allowed" });
    expect(created).toEqual([]);
  });
});

it("counts as active from the claim until the run ends, also while a request waits or a limit continues", async () => {
  const { dir, clock } = fresh();
  const d = daemon(dir, clock);
  const t = await d.create({ kind: "manual" });
  expect(d.s.active()).toBe(false);
  await d.run(t.id);
  const sessionId = d.starts[0]!.sessionId;
  d.requests.set(sessionId, [{ id: "r", at: clock.now, what: "Bash: ls" }]);
  expect(d.s.active()).toBe(true);
  d.limit.set(sessionId, "continues");
  await d.end(sessionId);
  expect(d.s.active()).toBe(true);
  d.limit.delete(sessionId);
  await d.end(sessionId);
  expect(d.s.active()).toBe(false);
});

describe("a task in an existing session", () => {
  const target = { kind: "session", sessionId: "mine" } as const;

  it("refuses a mode of its own", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    expect(await d.s.create({ name: "t", prompt: "p", cwd: dir, target, schedule: hourly, mode: "plan" }, "user")).toMatchObject({ code: "bad_request" });
  });

  it("lets one of two tasks due at once run and skips the other", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const a = await d.create(hourly, { target });
    const b = await d.create(hourly, { target });
    clock.now = at("2027-03-01T01:00:00Z");
    await d.tick();
    const outcomes = () => [a, b].map((t) => [d.history(t.id)[0]!.outcome, d.history(t.id)[0]!.reason?.code]).sort();
    expect(outcomes()).toEqual([["running", undefined], ["skipped", "session_busy"]]);
    await d.end("mine");
    expect(outcomes()).toEqual([["finished", undefined], ["skipped", "session_busy"]]);
  });

  it("ends a run with its turn while background work goes on", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly, { target });
    clock.now = at("2027-03-01T01:00:00Z");
    await d.tick();
    d.busy.delete("mine");
    d.s.observe({ id: "mine" }, { part: { type: "session_state", id: "session_state", state: "idle", working: true } as never });
    await d.s.settled();
    expect(d.history(t.id)[0]).toMatchObject({ outcome: "finished" });
  });

  it("pauses for an archived session, and only fails the run when the store cannot be read", async () => {
    const { dir, clock } = fresh();
    let state: "ok" | "archived" | "unreadable" = "ok";
    const d = daemon(dir, clock, {
      stored: async () => {
        if (state === "unreadable") throw new ScheduleError("engine_off", "off");
        return { cwd: dir, archived: state === "archived" };
      },
    });
    const t = await d.create({ kind: "manual" }, { target });
    state = "unreadable";
    await d.run(t.id);
    expect(d.row(t.id)).toMatchObject({ enabled: true, last: { outcome: "failed", reason: { code: "engine_off" } } });
    state = "archived";
    await d.run(t.id);
    expect(d.row(t.id)).toMatchObject({ enabled: false, pauseReason: { code: "session_archived" }, last: { outcome: "skipped" } });
    expect(d.notes).toEqual(["Failed · off", "Paused · The session is archived"]);
    expect(await d.s.update(t.id, { enabled: true }, "user")).toMatchObject({ code: "session_archived" });
    state = "ok";
    expect(await d.s.update(t.id, { enabled: true }, "user")).toMatchObject({ enabled: true });
    expect(d.row(t.id).pauseReason).toBeUndefined();
  });
});

describe("what an existing session target guards", () => {
  it("does not steer a turn that starts while the session syncs", async () => {
    const { dir } = fresh();
    let busy: string | undefined;
    const sent: string[] = [];
    const start = createScheduleStart({
      allowed: (p: string) => p,
      sessions: {
        stored: async () => ({ cwd: dir, archived: false }),
        busy: () => busy,
        open: async () => ({ session: { id: "mine", cwd: dir, info: () => ({ permissionMode: "default" }) } as never }),
        prompt: async (_s: never, text: string, _i: never, stillWanted: () => boolean) => {
          busy = "A turn is running in this session";
          if (!stillWanted()) return { code: "cancelled", message: "cancelled" };
          sent.push(text);
        },
      },
    } as never);
    const task = { id: "t", name: "t", prompt: "p", cwd: dir, target: { kind: "session", sessionId: "mine" } } as never;
    expect(await start(task, { id: "r" }, { session: async () => {}, wanted: () => true, signal: new AbortController().signal })).toEqual({ skipped: { code: "session_busy", message: busy } });
    expect(sent).toEqual([]);
  });

  it("follows the session that /clear made, and leaves the task when the old one is deleted", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly, { target: { kind: "session", sessionId: "mine" } });
    await d.s.sessionMoved("mine", "heir");
    await d.s.sessionGone("mine");
    expect(d.row(t.id)).toMatchObject({ enabled: true, target: { sessionId: "heir" } });
  });

  it("drops the pause reason when the target changes", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly, { target: { kind: "session", sessionId: "mine" } });
    await d.s.sessionGone("mine");
    await d.s.update(t.id, { target: { kind: "main" } }, "user");
    expect(d.row(t.id)).toMatchObject({ enabled: false, target: { kind: "main" } });
    expect(d.row(t.id).pauseReason).toBeUndefined();
  });
});

describe("an end time", () => {
  it("starts nothing at or after it, also no catch-up, and turns the task off", async () => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    const t = await d.create(hourly, { endAt: "2027-03-01T02:00" });
    expect(d.row(t.id).nextRuns).toEqual([at("2027-03-01T01:00:00Z")]);
    // 01:00 was missed and the end has passed.
    clock.now = at("2027-03-01T02:00:00Z");
    await d.tick();
    expect(d.starts).toEqual([]);
    expect(d.row(t.id)).toMatchObject({ enabled: false, nextRuns: [] });
    expect(d.notes).toEqual([]);
  });
});
