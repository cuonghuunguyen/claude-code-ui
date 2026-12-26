// Sidebar helpers for the session list (docs/spec.md "Layout").
import { LOCAL_SIDE, type SessionListItem, type SessionState, type Worktree, type WorktreeStatusResult } from "@claude-ui/protocol";
import { baseName } from "./paths.ts";
import { projectName } from "./tabs.ts";
import { t, type Key } from "./i18n.ts";
import { parseSessionQuery, type FilterKey, type ParsedQuery } from "./session-filters.ts";

const STATE_KEY = { running: "sidebar.state.running", idle: "sidebar.state.idle", needs_input: "sidebar.state.needs_input", error: "sidebar.state.error", closed: "sidebar.state.closed" } as const satisfies Record<SessionState, Key>;
/** A session state in words. */
export const stateName = (st: SessionState) => t(STATE_KEY[st]);

/**
 * `hidden`: sessions the "Needs attention" filter hides from the row (attentionOnly).
 * Rows of a merged group (`SessionGroup.repo`): `side` the Side id of the row's project, `project` that added project (its Project settings and
 * Remove act on it), `clone` the folder name of a second main checkout on the same Side (the label tells two clones of one branch apart).
 */
export type WorktreeRow = Worktree & { sessions: SessionListItem[]; hidden?: number; side?: string; project?: string; clone?: string };
/**
 * `cwd`: the project the group shows (the main checkout when it is added). `members`: the added projects of its repository.
 * `worktrees`: one row per worktree when the repository has linked ones (main first, then by branch); `sessions` then holds only
 * sessions of no row.
 * A merged group (`repo` set: the repository key, `mergeRepositories`) holds the projects of one repository on several Sides or clones: `cwd`
 * is its primary project, `sides` the Side ids of its rows, `sessions` is empty and every project has a main row in `worktrees`.
 */
export type SessionGroup = { cwd: string; members: string[]; sessions: SessionListItem[]; worktrees: WorktreeRow[]; hidden?: number; repo?: string; sides?: string[] };

/** The collapse key of a group: the repository key for a merged group (`repo:<host>/<path>`), else the project's cwd. */
export const groupKey = (g: Pick<SessionGroup, "cwd" | "repo">) => (g.repo ? `repo:${g.repo}` : g.cwd);

/** The added project whose worktree list holds `cwd` (a worktree path), else `cwd`. */
export const projectOf = (cwd: string, worktrees: Record<string, Worktree[]> = {}) =>
  worktrees[cwd] ? cwd : (Object.keys(worktrees).find((p) => worktrees[p]!.some((w) => w.path === cwd)) ?? cwd);

/**
 * Whether the web app offers removal of `w`: any linked worktree inside the roots that is not locked. A symlinked path is refused by the
 * daemon (status `blocked: "symlink"`).
 */
export function removableWorktree(list: Worktree[], w: Worktree) {
  return !!list.find((x) => x.main) && !w.main && !w.outsideRoots && !w.locked;
}

/** A linked worktree that is not directly in `<main>/.claude/worktrees` (made by hand or by another tool). */
export function externalWorktree(list: Worktree[], w: Worktree) {
  const main = list.find((x) => x.main);
  if (!main || w.main) return false;
  const dir = `${main.path.replace(/[\\/]+$/, "")}/.claude/worktrees/`.replace(/\\/g, "/");
  const p = w.path.replace(/\\/g, "/");
  return !(p.startsWith(dir) && p.length > dir.length && !p.slice(dir.length).includes("/"));
}

/** The branch of the listed worktree `path` stays after removal: not a Created branch (`st.createdBranch`, legacy `worktree-*`) and not a detached HEAD (listed as the short hash). */
export function keepsBranch(list: Worktree[] | undefined, path: string, st?: Pick<WorktreeStatusResult, "createdBranch">) {
  if (st?.createdBranch) return false;
  const w = list?.find((x) => x.path === path);
  if (st) return !!w?.branch && !w.detached;
  return !!w?.branch && !w.detached && !w.branch.startsWith("worktree-");
}

