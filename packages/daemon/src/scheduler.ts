// The scheduler of the Scheduled tasks (docs/spec.md "Scheduled tasks"): the tasks, the tick that claims their due times, and the end of each run.
import { randomUUID } from "node:crypto";
import { EFFORTS, ENGINES, PERMISSION_MODES, scheduledPromptOf, type Part, type ScheduledEnd, type ScheduledRun, type ScheduledTask, type ScheduledTaskRow, type ScheduleFeature, type ScheduleHistoryResult, type ScheduleListResult } from "@claude-ui/protocol";
import { hasEnded, latestDue, nextRuns, scheduleError } from "@claude-ui/protocol/schedule";
import { claimLive, type QuestionClaim } from "./coordinator-question.ts";
import { FAILURES_MAX, minutesText, nothingToReport, PERMISSION_TIMEOUT_MINUTES, timeoutMessage } from "./schedule-rules.ts";
import { ScheduleError, type Start } from "./schedule-start.ts";
import { isActive, prune, type ScheduleStore, type StoredRun, type TaskState } from "./schedule-store.ts";

export const TICK_MS = 15_000;
const CATCH_UP_MS = 7 * 24 * 3_600_000;
/** A run claimed later than this after its time is a catch-up. */
const LATE_MS = 90_000;
const TASKS_MAX = 100;
const NAME_MAX = 200;
const PROMPT_MAX = 100_000;
const CHECK_COMMAND_MAX = 2_000;
const TIMEOUT_MINUTES_MAX = 10_080;
/** Optional task fields a client may send to this daemon. */
const FEATURES: ScheduleFeature[] = ["checkCommand", "permissionTimeout", "sessionTarget", "endTime", "notify"];
export const ASSISTANT_NO_CODEX = "The Assistant runs on Claude or OpenCode only";
const REQUIRED = ["name", "prompt", "cwd", "target", "schedule"] as const;
const FIELDS = [...REQUIRED, "timeZone", "engine", "model", "effort", "mode", "enabled", "checkCommand", "permissionTimeoutMinutes", "endAt", "notify"] as const;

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
  /** The open requests that hold the session; `at` ms. */
  requests(sessionId: string): { id: string; at?: number; what: string }[];
  /** Denies the request with `message`; false when it is settled. */
  expire(sessionId: string, requestId: string, message: string): boolean;
  /** `continues`: a continue after the usage limit is scheduled or being sent; `stopped`: the last turn ended at the limit. */
  limit(sessionId: string): "continues" | "stopped" | undefined;
  /** Archives the session when the run `runId` created it. */
  archive(sessionId: string, runId: string): void;
  /** The session as stored; undefined: deleted. Throws when that is unknown. */
  storedSession(id: string): Promise<{ cwd: string; archived: boolean } | undefined>;
  /** Why this kind of session cannot be the target of a task. */
  targetable(id: string): string | undefined;
  /** A turn of the session runs or waits for the user. */
  inTurn(id: string): boolean;
  /** A notification no session event sends; `sessionId`: it replaces the one of that session's turn; `always`: also with the desktop switch off. */
  notify(n: { taskId: string; title: string; body: string; sessionId?: string; always: boolean }): void;
  allowBypass?: boolean;
  now?: () => number;
  /** 0: no timer (tests). */
  everyMs?: number;
  pid?: number;
  live?: (c: QuestionClaim | undefined) => boolean;
};

/** `user`: the user's own request. Anything else, also model output, is `agent`: it sets no command that the daemon runs. */
export type ScheduleAuthor = "user" | "agent";
type Tracked = {
  taskId: string;
  runId: string;
  interrupted?: boolean;
  error?: boolean;
  /** The last top-level text of the agent since the last prompt. */
  text?: string;
  timedOut?: { at: number; minutes: number; what: string };
  /** Waits for the continue after the usage limit. */
  limited?: boolean;
  /** Open detached questions. */
  detached: Set<string>;
  /** A session of the user's: the run ends with its turn. */
  existing?: true;
  /** Its scheduled prompt has not gone out: what the session does until then is not the run's. */
  waiting?: true;
};

