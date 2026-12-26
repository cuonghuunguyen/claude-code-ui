// The Codex catalogue (docs/spec.md "Codex engine"): creates, lists, restores, renames, archives and deletes the threads of the daemon's app-server, also those of the Codex CLI.
import { existsSync } from "node:fs";
import { CODEX_ID, EFFORTS, gapReason, type Effort, type PermissionMode } from "@claude-ui/protocol";
import { EngineError, isModel, type CatalogueContext, type EngineCatalogue, type EngineRequest, type Settings } from "./engine-catalogue.ts";
import { createCodexAccounts } from "./codex-account.ts";
import { CODEX_CAPABILITIES, CODEX_COMMANDS, CODEX_SUPPORT, createCodexEngine, defaults, GONE, levelsOf, LOCKED, OPEN_ELSEWHERE, pages, readTurns, type CodexEngine } from "./codex-engine.ts";
import { START_POLICY, THREAD_CONFIG } from "./codex-modes.ts";
import { CODEX_OFF, CodexError, type CodexServer } from "./codex-server.ts";
import { toolParams } from "./codex-tools.ts";
import { Session, type SessionOpts, type SessionSettings } from "./session.ts";

export const isCodexId = (id: string) => CODEX_ID.test(id);

const NOT_YET = "Not in this version of claude-ui yet.";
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

type Thread = { id: string; cwd: string; name?: string | null; preview?: string; updatedAt: number; parentThreadId?: string | null; modelProvider?: string };
type Row = { id: string; cwd: string; title: string; updated: number; archived: boolean };

