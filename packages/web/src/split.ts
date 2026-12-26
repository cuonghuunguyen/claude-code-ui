// Split view (docs/spec.md "Split view", GH-356): the session area shows a session and another session or a splittable pane (GH-398) side by side or stacked. `activeId` stays the single source of truth for "the current session": the active split always shows it.
import { FOCUS_TAB, NEW_TAB, closeTab } from "./tabs.ts";
import { isPaneRef, isStandalone, kindOf, ownerOf, splittable } from "./pane-ref.ts";
import { t } from "./i18n.ts";

export type SplitDir = "row" | "col";
/** `ids`: tab per split in screen order (left/top first). `at`: index of the active split. `ratio`: size share of `ids[0]`. `runs`: subagent view per non-active split tab. */
export type Split = { dir: SplitDir; ids: string[]; at: number; ratio: number; runs?: Record<string, string> };

export const MAX_SPLITS = 2;
/** Smallest split in px (side by side: width, stacked: height). */
export const SPLIT_MIN_W = 320;
export const SPLIT_MIN_H = 200;
export const MIN_RATIO = 0.15;
export const MAX_RATIO = 0.85;

export const isSession = (id: unknown): id is string => typeof id === "string" && !!id && id !== NEW_TAB && id !== FOCUS_TAB && !isPaneRef(id);
/** Both splits can be drawn: a pane tab needs its session listed (a standalone file tab, GH-1112, has none), a session tab its view or a loading skeleton. */
export const splitShowable = (ids: readonly string[], o: { listed: (session: string) => boolean; ready: (session: string) => boolean }): boolean =>
  ids.every((id) => (isPaneRef(id) ? isStandalone(id) || o.listed(ownerOf(id)) : o.listed(id) && o.ready(id)));
/** May show in a split (R7): a session or a splittable pane. A split holds at least one session. */
export const splitContent = (id: unknown): id is string => isSession(id) || (typeof id === "string" && splittable(id));
const valid = (ids: readonly string[]) => ids.length === MAX_SPLITS && ids.some(isSession);
export const clampRatio = (r: number) => (Number.isFinite(r) ? Math.min(MAX_RATIO, Math.max(MIN_RATIO, r)) : 0.5);

/** Ratio for a share of `px` of the container, never leaving a split below `minPx` (when the container allows both). */
export function ratioFor(px: number, total: number, minPx: number) {
  if (total <= 0) return 0.5;
  const lo = Math.min(MAX_RATIO, Math.max(MIN_RATIO, minPx / total));
  const hi = Math.max(MIN_RATIO, Math.min(MAX_RATIO, 1 - minPx / total));
  return lo > hi ? 0.5 : Math.min(hi, Math.max(lo, px / total));
}

/** Never throws: anything invalid reads as no split; ids deduped, `at` and `ratio` clamped. */
export function parseSplit(raw: string | null): Split | undefined {
  try {
    const v = raw === null ? undefined : (JSON.parse(raw) as Partial<Split> | null);
    if (!v || typeof v !== "object" || !Array.isArray(v.ids)) return undefined;
    const ids = [...new Set(v.ids.filter(splitContent))].slice(0, MAX_SPLITS);
    if (!valid(ids)) return undefined;
    const at = typeof v.at === "number" && Number.isInteger(v.at) ? Math.min(ids.length - 1, Math.max(0, v.at)) : 0;
    const runs: Record<string, string> = {};
    if (v.runs && typeof v.runs === "object") for (const [k, r] of Object.entries(v.runs)) if (ids.includes(k) && typeof r === "string") runs[k] = r;
    return { dir: v.dir === "col" ? "col" : "row", ids, at, ratio: typeof v.ratio === "number" ? clampRatio(v.ratio) : 0.5, ...(Object.keys(runs).length ? { runs } : {}) };
  } catch {
    return undefined;
  }
}

/** Applied each render: drops closed tabs, puts the active tab in the active split. Same object when nothing changes. An active tab that is no session (New session, Focus page) suspends the split. */
export function followSplit(s: Split | undefined, activeId: string | undefined, tabs: readonly string[]): Split | undefined {
  if (!s) return undefined;
  if (!splitContent(activeId)) return s;
  const open = s.ids.map((id) => (tabs.includes(id) ? id : undefined));
  let ids: (string | undefined)[] = open;
  let at = s.at;
  const hit = open.indexOf(activeId);
  if (hit >= 0) at = hit;
  else {
    at = Math.min(s.at, s.ids.length - 1);
    ids = open.map((id, i) => (i === at ? activeId : id));
    // A pane never replaces the split's only session: it takes the other split.
    if (!ids.some((id) => isSession(id))) ids = open.map((id, i) => (i === 1 - at ? activeId : id));
  }
  const kept = ids.filter((id): id is string => !!id);
  if (!valid(kept)) return undefined;
  at = kept.indexOf(activeId);
  const runs = s.runs && Object.keys(s.runs).some((k) => !kept.includes(k)) ? Object.fromEntries(Object.entries(s.runs).filter(([k]) => kept.includes(k))) : s.runs;
  if (at === s.at && kept.length === s.ids.length && kept.every((id, i) => id === s.ids[i]) && runs === s.runs) return s;
  return { ...s, ids: kept, at, runs };
}

