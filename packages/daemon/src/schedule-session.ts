// The Scheduled task tools of a normal session (docs/spec.md "Scheduled tasks from any session"): only tasks of its own Project, never a mode above its own,
// a card for every change. The Assistant's are in assistant/schedule.ts; both come from schedule-tools.ts.
import { statSync } from "node:fs";
import { basename, isAbsolute } from "node:path";
import type { Engine, PermissionMode } from "@claude-ui/protocol";
import type { AssistantDeps } from "./assistant/deps.ts";
import { runSettings } from "./assistant/run-settings.ts";
import { skillText } from "./builtin-plugins.ts";
import { stricterOf } from "./codex-modes.ts";
import { ToolError, type DaemonToolCtx, type DaemonToolGroup } from "./daemon-mcp.ts";
import { addedProjectOf, projectFolderOf } from "./project-overrides.ts";
import type { ScheduleLineage } from "./schedule-lineage.ts";
import { createScheduleTools, localHost, type ScheduleScope, type ScheduleToolDeps } from "./schedule-tools.ts";

const INSTRUCTIONS = `Scheduled tasks (schedules_list, schedule_read, schedule_create, schedule_update, schedule_pause, schedule_run, schedule_delete): saved prompts that claude-ui runs in a new session at their times, also after this session ends.
When the user wants work to repeat or to start later ("every weekday at 9 ..."), use schedule_create, not CronCreate (gone with this session) and not the cloud /schedule skill (only when the user asks for the cloud). CronCreate and /loop are for work that belongs to this conversation only.
Load the scheduled-tasks skill before you create or change a task.`;
const ON_A_SIDE = "Scheduled tasks on a Side are not supported. Tell the user to create the task in a project on the computer that runs claude-ui.";
const BARRED = "A session that a schedule started cannot change scheduled tasks. Tell the user in your last message what you wanted to change.";
const IN_TURN = "This turn was started by a schedule: scheduled tasks cannot be changed in it. Tell the user in your last message what you wanted to change.";
const OTHER_PROJECT = "Only this project: its main checkout or the path of one of its worktrees.";

export type SessionScheduleDeps = ScheduleToolDeps & Pick<AssistantDeps, "projects" | "real" | "allowed">;

export function createSessionScheduleGroups(deps: SessionScheduleDeps, o: { lineage: Pick<ScheduleLineage, "barred" | "inTurn">; onSide(id: string): boolean; isAssistant(id: string): boolean; pluginDir: string | undefined }): DaemonToolGroup[] {
  const canon = (p: string) => (deps.real(p) ?? p).replace(/(?<=.)[\\/]+$/, "");
  /** The main checkout of the nearest added Project of `cwd`; its linked worktrees have the same. */
  const rootOf = (cwd: string) => canon(projectFolderOf(addedProjectOf(cwd, deps.projects.list([]), canon)));
  const info = (id: string) => deps.sessions.get(id)?.info();
  const ownMode = (id: string): PermissionMode => {
    const i = info(id);
    return i?.agent === "plan" ? "plan" : (i?.permissionMode ?? "default");
  };
  const base = runSettings(deps, ownMode);

  const host = localHost(deps, (from, a) => {
    const own = ownMode(from);
    // A tie keeps the asked mode.
    const mode = a.mode === undefined ? undefined : stricterOf(a.mode, own);
    // "own" goes on as unset: then the rules of a worker hold (bypass runs as auto, OpenCode's config stays OpenCode's).
    const r = base.resolve(from, { ...a, mode: mode === own ? undefined : mode });
    return mode === a.mode ? r : { ...r, note: `${a.mode} is above this session's own mode: the task runs in ${r.mode}` };
  });

  const scope: ScheduleScope = {
    ownProject: true,
    alwaysAsk: true,
    async tasks({ cwd }) {
      const root = rootOf(cwd);
      return deps
        .scheduler()
        .list()
        .tasks.flatMap((task) => {
          // A stored folder that is now a link does not take the place of what it points at.
          const real = deps.real(task.cwd);
          if ((real !== undefined && real !== task.cwd) || rootOf(task.cwd) !== root) return [];
          return [{ task, project: basename(root), dirs: [task.cwd], host: async () => host }];
        });
    },
    async folder({ cwd }, project) {
      const root = rootOf(cwd);
      let dir = root;
      if (project !== undefined && project !== basename(root)) {
        dir = isAbsolute(project) ? canon(project) : "";
        if (!dir || (dir !== root && canon(projectFolderOf(dir)) !== root)) throw new ToolError(OTHER_PROJECT);
      }
      if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new ToolError(`Not a folder on this computer: ${dir}`);
      if (!deps.allowed(dir)) throw new ToolError(`${dir} is outside the folders this daemon may use. \`project\` may be the path of a worktree of this project that is inside them.`);
      return { cwd: dir, project: basename(root), host };
    },
    engine: ({ sessionId }) => (info(sessionId)?.engine ?? "claude") as Engine,
    refuse({ sessionId }: Pick<DaemonToolCtx, "sessionId">, changing) {
      if (o.onSide(sessionId)) return ON_A_SIDE;
      if (!changing) return undefined;
      if (o.lineage.barred(sessionId)) return BARRED;
      return o.lineage.inTurn(sessionId) ? IN_TURN : undefined;
    },
    words: {
      list: "The Scheduled tasks of this project, with the present time and time zone. Read one task with schedule_read.",
      createWhere: "this project (`project`: path of a worktree of this project; absent = the main checkout; this computer only)",
      mode: "absent = this session's mode; a higher one is lowered; never bypass",
      engine: "claude, opencode or codex (absent = this session's)",
    },
  };

  const tools = createScheduleTools(deps, scope);
  // `undefined` and "": Codex's tool definitions, made before there is a session.
  const enabled = (id?: string) => !id || (!o.isAssistant(id) && !o.lineage.barred(id));
  const group = { enabled, tools, timeoutMs: 60_000 };
  const skill = skillText(o.pluginDir, "scheduled-tasks");
  return [
    { ...group, id: "schedule", engines: ["claude"], instructions: INSTRUCTIONS },
    // No plugins there: the skill itself is the instructions.
    { ...group, id: "schedule-text", engines: ["opencode", "codex"], instructions: skill ? `${skill.description}\n\n${skill.body}` : INSTRUCTIONS },
  ];
}
