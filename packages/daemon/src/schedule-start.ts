// One start of a Scheduled run (docs/spec.md "Scheduled tasks"): the settings of this moment, the folder or a new worktree, the session and its prompt.
import { statSync } from "node:fs";
import { DEFAULT_ENGINE, type Engine, type PermissionMode, type ScheduledTask, type Settings } from "@claude-ui/protocol";
import { runBash } from "./bash.ts";
import type { EngineCatalogue } from "./engine-catalogue.ts";
import { projectOverrides } from "./project-overrides.ts";
import { CHECK_TIMEOUT_MS, runNote } from "./schedule-rules.ts";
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
  /** Records the session and folder of the run, before the prompt goes out. Throws when the record is gone or cannot be saved. `existing`: a session of the user's. */
  session(id: string, cwd: string, existing?: true): Promise<void>;
  /** The record still exists and is this daemon's. */
  wanted(): boolean;
  /** Aborted when the daemon stops: the check command is ended, the record stays for the next daemon. */
  signal: AbortSignal;
};
export type Start = (task: ScheduledTask, run: { id: string }, hooks: StartHooks) => Promise<{ sessionId: string; /** The Engine ran a command without a turn. */ local: boolean } | { /** Why the check command says there is nothing to do: no session started. */ nothing: string } | { /** The session takes no prompt now. */ skipped: { code: string; message: string } }>;

export type ScheduleStartDeps = {
  settings: () => Settings;
  catalogue: (engine: Engine) => EngineCatalogue | undefined;
  allowed(path: string): string | undefined;
  isAssistantDir(path: string): boolean;
  allowBypass?: boolean;
  createSession(cwd: string, initial: Parameters<EngineCatalogue["create"]>[1], engine: Engine): Promise<Session>;
  sendPrompt(s: Session, text: string, images: string[], stillWanted: () => boolean, out: { local?: true }): Promise<{ code: string; message: string } | undefined>;
  createWorktree(cwd: string, o: { onCreated: (r: { path: string }) => Promise<void> }): Promise<unknown>;
  deleteSession(id: string): Promise<unknown>;
  link(id: string, link: Pick<Link, "scheduled" | "assistant">): void;
  /** The session as stored; undefined: deleted. Throws when that is unknown. */
  storedSession(id: string): Promise<{ cwd: string; archived: boolean } | undefined>;
  /** Opens the session; throws the reason it cannot. */
  openSession(id: string): Promise<Session>;
  /** Why the session takes no scheduled prompt now. */
  sessionBusy(id: string): string | undefined;
};

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Exit code 0: undefined; another: why there is nothing to do. A command that cannot start or does not end is a failure. */
async function runCheck(command: string, cwd: string, signal: AbortSignal): Promise<string | undefined> {
  if (signal.aborted) throw new ScheduleError("aborted", "The daemon stops");
  const run = runBash(command, cwd, () => {}, { timeoutMs: CHECK_TIMEOUT_MS, maxChars: 2_000 });
  signal.addEventListener("abort", run.kill, { once: true });
  const { exitCode, stopped, stderr } = await run.done;
  signal.removeEventListener("abort", run.kill);
  if (signal.aborted) throw new ScheduleError("aborted", "The daemon stops");
  if (stopped) throw new ScheduleError("check_timeout", `The check command did not end within ${CHECK_TIMEOUT_MS / 1000} s`);
  // 126, 127: the shell could not run the command; 9009: the same in cmd.
  if (exitCode === 126 || exitCode === 127 || exitCode === 9009) throw new ScheduleError("check_failed", `The check command could not start: ${(stderr.trim().split("\n").at(-1) ?? "").slice(0, 200)}`);
  return exitCode === 0 ? undefined : `The check command ended with code ${exitCode}`;
}

