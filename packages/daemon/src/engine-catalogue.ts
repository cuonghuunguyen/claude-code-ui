// The Engine catalogue (CONTEXT.md "Engine catalogue", ADR 0012): everything about the stored sessions of one Engine outside a live run.
// The `Engine` (engine.ts) is the live run; `catalogue.engine` reaches it. server.ts knows only this interface and the registry.
import type { ClientMessage, Engine as EngineName, EngineCapabilities, ModelInfo, PermissionMode, MemoryFile, PlanUsage, ServerMessage, SettingsPatch, SessionListItem, SlashCommand } from "@claude-ui/protocol";
import type { Engine } from "./engine.ts";
import type { Session, SessionSettings } from "./session.ts";
import type { Link, SessionSettingsStore } from "./session-settings.ts";
import type { AppSettings } from "./settings.ts";
import type { OneShotRequest } from "./opencode-oneshot.ts";

/** The value of the app settings. */
export type Settings = ReturnType<AppSettings["get"]>;
/** A session's saved settings and its orchestration and Aside links (sessions.json). */
export type SavedSession = Partial<SessionSettings> & Link;

export const isModel = (m: unknown): m is string => typeof m === "string" && m.trim() !== "";

/** A failure of an Engine the user must see: `code` is the wire error code. */
export class EngineError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** What a list read gives a catalogue: sessions.json links (read when asked, once per list) and the ids of the coordinators and workers among them. */
export type ListCtx = {
  /** The link store of the list: read when first asked and then kept for this list (a catalogue whose store is scanned asks after its scan). */
  read(): { linked: Map<string, SavedSession>; links: (id: string) => object };
  /** `listScope: "folders"` only: the folders shown (projects and their worktrees). */
  folders?: string[];
};
/** `keep(id)`: the settings entry of a session id of this Engine stays (it is known, or this list did not ask). */
export type CatalogueList = { items: SessionListItem[]; keep(id: string): boolean };
export type EngineEntry = { engine: EngineName; capabilities: EngineCapabilities; permissionModes: PermissionMode[] };
export type EngineRequest = (msg: ClientMessage, reply: (result: unknown) => void, fail: (code: string, message: string) => void, ctx?: { /** The browser is on the daemon's machine and talks to this daemon itself. */ local: boolean }) => Promise<void>;

/** The config dialogs of a non-Claude Engine (ADR 0012). `mcp` replies McpListResult, McpAuthResult or {} and takes every `mcp.*` request, `skills` every `skills.*` request; a missing control is a capability gap, never an emulation. Throws EngineError for a failure the user must see. */
export type EngineConfig = {
  mcp(msg: Extract<ClientMessage, { type: `mcp.${string}` }>, cwd: string, ctx: { /** The request comes from a browser on the daemon machine (ADR 0011). */ local: boolean; /** And a page opened there calls back to this machine: not for the Hub of a WSL Side. Absent = `local`. */ page?: boolean }): Promise<unknown>;
  /** `skills.list` replies SkillsResult, `skills.setState` SkillsSetStateResult. */
  skills(msg: Extract<ClientMessage, { type: `skills.${string}` }>, cwd: string): Promise<unknown>;
  /** Takes every `plugins.*` and `marketplace.*` request; replies PluginsListResult or PluginWriteResult. */
  plugins(msg: Extract<ClientMessage, { type: `plugins.${string}` | `marketplace.${string}` }>, cwd: string): Promise<unknown>;
};