/** `owns`: the id is a Codex one: it has the shape, and no Claude transcript has it. `isOff`: Codex is turned off with these settings (default: the ones of now). */
export function createCodexCatalogue(ctx: CatalogueContext, server: CodexServer, owns: (id: string) => boolean, isOff: (settings?: Settings) => boolean): EngineCatalogue {
  /** Each session this daemon listed, created or opened. */
  const meta = new Map<string, { cwd: string; title: string }>();
  const busy = () => [...ctx.liveSessions()].some((s) => s.info().engine === engine.name && (["running", "needs_input"].includes(s.info().state) || s.working()));
  const off = () => (isOff() ? { code: "engine_off", message: CODEX_OFF } : undefined);
  const accounts = createCodexAccounts(
    server,
    (r) => ctx.broadcast({ type: "codex.account", ...r }),
    busy,
    () => ctx.signedIn(engine.name),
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
  );
  /** Run when Codex is turned on. */
  const ups: (() => void)[] = [];
  /** Created here, without a turn that Codex took: a prompt it refused counts for nothing. */
  const fresh = new Set<string>();
  server.onGlobal("turn/started", (p) => void fresh.delete(p.threadId));
  /** Codex takes a name or the archive for a thread without a turn, but never lists it. */
  const needsTurn = (id: string) => {
    if (fresh.has(id)) throw new Error("Send a prompt first: Codex keeps no session without one.");
  };
  const refuse = (err: unknown) => Promise.reject(failure(err));
  const unavailable = async () => ({ unavailable: NOT_YET });
  const call = <T>(method: string, params: object) => server.request<T>(method, params).catch((err) => Promise.reject(failure(err)));
  /** Codex is used here. Otherwise nothing starts it. */
  const wanted = (ids: Iterable<string>) => !isOff() && (server.running() || ctx.appSettings.get().sessions.engine === "codex" || [...ids].some((id) => isCodexId(id) && owns(id)));

  const titleOf = (t: Thread) => t.name || t.preview?.split("\n").find((l) => l.trim())?.trim().slice(0, 80) || NEW;
  /** The saved mode when this daemon offers it, else `default`: never a wider one. */
  const modeOf = (saved: string | undefined): PermissionMode => engine.permissionModes({ allowBypass: ctx.allowBypass }).find((m) => m === saved) ?? "default";
  /** A level that the model lacks is told and dropped by the next prompt. */
  const effortOf = (saved: string | undefined): Effort => EFFORTS.find((e) => e === saved) ?? "default";

  async function forget(id: string) {
    // One without a turn has no file: an app-server started since does not know it.
    await server.request("thread/delete", { threadId: id }).catch((err) => (GONE.test((err as Error).message) ? undefined : Promise.reject(failure(err))));
    meta.delete(id);
    fresh.delete(id);
  }

  /** A stored thread that is a session of the user's in an allowed folder. */
  async function read(id: string): Promise<(Thread & { cwd: string }) | undefined> {
    if (isOff()) throw new EngineError("engine_off", CODEX_OFF);
    if (!wanted(ctx.settings.entries().map(([k]) => k))) return undefined;
    const r = await server.request<{ thread: Thread }>("thread/read", { threadId: id }).catch((err) => (GONE.test((err as Error).message) ? undefined : Promise.reject(failure(err))));
    const cwd = r && !r.thread.parentThreadId ? ctx.allowed(r.thread.cwd) : undefined;
    if (!cwd) return undefined;
    accounts.learn(id, r!.thread.modelProvider);
    meta.set(id, { cwd, title: titleOf(r!.thread) });
    return { ...r!.thread, cwd };
  }

  /** A session rebuilt from its stored turns. Not resumed: that takes the thread from a Codex CLI that has it open. */
  async function restore(id: string): Promise<Session | undefined> {
    const thread = await read(id);
    if (!thread || ctx.isRemoving(thread.cwd)) return undefined;
    const turns = await readTurns(server, id);
    const saved = ctx.settings.get(id);
    const opts = ctx.sessionOpts({ model: isModel(saved?.model) ? saved.model : undefined, permissionMode: modeOf(saved?.permissionMode), effort: effortOf(saved?.effort) });
    return ctx.track(Session.restore(id, thread.cwd, turns as never, { ...opts, engine, idleSince: thread.updatedAt * 1000 }));
  }

  /** Codex answered a list once. */
  let answered = false;
  let failedAt = 0;
  /** The last answer: shown while Codex does not give a new one. */
  let last: Row[] = [];
  let late: Promise<unknown> | undefined;
  async function readList(folders: string[]): Promise<Row[]> {
    const rows = new Map<string, Row>();
    for (const archived of [false, true]) {
      // Without `modelProviders` Codex leaves out those of another provider. Its first answer also finds files its database does not know.
      const threads = (await pages(server, "thread/list", { cwd: folders, archived, sourceKinds: SOURCES, modelProviders: [], sortKey: "updated_at", limit: PAGE, ...(answered && { useStateDbOnly: true }) }, MAX_PAGES)) as Thread[];
      for (const t of threads) {
        const cwd = ctx.allowed(t.cwd);
        if (cwd && folders.includes(cwd) && !t.parentThreadId && owns(t.id)) rows.set(t.id, { id: t.id, cwd, title: titleOf(t), updated: t.updatedAt * 1000, archived });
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
    const result = await call<{ thread?: { id?: unknown }; modelProvider?: unknown }>("thread/start", { cwd, ...START_POLICY, config: THREAD_CONFIG, ...tools });
    const id = result?.thread?.id;
    if (typeof id !== "string" || !isCodexId(id)) throw new EngineError("codex_failed", "Codex started a thread without an id claude-ui knows");
    accounts.learn(id, result.modelProvider);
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
      return !isOff(now) && isOff(next) && busy() ? { code: "codex_busy", message: "A Codex session is running. Stop it first." } : undefined;
    },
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
    // Off: the link of a leftover Aside stays, else its thread would stay in Codex for ever.
    deferCleanup: () => isOff(),
    onServerUp: (cb) => void ups.push(cb),
    forkForAside: unavailable,
    fork: unavailable,
    quickCompact: async () => ({ unavailable: gapReason(CODEX_SUPPORT.quickCompact)! }),
    commands: async () => CODEX_COMMANDS,
    agents: async () => ({ agents: [] }),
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
      // What waited: leftover Asides, queued messages and worker notices.
      for (const cb of ups) cb();
      ctx.signedIn(engine.name);
    },
    close: () => server.close(),
  };
}
