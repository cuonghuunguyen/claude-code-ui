// The scheduler of the Scheduled tasks (docs/spec.md "Scheduled tasks"): the tasks, the tick that claims their due times, and the end of each run.
import { randomUUID } from "node:crypto";
import { EFFORTS, ENGINES, PERMISSION_MODES, type Part, type ScheduledRun, type ScheduledTask, type ScheduledTaskRow, type ScheduleFeature, type ScheduleHistoryResult, type ScheduleListResult } from "@claude-ui/protocol";
import { latestDue, nextRuns, scheduleError } from "@claude-ui/protocol/schedule";
import { claimLive, type QuestionClaim } from "./coordinator-question.ts";
import type { Start } from "./schedule-start.ts";
import { isActive, prune, type ScheduleStore, type StoredRun, type TaskState } from "./schedule-store.ts";

export const TICK_MS = 15_000;
const CATCH_UP_MS = 7 * 24 * 3_600_000;
/** A run claimed later than this after its time is a catch-up. */
const LATE_MS = 90_000;
const TASKS_MAX = 100;
const NAME_MAX = 200;
const PROMPT_MAX = 100_000;
/** Fields of a later version of this daemon; `bad_request` until it has them. */
const FEATURES: ScheduleFeature[] = [];
const REQUIRED = ["name", "prompt", "cwd", "target", "schedule"] as const;
const FIELDS = [...REQUIRED, "timeZone", "engine", "model", "effort", "mode", "enabled"] as const;

export type ScheduleFailure = { code: string; message: string };
export type SchedulerDeps = {
  store: ScheduleStore;
  start: Start;
  /** The canonical path of an existing folder inside the roots. */
  allowed(path: unknown): string | undefined;
  /** This daemon lists and runs the tasks of this folder: inside its roots, also when it is gone. */
  visible(cwd: string): boolean;
  /** The label of the Side the path is on. */
  sideOf(path: string): string | undefined;
  isAssistantDir(path: string): boolean;
  isRepo(cwd: string): boolean;
  /** `here`: the session is busy in this daemon; `elsewhere`: in another process. */
  sessionState(id: string): "here" | "elsewhere" | undefined;
  /** This daemon holds the session. */
  hasSession(id: string): boolean;
  changed(): void;
  allowBypass?: boolean;
  now?: () => number;
  /** 0: no timer (tests). */
  everyMs?: number;
  pid?: number;
  live?: (c: QuestionClaim | undefined) => boolean;
};

const fail = (code: string, message: string): ScheduleFailure => ({ code, message });
const bad = (message: string) => fail("bad_request", message);