/** Remove worktree confirmation text (Claude Code CLI wording). `keepsBranch`: the branch is not a Created branch and stays. `mergedInto`: its commits are already in that base (squash or rebase merged), so they are not lost. */
export function removeWorktreeText({ uncommitted, commits, branch, mergedInto }: Pick<WorktreeStatusResult, "uncommitted" | "commits" | "branch" | "mergedInto">, o: { keepsBranch?: boolean } = {}) {
  const lost = [uncommitted && t("sidebar.wt.uncommitted", { count: uncommitted }), !mergedInto && commits && t("sidebar.wt.commits", { count: commits })].filter(Boolean);
  const text = lost.length ? t("sidebar.wt.lost", { lost: lost.join(t("sidebar.wt.and")), branch }) : mergedInto ? t("sidebar.wt.merged", { base: mergedInto }) : t("sidebar.wt.clean");
  return o.keepsBranch ? `${text} ${t("sidebar.wt.branchStays", { branch })}` : text;
}

/** "<project> · <branch>" for a cwd that is a linked worktree of an added project's repository; undefined otherwise (main checkout, non-git, unknown). */
export function worktreeName(cwd: string, worktrees: Record<string, Worktree[]> = {}) {
  for (const list of Object.values(worktrees)) {
    const w = list.find((x) => x.path === cwd);
    const main = list.find((x) => x.main);
    if (w && !w.main && main) return `${projectName(main.path)} · ${w.branch ?? projectName(cwd)}`;
  }
}

/** The main worktree of a project in a git repository, else the project itself: projects of one repository share it. */
export const repoOf = (cwd: string, worktrees: Record<string, Worktree[]> = {}) => worktrees[cwd]?.find((w) => w.main)?.path ?? cwd;

export { parseSessionQuery } from "./session-filters.ts";

/**
 * The search text `/resume` fills in: `@project=<name> <text>`; a name with spaces is quoted. The syntax has no escape: a name that cannot be
 * written (a `"` in a quoted name or first) falls back to a plain text search of the name without quotes; an empty name gives just `text`.
 */
