// Whether the Assistant has access to a Project (docs/spec.md "Assistant: access"): two levels. A Project has access only when its
// `assistantAccess` override is `full` (the user switched it, or approved a `request_access` card); every other Project has none.
import { LOCAL_SIDE, type ProjectOverrides } from "@claude-ui/protocol";
import { ToolError } from "../daemon-mcp.ts";
import { projectFolderOf } from "../project-overrides.ts";
import type { AssistantDeps } from "./deps.ts";

export type AccessLevel = "full" | "none";

export function createAccess(deps: Pick<AssistantDeps, "allowed" | "sideOf" | "real" | "appSettings">) {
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

  /** The level for `cwd` (a Project or one of its worktrees): none unless the Project's stored override says full. */
  const levelOf = (cwd: string): AccessLevel => (deps.sideOf(cwd) || !deps.allowed(cwd) ? "none" : entryOf(cwd).o.assistantAccess === "full" ? "full" : "none");
  /** Throws a ToolError naming request_access unless the Assistant has access to `cwd`. */
  const need = (cwd: string, project = cwd) => {
    if (levelOf(cwd) !== "full") throw new ToolError(`No access to ${project}: call request_access and wait for the user's answer.`);
  };
  return { levelOf, need, entryOf };
}
export type Access = ReturnType<typeof createAccess>;
