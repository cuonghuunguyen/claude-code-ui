// The Sessions module: it owns the loaded Sessions and what is done with the stored ones (find, restore, create, prompt, list,
// delete, Hold). A Session enters through `host.track` (the Engine catalogues and `/clear`) and leaves through `remove`,
// `unload` or `host.dropGone`: nobody else adds or removes one.
import { DEFAULT_ENGINE, type Engine as EngineName, type ListResult, type PromptResult, type ServerMessage } from "@claude-ui/protocol";
import type { createAutoContinue } from "./auto-continue.ts";
import { claimLive } from "./coordinator-question.ts";
import { EngineError, type CatalogueContext, type Catalogues, type EngineCatalogue } from "./engine-catalogue.ts";
import type { createPromptQueue } from "./prompt-queue.ts";
import type { Session } from "./session.ts";
import { createSessionList, type SessionListDeps } from "./session-list.ts";
import type { SessionSettingsStore } from "./session-settings.ts";
import { cliHolders, cliTurnRunning } from "./transcript.ts";

/** Transcript restores running at once. */
const MAX_RESTORES = 2;

export type Fail = { code: string; message: string };
/** `refused`: the session exists but cannot be opened now, and why. Neither: no such session (or it is being deleted). */
export type Opened = { session: Session; refused?: undefined } | { session?: undefined; refused?: Fail };

export type Sessions = {
  get(id: string): Session | undefined;
  has(id: string): boolean;
  values(): IterableIterator<Session>;
  /** Loaded, or its restore runs (upload sweep). */
  inUse(id: string): boolean;
  isDeleting(id: string): boolean;
  /**
   * A session of this daemon run, or one rebuilt from its stored data (ADR 0001). Concurrent calls share one restore.
   * `background`: a follow without a hold; its restore waits behind foreground ones.
   */
  open(id: string, background?: boolean): Promise<Opened>;
  /** `open` without the reason. */
  find(id: string, background?: boolean): Promise<Session | undefined>;
  /** Working directory and transcript of a listed session (live or inside the roots); undefined when unknown. */
  locate(id: string): Promise<{ cwd: string; transcript: boolean; live: Session | undefined } | undefined>;
  /** A session as its store has it now, for a Scheduled task; throws when that cannot be read. */
  stored(id: string): Promise<{ cwd: string; archived: boolean } | undefined>;
  /** A session's title as list() gives it: its Engine's title, "New session" without stored data. */
  title(s: Session): Promise<string>;
  list(): Promise<ListResult>;
  /** session.ids: what find could restore, without reading any stored session (each Engine's known ids). */
  ids(): Promise<string[]>;
  /** Why the Engine of the session is turned off; undefined = it is on. */
  off(id: string): Fail | undefined;
  /** Why the session takes no scheduled prompt now. */
  busy(id: string): string | undefined;
  /** A new session in `cwd` for a caller that links it afterwards: orchestration's worker_start right after (no await), the Assistant's session_start once its first prompt is taken. */
  create(cwd: string, initial: Parameters<EngineCatalogue["create"]>[1], engine?: EngineName): Promise<Session>;
  /** session.prompt's checks and send; the reason when the prompt is not taken. `images`: checked with imageBlock(). */
  prompt(s: Session, text: string, images?: string[], stillWanted?: () => boolean, out?: PromptResult): Promise<Fail | undefined>;
  /** session.bash's checks and run; the reason when the command does not run now. `session_busy`/`external_turn`: it can be queued. */
  bash(s: Session, command: string): Promise<Fail | undefined>;
  /** session.delete, also the web app's Remove and worker_remove: the error to report, or undefined once the session is gone. */
  remove(id: string, o?: { force?: boolean; stillWanted?: () => boolean }): Promise<Fail | undefined>;
  /** Closes loaded sessions, one after the other; what is stored of them stays. */
  unload(list: Session[]): Promise<void>;
  /** A Hold (CONTEXT.md). Returns the release; a second call of the release does nothing. */
  hold(id: string): () => void;
  held(id: string): boolean;
  /** No hold, and no event or release for `ms` (Idle close). */
  unused(id: string, ms: number): boolean;
};