export function createScheduleStart(deps: ScheduleStartDeps): Start {
  const folderOf = (path: string) => {
    if (!isDir(path)) throw new ScheduleError("folder_gone", `The folder does not exist: ${path}`);
    const cwd = deps.allowed(path);
    if (!cwd) throw new ScheduleError("cwd_not_allowed", `outside the allowlisted roots: ${path}`);
    return cwd;
  };
  /** Why the check command says there is nothing to do. */
  const checked = async (task: ScheduledTask, cwd: string, hooks: StartHooks) => {
    if (!task.checkCommand) return undefined;
    const nothing = await runCheck(task.checkCommand, cwd, hooks.signal);
    if (!nothing && !hooks.wanted()) throw new ScheduleError("cancelled", "The task was deleted");
    return nothing;
  };
  const bypassRefused = () => new ScheduleError("bypass_not_allowed", "The task uses Bypass permissions, which this daemon does not allow (--allow-bypass)");

  /** A turn in a session of the user's: it keeps its own settings, and nothing of it is deleted, renamed or archived here. */
  async function intoSession(task: ScheduledTask, hooks: StartHooks, id: string): ReturnType<Start> {
    const at = await deps.storedSession(id);
    if (!at) throw new ScheduleError("session_deleted", "The session was deleted");
    if (at.archived) throw new ScheduleError("session_archived", "The session is archived");
    const cwd = folderOf(at.cwd);
    const skip = (message: string) => ({ skipped: { code: "session_busy", message } });
    let busy = deps.sessionBusy(id);
    // Before the check command, so it does not run for nothing.
    if (busy) return skip(busy);
    const nothing = await checked(task, cwd, hooks);
    if (nothing) return { nothing };
    const s = await deps.openSession(id);
    if (s.info().permissionMode === "bypassPermissions" && !deps.allowBypass) throw new ScheduleError("bypass_not_allowed", "The session is in Bypass permissions, which this daemon does not allow (--allow-bypass)");
    if ((busy = deps.sessionBusy(id))) return skip(busy);
    await hooks.session(s.id, s.cwd, true);
    const sent: { local?: true } = {};
    // Asked again after the sync, right before the prompt: a scheduled prompt never steers a turn.
    const err = await deps.sendPrompt(s, `${task.prompt}\n\n${runNote(task.name)}`, [], () => hooks.wanted() && !(busy = deps.sessionBusy(id)), sent);
    if (err) {
      if (busy || ["external_turn", "bash_running", "session_busy"].includes(err.code)) return skip(busy ?? err.message);
      throw new ScheduleError(err.code, err.message);
    }
    return { sessionId: s.id, local: !!sent.local };
  }

  return async (task, run, hooks) => {
    if (task.target?.kind === "session") return intoSession(task, hooks, task.target.sessionId);
    const cwd = folderOf(task.cwd);
    const nothing = await checked(task, cwd, hooks);
    if (nothing) return { nothing };
    const settings = deps.settings();
    const project = projectOverrides(settings, cwd);
    const assistant = deps.isAssistantDir(cwd);
    const configured = project.engine ?? settings.sessions.engine ?? DEFAULT_ENGINE;
    // The Assistant has no tools on Codex.
    const projectEngine = assistant && configured === "codex" ? DEFAULT_ENGINE : configured;
    const engine = task.engine ?? projectEngine;
    const catalogue = deps.catalogue(engine);
    const off = catalogue ? catalogue.off?.() : { message: `no engine ${engine}` };
    if (!catalogue || off) throw new ScheduleError("engine_off", off!.message);
    // The Project's model and effort belong to its effective Engine only.
    const model = task.model ?? (engine === projectEngine ? project.model : undefined);
    const effort = task.effort ?? (engine === projectEngine ? project.effort : undefined);
    const mode: PermissionMode | undefined = task.mode ?? (await catalogue.startMode(cwd, model));

    // A stored task can carry a mode that this daemon does not offer (created while the flag was on, or edited by hand).
    if (mode === "bypassPermissions" && !deps.allowBypass) throw bypassRefused();
    let out: { sessionId: string; local: boolean } | undefined;
    const body = async (dir: string) => {
      const s = await deps.createSession(dir, { model, permissionMode: mode, ...(effort !== undefined && { effort }), title: task.name }, engine);
      try {
        // Before any await: OpenCode attaches its tool server with the first request, and reads this.
        deps.link(s.id, { scheduled: { taskId: task.id, runId: run.id }, ...(assistant && { assistant: true as const }) });
        // Claude takes the title with the session; the other Engines rename. Codex names a thread only after its first turn.
        if (engine !== "claude") await catalogue.rename(s.id, dir, task.name).catch((e) => console.warn(`scheduled run ${run.id}: naming session ${s.id} failed:`, (e as Error).message));
        await hooks.session(s.id, dir);
        const got = s.info();
        if (mode !== undefined && got.permissionMode !== mode && !(mode === "plan" && got.agent === "plan")) throw new ScheduleError("set_failed", `The session did not take the permission mode ${mode}`);
        const sent: { local?: true } = {};
        const err = await deps.sendPrompt(s, `${task.prompt}\n\n${runNote(task.name)}`, [], hooks.wanted, sent);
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
