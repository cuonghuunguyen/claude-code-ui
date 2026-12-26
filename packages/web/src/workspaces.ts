// Workspaces (CONTEXT.md): a named subset of the Projects, and which one a browser window shows.
import type { Workspace, Worktree } from "@claude-ui/protocol";
import { projectCwd, projectOf, repoOf } from "./sessions.ts";

export const ALL = "all";
type Worktrees = Record<string, Worktree[]>;

/** A worktree belongs with its repository's project; repositories are compared by main worktree path, so two clones stay apart. */
const rootOf = (cwd: string, worktrees: Worktrees) => repoOf(projectOf(projectCwd(cwd), worktrees), worktrees);

export function memberOf(w: Workspace, cwd: string, worktrees: Worktrees = {}) {
  const root = rootOf(cwd, worktrees);
  return w.projects.some((p) => rootOf(p, worktrees) === root);
}

/** The listed projects of `w`; All (undefined) is the same array. */
export const projectsOf = (w: Workspace | undefined, projects: string[], worktrees: Worktrees = {}) => (w ? projects.filter((p) => memberOf(w, p, worktrees)) : projects);

/** Where something in `cwds` opens: All and a workspace that has one stay; else the first in list order that has one; else All. */
export function workspaceFor(list: Workspace[], current: string, cwds: string[], worktrees: Worktrees = {}): string {
  if (current === ALL) return ALL;
  const has = (w: Workspace) => cwds.some((c) => memberOf(w, c, worktrees));
  const here = list.find((w) => w.id === current);
  return here && has(here) ? current : (list.find(has)?.id ?? ALL);
}

/** `list` with `cwd` in workspace `id`; the same list when nothing changes. A worktree is stored as its repository's listed project: its folder may go. */
export function joined(list: Workspace[], id: string, cwd: string, projects: string[] = [], worktrees: Worktrees = {}) {
  const w = list.find((x) => x.id === id);
  const root = rootOf(cwd, worktrees);
  if (projects.includes(root)) cwd = root;
  if (!w || w.projects.includes(cwd)) return list;
  return list.map((x) => (x === w ? { ...w, projects: [...w.projects, cwd] } : x));
}

const KEY = "claude-ui.workspace";
const CACHE = "claude-ui.workspaces";

/** Per window (sessionStorage); a new window starts in the last chosen one. */
export function loadCurrent() {
  try {
    return sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY) ?? ALL;
  } catch {
    return ALL;
  }
}
export function saveCurrent(id: string) {
  try {
    sessionStorage.setItem(KEY, id);
    localStorage.setItem(KEY, id);
  } catch {
    // Storage is off: the choice lasts as long as the page.
  }
}

/** The list of the last visit: the switcher and the filter show before settings.get answers. */
export function loadCached(): Workspace[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(CACHE) ?? "[]");
    return Array.isArray(list) ? (list as Workspace[]) : [];
  } catch {
    return [];
  }
}
export function saveCached(list: Workspace[]) {
  try {
    localStorage.setItem(CACHE, JSON.stringify(list));
  } catch {
    // Storage is full or off.
  }
}
