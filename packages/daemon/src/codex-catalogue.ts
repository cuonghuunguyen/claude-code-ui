// The Codex catalogue (docs/spec.md "Codex engine"): creates, lists, restores, renames, archives and deletes the threads of the daemon's app-server, also those of the Codex CLI.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { ASSISTANT_ORIGIN, CODEX_ID, CODEX_OFF, EFFORTS, gapReason, type Effort, type PermissionMode } from "@claude-ui/protocol";
import { EngineError, isModel, type CatalogueContext, type EngineCatalogue, type EngineRequest, type Settings } from "./engine-catalogue.ts";
import { createCodexAccounts } from "./codex-account.ts";
import { createCodexConfig } from "./codex-config.ts";
import { CHILD_KINDS, CODEX_CAPABILITIES, CODEX_COMMANDS, CODEX_SUPPORT, createCodexEngine, defaults, EMPTY, FORKED, GONE, levelsOf, LOCKED, OPEN_ELSEWHERE, pages, promptsOf, readChildren, readTurns, startedBy, type CodexEngine, type CodexHistory } from "./codex-engine.ts";
import { codexOneShot } from "./codex-oneshot.ts";
import { validLinks, type ForkLinks } from "./codex-run.ts";
import { createCodexUsage } from "./codex-usage.ts";
import { START_POLICY, THREAD_CONFIG } from "./codex-modes.ts";
import { CodexError, type CodexServer } from "./codex-server.ts";
import { toolParams } from "./codex-tools.ts";
import { codexMemoryOnDisk, once } from "./memory-files.ts";
import { Session, type SessionOpts, type SessionSettings } from "./session.ts";

export const isCodexId = (id: string) => CODEX_ID.test(id);

const failure = (err: unknown) =>
  LOCKED.test((err as Error).message) ? new EngineError("codex_failed", OPEN_ELSEWHERE) : err instanceof CodexError ? new EngineError(err.code, err.message) : err;
const NEW = "New session";
/** The threads that are sessions of the user's: no subagents. */
const SOURCES = ["cli", "vscode", "exec", "appServer"];
/** The longest `session.list` waits for Codex. */
const LIST_WAIT_MS = 3000;
/** After a failed list Codex is not started for the next one, so long. */
const LIST_RETRY_MS = 60_000;
const PAGE = 100;
/** Newest first: older sessions than these are not listed. */
const MAX_PAGES = 20;

type Thread = { id: string; cwd: string; name?: string | null; preview?: string; updatedAt: number; forkedFromId?: string | null; attachedToThreadId?: string | null; parentThreadId?: string | null; modelProvider?: string };
type Row = { id: string; cwd: string; title: string; updated: number; archived: boolean };

/** `thread/delete` of a thread with an attached one: Codex says this before it looks at anything else. */
const ATTACHED = /while attached thread/i;
const FOREIGN = "Codex cannot delete this session: a thread is attached to it, and claude-ui has no proof that it made all of that thread. It can be of another Codex. Archive this session instead.";