export function createScheduler(deps: SchedulerDeps) {
  const { store, now = Date.now, pid = process.pid, live = claimLive } = deps;
  /** The runs this daemon drives, by session. */
  const tracked = new Map<string, { taskId: string; runId: string; interrupted?: boolean; error?: boolean }>();
  /** Runs whose start is under way here: not to be reconciled. */
  const starting = new Set<string>();
  const chains = new Map<string, Promise<unknown>>();
  const pending = new Set<Promise<unknown>>();
  let timer: NodeJS.Timeout | undefined;
  let busy = false;
  let stopped = false;

  const changed = () => deps.changed();
  const claim = (): QuestionClaim => ({ pid, at: Date.now() });
  const taskOf = (id: string): ScheduledTask | undefined => (Object.hasOwn(store.tasks.get().tasks, id) ? store.tasks.get().tasks[id] : undefined);
  const stateOf = (id: string): TaskState | undefined => store.runs.get().tasks[id];
  const runOf = (taskId: string, runId: string) => stateOf(taskId)?.runs.find((r) => r.id === runId);
  const wire = ({ owner: _o, attempts: _a, ...run }: StoredRun): ScheduledRun => run;

  /** All writes of one run in order: a short turn can end before its start is saved. */
  function chained<T>(runId: string, fn: () => Promise<T>): Promise<T> {
    const p = (chains.get(runId) ?? Promise.resolve()).then(fn, fn);
    const tail = p.catch(() => {});
    chains.set(runId, tail);
    void tail.then(() => chains.get(runId) === tail && chains.delete(runId));
    return p;
  }
  /** Keeps `settled()` waiting for work nobody awaits. */
  function background(p: Promise<unknown>) {
    const q = p.catch((e) => console.error("scheduled run failed:", e));
    pending.add(q);
    void q.then(() => pending.delete(q));
  }

  /** Applies `fn` to the run's record; false when it is gone. */
  const write = (taskId: string, runId: string, fn: (r: StoredRun, state: TaskState) => void) =>
    chained(runId, () =>
      store.lock(() => {
        let found = false;
        store.runs.change((d) => {
          const state = d.tasks[taskId];
          const r = state?.runs.find((x) => x.id === runId);
          if (state && r) (found = true), fn(r, state);
        });
        if (found) changed();
        return found;
      }),
    );

  const ending = (r: StoredRun, outcome: ScheduledRun["outcome"], reason?: ScheduleFailure) => {
    r.outcome = outcome;
    r.endedAt = now();
    delete r.owner;
    if (reason) r.reason = reason;
  };

  async function execute(task: ScheduledTask, runId: string) {
    starting.add(runId);
    try {
      const { sessionId, local } = await deps.start(task, { id: runId }, {
        session: async (id, cwd) => {
          tracked.set(id, { taskId: task.id, runId });
          if (!(await write(task.id, runId, (r) => Object.assign(r, { sessionId: id, cwd })))) throw new Error("The task was deleted");
        },
        wanted: () => runOf(task.id, runId)?.owner?.pid === pid,
      });
      await write(task.id, runId, (r, state) => {
        r.startedAt = now();
        if (r.outcome === "starting") r.outcome = "running";
        state.lastRun = { at: r.startedAt, sessionId, runId };
      });
      // A command the Engine ran without a turn: no busy change follows.
      if (local && deps.sessionState(sessionId) !== "here") await busyChanged(sessionId, false);
    } catch (e) {
      for (const [id, t] of tracked) if (t.runId === runId) tracked.delete(id);
      const code = (e as { code?: unknown }).code;
      await write(task.id, runId, (r) => {
        // The start removed its session and worktree: the record must not point at them.
        delete r.sessionId;
        delete r.cwd;
        ending(r, "failed", fail(typeof code === "string" ? code : "start_failed", (e as Error).message));
      });
    } finally {
      starting.delete(runId);
    }
  }

  /** A record for a run of `taskId` that is due at `due`, saved; the run starts when it is free. Call inside the lock. */
  function record(taskId: string, run: StoredRun, handled?: number) {
    store.runs.change((d) => {
      const state = (d.tasks[taskId] ??= { handled: 0, runs: [] });
      if (handled !== undefined) state.handled = handled;
      state.runs = prune([...state.runs, run]);
    });
    changed();
  }
  const newRun = (due: number, trigger: ScheduledRun["trigger"]): StoredRun => ({ id: randomUUID(), due, at: now(), trigger, outcome: "starting", owner: claim(), attempts: 1 });

  /** Takes over the runs of daemons that stopped, and ends those whose session was closed here (a close brings no busy change). */
  async function reconcile(task: ScheduledTask) {
    const mine = (r: StoredRun) => !!r.sessionId && tracked.get(r.sessionId)?.runId === r.id;
    const closed = (r: StoredRun) => mine(r) && !deps.hasSession(r.sessionId!);
    const orphan = (r: StoredRun) => isActive(r) && !starting.has(r.id) && !chains.has(r.id) && !(r.owner?.pid !== pid && live(r.owner)) && (!mine(r) || closed(r));
    if (!stateOf(task.id)?.runs.some(orphan)) return;
    const restart = await store.lock(() => {
      let restart: string | undefined;
      let wrote = false;
      store.runs.change((d) => {
        for (const r of d.tasks[task.id]?.runs ?? []) {
          if (!orphan(r)) continue;
          if (closed(r)) {
            tracked.delete(r.sessionId!);
            wrote = true;
            ending(r, "stopped", fail("session_closed", "The session was closed during the run"));
            continue;
          }
          const session = r.sessionId && deps.sessionState(r.sessionId);
          if (session === "elsewhere") continue;
          wrote = true;
          if (session === "here") {
            r.owner = claim();
            r.outcome = "running";
            tracked.set(r.sessionId!, { taskId: task.id, runId: r.id });
          } else if (!r.sessionId && (r.attempts ?? 1) < 2 && r.due >= now() - CATCH_UP_MS) {
            r.owner = claim();
            r.attempts = (r.attempts ?? 1) + 1;
            starting.add((restart = r.id));
          } else ending(r, r.sessionId ? "stopped" : "failed", fail("daemon_stopped", "The daemon stopped during the run"));
        }
      });
      if (wrote) changed();
      return restart;
    });
    if (restart) background(execute(task, restart));
  }

  /** The time of `task` to run now, if any; `tooOld`: a one-time task that is more than 7 days late. */
  function dueOf(task: ScheduledTask): { due: number; tooOld?: true } | undefined {
    const t = now();
    const done = Math.max(task.from ?? 0, stateOf(task.id)?.handled ?? 0);
    const due = latestDue(task.schedule, task.timeZone, Math.max(done, t - CATCH_UP_MS - 1), t);
    if (due !== undefined) return { due };
    if (task.schedule?.kind !== "once") return undefined;
    const old = latestDue(task.schedule, task.timeZone, done, t);
    return old === undefined ? undefined : { due: old, tooOld: true };
  }

  async function claimDue(id: string) {
    const claimed = await store.lock(() => {
      const task = taskOf(id);
      const d = task?.enabled ? dueOf(task) : undefined;
      if (!task || !d) return undefined;
      const late = now() - d.due > LATE_MS;
      const run = newRun(d.due, late ? "catchup" : "schedule");
      if (late) run.reason = fail("missed", "The daemon was not running at the scheduled time");
      const skip = d.tooOld ? fail("missed_too_old", "The time passed more than 7 days ago") : stateOf(id)?.runs.some(isActive) ? fail("run_active", "The previous run was still active") : undefined;
      if (skip) {
        record(id, { ...run, outcome: "skipped", reason: skip, endedAt: now(), owner: undefined, attempts: undefined }, d.due);
        return undefined;
      }
      record(id, run, d.due);
      starting.add(run.id);
      return { task: { ...task }, runId: run.id };
    });
    if (claimed) background(execute(claimed.task, claimed.runId));
  }

  /** A one-time task whose time is handled is off. */
  async function turnOff(id: string) {
    const done = () => {
      const task = taskOf(id);
      const state = stateOf(id);
      if (!task?.enabled || task.schedule?.kind !== "once" || !state || state.runs.some((r) => r.outcome === "starting")) return false;
      return latestDue(task.schedule, task.timeZone, task.from ?? 0, state.handled) !== undefined;
    };
    if (!done()) return;
    await store.lock(() => {
      if (!done()) return;
      store.tasks.change((d) => Object.assign(d.tasks[id]!, { enabled: false, updatedAt: now() }));
      changed();
    });
  }

  const visibleTasks = () => Object.values(store.tasks.get().tasks).filter((t) => typeof t.cwd === "string" && deps.visible(t.cwd));

  async function tick() {
    if (busy || stopped) return;
    busy = true;
    try {
      for (const task of visibleTasks()) {
        try {
          await reconcile(task);
          // Cheap reads first: the lock is taken only when there is something to write.
          if (task.enabled && dueOf(task)) await claimDue(task.id);
          await turnOff(task.id);
        } catch (e) {
          console.error(`scheduled task ${task.id}:`, (e as Error).message);
        }
      }
    } finally {
      busy = false;
    }
  }

  function observe(s: { id: string }, e: { part: Part }) {
    const t = tracked.get(s.id);
    if (!t) return;
    const p = e.part;
    // The last turn counts; a stopped turn has turn_interrupted instead of its turn_result.
    if (p.type === "turn_interrupted") (t.interrupted = true), (t.error = false);
    else if (p.type === "turn_result") (t.interrupted = false), (t.error = p.isError);
    else if (p.type === "session_state" && p.state === "error") t.error = true;
  }

  async function busyChanged(sessionId: string, isBusy: boolean) {
    // Sessions close when the daemon stops: their runs did not finish, the next start records that.
    const t = tracked.get(sessionId);
    if (!t || isBusy || stopped) return;
    tracked.delete(sessionId);
    await write(t.taskId, t.runId, (r) =>
      t.interrupted ? ending(r, "stopped") : t.error ? ending(r, "failed", fail("turn_failed", "The turn ended with an error")) : ending(r, "finished"),
    ).catch((e) => {
      // Not saved: the next busy change or the next start of the daemon closes it.
      tracked.set(sessionId, t);
      console.error(`scheduled run ${t.runId}: saving its end failed:`, (e as Error).message);
    });
  }

  function row(task: ScheduledTask): ScheduledTaskRow {
    const state = stateOf(task.id);
    const last = state?.runs.at(-1);
    const active = state && [...state.runs].reverse().find(isActive);
    return {
      ...task,
      nextRuns: task.enabled ? nextRuns(task.schedule, task.timeZone, now(), 3) : [],
      ...(state?.lastRun && { lastRun: state.lastRun }),
      ...(last && { last: wire(last) }),
      ...(active && { active: wire(active) }),
    };
  }

  /** The task's own fields, checked; `placed`: check folder and target; `timed`: check the schedule. */
  function check(input: Record<string, unknown>, o: { placed: boolean; timed: boolean }): { task: Record<string, unknown> } | ScheduleFailure {
    for (const k of Object.keys(input)) if (!(FIELDS as readonly string[]).includes(k)) return bad(`unknown or unsupported field: ${k}`);
    const { name, prompt, cwd, target, schedule, timeZone, engine, model, effort, mode, enabled } = input as Record<string, any>;
    if (typeof name !== "string" || !name.trim() || name.length > NAME_MAX) return bad(`name must be 1 to ${NAME_MAX} characters`);
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > PROMPT_MAX) return bad(`prompt must be 1 to ${PROMPT_MAX} characters`);
    if (typeof cwd !== "string") return bad("cwd must be a path");
    if (target?.kind !== "main" && target?.kind !== "worktree") return bad("target must be main or worktree");
    if (!schedule || typeof schedule !== "object") return bad("schedule is missing");
    if (timeZone !== undefined && typeof timeZone !== "string") return bad("timeZone must be a string");
    if (engine !== undefined && !(ENGINES as readonly unknown[]).includes(engine)) return bad(`engine must be one of ${ENGINES.join(", ")}`);
    if (model !== undefined && (typeof model !== "string" || !model.trim())) return bad("model must be a non-empty string");
    if (effort !== undefined && !(EFFORTS as readonly unknown[]).includes(effort)) return bad(`effort must be one of ${EFFORTS.join(", ")}`);
    if (mode !== undefined && !(PERMISSION_MODES as readonly unknown[]).includes(mode)) return bad(`mode must be one of ${PERMISSION_MODES.join(", ")}`);
    if (mode === "bypassPermissions" && !deps.allowBypass) return bad("bypassPermissions is not allowed by this daemon");
    if (enabled !== undefined && typeof enabled !== "boolean") return bad("enabled must be true or false");
    const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    let dir = cwd;
    if (o.placed) {
      // Before `allowed`: a Side's path is not one of this computer.
      const side = deps.sideOf(cwd);
      if (side !== undefined) return fail("side_unsupported", `Scheduled tasks run only in projects on this computer, not on ${side}`);
      const real = deps.allowed(cwd);
      if (!real || deps.isAssistantDir(real)) return fail("cwd_not_allowed", `outside the allowlisted roots: ${cwd}`);
      dir = real;
      if (target.kind === "worktree" && !deps.isRepo(dir)) return fail("not_git", "A new worktree needs a git repository");
    }
    if (o.timed) {
      const error = scheduleError(schedule, zone, now());
      if (error) return fail("bad_schedule", error);
    }
    return { task: { ...input, name, prompt, cwd: dir, target, schedule, timeZone: zone, enabled: enabled ?? true } };
  }

  const set = (input: unknown): Record<string, unknown> | undefined =>
    input && typeof input === "object" && !Array.isArray(input) ? Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) : undefined;

  async function save<T>(fn: () => T): Promise<T | ScheduleFailure> {
    try {
      return await store.lock(fn);
    } catch (e) {
      console.error("saving scheduled tasks failed:", e);
      return fail("save_failed", (e as Error).message);
    }
  }

  return {
    list: (): ScheduleListResult => ({ tasks: visibleTasks().map(row), features: FEATURES }),

    async create(input: unknown): Promise<ScheduledTaskRow | ScheduleFailure> {
      const fields = set(input);
      if (!fields) return bad("task is missing");
      const checked = check(fields, { placed: true, timed: true });
      if (!("task" in checked)) return checked;
      return save(() => {
        if (Object.keys(store.tasks.get().tasks).length >= TASKS_MAX) return fail("too_many_tasks", `At most ${TASKS_MAX} tasks`);
        const t = now();
        const task = { ...checked.task, id: randomUUID(), createdAt: t, updatedAt: t, from: t } as ScheduledTask;
        store.tasks.change((d) => (d.tasks[task.id] = task));
        changed();
        return row(task);
      });
    },

    async update(id: string, patch: unknown): Promise<ScheduledTaskRow | ScheduleFailure> {
      const change = set(patch);
      if (!change) return bad("patch is missing");
      for (const k of Object.keys(change)) {
        if (!(FIELDS as readonly string[]).includes(k)) return bad(`unknown or unsupported field: ${k}`);
        if (change[k] === null && (REQUIRED as readonly string[]).includes(k)) return bad(`${k} cannot be unset`);
      }
      // In the lock: the patch applies to the task as it is now, not to what another daemon has changed since.
      return save(() => {
        const current = taskOf(id);
        if (!current || !deps.visible(current.cwd)) return fail("unknown_task", `no scheduled task ${id}`);
        const merged: Record<string, unknown> = Object.fromEntries(FIELDS.flatMap((k) => (current[k] === undefined ? [] : [[k, current[k]]])));
        for (const [k, v] of Object.entries(change)) v === null ? delete merged[k] : (merged[k] = v);
        const resumed = !current.enabled && merged.enabled !== false;
        const retimed = "schedule" in change || "timeZone" in change;
        const checked = check(merged, { placed: "cwd" in change || "target" in change, timed: retimed || resumed });
        if (!("task" in checked)) return checked;
        const t = now();
        const unset = Object.fromEntries(Object.keys(change).filter((k) => change[k] === null).map((k) => [k, undefined]));
        // `checked.task` last: it carries the defaults of the unset fields.
        const task = JSON.parse(JSON.stringify({ ...current, ...unset, ...checked.task, updatedAt: t, ...((retimed || resumed) && { from: t }) })) as ScheduledTask;
        store.tasks.change((d) => (d.tasks[id] = task));
        changed();
        return row(task);
      });
    },

    async remove(id: string): Promise<Record<string, never> | ScheduleFailure> {
      return save(() => {
        const task = taskOf(id);
        if (!task || !deps.visible(task.cwd)) return fail("unknown_task", `no scheduled task ${id}`);
        store.tasks.change((d) => void delete d.tasks[id]);
        store.runs.change((d) => void delete d.tasks[id]);
        changed();
        return {};
      });
    },

    /** Replies once the run is recorded; the session starts after. */
    async runNow(id: string): Promise<ScheduledRun | ScheduleFailure> {
      const claimed = await save(() => {
        const task = taskOf(id);
        if (!task || !deps.visible(task.cwd)) return fail("unknown_task", `no scheduled task ${id}`);
        if (stateOf(id)?.runs.some(isActive)) return fail("run_active", "A run of this task is active");
        const run = newRun(now(), "manual");
        record(id, run);
        starting.add(run.id);
        return { task: { ...task }, run: wire(run) };
      });
      if ("code" in claimed) return claimed;
      background(execute(claimed.task, claimed.run.id));
      return claimed.run;
    },

    history(id: string): ScheduleHistoryResult | ScheduleFailure {
      const task = taskOf(id);
      if (!task || !deps.visible(task.cwd)) return fail("unknown_task", `no scheduled task ${id}`);
      return { runs: (stateOf(id)?.runs ?? []).map(wire).reverse() };
    },

    start() {
      const every = deps.everyMs ?? TICK_MS;
      if (stopped || timer || !every) return;
      timer = setInterval(() => void tick(), every);
      timer.unref();
      void tick();
    },
    stop() {
      stopped = true;
      clearInterval(timer);
    },
    tick,
    /** Resolves when the starts under way are done (tests). */
    settled: async () => {
      while (pending.size) await Promise.all(pending);
    },
    observe,
    busyChanged,
  };
}

export type Scheduler = ReturnType<typeof createScheduler>;