export function resumeSearchText(name: string, text = "") {
  const spaced = /\s/.test(name);
  if (!name.trim()) return text;
  if (spaced || name.startsWith('"')) {
    const plain = name.replace(/"/g, "").trim();
    return spaced && !name.includes('"') ? `@project="${name}" ${text}` : `${plain} ${text}`.trimStart();
  }
  return `@project=${name} ${text}`;
}

/** `@project=` match (GH-515): the custom name or the folder name, case-insensitive. */
export const projectIs = (cwd: string, name: string) => [projectName(cwd), baseName(cwd)].some((n) => n.toLowerCase() === name.toLowerCase());

/**
 * What merging needs: `origins` (session.list: project cwd → repository key, absent for a project without origin or on an older Side), `sideOf` the
 * Side id of a project, `sideOrder` the Side ids in the daemon's order (this machine first), `worktrees` (session.list's), `sideLabel` the Side's label.
 */
export type MergeContext = { origins: Record<string, string>; sideOf: (cwd: string) => string; sideOrder: string[]; worktrees: Record<string, Worktree[]>; sideLabel?: (cwd: string) => string | undefined };

/** Order of the Sides in a merged group: this machine first, then `sideOrder`, unknown Sides last. */
const sideRank = (ctx: Pick<MergeContext, "sideOrder">) => (side: string) => (side === LOCAL_SIDE ? -1 : ctx.sideOrder.indexOf(side) < 0 ? Number.MAX_SAFE_INTEGER : ctx.sideOrder.indexOf(side));

/**
 * The merged project of an added project (the tab strip's group by project): `key` is the group key the sidebar uses (`groupKey`), `primary` the
 * project that names and colors it (the same pick as `mergeRepositories`), `multiSide` whether its projects span several Sides. Undefined when
 * the project has no origin or no other project shares it (the group stays that project's own).
 */
export function mergedProject(project: string, ctx: MergeContext): { key: string; primary: string; multiSide: boolean } | undefined {
  const origin = ctx.origins[project];
  if (!origin) return undefined;
  const peers = Object.keys(ctx.origins).filter((c) => ctx.origins[c] === origin);
  if (peers.length < 2) return undefined;
  const rank = sideRank(ctx);
  const [primary] = [...peers].sort((a, b) => rank(ctx.sideOf(a)) - rank(ctx.sideOf(b)) || a.length - b.length || a.localeCompare(b));
  return { key: groupKey({ cwd: primary!, repo: origin }), primary: primary!, multiSide: new Set(peers.map(ctx.sideOf)).size > 1 };
}

/** The repository key of a group (any of its projects has one), undefined without. */
const repoKeyOf = (g: SessionGroup, origins: Record<string, string>) => [g.cwd, ...g.members].map((c) => origins[c]).find(Boolean);

/**
 * The groups of one repository (same `origin`) on several Sides or clones become one group, at the place of its first group; the others
 * stay. The merged group's primary project (name, avatar, header actions): on this machine the clone with the shortest path (then
 * lexical), else the same on the first Side. Rows: every main checkout first (this machine, then the other Sides in `sideOrder`; per Side the
 * shortest clone, then the other clones by path), then the linked worktrees (same Side order, per Side by branch). A project without linked worktrees
 * gets a row for its main checkout; the sessions of a group's own folder go to its main row.
 */
export function mergeRepositories(groups: SessionGroup[], ctx: MergeContext): SessionGroup[] {
  const byRepo = new Map<string, SessionGroup[]>();
  for (const g of groups) {
    const key = repoKeyOf(g, ctx.origins);
    if (key) byRepo.set(key, [...(byRepo.get(key) ?? []), g]);
  }
  const rank = sideRank(ctx);
  const done = new Set<string>();
  return groups.flatMap((g) => {
    const key = repoKeyOf(g, ctx.origins);
    const same = key ? byRepo.get(key)! : [];
    if (same.length < 2) return [g];
    if (done.has(key!)) return [];
    done.add(key!);
    const bySide = new Map<string, SessionGroup[]>();
    for (const m of same) bySide.set(ctx.sideOf(m.cwd), [...(bySide.get(ctx.sideOf(m.cwd)) ?? []), m]);
    const sides = [...bySide.keys()].sort((a, b) => rank(a) - rank(b));
    const allMains: WorktreeRow[] = [];
    const allLinked: WorktreeRow[] = [];
    let primary: SessionGroup | undefined;
    for (const side of sides) {
      const clones = [...bySide.get(side)!].sort((a, b) => a.cwd.length - b.cwd.length || a.cwd.localeCompare(b.cwd));
      const [first, ...rest] = clones;
      const ordered = [first!, ...rest.sort((a, b) => a.cwd.localeCompare(b.cwd))];
      primary ??= first;
      const mains: WorktreeRow[] = [];
      const linked: WorktreeRow[] = [];
      ordered.forEach((m, i) => {
        const tag = { side, project: m.cwd, ...(i > 0 && { clone: baseName(m.cwd) }) };
        const main = m.worktrees.find((r) => r.main);
        const own = [...(main?.sessions ?? []), ...m.sessions].sort((a, b) => b.lastActivity - a.lastActivity);
        mains.push({ ...(main ?? ctx.worktrees[m.cwd]?.find((w) => w.main) ?? { path: m.cwd, main: true }), ...tag, sessions: own });
        for (const r of m.worktrees) if (!r.main) linked.push({ ...r, ...tag });
      });
      allMains.push(...mains);
      allLinked.push(...linked.sort(byRow));
    }
    const rows = [...allMains, ...allLinked];
    return [{ cwd: primary!.cwd, members: same.flatMap((m) => m.members), sessions: [], worktrees: rows, repo: key, sides }];
  });
}

/** What the `@side`, `@status` filters need from the sidebar: the Side name of a cwd, a session's state, the "Needs attention" predicate. */
export type FilterContext = { sideName: (cwd: string) => string; stateOf: (s: SessionListItem) => SessionState; attention: (s: SessionListItem) => boolean };

/**
 * One group per working directory (per repository with `worktrees`) whatever the input order; groups and sessions newest first.
 * `query` is the search text or its parse (parseSessionQuery). Tags: different filters combine with AND, the values of one filter with OR.
 * `@project=<name>` keeps only the group with a project (its main checkout or an added worktree) of that name (case-insensitive), worktree rows included.
 * `@side=<label>` keeps the projects (rows of a merged group) of that Side. `@branch=`, `@engine=` (absent = claude), `@status=running|attention` keep the sessions that match
 * (`filters`: state, Needs attention and Side lookups of the sidebar); `@status=archived` is the caller's `archived`.
 * A text keeps sessions whose title, project name or worktree branch contains it. Archived sessions show only with `archived`, and then only they.
 * With `projects` (the daemon's known projects): one group per project in that order, empty ones too (not with `archived`); other sessions
 * are dropped, except those of the projects' worktrees (`worktrees`: session.list's, docs/spec.md "Projects"). A text or a session-level tag
 * (`@branch`, `@engine`, `@status`) keeps only the groups and rows with a match.
 * `workers` (nestWorkers): a coordinator also matches the text by the title or name of one of its workers, a status by one of its workers.
 * `merge` (with `projects`): the groups of one repository merge (`mergeRepositories`) before the search and `@project=` decide what stays:
 * a project of the repository named by `@project=` keeps the whole merged group, a text also matches a row by its Side label.
 */
export function groupByCwd(items: SessionListItem[], query: string | ParsedQuery = "", projects?: string[], archived = false, worktrees: Record<string, Worktree[]> = {}, workers?: Map<string, SessionListItem[]>, merge?: MergeContext, filters?: FilterContext): SessionGroup[] {
  const { tags, text } = typeof query === "string" ? parseSessionQuery(query) : query;
  const values = (key: FilterKey) => tags.filter((x) => x.key === key).map((x) => x.value.toLowerCase());
  const projectTags = values("project");
  const sideTags = values("side");
  const branchTags = values("branch");
  const engineTags = values("engine");
  const statusTags = values("status").filter((v) => v !== "archived");
  const sessionTagged = !!(branchTags.length || engineTags.length || statusTags.length);
  const sideName = filters?.sideName ?? ((cwd: string) => merge?.sideLabel?.(cwd) ?? t("sidebar.filter.thisMachine"));
  const stateOf = filters?.stateOf ?? ((s: SessionListItem) => s.state);
  const attention = filters?.attention ?? ((s: SessionListItem) => s.state === "running" || s.state === "needs_input");
  const sideOk = (cwd: string) => !sideTags.length || sideTags.includes(sideName(cwd).toLowerCase());
  // Merging needs the known projects: the groups are complete before the first session is placed.
  const ctx = projects ? merge : undefined;
  const q = text.toLowerCase();
  const direct = (g: SessionGroup) => [g.cwd, ...g.members].some((c) => projectTags.some((n) => projectIs(c, n)));
  const keyOfGroup = (g: SessionGroup) => repoKeyOf(g, ctx!.origins);
  let scoped: Set<string> | undefined;
  let shared: Set<string> | undefined;
  const inScope = (g: SessionGroup) => (!projectTags.length || direct(g) || (!!ctx && !!keyOfGroup(g) && (scoped ??= new Set([...groups.values()].filter(direct).map(keyOfGroup).filter((k): k is string => !!k))).has(keyOfGroup(g)!))) && (!sideTags.length || [g.cwd, ...g.members].some(sideOk));
  // A text search also finds the sessions of a Side by its label, in a repository that has several projects.
  const sideNamed = (g: SessionGroup) => {
    if (!ctx || !q || !has(ctx.sideLabel?.(g.cwd))) return false;
    if (!shared) {
      const n = new Map<string, number>();
      for (const o of groups.values()) n.set(keyOfGroup(o) ?? "", (n.get(keyOfGroup(o) ?? "") ?? 0) + 1);
      shared = new Set([...n].filter(([k, c]) => k && c > 1).map(([k]) => k));
    }
    return shared.has(keyOfGroup(g) ?? "");
  };
  const has = (text: string | undefined) => !!text && text.toLowerCase().includes(q);
  const groups = new Map<string, SessionGroup>();
  // Session cwd → its group and worktree row.
  const at = new Map<string, { g: SessionGroup; row?: WorktreeRow }>();
  const add = (cwd: string) => {
    const key = repoOf(cwd, worktrees);
    let g = groups.get(key);
    if (!g) {
      const wts = worktrees[cwd] ?? [];
      const rows = wts.some((w) => !w.main) ? wts.map((w) => ({ ...w, sessions: [] })).sort(byRow) : [];
      groups.set(key, (g = { cwd, members: [], sessions: [], worktrees: rows }));
      for (const row of rows) at.set(row.path, { g, row });
    }
    g.members.push(cwd);
    if (cwd === key) g.cwd = cwd;
    if (!at.has(cwd)) at.set(cwd, { g });
    return at.get(cwd)!;
  };
  /** The branch a session works on: its worktree row's, else the group's main checkout. */
  const branchOf = (found: { g: SessionGroup; row?: WorktreeRow }) => found.row?.branch ?? (worktrees[found.g.cwd] ?? worktrees[repoOf(found.g.cwd, worktrees)])?.find((w) => w.main)?.branch;
  const statusOk = (s: SessionListItem) => statusTags.some((v) => (v === "running" ? stateOf(s) === "running" : v === "attention" && attention(s)));
  const sessionOk = (s: SessionListItem, found: { g: SessionGroup; row?: WorktreeRow }) =>
    (!branchTags.length || branchTags.includes((branchOf(found) ?? "").toLowerCase())) &&
    (!engineTags.length || engineTags.includes(s.engine ?? "claude")) &&
    (!statusTags.length || statusOk(s) || !!workers?.get(s.id)?.some(statusOk));
  projects?.forEach(add);
  for (const s of [...items].sort((a, b) => b.lastActivity - a.lastActivity)) {
    // An Assistant session belongs to the pinned Assistant group, never to a project.
    if (s.archived !== archived || s.assistant) continue;
    const cwd = projectCwd(s.cwd);
    const found = at.get(cwd) ?? (projects ? undefined : add(cwd));
    if (!found) continue;
    if (!inScope(found.g)) continue;
    if (!sessionOk(s, found)) continue;
    if (q && !has(s.title) && !has(projectName(found.g.cwd)) && !has(baseName(found.g.cwd)) && !has(found.row?.branch) && !sideNamed(found.g) && !workers?.get(s.id)?.some((w) => has(w.title) || has(w.workerName))) continue;
    (found.row ?? found.g).sessions.push(s);
  }
  const all = [...groups.values()];
  return (ctx ? mergeRepositories(all, ctx) : all).filter(inScope).flatMap((g) => {
    const named = !q || [g.cwd, ...(g.repo ? g.members : [])].some((c) => has(projectName(c)) || has(baseName(c)));
    // A merged group keeps the rows of the Side named by `@side=`.
    const own = g.repo && sideTags.length ? g.worktrees.filter((r) => sideOk(r.project ?? r.path)) : g.worktrees;
    // Empty rows show unless archived or a session-level tag narrows; while searching, only those the project name, branch or Side label matches.
    const rows = own.filter((r) => r.sessions.length || (!archived && !sessionTagged && (named || has(r.branch) || (!!r.side && has(ctx?.sideLabel?.(r.project ?? r.path))))));
    const count = g.sessions.length + rows.reduce((n, r) => n + r.sessions.length, 0);
    return count || (!archived && !sessionTagged && (named || rows.length) && (!g.repo || !sideTags.length || own.length)) ? [{ ...g, worktrees: rows }] : [];
  });
}

/**
 * Workers (coordinatorId) of a coordinator listed in the same view (archived flag) by coordinator ID, by name; every other session
 * in `top`. A worker of a worker (depth 2 and more) is listed under the root coordinator in the list, named `parent › child`.
 */
export function nestWorkers(items: SessionListItem[], archived: boolean, shown?: (s: SessionListItem) => boolean) {
  const byId = new Map(items.filter((s) => s.archived === archived).map((s) => [s.id, s]));
  // `shown` (a Workspace): a worker stays in its own project when no coordinator above it shows.
  const visible = (s: SessionListItem | undefined, depth = 0): boolean => !!s && (shown!(s) || (depth < 20 && visible(byId.get(s.coordinatorId ?? ""), depth + 1)));
  const nested = (s: SessionListItem) => !!s.coordinatorId && byId.has(s.coordinatorId) && (!shown || visible(byId.get(s.coordinatorId)));
  const top: SessionListItem[] = [];
  const workers = new Map<string, SessionListItem[]>();
  /** The name chain of each nested row, to sort by segment: a child stays right under its parent. */
  const chains = new Map<SessionListItem, string[]>();
  for (const s of items) {
    if (s.archived !== archived || !nested(s)) {
      top.push(s);
      continue;
    }
    // Up to the nearest ancestor that is not nested itself (the one shown in the list); a cycle guard ends the walk.
    const chain = [s.workerName ?? s.title];
    let root = byId.get(s.coordinatorId!)!;
    for (let i = 0; i < 20 && nested(root); i++) {
      chain.unshift(root.workerName ?? root.title);
      root = byId.get(root.coordinatorId!)!;
    }
    const row = chain.length > 1 ? { ...s, workerName: chain.join(" › ") } : s;
    chains.set(row, chain);
    workers.set(root.id, [...(workers.get(root.id) ?? []), row]);
  }
  // Segment by segment; a prefix (the parent) first.
  const bySegments = (a: SessionListItem, b: SessionListItem) => {
    const x = chains.get(a)!;
    const y = chains.get(b)!;
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const d = x[i]!.localeCompare(y[i]!);
      if (d) return d;
    }
    return x.length - y.length;
  };
  for (const l of workers.values()) l.sort(bySegments);
  return { top, workers };
}

