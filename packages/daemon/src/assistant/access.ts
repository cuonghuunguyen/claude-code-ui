// Whether the Assistant has access to a Project (docs/spec.md "Assistant: access"): two levels. A Project has access only when its
// `assistantAccess` override is `full` (the user switched it, or approved a `request_access` card); every other Project has none.
// A Project of a Side (WSL, Docker, SSH) is stored on the Hub under that Side's id (`sideLevelOf`); never on the Side itself.
import { dirname } from "node:path";
import { LOCAL_SIDE, type ProjectOverrides } from "@claude-ui/protocol";
import { ToolError } from "../daemon-mcp.ts";
import { projectFolderOf } from "../project-overrides.ts";
import type { AssistantDeps } from "./deps.ts";

export type AccessLevel = "full" | "none";

export function createAccess(deps: Pick<AssistantDeps, "allowed" | "sideOf" | "real" | "appSettings" | "projects">) {
  type Entries = Record<string, ProjectOverrides>;
  const entries = (): Entries => {
    const m = deps.appSettings.get().projects.overrides;
    return Object.hasOwn(m, LOCAL_SIDE) ? m[LOCAL_SIDE]! : {};
  };
  const canon = (p: string) => (deps.real(p) ?? p).replace(/[\\/]+$/, "");
  // Settings store a Project under the path it was added with (a symlink stays a symlink); tools ask with the resolved path.
  const keyOf = (folder: string): string | undefined => {
    const m = entries();
    if (Object.hasOwn(m, folder)) return folder;
    const want = canon(folder);
    return Object.keys(m).find((k) => canon(k) === want);
  };
  /** The stored entry of the Project of `cwd` (its own, else its main checkout's when it is a linked worktree) and the key it is stored under. */
  const entryOf = (cwd: string): { key?: string; o: ProjectOverrides } => {
    for (const folder of new Set([cwd, projectFolderOf(cwd), projectFolderOf(canon(cwd))])) {
      const key = keyOf(folder);
      if (key !== undefined) return { key, o: entries()[key]! };
    }
    return { o: {} };
  };

  /** The Project a folder belongs to: walking up from it, the first folder that is an added Project or a linked worktree (then its main checkout); the folder itself when none is. A nested Project stops the walk, so it never takes its parent's access. */
  const projectOf = (cwd: string): string => {
    const listed = new Map(deps.projects.list([]).map((p) => [canon(p), p] as const));
    let dir = canon(cwd);
    for (let i = 0; i < 64; i++) {
      const hit = listed.get(dir);
      if (hit !== undefined) return hit;
      const main = projectFolderOf(dir);
      if (main !== dir) return listed.get(canon(main)) ?? main;
      const up = dirname(dir);
      if (up === dir) break;
      dir = up;
    }
    return cwd;
  };

  /** The level for `cwd` (a Project, one of its worktrees or a folder inside them): none unless the stored override of its Project says full. A nested Project is its own: it never takes its parent's access. */
  const levelOf = (cwd: string): AccessLevel => (deps.sideOf(cwd) || !deps.allowed(cwd) ? "none" : entryOf(projectOf(cwd)).o.assistantAccess === "full" ? "full" : "none");
  /** Throws a ToolError naming request_access unless the Assistant has access to `cwd`. */
  const need = (cwd: string, project = cwd) => {
    if (levelOf(cwd) !== "full") throw new ToolError(`No access to ${project}: call request_access and wait for the user's answer.`);
  };
  const sideEntries = (sideId: string): Entries => {
    const m = deps.appSettings.get().projects.overrides;
    return Object.hasOwn(m, sideId) ? m[sideId]! : {};
  };
  const trim = (p: string) => (p.length > 1 ? p.replace(/[\\/]+$/, "") : p);
  /** The stored entry of a Side's Project (exact path, no trailing slash) and the key it is stored under. */
  const sideEntryOf = (sideId: string, path: string): { key?: string; o: ProjectOverrides } => {
    const m = sideEntries(sideId);
    const key = Object.keys(m).find((k) => trim(k) === trim(path));
    return key === undefined ? { o: {} } : { key, o: m[key]! };
  };
  /** The level of a Project on Side `sideId` at `path`: this computer's rules for LOCAL_SIDE, else full only when the Hub's entry for that Side says so. */
  const sideLevelOf = (sideId: string, path: string): AccessLevel => (sideId === LOCAL_SIDE ? levelOf(path) : sideEntryOf(sideId, path).o.assistantAccess === "full" ? "full" : "none");
  return { levelOf, need, entryOf, sideLevelOf, sideEntryOf };
}
export type Access = ReturnType<typeof createAccess>;
