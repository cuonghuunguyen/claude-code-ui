// The local Projects an Assistant tool may name, and the access of a folder among them.
import { existsSync, statSync } from "node:fs";
import { basename, sep } from "node:path";
import { ToolError } from "../daemon-mcp.ts";
import type { Access } from "./access.ts";
import type { AssistantDeps } from "./deps.ts";

export const UNKNOWN = "unknown project or session";
type Proj = { name: string; path: string; worktrees: { name: string; path: string }[] };

export function localProjects(deps: AssistantDeps, access: Access) {
  const norm = (p: string) => (deps.real(p) ?? p).replace(/[\\/]+$/, "");
  const within = (dir: string, p: string) => p === dir || p.startsWith(dir + sep) || p.startsWith(`${dir}/`);
  const abs = (p: string) => p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p);

  /** Every Project of this daemon with its linked worktrees, ones without access too: a session of a no-access Project nested in one with access must match its own Project (`need` then refuses), not the parent. */
  async function projectsOf(): Promise<Proj[]> {
    const list = await deps.sessions.list();
    return list.projects
      .map((path) => ({
        name: basename(path),
        path: norm(path),
        worktrees: (list.worktrees?.[path] ?? []).filter((w) => !w.main && !w.outsideRoots && !w.removing).map((w) => ({ name: basename(w.path), path: norm(w.path) })),
      }));
  }
  /** The folder access is asked about for `cwd` (linked worktree, else Project: the longest match) and its Project's name. */
  function scopeOf(projects: Proj[], cwd: string) {
    const c = norm(cwd);
    let best: { dir: string; project: Proj } | undefined;
    for (const project of projects) {
      for (const w of project.worktrees) if (within(w.path, c) && (!best || w.path.length > best.dir.length)) best = { dir: w.path, project };
      if (within(project.path, c) && (!best || project.path.length > best.dir.length)) best = { dir: project.path, project };
    }
    return best;
  }
  /** A folder with access for `cwd`: throws unknown (outside every Project) or the request_access hint (no access). */
  async function fullScope(cwd: string) {
    const scope = scopeOf(await projectsOf(), cwd);
    if (!scope) throw new ToolError(UNKNOWN);
    access.need(scope.dir, scope.project.name);
    return scope;
  }
  /** The folder a session_start names: exactly one of project (name or path), worktree (name or path), cwd. */
  async function startDir(a: { project?: string; worktree?: string; cwd?: string }) {
    const given = [a.project, a.worktree, a.cwd].filter((x) => x !== undefined).length;
    if (given !== 1) throw new ToolError("Give exactly one of project, worktree or cwd.");
    const projects = await projectsOf();
    let dir: string;
    if (a.cwd !== undefined) dir = a.cwd;
    else if (a.worktree !== undefined) {
      const hits = abs(a.worktree) ? [] : projects.flatMap((p) => p.worktrees.filter((w) => w.name === a.worktree).map((w) => w.path));
      if (hits.length > 1) throw new ToolError(`Several worktrees are named ${a.worktree}: give the path.`);
      dir = hits[0] ?? (abs(a.worktree) ? a.worktree : "");
    } else {
      const named = abs(a.project!) ? [] : projects.filter((p) => p.name === a.project);
      if (named.length > 1) throw new ToolError(`Several projects are named ${a.project}: give the path (${named.map((p) => p.path).join(", ")})`);
      dir = named[0]?.path ?? (abs(a.project!) ? a.project! : "");
    }
    if (!dir) throw new ToolError(UNKNOWN);
    const scope = scopeOf(projects, dir);
    if (!scope) throw new ToolError(UNKNOWN);
    access.need(scope.dir, scope.project.name);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new ToolError(`Not a folder on this computer: ${dir}`);
    // A session runs in its folder and the app lists that folder as a Project of its own, without access: only a Project or a linked worktree is a start folder.
    if (norm(dir) !== scope.dir) throw new ToolError(`Start in the project or one of its worktrees (${scope.dir}): a session in a subfolder would become a project of its own without your access.`);
    return { cwd: norm(dir), project: scope.project.name };
  }
  return { projectsOf, scopeOf, fullScope, startDir };
}
