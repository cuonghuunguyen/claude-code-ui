// What the Assistant may read of a Project (docs/spec.md "Assistant: access"): the Project's `assistantAccess` override, else Full unless the
// Project runs on another Claude account than the Assistant (then Status). Every tool slice calls levelOf / need.
import { LOCAL_SIDE, type ProjectOverrides } from "@claude-ui/protocol";
import { ToolError } from "../daemon-mcp.ts";
import { projectFolderOf } from "../project-overrides.ts";
import type { AssistantDeps } from "./deps.ts";

export type AccessLevel = "full" | "status" | "none";
export const ACCESS_LEVELS: readonly AccessLevel[] = ["full", "status", "none"];
const RANK: Record<AccessLevel, number> = { none: 0, status: 1, full: 2 };

export function createAccess(deps: Pick<AssistantDeps, "allowed" | "sideOf" | "real" | "appSettings" | "assistantDir" | "accountKey">) {
  type Entries = Record<string, ProjectOverrides>;
  const entries = (): Entries => {
    const m = deps.appSettings.get().projects.overrides;
    return Object.hasOwn(m, LOCAL_SIDE) ? m[LOCAL_SIDE]! : {};
  };
  const canon = (p: string) => (deps.real(p) ?? p).replace(/[\\/]+$/, "");
  // Settings store a Project under the path it was added with (a symlink stays a symlink); tools ask with the resolved path. The stored keys, resolved once per settings map.
  const resolved = new WeakMap<Entries, Map<string, string>>();
  const keyOf = (folder: string): string | undefined => {
    const m = entries();
    if (Object.hasOwn(m, folder)) return folder;
    let by = resolved.get(m);
    if (!by) resolved.set(m, (by = new Map(Object.keys(m).map((k) => [canon(k), k] as const))));
    return by.get(canon(folder));
  };
  /** The stored entry of the Project of `cwd` (its own, else its main checkout's when it is a linked worktree) and the key it is stored under. */
  const entryOf = (cwd: string): { key?: string; o: ProjectOverrides } => {
    for (const folder of new Set([cwd, projectFolderOf(cwd), projectFolderOf(canon(cwd))])) {
      const key = keyOf(folder);
      if (key !== undefined) return { key, o: entries()[key]! };
    }
    return { o: {} };
  };
  const accountOf = (cwd: string) => deps.accountKey(entryOf(cwd).o.account ?? deps.appSettings.get().claude.account);

  /** The level for `cwd` (a Project or one of its worktrees). */
  const levelOf = (cwd: string): AccessLevel => {
    if (deps.sideOf(cwd) || !deps.allowed(cwd)) return "none";
    const set = entryOf(cwd).o.assistantAccess;
    if (set) return set;
    return accountOf(cwd) === accountOf(deps.assistantDir) ? "full" : "status";
  };
  /** Throws a ToolError unless `cwd` is at least `needed`: None looks unknown, Status asks for request_access. */
  const need = (cwd: string, needed: "status" | "full", project = cwd) => {
    const level = levelOf(cwd);
    if (level === "none") throw new ToolError("unknown project or session");
    if (level === "status" && needed === "full") throw new ToolError(`Assistant access of ${project} is Status only: call request_access`);
  };
  /** True when `level` already covers `wanted`. */
  const covers = (level: AccessLevel, wanted: AccessLevel) => RANK[level] >= RANK[wanted];
  return { levelOf, need, covers, entryOf };
}
export type Access = ReturnType<typeof createAccess>;
