// Pure parts of agents.tsx (shared with the Svelte port): runs of a session, status keys, durations, the agent map rows.
import type { Part, SessionState, ToolStatus } from "@claude-ui/protocol";
import { partOf, wholeParts, type SessionView } from "./store.ts";
import type { Key } from "./i18n.ts";
import type { AgentLinks, WorkerRow } from "./workers.ts";

export type Run = Extract<Part, { type: "subagent" }>;

/** Runs started by `parentId` (undefined = by the session), oldest first. */
export const runsOf = (view: SessionView, parentId?: string): Run[] =>
  wholeParts(view).flatMap((p) => (p.type === "subagent" && p.parentId === parentId ? [p] : []));

export const isRunning = (r: Run) => r.status === "pending" || r.status === "running";

/** The subagent part `id` names, if it is one. */
export function runOf(view: SessionView, id?: string): Run | undefined {
  const p = id ? partOf(view, id) : undefined;
  return p?.type === "subagent" ? p : undefined;
}

/** True when the call `toolUseId` (or the run itself) is inside run `runId`, at any depth. */
export function inRun(view: SessionView, toolUseId: string, runId: string) {
  for (let id: string | undefined = toolUseId, depth = 0; id && depth < 10; id = partOf(view, id)?.parentId, depth++) if (id === runId) return true;
  return false;
}

export const STATUS_KEY = { pending: "sidebar.agents.running", running: "sidebar.agents.running", done: "sidebar.agents.done", error: "sidebar.agents.failed", denied: "sidebar.agents.denied", stopped: "sidebar.agents.stopped" } as const satisfies Record<ToolStatus, Key>;

export const WORKER_KEY = { running: "sidebar.agents.running", idle: "sidebar.agents.idle", needs_input: "sidebar.agents.needsInput", error: "sidebar.agents.error", closed: "sidebar.agents.closed" } as const satisfies Record<SessionState, Key>;

/** 12s, 3m 05s, 1h 02m. */
export function duration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`;
  return `${Math.floor(s / 3600)}h ${pad(Math.floor(s / 60) % 60)}m`;
}

export const runDuration = (r: Run, now: number) => duration((r.endedAt ?? now) - r.startedAt);

/** `pos` / `size`: place among its siblings (aria-posinset / aria-setsize); `children`: number of rows below it. */
export type Base = { level: number; parent?: number; pos: number; size: number; children: number };
export type RowNode = Base &
  (
    | { kind: "coordinator"; id: string; title: string }
    | { kind: "session" }
    | { kind: "run"; run: Run }
    | { kind: "workers" }
    | { kind: "worker"; worker: WorkerRow }
    | { kind: "closed"; n: number; open: boolean }
  );

/**
 * Depth-first rows: the coordinator (a worker's own map), the session (level 1) with every run under the run that started it,
 * then the Workers node with the open workers and the Closed node (its workers only while it is open).
 */
export function flatten(view: SessionView, links: AgentLinks, closedOpen: boolean): RowNode[] {
  const rows: RowNode[] = [];
  if (links.coordinator) rows.push({ kind: "coordinator", id: links.coordinator.id, title: links.coordinator.title, level: 1, pos: 1, size: 1, children: 0 });
  const root = rows.length;
  rows.push({ kind: "session", level: 1, pos: 1, size: 1, children: 0 });
  const walk = (parentId: string | undefined, level: number, parent: number) => {
    const runs = runsOf(view, parentId);
    rows[parent]!.children = runs.length;
    runs.forEach((run, i) => {
      rows.push({ kind: "run", run, level, parent, pos: i + 1, size: runs.length, children: 0 });
      walk(run.id, level + 1, rows.length - 1);
    });
  };
  walk(undefined, 2, root);
  if (links.workers.length || links.closed.length) {
    const at = rows.length;
    rows.push({ kind: "workers", level: 1, pos: 1, size: 1, children: links.workers.length + (links.closed.length ? 1 : 0) });
    links.workers.forEach((worker, i) => rows.push({ kind: "worker", worker, level: 2, parent: at, pos: i + 1, size: rows[at]!.children, children: 0 }));
    if (links.closed.length) {
      const c = rows.length;
      rows.push({ kind: "closed", n: links.closed.length, open: closedOpen, level: 2, parent: at, pos: rows[at]!.children, size: rows[at]!.children, children: closedOpen ? links.closed.length : 0 });
      if (closedOpen) links.closed.forEach((worker, i) => rows.push({ kind: "worker", worker, level: 3, parent: c, pos: i + 1, size: links.closed.length, children: 0 }));
    }
  }
  const top = rows.filter((r) => r.level === 1);
  top.forEach((r, i) => ((r.pos = i + 1), (r.size = top.length)));
  return rows;
}

export const rowKey = (r: RowNode) => (r.kind === "run" ? r.run.id : r.kind === "worker" ? `w:${r.worker.id}` : r.kind);

