// @module-tag user-visible
import { describe, expect, it } from "vitest";
import type { Workspace, Worktree } from "@claude-ui/protocol";
import { saveCheck } from "./workspace-check.ts";
import { ALL, joined, memberOf, projectsOf, workspaceFor } from "./workspaces.ts";

const ws = (id: string, projects: string[], name = id): Workspace => ({ id, name, projects });
const wt = (path: string, main: boolean) => ({ path, main, branch: "b" }) as Worktree;
const worktrees = { "/work/app": [wt("/work/app", true), wt("/work/app/.claude/worktrees/x", false)] };

describe("workspaces", () => {
  it("a worktree belongs to the workspaces of its repository's project; two clones stay apart", () => {
    const list = [wt("/work/app-clone", true)];
    expect(memberOf(ws("a", ["/work/app"]), "/work/app/.claude/worktrees/x", worktrees)).toBe(true);
    expect(memberOf(ws("a", ["/work/app"]), "/work/app/", worktrees)).toBe(true);
    expect(memberOf(ws("a", ["/work/app"]), "/work/app-clone", { ...worktrees, "/work/app-clone": list })).toBe(false);
  });

  it("All returns the same project array; a workspace keeps only its members", () => {
    const projects = ["/work/app", "/work/api"];
    expect(projectsOf(undefined, projects, {})).toBe(projects);
    expect(projectsOf(ws("a", ["/work/api", "/work/gone"]), projects, {})).toEqual(["/work/api"]);
  });

  it("an outside open goes to the open workspace first, then the first in list order, then All", () => {
    const list = [ws("a", ["/work/api"]), ws("b", ["/work/api", "/work/docs"])];
    expect(workspaceFor(list, "b", ["/work/api"], {})).toBe("b");
    expect(workspaceFor(list, "a", ["/work/docs"], {})).toBe("b");
    expect(workspaceFor(list, "a", ["/work/other"], {})).toBe(ALL);
    expect(workspaceFor(list, ALL, ["/work/api"], {})).toBe(ALL);
  });

  it("joined adds a project once; saveCheck refuses an empty and a taken name", () => {
    const list = [ws("a", ["/work/api"], "Backend")];
    expect(joined(list, "a", "/work/api")).toBe(list);
    expect(joined(list, "a", "/work/docs")[0]!.projects).toEqual(["/work/api", "/work/docs"]);
    expect(saveCheck(list, { name: "  " })).toBe("name");
    expect(saveCheck(list, { name: " backend " })).toBe("duplicate");
    expect(saveCheck(list, { id: "a", name: "BACKEND" })).toBeUndefined();
  });

  it("a project added as a worktree is stored as its listed repository, so it stays after the worktree is deleted", { tags: ["regression"] }, () => {
    const list = [ws("a", [])];
    const next = joined(list, "a", "/work/app/.claude/worktrees/x", ["/work/app"], worktrees)[0]!;
    expect(next.projects).toEqual(["/work/app"]);
    expect(memberOf(next, "/work/app", {})).toBe(true);
  });
});
