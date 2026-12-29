// The OpenCode Engine catalogue (docs/spec.md "OpenCode engine"): OpenCode's server, its stored sessions and its provider state, moved out of server.ts.
import { openCodeMemory } from "./memory-files.ts";
import { sharedDecisionLog } from "./auto-mode-log.ts";
import { autoOptionsOf } from "./opencode-auto-mode.ts";
import { API_KEY_CACHE_MS, SUBSCRIPTION_CACHE_MS } from "./cold-cache.ts";
import { randomUUID } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { EFFORTS, type ClientMessage, type ModelInfo, type PermissionMode, type SessionListItem } from "@claude-ui/protocol";
import { EngineError, isModel, type CatalogueContext, type CatalogueList, type EngineCatalogue, type EngineRequest, type ListCtx, type SavedSession, type Settings } from "./engine-catalogue.ts";
import type { OpenCodeShells } from "./opencode-shells.ts";
import { brokenState, createOpenCodeEngine, loadOpenCodeHistory, OPENCODE_CAPABILITIES, OPENCODE_MODES, openCodeModels, primaryAgents, ProviderStateBroken, type ForkLink, type InlineLink, type OpenCodeMcpRoute } from "./opencode-engine.ts";
import { createFolderReloads } from "./folder-reload.ts";
import { forkAt } from "./opencode-fork.ts";
import { oneShot1 } from "./opencode-oneshot.ts";
import { createOpenCodeMcpConfig } from "./opencode-config-mcp.ts";
import { createOpenCodeSkillsConfig } from "./opencode-config-skills.ts";
import { createOpenCodePluginsConfig } from "./opencode-config-plugins.ts";
import { checkLogin, listProviders, loginError } from "./opencode-providers.ts";
import { createOpenCodeServer, OpenCodeError, OpenCodeHttpError, type OpenCodeServer } from "./opencode-server.ts";
import { capOf, fitCap, writeDigestFiles } from "./quick-compact.ts";
import { oc1DigestEvents, openCode1Summarise, openCodeDigestDir } from "./quick-compact-opencode.ts";
import type { OpenCodeMessage } from "./opencode-parts.ts";
import { checkSchema, compactRows, Moved, OPENCODE_DB_VERSION, openOpenCodeDb, writeCompact } from "./quick-compact-opencode-db.ts";
import { ascending } from "./opencode-id.ts";
import { configDir } from "./token.ts";
import { mapLimit } from "./session-scan.ts";
import { Session, type SessionOpts, type SessionSettings } from "./session.ts";

/** The longest `session.list` waits for the OpenCode server (it may start, or hang, for the first list). */
const OPENCODE_LIST_WAIT_MS = 3000;
/** An OpenCode session id: it reaches a request path, so only this shape does. */
export const OPENCODE_ID = /^ses_[A-Za-z0-9]+$/;
/** OpenCode is wanted for a session list: the last created session was OpenCode's, or `sessions.json` has an OpenCode session (a stored one of any folder). */
export const openCodeWanted = (engine: string, linked: Map<string, SavedSession>) => engine === "opencode" || [...linked.keys()].some((id) => OPENCODE_ID.test(id));
type OpenCodeSessionRow = { id: string; directory: string; title: string; time: { created: number; updated: number; archived?: number } };
/** The context window quick compact assumes for a model OpenCode does not know the limit of. */
export const OPENCODE_WINDOW = 128_000;
const OPENCODE_RESTART_BUSY = "OpenCode is busy: a turn runs, a login waits or a session is being created. Restart it when that is done.";
const PROVIDERS_BROKEN_BUSY = "OpenCode's provider list is broken. It is reloaded when no OpenCode turn runs: press Retry then.";

export type OpenCodeCatalogueOpts = {
  /** Test seam: `command` replaces the PATH lookup of `opencode` (argv prefix), `env` is added to the OpenCode child's environment. */
  server?: { command?: string[]; env?: () => NodeJS.ProcessEnv; startTimeoutMs?: number; /** The server to use instead of a new one (opencode-catalogues.ts shares one between both adapters). */ instance?: OpenCodeServer; /** How long `session.list` waits for OpenCode (default 3 s). */ listWaitMs?: number; /** How long the MCP servers dialog waits for OpenCode before it shows the servers as pending (default 3 s). */ mcpWaitMs?: number; /** Test seam of the MCP sign-in: whether OpenCode can listen on a port. */ portUsable?: (port: number) => Promise<boolean> };
  /** How OpenCode reaches the daemon's MCP route (the route itself stays in server.ts). */
  mcp: OpenCodeMcpRoute;
  /** Run in background for the model's Bash calls (opencode-shells.ts); without it that feature is off (tests, standalone). */
  shells?: OpenCodeShells;
};