/** What the Engine catalogues may do with the loaded sessions. */
export type SessionHost = Pick<CatalogueContext, "track" | "restoreSlot" | "session" | "liveSessions"> & {
  /**
   * Unloads a session whose transcript was deleted outside the daemon. Memory only: never `remove` (its transcript lookup
   * could delete a file that reappeared). Uploads, back marks, briefs and the sessions.json entry stay, as for any session deleted
   * outside the daemon (the settings prune handles the entry). False when the session started again or is being deleted meanwhile.
   */
  dropGone(id: string): Promise<boolean>;
};

export type SessionsDeps = {
  catalogues(): Catalogues;
  settings: Pick<SessionSettingsStore, "get" | "entries" | "ids" | "prune">;
  /** Runs a change of `settings`: a failed save is logged. */
  saveSettings(change: () => void): void;
  queue(): Pick<ReturnType<typeof createPromptQueue>, "move" | "setNotLive" | "kick" | "drop" | "sending" | "items">;
  autoContinue(): Pick<ReturnType<typeof createAutoContinue>, "cancel" | "isScheduled">;
  claudeDir: string;
  /** The canonical path when inside the roots. */
  allowed(path: unknown): string | undefined;
  isRemoving(cwd: string): boolean;
  addProject(cwd: string): void;
  broadcast(m: ServerMessage): void;
  syncRunning(): void;
  list: Pick<SessionListDeps, "projects" | "worktreesOf" | "originOf" | "isAssistantDir" | "assistantCwd" | "shownWorktrees" | "keepEntry">;
  /** What the daemon does at the module's events. */
  on: {
    /** A session was added: its other subscribers. */
    tracked(s: Session): void;
    idle(s: Session): void;
    /** Before the session is closed by a delete or a dropGone. */
    forget(id: string): void;
    /** What is kept about a deleted session goes. */
    deleted(id: string): Promise<void>;
    transcriptGone(id: string): void;
    /** The last step of a delete and of a dropGone, before the broadcast. */
    gone(id: string): void;
  };
};

