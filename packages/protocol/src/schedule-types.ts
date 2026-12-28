// Scheduled tasks (docs/spec.md "Scheduled tasks"): the shapes of a task, its runs and the `schedule.*` replies.
import type { Effort, PermissionMode } from "./parts.ts";
import type { Engine } from "./wire.ts";

/** `once.at`: wall time `YYYY-MM-DDTHH:mm` in the task's time zone. `cron.expr`: 5 fields. */
export type ScheduleSpec = { kind: "cron"; expr: string } | { kind: "once"; at: string } | { kind: "manual" };
export type ScheduleTarget = { kind: "main" } | { kind: "worktree" };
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
  checkCommand?: string;
  permissionTimeoutMinutes?: number;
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
};
export type ScheduledRunOutcome = "starting" | "running" | "finished" | "failed" | "skipped" | "stopped";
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
};
export type ScheduledTaskRow = ScheduledTask & {
  /** At most 3; [] when paused, manual or of an unknown kind. */
  nextRuns: number[];
  lastRun?: { at: number; sessionId: string; runId: string };
  last?: ScheduledRun;
  active?: ScheduledRun;
};
export type ScheduleFeature = "checkCommand" | "permissionTimeout";
export type ScheduleListResult = { tasks: ScheduledTaskRow[]; features: ScheduleFeature[] };
export type ScheduleTaskResult = { task: ScheduledTaskRow };
export type ScheduleRunResult = { run: ScheduledRun };
/** Newest first. */
export type ScheduleHistoryResult = { runs: ScheduledRun[] };