const fail = (code: string, message: string): ScheduleFailure => ({ code, message });
const bad = (message: string) => fail("bad_request", message);
const ONLY_USER = "Only the user can set a check command";
const ONLY_USER_SESSION = "Only the user can change what runs in an existing session";
const SESSION_SETTINGS = ["engine", "model", "effort", "mode"] as const;
/** What a task in an existing session runs: only the user sets it, as that session can have any mode. */
const SESSION_RUNS = ["prompt", "cwd", "target", "checkCommand", ...SESSION_SETTINGS] as const;
const sessionIdOf = (target: unknown): string | undefined => {
  const t = target as { kind?: unknown; sessionId?: unknown } | undefined;
  return t?.kind === "session" && typeof t.sessionId === "string" && t.sessionId.length > 0 && t.sessionId.length <= 100 ? t.sessionId : undefined;
};
export const PAUSED_NOTE = `The task was paused after ${FAILURES_MAX} failed runs in a row`;

export function createScheduler(deps: SchedulerDeps) {
  const { store, now = Date.now, pid = process.pid, live = claimLive } = deps;
  /** The runs this daemon drives, by session. */
  const tracked = new Map<string, Tracked>();
  const track = (sessionId: string, taskId: string, runId: string, o: Pick<Tracked, "existing" | "waiting"> = {}) => void tracked.set(sessionId, { taskId, runId, detached: new Set(), ...o });
  /** Aborted by `stop`: ends the check commands of the starts under way. */
  const stopping = new AbortController();
  /** Runs whose start is under way here: not to be reconciled. */
  const starting = new Set<string>();
  /** Sessions whose run's end is being saved; `false`: it got busy since, so it is not archived. */
  const untouched = new Map<string, boolean>();
  const chains = new Map<string, Promise<unknown>>();
  const pending = new Set<Promise<unknown>>();
  let timer: NodeJS.Timeout | undefined;
  let busy = false;
  let stopped = false;

  const changed = () => deps.changed();
  const say = (task: ScheduledTask, body: string, sessionId?: string) => deps.notify({ taskId: task.id, title: task.name, body, always: task.notify !== false, ...(sessionId && { sessionId }) });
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

  /** Call inside `write`: ends the run and counts its failures. */
  function close(r: StoredRun, state: TaskState, task: ScheduledTask | undefined, outcome: ScheduledRun["outcome"], reason?: ScheduleFailure) {
    const timed = r.requestTimedOut;
    if (timed) {
      const note = `A request was denied: no answer within ${minutesText(timed.minutes)} (${timed.what})`;
      reason = reason ? fail(reason.code, `${reason.message}. ${note}`) : fail("permission_timeout", note);
    }
    ending(r, outcome, reason);
    if (outcome === "failed") state.failures = (state.failures ?? 0) + 1;
    else if (outcome === "finished" || outcome === "nothing_to_report") delete state.failures;
    if (outcome === "failed" && state.failures! >= FAILURES_MAX && task?.enabled) r.reason = fail(r.reason?.code ?? "failed", [r.reason?.message, PAUSED_NOTE].filter(Boolean).join(". "));
  }

  /** Ends an active run. `tell`: no session event notifies of a failure of it. */
  async function end(taskId: string, runId: string, outcome: ScheduledRun["outcome"], reason?: ScheduleFailure, o: { sessionId?: string; tell?: boolean; record?: (r: StoredRun) => void } = {}) {
    let ended = false;
    await write(taskId, runId, (r, state) => {
      // A retry after a failed save must not count twice.
      if (!isActive(r)) return;
      o.record?.(r);
      close(r, state, taskOf(taskId), outcome, reason);
      ended = true;
    });
    if (ended && outcome === "failed") await afterFailure(taskId, runId, o);
  }

  async function afterFailure(taskId: string, runId: string, o: { sessionId?: string; tell?: boolean }) {
    if (await pauseFailed(taskId, o.sessionId)) return;
    const task = taskOf(taskId);
    const run = runOf(taskId, runId);
    if (o.tell && task && run) say(task, `Failed · ${run.reason?.message}`);
  }

  /** Pauses a task with too many failures in a row, and says so once: only the daemon that made the change. */
  async function pauseFailed(id: string, sessionId?: string): Promise<boolean> {
    const due = () => !!taskOf(id)?.enabled && (stateOf(id)?.failures ?? 0) >= FAILURES_MAX;
    if (!due()) return false;
    return store.lock(() => {
      if (!due()) return false;
      store.tasks.change((d) => Object.assign(d.tasks[id]!, { enabled: false, updatedAt: now() }));
      changed();
      const last = [...(stateOf(id)?.runs ?? [])].reverse().find((r) => r.outcome === "failed");
      say(taskOf(id)!, `Paused after ${FAILURES_MAX} failed runs · ${last?.reason?.message.replace(`. ${PAUSED_NOTE}`, "") ?? ""}`, sessionId);
      return true;
    });
  }

  const drop = (runId: string) => {
    for (const [id, t] of tracked) if (t.runId === runId) tracked.delete(id);
  };
  /** Pauses a task whose session is gone or archived, and keeps the reason on it. `tell`: with a notification. */
  async function pauseFor(id: string, reason: ScheduleFailure, tell: boolean) {
    const paused = await store.lock(() => {
      const task = taskOf(id);
      if (!task) return undefined;
      store.tasks.change((d) => Object.assign(d.tasks[id]!, { enabled: false, pauseReason: reason, updatedAt: now() }));
      changed();
      return task;
    });
    if (tell && paused) say(paused, `Paused · ${reason.message}`);
  }

  async function execute(task: ScheduledTask, runId: string) {
    starting.add(runId);
    const session = task.target?.kind === "session";
    /** Not a failure: the due time passes. */
    const skip = (reason: ScheduleFailure) => (drop(runId), end(task.id, runId, "skipped", reason, { record: (r) => (delete r.sessionId, delete r.cwd) }));
    try {
      const started = await deps.start(task, { id: runId }, {
        signal: stopping.signal,
        session: async (id, cwd, existing) => {
          // Before `track`: two tasks due at once must not take over each other's session.
          if (existing && tracked.has(id)) throw new ScheduleError("session_busy", "Another scheduled run is active in this session");
          track(id, task.id, runId, existing && { existing, waiting: true });
          if (!(await write(task.id, runId, (r) => Object.assign(r, { sessionId: id, cwd })))) throw new Error("The task was deleted");
        },
        wanted: () => runOf(task.id, runId)?.owner?.pid === pid,
      });
      if ("nothing" in started) return await end(task.id, runId, "nothing_to_do", fail("nothing_to_do", started.nothing));
      if ("skipped" in started) return await skip(started.skipped);
      const { sessionId, local } = started;
      await write(task.id, runId, (r, state) => {
        r.startedAt = now();
        if (r.outcome === "starting") r.outcome = "running";
        state.lastRun = { at: r.startedAt, sessionId, runId };
      });
      // A command the Engine ran without a turn: no busy change follows.
      if (local) {
        const t = tracked.get(sessionId);
        if (t) delete t.waiting;
        await busyChanged(sessionId, false);
      }
    } catch (e) {
      const code = (e as { code?: unknown }).code;
      // The daemon stops: the record stays active, the next daemon starts the run again.
      if (code === "aborted") return drop(runId);
      const reason = fail(typeof code === "string" ? code : "start_failed", (e as Error).message);
      if (session && reason.code === "session_busy") return await skip(reason);
      if (session && (reason.code === "session_deleted" || reason.code === "session_archived")) {
        await skip(reason);
        return await pauseFor(task.id, reason, true);
      }
      drop(runId);
      await end(task.id, runId, "failed", reason, {
        tell: true,
        // The start removed its session and worktree: the record must not point at them. A session of the user's stays.
        record: session ? undefined : (r) => (delete r.sessionId, delete r.cwd),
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
    const failed: string[] = [];
    const restart = await store.lock(() => {
      let restart: string | undefined;
      let wrote = false;
      store.runs.change((d) => {
        const state = d.tasks[task.id];
        for (const r of state?.runs ?? []) {
          if (!orphan(r)) continue;
          if (closed(r)) {
            tracked.delete(r.sessionId!);
            wrote = true;
            close(r, state!, taskOf(task.id), "stopped", fail("session_closed", "The session was closed during the run"));
            continue;
          }
          const session = r.sessionId && deps.sessionState(r.sessionId);
          if (session === "elsewhere") continue;
          wrote = true;
          const existing = sessionIdOf(task.target) === r.sessionId && !!r.sessionId;
          // Of a session of the user's only its turn is the run's: background work there is not.
          if (session === "here" && (!existing || deps.inTurn(r.sessionId!))) {
            r.owner = claim();
            r.outcome = "running";
            track(r.sessionId!, task.id, r.id, existing ? { existing: true } : {});
          } else if (!r.sessionId && (r.attempts ?? 1) < 2 && r.due >= now() - CATCH_UP_MS && (r.trigger === "manual" || !hasEnded(task.schedule, task.timeZone, task.endAt, now()))) {
            r.owner = claim();
            r.attempts = (r.attempts ?? 1) + 1;
            starting.add((restart = r.id));
          } else {
            close(r, state!, taskOf(task.id), r.sessionId ? "stopped" : "failed", fail("daemon_stopped", "The daemon stopped during the run"));
            if (!r.sessionId) failed.push(r.id);
          }
        }
      });
      if (wrote) changed();
      return restart;
    });
    for (const runId of failed) await afterFailure(task.id, runId, { tell: true });
    if (restart) background(execute(task, restart));
  }

  /** The time of `task` to run now, if any; `tooOld`: a one-time task that is more than 7 days late. */
  function dueOf(task: ScheduledTask): { due: number; tooOld?: true } | undefined {
    const t = now();
    if (hasEnded(task.schedule, task.timeZone, task.endAt, t)) return undefined;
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
      const d = task?.enabled && (stateOf(id)?.failures ?? 0) < FAILURES_MAX ? dueOf(task) : undefined;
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

  /** A one-time task whose time is handled, and a task past its end time, are off. */
  async function turnOff(id: string) {
    const done = () => {
      const task = taskOf(id);
      const state = stateOf(id);
      if (task?.enabled && hasEnded(task.schedule, task.timeZone, task.endAt, now())) return true;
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

  /** Denies the requests nobody answered in time, and ends a limited run whose continue will not come. */
  function sweep() {
    for (const [sessionId, t] of tracked) {
      // Task and session deleted: no event ends this entry, and it would count as work for ever.
      if (!taskOf(t.taskId) && !deps.hasSession(sessionId)) {
        tracked.delete(sessionId);
        continue;
      }
      try {
        const minutes = taskOf(t.taskId)?.permissionTimeoutMinutes ?? PERMISSION_TIMEOUT_MINUTES;
        for (const q of minutes ? deps.requests(sessionId) : []) {
          if (q.at === undefined || now() - q.at < minutes * 60_000) continue;
          const first = t.timedOut;
          // Before the answer: it can end the turn at once.
          t.timedOut ??= { at: now(), minutes, what: q.what };
          if (!deps.expire(sessionId, q.id, timeoutMessage(minutes))) t.timedOut = first;
          else background(write(t.taskId, t.runId, (r) => void (r.requestTimedOut ??= t.timedOut)));
        }
        if (t.limited && deps.limit(sessionId) !== "continues") background(busyChanged(sessionId, false));
      } catch (e) {
        console.error(`scheduled run ${t.runId}:`, (e as Error).message);
      }
    }
  }

  async function tick() {
    if (busy || stopped) return;
    busy = true;
    try {
      sweep();
      for (const task of visibleTasks()) {
        try {
          await reconcile(task);
          // Heals a daemon that stopped between the count and the pause.
          await pauseFailed(task.id);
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
    // The row says whether a request is open: a Hub keeps that for the time it is away. After the part is stored.
    if (p.type === "permission_request" || p.type === "question") queueMicrotask(changed);
    if (t.waiting) {
      if (p.type !== "user_text" || p.parentId || !scheduledPromptOf(p.text)) return;
      delete t.waiting;
      t.text = t.error = t.interrupted = undefined;
      return;
    }
    // The last turn counts; a stopped turn has turn_interrupted instead of its turn_result.
    if (p.type === "turn_interrupted") (t.interrupted = true), (t.error = false);
    else if (p.type === "turn_result") (t.interrupted = false), (t.error = p.isError);
    else if (p.type === "session_state" && p.state === "error") t.error = true;
    else if (p.type === "user_text" && !p.parentId) t.text = undefined;
    else if (p.type === "assistant_text" && !p.parentId) t.text = p.text;
    else if (p.type === "question" && p.detached) p.settled ? t.detached.delete(p.requestId) : t.detached.add(p.requestId);
    // No busy change follows the turn while background work goes on.
    if (p.type === "session_state" && p.state === "idle" && p.working && t.existing) background(busyChanged(s.id, false));
  }

  const quiet = (t: Tracked) => !t.interrupted && !t.error && !t.timedOut && !t.detached.size && nothingToReport(t.text);

  async function busyChanged(sessionId: string, isBusy: boolean) {
    if (isBusy && untouched.has(sessionId)) untouched.set(sessionId, false);
    // Sessions close when the daemon stops: their runs did not finish, the next start records that.
    const t = tracked.get(sessionId);
    if (!t || stopped) return;
    if (isBusy) return void (t.limited = false);
    if (t.waiting) return;
    // The Engine reports a usage limit right after the idle, in the same synchronous call.
    await Promise.resolve();
    if (stopped || tracked.get(sessionId) !== t || (t.existing ? deps.inTurn(sessionId) : deps.sessionState(sessionId) === "here")) return;
    const limit = deps.limit(sessionId);
    if (limit === "continues") return void (t.limited = true);
    tracked.delete(sessionId);
    const [outcome, reason] =
      t.limited || limit === "stopped"
        ? (["failed", fail("usage_limit", "The usage limit was reached")] as const)
        : t.interrupted
          ? (["stopped"] as const)
          : t.error
            ? (["failed", fail("turn_failed", "The turn ended with an error")] as const)
            : ([quiet(t) ? "nothing_to_report" : "finished"] as const);
    untouched.set(sessionId, true);
    await end(t.taskId, t.runId, outcome, reason, { sessionId })
      .then(() => {
        if (outcome === "nothing_to_report" && untouched.get(sessionId)) deps.archive(sessionId, t.runId);
      })
      .catch((e) => {
        // Not saved: the next busy change or the next start of the daemon closes it.
        tracked.set(sessionId, t);
        console.error(`scheduled run ${t.runId}: saving its end failed:`, (e as Error).message);
      })
      .finally(() => untouched.delete(sessionId));
  }

  function row(task: ScheduledTask): ScheduledTaskRow {
    const state = stateOf(task.id);
    const last = state?.runs.at(-1);
    const active = state && [...state.runs].reverse().find(isActive);
    const request = active?.sessionId && tracked.get(active.sessionId)?.runId === active.id ? deps.requests(active.sessionId)[0] : undefined;
    return {
      ...task,
      nextRuns: task.enabled ? nextRuns(task.schedule, task.timeZone, now(), 3, task.schedule?.kind === "cron" ? task.endAt : undefined) : [],
      ...(state?.lastRun && { lastRun: state.lastRun }),
      ...(last && { last: wire(last) }),
      ...(active && { active: wire(active) }),
      ...(request && { waiting: { requestId: request.id, what: request.what } }),
    };
  }

  /** The task's own fields, checked; `placed`: check folder and target; `timed`: check the schedule. */
  function check(input: Record<string, unknown>, o: { placed: boolean; timed: boolean; at?: { cwd: string } }): { task: Record<string, unknown> } | ScheduleFailure {
    for (const k of Object.keys(input)) if (!(FIELDS as readonly string[]).includes(k)) return bad(`unknown or unsupported field: ${k}`);
    const { name, prompt, cwd, target, schedule, timeZone, engine, model, effort, mode, enabled, checkCommand, permissionTimeoutMinutes, endAt, notify } = input as Record<string, any>;
    if (typeof name !== "string" || !name.trim() || name.length > NAME_MAX) return bad(`name must be 1 to ${NAME_MAX} characters`);
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > PROMPT_MAX) return bad(`prompt must be 1 to ${PROMPT_MAX} characters`);
    if (typeof cwd !== "string") return bad("cwd must be a path");
    if (target?.kind !== "main" && target?.kind !== "worktree" && !sessionIdOf(target)) return bad("target must be main, worktree or a session");
    if (target.kind === "session" && SESSION_SETTINGS.some((k) => input[k] !== undefined)) return bad("An existing session keeps its own engine, model, effort and permission mode");
    if (endAt !== undefined && (typeof endAt !== "string" || endAt.length !== 16)) return bad("endAt must be YYYY-MM-DDTHH:mm");
    if (!schedule || typeof schedule !== "object") return bad("schedule is missing");
    if (timeZone !== undefined && typeof timeZone !== "string") return bad("timeZone must be a string");
    if (engine !== undefined && !(ENGINES as readonly unknown[]).includes(engine)) return bad(`engine must be one of ${ENGINES.join(", ")}`);
    if (model !== undefined && (typeof model !== "string" || !model.trim())) return bad("model must be a non-empty string");
    if (effort !== undefined && !(EFFORTS as readonly unknown[]).includes(effort)) return bad(`effort must be one of ${EFFORTS.join(", ")}`);
    if (mode !== undefined && !(PERMISSION_MODES as readonly unknown[]).includes(mode)) return bad(`mode must be one of ${PERMISSION_MODES.join(", ")}`);
    if (mode === "bypassPermissions" && !deps.allowBypass) return bad("bypassPermissions is not allowed by this daemon");
    if (enabled !== undefined && typeof enabled !== "boolean") return bad("enabled must be true or false");
    if (checkCommand !== undefined && (typeof checkCommand !== "string" || !checkCommand.trim() || checkCommand.length > CHECK_COMMAND_MAX || checkCommand.includes("\0"))) return bad(`checkCommand must be 1 to ${CHECK_COMMAND_MAX} characters`);
    if (permissionTimeoutMinutes !== undefined && !(Number.isInteger(permissionTimeoutMinutes) && permissionTimeoutMinutes >= 0 && permissionTimeoutMinutes <= TIMEOUT_MINUTES_MAX)) return bad(`permissionTimeoutMinutes must be 0 to ${TIMEOUT_MINUTES_MAX}`);
    if (notify !== undefined && typeof notify !== "boolean") return bad("notify must be true or false");
    const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    let dir = cwd;
    if (o.placed) {
      // A task in an existing session runs in that session's folder.
      const path = o.at?.cwd ?? cwd;
      // Before `allowed`: a Side's path is not one of this computer.
      const side = deps.sideOf(path);
      if (side !== undefined) return fail("side_unsupported", `This folder is on ${side}: a task cannot move to another computer. Create it there.`);
      const real = deps.allowed(path);
      if (!real) return fail("cwd_not_allowed", `outside the allowlisted roots: ${path}`);
      dir = real;
      if (target.kind === "worktree" && deps.isAssistantDir(dir)) return fail("not_git", "The Assistant has no worktrees");
      if (target.kind === "worktree" && !deps.isRepo(dir)) return fail("not_git", "A new worktree needs a git repository");
    }
    if (engine === "codex" && deps.isAssistantDir(dir)) return bad(ASSISTANT_NO_CODEX);
    if (o.timed) {
      const error = scheduleError(schedule, zone, now(), endAt);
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

  /** The session a task is to run in, as stored now; read before the lock. */
  async function lookup(id: string): Promise<{ cwd: string } | ScheduleFailure> {
    const refused = deps.targetable(id);
    if (refused) return bad(refused);
    try {
      const at = await deps.storedSession(id);
      if (!at) return fail("unknown_session", "This session does not exist or has no messages yet");
      return at.archived ? fail("session_archived", "The session is archived") : { cwd: at.cwd };
    } catch (e) {
      const code = (e as { code?: unknown }).code;
      return fail(typeof code === "string" ? code : "session_failed", (e as Error).message);
    }
  }
  const tasksOf = (sessionId: string) => Object.values(store.tasks.get().tasks).filter((t) => sessionIdOf(t.target) === sessionId);

  return {
    /** A run started or followed here has not ended: its check command, its turns, a request that waits, background work, a usage limit. */
    active: () => starting.size > 0 || tracked.size > 0,
    /** A run of a task is under way in this session. Read from the store: it also holds after a restart, before `reconcile`. */
    runsIn: (sessionId: string): boolean => Object.values(store.runs.get().tasks).some((t) => t.runs.some((r) => isActive(r) && r.sessionId === sessionId)),
    /** A session was deleted: its tasks are paused at once. */
    async sessionGone(sessionId: string) {
      for (const t of tasksOf(sessionId)) await pauseFor(t.id, fail("session_deleted", "The session was deleted"), false);
    },
    /** `/clear` or a Quick compact: the tasks follow the new session. */
    async sessionMoved(from: string, to: string) {
      if (!tasksOf(from).length) return;
      await store.lock(() => {
        store.tasks.change((d) => {
          for (const t of Object.values(d.tasks)) if (sessionIdOf(t.target) === from) Object.assign(t, { target: { kind: "session", sessionId: to }, updatedAt: now() });
        });
        changed();
      });
    },

    /** The turn of this run's session that ends now has nothing to tell the user. */
    quietEnd: (sessionId: string) => {
      const t = tracked.get(sessionId);
      return !!t && quiet(t);
    },

    /** What the task of the run that drives this session says about notifications. */
    notifies: (sessionId: string): ScheduledEnd | undefined => {
      const t = tracked.get(sessionId);
      if (!t || t.waiting) return undefined;
      if (taskOf(t.taskId)?.notify !== false) return "notify";
      // A failed turn follows the general settings.
      return t.error ? undefined : "silent";
    },

    list: (): ScheduleListResult => ({ tasks: visibleTasks().map(row), features: FEATURES }),

    async create(input: unknown, by: ScheduleAuthor = "agent"): Promise<ScheduledTaskRow | ScheduleFailure> {
      const fields = set(input);
      if (!fields) return bad("task is missing");
      if (by !== "user" && "checkCommand" in fields) return bad(ONLY_USER);
      const sessionId = sessionIdOf(fields.target);
      if (by !== "user" && sessionId) return bad(ONLY_USER_SESSION);
      const at = sessionId ? await lookup(sessionId) : undefined;
      if (at && "code" in at) return at;
      const checked = check(fields, { placed: true, timed: true, at });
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

    async update(id: string, patch: unknown, by: ScheduleAuthor = "agent"): Promise<ScheduledTaskRow | ScheduleFailure> {
      const change = set(patch);
      if (!change) return bad("patch is missing");
      for (const k of Object.keys(change)) {
        if (!(FIELDS as readonly string[]).includes(k)) return bad(`unknown or unsupported field: ${k}`);
        if (change[k] === null && (REQUIRED as readonly string[]).includes(k)) return bad(`${k} cannot be unset`);
      }
      // The session is read before the lock, which takes no promise.
      const before = taskOf(id);
      let looked: { id: string; cwd: string } | undefined;
      const target = "target" in change ? sessionIdOf(change.target) : sessionIdOf(before?.target);
      const places = "target" in change || "cwd" in change || (!before?.enabled && change.enabled === true);
      // Another author resumes such a task, and changes none of what runs.
      if (by !== "user" && target && ("target" in change || "cwd" in change)) return bad(ONLY_USER_SESSION);
      if (before && deps.visible(before.cwd) && target && places) {
        const at = await lookup(target);
        if ("code" in at) return at;
        looked = { id: target, ...at };
      }
      // In the lock: the patch applies to the task as it is now, not to what another daemon has changed since.
      return save(() => {
        const current = taskOf(id);
        if (!current || !deps.visible(current.cwd)) return fail("unknown_task", `no scheduled task ${id}`);
        const merged: Record<string, unknown> = Object.fromEntries(FIELDS.flatMap((k) => (current[k] === undefined ? [] : [[k, current[k]]])));
        for (const [k, v] of Object.entries(change)) v === null ? delete merged[k] : (merged[k] = v);
        const resumed = !current.enabled && merged.enabled !== false;
        const retimed = "schedule" in change || "timeZone" in change;
        const sessionId = sessionIdOf(merged.target);
        const placed = "cwd" in change || "target" in change || (resumed && !!sessionId);
        if (by !== "user" && sessionIdOf(current.target) && SESSION_RUNS.some((k) => k in change)) return bad(ONLY_USER_SESSION);
        if (placed && sessionId && looked?.id !== sessionId) return bad("The task changed meanwhile, try again");
        // Another folder is another program behind the same command.
        if (by !== "user" && ("checkCommand" in change || (current.checkCommand !== undefined && "cwd" in change))) return bad(ONLY_USER);
        const checked = check(merged, { placed, timed: retimed || resumed || ("endAt" in change && (merged.schedule as { kind?: string }).kind === "cron"), at: sessionId ? looked : undefined });
        if (!("task" in checked)) return checked;
        const t = now();
        const unset = Object.fromEntries(Object.keys(change).filter((k) => change[k] === null).map((k) => [k, undefined]));
        // `checked.task` last: it carries the defaults of the unset fields.
        const task = JSON.parse(JSON.stringify({ ...current, ...unset, ...checked.task, updatedAt: t, ...((retimed || resumed) && { from: t }) })) as ScheduledTask;
        // It names the session of the old target.
        if (task.enabled || "target" in change) delete task.pauseReason;
        store.tasks.change((d) => (d.tasks[id] = task));
        if (resumed) store.runs.change((d) => void delete d.tasks[id]?.failures);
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
      stopping.abort();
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
