// Sidebar session search filters (docs/spec.md "Sidebar search"): `@key=value` tags typed or picked from suggestions.
import { ENGINES, LOCAL_SIDE, type Engine } from "@claude-ui/protocol";
import { ENGINE_NAME } from "./engine-tag.tsx";
import { t, type Key } from "./i18n.ts";
import { baseName } from "./paths.ts";
import { projectName } from "./tabs.ts";

export const FILTER_KEYS = ["project", "side", "branch", "engine", "status"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type FilterTag = { key: FilterKey; value: string };
export const STATUS_VALUES = ["running", "attention", "archived"] as const;
export type StatusValue = (typeof STATUS_VALUES)[number];
export type ParsedQuery = { tags: FilterTag[]; text: string };

const STATUS_KEY = { running: "sidebar.filter.status.running", attention: "sidebar.filter.status.attention", archived: "sidebar.filter.status.archived" } as const satisfies Record<StatusValue, Key>;
const DESC_KEY = { project: "sidebar.filter.desc.project", side: "sidebar.filter.desc.side", branch: "sidebar.filter.desc.branch", engine: "sidebar.filter.desc.engine", status: "sidebar.filter.desc.status" } as const satisfies Record<FilterKey, Key>;

const isKey = (k: string): k is FilterKey => (FILTER_KEYS as readonly string[]).includes(k);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The status label in the UI language. */
export const statusLabel = (v: StatusValue) => t(STATUS_KEY[v]);
/** The one-line description of a filter name in the suggestion list. */
export const filterDesc = (k: FilterKey) => t(DESC_KEY[k]);

/** A typed value as its canonical form: an engine by id or name, a status by id or label; anything else stays as typed. */
function canonical(key: FilterKey, value: string): string {
  if (key === "engine") return ENGINES.find((e) => same(e, value) || same(ENGINE_NAME[e], value)) ?? value;
  if (key === "status") return STATUS_VALUES.find((s) => same(s, value) || same(statusLabel(s), value)) ?? value;
  return value;
}

/** The display text of a tag value (an engine name, a status label). */
export function valueLabel(tag: FilterTag): string {
  if (tag.key === "engine") return ENGINE_NAME[tag.value as Engine] ?? tag.value;
  if (tag.key === "status") return STATUS_VALUES.includes(tag.value as StatusValue) ? statusLabel(tag.value as StatusValue) : tag.value;
  return tag.value;
}

/** The chip text: `project: shop`. */
export const tagLabel = (tag: FilterTag) => `${tag.key}: ${valueLabel(tag)}`;

/** `@key=value`, quoted when the value has whitespace. */
export const formatTag = (tag: FilterTag) => `@${tag.key}=${/\s/.test(tag.value) ? `"${tag.value}"` : tag.value}`;

/**
 * The sidebar search: `@project=<name>`, `@side=`, `@branch=`, `@engine=`, `@status=` (quotes for spaces) anywhere in the query are tags; the rest is `text`.
 * An empty value, an unknown key or a token inside a word is plain text. `complete: false` (while typing) keeps a token at the very end of the query as text.
 */
export function parseSessionQuery(query: string, complete = true): ParsedQuery {
  const re = new RegExp(`(^|\\s)@(${FILTER_KEYS.join("|")})=(?:"([^"]+)"|([^\\s"]\\S*))(?=\\s${complete ? "|$" : ""})`, "gi");
  const tags: FilterTag[] = [];
  const rest = query.replace(re, (_m, _lead: string, key: string, quoted: string | undefined, bare: string | undefined) => {
    const k = key.toLowerCase() as FilterKey;
    tags.push({ key: k, value: canonical(k, (quoted ?? bare)!) });
    return " ";
  });
  return { tags, text: rest.replace(/\s+/g, " ").trim() };
}

/** Adds a tag: a duplicate (same key and value, case-insensitive) is dropped; `archived` and `running`/`attention` exclude each other (the archived view lists archived sessions only). */
export function addTag(tags: FilterTag[], tag: FilterTag): FilterTag[] {
  if (tags.some((x) => x.key === tag.key && same(x.value, tag.value))) return tags;
  const live = (x: FilterTag) => x.key === "status" && x.value !== "archived";
  const archived = (x: FilterTag) => x.key === "status" && x.value === "archived";
  if (tag.key !== "status") return [...tags, tag];
  return [...tags.filter((x) => (tag.value === "archived" ? !live(x) : !archived(x))), tag];
}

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
export type ValueContext = { projects: string[]; branches: string[]; sides: string[] };

/** Distinct project names (custom name and folder name), branches of every worktree and Side names (this machine first, then `sideOrder`). */
export function valueContext(o: { projects: string[]; worktrees: Record<string, { branch?: string }[]>; sideName: (cwd: string) => string; sideId: (cwd: string) => string; sideOrder: string[] }): ValueContext {
  const uniq = (xs: string[]) => [...new Set(xs)];
  const rank = (id: string) => (id === LOCAL_SIDE ? -1 : o.sideOrder.includes(id) ? o.sideOrder.indexOf(id) : Number.MAX_SAFE_INTEGER);
  const sides = [...new Map(o.projects.map((p) => [o.sideName(p), rank(o.sideId(p))] as const)).entries()].sort((a, b) => a[1] - b[1]).map(([n]) => n);
  return {
    projects: uniq(o.projects.flatMap((p) => [projectName(p), baseName(p)])).sort((a, b) => a.localeCompare(b)),
    branches: uniq(Object.values(o.worktrees).flatMap((l) => l.map((w) => w.branch).filter((b): b is string => !!b))).sort((a, b) => a.localeCompare(b)),
    sides,
  };
}

export type FilterValue = { value: string; label: string };

/** The suggestions for a filter's value: narrowed by the typed `query` (prefix first, then substring), without the values already tagged. */
export function filterValues(key: FilterKey, query: string, ctx: ValueContext, tags: FilterTag[]): FilterValue[] {
  const all: FilterValue[] =
    key === "project" ? ctx.projects.map((v) => ({ value: v, label: v }))
    : key === "side" ? ctx.sides.map((v) => ({ value: v, label: v }))
    : key === "branch" ? ctx.branches.map((v) => ({ value: v, label: v }))
    : key === "engine" ? ENGINES.map((e) => ({ value: e, label: ENGINE_NAME[e] }))
    : STATUS_VALUES.map((s) => ({ value: s, label: statusLabel(s) }));
  const free = all.filter((v) => !tags.some((x) => x.key === key && same(x.value, v.value)));
  return narrow(free, query, (v) => [v.label, v.value]);
}