/** Puts `t` in a new split in direction `dir` (before: left/top) and focuses it. The other split keeps the active tab, else the other existing split's tab, else the neighbour of `t` in the strip. */
export function splitTo(s: Split | undefined, tabs: readonly string[], activeId: string | undefined, t: string, dir: SplitDir, before = false): { split: Split; active: string } | undefined {
  if (!splitContent(t) || !tabs.includes(t)) return undefined;
  // A pane needs a session partner; a session takes any split content.
  const ok = (x: string | undefined): x is string => !!x && x !== t && tabs.includes(x) && (isSession(t) ? splitContent(x) : isSession(x));
  const near = closeTab(tabs.filter((x) => x === t || ok(x)), t, t).active;
  const x = [activeId, ...(s?.ids ?? []), isPaneRef(t) ? ownerOf(t) : undefined, near].find(ok);
  if (!x) return undefined;
  return { split: { dir, ids: before ? [t, x] : [x, t], at: before ? 0 : 1, ratio: s?.ratio ?? 0.5, runs: s?.runs }, active: t };
}

export type SplitRefusal = "whole" | "session" | "changes";
export const REFUSAL_TEXT: Record<SplitRefusal, string> = {
  get whole() {
    return t("app.split.whole");
  },
  get session() {
    return t("app.split.session");
  },
  get changes() {
    return t("app.split.changes");
  },
};
/** Why dropping `t` in `zone` (centre: over split `over` of the shown split `s`) cannot happen; undefined = it can. A centre drop outside a shown split just opens the tab. */
export function dropRefusal(s: Split | undefined, shown: boolean, tabs: readonly string[], activeId: string | undefined, t: string, zone: DropZone, over: number): SplitRefusal | undefined {
  if (zone === "center" && !(shown && !!s && over >= 0)) return undefined;
  if (kindOf(t) === "graph") return "whole";
  if (zone !== "center") return splitTo(s, tabs, activeId, t, "row") ? undefined : "session";
  return placeIn(s!, t, over).ids.some(isSession) ? undefined : "session";
}

/** The subagent views after `to` becomes the active tab: its own view is taken out (`run`), the previous active tab's (`curRun`) is kept. */
export function switchRuns(runs: Record<string, string> | undefined, cur: string | undefined, curRun: string | undefined, to: string) {
  const r = { ...runs };
  const run = r[to];
  delete r[to];
  if (cur && cur !== to) {
    delete r[cur];
    if (curRun) r[cur] = curRun;
  }
  return { runs: Object.keys(r).length ? r : undefined, run };
}

/** Shows `t` in split `i`; `t` shown in the other split: the two swap. */
export function placeIn(s: Split, t: string, i: number): Split {
  const j = s.ids.indexOf(t);
  const ids = [...s.ids];
  if (j >= 0) [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  else ids[i] = t;
  return { ...s, ids, at: i };
}

export const nextSplit = (s: Split, by: 1 | -1) => s.ids[(s.at + by + s.ids.length) % s.ids.length]!;

/** Tab to activate after closing the active split's tab: the strip neighbour that is in no split, else the other split's tab (the split ends). */
export function nextAfterClose(tabs: readonly string[], id: string, s: Split): string | undefined {
  const others = s.ids.filter((x) => x !== id);
  const free = tabs.filter((t) => t === id || !others.includes(t));
  return closeTab(free, id, id).active ?? others[0];
}

/** Which part of a rect a dragged tab is over: the outer third next to an edge splits there, the middle replaces. */
export type DropZone = "left" | "right" | "top" | "bottom" | "center";
export function dropZone(r: { left: number; top: number; width: number; height: number }, x: number, y: number): DropZone {
  const fx = (x - r.left) / r.width;
  const fy = (y - r.top) / r.height;
  const edge = Math.min(fx, 1 - fx, fy, 1 - fy);
  if (edge >= 0.33) return "center";
  if (edge === fx) return "left";
  if (edge === 1 - fx) return "right";
  return edge === fy ? "top" : "bottom";
}

const SPLIT_KEY = "claude-ui.split";
let memory: Split | undefined;

// Storage blocked: the split lasts while the page is open.
export function loadSplit(at = ""): Split | undefined {
  try {
    return parseSplit(localStorage.getItem(SPLIT_KEY + at));
  } catch {
    return memory;
  }
}

export function saveSplit(s: Split | undefined, at = "") {
  memory = s;
  try {
    if (s) localStorage.setItem(SPLIT_KEY + at, JSON.stringify(s));
    else localStorage.removeItem(SPLIT_KEY + at);
  } catch {
    // See `memory`.
  }
}