/** Main checkout first, then by branch (directory when detached without one). */
export const byRow = (a: Worktree, b: Worktree) => Number(b.main) - Number(a.main) || (a.branch ?? a.path).localeCompare(b.branch ?? b.path);

/** "/p/x/" and "/p/x" are one project (as in the daemon). */
export const projectCwd = (cwd: string) => cwd.replace(/(.)\/+$/, "$1");
export const inProject = (cwd: string) => (s: SessionListItem) => projectCwd(s.cwd) === cwd;

/** `list` with one session's fields replaced: an action shows at once, before the daemon's list refetch. */
export function patchSession(list: SessionListItem[], id: string, patch: Partial<SessionListItem>) {
  return list.map((s) => (s.id === id ? { ...s, ...patch } : s));
}

/** Sessions a group or worktree row lists first; "Load more" adds `MORE`. */
export const SHOWN = 5;
export const MORE = 10;

/** The `limit` newest sessions, plus any for which `always` holds (active, running, needs input); `hidden`: the first one cut off, else undefined. */
export function limitSessions(sessions: SessionListItem[], limit: number, always: (s: SessionListItem) => boolean) {
  const shown = sessions.filter((s, i) => i < limit || always(s));
  return { shown, hidden: sessions.length > shown.length ? sessions.find((s) => !shown.includes(s)) : undefined };
}