export interface EngineCatalogue {
  /** The config dialogs of this Engine; absent = none (the request is refused with `config_unsupported`). */
  readonly config?: EngineConfig;
  /** The instruction files in effect for `cwd` (`memory.list`); `session`: the shown one, when it is of that folder. Absent = the request is refused with `config_unsupported`. */
  memoryFiles?(cwd: string, session?: Session): Promise<MemoryFile[]>;
  /** The live run of this Engine's sessions. */
  readonly engine: Engine;
  /**
   * Why this Engine is turned off now; undefined or absent = it is on. While it is off nothing starts it, it has no `engines` row and its sessions are not
   * listed; all that is saved of them stays, and `keep` says so.
   */
  off?(): { code: string; message: string } | undefined;
  /** Why the settings cannot change like this now; asked before they are saved. */
  refuseSettings?(patch: SettingsPatch): { code: string; message: string } | undefined;
  /**
   * How the store is listed. `roots`: one global scan; its items come first and seed the project list.
   * `folders`: asked per folder, after the project list, for the shown folders.
   */
  readonly listScope: "roots" | "folders";
  /** The session id has this Engine's shape ("Engine of a session = its id"); it may reach a file name or a request path. */
  ownsId(id: string): boolean;
  /** This daemon has the session without asking a Side: a stored session inside the roots, or one listed, created or opened here. */
  isLocal(id: string): Promise<boolean>;
  /** The ids of the sessions this daemon could restore, without reading any of them. */
  knownIds(): Promise<Iterable<string>>;
  entry(): EngineEntry;
  /** The mode a session the user creates in `cwd` starts in; undefined = the Engine's own default. */
  startMode(cwd: string, model?: string): Promise<PermissionMode | undefined>;
  /** A new tracked session with its project added; undefined when the folder is being removed meanwhile. Throws EngineError for a failure the user must see. */
  create(cwd: string, initial: Partial<SessionSettings> & { /** A Claude session takes it at its start; the other Engines rename. */ title?: string }, o?: { draft?: string }): Promise<Session | undefined>;
  list(ctx: ListCtx): Promise<CatalogueList>;
  /** A session rebuilt from the store; undefined when it is gone or outside the roots. `background`: waits behind foreground restores. */
  restore(id: string, background: boolean): Promise<Session | undefined>;
  /** Folder of the session and whether the Engine's store has it (rename, archive and delete write there). */
  locate(id: string, live?: Session): Promise<{ cwd: string; transcript: boolean } | undefined>;
  /** The session as its store has it now; undefined only when the store does not have it. Throws when the store cannot be read. */
  stored(id: string): Promise<{ cwd: string; archived: boolean } | undefined>;
  title(s: Session): Promise<string>;
  rename(id: string, cwd: string, title: string): Promise<void>;
  archive(id: string, cwd: string, archived: boolean): Promise<void>;
  /** Removes the session from the store and forgets what the catalogue keeps of it. */
  delete(id: string, at: { cwd: string; transcript: boolean }): Promise<void>;
  /** Why the session cannot be deleted: a fork of it that is a session of the user's needs its history. Asked before anything is closed. Defined = the Engine deletes no session with a fork, so its Asides are deleted before it. */
  deleteBlock?(id: string): Promise<string | undefined>;
  /** A fork of the session for an Aside, or the reason there is none. `mode`: the mode in which this Engine changes nothing; the Aside starts in it (absent: in `default`, without the edit tools until its mode changes). Throws when the fork failed. */
  forkForAside(owner: Session, title: string): Promise<{ id: string; mode?: PermissionMode } | { unavailable: string }>;
  /** A fork of the whole session as a new session (the Assistant's session_fork); absent = the Engine cannot. Throws when the fork failed. */
  /** Share link on (the URL; an existing one is reused) or off (undefined). Absent = the Engine cannot. Throws OpenCode's message on a failure. */
  share?(id: string, cwd: string, on: boolean): Promise<string | undefined>;
  fork?(owner: Session, opts?: { title?: string; /** A user message id: the fork holds the history before it (the Engines with `forkAt`). */ before?: string }): Promise<{ id: string } | { unavailable: string }>;
  /** Quick compact (docs/spec.md "Quick compact"): a new session whose first message is the digest of `source`, or, when the Engine has `quickCompactInPlace`, the digest written into `source` itself (the returned `id` is `source.id`; OpenCode 1 makes a new session with `fallback` when its database does not match); the reason there is none otherwise. Throws when it failed; `code: "quick_compact_busy"` for a refusal with a reason. */
  quickCompact(source: Session, opts?: { inPlaceOnly?: boolean }): Promise<{ id: string; tokens: number; summarised: boolean; /** In place was not possible on this install: why (a new session was made). */ fallback?: string } | { unavailable: string }>;
  /** Cold cache (docs/spec.md "Quick compact" › "Cold cache"): the prompt cache lifetime of the session's account (ms) and the window its quick compact digests for; undefined = no offer for this session (no in-place compact, or a provider whose cache is not known). */
  coldCache?(source: Session): Promise<{ lifetimeMs: number; window: number } | undefined>;
  commands(cwd: string): Promise<SlashCommand[]>;
  agents(cwd: string): Promise<{ agents: { name: string; description?: string }[]; subagents?: { name: string; description?: string }[] }>;
  models(cwd?: string): Promise<ModelInfo[]>;
  /** The model a `default` session in `cwd` runs on, as `provider/model`; undefined = unknown or the Engine has one model. */
  defaultModel?(cwd: string): Promise<string | undefined>;
  /** One tool-less prompt in a temporary session of `cwd` that is deleted afterwards (GH-984, the commit message generator). Resolves with the reply text; rejects on a failure; `signal` aborts it. */
  oneShot?(o: OneShotRequest): Promise<string>;
  /** One of the Engine's sessions went idle, was closed by a worktree remove, or was deleted. */
  settled?(): void;
  /** The session left the daemon without a delete (its stored data was deleted outside). */
  forget?(id: string): void;
  /** The Aside link of `id` is left alone at startup for now: looking at it would start the Engine's server (lazy cleanup; `onServerUp` runs it later). */
  deferCleanup?(id: string): boolean;
  /** `cb` runs each time the Engine's server came up. */
  onServerUp?(cb: () => void): void;
  /** The app settings changed (`settings.set`). */
  settingsChanged?(before: Settings, after: Settings): void;
  /** The plan limits of the Engine's own login; null = none known, or none apply. Never starts the Engine's server. Absent = the Engine has none, or (Claude) one per account. */
  usage?(): PlanUsage | null;
  /** Requests only this Engine answers (its provider login, its server restart). */
  requests?: Partial<Record<ClientMessage["type"], EngineRequest>>;
  close(): Promise<void>;
}

