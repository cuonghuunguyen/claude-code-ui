// Assistant tools of the Scheduled tasks (docs/spec.md "Assistant: scheduled tasks"): only tasks of Projects with access, never a mode above the Assistant's own.
// A task of a Project on a Side is kept by that Side: the access check is here, and the Side sees only allowed calls.
import { existsSync } from "node:fs";
import { basename, posix } from "node:path";
import { DEFAULT_ENGINE, LOCAL_SIDE, type ModelInfo, type ScheduledRun, type ScheduledTaskRow, type ScheduleHistoryResult, type SettingsResult } from "@claude-ui/protocol";
import { ToolError } from "../daemon-mcp.ts";
import { projectOverrides } from "../project-overrides.ts";
import { BARRED, createScheduleTools, localHost, type ScheduleHost, type ScheduleScope } from "../schedule-tools.ts";
import { localProjects, UNKNOWN } from "./local-projects.ts";
import { runSettings } from "./run-settings.ts";
import { noAccessOn, sideNotRunning, sideOwner, sideScopeOf, type SideProject, type SideRef } from "./side-scope.ts";
import type { AssistantToolSet } from "./tools.ts";

export const scheduleTools: AssistantToolSet = (deps, access) => {
  const { projectsOf, scopeOf, startDir } = localProjects(deps, access);
  const base = localHost(deps, runSettings(deps).resolve);
  const assistantDir = () => deps.real(deps.assistantDir) ?? deps.assistantDir;
  const local: ScheduleHost = {
    ...base,
    projectDefaults(cwd) {
      const d = base.projectDefaults(cwd);
      // As a run does (schedule-start.ts): the Assistant has no tools on Codex.
      return cwd === assistantDir() && d.engine === "codex" ? { engine: DEFAULT_ENGINE } : d;
    },
  };

  /** Why `ref` takes no task now; throws it. */
  function usable(ref: SideRef) {
    const no = deps.sideSchedules?.()?.refuse(ref.sideId);
    if (no) throw new ToolError(no.code === "side_not_ready" ? sideNotRunning(ref.side) : no.message);
  }

  /** The daemon of a Side as the keeper of a task in `cwd`. Its settings and models are read on `load`, so the checks are the Side's. */
  async function sideHost(ref: SideRef): Promise<ScheduleHost> {
    usable(ref);
    const sc = sideScopeOf(deps);
    const ask = <T>(msg: object) => sc.ask<T>(ref, { side: LOCAL_SIDE, ...msg });
    let read: { settings: SettingsResult["settings"]; run: ReturnType<typeof runSettings> } | undefined;
    const loaded = () => read!;
    return {
      side: ref.side,
      async load(cwd) {
        const [{ settings }, { models }, lists] = await Promise.all([ask<SettingsResult>({ type: "settings.get" }), ask<{ models: ModelInfo[] }>({ type: "models.list", engine: "claude", cwd }), sc.sideLists()]);
        const engines = lists.engines[ref.sideId];
        read = { settings, run: runSettings({ sessions: deps.sessions, models: () => models, catalogues: { byName: (e) => (engines?.includes(e) === false ? undefined : ({} as never)) } }) };
      },
      create: async (task) => (await ask<{ task: ScheduledTaskRow }>({ type: "schedule.create", task, author: "agent" })).task,
      update: async (taskId, patch) => (await ask<{ task: ScheduledTaskRow }>({ type: "schedule.update", taskId, patch, author: "agent" })).task,
      remove: (taskId) => ask<object>({ type: "schedule.delete", taskId }),
      runNow: async (taskId) => (await ask<{ run: ScheduledRun }>({ type: "schedule.run", taskId })).run,
      history: (taskId) => ask<ScheduleHistoryResult>({ type: "schedule.history", taskId }),
      projectDefaults(dir) {
        const { settings } = loaded();
        const o = projectOverrides(settings, dir);
        return { engine: o.engine ?? settings.sessions.engine ?? DEFAULT_ENGINE, model: o.model };
      },
      engineOff: (engine) => loaded().run.engineOff(engine)?.replace("This daemon has", `${ref.side} has`),
      resolve: (from, a) => loaded().run.resolve(from, a),
      // The Side checks on save.
      isRepo: () => undefined,
    };
  }

  /** The tasks of connected Sides that this Assistant may see. */
  async function sideTasks() {
    const schedules = deps.sideSchedules?.();
    const granted = new Map((deps.sides?.list() ?? []).filter((s) => s.id !== LOCAL_SIDE).map((s) => [s.id, { ...s, paths: access.grantedOn(s.id) }] as const).filter(([, s]) => s.paths.length));
    if (!schedules || !granted.size) return { tasks: [], notes: [] };
    const [list, lists] = await Promise.all([schedules.list(), sideScopeOf(deps).sideLists()]);
    const state = new Map(list.sides?.map((s) => [s.side, s.state]));
    const notes = [...granted.values()].flatMap((s) => {
      const why = state.get(s.id) === "old" ? schedules.refuse(s.id)?.message : state.get(s.id) !== "ready" ? sideNotRunning(s.label) : undefined;
      return why ? [`Tasks of ${s.label} are not listed: ${why}`] : [];
    });
    const tasks = list.tasks.flatMap((task) => {
      const side = task.side === undefined ? undefined : granted.get(task.side);
      if (!side || state.get(side.id) !== "ready") return [];
      const owner = sideOwner(lists, side.id, task.cwd, access);
      // A folder that is gone: only when it was a Project with access of its own.
      if (owner ? access.sideLevelOf(side.id, owner.project.path) !== "full" : !side.paths.includes(task.cwd)) return [];
      const ref = { sideId: side.id, side: side.label };
      return [{ task, project: owner?.project.name ?? posix.basename(task.cwd), dirs: owner ? [owner.dir, owner.project.path] : [task.cwd], side: side.label, host: () => sideHost(ref) }];
    });
    return { tasks, notes };
  }

  let notes: string[] = [];

  /** The folder `project` names: on this computer, else (or with `side`) on a Side. */
  async function folder(project: string, side: string | undefined): ReturnType<ScheduleScope["folder"]> {
    const sc = sideScopeOf(deps);
    const want = side === undefined ? undefined : sc.sideArg(side);
    const asPath = project.startsWith("/") || /^[A-Za-z]:[\\/]/.test(project);
    let here: { cwd: string; project: string } | undefined;
    /** A project of that name here without access: the Sides may have the meant one. */
    let refused: ToolError | undefined;
    if (want === undefined || want === "local") {
      try {
        here = await startDir({ project });
      } catch (e) {
        if (want === "local" || !deps.sides || !(e instanceof ToolError) || (asPath && e.message !== UNKNOWN)) throw e;
        if (e.message !== UNKNOWN) refused = e;
      }
    }
    // A path names one folder: this computer wins.
    if (here && (!deps.sides || want === "local" || asPath)) return { ...here, host: local };
    const lists = await sc.sideLists();
    const path = posix.normalize(project).replace(/(?<=.)\/+$/, "");
    const hits = new Map<string, { owner: SideProject; dir: string; cwd: string }>();
    for (const q of lists.projects) {
      if (want && want !== "local" && want.sideId !== q.sideId) continue;
      if (asPath) {
        const found = sideOwner(lists, q.sideId, path, access);
        if (found) hits.set(`${q.sideId}\0${found.project.path}`, { owner: found.project, dir: found.dir, cwd: path });
      } else if (q.name === project) hits.set(`${q.sideId}\0${q.path}`, { owner: q, dir: q.path, cwd: q.path });
    }
    const all = [...hits.values()];
    if (refused && !all.length) throw refused;
    if (all.length + (here || refused ? 1 : 0) > 1) {
      const names = [...(here ? [`this computer ${here.cwd}`] : refused ? ["this computer (no access)"] : []), ...all.map((h) => `${h.owner.side} ${h.owner.path}`)];
      throw new ToolError(`Several projects are named ${project}: give side and path (${names.join(", ")})`);
    }
    if (here) return { ...here, host: local };
    if (!all[0]) throw sc.unknownOn(lists, want);
    const { owner, dir, cwd } = all[0];
    if (access.sideLevelOf(owner.sideId, owner.path) !== "full") throw noAccessOn(owner);
    if (cwd !== dir) throw new ToolError(`Start in the project or one of its worktrees (${dir}): a session in a subfolder would become a project of its own without your access.`);
    return { cwd, project: owner.name, host: await sideHost(owner) };
  }

  return createScheduleTools(deps, {
    sideArg: true,
    /** A folder that is gone: only when it was a Project with access of its own. */
    async tasks() {
      const projects = await projectsOf();
      const here = deps
        .scheduler()
        .list()
        .tasks.flatMap((task) => {
          if (task.cwd === assistantDir()) return [{ task, project: "Assistant", dirs: [task.cwd], side: undefined as string | undefined, host: async () => local }];
          const scope = scopeOf(projects, task.cwd);
          const seen = existsSync(task.cwd) ? !!scope && access.levelOf(scope.dir) === "full" : access.storedHasAccess(task.cwd);
          return seen ? [{ task, project: scope?.project.name ?? basename(task.cwd), dirs: scope ? [scope.dir, scope.project.path] : [task.cwd], side: undefined as string | undefined, host: async () => local }] : [];
        });
      const there = await sideTasks();
      notes = there.notes;
      return [...here, ...there.tasks];
    },
    notes: () => notes,
    /** A task of a Side that is away or too old, of a Project with access: say why. Without access it stays unknown. */
    async missing(_ctx, taskId) {
      const schedules = deps.sideSchedules?.();
      const id = schedules?.ownerOf(taskId);
      if (!schedules || id === undefined) return;
      const task = (await schedules.list()).tasks.find((t) => t.id === taskId);
      const no = schedules.refuse(id);
      if (!task || !no || !access.grantedOn(id).some((p) => task.cwd === p || task.cwd.startsWith(`${p}/`))) return;
      return no.code === "side_not_ready" ? sideNotRunning(deps.sides?.list().find((s) => s.id === id)?.label ?? id) : no.message;
    },
    folder: (_ctx, project, side) => folder(project!, side),
    engine: () => "claude",
    assistant: {
      cwd: assistantDir,
      host: local,
      own({ sessionId }) {
        const info = deps.sessions.get(sessionId)?.info();
        const engine = info?.engine ?? DEFAULT_ENGINE;
        // OpenCode: the model names the provider.
        return { engine, ...(engine === "opencode" && info?.model && info.model !== "default" && { model: info.model }) };
      },
    },
    refuse: ({ sessionId }, changing) => (changing && deps.inheritSchedule?.(sessionId).fromScheduled ? BARRED : undefined),
    words: {
      list: "The Scheduled tasks of the projects you have access to, also of projects on Sides (`project`: only that one, with `side` when the name is not clear), with the present time and time zone. Tasks that run in the Assistant are listed too. Read one task with schedule_read.",
      createWhere: "`project` (name or path of a project, or the path of a linked worktree; `side`: the Side it is on, when the name or path is not clear), or with `assistant: true` in place of `project` a new Assistant session, for work over several projects: it has your tools and reaches the projects you have access to,",
      mode: "absent = your own mode; never bypass",
      engine: "claude (default; with `assistant` your own), opencode or codex (not with `assistant`)",
    },
  });
};
