// One start of a Scheduled run (docs/spec.md "Scheduled tasks"): the settings of this moment, the folder or a new worktree, the session and its prompt.
import { statSync } from "node:fs";
import { DEFAULT_ENGINE, type Engine, type PermissionMode, type ScheduledTask, type Settings } from "@claude-ui/protocol";
import type { EngineCatalogue } from "./engine-catalogue.ts";
import { projectOverrides } from "./project-overrides.ts";
import type { Session } from "./session.ts";
import type { Link } from "./session-settings.ts";

/** Why a run did not start: `code` and `message` go on its record. */
export class ScheduleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type StartHooks = {
  /** Records the session and folder of the run, before the prompt goes out. Throws when the record is gone or cannot be saved. */
  session(id: string, cwd: string): Promise<void>;
  /** The record still exists and is this daemon's. */
  wanted(): boolean;
};
export type Start = (task: ScheduledTask, run: { id: string }, hooks: StartHooks) => Promise<{ sessionId: string; /** The Engine ran a command without a turn. */ local: boolean }>;

export type ScheduleStartDeps = {
  settings: () => Settings;
  catalogue: (engine: Engine) => EngineCatalogue | undefined;
  allowed(path: string): string | undefined;
  createSession(cwd: string, initial: Parameters<EngineCatalogue["create"]>[1], engine: Engine): Promise<Session>;
  sendPrompt(s: Session, text: string, images: string[], stillWanted: () => boolean, out: { local?: true }): Promise<{ code: string; message: string } | undefined>;
  createWorktree(cwd: string, o: { onCreated: (r: { path: string }) => Promise<void> }): Promise<unknown>;
  deleteSession(id: string): Promise<unknown>;
  link(id: string, link: Pick<Link, "scheduled">): void;
};

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

export function createScheduleStart(deps: ScheduleStartDeps): Start {
  return async (task, run, hooks) => {
    if (!isDir(task.cwd)) throw new ScheduleError("folder_gone", `The folder does not exist: ${task.cwd}`);
    const cwd = deps.allowed(task.cwd);
    if (!cwd) throw new ScheduleError("cwd_not_allowed", `outside the allowlisted roots: ${task.cwd}`);
    const settings = deps.settings();
    const project = projectOverrides(settings, cwd);
    const projectEngine = project.engine ?? settings.sessions.engine ?? DEFAULT_ENGINE;
    const engine = task.engine ?? projectEngine;
    const catalogue = deps.catalogue(engine);
    const off = catalogue ? catalogue.off?.() : { message: `no engine ${engine}` };
    if (!catalogue || off) throw new ScheduleError("engine_off", off!.message);
    // The Project's model and effort belong to its effective Engine only.
    const model = task.model ?? (engine === projectEngine ? project.model : undefined);
    const effort = task.effort ?? (engine === projectEngine ? project.effort : undefined);
    const mode: PermissionMode | undefined = task.mode ?? (await catalogue.startMode(cwd, model));

    let out: { sessionId: string; local: boolean } | undefined;
    const body = async (dir: string) => {
      const s = await deps.createSession(dir, { model, permissionMode: mode, ...(effort !== undefined && { effort }), title: task.name }, engine);
      try {
        // Claude takes the title with the session; the other Engines rename. Codex names a thread only after its first turn.
        if (engine !== "claude") await catalogue.rename(s.id, dir, task.name).catch((e) => console.warn(`scheduled run ${run.id}: naming session ${s.id} failed:`, (e as Error).message));
        deps.link(s.id, { scheduled: { taskId: task.id, runId: run.id } });
        await hooks.session(s.id, dir);
        const got = s.info();
        if (mode !== undefined && got.permissionMode !== mode && !(mode === "plan" && got.agent === "plan")) throw new ScheduleError("set_failed", `The session did not take the permission mode ${mode}`);
        const sent: { local?: true } = {};
        const err = await deps.sendPrompt(s, task.prompt, [], hooks.wanted, sent);
        if (err) throw new ScheduleError(err.code, err.message);
        out = { sessionId: s.id, local: !!sent.local };
      } catch (e) {
        await deps.deleteSession(s.id);
        throw e;
      }
    };
    const kind = task.target?.kind;
    if (kind === "main") await body(cwd);
    // An error in `onCreated` removes the new worktree and branch.
    else if (kind === "worktree") await deps.createWorktree(cwd, { onCreated: (r) => body(r.path) });
    else throw new ScheduleError("unsupported_target", "This version cannot run a task with this target");
    return out!;
  };
}
