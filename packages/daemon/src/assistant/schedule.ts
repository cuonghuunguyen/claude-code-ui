// Assistant tools of the Scheduled tasks (docs/spec.md "Assistant: scheduled tasks"): only tasks of Projects with access, never a mode above the Assistant's own.
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { createScheduleTools } from "../schedule-tools.ts";
import { localProjects } from "./local-projects.ts";
import { runSettings } from "./run-settings.ts";
import type { AssistantToolSet } from "./tools.ts";

export const scheduleTools: AssistantToolSet = (deps, access) => {
  const { projectsOf, scopeOf, startDir } = localProjects(deps, access);
  const { resolve } = runSettings(deps);
  return createScheduleTools(deps, {
    /** A folder that is gone: only when it was a Project with access of its own. */
    async tasks() {
      const projects = await projectsOf();
      return deps
        .scheduler()
        .list()
        .tasks.flatMap((task) => {
          const scope = scopeOf(projects, task.cwd);
          const seen = existsSync(task.cwd) ? !!scope && access.levelOf(scope.dir) === "full" : access.storedHasAccess(task.cwd);
          return seen ? [{ task, project: scope?.project.name ?? basename(task.cwd), dirs: scope ? [scope.dir, scope.project.path] : [task.cwd] }] : [];
        });
    },
    folder: (_ctx, project) => startDir({ project }),
    resolve,
    engine: () => "claude",
    words: {
      list: "The Scheduled tasks of the projects you have access to (`project`: only that one), with the present time and time zone. Read one task with schedule_read.",
      createWhere: "`project` (name or path of a project, or the path of a linked worktree; this computer only)",
      mode: "absent = your own mode; never bypass",
      engine: "claude (default), opencode or codex",
    },
  });
};