export function createSessions(deps: SessionsDeps): { sessions: Sessions; host: SessionHost } {
  const { settings, allowed, claudeDir, broadcast } = deps;
  const map = new Map<string, Session>();
  const restoring = new Map<string, Promise<Opened>>();
  // Sessions whose delete is in progress (session.delete).
  const deleting = new Set<string>();
  /** Holding subscriptions (a tab shows the session) per session, all connections. */
  const holds = new Map<string, number>();
  /** Last event or last hold release per session: the idle close counts from it. */
  const touched = new Map<string, number>();

  /** Adds a session and follows its live events (not its history). */
  function track(s: Session) {
    map.set(s.id, s);
    s.subscribe(Infinity, (e) => {
      touched.set(s.id, Date.now());
      const t = e.part.type;
      if (t === "session_cleared") deps.queue().move(s.id, (e.part as { sessionId: string }).sessionId);
      else if (t === "session_state" || t === "external_turn" || t === "bash") {
        if (t === "session_state") (deps.queue().setNotLive(s.id, !s.isLive()), deps.syncRunning());
        deps.queue().kick(s.id);
        // A turn may have changed files (an untracked file is in no fingerprint): its worktree is checked again.
        if (t === "session_state" && (e.part as { state?: string }).state === "idle") (deps.on.idle(s), deps.catalogues().ownerOf(s.id, s)?.settled?.());
      }
    });
    deps.on.tracked(s);
    return s;
  }

  const offOf = (id: string, live = map.get(id)) => deps.catalogues().ownerOf(id, live)?.off?.();

  async function prompt(s: Session, text: string, images: string[] = [], stillWanted?: () => boolean, out?: PromptResult): Promise<Fail | undefined> {
    const off = offOf(s.id, s);
    if (off) return off;
    const notLive = () => ({ code: "session_not_live", message: `session ${s.id} is ${s.info().state}` });
    if (!s.isLive()) return notLive();
    // A quick compact in place stops the CLI and rewrites the transcript: a prompt now would run on the old chain.
    if (s.quickCompacting()) return { code: "session_busy", message: "Quick compact running" };
    // Sync before prompt: the prompt continues after the terminal CLI's turns (a running turn is steered as is).
    if (s.info().state === "idle") {
      await s.sync();
      try {
        await s.ready(text, images);
      } catch (err) {
        return { code: err instanceof EngineError ? err.code : "prompt_failed", message: (err as Error).message };
      }
    }
    if (!s.isLive()) return notLive();
    // The compact may have started while the sync ran.
    if (s.quickCompacting()) return { code: "session_busy", message: "Quick compact running" };
    // A message the user sent while the sync ran cancelled an automatic continue: send nothing (GH-164).
    if (stillWanted && !stillWanted()) return { code: "cancelled", message: "cancelled" };
    // The web app holds the prompt while it shows the external turn; this covers a client that has not seen it yet.
    if (s.externalTurnRunning()) return { code: "external_turn", message: "A terminal CLI turn is running in this session" };
    if (s.bashRunning()) return { code: "bash_running", message: "A shell command is running in this session; stop it first" };
    // Turned off since: what waits stays, and goes out when it is on again.
    const offNow = offOf(s.id, s);
    if (offNow) return offNow;
    try {
      if (s.prompt(text, images) === undefined && out) {
        out.local = true;
        const draft = await s.localDraft();
        if (draft) out.draft = draft;
      }
    } catch (err) {
      return { code: "prompt_failed", message: (err as Error).message };
    }
  }

  async function bash(s: Session, command: string): Promise<Fail | undefined> {
    if (!allowed(s.cwd)) return { code: "cwd_not_allowed", message: `outside the allowlisted roots: ${s.cwd}` };
    const off = offOf(s.id, s);
    if (off) return off;
    const notLive = () => ({ code: "session_not_live", message: `session ${s.id} is ${s.info().state}` });
    if (!s.isLive()) return notLive();
    if (s.info().state === "idle") await s.sync();
    if (!s.isLive()) return notLive();
    if (s.externalTurnRunning()) return { code: "external_turn", message: "A terminal CLI turn is running in this session" };
    if (!s.takesQueued()) return { code: "session_busy", message: "A shell command cannot run during a turn; it runs when the turn ends" };
    const offNow = offOf(s.id, s);
    if (offNow) return offNow;
    try {
      s.bash(command);
    } catch (e) {
      return { code: "bash_failed", message: (e as Error).message };
    }
    deps.autoContinue().cancel(s.id);
  }

  async function create(cwd: string, initial: Parameters<EngineCatalogue["create"]>[1], engine?: EngineName) {
    if (deps.isRemoving(cwd)) throw new Error("This worktree is being removed");
    const s = await deps.catalogues().byName(engine ?? DEFAULT_ENGINE)?.create(cwd, initial);
    if (!s) throw new Error("This worktree is being removed");
    deps.addProject(cwd);
    queueMicrotask(() => broadcast({ type: "sessions.changed" }));
    return s;
  }

  async function stored(id: string): Promise<{ cwd: string; archived: boolean } | undefined> {
    if (deleting.has(id)) return undefined;
    const live = map.get(id);
    const owner = deps.catalogues().ownerOf(id, live);
    const off = owner?.off?.();
    if (off) throw new EngineError(off.code, off.message);
    // A `/clear` heir without a prompt is not stored yet.
    return (await owner?.stored(id)) ?? (live?.untitled() ? { cwd: live.cwd, archived: false } : undefined);
  }

  function busy(id: string): string | undefined {
    const s = map.get(id);
    const other = settings.get(id)?.busy;
    if (other && other.pid !== process.pid && claimLive(other)) return "Another claude-ui daemon runs a turn in this session";
    if (cliHolders(claudeDir, id).some((h) => !h.sdk && (h.status === "busy" || h.status === "waiting")) || (!s && cliTurnRunning(claudeDir, id))) return "A terminal CLI turn is running in this session";
    // A session that is not live refuses the prompt itself.
    if (!s?.isLive()) return undefined;
    if (s.externalTurnRunning()) return "A terminal CLI turn is running in this session";
    if (s.info().state === "needs_input" || s.openRequests().length) return "The session waits for your answer";
    if (s.bashRunning()) return "A shell command is running in this session";
    if (!s.takesQueued()) return "A turn is running in this session";
    if (deps.autoContinue().isScheduled(id)) return "The session continues after the usage limit";
    if (deps.queue().sending(id) || deps.queue().items(id).length) return "Queued messages wait in this session";
  }

  async function title(s: Session) {
    if (s.untitled()) return "New session";
    return (await deps.catalogues().ownerOf(s.id, s)?.title(s)) ?? "New session";
  }

  const list = createSessionList({ ...deps.list, catalogues: () => deps.catalogues(), settings, saveSettings: (c) => deps.saveSettings(c), allowed: (p) => allowed(p), loaded: () => map.values(), has: (id) => map.has(id), title, off: offOf });

  async function ids(): Promise<string[]> {
    const found = new Set<string>();
    for (const c of deps.catalogues().all) for (const id of await c.knownIds()) found.add(id);
    for (const id of map.keys()) found.add(id);
    for (const id of deleting) found.delete(id);
    return [...found];
  }

  /** Transcript restores run a few at a time: hundreds at once (a page reconnecting after a restart) starve the event loop for every other request. */
  const restoreQueue: { id: string; background: boolean; start: () => void }[] = [];
  let restoreActive = 0;
  function restoreSlot<T>(id: string, background: boolean, fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      restoreQueue.push({
        id,
        background,
        start: () => {
          restoreActive++;
          fn().then(resolve, reject).finally(() => (restoreActive--, pumpRestores()));
        },
      });
      pumpRestores();
    });
  }
  function pumpRestores() {
    while (restoreActive < MAX_RESTORES && restoreQueue.length) {
      const i = restoreQueue.findIndex((q) => !q.background);
      restoreQueue.splice(i < 0 ? 0 : i, 1)[0]!.start();
    }
  }
  /** A restore that waits in the queue moves ahead of the background ones. */
  const promote = (id: string) => {
    for (const q of restoreQueue) if (q.id === id) q.background = false;
  };

  function open(id: string, background = false): Promise<Opened> {
    // Its transcript still exists until the delete ends; a restore now would bring the session back.
    if (deleting.has(id)) return Promise.resolve({});
    const live = map.get(id);
    if (live) return Promise.resolve({ session: live });
    // The ID becomes a transcript file name or a request path; only the shape of an Engine's own IDs may reach it.
    const owner = deps.catalogues().ownerOf(id);
    if (!owner) return Promise.resolve({});
    let p = restoring.get(id);
    // A foreground ask for a restore that waits in the queue moves it ahead of the background ones.
    if (p && !background) promote(id);
    if (!p) {
      p = owner
        .restore(id, background)
        .then(
          (session): Opened => (session ? { session } : {}),
          (err): Opened => {
            // A session of the other OpenCode version or of an Engine that is off: the user is told, not shown "no session".
            if (err instanceof EngineError && (err.code === "opencode_version_mismatch" || err.code === "engine_off")) return { refused: { code: err.code, message: err.message } };
            console.error(`restoring session ${id} failed:`, err);
            return {};
          },
        )
        .finally(() => restoring.delete(id));
      restoring.set(id, p);
    }
    return p;
  }

  function find(id: string, background = false): Promise<Session | undefined> {
    const live = deleting.has(id) ? undefined : map.get(id);
    return live ? Promise.resolve(live) : open(id, background).then((o) => o.session);
  }

  async function locate(id: string) {
    const live = map.get(id);
    const at = await deps.catalogues().ownerOf(id, live)?.locate(id, live);
    return at && { ...at, live };
  }

  async function remove(id: string, { force = false, stillWanted }: { force?: boolean; stillWanted?: () => boolean } = {}): Promise<Fail | undefined> {
    const catalogues = deps.catalogues();
    const check = async () => {
      // A restore already in flight would put the session back after the delete; let it finish, then close it below.
      promote(id);
      await restoring.get(id);
      // Nothing of it goes: its Engine would keep the session.
      const off = offOf(id);
      if (off) return off;
      const at = await locate(id);
      if (stillWanted && !stillWanted()) return { code: "cancelled", message: "cancelled" };
      if (!at) return { code: "unknown_session", message: `no session ${id}` };
      const state = at.live?.info().state;
      // `force` (an Aside overlay closing): Session.close() ends the CLI and abandons its pending requests.
      return !force && (state === "running" || state === "needs_input") ? { code: "session_running", message: "stop the session before deleting it" } : at;
    };
    let at = await check();
    if ("code" in at) return at;
    const owner = catalogues.ownerOf(id, at.live);
    if (owner?.deleteBlock) {
      const block = () => owner.deleteBlock!(id).then((message) => (message ? { code: "delete_failed", message } : undefined), (e: Error) => ({ code: "delete_failed", message: e.message }));
      let err = await block();
      if (err) return err;
      const asides = [...settings.entries()].filter(([, l]) => l.ownerId === id).map(([aside]) => aside);
      for (const aside of asides) {
        // Kept meanwhile: a session of the user's.
        const mine = () => settings.get(aside)?.ownerId === id;
        err = mine() ? await remove(aside, { force: true, stillWanted: mine }) : undefined;
        if (err && err.code !== "unknown_session" && err.code !== "cancelled") return err;
      }
      if (asides.length && (err = await block())) return err;
      // It can have started a turn, or been closed or opened, since.
      at = await check();
      if ("code" in at) return at;
    }
    // The CLI exits first: it writes session metadata on exit, which would recreate the transcript. A failed delete keeps the transcript.
    deps.autoContinue().cancel(id);
    deps.queue().drop(id);
    deleting.add(id);
    map.delete(id);
    deps.syncRunning();
    deps.on.forget(id);
    touched.delete(id);
    try {
      await at.live?.close();
      await catalogues.ownerOf(id, at.live)?.delete(id, at);
    } catch (e) {
      return { code: "delete_failed", message: (e as Error).message };
    } finally {
      deleting.delete(id);
      // A refresh the Engine held back for this running session no longer waits for it.
      catalogues.ownerOf(id, at.live)?.settled?.();
    }
    await deps.on.deleted(id);
    deps.on.gone(id);
    broadcast({ type: "sessions.changed", deleted: id });
    return undefined;
  }

  async function unload(gone: Session[]) {
    for (const s of gone) {
      map.delete(s.id);
      deps.syncRunning();
      deps.queue().drop(s.id);
      touched.delete(s.id);
      await s.close().catch(() => {});
    }
    for (const c of new Set(gone.map((s) => deps.catalogues().ownerOf(s.id, s)))) c?.settled?.();
  }

  async function dropGone(id: string): Promise<boolean> {
    const s = map.get(id);
    if (!s || s.live() || deleting.has(id) || settings.get(id)?.ownerId) return false;
    map.delete(id);
    deps.syncRunning();
    deps.autoContinue().cancel(id);
    deps.queue().drop(id);
    deps.on.forget(id);
    touched.delete(id);
    deps.on.transcriptGone(id);
    deps.catalogues().ownerOf(id, s)?.forget?.(id);
    await s.close().catch((e) => console.error(`session ${id}: closing after its transcript was deleted failed:`, e));
    deps.on.gone(id);
    broadcast({ type: "sessions.changed", deleted: id });
    return true;
  }

  function hold(id: string) {
    holds.set(id, (holds.get(id) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const n = (holds.get(id) ?? 1) - 1;
      if (n > 0) holds.set(id, n);
      else holds.delete(id);
      touched.set(id, Date.now());
    };
  }

  return {
    sessions: {
      get: (id) => map.get(id),
      has: (id) => map.has(id),
      values: () => map.values(),
      inUse: (id) => map.has(id) || restoring.has(id),
      isDeleting: (id) => deleting.has(id),
      open,
      find,
      locate,
      stored,
      title,
      list,
      ids,
      off: (id) => offOf(id),
      busy,
      create,
      prompt,
      bash,
      remove,
      unload,
      hold,
      held: (id) => !!holds.get(id),
      unused: (id, ms) => !holds.get(id) && Date.now() - (touched.get(id) ?? 0) >= ms,
    },
    host: { track, restoreSlot, session: (id) => map.get(id), liveSessions: () => map.values(), dropGone },
  };
}
