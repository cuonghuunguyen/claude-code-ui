// @module-tag user-visible
// GH-1448: when a Scheduled task runs, how often, and what is recorded of it.
import { mkdirSync, mkdtempSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ScheduledRun, ScheduledTaskRow, ScheduleSpec } from "@claude-ui/protocol";
import { createScheduleStart, ScheduleError } from "../src/schedule-start.ts";
import { createScheduleStore } from "../src/schedule-store.ts";
import { createScheduler, type SchedulerDeps } from "../src/scheduler.ts";
import { createSettings } from "../src/settings.ts";

const at = (iso: string) => Date.parse(iso);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const dead = new Set<number>();
let pids = 1000;

/** One daemon over the config folder `dir`; `start` is a fake that opens the session `s<n>`. */
function daemon(dir: string, clock: { now: number }, o: { fail?: string; busy?: Set<string> } = {}) {
  const pid = ++pids;
  const starts: { name: string; runId: string; sessionId: string }[] = [];
  const busy = o.busy ?? new Set<string>();
  const deps: SchedulerDeps = {
    store: createScheduleStore(dir),
    start: async (task, run, hooks) => {
      if (o.fail) throw new ScheduleError(o.fail, "it failed");
      const sessionId = `s-${pid}-${starts.length + 1}`;
      busy.add(sessionId);
      await hooks.session(sessionId, task.cwd);
      starts.push({ name: task.name, runId: run.id, sessionId });
      return { sessionId, local: false };
    },
    allowed: (p) => p as string,
    visible: () => true,
    sideOf: () => undefined,
    isAssistantDir: () => false,
    isRepo: () => true,
    sessionState: (id) => (busy.has(id) ? "here" : undefined),
    hasSession: () => true,
    changed: () => {},
    now: () => clock.now,
    everyMs: 0,
    pid,
    live: (c) => !!c && !dead.has(c.pid),
  };
  const s = createScheduler(deps);
  const create = async (schedule: ScheduleSpec, extra: object = {}) => {
    const r = await s.create({ name: "t", prompt: "p", cwd: dir, target: { kind: "main" }, schedule, timeZone: "UTC", ...extra });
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
  return { s, pid, starts, busy, create, row, history, end, tick: async () => (await s.tick(), await s.settled()) };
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
      createSession: async () => ({ id: "s1", info: () => ({ permissionMode: "default" }) }) as never,
      sendPrompt: async (_s, text) => void sent.push(text),
      createWorktree: async () => undefined,
      deleteSession: async (id) => void deleted.push(id),
      link: () => {},
    });
    const task = { id: "t", name: "t", prompt: "p", cwd: dir, target: { kind: "main" }, schedule: { kind: "manual" }, mode: "plan" } as never;
    await expect(start(task, { id: "r" }, { session: async () => {}, wanted: () => true })).rejects.toMatchObject({ code: "set_failed" });
    expect([sent, deleted]).toEqual([[], ["s1"]]);
  });

  it.each([
    ["a missing name", { name: "" }, "bad_request"],
    ["an unknown field", { nope: 1 }, "bad_request"],
    ["a field of a missing feature", { checkCommand: "true" }, "bad_request"],
    ["bypass without the flag", { mode: "bypassPermissions" }, "bad_request"],
    ["a bad expression", { schedule: { kind: "cron", expr: "x" } }, "bad_schedule"],
  ])("refuses %s", async (_, extra, code) => {
    const { dir, clock } = fresh();
    const d = daemon(dir, clock);
    expect(await d.s.create({ name: "t", prompt: "p", cwd: dir, target: { kind: "main" }, schedule: hourly, ...extra })).toMatchObject({ code });
    vi.restoreAllMocks();
  });
});