/** Newest-first sessions split by calendar day of last activity, as OpenCode's Home list: Today, Yesterday, Older (Recent sessions when alone); empty days dropped. */
export function byDay(sessions: SessionListItem[], now = Date.now()) {
  const day = (ms: number) => new Date(ms).toDateString();
  const today = day(now);
  const yesterday = day(new Date(now).setDate(new Date(now).getDate() - 1));
  const groups: Record<"today" | "yesterday" | "older", SessionListItem[]> = { today: [], yesterday: [], older: [] };
  for (const s of sessions) {
    const d = day(s.lastActivity);
    groups[d === today ? "today" : d === yesterday ? "yesterday" : "older"].push(s);
  }
  const lone = !groups.today.length && !groups.yesterday.length;
  return (Object.entries(groups) as [keyof typeof groups, SessionListItem[]][])
    .filter(([, list]) => list.length)
    .map(([day, list]) => ({ title: t(lone ? "sidebar.day.recent" : `sidebar.day.${day}`), sessions: list }));
}

export function timeAgo(ms: number, now = Date.now()) {
  const m = Math.floor((now - ms) / 60_000);
  if (m < 1) return t("common.time.now");
  if (m < 60) return t("common.time.minutes", { n: m });
  if (m < 1440) return t("common.time.hours", { n: Math.floor(m / 60) });
  return t("common.time.days", { n: Math.floor(m / 1440) });
}

