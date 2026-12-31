// The Scheduled tasks of the Sides, on the Hub (docs/spec.md "Scheduled tasks on a Side", ADR 0022). A Side stores and runs its own tasks;
// the Hub forwards the requests, asks each Side for its list and tells its browsers when one changes. Uses the connection of side-workers.ts.
import { LOCAL_SIDE, type PushPayload, type ScheduledRun, type ScheduledTaskRow, type ScheduleHistoryResult, type ScheduleListResult, type ScheduleSide } from "@claude-ui/protocol";
import { PAUSED_NOTE } from "./scheduler.ts";
import type { Sides } from "./sides.ts";
import type { SideWorkers } from "./side-workers.ts";

/** A capability in `daemon_hello.caps`: this daemon takes scheduled tasks from a Hub. */
export const SCHEDULES_CAP = "schedules";
/** Longest wait for a Side's list; then its last known rows are shown. */
const LIST_MS = 5000;

/** `<config dir>/side-schedules.json`: the last list of each Side, shown while it is away. The scheduler never reads it: it starts nothing. */
export type SideSchedulesStore = { read(): unknown; write(data: object): void };
/** `asOf`: the time the rows were current. */
type Copy = { label: string; asOf: number; features: ScheduleListResult["features"]; attachStarted?: true; tasks: ScheduledTaskRow[] };

/** A broken entry is dropped. */
function stored(raw: unknown): [string, Copy][] {
  const sides = (raw as { sides?: unknown } | null | undefined)?.sides;
  if (!sides || typeof sides !== "object") return [];
  return Object.entries(sides as Record<string, Partial<Copy> | null>).flatMap(([id, c]) =>
    c && typeof c.label === "string" && typeof c.asOf === "number" && Array.isArray(c.features) && Array.isArray(c.tasks)
      ? [[id, { ...c, tasks: c.tasks.filter((t) => t && typeof t.id === "string" && typeof t.cwd === "string") } as Copy] as [string, Copy]]
      : [],
  );
}

/** What the user has not been told of `t` since `old` was read; `runs`: those that ended since then. */
function news(old: ScheduledTaskRow | undefined, t: ScheduledTaskRow, runs: ScheduledRun[]): string | undefined {
  const failed = runs.filter((r) => r.outcome === "failed");
  const note = failed.find((r) => r.reason?.message.includes(PAUSED_NOTE));
  if (old?.enabled !== false && !t.enabled && (t.pauseReason || note)) return `Paused · ${t.pauseReason?.message ?? note!.reason!.message}`;
  // Newest first.
  if (failed.length) return `${failed.length > 1 ? `${failed.length} runs failed` : "Failed"} · ${failed[0]!.reason?.message}`;
  if (t.waiting && t.waiting.requestId !== old?.waiting?.requestId) return `Needs input · ${t.waiting.what}`;
}

