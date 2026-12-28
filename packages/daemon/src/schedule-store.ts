// The Scheduled tasks and their runs on disk (docs/adr/0022): two files in the config folder that all daemons of the user share,
// written under one lock. Unknown fields, kinds and outcomes stay: a newer daemon on the same folder extends the records.
import { join } from "node:path";
import type { ScheduledRun, ScheduledTask } from "@claude-ui/protocol";
import type { QuestionClaim } from "./coordinator-question.ts";
import { createFileLock } from "./file-lock.ts";
import { createJsonFile } from "./json-file.ts";

/** `owner`: the daemon that runs it, `attempts`: starts of it. Neither goes on the wire. */
export type StoredRun = ScheduledRun & { owner?: QuestionClaim; attempts?: number };
/** `handled`: due times up to here are done. `runs`: oldest first. `failures`: failed runs in a row. */
export type TaskState = { handled: number; lastRun?: { at: number; sessionId: string; runId: string }; runs: StoredRun[]; failures?: number };

export const RUNS_MAX = 100;
export const SKIPPED_MAX = 50;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const hasId = (v: unknown) => isObject(v) && typeof v.id === "string";
const byId = <T>(raw: unknown, pick: (v: unknown) => T | undefined): Record<string, T> =>
  Object.fromEntries(Object.entries(isObject(raw) && isObject(raw.tasks) ? raw.tasks : {}).flatMap(([id, v]) => {
    const t = pick(v);
    return t === undefined ? [] : [[id, t]];
  }));

export const isActive = (r: ScheduledRun) => r.outcome === "starting" || r.outcome === "running";

/** Drops the oldest records over the limits; the active one stays. */
export function prune(runs: StoredRun[]): StoredRun[] {
  // Runs that did nothing share one quota: a frequent check command must not push out the real runs.
  const idle = (r: StoredRun) => r.outcome === "skipped" || r.outcome === "nothing_to_do";
  let quiet = runs.filter(idle).length;
  const kept = runs.filter((r) => !idle(r) || quiet-- <= SKIPPED_MAX);
  let over = kept.length - RUNS_MAX;
  return kept.filter((r) => isActive(r) || over-- <= 0);
}

/** Without `dir` (tests) the data lives in memory. */
export function createScheduleStore(dir?: string) {
  const file = (name: string) => dir && join(dir, name);
  return {
    lock: createFileLock(file("scheduled-tasks.lock")),
    tasks: createJsonFile(file("scheduled-tasks.json"), (raw) => ({ tasks: byId(raw, (t) => (hasId(t) ? (t as ScheduledTask) : undefined)) }), "scheduled tasks", { strict: true }),
    runs: createJsonFile(
      file("scheduled-runs.json"),
      (raw) => ({ tasks: byId(raw, (s): TaskState | undefined => (isObject(s) ? { ...s, handled: typeof s.handled === "number" ? s.handled : 0, runs: Array.isArray(s.runs) ? (s.runs.filter(hasId) as StoredRun[]) : [] } : undefined)) }),
      "scheduled runs",
      { strict: true },
    ),
  };
}

export type ScheduleStore = ReturnType<typeof createScheduleStore>;
