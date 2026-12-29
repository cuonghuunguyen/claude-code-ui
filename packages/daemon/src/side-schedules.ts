// The Scheduled tasks of the Sides, on the Hub (docs/spec.md "Scheduled tasks on a Side", ADR 0022). A Side stores and runs its own tasks;
// the Hub forwards the requests, asks each Side for its list and tells its browsers when one changes. Uses the connection of side-workers.ts.
import { LOCAL_SIDE, type ScheduledTaskRow, type ScheduleListResult, type ScheduleSide } from "@claude-ui/protocol";
import type { Sides } from "./sides.ts";
import type { SideWorkers } from "./side-workers.ts";

/** A capability in `daemon_hello.caps`: this daemon takes scheduled tasks from a Hub. */
export const SCHEDULES_CAP = "schedules";
/** Longest wait for a Side's list; then its last known rows are shown. */
const LIST_MS = 5000;

export function createSideSchedules(deps: {
  sides: Pick<Sides, "list" | "attachStarted">;
  call: SideWorkers["call"];
  /** This daemon's own tasks. */
  local(): ScheduleListResult;
  /** The list changed: tell the browsers. */
  changed(): void;
  listMs?: number;
}) {
  const connected = new Map<string, "ready" | "old">();
  /** The last list of each Side. `seq`: a reply older than the applied one is dropped. */
  const copies = new Map<string, { seq: number; features: ScheduleListResult["features"]; tasks: ScheduledTaskRow[] }>();
  let seq = 0;
  const label = (id: string) => deps.sides.list().find((s) => s.id === id)?.label ?? id;

  async function refresh(id: string): Promise<void> {
    const n = ++seq;
    try {
      const r = await deps.call<ScheduleListResult>(id, { type: "schedule.list", side: LOCAL_SIDE }, { timeoutMs: deps.listMs ?? LIST_MS });
      if (!Array.isArray(r?.tasks) || n < (copies.get(id)?.seq ?? 0)) return;
      // A Side that is a Hub itself names no Side of its own here: `side` is set by this Hub.
      copies.set(id, { seq: n, features: r.features ?? [], tasks: r.tasks.map(({ side: _side, ...t }) => t) });
    } catch {
      // The last rows stay; the next change or list asks again.
    }
  }

  return {
    up(id: string, caps: string[] | undefined) {
      const state = caps?.includes(SCHEDULES_CAP) ? "ready" : "old";
      connected.set(id, state);
      if (state === "old") return deps.changed();
      void refresh(id).then(deps.changed);
    },
    down(id: string) {
      connected.delete(id);
      copies.delete(id);
      deps.changed();
    },
    /** The Side says its tasks or runs changed. */
    changed(id: string) {
      if (connected.get(id) === "ready") void refresh(id).then(deps.changed);
    },
    async list(): Promise<ScheduleListResult> {
      await Promise.all([...connected].filter(([, state]) => state === "ready").map(([id]) => refresh(id)));
      const local = deps.local();
      // A config folder that two daemons share gives the same task twice.
      const mine = new Set(local.tasks.map((t) => t.id));
      const sides: ScheduleSide[] = [];
      const tasks = [...local.tasks];
      for (const [id, state] of connected) {
        const copy = copies.get(id);
        sides.push({ side: id, label: label(id), state, ...(copy && { features: copy.features }), ...(deps.sides.attachStarted(id) && { attachStarted: true as const }) });
        for (const t of copy?.tasks ?? []) if (!mine.has(t.id)) tasks.push({ ...t, side: id });
      }
      return { tasks, features: local.features, ...(sides.length && { sides }) };
    },
    /** The Side whose list holds this task, when this daemon has it not. */
    ownerOf(taskId: string): string | undefined {
      if (deps.local().tasks.some((t) => t.id === taskId)) return;
      for (const [id, copy] of copies) if (copy.tasks.some((t) => t.id === taskId)) return id;
    },
    /** Why `id` takes no schedule request; undefined: it does. */
    refuse(id: string): { code: "unknown_side" | "side_not_ready" | "side_unsupported"; message: string } | undefined {
      if (!deps.sides.list().some((s) => s.id === id)) return { code: "unknown_side", message: `unknown side ${id}` };
      const state = connected.get(id);
      if (!state) return { code: "side_not_ready", message: `${label(id)} is not running. Open it in the project picker to start it.` };
      if (state === "old") return { code: "side_unsupported", message: `${label(id)} runs an older Claude UI that cannot run scheduled tasks for this one. Update Claude UI there (Settings > Sides).` };
    },
  };
}

export type SideSchedules = ReturnType<typeof createSideSchedules>;
