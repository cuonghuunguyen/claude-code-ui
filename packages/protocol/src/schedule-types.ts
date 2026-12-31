// Scheduled tasks (docs/spec.md "Scheduled tasks"): the shapes of a task, its runs and the `schedule.*` replies.
import type { Effort, PermissionMode } from "./parts.ts";
import type { Engine } from "./wire.ts";

/** `once.at`: wall time `YYYY-MM-DDTHH:mm` in the task's time zone. `cron.expr`: 5 fields. */
export type ScheduleSpec = { kind: "cron"; expr: string } | { kind: "once"; at: string } | { kind: "manual" };
/** `session`: each run is a turn in that stored session; `cwd` of the task is the session's folder, which the daemon sets. */
export type ScheduleTarget = { kind: "main" } | { kind: "worktree" } | { kind: "session"; sessionId: string };
export type ScheduledTaskInput = {
  name: string;
  prompt: string;
  cwd: string;
  target: ScheduleTarget;
  schedule: ScheduleSpec;
  /** IANA name; default: the daemon's. */
  timeZone?: string;
  /** Engine, model, effort and mode left unset are resolved at each run. */
  engine?: Engine;
  model?: string;
  effort?: Effort;
  mode?: PermissionMode;
  /** Default true. */
  enabled?: boolean;
  /** Refused unless named in ScheduleListResult.features. */
  /** Runs in `cwd` before the session: exit code 0 starts the run. Only the user sets it. */
  checkCommand?: string;
  /** A request without an answer for this long is denied; default 30, 0 = no limit. */
  permissionTimeoutMinutes?: number;
  /** Wall time `YYYY-MM-DDTHH:mm` in the task's zone; a cron schedule starts no run at or after it. */
  endAt?: string;
  /** Default true: the notifications of its runs also show with the desktop switch off, and the card of an ended run stays. false: none for a finished run. */
  notify?: boolean;
};
/** null unsets an optional field. */
export type ScheduledTaskPatch = { [K in keyof ScheduledTaskInput]?: ScheduledTaskInput[K] | null };
export type ScheduledTask = ScheduledTaskInput & {
  id: string;
  timeZone: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  /** Due times up to here do not count: creation, resume or schedule change. */
  from: number;
  /** Why the daemon paused it; removed on resume. */
  pauseReason?: { code: string; message: string };
};
export type ScheduledRunOutcome = "starting" | "running" | "finished" | "nothing_to_report" | "nothing_to_do" | "failed" | "skipped" | "stopped";
export type ScheduledRun = {
  id: string;
  /** The schedule's time of this run; of a manual run, the time of the click. */
  due: number;
  at: number;
  trigger: "schedule" | "catchup" | "manual";
  outcome: ScheduledRunOutcome;
  /** The prompt was accepted. */
  startedAt?: number;
  endedAt?: number;
  reason?: { code: string; message: string };
  sessionId?: string;
  cwd?: string;
  /** The first request of the run that was denied because nobody answered in time. */
  requestTimedOut?: { at: number; minutes: number; what: string };
};
export type ScheduledTaskRow = ScheduledTask & {
  /** At most 3; [] when paused, manual or of an unknown kind. */
  nextRuns: number[];
  lastRun?: { at: number; sessionId: string; runId: string };
  last?: ScheduledRun;
  active?: ScheduledRun;
  /** A request of the active run's session is open. */
  waiting?: { requestId: string; what: string };
  /** The Side that owns the task; absent: this daemon. */
  side?: string;
};
export type ScheduleFeature = "checkCommand" | "permissionTimeout" | "sessionTarget" | "endTime" | "notify";
/** A Side in the list. `old`: its Claude UI must be updated before it takes tasks from here. `offline`: its rows are the last known ones, as of `asOf`. */
export type ScheduleSide = { side: string; label: string; state: "ready" | "old" | "offline"; features?: ScheduleFeature[]; asOf?: number; attachStarted?: true };
export type ScheduleListResult = { tasks: ScheduledTaskRow[]; features: ScheduleFeature[]; sides?: ScheduleSide[] };
export type ScheduleTaskResult = { task: ScheduledTaskRow };
export type ScheduleRunResult = { run: ScheduledRun };
/** Newest first. */
export type ScheduleHistoryResult = { runs: ScheduledRun[] };