/** What a catalogue needs of the server's internals. */
export type CatalogueContext = {
  track(s: Session): Session;
  sessionOpts(initial: Partial<SessionSettings>): Record<string, unknown>;
  /** Link store (sessions.json). */
  settings: Pick<SessionSettingsStore, "get" | "entries" | "set" | "delete">;
  /** Runs a change of `settings`: a failed save is logged and the change holds in memory (server.ts). */
  saveSettings(change: () => void): void;
  appSettings: Pick<AppSettings, "get">;
  /** The canonical path when inside the roots. */
  allowed(path: unknown): string | undefined;
  isRemoving(cwd: string): boolean;
  addProject(cwd: string): void;
  broadcast(m: ServerMessage): void;
  /** The sessions this daemon holds. */
  liveSessions(): Iterable<Session>;
  session(id: string): Session | undefined;
  /** The Engine has a login again or was turned on: what its sessions were refused for it goes out (queued messages, notices of workers). */
  signedIn(engine: EngineName): void;
  /** Restores run a few at a time (a page reconnecting after a restart would starve the event loop). */
  restoreSlot<T>(id: string, background: boolean, fn: () => Promise<T>): Promise<T>;
  allowBypass?: boolean;
};

export type Catalogues = {
  all: EngineCatalogue[];
  byName(name: EngineName): EngineCatalogue | undefined;
  /** A live session: its Engine's catalogue; else the first catalogue that owns the id shape. None: the id is refused. */
  ownerOf(id: string, live?: Session): EngineCatalogue | undefined;
};

export function createCatalogues(all: EngineCatalogue[]): Catalogues {
  return {
    all,
    byName: (name) => all.find((c) => c.engine.name === name),
    ownerOf: (id, live) => {
      if (live) {
        const name = live.info().engine;
        const c = name && all.find((x) => x.engine.name === name);
        if (c) return c;
      }
      return typeof id === "string" ? all.find((c) => c.ownsId(id)) : undefined;
    },
  };
}