export function createSideSchedules(deps: {
  sides: Pick<Sides, "list" | "attachStarted" | "onGone" | "refresh">;
  call: SideWorkers["call"];
  /** This daemon's own tasks. */
  local(): ScheduleListResult;
  /** The list changed: tell the browsers. */
  changed(): void;
  store?: SideSchedulesStore;
  push(p: PushPayload): void;
  listMs?: number;
}) {
  const connected = new Map<string, "ready" | "old">();
  let copies = new Map<string, Copy>();
  try {
    copies = new Map(stored(deps.store?.read()));
  } catch (e) {
    console.error("reading the scheduled tasks of the sides failed:", (e as Error).message);
  }
  /** Sides whose list of this connection was not yet compared with the stored one: the next refresh compares. */
  const uncompared = new Set<string>();
  /** Comparisons that run: no other refresh replaces the stored list meanwhile. */
  const catching = new Map<string, Promise<void>>();
  /** A reply older than the applied one is dropped. */
  const applied = new Map<string, number>();
  let seq = 0;
  let written = JSON.stringify([...copies]);
  const label = (id: string) => deps.sides.list().find((s) => s.id === id)?.label ?? copies.get(id)?.label ?? id;

  function persist() {
    // `asOf` alone is no change: it is written when the Side drops.
    const now = JSON.stringify([...copies].map(([id, c]) => [id, { ...c, asOf: 0 }]));
    if (now === written) return;
    written = now;
    save();
  }
  function save() {
    try {
      deps.store?.write({ v: 1, sides: Object.fromEntries(copies) });
    } catch (e) {
      console.error("saving the scheduled tasks of the sides failed:", (e as Error).message);
    }
  }
  const drop = (id: string) => {
    if (!copies.delete(id)) return;
    persist();
    deps.changed();
  };
  const offGone = deps.sides.onGone(drop);
  // A Side removed while this daemon was off. Not before the first discovery: containers and hosts are found late.
  void deps.sides.refresh().then(() => {
    const known = new Set(deps.sides.list().map((s) => s.id));
    for (const id of [...copies.keys()]) if (!known.has(id)) drop(id);
  });

  const ask = (id: string) => deps.call<ScheduleListResult>(id, { type: "schedule.list", side: LOCAL_SIDE }, { timeoutMs: deps.listMs ?? LIST_MS });
  /** `false`: nothing newer arrived. A Side that is a Hub itself names no Side of its own here: `side` is set by this Hub. */
  function apply(id: string, n: number, r: ScheduleListResult): boolean {
    if (!Array.isArray(r?.tasks) || n < (applied.get(id) ?? 0) || !connected.has(id)) return false;
    applied.set(id, n);
    copies.set(id, { label: label(id), asOf: Date.now(), features: r.features ?? [], ...(deps.sides.attachStarted(id) && { attachStarted: true as const }), tasks: r.tasks.map(({ side: _side, ...t }) => t) });
    persist();
    return true;
  }

  async function refresh(id: string): Promise<void> {
    if (catching.has(id)) return catching.get(id);
    if (uncompared.has(id)) return compare(id);
    const n = ++seq;
    try {
      apply(id, n, await ask(id));
    } catch {
      // The last rows stay; the next change or list asks again.
    }
  }

  function compare(id: string): Promise<void> {
    const p: Promise<void> = catchUp(id)
      .catch((e) => console.error(`scheduled tasks of ${id}: ${(e as Error).message}`))
      .finally(() => catching.get(id) === p && catching.delete(id));
    catching.set(id, p);
    return p;
  }

  /** The first list of a connection: what ended or started to wait while the Hub was away is told once. */
  async function catchUp(id: string): Promise<void> {
    const before = copies.get(id);
    const n = ++seq;
    const fresh = await ask(id);
    // Saved before anything is sent: a second reconnect says nothing again.
    if (!apply(id, n, fresh)) return;
    uncompared.delete(id);
    if (!before) return;
    for (const t of fresh.tasks) {
      const old = before.tasks.find((x) => x.id === t.id);
      let runs: ScheduledRun[] = [];
      if (t.last && (t.last.id !== old?.last?.id || t.last.outcome !== old.last.outcome || old.active)) {
        // A task deleted meanwhile, or a timeout: its last run is told, and the next tasks go on.
        const h = await deps.call<ScheduleHistoryResult>(id, { type: "schedule.history", taskId: t.id, side: LOCAL_SIDE }).catch(() => ({ runs: [t.last!] }));
        runs = h.runs.filter((r) => r.outcome !== "starting" && r.outcome !== "running" && (r.at > (old?.last?.at ?? -1) || r.id === old?.active?.id));
      }
      const body = news(old, t, runs);
      if (!body) continue;
      const sessionId = t.active?.sessionId ?? t.last?.sessionId;
      deps.push({ ...(sessionId ? { sessionId } : { sessionId: "scheduled", tag: `schedule-${t.id}` }), title: t.name, body, ...(fresh.features?.includes("notify") && t.notify !== false && { always: true }) });
    }
  }

  return {
    up(id: string, caps: string[] | undefined) {
      const state = caps?.includes(SCHEDULES_CAP) ? "ready" : "old";
      connected.set(id, state);
      if (state === "old") return drop(id), deps.changed();
      uncompared.add(id);
      void compare(id).then(deps.changed);
    },
    down(id: string) {
      if (!connected.delete(id)) return;
      catching.delete(id);
      const c = copies.get(id);
      // A list that was never compared is still the one of the drop before.
      if (c && !uncompared.delete(id)) {
        // Current until now.
        c.asOf = Date.now();
        save();
      }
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
      for (const id of new Set([...connected.keys(), ...copies.keys()])) {
        const state = connected.get(id) ?? "offline";
        const c = copies.get(id);
        sides.push({
          side: id,
          label: label(id),
          state,
          ...(c && { features: c.features }),
          ...(state === "offline" && c && { asOf: c.asOf }),
          ...((state === "offline" ? c?.attachStarted : deps.sides.attachStarted(id)) && { attachStarted: true as const }),
        });
        // The next runs of a list that is old would be past or untrue.
        for (const t of c?.tasks ?? []) if (!mine.has(t.id)) tasks.push({ ...t, side: id, ...(state === "offline" && { nextRuns: [] }) });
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
    close: () => void offGone(),
  };
}

export type SideSchedules = ReturnType<typeof createSideSchedules>;