/** `owns`: the id is a Codex one: it has the shape, and no Claude transcript has it. `isOff`: Codex is turned off with these settings (default: the ones of now). */
export function createCodexCatalogue(ctx: CatalogueContext, server: CodexServer, owns: (id: string) => boolean, isOff: (settings?: Settings) => boolean): EngineCatalogue {
  /** Each session this daemon listed, created or opened. */
  const meta = new Map<string, { cwd: string; title: string }>();
  /** The running one-shots. */
  let oneShots = 0;
  /** What still needs the process and the login. */
  const busy = () =>
    [...ctx.liveSessions()].some((s) => s.info().engine === engine.name && (["running", "needs_input"].includes(s.info().state) || s.working()))
      ? "A Codex session is running. Stop it first."
      : oneShots > 0 && "Codex is writing a commit message. Stop it first.";
  const off = () => (isOff() ? { code: "engine_off", message: CODEX_OFF } : undefined);
  const accounts = createCodexAccounts(
    server,
    (r) => {
      if (r.account) usage.account(r.account);
      ctx.broadcast({ type: "codex.account", ...r });
    },
    busy,
    () => ctx.signedIn(engine.name),
  );
  const usage = createCodexUsage(
    server,
    async () => (await accounts.read({ start: false })).account,
    (u) => ctx.broadcast({ type: "engine_usage", engine: engine.name, usage: u }),
  );
  const engine: CodexEngine = createCodexEngine(
    server,
    (id, { title }) => {
      const m = meta.get(id);
      if (m && title) meta.set(id, { ...m, title });
      ctx.broadcast({ type: "sessions.changed" });
    },
    { get: (id) => ctx.settings.get(id)?.codexSubagents, set: (id, codexSubagents) => ctx.saveSettings(() => ctx.settings.set(id, { codexSubagents })) },
    accounts,
    { get: (id) => ctx.settings.get(id)?.codexForks, set: (id, codexForks) => ctx.saveSettings(() => ctx.settings.set(id, { codexForks })), all: allForks },
    { get: (id) => ctx.settings.get(id)?.codexInline, set: (id, codexInline) => ctx.saveSettings(() => ctx.settings.set(id, { codexInline })), all: () => Object.assign({}, ...ctx.settings.entries().map(([, l]) => l.codexInline)) },
  );
  const config = createCodexConfig(server, { changed: (kind, cwd) => ctx.broadcast({ type: "config.changed", kind, cwd }), runsIn: (id, cwd) => ctx.session(id)?.cwd === cwd });
  /** Created here, without a turn that Codex took: a prompt it refused counts for nothing. */
  const fresh = new Set<string>();
  server.onGlobal("turn/started", (p) => void fresh.delete(p.threadId));
  /** Codex takes a name or the archive for a thread without a turn, but never lists it. */
  const needsTurn = (id: string) => {
    if (fresh.has(id)) throw new Error("Send a prompt first: Codex keeps no session without one.");
  };
  const refuse = (err: unknown) => Promise.reject(failure(err));
  const call = <T>(method: string, params: object) => server.request<T>(method, params).catch((err) => Promise.reject(failure(err)));
  /** Codex is used here. Otherwise nothing starts it. */
  const wanted = (ids: Iterable<string>) => !isOff() && (server.running() || ctx.appSettings.get().sessions.engine === "codex" || [...ids].some((id) => isCodexId(id) && owns(id)));

  const titleOf = (t: Thread) => t.name || t.preview?.replace(ASSISTANT_ORIGIN, "").split("\n").find((l) => l.trim())?.trim().slice(0, 80) || NEW;
  /** The saved mode when this daemon offers it, else `default`: never a wider one. */
  const modeOf = (saved: string | undefined): PermissionMode => engine.permissionModes({ allowBypass: ctx.allowBypass }).find((m) => m === saved) ?? "default";
  /** A level that the model lacks is told and dropped by the next prompt. */
  const effortOf = (saved: string | undefined): Effort => EFFORTS.find((e) => e === saved) ?? "default";

  function allForks(): ForkLinks {
    return Object.assign({}, ...ctx.settings.entries().map(([, l]) => validLinks(l.codexForks)));
  }

  /** Its thread is no session: it ran an `inline_task` call. */
  const isInlineThread = (id: string, links = allForks()) => !!links[id]?.inline;

  const every = async (params: object) => (await Promise.all([false, true].map((archived) => pages(server, "thread/list", { archived, modelProviders: [], limit: PAGE, ...params }, MAX_PAGES)))).flat() as Thread[];
  const attachedTo = (id: string) => every({ attachedToThreadId: id, sourceKinds: [...SOURCES, ...CHILD_KINDS] });
  const turnIdsOf = (threadId: string) => pages(server, "thread/turns/list", { threadId, itemsView: "notLoaded", sortDirection: "asc", limit: PAGE }).then((turns) => turns.map((t): string => t.id));

  /** The threads attached to a session: its Fork runs. `foreign`: one is not proven to be made here, with every turn of it. */
  async function attachedForks(id: string): Promise<{ forks: string[]; foreign: boolean }> {
    const links = validLinks(ctx.settings.get(id)?.codexForks);
    const rows = await attachedTo(id);
    const ours = await Promise.all(
      rows.map(async (t) => {
        const link = links[t.id];
        if (!link) return false;
        const turns = await turnIdsOf(t.id).catch((err: Error) => (EMPTY.test(err.message) ? [] : Promise.reject(err)));
        return turns.every((turn) => link.turns.includes(turn)) && !(await attachedTo(t.id)).length;
      }),
    );
    return { forks: rows.map((t) => t.id), foreign: ours.includes(false) };
  }

  /** Deletes the Fork runs of a session, right before the session itself. */
  async function forgetForks(id: string) {
    const { forks, foreign } = await attachedForks(id);
    if (foreign) throw new EngineError("codex_failed", FOREIGN);
    // A session that another Codex has open cannot be deleted: its forks stay with it. Codex tells that only now.
    const { cwd } = meta.get(id) ?? {};
    await server.request("thread/resume", { threadId: id, cwd, excludeTurns: true, ...START_POLICY, config: THREAD_CONFIG }).catch((err: Error) => LOCKED.test(err.message) && Promise.reject(err));
    for (const threadId of forks) await server.request("thread/delete", { threadId }).catch((err: Error) => !GONE.test(err.message) && Promise.reject(err));
  }

  /**
   * Deletes the threads of the runs of a session that is gone, each only with the proof that all of it was made here. Another one stays (`kept`), also one
   * that another Codex has open: that of an inline task is a session from now on. A failure does not undo the delete of the session.
   */
  const forgetRuns = (links: ForkLinks) =>
    Promise.all(
      Object.entries(links).map(async ([threadId, link]): Promise<"deleted" | "kept" | "gone" | "failed"> => {
        try {
          const turns = await turnIdsOf(threadId).catch((err: Error) => (EMPTY.test(err.message) ? [] : Promise.reject(err)));
          if (!turns.every((turn) => link.turns.includes(turn)) || (await attachedTo(threadId)).length) return "kept";
          await server.request("thread/delete", { threadId });
          return "deleted";
        } catch (err) {
          const { message } = err as Error;
          if (GONE.test(message)) return "gone";
          console.error("deleting a run of a Codex session failed:", message);
          return LOCKED.test(message) ? "kept" : "failed";
        }
      }),
    );

  /** Codex does not know the session: another Codex deleted it. Its runs go too, then their links. */
  async function lost(id: string) {
    const saved = ctx.settings.get(id);
    const links = validLinks(saved?.codexForks);
    if (!Object.keys(links).length || ctx.session(id)) return;
    const ends = await forgetRuns(links);
    // No thread there: this can be another CODEX_HOME. The links are the only proof, so they stay.
    if (ends.includes("failed") || ends.every((e) => e === "gone")) return;
    // A worker stays in the list of its coordinator until that one removes it.
    ctx.saveSettings(() => (saved?.coordinatorId ? ctx.settings.set(id, { codexForks: undefined }) : ctx.settings.delete([id])));
    if (ends.includes("kept")) ctx.broadcast({ type: "sessions.changed" });
  }

  const readThread = (id: string) =>
    server.request<{ thread: Thread }>("thread/read", { threadId: id }).catch(async (err) => {
      if (!GONE.test((err as Error).message)) throw failure(err);
      await lost(id);
      return undefined;
    });

  /** Sessions with runs that a list lacked: asked for once, until a list has them again. */
  const asked = new Set<string>();
  async function findLost(listed: ReadonlyMap<string, unknown>) {
    for (const id of listed.keys()) asked.delete(id);
    for (const [id, l] of ctx.settings.entries()) {
      if (listed.has(id) || asked.has(id) || ctx.session(id) || !Object.keys(validLinks(l.codexForks)).length) continue;
      // It starts no Codex.
      if (isOff() || !server.running()) return;
      asked.add(id);
      await readThread(id).catch(() => asked.delete(id));
    }
  }

  async function forget(id: string) {
    const links = validLinks(ctx.settings.get(id)?.codexForks);
    const remove = () => server.request("thread/delete", { threadId: id });
    // One without a turn has no file: an app-server started since does not know it.
    await remove().catch((err: Error) => (ATTACHED.test(err.message) ? forgetForks(id).then(remove) : Promise.reject(err))).catch(async (err) => {
      const { message } = err as Error;
      if (GONE.test(message)) return;
      throw FORKED.test(message) ? new EngineError("codex_failed", blockText(await forksOf(id))) : failure(err);
    });
    meta.delete(id);
    fresh.delete(id);
    await forgetRuns(links);
  }

  /**
   * The sessions that hold a turn made in `id` or in a subagent of it: Codex then deletes nothing of it. Ids are ordered by time, so a turn of a thread was made
   * there when it is younger than the thread. A fork that took all of another fork holds that one too, also when no turn was made there. Codex tells the source of a fork only when the fork is read, and not once a fork between them is gone: that one
   * still starts with the same turn.
   */
  async function forksOf(id: string): Promise<{ title: string; sub: boolean }[]> {
    if (!(await read(id))) return [];
    const turnIds = (threadId: string, max?: number) => pages(server, "thread/turns/list", { threadId, itemsView: "notLoaded", sortDirection: "asc", limit: max ?? PAGE }, max).then((turns) => turns.map((t): string => t.id), (): string[] => []);
    const roots = [id, ...(await attachedTo(id)).map((t) => t.id)];
    const below = (await Promise.all(roots.map((root) => every({ ancestorThreadId: root, sourceKinds: CHILD_KINDS })))).flat().map((t) => t.id);
    const family = new Map((await Promise.all([...roots, ...below].map(async (threadId) => [threadId, await turnIds(threadId)] as const))));
    const found: { title: string; sub: boolean }[] = [];
    // An Aside that is not kept is deleted with its owner.
    const links = allForks();
    const later = (await every({ sourceKinds: SOURCES })).filter((t) => t.id > id && !isInlineThread(t.id, links) && !ctx.settings.get(t.id)?.ownerId);
    const look = async (t: Thread) => {
      const from = await server.request<{ thread: Thread }>("thread/read", { threadId: t.id }).then((r) => r.thread.forkedFromId, () => undefined);
      const [first] = await turnIds(t.id, 1);
      if (!first) return;
      const near = [...family].filter(([threadId, turns]) => from === threadId || turns[0] === first);
      if (!near.length) return;
      const held = await turnIds(t.id);
      const of = near.find(([threadId, turns]) => {
        const edge = turns.filter((turn) => turn < threadId).at(-1);
        return held.some((turn) => (from === threadId ? turn < t.id && (turn > threadId || turn === edge) : turn > threadId && turns.includes(turn)));
      });
      if (of) found.push({ title: titleOf(t), sub: of[0] !== id });
    };
    for (let at = 0; at < later.length; at += PAGE) await Promise.all(later.slice(at, at + PAGE).map(look));
    return found;
  }

  function blockText(forks: { title: string; sub: boolean }[]) {
    const [first] = forks;
    if (!first) return "Codex cannot delete this session: another session was forked from it and needs its history. Archive this session instead.";
    const more = forks.length - 1;
    return `Codex cannot delete this session: "${first.title}"${more ? ` and ${more} more ${more === 1 ? "session" : "sessions"}` : ""} ${more ? "were" : "was"} forked from ${first.sub ? "a subagent of it" : "it"} and ${more ? "need" : "needs"} its history. Delete ${more ? "the forks" : "the fork"} first, or archive this session.`;
  }

  /**
   * A fork of a session, of its whole turns: those before the turn that the prompt `before` started, else before the running one. Read-only like a new
   * thread until its first turn. `none`: what the user reads when no turn is left.
   */
  async function forkThread(owner: Session, name: string | undefined, o: { before?: string; none?: string } = {}): Promise<{ id: string } | { unavailable: string }> {
    const { id: threadId, cwd } = owner;
    const stored = await read(threadId);
    const source = stored ? titleOf(stored) : NEW;
    const turns = await readTurns(server, threadId).catch((err) => (GONE.test((err as Error).message) || EMPTY.test((err as Error).message) ? [] : Promise.reject(failure(err))));
    const last = turns.at(-1);
    let at = last?.status === "inProgress" ? turns.length - 1 : turns.length;
    if (o.before) {
      at = turns.findIndex((turn) => promptsOf(turn).includes(o.before!));
      if (at < 0) return { unavailable: "Codex never read this message; there is nothing to fork from." };
      if (!startedBy(turns[at]!, o.before!)) return { unavailable: "This message joined a running turn. Codex forks whole turns: fork from the prompt that started it." };
    } else if (!at) return { unavailable: o.none ?? "The session has no messages to fork yet" };
    const { thread } = await call<{ thread: Thread }>("thread/fork", { threadId, cwd, excludeTurns: true, ...START_POLICY, config: THREAD_CONFIG, ...(at < turns.length && { beforeTurnId: turns[at]!.id }) });
    const { id } = thread;
    const title = name ?? `${source} (fork)`;
    try {
      await call("thread/name/set", { threadId: id, name: title });
    } catch (err) {
      // Not usable: it is not left behind.
      await forget(id).catch(() => {});
      throw err;
    }
    return { id };
  }

  /** A stored thread that is a session of the user's in an allowed folder: no subagent, no Fork run and no inline task. */
  async function read(id: string): Promise<(Thread & { cwd: string }) | undefined> {
    if (isOff()) throw new EngineError("engine_off", CODEX_OFF);
    if (!wanted(ctx.settings.entries().map(([k]) => k))) return undefined;
    const r = await readThread(id);
    const cwd = r && !isInlineThread(id) && !r.thread.parentThreadId && !r.thread.attachedToThreadId ? ctx.allowed(r.thread.cwd) : undefined;
    if (!cwd) return undefined;
    accounts.learn(id, r!.thread.modelProvider);
    meta.set(id, { cwd, title: titleOf(r!.thread) });
    return { ...r!.thread, cwd };
  }

  /** A session rebuilt from its stored turns. Not resumed: that takes the thread from a Codex CLI that has it open. */
  async function restore(id: string): Promise<Session | undefined> {
    const thread = await read(id);
    if (!thread || ctx.isRemoving(thread.cwd)) return undefined;
    const [turns] = await Promise.all([readTurns(server, id), config.learn(thread.cwd)]);
    const history: CodexHistory = { turns, children: await readChildren(server, id, turns, allForks()) };
    const saved = ctx.settings.get(id);
    const opts = ctx.sessionOpts({ model: isModel(saved?.model) ? saved.model : undefined, permissionMode: modeOf(saved?.permissionMode), effort: effortOf(saved?.effort) });
    return ctx.track(Session.restore(id, thread.cwd, history as never, { ...opts, engine, idleSince: thread.updatedAt * 1000 }));
  }

  /** Codex answered a list once. */
  let answered = false;
  let failedAt = 0;
  /** The last answer: shown while Codex does not give a new one. */
  let last: Row[] = [];
  let late: Promise<unknown> | undefined;
  async function readList(folders: string[]): Promise<Row[]> {
    const rows = new Map<string, Row>();
    const links = allForks();
    for (const archived of [false, true]) {
      // Without `modelProviders` Codex leaves out those of another provider. Its first answer also finds files its database does not know.
      const threads = (await pages(server, "thread/list", { cwd: folders, archived, sourceKinds: SOURCES, modelProviders: [], sortKey: "updated_at", limit: PAGE, ...(answered && { useStateDbOnly: true }) }, MAX_PAGES)) as Thread[];
      for (const t of threads) {
        const cwd = ctx.allowed(t.cwd);
        if (cwd && folders.includes(cwd) && !t.parentThreadId && owns(t.id) && !isInlineThread(t.id, links)) rows.set(t.id, { id: t.id, cwd, title: titleOf(t), updated: t.updatedAt * 1000, archived });
      }
    }
    return [...rows.values()];
  }
  /** The threads of these folders. A late answer is told with `sessions.changed`; before Codex's first one the list does not wait. */
  async function listThreads(folders: string[]): Promise<Row[]> {
    if (!server.running() && Date.now() - failedAt < LIST_RETRY_MS) return last;
    const reading = readList(folders).then(
      (rows) => {
        answered = true;
        void findLost(new Map(rows.map((r) => [r.id, r])));
        for (const r of rows) (meta.set(r.id, { cwd: r.cwd, title: r.title }), fresh.delete(r.id));
        return (last = rows);
      },
      (err: Error) => {
        failedAt = Date.now();
        console.error("listing Codex sessions failed:", err.message);
        return undefined;
      },
    );
    let timer: NodeJS.Timeout | undefined;
    const waited = new Promise<"late">((r) => (timer = setTimeout(r, answered ? LIST_WAIT_MS : 0, "late")));
    const rows = await Promise.race([reading, waited]).finally(() => clearTimeout(timer));
    if (rows !== "late") return rows ?? last;
    late ??= reading.then((r) => r && ctx.broadcast({ type: "sessions.changed" })).finally(() => (late = undefined));
    return last;
  }

  /** A session on a new thread, known here and saved; undefined when the folder is being removed. */
  async function make(cwd: string, settings: () => Parameters<EngineCatalogue["create"]>[1]): Promise<Session | undefined> {
    const tools = await toolParams(server, cwd, ctx.sessionOpts(settings())).catch((err) => Promise.reject(failure(err)));
    const result = await call<{ thread?: { id?: unknown }; modelProvider?: unknown; instructionSources?: string[] }>("thread/start", { cwd, ...START_POLICY, config: THREAD_CONFIG, ...tools });
    const id = result?.thread?.id;
    if (typeof id !== "string" || !isCodexId(id)) throw new EngineError("codex_failed", "Codex started a thread without an id claude-ui knows");
    accounts.learn(id, result.modelProvider);
    if (result.instructionSources) server.instructions.set(id, result.instructionSources);
    if (ctx.isRemoving(cwd) || !existsSync(cwd)) {
      await forget(id);
      return undefined;
    }
    const opts: SessionOpts = { ...ctx.sessionOpts(settings()), engine };
    const s = new Session(cwd, opts, { id });
    meta.set(id, { cwd, title: NEW });
    fresh.add(id);
    // Saved now: a restart needs the mode, and the entry makes the next list ask Codex. No `fields`: only a session without an entry is saved.
    opts.onSettings?.(s.run.settings() as SessionSettings, id, []);
    ctx.addProject(cwd);
    return s;
  }

  /** `/clear`: a new session with the settings of the cleared one. Not tracked here: `onCleared` tracks it. */
  engine.createHeir = make;

  const requests: NonNullable<EngineCatalogue["requests"]> = {
    "codex.status": async (_msg, reply) => reply(await server.check()),
    "codex.account": async (msg, reply) => reply(await accounts.read({ start: (msg as { start?: unknown }).start === true }).catch(refuse)),
    "codex.login": async (msg, reply, _fail, at) => reply(await accounts.login(msg as Parameters<typeof accounts.login>[0], { local: !!at?.local }).catch(refuse)),
    "codex.loginCancel": async (msg, reply) => (await accounts.cancel((msg as { loginId?: unknown }).loginId), reply({})),
    "codex.logout": async (_msg, reply) => reply(await accounts.logout().catch(refuse)),
  };
  const whileOn = (request: EngineRequest): EngineRequest => async (msg, reply, fail, at) => (isOff() ? fail("engine_off", CODEX_OFF) : request(msg, reply, fail, at));

  return {
    engine,
    off,
    refuseSettings: (patch) => {
      const now = ctx.appSettings.get();
      const next = { ...now, codex: { ...now.codex, ...patch.codex } };
      const turnsOff = !isOff(now) && isOff(next);
      const why = (turnsOff || (oneShots > 0 && next.codex.path !== now.codex.path)) && busy();
      if (why) return { code: "codex_busy", message: why };
      return turnsOff && server.helping() ? { code: "codex_busy", message: "Codex is downloading a plugin or marketplace. Wait until that is done." } : undefined;
    },
    config,
    listScope: "folders",
    ownsId: isCodexId,
    isLocal: async (id) => meta.has(id),
    knownIds: async () => [...meta.keys()],
    entry: () => ({ engine: engine.name, capabilities: CODEX_CAPABILITIES, permissionModes: engine.permissionModes({ allowBypass: ctx.allowBypass }) }),
    startMode: async () => "default",
    create: async (cwd, initial) => {
      // The mode, the model and the effort go with each turn.
      const s = await make(cwd, () => initial);
      return s && ctx.track(s);
    },
    list: async (lctx) => {
      const { linked, links } = lctx.read();
      const folders = lctx.folders ?? [];
      const rows = folders.length && wanted(linked.keys()) ? await listThreads(folders) : [];
      return {
        // `meta` knows what changed since the last answer: a deleted session is not in it, a new name is.
        items: rows.filter((r) => meta.has(r.id)).map((r) => {
          const saved = linked.get(r.id);
          const open = ctx.session(r.id);
          const info = open?.info() ?? { id: r.id, cwd: r.cwd, state: "closed" as const, model: saved?.model ?? "default", permissionMode: modeOf(saved?.permissionMode), effort: effortOf(saved?.effort), permissionModes: engine.permissionModes({ allowBypass: ctx.allowBypass }), capabilities: CODEX_CAPABILITIES, engine: engine.name };
          return { ...info, title: meta.get(r.id)!.title, lastActivity: r.updated, archived: r.archived, transcript: true, ...(!open?.live() && { live: false as const }), ...links(r.id) };
        }),
        // A list of folders proves no delete.
        keep: owns,
      };
    },
    restore,
    locate: async (id, live) => {
      const cwd = live?.cwd ?? ctx.allowed(meta.get(id)?.cwd ?? (await read(id))?.cwd);
      return cwd ? { cwd, transcript: false } : undefined;
    },
    stored: async (id) => {
      if (isOff()) throw new EngineError("engine_off", CODEX_OFF);
      // No prompt yet: Codex keeps nothing of it.
      if (fresh.has(id)) return undefined;
      const cwd = (await readThread(id))?.thread.cwd;
      if (!cwd) return undefined;
      // `thread/read` does not say it.
      const archived = (await pages(server, "thread/list", { cwd: [cwd], archived: true, sourceKinds: SOURCES, modelProviders: [], limit: PAGE }, MAX_PAGES)) as Thread[];
      return { cwd, archived: archived.some((t) => t.id === id) };
    },
    title: async (s) => meta.get(s.id)?.title ?? NEW,
    rename: async (id, cwd, title) => {
      needsTurn(id);
      const name = () => server.request("thread/name/set", { threadId: id, name: title });
      await name()
        .catch(async (err) => {
          // Codex names no archived thread.
          if (!GONE.test((err as Error).message)) throw err;
          await server.request("thread/unarchive", { threadId: id }).catch(() => Promise.reject(err));
          await name().finally(() => server.request("thread/archive", { threadId: id }));
        })
        .catch((err) => Promise.reject(failure(err)));
      meta.set(id, { cwd, title });
    },
    archive: async (id, _cwd, archived) => {
      needsTurn(id);
      const s = ctx.session(id);
      // Codex ends what runs in a thread it archives.
      if (archived && s && (s.info().state !== "idle" || s.working())) throw new Error("Stop the session before you archive it.");
      await call(archived ? "thread/archive" : "thread/unarchive", { threadId: id });
    },
    delete: (id) => forget(id),
    deleteBlock: async (id) => {
      const forks = await forksOf(id);
      if (forks.length) return blockText(forks);
      return (await attachedForks(id)).foreign ? FOREIGN : undefined;
    },
    forkForAside: async (owner, title) => {
      const fork = await forkThread(owner, title, { none: "An aside needs a message in this session first" });
      return "id" in fork ? { ...fork, mode: "dontAsk" } : fork;
    },
    fork: (owner, opts) => forkThread(owner, opts?.title, { before: opts?.before }),
    // A leftover Aside does not start Codex, and keeps its link while Codex is off: else its thread would stay in Codex for ever.
    deferCleanup: () => isOff() || !server.running(),
    onServerUp: (cb) => server.onUp(cb),
    quickCompact: async () => ({ unavailable: gapReason(CODEX_SUPPORT.quickCompact)! }),
    commands: async () => CODEX_COMMANDS,
    memoryFiles: async (cwd, s) => {
      const home = server.env().CODEX_HOME || join(server.env().HOME || homedir(), ".codex");
      // A loaded thread: what Codex read for it. Else the files it would read.
      const told = s && server.instructions.get(s.id);
      if (!told) return codexMemoryOnDisk(home, cwd);
      return once(told.map((path) => ({ path, scope: dirname(path) === home ? ("user" as const) : ("project" as const) })));
    },
    agents: async () => ({ agents: [] }),
    oneShot: async (r) => {
      oneShots++;
      return codexOneShot(server, accounts, r).finally(() => oneShots--);
    },
    models: async (cwd) => {
      const { data } = await call<{ data: { model: string; displayName: string; description: string; hidden: boolean; isDefault: boolean }[] }>("model/list", {});
      const shown = data.filter((m) => !m.hidden);
      const usual = shown.find((m) => m.isDefault)?.displayName;
      const effort = (row?: object) => {
        const levels = levelsOf(row);
        return levels.length ? { supportsEffort: true, supportedEffortLevels: levels } : {};
      };
      // The configured model can be another than Codex's own default.
      const configured = await defaults(server, cwd).then((d) => data.find((m) => m.model === d.model), () => undefined);
      return [
        { value: "default", displayName: usual ? `Default (${usual})` : "Default", description: "The model of Codex's configuration.", supportsAutoMode: true, ...effort(configured) },
        ...shown.map((m) => ({ value: m.model, displayName: m.displayName, description: m.description, supportsAutoMode: true, ...effort(m) })),
      ];
    },
    requests: Object.fromEntries(Object.entries(requests).map(([type, request]) => [type, whileOn(request!)])),
    usage: () => (isOff() ? null : (usage.refresh(), usage.current())),
    settingsChanged: (before, after) => {
      const was = isOff(before);
      const is = isOff(after);
      if (before.codex.path === after.codex.path && was === is) return;
      answered = false;
      failedAt = 0;
      void server.reset();
      if (was === is) return;
      ctx.broadcast({ type: "sessions.changed" });
      if (is) return;
      // What waited: queued messages and worker notices. Leftover Asides wait for the process.
      ctx.signedIn(engine.name);
    },
    close: () => server.close(),
  };
}