const KEY = "claude-ui.collapsed";

/** Working directories whose sidebar group is collapsed in this browser. */
export function loadCollapsed(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((c): c is string => typeof c === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveCollapsed(cwds: Set<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...cwds]));
  } catch {
    // Storage blocked: collapsing still works for this page.
  }
}

const WORKERS_KEY = "claude-ui.expandedWorkers";

/** Worker group keys (`workerKey`) the user expanded in this browser: worker groups start collapsed. */
export function loadExpandedWorkers(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(WORKERS_KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((c): c is string => typeof c === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveExpandedWorkers(keys: Set<string>) {
  try {
    localStorage.setItem(WORKERS_KEY, JSON.stringify([...keys]));
  } catch {
    // Storage blocked: expanding still works for this page.
  }
}

/** Whether `key` is a worker group key (expanded set) and not a project or worktree key (collapsed set). */
export const isWorkerKey = (key: string) => /^(archived:)?coordinator:/.test(key);

/** A worktree row's collapse key: not its path alone, which is also the project's key for the main checkout. */
export const rowKey = (path: string) => `worktree:${path}`;
/** The collapse key of the workers of coordinator `id` in the normal or the archived view. */
export const workerKey = (id: string, archived: boolean) => `${archived ? "archived:" : ""}coordinator:${id}`;

/** Every collapse key of the view: project groups, worktree rows, worker groups (Collapse all). */
export function collapseKeys(groups: SessionGroup[], workers: Map<string, SessionListItem[]>, archived: boolean) {
  return [...groups.flatMap((g) => [groupKey(g), ...g.worktrees.map((r) => rowKey(r.path))]), ...[...workers.keys()].map((id) => workerKey(id, archived))];
}

/** The collapse keys that hide session `id` (its group, worktree row, coordinator's worker group); undefined when the groups do not list it. */
export function revealKeys(id: string, groups: SessionGroup[], workers: Map<string, SessionListItem[]>, archived: boolean) {
  const coordinator = [...workers].find(([, ws]) => ws.some((w) => w.id === id))?.[0];
  const top = coordinator ?? id;
  for (const g of groups) {
    if (g.sessions.some((s) => s.id === top)) return [groupKey(g), ...(coordinator ? [workerKey(coordinator, archived)] : [])];
    const r = g.worktrees.find((r) => r.sessions.some((s) => s.id === top));
    if (r) return [groupKey(g), rowKey(r.path), ...(coordinator ? [workerKey(coordinator, archived)] : [])];
  }
}

export type SidebarSort = "recent" | "name";
/** `recent` keeps the daemon's order; `name`: A to Z by project name (stable). */
export const sortGroups = (groups: SessionGroup[], sort: SidebarSort) =>
  sort === "name" ? [...groups].sort((a, b) => projectName(a.cwd).localeCompare(projectName(b.cwd), undefined, { sensitivity: "base" })) : groups;

/** Workers that `keep` holds for; a coordinator with none drops out. */
export function attentionWorkers(workers: Map<string, SessionListItem[]>, keep: (s: SessionListItem) => boolean) {
  const out = new Map<string, SessionListItem[]>();
  for (const [id, ws] of workers) if (ws.some(keep)) out.set(id, ws.filter(keep));
  return out;
}

/** "Needs attention": the session is open, running, waiting for input, or finished (idle or error) since it was last seen (`unread`). */
export function needsAttention(s: SessionListItem, o: { activeId: string | undefined; state: (s: SessionListItem) => SessionState; unread: ReadonlySet<string> }): boolean {
  const st = o.state(s);
  return s.id === o.activeId || st === "running" || st === "needs_input" || o.unread.has(s.id);
}

/**
 * "Needs attention": groups with only the sessions `keep` holds for (see needsAttention), or whose workers it holds for. Every project
 * stays listed (an empty one reads "No sessions need attention"); a worktree row with none is dropped. `hidden` counts what each keeps
 * out (workers included), `hiddenTotal` is the sum.
 */
export function attentionOnly(groups: SessionGroup[], workers: Map<string, SessionListItem[]>, keep: (s: SessionListItem) => boolean): { groups: SessionGroup[]; hiddenTotal: number } {
  const kept = (s: SessionListItem) => keep(s) || !!workers.get(s.id)?.some(keep);
  // Hidden sessions of a list: those not kept, with all their workers, and the hidden workers of a kept coordinator.
  const hiddenOf = (l: SessionListItem[]) => l.reduce((n, s) => n + (kept(s) ? (workers.get(s.id) ?? []).filter((w) => !keep(w)).length : 1 + (workers.get(s.id)?.length ?? 0)), 0);
  let hiddenTotal = 0;
  const out: SessionGroup[] = [];
  for (const g of groups) {
    const rows = g.worktrees.map((r) => ({ ...r, sessions: r.sessions.filter(kept), hidden: hiddenOf(r.sessions) })).filter((r) => r.sessions.length);
    const sessions = g.sessions.filter(kept);
    const hidden = hiddenOf(g.sessions) + g.worktrees.reduce((n, r) => n + hiddenOf(r.sessions), 0);
    hiddenTotal += hidden;
    out.push({ ...g, sessions, worktrees: rows, hidden });
  }
  return { groups: out, hiddenTotal };
}

/**
 * Classic layout: one list per project, the sessions of the main checkout and of every worktree merged newest first (as the flat order),
 * no worktree rows; `branch` names the branch of each session that sits in a linked worktree, and in a merged group (`repo`) also the
 * clone folder, joined by " · ". `side`: in a merged group, the project cwd of a session not on this machine (the row shows its Side badge).
 */
export function classicGroup(g: SessionGroup): { group: SessionGroup; branch: Map<string, string>; side: Map<string, string> } {
  const branch = new Map<string, string>();
  const side = new Map<string, string>();
  for (const r of g.worktrees) {
    const parts = [!r.main && (r.branch ?? r.path.split("/").filter(Boolean).pop() ?? r.path), g.repo && r.clone].filter(Boolean);
    for (const s of r.sessions) {
      if (parts.length) branch.set(s.id, parts.join(" · "));
      if (g.repo && r.side !== LOCAL_SIDE) side.set(s.id, r.project ?? r.path);
    }
  }
  const sessions = [...g.sessions, ...g.worktrees.flatMap((r) => r.sessions)].sort((a, b) => b.lastActivity - a.lastActivity);
  return { group: { ...g, sessions, worktrees: [] }, branch, side };
}

/** Sidebar view settings, per browser (docs/spec.md "Layout"). */
export type SidebarLayout = "default" | "classic";
/** `merge`: the projects of one repository on several Sides or clones are one group (mergeRepositories). */
export type SidebarView = { alwaysSelect: boolean; dayHeaders: boolean; layout: SidebarLayout; merge: boolean; needsAttention: boolean; sort: SidebarSort };
const VIEW_KEY = "claude-ui.sidebarView";
/** Fired on `window` by saveSidebarView. */
export const VIEW_EVENT = "claude-ui:sidebar-view";
const VIEW_DEFAULT: SidebarView = { alwaysSelect: false, dayHeaders: true, layout: "default", merge: true, needsAttention: false, sort: "recent" };

export function loadSidebarView(): SidebarView {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "{}") as Record<string, unknown>;
    const bool = (k: "alwaysSelect" | "dayHeaders" | "merge" | "needsAttention") => (typeof v[k] === "boolean" ? (v[k] as boolean) : VIEW_DEFAULT[k]);
    // `onlyActive` is the former name of needsAttention: a stored one still counts.
    const needsAttention = typeof v.needsAttention === "boolean" ? v.needsAttention : typeof v.onlyActive === "boolean" ? v.onlyActive : false;
    return { alwaysSelect: bool("alwaysSelect"), dayHeaders: bool("dayHeaders"), layout: v.layout === "classic" ? "classic" : "default", merge: bool("merge"), needsAttention, sort: v.sort === "name" ? "name" : "recent" };
  } catch {
    return VIEW_DEFAULT;
  }
}

export function saveSidebarView(view: SidebarView) {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
    // The sidebar and the Settings dialog both write it: the mounted list follows.
    window.dispatchEvent(new Event(VIEW_EVENT));
  } catch {
    // Storage blocked: the settings still apply to this page.
  }
}

/** The daemon's placeholder titles ("New session", "Untitled") in the app language; any other title as is. */
/** GH-725: a session continued from another Side has its first prompt (marker line + handoff) as title until one is made: the marker is dropped. */
const CONTINUED_TITLE = /^\[claude-ui continued\] source=\S+ side=\S*\s*/;
export const displayTitle = (raw: string) =>
  raw === "Untitled" ? t("app.palette.untitled") : raw === "New session" ? t("app.main.newSession") : CONTINUED_TITLE.test(raw) ? t("app.continue.titled", { text: raw.replace(CONTINUED_TITLE, "").replace(/^#+\s*/, "") }) : raw;
