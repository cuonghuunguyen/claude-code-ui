// The suggestion side of the sidebar search (docs/spec.md "Sidebar search"): which filter names and values the `@` list offers. Loaded on the first `@`.
import { ENGINES, LOCAL_SIDE, WORKER_ENGINES } from "@claude-ui/protocol";
import type { Engine } from "@claude-ui/protocol";
import { ENGINE_NAME } from "./engine-name.ts";
import { t, type Key } from "./i18n.ts";
import { baseName } from "./paths.ts";
import { FILTER_KEYS, STATUS_VALUES, isKey, same, statusLabel, type FilterKey, type FilterTag } from "./session-filters.ts";
import { projectName } from "./tabs.ts";

const DESC_KEY = { project: "sidebar.filter.desc.project", side: "sidebar.filter.desc.side", branch: "sidebar.filter.desc.branch", status: "sidebar.filter.desc.status" } as const satisfies Record<Exclude<FilterKey, "engine">, Key>;
/** The engines this app offers: those a daemon or a session names; before the first list (or with an older daemon) the ones every daemon has. */
const offered = (engines?: Engine[]): readonly Engine[] => (engines?.length ? ENGINES.filter((e) => engines.includes(e)) : WORKER_ENGINES);
/** The one-line description of a filter name in the suggestion list; for `engine` the names of the offered engines. */
export const filterDesc = (k: FilterKey, engines?: Engine[]) => (k === "engine" ? offered(engines).map((e) => ENGINE_NAME[e]).join(", ") : t(DESC_KEY[k]));

export type FilterToken = { start: number; stage: "name"; query: string } | { start: number; stage: "value"; key: FilterKey; query: string };

/** The `@` token that ends at the caret and starts the text or follows whitespace: a name being typed (`@pro`) or a value (`@project=sh`, `@project="my a`); undefined when none or the key is unknown. */
export function activeFilterToken(text: string, caret: number): FilterToken | undefined {
  const before = text.slice(0, caret);
  const quoted = /(?:^|\s)@([^\s=]+)="([^"]*)$/.exec(before);
  if (quoted) {
    const key = quoted[1]!.toLowerCase();
    return isKey(key) ? { start: caret - quoted[0].trimStart().length, stage: "value", key, query: quoted[2]! } : undefined;
  }
  const m = /(?:^|\s)@([^\s=]*)(?:=(\S*))?$/.exec(before);
  if (!m) return undefined;
  const start = caret - m[0].trimStart().length;
  if (m[2] === undefined) return { start, stage: "name", query: m[1]! };
  const key = m[1]!.toLowerCase();
  return isKey(key) ? { start, stage: "value", key, query: m[2] } : undefined;
}

/** Items whose text starts with `query` first, then those that contain it (case-insensitive). */
function narrow<T>(items: readonly T[], query: string, text: (x: T) => string[]): T[] {
  const q = query.toLowerCase();
  const at = (x: T) => Math.min(...text(x).map((s) => s.toLowerCase().indexOf(q)).map((i) => (i < 0 ? Infinity : i)));
  return [...items.filter((x) => at(x) === 0), ...items.filter((x) => at(x) > 0 && at(x) !== Infinity)];
}

/** The filter names matching the typed `@query`: prefix first, then substring. */
export const filterNames = (query: string): FilterKey[] => narrow(FILTER_KEYS, query, (k) => [k]);

/** What the suggestion lists draw values from: project names, branches and Side names, in display order. */
export type ValueContext = { projects: string[]; branches: string[]; sides: string[]; /** Engines an `engines` row or a listed session names. */ engines?: Engine[] };

export type ValueInputs = { projects: string[]; worktrees: Record<string, { branch?: string }[]>; sideName: (cwd: string) => string; sideId: (cwd: string) => string; sideOrder: string[]; engines?: Engine[] };
/** Distinct project names (custom name and folder name), branches of every worktree and Side names (this machine first, then `sideOrder`). */
export function valueContext(o: ValueInputs): ValueContext {
  const uniq = (xs: string[]) => [...new Set(xs)];
  const rank = (id: string) => (id === LOCAL_SIDE ? -1 : o.sideOrder.includes(id) ? o.sideOrder.indexOf(id) : Number.MAX_SAFE_INTEGER);
  const sides = [...new Map(o.projects.map((p) => [o.sideName(p), rank(o.sideId(p))] as const)).entries()].sort((a, b) => a[1] - b[1]).map(([n]) => n);
  return {
    projects: uniq(o.projects.flatMap((p) => [projectName(p), baseName(p)])).sort((a, b) => a.localeCompare(b)),
    branches: uniq(Object.values(o.worktrees).flatMap((l) => l.map((w) => w.branch).filter((b): b is string => !!b))).sort((a, b) => a.localeCompare(b)),
    sides,
    ...(o.engines && { engines: o.engines }),
  };
}

export type FilterValue = { value: string; label: string };

/** The suggestions for a filter's value: narrowed by the typed `query` (prefix first, then substring), without the values already tagged. */
export function filterValues(key: FilterKey, query: string, ctx: ValueContext, tags: FilterTag[]): FilterValue[] {
  const all: FilterValue[] =
    key === "project" ? ctx.projects.map((v) => ({ value: v, label: v }))
    : key === "side" ? ctx.sides.map((v) => ({ value: v, label: v }))
    : key === "branch" ? ctx.branches.map((v) => ({ value: v, label: v }))
    : key === "engine" ? offered(ctx.engines).map((e) => ({ value: e, label: ENGINE_NAME[e] }))
    : STATUS_VALUES.map((s) => ({ value: s, label: statusLabel(s) }));
  const free = all.filter((v) => !tags.some((x) => x.key === key && same(x.value, v.value)));
  return narrow(free, query, (v) => [v.label, v.value]);
}
