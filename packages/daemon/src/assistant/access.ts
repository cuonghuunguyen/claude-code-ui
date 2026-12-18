// What the Assistant may read of a Project (docs/spec.md "Assistant", Privacy). Until the access slice lands every Project of
// this daemon is Full and everything else None; the interface (levelOf, need) is final so every tool slice calls it now.
import { ToolError } from "../daemon-mcp.ts";
import type { AssistantDeps } from "./deps.ts";

export type AccessLevel = "full" | "status" | "none";

export function createAccess(deps: Pick<AssistantDeps, "allowed" | "sideOf">) {
  /** The level for `cwd` (a Project or one of its worktrees). */
  const levelOf = (cwd: string): AccessLevel => (deps.sideOf(cwd) || !deps.allowed(cwd) ? "none" : "full");
  /** Throws a ToolError unless `cwd` is at least `needed`: None looks unknown, Status asks for request_access. */
  const need = (cwd: string, needed: "status" | "full", project = cwd) => {
    const level = levelOf(cwd);
    if (level === "none") throw new ToolError("unknown project or session");
    if (level === "status" && needed === "full") throw new ToolError(`Assistant access of ${project} is Status only: call request_access`);
  };
  return { levelOf, need };
}
export type Access = ReturnType<typeof createAccess>;