export function createOpenCodeCatalogue(ctx: CatalogueContext, o: OpenCodeCatalogueOpts): EngineCatalogue {
  const { appSettings, settings } = ctx;
  /** The OpenCode server: started on first use (docs/spec.md "OpenCode engine"), stopped with the daemon. */
  const openCode = o.server?.instance ?? createOpenCodeServer({ path: () => appSettings.get().opencode.path, ...o.server });
  /** Directory and title of each OpenCode session this daemon listed, created or opened. */
  const openCodeMeta = new Map<string, { cwd: string; title: string }>();
  /** Ids of the temporary sessions of `oneShot`: never listed. */
  const transient = new Set<string>();
  const openCodeFail = (err: unknown) => (err instanceof OpenCodeError ? { code: err.code, message: err.message } : { code: "opencode_failed", message: (err as Error).message });
  /** The inline task sessions of session `id` (sessions.json `inlineOf`). */
  const inlinesOf = (id: string): InlineLink[] => settings.entries().flatMap(([inlineId, l]) => (l.inlineOf?.sessionId === id ? [{ inlineId, callId: l.inlineOf.callId, ...(l.inlineOf.denied && { denied: l.inlineOf.denied }) }] : []));
  /** The forks of the Fork runs of session `id` (sessions.json). */
  const forksOf = (id: string): ForkLink[] => settings.entries().flatMap(([forkId, l]) => (l.forkOf?.sessionId === id ? [{ forkId, callId: l.forkOf.callId, prefix: l.forkOf.prefix }] : []));
  const openCodeEngine = createOpenCodeEngine(openCode, {
    onTitle: (id, title) => {
      const m = openCodeMeta.get(id);
      if (!m || m.title === title) return;
      openCodeMeta.set(id, { ...m, title });
      ctx.broadcast({ type: "sessions.changed" });
    },
    mcp: o.mcp,
    visualizeOn: () => appSettings.get().chat.visualize,
    onFork: (id, forkOf) => ctx.saveSettings(() => settings.set(id, { forkOf })),
    forksOf,
    onInline: (id, inlineOf) => ctx.saveSettings(() => settings.set(id, { inlineOf })),
    inlinesOf,
    autoModel: () => appSettings.get().opencode.autoModel,
    autoOptions: () => autoOptionsOf(appSettings.get().opencode),
    autoLog: sharedDecisionLog(() => appSettings.get().opencode),
    autoLogSettings: () => appSettings.get().opencode,
    oneShot: (r) => oneShot1(openCode, r, transient),
    shells: o.shells,
  });
  /** A config change saved while a session of its folder ran: the folder is reloaded when they are idle, then the dialogs are told (docs/spec.md "Config dialogs"). A stopped server reads the files when it starts. */
  const reloads = createFolderReloads({ reload: async (cwd) => !openCode.running() || openCodeEngine.repairFolder(cwd), changed: (kind, cwd) => ctx.broadcast({ type: "config.changed", kind, cwd }) });
  const ownsId = (id: string) => OPENCODE_ID.test(id);
  const sessionOpts = (initial: Partial<SessionSettings>) => ({ ...ctx.sessionOpts(initial), engine: openCodeEngine });

  const busy = (reason: string) => Object.assign(new Error(reason), { code: "quick_compact_busy" });
  /** What quick compact digests of a session: its events, the model of its last reply and that model's window. Undefined: nothing to digest. */
  async function digestInput(source: Session, messages: OpenCodeMessage[]) {
    const { earlier, events } = oc1DigestEvents(messages);
    if (!events.length) return undefined;
    const last = messages.map((m) => m.info).filter((i) => i.role === "assistant" && i.providerID && i.modelID).at(-1);
    const model = last ? { providerID: last.providerID!, modelID: last.modelID! } : undefined;
    const window = (model && (await openCodeEngine.contextLimit(model.providerID, model.modelID, source.cwd))) || OPENCODE_WINDOW;
    const title = openCodeMeta.get(source.id)?.title ?? "New session";
    const digest = (outDir: string) => fitCap({ sessionId: source.id, title, transcript: `OpenCode session ${source.id} (open it in claude-ui; no file)`, outDir, ...(earlier && { earlier }), events }, capOf(window), openCode1Summarise(openCode, { cwd: source.cwd, fallback: model }));
    return { model, title, digest };
  }

  /**
   * The database an in-place quick compact writes (quick-compact-opencode-db.ts), opened, or why it cannot: the running server's version is not a checked one,
   * `OPENCODE_DB` points elsewhere, `node:sqlite` is missing, or the tables or the session row do not match. Never throws.
   */
  async function inPlaceDb(source: Session): Promise<{ db: DatabaseSync } | { reason: string }> {
    // A stopped server starts here (the version is the running server's); a start that fails is a reason like any other.
    const version = openCode.version() ?? (await openCode.ensure().then(() => openCode.version(), () => undefined));
    if (!version) return { reason: "OpenCode is not running" };
    if (!OPENCODE_DB_VERSION.test(version)) return { reason: `in place is checked on OpenCode 1.19 only, this is ${version}` };
    if (openCode.dbOverride()) return { reason: "OPENCODE_DB is set" };
    const data = await openCode.dataDir();
    if (!data) return { reason: "OpenCode's data folder is unknown" };
    let db: DatabaseSync | undefined;
    try {
      db = await openOpenCodeDb(join(data, "opencode.db"));
      checkSchema(db, source.id);
      return { db };
    } catch (e) {
      db?.close();
      return { reason: (e as Error).message };
    }
  }

  /** Quick compact in place (`quickCompactInPlace`): the session keeps its id, so its workers and background subagents keep reporting to it. Closes `db`. */
  async function compactInPlace(source: Session, db: DatabaseSync) {
    // A folder per compact: an earlier digest, folded into this one, still names its own files.
    const outDir = join(openCodeDigestDir(source.id), randomUUID());
    let result: { tokens: number; summarised: boolean } | undefined;
    try {
      // The digest is built under the session's queue lock: a prompt sent meanwhile waits and is not in the digest.
      const done = await source.compactInPlace(async () => {
        const history = await loadOpenCodeHistory(openCode, source.id, source.cwd, []);
        if (history.busy) throw busy("Turn running");
        if (history.revert) throw busy("An undo is pending in this session: send a message or redo first");
        const input = await digestInput(source, history.messages);
        const after = history.messages.at(-1)?.info.id;
        if (!input || !after) return undefined;
        const digest = await input.digest(outDir);
        writeDigestFiles(outDir, digest.files);
        result = { tokens: digest.tokens, summarised: digest.summarised };
        return {
          digest: digest.text,
          tokens: digest.tokens,
          append: async () => {
            // OpenCode may have started a turn (a background subagent's report) while the digest was built: the write re-checks the last message too.
            const status = await openCode.request<Record<string, { type?: string }>>("/session/status", { directory: source.cwd });
            const st = status[source.id]?.type;
            if (st && st !== "idle") throw busy("Turn running");
            const ids = () => ({ user: ascending("msg"), assistant: ascending("msg"), compaction: ascending("prt"), text: ascending("prt") });
            const rows = writeCompact(db, source.id, after, (last) => compactRows({ lastUser: last.user, lastAssistant: last.assistant, digest: digest.text, tokens: digest.tokens, now: last.now, ids: ids() }));
            return { summary: rows.compaction.id, ack: rows.assistant.id };
          },
        };
      });
      if (!done || !result) {
        rmSync(outDir, { recursive: true, force: true });
        return { unavailable: "Quick compact needs a message in this session first" };
      }
      return { id: source.id, ...result };
    } catch (e) {
      rmSync(outDir, { recursive: true, force: true });
      throw e instanceof Moved ? busy(e.message) : e;
    } finally {
      db.close();
    }
  }

  /** Quick compact into a new session: its first message is the digest; the area hands the workers over. */
  async function compactIntoNew(source: Session): Promise<{ id: string; tokens: number; summarised: boolean } | { unavailable: string }> {
    const history = await loadOpenCodeHistory(openCode, source.id, source.cwd, []);
    const input = await digestInput(source, history.messages);
    if (!input) return { unavailable: "Quick compact needs a message in this session first" };
    const { model, title } = input;
    const oi = source.info();
    // The new session may read the digest's files without a prompt: an always-allow rule for the quick-compact folder (kept on restore).
    const permission = await openCodeEngine.block(oi.permissionMode, source.cwd, oi.agent, [{ permission: "external_directory", pattern: join(configDir(), "quick-compact", "*"), action: "allow" }]);
    const row = await openCode.request<OpenCodeSessionRow>("/session", { method: "POST", directory: source.cwd, timeoutMs: 0, body: { permission } });
    const outDir = openCodeDigestDir(row.id);
    try {
      const digest = await input.digest(outDir);
      writeDigestFiles(outDir, digest.files);
      const name = `${title} (quick compact)`;
      await openCode.request(`/session/${row.id}`, { method: "PATCH", directory: source.cwd, body: { title: name } });
      openCodeEngine.noteCreated(row.id, permission);
      const chosen = oi.model.includes("/") ? { providerID: oi.model.split("/")[0]!, modelID: oi.model.split("/").slice(1).join("/") } : model;
      await openCode.request(`/session/${row.id}/message`, { method: "POST", directory: source.cwd, timeoutMs: 0, body: { noReply: true, ...(oi.agent && { agent: oi.agent }), ...(chosen && { model: chosen }), parts: [{ type: "text", text: digest.text }] } });
      openCodeMeta.set(row.id, { cwd: source.cwd, title: name });
      return { id: row.id, tokens: digest.tokens, summarised: digest.summarised };
    } catch (e) {
      await openCode.request(`/session/${row.id}`, { method: "DELETE", directory: source.cwd }).catch(() => undefined);
      rmSync(outDir, { recursive: true, force: true });
      throw e;
    }
  }

  /** One OAuth wait (`opencode.loginFinish`) per provider; a cancel or a new login aborts it. */
  const oauthWaits = new Map<string, AbortController>();
  /** Login and logout change OpenCode's provider set; `POST /global/dispose` makes its instances read it, but cancels running turns: it waits for idle. */
  let providersStale = false;
  const openCodeBusy = () => [...ctx.liveSessions()].some((s) => ownsId(s.id) && (s.currentState() !== "idle" || s.pendingCount() > 0));
  async function flushProviders() {
    if (!providersStale || openCodeBusy() || !openCode.running()) return;
    providersStale = false;
    // Clients drop their OpenCode model list only after OpenCode read the new providers.
    await openCode.request("/global/dispose", { method: "POST" }).then(() => (openCodeEngine.dropLimits(), ctx.broadcast({ type: "opencode.providersChanged" })), (err) => (providersStale = true, console.error("OpenCode dispose failed:", (err as Error).message)));
  }
  /** OpenCode sessions being created (POST /session in flight): a restart of OpenCode's server would lose them. */
  let openCodeCreating = 0;
  /** MCP sign-ins in flight in OpenCode (opencode-config-mcp.ts): their state lives in OpenCode's memory, so they hold a restart too. */
  const mcpAuth = new Set<string>();
  let openCodeRestarts = 0;
  let openCodeRestart: Promise<void> | undefined;
  /** A restart of OpenCode's server now would lose a turn, an OAuth login or a session creation. */
  const openCodeHeld = () => openCodeBusy() || oauthWaits.size > 0 || openCodeCreating > 0 || mcpAuth.size > 0;
  /** Stops OpenCode's server (the next request starts it again; open sessions resync on the new event stream) and drops its cached limits. One at a time. */
  const restartOpenCode = () =>
    (openCodeRestart ??= (async () => {
      await openCode.reset();
      openCodeEngine.dropLimits();
      openCodeRestarts++;
    })().finally(() => (openCodeRestart = undefined)));
  // A server that ended on its own: the next one reads the providers again. Version 2's catalogue shares the server and drops its own lists; this one tells the clients once.
  openCode.onLost(() => (openCodeEngine.dropLimits(), ctx.broadcast({ type: "opencode.providersChanged" })));
  /**
   * A change of the user's global config (~/.config/opencode): OpenCode 1.19.5 caches the global config for the process life (`/instance/dispose` and `/global/dispose` keep it;
   * a `PATCH /global/config` would rewrite the user's file and lose its comments), so only a restart of its server makes every folder read the new file. It waits for idle like
   * the other reloads: the change stays pending and is retried when a turn ends and every 30 s (folder-reload.ts). A stopped server reads the files when it starts.
   */
  const globalReloads = createFolderReloads({ all: true, reload: async () => !openCode.running() || (!openCodeHeld() && (await restartOpenCode(), true)), changed: (kind, cwd) => ctx.broadcast({ type: "config.changed", kind, cwd }) });
  /**
   * OpenCode's model list. Only a read that still answers 499 after the folder's instance was disposed means the provider state is broken server-wide
   * (nothing else clears it): then OpenCode's server restarts, unless a turn, an OAuth login or a session creation would be lost. A refused or failed
   * folder repair, or a busy server, is `models_failed` with the reason. One restart at a time; a caller that saw the break before a restart reads again.
   */
  async function openCodeModelsRepaired(cwd?: string): Promise<ModelInfo[]> {
    const seen = openCodeRestarts;
    try {
      return await openCodeModels(openCodeEngine, cwd);
    } catch (err) {
      if (err instanceof ProviderStateBroken) {
        if (seen === openCodeRestarts) {
          if (openCodeHeld()) throw new Error(PROVIDERS_BROKEN_BUSY);
          await restartOpenCode();
          // Other folders and clients hold model lists of the old server.
          ctx.broadcast({ type: "opencode.providersChanged" });
        } else await openCodeRestart;
        return openCodeModels(openCodeEngine, cwd);
      }
      throw brokenState(err) ? new Error(PROVIDERS_BROKEN_BUSY) : err;
    }
  }
  const refreshProviders = () => ((providersStale = true), flushProviders());

  /** The OpenCode session row of a new session in `cwd` with the rules of its mode (and agent); undefined when the folder is being removed meanwhile. Throws OpenCode's error. */
  async function createOpenCodeRow(cwd: string, mode: PermissionMode, agent?: string): Promise<OpenCodeSessionRow | undefined> {
    // No timeout: the first request of a cold folder boots its instance (> 3 s) and the user waits for the session; a timeout would lose the created session for good.
    // `resend`: a create cut off by a server that died is sent again to the next server; at worst (it died after creating) an empty session is left over.
    const permission = await openCodeEngine.block(mode, cwd, agent); // may reject: before the counter goes up
    openCodeCreating++;
    const row = await openCode.request<OpenCodeSessionRow>("/session", { method: "POST", directory: cwd, timeoutMs: 0, resend: true, body: { permission } }).finally(() => openCodeCreating--);
    openCodeEngine.noteCreated(row.id, permission);
    return ctx.isRemoving(cwd) || !existsSync(cwd) ? undefined : row;
  }

  /** A new OpenCode session in `cwd` with the rules of its mode (tracked, its project added); undefined when the folder is being removed meanwhile. Throws OpenCode's error. */
  async function createOpenCodeSession(cwd: string, initial: { model?: string; permissionMode: PermissionMode; effort?: SessionSettings["effort"] }): Promise<Session | undefined> {
    const row = await createOpenCodeRow(cwd, initial.permissionMode);
    if (!row) return undefined;
    const opts = sessionOpts(initial);
    const s = ctx.track(new Session(cwd, opts, { id: row.id }));
    // The entry makes the next list start OpenCode for a user whose last engine is Claude. `fields` empty: only a session without an entry is saved (as Claude does on its first query).
    (opts as SessionOpts).onSettings?.(s.run.settings(), s.id, []);
    openCodeMeta.set(s.id, { cwd, title: row.title });
    ctx.addProject(cwd);
    return s;
  }

  /** `/clear` (docs/spec.md "Sessions"): a new session with the model, mode, effort and agent of the cleared one. Not tracked here: `onCleared` tracks it. */
  openCodeEngine.createHeir = async (cwd, carried) => {
    const row = await createOpenCodeRow(cwd, carried.permissionMode, carried.agent);
    if (!row) return undefined;
    // Saved before the session exists: its `opts.agent(id)` gives the carried agent.
    ctx.saveSettings(() => settings.set(row.id, { model: carried.model, permissionMode: carried.permissionMode, effort: carried.effort, ...(carried.agent && { agent: carried.agent }) }));
    openCodeMeta.set(row.id, { cwd, title: row.title ?? "New session" });
    return new Session(cwd, sessionOpts(carried), { id: row.id });
  };

  /** The error text of the last failed OpenCode listing: logged once per change, not on every list. */
  let openCodeListError: string | undefined;
  /** OpenCode answered a session list once in this run. */
  let openCodeAnswered = false;
  /** The late push of a list that did not wait is pending. */
  let lateRefresh: Promise<unknown> | undefined;
  /** The `GET /session` of a folder in flight: concurrent lists, and a list that starts while an earlier one still waits, share it (the requests are never aborted, so they would pile up on a slow OpenCode). */
  const sessionReads = new Map<string, Promise<OpenCodeSessionRow[]>>();
  const readSessions = (cwd: string) => {
    let p = sessionReads.get(cwd);
    if (!p) sessionReads.set(cwd, (p = openCode.request<OpenCodeSessionRow[]>("/session?roots=true", { directory: cwd, timeoutMs: 0 }).finally(() => sessionReads.delete(cwd))));
    return p;
  };
  async function readOpenCodeList(cwds: string[], linked: Map<string, SavedSession>, links: (id: string) => object) {
    const out = { items: [] as SessionListItem[], ids: new Set<string>(), ran: false };
    try {
      // No timeout: a cold OpenCode answers after its folder's first load (> 3 s). `list()` waits `listWaitMs` for it; the late answer is pushed as `sessions.changed` (listOpenCode).
      const rows = await mapLimit(cwds, 4, async (cwd) => [cwd, await readSessions(cwd)] as const);
      openCodeListError = undefined;
      openCodeAnswered = true;
      out.ran = true;
      // A session without a saved agent lists as OpenCode's default agent of its folder; a slow answer must not hold the list back (build then).
      const defaults = new Map<string, Promise<string>>();
      const folderDefault = (cwd: string) => (defaults.get(cwd) ?? defaults.set(cwd, Promise.race([openCodeEngine.defaultAgent(cwd), new Promise<string>((r) => setTimeout(() => r(openCodeEngine.defaultAgentKnown(cwd)), 2_000).unref())])).get(cwd)!);
      for (const [cwd, list] of rows)
        for (const row of list) {
          if (transient.has(row.id)) continue;
          const loaded = ctx.session(row.id);
          const saved = linked.get(row.id);
          // The fork of a Fork run shows in its parent's card only; its id stays known so its link is kept (`keep`).
          if (saved?.forkOf || saved?.inlineOf) {
            out.ids.add(row.id);
            continue;
          }
          const savedMode = OPENCODE_MODES.find((m) => m === saved?.permissionMode) ?? "default";
          // Plan is the plan agent (GH-684): a saved plan mode lists as default + agent plan.
          const mode = savedMode === "plan" ? "default" : savedMode;
          const agent = savedMode === "plan" ? "plan" : (saved?.agent ?? (await folderDefault(cwd)));
          const info = loaded?.info() ?? { id: row.id, cwd, state: "closed" as const, model: saved?.model ?? "default", permissionMode: mode, agent, effort: saved?.effort ?? "default", permissionModes: openCodeEngine.permissionModes({ allowBypass: ctx.allowBypass }), capabilities: OPENCODE_CAPABILITIES, engine: openCodeEngine.name };
          openCodeMeta.set(row.id, { cwd, title: row.title });
          out.ids.add(row.id);
          out.items.push({ ...info, id: row.id, cwd, title: row.title, lastActivity: row.time.updated, archived: !!row.time.archived, transcript: true, live: false, ...links(row.id) });
        }
      // An inline task's session is a child (the root list has none): its id stays known so its link is kept.
      for (const [id, l] of settings.entries()) if (l.inlineOf) out.ids.add(id);
    } catch (err) {
      const text = (err as Error).message;
      if (text !== openCodeListError) console.error("listing OpenCode sessions failed:", text);
      openCodeListError = text;
    }
    return out;
  }
  /**
   * OpenCode sessions of `cwds` (docs/spec.md "OpenCode engine"). Only when the server runs or OpenCode is wanted (`openCodeWanted`), so a Claude-only
   * user never starts it. shortcut: a user whose last engine is Claude and who has no stored OpenCode session sees OpenCode-TUI sessions only after the server started in this daemon run.
   * `ran`: the listing answered for every folder (an entry missing from it is gone); a failing OpenCode lists none and never fails the Claude list.
   */
  async function listOpenCode(cwds: string[], linked: Map<string, SavedSession>, links: (id: string) => object) {
    const none = () => ({ items: [] as SessionListItem[], ids: new Set<string>(), ran: false });
    if (!openCode.running() && !openCodeWanted(appSettings.get().sessions.engine, linked)) return none();
    // Not answering within the wait: no OpenCode items and no prune (`ran` false); the start goes on and the next list has them. The late result is dropped.
    // Before OpenCode's first answer the list does not wait: projects and Claude sessions show at once on page load.
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    const late = new Promise<ReturnType<typeof none>>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        const text = "OpenCode did not answer the session list in time";
        if (openCodeAnswered && text !== openCodeListError) console.error(`listing OpenCode sessions failed: ${text}`);
        openCodeListError = text;
        resolve(none());
      }, openCodeAnswered ? (o.server?.listWaitMs ?? OPENCODE_LIST_WAIT_MS) : 0);
    });
    try {
      const read = readOpenCodeList(cwds, linked, links);
      const r = await Promise.race([read, late]);
      // The list that did not wait: clients ask again once OpenCode answered.
      // No pile-up: one read per folder is in flight and it has at most one push. A folder that stays slow for several reads can push once per read.
      if (!r.ran && timedOut && !lateRefresh) lateRefresh = read.then((x) => x.ran && ctx.broadcast({ type: "sessions.changed" })).finally(() => (lateRefresh = undefined));
      return r;
    } finally {
      clearTimeout(timer);
    }
  }

  /** An OpenCode session rebuilt from its stored messages. Its folder: the one listed or created, else asked of OpenCode. */
  async function restoreOpenCode(id: string): Promise<Session | undefined> {
    const known = openCodeMeta.get(id);
    // shortcut: a session of a folder not seen yet is found only when OpenCode answers `GET /session/{id}` without a directory (unverified against a real server).
    const row = await openCode.request<OpenCodeSessionRow>(`/session/${id}`, { directory: known?.cwd, timeoutMs: 0 }).catch(() => undefined);
    const cwd = row && ctx.allowed(known?.cwd ?? row.directory);
    if (!row || !cwd || ctx.isRemoving(cwd)) return undefined;
    const history = await loadOpenCodeHistory(openCode, id, cwd, forksOf(id), inlinesOf(id));
    openCodeMeta.set(id, { cwd, title: row.title });
    const saved = settings.get(id);
    const permissionMode = OPENCODE_MODES.includes(saved?.permissionMode as never) ? (saved!.permissionMode as SessionSettings["permissionMode"]) : undefined;
    const effort = EFFORTS.includes(saved?.effort as never) ? (saved!.effort as SessionSettings["effort"]) : undefined;
    const model = isModel(saved?.model) ? saved.model : undefined;
    return ctx.track(Session.restore(id, cwd, history as never, { ...sessionOpts({ model, permissionMode, effort }), ...(row.time?.updated && { idleSince: row.time.updated }) }));
  }

  const requests: Partial<Record<ClientMessage["type"], EngineRequest>> = {};
  requests["opencode.status"] = async (_msg, reply) => reply(await openCode.status());
  requests["opencode.restart"] = async (_msg, reply, fail) => {
    if (openCodeHeld()) return fail("opencode_busy", OPENCODE_RESTART_BUSY);
    await restartOpenCode();
    ctx.broadcast({ type: "opencode.providersChanged" });
    return reply({});
  };
  const login: EngineRequest = async (request, reply, fail) => {
    const msg = request as Extract<ClientMessage, { type: "opencode.providers" | "opencode.login" | "opencode.loginFinish" | "opencode.loginCancel" | "opencode.logout" }>;
    // Credentials pass straight to OpenCode: never logged, never in an error text.
    const provider = "provider" in msg && typeof msg.provider === "string" ? msg.provider : "";
    const field = (m: string) => fail("invalid_input", m);
    let wait: AbortController | undefined;
    const cleanWait = () => wait && oauthWaits.get(provider) === wait && oauthWaits.delete(provider);
    try {
      if (msg.type === "opencode.loginCancel") return (oauthWaits.get(provider)?.abort(), oauthWaits.delete(provider), reply({}));
      // Registered before the slow list: a loginCancel in that window must reach this wait.
      wait = msg.type === "opencode.loginFinish" ? new AbortController() : undefined;
      if (wait) (oauthWaits.get(provider)?.abort(), oauthWaits.set(provider, wait));
      const providers = await listProviders(openCode).catch((err) => (cleanWait(), Promise.reject(err)));
      if (wait?.signal.aborted) return fail("cancelled", "Login cancelled");
      if (msg.type === "opencode.providers") return reply({ providers });
      if (msg.type === "opencode.logout") {
        if (!providers.some((p) => p.id === provider)) return field("provider: Unknown provider");
        await openCode.request(`/auth/${encodeURIComponent(provider)}`, { method: "DELETE" });
        await refreshProviders();
        return reply({ providers: await listProviders(openCode) });
      }
      const api = msg.type === "opencode.login" && providers.find((p) => p.id === provider)?.methods[msg.method as number]?.type === "api";
      const c = checkLogin(msg, providers, api ? "api" : "oauth");
      if ("error" in c) return (cleanWait(), field(c.error));
      const base = `/provider/${encodeURIComponent(provider)}/oauth`;
      if (msg.type === "opencode.login" && api) {
        await openCode.request(`/auth/${encodeURIComponent(provider)}`, { method: "PUT", body: { type: "api", key: c.key, ...(c.inputs && Object.keys(c.inputs).length && { metadata: c.inputs }) } });
        await refreshProviders();
        return reply({ providers: await listProviders(openCode) });
      }
      if (msg.type === "opencode.login") {
        oauthWaits.get(provider)?.abort();
        const r = await openCode.request<{ url: string; method: "auto" | "code"; instructions?: string } | null>(`${base}/authorize`, { method: "POST", body: { method: msg.method, ...(c.inputs && { inputs: c.inputs }) } });
        if (!r?.url) return fail("login_failed", "OpenCode gave no login page for this method.");
        return reply({ url: r.url, mode: r.method, instructions: r.instructions ?? "" });
      }
      const ctl = wait!;
      try {
        await openCode.request(`${base}/callback`, { method: "POST", body: { method: msg.method, ...(typeof msg.code === "string" && msg.code && { code: msg.code }) }, timeoutMs: 15 * 60_000, signal: ctl.signal });
      } catch (err) {
        if (ctl.signal.aborted) return fail("cancelled", "Login cancelled");
        throw err;
      } finally {
        if (oauthWaits.get(provider) === ctl) oauthWaits.delete(provider);
      }
      await refreshProviders();
      return reply({ providers: await listProviders(openCode) });
    } catch (err) {
      if (err instanceof OpenCodeError) return fail(err.code, err.message);
      return fail("login_failed", loginError(err));
    }
  };
  for (const type of ["opencode.providers", "opencode.login", "opencode.loginFinish", "opencode.loginCancel", "opencode.logout"] as const) requests[type] = login;

  return {
    engine: openCodeEngine,
    memoryFiles: async (cwd) => openCodeMemory(cwd),
    config: {
      mcp: createOpenCodeMcpConfig({ server: openCode, repair: (cwd) => openCodeEngine.repairFolder(cwd), reload: (cwd) => reloads.request(cwd, ["mcp"]), reloadGlobal: (cwd) => globalReloads.request(cwd, ["mcp"]), signingIn: mcpAuth, hidden: (name) => openCodeEngine.attached.has(name), waitMs: o.server?.mcpWaitMs, portUsable: o.server?.portUsable }),
      skills: createOpenCodeSkillsConfig({ server: openCode, repair: (cwd) => openCodeEngine.repairFolder(cwd), reload: (cwd) => reloads.request(cwd, ["skills"]), waitMs: o.server?.mcpWaitMs }),
      plugins: createOpenCodePluginsConfig({ server: openCode, repair: (cwd) => openCodeEngine.repairFolder(cwd), reload: (cwd) => reloads.request(cwd, ["plugins"]), reloadGlobal: (cwd) => globalReloads.request(cwd, ["plugins"]), waitMs: o.server?.mcpWaitMs }),
    },
    listScope: "folders",
    ownsId,
    // Listed, created or opened here: not a UUID (the transcript scan's shape), so it is not found by one.
    isLocal: async (id) => openCodeMeta.has(id),
    knownIds: async () => [...openCodeMeta.keys()],
    entry: () => ({ engine: openCodeEngine.name, capabilities: OPENCODE_CAPABILITIES, permissionModes: openCodeEngine.permissionModes({ allowBypass: ctx.allowBypass }) }),
    // OpenCode's own permission config decides (GH-705); sessions.defaultMode is Claude's.
    startMode: async () => "config",
    create: async (cwd, initial) => {
      try {
        return await createOpenCodeSession(cwd, { model: initial.model, permissionMode: initial.permissionMode ?? "default", effort: initial.effort });
      } catch (err) {
        const e = openCodeFail(err);
        throw new EngineError(e.code, e.message);
      }
    },
    list: async (lctx: ListCtx): Promise<CatalogueList> => {
      const { linked, links } = lctx.read();
      const oc = await listOpenCode(lctx.folders ?? [], linked, links);
      return { items: oc.items, keep: (id) => ownsId(id) && !(oc.ran && !oc.ids.has(id)) };
    },
    restore: (id) => restoreOpenCode(id),
    locate: async (id, live) => {
      // The folder it was listed, created or opened in; its store is OpenCode's.
      let cwd = live?.cwd ?? openCodeMeta.get(id)?.cwd;
      if (!cwd) {
        // One not seen in this run (an Aside left by a stopped daemon, GH-944): OpenCode answers without a folder. Undefined only when it does not have it,
        // so a failed read never drops what claude-ui keeps of a session that still exists.
        const row = await openCode.request<OpenCodeSessionRow>(`/session/${id}`, { timeoutMs: 0 }).catch((err) => {
          if (err instanceof OpenCodeHttpError && err.status === 404) return undefined;
          const e = openCodeFail(err);
          throw new EngineError(e.code, e.message);
        });
        cwd = row?.directory && ctx.allowed(row.directory);
        if (cwd) openCodeMeta.set(id, { cwd, title: row!.title ?? "New session" });
      }
      return cwd && ctx.allowed(cwd) ? { cwd, transcript: false } : undefined;
    },
    stored: async (id) => {
      const row = await openCode.request<OpenCodeSessionRow>(`/session/${id}`, { timeoutMs: 0 }).catch((err) => {
        if (err instanceof OpenCodeHttpError && err.status === 404) return undefined;
        const e = openCodeFail(err);
        throw new EngineError(e.code, e.message);
      });
      return row?.directory ? { cwd: row.directory, archived: !!row.time?.archived } : undefined;
    },
    title: async (s) => openCodeMeta.get(s.id)?.title ?? "New session",
    rename: async (id, cwd, title) => {
      await openCode.request(`/session/${id}`, { method: "PATCH", directory: cwd, body: { title } });
      openCodeMeta.set(id, { cwd, title });
    },
    // `time.archived` set; 0 clears it (null is accepted but keeps it, verified on 1.18.35).
    archive: async (id, cwd, archived) => void (await openCode.request(`/session/${id}`, { method: "PATCH", directory: cwd, body: { time: { archived: archived ? Date.now() : 0 } } })),
    delete: async (id, at) => {
      await openCode.request(`/session/${id}`, { method: "DELETE", directory: at.cwd });
      openCodeMeta.delete(id);
      rmSync(openCodeDigestDir(id), { recursive: true, force: true });
      // The forks of its Fork runs go with it (they show nowhere else); a fork already gone is no failure.
      const forks = settings.entries().filter(([, l]) => l.forkOf?.sessionId === id || l.inlineOf?.sessionId === id).map(([forkId]) => forkId);
      await Promise.all(forks.map((forkId) => openCode.request(`/session/${forkId}`, { method: "DELETE", directory: at.cwd }).catch(() => undefined)));
      if (forks.length) ctx.saveSettings(() => settings.delete(forks));
    },
    // The prompt cache of OpenCode 1 is only known for Anthropic (docs/spec.md "Quick compact" › "Cold cache"): its lifetime follows how the provider is connected.
    coldCache: async (source) => {
      const [provider, modelID] = source.info().model.split("/");
      if (provider !== "anthropic" || !modelID) return undefined;
      const row = (await listProviders(openCode).catch(() => [])).find((p) => p.id === provider);
      const window = (await openCodeEngine.contextLimit(provider, modelID, source.cwd)) || OPENCODE_WINDOW;
      return { lifetimeMs: row?.source === "api" || row?.source === "env" ? API_KEY_CACHE_MS : SUBSCRIPTION_CACHE_MS, window };
    },
    quickCompact: async (source, opts) => {
      const block = source.compactBlock();
      if (block) throw busy(block);
      const target = await inPlaceDb(source);
      if ("db" in target) return compactInPlace(source, target.db);
      if (opts?.inPlaceOnly) throw busy(`In place not possible: ${target.reason}`);
      // The menu offered no confirm (in place keeps background tasks): a new session would leave the task reporting to this one unasked.
      if (source.working()) throw busy(`Background task running (in place is not possible here: ${target.reason})`);
      console.error(`quick compact ${source.id}: in place not possible (${target.reason}); a new session is made`);
      const res = await compactIntoNew(source);
      return "unavailable" in res ? res : { ...res, fallback: target.reason };
    },
    share: async (id, cwd, on) => {
      const at = { directory: cwd };
      if (!on) return void (await openCode.request(`/session/${id}/share`, { ...at, method: "DELETE" }));
      const cur = await openCode.request<{ share?: { url?: string } }>(`/session/${id}`, at);
      if (cur.share?.url) return cur.share.url;
      const row = await openCode.request<{ share?: { url?: string } }>(`/session/${id}/share`, { ...at, method: "POST" });
      if (!row.share?.url) throw new Error("OpenCode returned no share link");
      return row.share.url;
    },
    fork: async (owner, opts) => {
      const at = { directory: owner.cwd };
      // Without a message: the cut of an Aside (before a running step, or a rewind's revert point), never a copy of an unfinished turn.
      let row: { id: string; title?: string };
      if (opts?.before) row = await openCode.request<{ id: string; title?: string }>(`/session/${owner.id}/fork`, { ...at, method: "POST", body: { messageID: opts.before } });
      else {
        const cut = await forkAt(openCode, owner, "A fork");
        if ("unavailable" in cut) return cut;
        row = { id: cut.id };
      }
      openCodeMeta.set(row.id, { cwd: owner.cwd, title: opts?.title ?? row.title ?? "New session" });
      if (opts?.title) await openCode.request(`/session/${row.id}`, { ...at, method: "PATCH", body: { title: opts.title } });
      return { id: row.id };
    },
    forkForAside: async (owner, title) => {
      const at = await forkAt(openCode, owner, "An aside");
      if ("unavailable" in at) return at;
      try {
        openCodeMeta.set(at.id, { cwd: owner.cwd, title });
        await openCode.request(`/session/${at.id}`, { directory: owner.cwd, method: "PATCH", body: { title } });
        return { id: at.id };
      } catch (e) {
        // The fork exists but is not usable: it is not left behind.
        await openCode.request(`/session/${at.id}`, { method: "DELETE", directory: owner.cwd }).then(() => openCodeMeta.delete(at.id), () => {});
        throw e;
      }
    },
    commands: (cwd) => openCodeEngine.commands(cwd),
    agents: async (cwd) => {
      const info = ({ name, description }: { name: string; description?: string }) => ({ name, ...(description && { description }) });
      const both = await openCodeEngine.agentSets(cwd);
      return { agents: both.primary.map(info), subagents: both.subagents.map(info) };
    },
    models: (cwd) => openCodeModelsRepaired(cwd),
    defaultModel: async (cwd) => {
      const d = await openCodeEngine.defaultModel(cwd);
      return d && `${d.providerID}/${d.modelID}`;
    },
    // The temporary session holds a restart of the server (it would be lost) like a session creation does; a restart that waited for it runs after.
    oneShot: async (r) => {
      openCodeCreating++;
      try {
        return await oneShot1(openCode, r, transient);
      } finally {
        openCodeCreating--;
        globalReloads.settled();
      }
    },
    // A model refresh held back by a running OpenCode session no longer waits for it.
    settled: () => (void flushProviders(), reloads.settled(), globalReloads.settled()),
    settingsChanged: (before: Settings, next: Settings) => {
      if (next.opencode.path === before.opencode.path) return;
      void restartOpenCode().then(() => ctx.broadcast({ type: "opencode.providersChanged" }));
    },
    requests,
    close: () => (reloads.close(), globalReloads.close(), openCode.close()),
  };
}
