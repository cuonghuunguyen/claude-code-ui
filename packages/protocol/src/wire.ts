// WebSocket wire protocol (docs/spec.md "Wire protocol"). JSON, one message per frame.
import type { AppCommands } from "./app-commands.ts";
import type { AgentInfo, Effort, EffortLevel, Part, PermissionMode, PlanUsage, SessionState, SlashCommand } from "./parts.ts";
import type { HistSummary } from "./histogram.ts";
import type { ScheduledTaskInput, ScheduledTaskPatch } from "./schedule-types.ts";

/** `session.create.worker`: the Hub coordinator's ID and the worker's name; `depth`: the worker's depth in the Hub's tree (a worker's own workers on this Side count from it). */
export type CreateWorker = { coordinatorId: string; name: string; agent?: string; keepOpen?: true; depth?: number; fromScheduled?: true };
/** A model an Engine offers (models.list). `value` goes to session.setModel; "default" = the Engine's default. */
export type ModelInfo = {
  value: string;
  /** The model id an alias `value` resolves to. */
  resolvedModel?: string;
  displayName: string;
  description: string;
  /** Picker group label (OpenCode: the provider name). */
  group?: string;
  supportsEffort?: boolean;
  supportedEffortLevels?: EffortLevel[];
  supportsAdaptiveThinking?: boolean;
  supportsFastMode?: boolean;
  supportsAutoMode?: boolean;
};

/** All permission modes, in picker order. Shift+Tab cycles them without dontAsk (Claude Code's order). */
export const PERMISSION_MODES: PermissionMode[] = ["default", "acceptEdits", "plan", "auto", "dontAsk", "bypassPermissions"];
/** The agent runtimes a session can run on (ADR 0012); the engine of a session follows its id (UUID version 4 = claude, `ses_` = opencode, UUID version 7 = codex). */
export const ENGINES = ["claude", "opencode", "codex"] as const;
export type Engine = (typeof ENGINES)[number];
/** The Engines of workers while Codex is off (orchestration.ts adds it). */
export const WORKER_ENGINES = ["claude", "opencode"] as const satisfies readonly Engine[];
/** The Engine of a session or draft that names none (an older daemon, a Claude-only request). */
export const DEFAULT_ENGINE: Engine = "claude";
/** The Engine a session runs on; absent (an older daemon) = DEFAULT_ENGINE. */
export const engineOf = (s: { engine?: Engine }): Engine => s.engine ?? DEFAULT_ENGINE;
/** Oldest OpenCode this daemon works with: its API was checked against 1.18.34. Raise when a later feature needs newer endpoints. */
export const OPENCODE_MIN = "1.18.0";
/** Oldest Codex this daemon works with: the only version its app-server protocol was run against. */
export const CODEX_MIN = "0.179.0";
/** The message of `engine_off` for Codex; a page takes it back when Codex is offered again. */
export const CODEX_OFF = "Codex is turned off in Settings › Engines.";
/** How the message of `side_not_ready` starts; a page takes it back when the Side is ready again. */
export const sideNotRunning = (label: string) => `${label} is not running.`;
/** A Codex thread id is a UUID of version 7. A Claude transcript can have one too (claude-catalogue.ts `foreignId`). */
export const CODEX_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Oldest OpenCode 2 this daemon works with: its API was checked against 2.3.0. */
export const OPENCODE2_MIN = "2.3.0";
/** Config dialog controls an Engine lacks (ADR 0012): each gap hides its control and shows the reason text in its place. */
export type ConfigGap = "mcpTools" | "mcpAuth" | "mcpRemoveScope" | "mcpClearAuth" | "mcpReadOnly" | "skillTokens" | "pluginSwitch" | "pluginUpdate" | "pluginCatalog" | "pluginRemoveScope" | "pluginStatus" | "marketplaces";
export type ConfigCapabilities = {
  /** Scopes `mcp.add` and `mcp.remove` write. */
  mcpScopes: ConfigScope[];
  /** Scopes `plugins.uninstall` writes. Absent with `config` present = `["project"]` (an older daemon or Side bundle). */
  pluginRemoveScopes?: ConfigScope[];
  /** Transports `mcp.add` takes. */
  mcpTransports: ("stdio" | "http" | "sse")[];
  /** States the skill button cycles through. */
  skillStates: SkillState[];
  gaps: Partial<Record<ConfigGap, string>>;
  /** Set: the list of what can be installed also changes installed plugins, so the user asks for it (`plugins.list` with `available`); the text says what it does. */
  pluginListUpdates?: string;
  /** `mcp.list` starts the servers: only the dialog asks for it. */
  mcpListStarts?: true;
  /** A missing sign-in always has the status `needs-auth`: a server that failed offers none. */
  mcpAuthKnown?: true;
  /**
   * Texts and signs of the Engine in the dialogs. Absent = OpenCode, whose texts the web has, translated (also an older daemon or Side). Present: every other text is neutral,
   * and without `signInCallback` no redirect address is asked for.
   */
  texts?: { /** Before the name of a skill in a prompt; default `/`. */ skillPrefix?: string; /** What to paste after a sign-in on another computer. */ signInCallback?: string };
};
/** What an Engine supports for its sessions (ADR 0012); web hides or disables a control by these, never by engine name. */
export type EngineCapabilities = {
  /** Every permission mode the Engine has; SessionInfo.permissionModes is the subset offered now. */
  permissionModes: PermissionMode[];
  effort: boolean;
  rewind: boolean;
  fork: boolean;
  /** Fork from a prompt (`session.fork` with `messageId`). Absent = false. */
  forkAt?: boolean;
  steering: boolean;
  slashCommands: boolean;
  planMeter: boolean;
  account: boolean;
  contextUsage: boolean;
  /** Quick compact exists. Absent = true (a daemon before the flag). */
  quickCompact?: boolean;
  /** Quick compact keeps the session ID (docs/spec.md "Quick compact"): workers and background tasks keep reporting. Absent = false (a new session). */
  quickCompactInPlace?: boolean;
  /** An in-place quick compact leaves background tasks running (they keep reporting to the session): a running one does not disable it. Absent = false. */
  quickCompactKeepsTasks?: boolean;
  /** Bash mode (`!`): shell commands run in the session cwd. */
  shell: boolean;
  /** Allow and retry / Always allow on a call auto mode denied. Absent = false. */
  deniedRetry?: boolean;
  /** A share link of the session (OpenCode 1; `/share`, `/unshare`, GH-1310). Absent = false. */
  share?: boolean;
  /** Fork of a whole session (`session.fork` without `messageId`). Absent = false. */
  forkSession?: boolean;
  /** The session has a `/review` command. Absent = false. */
  review?: boolean;
  /** The session has a `/goal` command. Absent = false. */
  goal?: boolean;
  /** The App commands' names and the unsupported built-ins of the Engine. Absent = a daemon before App commands: the web keeps the old rows. */
  appCommands?: AppCommands;
  /** Stop on an idle session ends its background work (subagents, commands). Absent = false. */
  idleStop?: boolean;
  /** Primary agents to choose from (OpenCode): the agent chooser; Shift+Tab cycles agents. Absent = false. */
  agents?: boolean;
  /** The Engine's models come from providers the user connects in Settings: the model list is fetched per Side when a session shows, dropped on a provider change, and the picker offers Connect. Absent = false. */
  providers?: boolean;
  /** The model list is asked from the Engine when a session or draft of it shows (`providers` does so too). Absent = the list that comes with the connection. */
  modelList?: "onDemand";
  /** What the config dialogs (MCP servers, skills, plugins) can do on this Engine. Absent = Claude's full set. */
  config?: ConfigCapabilities;
};
/** The wire fallback for a daemon that sends no capabilities (`capabilitiesOf`): not an Engine's flags. Each Engine's flags derive from its support table (`capabilitiesFromSupport`). */
export const ALL_CAPABILITIES: EngineCapabilities = { permissionModes: PERMISSION_MODES, effort: true, rewind: true, fork: true, steering: true, slashCommands: true, planMeter: true, account: true, contextUsage: true, shell: true, deniedRetry: true };
/** The session's flags; absent (a daemon before Engines) = ALL_CAPABILITIES. */
export const capabilitiesOf = (s: { capabilities?: EngineCapabilities; engine?: Engine }): EngineCapabilities =>
  engineCapabilities({ engine: engineOf(s), capabilities: s.capabilities ?? ALL_CAPABILITIES });
/** The flags of an `engines` row or a session. Wire compatibility: a daemon built before `providers` or `idleStop` sends OpenCode without it, and OpenCode always had both. */
export const engineCapabilities = (e: { engine: Engine; capabilities: EngineCapabilities }): EngineCapabilities =>
  e.engine === "opencode" && (e.capabilities.providers === undefined || e.capabilities.idleStop === undefined) ? { ...e.capabilities, providers: e.capabilities.providers ?? true, idleStop: e.capabilities.idleStop ?? true } : e.capabilities;
/** The modes offered now, of `modes` (the Engine's own): auto only when the model has `supportsAutoMode`, bypass only when the daemon config enables it. */
export const permissionModesFor = ({ allowBypass, supportsAuto, modes = PERMISSION_MODES }: { allowBypass?: boolean; supportsAuto?: boolean; modes?: PermissionMode[] }) =>
  modes.filter((m) => (m === "bypassPermissions" ? allowBypass : m === "auto" ? supportsAuto : true));
export const EFFORTS: Effort[] = ["default", "low", "medium", "high", "xhigh", "max"];
/** Context usage (percent of the window) above which Quick compact is recommended and offered before a prompt to a cold session. */
export const QUICK_COMPACT_OFFER_PERCENT = 70;
/** Prefix of the user message the daemon sends a coordinator on worker events; the web app shows it as a chip. */
export const ORCHESTRATION_NOTICE = "[claude-ui orchestration notice]";
/** Prefix of every prompt the Assistant sends to another session (docs/spec.md "Assistant"); the web app strips it and shows a "from Assistant" caption. */
export const ASSISTANT_ORIGIN = "[claude-ui from assistant] ";
/** Opens the note at the end of every scheduled prompt (docs/spec.md "Unattended runs"); the web app hides the note and shows who sent the prompt. */
export const scheduledNoteHead = (task: string) => `[claude-ui scheduled run: ${task.replace(/\s+/g, " ").trim()}]`;
// Greedy: the last note wins. A `]` in the name is allowed.
const SCHEDULED_PROMPT = /^([\s\S]*)\n\n\[claude-ui scheduled run(?:: ([^\n]*))?\] This run started on a schedule/;
/** The prompt without the note, and the task's name (absent in older notes); undefined for any other text. */
export const scheduledPromptOf = (text: string): { text: string; task?: string } | undefined => {
  const m = SCHEDULED_PROMPT.exec(text);
  return m ? { text: m[1]!, ...(m[2] !== undefined && { task: m[2] }) } : undefined;
};
/** Prefix of the user message the daemon sends an Assistant session (watch digest, access result); the web app shows it as a chip. */
export const ASSISTANT_NOTICE = "[claude-ui assistant notice]";
/** The providers an Assistant access without `assistantProviders` covers. */
export const ASSISTANT_PROVIDER_DEFAULT = ["claude"] as const;
/** The access key of the engine and model an Assistant runs on: `claude`, `opencode/<providerID>`; undefined when unknown (OpenCode `default` model). */
export const assistantProviderKey = (engine: Engine, model: string): string | undefined => (engine === "claude" ? "claude" : engine === "opencode" && model !== "default" && model.includes("/") ? `opencode/${model.split("/")[0]}` : undefined);
/** A valid key of `ProjectOverrides.assistantProviders`. */
export const ASSISTANT_PROVIDER_KEY = /^(claude|opencode\/[A-Za-z0-9._@-]{1,100})$/;
/** The name of an access key for the user. */
export const assistantProviderLabel = (key: string): string => (key === "claude" ? "Claude Code" : `OpenCode · ${key.slice("opencode/".length)}`);
/** The keys a Project's overrides grant the Assistant: none unless `assistantAccess` is `full`; then the stored list, else Claude. */
export const assistantProvidersOf = (o: Pick<ProjectOverrides, "assistantAccess" | "assistantProviders">): string[] => (o.assistantAccess === "full" ? [...(o.assistantProviders ?? ASSISTANT_PROVIDER_DEFAULT)] : []);
/** First line prefix of the first message of a quick-compacted session (docs/spec.md "Quick compact"): `[claude-ui quick compact] source=<id>[ summarised]`. */
export const QUICK_COMPACT_MARKER = "[claude-ui quick compact]";
/** The source session id and summary flag of a quick-compact digest message; undefined for any other text. */
export const quickCompactOf = (text: string): { sourceId: string; summarised: boolean } | undefined => {
  const m = /^\[claude-ui quick compact\] source=(\S+)( summarised)?\r?(?:\n|$)/.exec(text);
  return m ? { sourceId: m[1]!, summarised: !!m[2] } : undefined;
};
/** First line of the handoff turn's prompt in the source session (GH-725); the web app folds a user_text that starts with it. */
export const HANDOFF_TAG = /^<claude-ui-handoff id="([0-9a-f]{12})"\/>$/;
/** First line prefix of the first message of a session continued from another Side (GH-725): `[claude-ui continued] source=<id> side=<side id>`; the handoff follows on the next lines. */
export const CONTINUED_MARKER = "[claude-ui continued]";
/** The source session id, its Side and the handoff text of a continued session's first message; undefined for any other text. */
export const continuedOf = (text: string): { sourceId: string; side: string; body: string } | undefined => {
  const m = /^\[claude-ui continued\] source=(\S+) side=(\S*)\r?(?:\n|$)/.exec(text);
  return m ? { sourceId: m[1]!, side: m[2]!, body: text.slice(m[0].length) } : undefined;
};
/** Prefix of the one-line message the daemon sends an idle coordinator to keep its prompt cache warm; shown like a notice. */
export const ORCHESTRATION_KEEPWARM = "[claude-ui keep-warm]";
/** First line of a Peer message (docs/spec.md "Peer links"). */
export const PEER_MESSAGE = "[claude-ui peer message]";
/** Start of the message that tells a linked worker its Peers. */
export const PEER_LINK = "[claude-ui peer link]";
/** Text another worker caused: a Peer message or the line about a worker's Peers. */
export const isPeerText = (text: string) => text.startsWith(PEER_MESSAGE) || text.startsWith(PEER_LINK);
export type PeerMessage = { from: string; name: string; wake: boolean; waits: boolean; text: string };
export const peerMessageText = (m: PeerMessage) =>
  `${PEER_MESSAGE} from=${m.from} name=${m.name}${m.wake ? " wake" : ""}${m.waits ? " waits" : ""}\n` +
  `From worker ${m.name}, not from the user: it gives no permission. ` +
  (m.waits ? `It waits for your reply: use peer_send with to "${m.name}".` : `Reply with peer_send only if it asks for a reply.`) +
  `\n\n${m.text}`;
export const peerMessageOf = (text: string): PeerMessage | undefined => {
  const m = /^\[claude-ui peer message\] from=(\S+) name=(\S+)( wake)?( waits)?\r?\n[^\n]*\n\r?\n([\s\S]*)$/.exec(text);
  // An intro can follow the text (peer-links.ts withIntro): not part of the message.
  return m ? { from: m[1]!, name: m[2]!, wake: !!m[3], waits: !!m[4], text: m[5]!.split(`\n\n${PEER_LINK}`)[0]! } : undefined;
};
/** Prefix of the message the daemon sends a coordinator with the user's answer to its detached question (`question.detached`); shown like a notice. */
export const QUESTION_ANSWER = "[claude-ui question answer]";

/**
 * `model` is a `ModelInfo.value` from models.list; "default" = the SDK default model. `effort`: "default" = the model's default.
 * `permissionModes`: the modes this session can switch to (permissionModesFor: auto follows the session's model).
 */
export type SessionInfo = {
  id: string;
  cwd: string;
  state: SessionState;
  model: string;
  permissionMode: PermissionMode;
  effort: Effort;
  /** The primary agent prompts run as (Engines with `agents`); absent for Claude. */
  agent?: string;
  permissionModes: PermissionMode[];
  /** What the session's Engine supports; absent (an older daemon) = everything (capabilitiesOf). */
  capabilities?: EngineCapabilities;
  /** The Engine the session runs on; absent (an older daemon) = claude. */
  engine?: Engine;
};
/**
 * A `session.list` entry: a transcript from `listSessions()` (terminal CLI sessions too) or a session of this daemon run.
 * `archived`: hidden from the list unless the archived filter is on (SDK session tag "archived").
 * `transcript`: false until the first prompt; such a session cannot be renamed or archived (the SDK has no file to write to).
 * `coordinator`: started as coordinator; `coordinatorId` + `workerName`: a worker's link (sessions.json, survives restarts).
 * `live`: false when the session has no CLI process in this daemon (never prompted, `worker_close`, idle close, CLI ended, not loaded); absent while one runs (and from older daemons).
 */
export type SessionListItem = SessionInfo & { title: string; lastActivity: number; archived: boolean; transcript: boolean; coordinator?: true; coordinatorId?: string; workerName?: string; live?: false;
  /** An Assistant session (docs/spec.md "Assistant"): its cwd is the daemon's assistant folder, never a Project. */ assistant?: true;
  /** The session was started or driven by an Assistant session. */ origin?: "assistant";
  /** The Assistant session that watches this session. */ watchedBy?: string;
  /** GH-1287: the session's turn ended with its daemon (quit, restart by a script): when that daemon found it (ms). Cleared by the next turn or session.clearInterrupted. */
  interrupted?: number;
  /** GH-725: the sessions this one was continued in on another Side, per handoff id (sessions.json). */
  continuedTo?: Record<string, ContinuedLink>;
  /** The session was started by this Scheduled task (docs/spec.md "Scheduled tasks"). */
  scheduledTaskId?: string };
export type FsEntry = { name: string; path: string; isDir: boolean };

/**
 * Every client message carries a `reqId`; the daemon answers with a `reply` or an `error` with the same `reqId`.
 * `side`: the side (SideInfo.id) that handles it, on a daemon with sides; without it the daemon routes by session, terminal or path.
 */
export type ClientMessage = { reqId: string; side?: string } & (
  /** `coordinator`: the session gets the orchestration tools (docs/spec.md "Orchestration"); refused while orchestration is off. */
  /**
   * `permissionMode` / `effort`: the new session's own settings instead of the Engine's start mode (a Hub starting a worker on this Side, docs/spec.md "Orchestration"). From a browser, `effort` is the effort the client sets next (session.setEffort), not applied here: recorded with Engine and model as the Project's last choice (Settings `projects.lastUsed`).
   * `worker`: the session is a worker of the Hub's coordinator (a Side link is written before the reply); errors `bad_request` (name, mode), `orchestration_off`.
   * `draft`: the new-session tab's upload token (fs.upload `draft`); the session gets the id, and with it the folder, of those uploads; one claim per token. A `draft` already used by a loaded session of the same `cwd` and Engine returns that session and creates none (a retry after a lost reply).
   * `first`: the first message and its start settings; the daemon applies them and sends it before the reply (see FirstSend, CreateResult). Not with `worker`. An older daemon ignores the field. */
  | { type: "session.create"; cwd: string; model?: string; draft?: string; engine?: Engine; permissionMode?: PermissionMode; effort?: Effort; worker?: CreateWorker; first?: FirstSend }
  /** The session of `session.create` with `cwd` whose `first.once` is `once`: waits while it runs, never creates or restores. For a create whose reply was lost. Reply FirstSendResult. */
  | { type: "session.firstSend"; cwd: string; once: string }
  /** Binary and version of OpenCode, never starts its server. Reply OpenCodeStatus. */
  | { type: "opencode.status" }
  /** Every `codex.*` request is for the Codex of `side` (absent: of the Hub), which has its own binary and login; an unknown `side` is refused (`unknown_side`), never answered by the Hub. */
  /** Binary and version of Codex, never starts its app-server (runs `codex --version`). Reply CodexStatus. Refused (`unknown_type`) by a daemon without the Codex engine. */
  | { type: "codex.status" }
  /** The login of Codex. Without `start` a stopped app-server stays stopped (`stopped`). Reply CodexAccountResult. */
  | { type: "codex.account"; start?: true }
  /**
   * `browser` and `device`: Codex signs in through a page. `browser` = the page calls back to the machine of Codex (`codex_login_remote` for a browser elsewhere), `device` = a page and a code, for any browser. Reply CodexLogin; the end comes as `codex.account` with `login`. A new sign-in ends the one before.
   * `apiKey`: hands the key to Codex, which stores it; the daemon never logs or keeps `key`. Reply CodexAccountResult.
   */
  | ({ type: "codex.login" } & ({ method: "browser" | "device" } | { method: "apiKey"; key: string }))
  /** Ends a sign-in that waits; one that is over is no error. Reply `{}`. */
  | { type: "codex.loginCancel"; loginId: string }
  /** Codex removes its saved login. Reply CodexAccountResult; error `codex_busy` while a Codex session runs. */
  | { type: "codex.logout" }
  /** Stops OpenCode's server (the next use starts it again) and drops its cached model data; broadcasts opencode.providersChanged. Reply `{}`; error `opencode_busy` while a turn runs, an OAuth login waits or a session is created. */
  | { type: "opencode.restart" }
  /** Providers of the OpenCode server with their login methods (starts the server). Reply OpenCodeProvidersResult. */
  | { type: "opencode.providers" }
  /** `api` method: stores `key` (`inputs` = the method's prompt values), reply OpenCodeProvidersResult. `oauth` method: reply OpenCodeLoginStart. `method` = index in the provider's `methods`. The daemon never logs or keeps `key`. */
  | { type: "opencode.login"; provider: string; method: number; key?: string; inputs?: Record<string, string> }
  /** Ends an OAuth login: waits for the browser (`auto`) or sends `code`. Reply OpenCodeProvidersResult; error `cancelled` after opencode.loginCancel. */
  | { type: "opencode.loginFinish"; provider: string; method: number; code?: string }
  /** Stops the daemon's wait of a pending OAuth login; reply `{}`. */
  | { type: "opencode.loginCancel"; provider: string }
  /** Removes the saved login of a provider; reply OpenCodeProvidersResult. */
  | { type: "opencode.logout"; provider: string }
  /** The mode a new session in `cwd` starts in: Claude settings `permissions.defaultMode` (local > project > user), when offered; else "default". */
  | { type: "session.defaultMode"; cwd: string }
  /** Commands and skills of a project, for the new-session tab's `/` menu (no session yet); the daemon caches the list per cwd for a minute. */
  | { type: "session.commands"; cwd: string; engine?: Engine }
  /** The primary agents of `cwd` for the new-session draft; none for Claude. */
  | { type: "session.agents"; cwd: string; engine?: Engine; /** A live session: its `agents` part is emitted again (the chooser's retry). */ sessionId?: string }
  /** `addProject`: an explicit open (link, notification) of a session of a project that is not added adds the project; a resubscribe must not. */
  /** `background`: follow only (unread markers); it does not keep the session's CLI from the idle close (docs/spec.md "Idle close"). */
  | { type: "session.subscribe"; sessionId: string; sinceSeq: number; logEpoch?: string; addProject?: boolean; background?: boolean; paged?: boolean; from?: string; known?: [string, string][] }
  /** Stops this connection's events of the session; reply `{}`. Never restores a session. */
  | { type: "session.unsubscribe"; sessionId: string }
  /** The page of whole turns before `before` (a cursor's id); `until` (part id, or API message id) extends it back to the turn holding that part. Reply `PageResult`. */
  | { type: "session.page"; sessionId: string; logEpoch: string; before: string; until?: string }
  /** Edit/Write calls (and their results) older than the cursor `before`, for the changes tab. Reply `EditsResult`. */
  | { type: "session.edits"; sessionId: string; logEpoch: string; before: string }
  /** Done Artifact publishes (and their results) older than the cursor `before`, for the Artifacts pane (GH-176). Reply `ArtifactsResult`. */
  | { type: "session.artifacts"; sessionId: string; logEpoch: string; before: string }
  /** A base64 payload a snapshot or page left out (images.ts omitMedia): `index` into the tool_result output or the user_text images. Reply `MediaResult`; error `unknown_media`. */
  | { type: "session.media"; sessionId: string; partId: string; index: number }
  /** URL of the local page an Artifact publish part of the session names (GH-175, GH-335); reply ArtifactPreviewResult. */
  | { type: "artifact.preview"; sessionId: string; partId: string }
  /** URL of the preview of an HTML file of the Files panel (GH-1020); `cwd` is the project folder: supporting files are served by their path below it. Reply HtmlPreviewResult; errors `bad_request`, `path_not_allowed`, `not_found`, `not_a_file`, `unsupported_type`, `too_large`. */
  | { type: "fs.htmlPreview"; path: string; cwd: string }
  // images: data URLs (`data:image/png;base64,...`); png, jpeg, gif, webp. Reply `{}`; `{ local: true }` (PromptResult) when the Engine ran the text as its own command (OpenCode `/compact`, `/undo`, `/redo`, `/clear`): no `user_text` echo follows, the client drops its pending bubble. `/undo` also sets `draft`: the undone prompt, which the client puts back into the prompt box.
  // once: a repeat with the same key on the same session is not sent again; it gets the first one's reply or error (a retry after a lost reply). Ignored by an older daemon. The web app sends `once` with `check`/`compact`.
  // cold (docs/spec.md "Quick compact" › "Cold cache"): absent = no check. "check" (the prompt box): by the setting `sessions.coldCacheCompact` an eligible prompt is held back and the reply carries `cold` (Ask), compacts in place first (Always) or goes as is (Never, not eligible). "compact": the user picked Compact and send. "send": the user picked Send. The reply of "check"/"compact" carries `compacted` when a compact ran or was refused; a refused or failed compact never loses the prompt.
  | { type: "session.prompt"; sessionId: string; text: string; images?: string[]; once?: string; cold?: "check" | "compact" | "send" }
  /** Bash mode: runs `command` with the user's shell in the session cwd; output streams as a `bash` part; Claude sees it with the next prompt. `session.interrupt` kills it. Idle: runs, reply `{}`. Busy (turn, pending input, rewind, shell command, terminal CLI turn): queued as a bash item (`prompt_queue`), reply `{ itemId }`; error `queue_full`. */
  | { type: "session.bash"; sessionId: string; command: string; once?: string }
  | { type: "session.setModel"; sessionId: string; model: string }
  /** Applies from the next turn on (`setPermissionMode()`); the session's start option before its query runs. */
  | { type: "session.setPermissionMode"; sessionId: string; mode: PermissionMode }
  /** Applies from the next turn on (`applyFlagSettings({effortLevel})`); the `effort` start option before the query runs. */
  | { type: "session.setEffort"; sessionId: string; effort: Effort }
  /** Applies from the next prompt; one of the session's `agents`. */
  | { type: "session.setAgent"; sessionId: string; agent: string }
  /**
   * Attach button, non-image file: the daemon stores it in a folder of its own (a browser cannot tell a file's path)
   * and replies its absolute path, which the prompt gets as an `@path` mention. `data`: base64 content.
   * Stored in the folder of `sessionId`, or of the draft `draft` (64 hex chars, made by the client, secret) before the
   * session exists; one of them is required.
   */
  | { type: "fs.upload"; name: string; data: string; cwd?: string; sessionId?: string; draft?: string }
  /** Stops the running turn; a no-op while idle. */
  | { type: "session.interrupt"; sessionId: string }
  /** Drops the session's scheduled continue (auto_continue); reply `{}`, also when none was scheduled. */
  | { type: "session.cancelContinue"; sessionId: string }
  /** GH-1287: removes the session's interrupted mark; reply {}. Never restores a session. */
  | { type: "session.clearInterrupted"; sessionId: string }
  /** Queues a message: sent as a prompt when the session is next idle (docs/spec.md "Queued messages"). Reply `{ itemId }`; errors bad_prompt, bad_images, queue_full, session_not_live. */
  | { type: "session.enqueue"; sessionId: string; text: string; images?: string[] }
  /** Removes a queued message (Delete, Edit); reply `{ text, images, bash? }`; error unknown_item. */
  | { type: "session.dequeue"; sessionId: string; itemId: string }
  /** Send now: removes the item and sends it like session.prompt (steers a running turn); reply `{}`; errors unknown_item and the session.prompt codes (the item stays queued on failure). A bash item while busy: error `session_busy`. */
  | { type: "session.sendQueued"; sessionId: string; itemId: string }
  /** Stop agent: stops one running subagent run (`subagentId` = its subagent part id); the turn goes on. `unknown_subagent` when none runs. */
  | { type: "session.stopSubagent"; sessionId: string; subagentId: string }
  /** Run in background (GH-440): moves the running foreground Bash call `toolUseId` to the background (`backgroundTasks()`, Ctrl+B in Claude Code); the turn goes on. Also the running bash mode command whose `bash` part id is `toolUseId` (GH-485): the session is free, the command runs on as a background shell. Errors `unknown_shell` (no foreground task of that call runs), `background_failed`. */
  | { type: "session.backgroundShell"; sessionId: string; toolUseId: string }
  /** Allow and retry (GH-711): the tool call `toolUseId` (`denial.by` "classifier" on its part) was denied by the auto mode classifier: arms a one-shot approval for that exact call (same tool and command/input) and sends a follow-up user message that asks Claude to run it again; the part is re-emitted with `denial.allowed`. The approval lives until the call matches, the follow-up's turn ends, Stop, or the CLI closes. Reply `{}`. Errors `unknown_call` (no such denied main-thread call, or already allowed), `unsupported` (OpenCode), `session_not_live`, `external_turn`, `bash_running`. */
  | { type: "session.allowDenied"; sessionId: string; toolUseId: string }
  /** Always allow (GH-756): like `session.allowDenied`, and saves the allow rule `denial.rule` of the denied call first: `scope` "session" (this session's CLI and restarts) or "local" (also `.claude/settings.local.json` at the repository root). Only after a throwaway auto mode CLI confirmed it keeps the rule; then sends the follow-up and re-emits the part with `denial.always`. Reply `{}`. Errors: those of `session.allowDenied`, plus `no_rule` (no rule fits this call), `ignored_in_auto` (auto mode would ignore the rule; the message says why), `managed_only`, `check_failed`, `settings_write_failed`, `rule_saved` (the rule is saved, a later step failed: the message says which; the call was not retried), `session_busy` (also: a save for that call runs). */
  /** The local settings file Always allow with scope "local" writes for this session (the repository root or main checkout; else the session folder). Reply `{ file }`. */
  | { type: "session.localSettingsFile"; sessionId: string }
  | { type: "session.alwaysAllowDenied"; sessionId: string; toolUseId: string; scope: "session" | "local" }
  /** Shells list (GH-442): the tail of background Bash call `toolUseId`'s output file (stdout and stderr merged, at most MAX_BASH_OUTPUT_CHARS chars); reply ShellOutputResult. Error `no_output` (no file known, it lies outside the CLI's task folder, or it is gone). */
  | { type: "session.shellOutput"; sessionId: string; toolUseId: string }
  /** Kill (GH-442): stops the running background shell `toolUseId` (`stopTask()`); its task_notification ends it. Also a bash mode command moved to the background (kills its process group). Errors `unknown_shell` (no task of that call runs), `stop_failed`. */
  | { type: "session.stopShell"; sessionId: string; toolUseId: string }
  /**
   * First answer wins; a later one gets `{ settled: false }`. "allow_always" applies `suggestions[ruleIndex]`
   * (all suggestions when ruleIndex is omitted). `message`: feedback for Claude with "deny".
   * `updatedInput`: the full tool input to run instead (edit before accept), with "allow"/"allow_always".
   */
  | {
      type: "permission.respond";
      requestId: string;
      decision: "allow" | "allow_always" | "deny";
      ruleIndex?: number;
      message?: string;
      updatedInput?: Record<string, unknown>;
    }
  /** `answers`: question text -> answer. First answer wins, like permission.respond. `choices`: question text -> the chosen option labels, then the Other text; optional, an Engine that needs the structure of a multi-select answer (OpenCode) uses it, Claude ignores it. */
  | { type: "question.respond"; requestId: string; answers: Record<string, string>; choices?: Record<string, string[]> }
  | { type: "models.list"; engine?: Engine; cwd?: string }
  /** `since`: the `version` of a list the client applied (`""`: none yet); the reply carries a `version` and may be a delta (GH-767). Without `since` the reply is the plain list. */
  | { type: "session.list"; since?: string }
  /** Every session ID this daemon has (live, or a transcript inside its roots), added project or not; the hub's lookup of an unlisted ID (GH-328), which names no ID. Reply SessionIdsResult. */
  | { type: "session.ids" }
  /** Hub to Side only: a session as text for the Assistant's `session_read` and `usage` (docs/spec.md "Assistant: observe"); the Hub checked the access. An Assistant session or an Aside is `unknown_session`. Reply SessionReadResult. */
  | { type: "session.read"; sessionId: string; mode?: "tail" | "summary" | "usage"; lastN?: number; part?: string; offset?: number }
  /** Adds a directory inside the roots to the known projects (kept across daemon restarts). */
  | { type: "project.open"; cwd: string }
  /** Removes a project from the list; files and transcripts stay. */
  | { type: "project.remove"; cwd: string }
  /** New project: a new folder `name` in `path` (the parent, inside the roots), `git init` unless `gitInit` is false; added to the projects. Reply ProjectOpenResult. Errors: bad_name, exists, path_not_allowed, not_found, git_failed (the folder stays, not added). */
  | { type: "project.create"; path: string; name: string; gitInit?: boolean; side?: string }
  /** Clone `url` into `name` in `path` (the parent) on the Side that owns `path`, then add it to the projects. `id` (client-made) names the clone for `project.cloneCancel` and tags the `project.clone.progress` stream. The clone runs on the Daemon until it ends, also when the browser closes. Reply ProjectOpenResult. Errors: bad_url, bad_name, exists, path_not_allowed, not_a_dir, auth_failed, git_failed, cancelled. */
  | { type: "project.clone"; path: string; url: string; name: string; id: string; side?: string }
  /** Stops the running clone `id` (kills git); the partial folder stays. The clone answers `cancelled`. Reply `{}`. */
  | { type: "project.cloneCancel"; path: string; id: string; side?: string }
  /** Reply `{settings}` (docs/spec.md "Settings"). */
  | { type: "settings.get" }
  /** Sets only the fields in `patch`; reply `{settings}`, error `bad_settings` for an invalid value. Broadcasts `settings_changed`. */
  | { type: "settings.set"; patch: SettingsPatch }
  /** Sets one Project's entry of `projects.overrides` (`side`: its Side id, `cwd`: its own folder) and keeps every other entry, so two browsers saving different Projects both persist. `overrides` replaces that Project's entry; `null` or an empty object removes it. Same checks as the whole-map patch. Reply SettingsResult, error `bad_settings`; broadcasts `settings_changed`. A daemon that replies `projectPatch` has it; an older one answers `unknown_type`. */
  | { type: "settings.project"; side: string; cwd: string; overrides: ProjectOverrides | null }
  /** GH-622 "I'll be back": upserts the Back mark of an assistant reply. A new mark makes the daemon send the brief turn at once. `remindMs` (a whole number, BACK_REMIND_MIN_MS..BACK_REMIND_MAX_MS) sets the reminder `now + remindMs` on the daemon's clock and re-arms a fired one (Snooze); `null` removes it (Dismiss). Reply `{}`; broadcasts `settings_changed`. Errors bad_request, unknown_session, too_many_marks. */
  | { type: "back.set"; sessionId: string; partId: string; title: string; lastLine?: string; prompt?: string; note?: string; remindMs?: number | null }
  /** Removes the Back mark (Done). A queued brief turn is removed from the queue; a running one goes on and its answer is dropped. */
  | { type: "back.done"; sessionId: string; partId: string }
  /** Refresh or Retry: sends a new brief turn for the mark. Error `brief_busy` while one is queued or running, `unknown_mark`. */
  | { type: "back.brief"; sessionId: string; partId: string }
  /** GH-1117 Discussion mode (docs/spec.md "Discussion mode"): one Point of a Discussion on an assistant reply. The first Point of a session creates the Discussion; the Point is an Aside forked at the session's latest fork-safe message, the first prompt carries the anchor. `anchor` absent: the whole reply. Reply `{discussion, point, session, from}`. Errors bad_request, unknown_session, discussion_active (another reply has one), too_many_points, discussion_unsupported (an Engine that cannot fork). */
  | { type: "discussion.point"; sessionId: string; partId: string; title: string; anchor?: DiscussionAnchor; /** The reply text when the Point has no excerpt (cut to DISCUSSION_REPLY_MAX), for the first prompt. */ reply?: string; text: string }
  /** Done on a Point: the outcome turn runs in the Point's session (status `summarizing`); again on a done Point = regenerate. Reply `{}`. Errors unknown_discussion, unknown_point, discussion_busy. */
  | { type: "discussion.done"; sessionId: string; id: string; pointId: string }
  /** The user's edit of a Point's outcome (status `done`). Reply `{}`. */
  | { type: "discussion.outcome"; sessionId: string; id: string; pointId: string; outcome: string }
  /** Skip (`skipped: true`) or include a Point; a skipped Point is left out of the announce turn. Reply `{}`. */
  | { type: "discussion.skip"; sessionId: string; id: string; pointId: string; skipped: boolean }
  /** Deletes a Point and its Aside; the last Point of an `active` Discussion removes the Discussion. Reply `{}`. */
  | { type: "discussion.deletePoint"; sessionId: string; id: string; pointId: string }
  /** End: open Points get their outcome turns in parallel, then one tagged announce turn goes to the owner through the prompt queue. `carry`: the message the user typed (a normal message ends the Discussion). Reply `{}`. Errors unknown_discussion, bad_request. */
  | { type: "discussion.end"; sessionId: string; id: string; carry?: { text: string; images?: string[] } }
  /** Cancel send: allowed while `ending` (until the queue item is taken); the Discussion is `active` again. Reply `{carry?}`: the carried text, for the prompt box. */
  | { type: "discussion.cancelSend"; sessionId: string; id: string }
  /** Cancel discussion: deletes every Point session and the record; sends nothing. Reply `{}`. */
  | { type: "discussion.cancel"; sessionId: string; id: string }
  /** Send update: after a send, one update turn with the Points whose outcome changed since. Reply `{}`. */
  | { type: "discussion.update"; sessionId: string; id: string }
  /** Saves (string) or clears (null) the Jira token in secrets.json; write-only. The token belongs to the origin of the Jira URL in effect: the global one, or with `project` the one that Project's overrides set (a Project without its own URL: the global one). Reply SettingsResult; broadcasts `settings_changed`. Error `bad_settings`. */
  | { type: "jira.token"; token: string | null; project?: ProjectRef }
  /** Saves a named Claude token (from `claude setup-token`) in secrets.json; write-only, at most 20. Reply SettingsResult; broadcasts `settings_changed`. Error `bad_settings`. Hub only. */
  | { type: "claude.account.add"; name: string; token: string }
  /** Removes a token account; when it was the active one the account falls back to Default. Reply SettingsResult; broadcasts `settings_changed`. Hub only. */
  | { type: "claude.account.remove"; id: string }
  /** Checks a token account with one minimal CLI turn (Haiku, no tools) in a throwaway CLI config; never changes the active account or any session. Reply {} on success; errors claude_auth (token refused: invalid, expired, revoked), claude_test_failed (network, timeout, other; message = the CLI's one-line reason), bad_settings (unknown id, cloud provider env). Hub only. */
  | { type: "claude.account.test"; id: string }
  /** Test connection with the saved Jira settings and token (with `project`: the Jira settings that Project's overrides replace, and the token of their URL's origin). Reply `{user}` (display name); errors jira_not_configured, jira_auth, jira_unreachable, jira_failed. */
  | { type: "jira.test"; project?: ProjectRef }
  /** Ticket tab: no `text` = the Ticket filter's tickets (`settings.jira.jql`, default my open ones; 20); a key or ticket URL = that ticket; other text = summary search (inside the Ticket filter when set). `project`: as `jira.test`. Reply JiraSearchResult; errors as `jira.test`. */
  | { type: "jira.search"; text?: string; project?: ProjectRef }
  /** Performance data of this daemon (docs/spec.md "Performance monitor"); reply PerfReport. */
  | { type: "perf.report" }
  /** First-send timings of this browser (docs/spec.md "Performance monitor"): ms since send pressed, per mark; reply {}. Ignored while the monitor is off. */
  | { type: "perf.client"; marks: Partial<Record<PerfClientMark, number>> }
  /** Empties the performance store; reply {}. */
  | { type: "perf.clear" }
  /** Dictation (docs/spec.md "Dictation"): downloads and checks the speech engine and the model of `lang` when they are missing; reply VoiceInstall. Runs as long as the download needs; error voice_failed. */
  | { type: "voice.install"; lang: VoiceLang }
  /** Sets the SDK custom title (the terminal CLI shows it too). Needs a transcript: a session with no prompt yet has none. */
  | { type: "session.rename"; sessionId: string; title: string }
  | { type: "session.archive"; sessionId: string; archived: boolean }
  /** Removes the transcript. Refused while a turn runs or input is pending: stop it first. */
  | { type: "session.delete"; sessionId: string }
  /** Assistant: the user's answer to an `access_request` part of the Assistant session `sessionId`. Handler: access slice. */
  | { type: "assistant.access"; sessionId: string; requestId: string; approve: boolean; /** A card with items (GH-1288): the ids of the approved rows (absent with approve: all rows). */ items?: string[] }
  /** Assistant watch (docs/spec.md "Assistant: watch"): the user stops watches of the Assistant session `sessionId`; `sessionIds` absent = every session it watches. Same path as the `unwatch` tool (link cleared, queued events dropped); ids it does not watch are skipped. Reply AssistantUnwatchResult; broadcasts `sessions.changed` when one changed. Errors bad_request, not_found. */
  | { type: "assistant.unwatch"; sessionId: string; sessionIds?: string[] }
  /** Web app Close worker (docs/spec.md "Orchestration"): as `worker_close` for the worker's own coordinator. Reply `{}`; errors not_worker, unknown_worker, unknown_session, held_elsewhere, stop_timeout, has_workers, background_running. */
  | { type: "worker.close"; sessionId: string }
  /** /btw (docs/spec.md "Aside"): forks the session into an Aside and sends `text` there. Reply AsideOpenResult; errors bad_prompt, unknown_session, aside_unavailable, aside_failed. */
  | { type: "aside.open"; sessionId: string; text: string }
  /** Quick compact (docs/spec.md "Quick compact"): digests the session into a new one on the same Engine, or in place (the reply's `session.id` is the source's) when its `quickCompactInPlace` flag is set. A new session archives the source session (at once, or when its background tasks end: reply `source`). Reply QuickCompactResult; errors unknown_session, quick_compact_busy (a turn or background task runs, a terminal CLI has the session open; `message` is the reason), quick_compact_unavailable, quick_compact_failed. */
  | { type: "session.quickCompact"; sessionId: string }
  /** /fork (GH-1310, `forkAt`): a new session with the history before user message `messageId` (all of it without one), the settings of this one. Reply SessionForkResult; errors unknown_session, fork_unavailable, fork_failed, bad_request. */
  | { type: "session.fork"; sessionId: string; messageId?: string }
  /** /share and /unshare (GH-1310, OpenCode 1): turns the session's share link on (an existing link is reused) or off. Reply SessionShareResult (`url` when on); errors unknown_session, bad_request, share_unsupported, share_failed (`message` is OpenCode's, e.g. "Sharing is disabled in configuration"). */
  | { type: "session.share"; sessionId: string; on: boolean }
  /** Continue on another Side (GH-725, docs/spec.md "Continue on another Side"): sends the tagged handoff turn (`handoffPrompt`) to the session through its prompt queue. Reply `{ id }` (the handoff id, 12 hex; the tag line of the turn names it). Errors unknown_session, session_busy (not idle), bad_request (an Inline, Aside or read-only session). */
  | { type: "session.handoff"; sessionId: string; /** The target Side's name for the prompt (at most 100 characters). */ to?: string }
  /** Continue on another Side: saves the outgoing link of the source session (`SessionListItem.continuedTo`). Reply `{}`; errors unknown_session, bad_request. */
  | { type: "session.continued"; sessionId: string; handoffId: string; to: ContinuedLink }
  /** Continue on another Side: the files of the session's own upload folder (`paths` as `fs.upload` returned them), base64. At most CONTINUE_EXPORT_FILES files and MAX_UPLOAD_BYTES in total; others come back in `skipped`. Reply UploadsExportResult; errors unknown_session, bad_request. */
  | { type: "uploads.export"; sessionId: string; paths: string[] }
  /** Continue on another Side: the URL of a remote of `cwd`'s repository, as configured (the clone needs it as is; it leaves the daemon only in this reply). `remote` absent: the push remote, else the upstream remote, else the only remote, else origin. Reply GitRemoteUrlResult. */
  | { type: "git.remoteUrl"; cwd: string; exact?: true; remote?: string }
  /** Closes the Aside overlay: stops its CLI, deletes its transcript and link. Reply `{}`; errors not_an_aside. */
  | { type: "aside.close"; sessionId: string }
  /** Keep as session: the Aside becomes a listed Session (link to its owner dropped). Reply `{}`; errors unknown_session, not_an_aside. */
  | { type: "aside.keep"; sessionId: string }
  /** A Hub keeps a worker open (worker_keep_open): `keepOpen` true keeps the CLI after each turn. Reply `{}`; errors not_worker. */
  | { type: "worker.keepOpen"; sessionId: string; keepOpen: boolean }
  /** Peer links (docs/spec.md "Peer links", "on a Side"), Hub to Side only (bad_request from a browser). This connection takes the Side's `peer.request`s. Reply `{}`. */
  | { type: "peer.attach" }
  /** The workers below `sessionId` on the Side. Reply PeerTreeResult. */
  | { type: "peer.tree"; sessionId: string }
  /**
   * A Peer message for worker `sessionId` of the Side: `name` is the sender's Peer name, `wake` false = the link has no wake left, `intro` = the
   * line about its Peers. Without `text` only the intro is steered in (`idle` when the worker runs no turn). Reply PeerDeliverResult; errors
   * peer_stopped, peer_no_wake, unknown_session, peer_failed (`message` is the reason).
   */
  | { type: "peer.deliver"; sessionId: string; from: string; name: string; text?: string; waits?: boolean; wake: boolean; intro?: string }
  /** The Hub's answer to a `peer.request`. Reply `{}`. */
  | { type: "peer.answer"; id: string; result?: PeerAnswerResult; error?: { code: string; message: string } }
  /** Web app Remove worker: as `worker_remove` (session and transcript deleted, link dropped, worktree kept). Reply `{}`; errors not_worker, unknown_worker, held_elsewhere, session_running, has_workers, background_running, delete_failed. Broadcasts `sessions.changed`. */
  | { type: "worker.remove"; sessionId: string }
  /**
   * Scheduled tasks (docs/spec.md "Scheduled tasks"). The daemon of the machine that has the folder owns the task; a Hub forwards to a
   * Side (`side`, else the Side of `task.cwd` or of `taskId`), errors unknown_side, side_not_ready, side_unsupported (a Side that is too old).
   * Reply ScheduleListResult: the tasks whose folder is inside this daemon's roots, and those of its connected Sides; `side: "local"`: its own only.
   */
  | { type: "schedule.list" }
  /** Reply ScheduleTaskResult; errors bad_request, bad_schedule, cwd_not_allowed, side_unsupported, not_git, unknown_session, session_archived, too_many_tasks, save_failed. Broadcasts `schedule.changed`, as every change below. */
  | { type: "schedule.create"; task: ScheduledTaskInput; /** A model wrote it: the rules for the user's own settings apply. */ author?: "agent" }
  /** Reply ScheduleTaskResult; errors as `schedule.create`, and unknown_task. */
  | { type: "schedule.update"; taskId: string; patch: ScheduledTaskPatch; author?: "agent" }
  /** Removes the task and its history; its sessions stay. Reply `{}`; errors unknown_task, save_failed. */
  | { type: "schedule.delete"; taskId: string }
  /** Run now, also of a paused task. Reply ScheduleRunResult once the run is recorded; errors unknown_task, run_active, save_failed. */
  | { type: "schedule.run"; taskId: string }
  /** Reply ScheduleHistoryResult; errors unknown_task. */
  | { type: "schedule.history"; taskId: string }
  /** Without `path`: the allowlisted roots (of `side`). */
  | { type: "fs.list"; path?: string }
  /**
   * Starts a side (WSL distro, Docker container); replies when it is ready, `side_failed` with the next step for the user otherwise.
   * `setup`: `never` runs only a build that is installed (none: `side_failed`, the side stays `off`), `needed` (default) installs it
   * first when this build is not installed, `force` installs it again.
   */
  | { type: "side.start"; side: string; setup?: SideSetup }
  /** `error` row with a `mismatch` (remote older), or a ready Side whose Hub an attach started: runs `claude-ui update` there; this Hub attaches again afterwards. */
  | { type: "side.updateRemote"; side: string }
  /** Read-only look at a side (nothing is installed or started; the hub answers it, a side never sees it): reply `SideCheck`, error `unknown_side`. */
  | { type: "side.check"; side: string }
  /** Add SSH host: writes a `Host` block for `ssh user@host -p N [-i key] [-J jump]` to the ssh config (alias defaults to the host name). Reply `SshAddResult`; error `bad_request` with the reason (bad command, alias exists, no ssh). Broadcasts nothing: the list is read again. */
  | { type: "ssh.add"; command: string; alias?: string }
  /** "Start with Claude UI" (`start`: the hub starts the side with itself) and "Update automatically" (`update`) of a side; reply `{}`; error `unknown_side`, `bad_request`. */
  | { type: "side.prefs"; side: string; start?: boolean; update?: boolean }
  | { type: "session.rewindPreview"; sessionId: string; userMessageId: string }
  | { type: "session.rewind"; sessionId: string; userMessageId: string; mode: RewindMode; /** Of the `RewindPreview` the user confirmed. */ lastTurn?: string }
  /** @-mention autocomplete: fuzzy matches under `cwd` (a session's cwd, inside the roots). */
  | { type: "fs.search"; cwd: string; query: string }
  /** Find in files (docs/spec.md "Wire protocol"): git grep over the cwd's files, one reply FsGrepResult. A new one on the connection cancels the running one; a blank query only cancels. `includeIgnored` undefined: false in a git repository, true elsewhere. */
  | { type: "fs.grep"; cwd: string; query: string; regex?: boolean; globs?: string; includeIgnored?: boolean }
  /** Replace in files (docs/spec.md "Editor"): rewrites the listed match lines of files under `cwd`. `dryRun`: nothing is written, the reply has each line's new text. Apply: `mtime`/`size` from the dry run are required; a file that differs is skipped `changed`. */
  | { type: "fs.replace"; cwd: string; query: string; regex?: boolean; replace: string; dryRun?: boolean; files: { path: string; lines: number[]; mtime?: number; size?: number }[] }
  /** Undo of one applied replace (`FsReplaceResult.undoId`); `unsaved`: relative paths left alone (unsaved editor tabs). */
  | { type: "fs.replaceUndo"; cwd: string; id: string; unsaved?: string[] }
  /** Content search (docs/spec.md "Wire protocol"): streams `sessions.search.result`, then the reply SessionsSearchResult. A new search on the connection cancels the running one; a query under MIN_SEARCH_CHARS only cancels. */
  | { type: "sessions.search"; query: string; cwd?: string }
  /** Liveness probe: answered with `{}` by the daemon itself (never routed to a side). The page sends it after waking to find a zombie socket. */
  /** `note`: why the page's previous socket went down (close code, probe timeout), sent once after a reconnect; the daemon logs it. */
  | { type: "ping"; note?: string }
  /** The daemon's VAPID public key, for `PushManager.subscribe()`. */
  | { type: "push.key" }
  | { type: "push.subscribe"; subscription: WebPushSubscription }
  /**
   * The session this tab shows while focused and visible (none otherwise); pushes for it are suppressed.
   * `covered` (GH-158): the sessions this page shows in-app notification cards for (in-app on, page focused and visible); no push or desktop notification for them either. Absent otherwise; an empty array is a page with in-app on and no listed session.
   */
  | { type: "push.focus"; sessionId?: string; covered?: string[] }
  /** Opens a file or folder (absolute, inside the roots; `cwd` is the session folder, also inside) in the OS file manager (`reveal`), the default app (`default`, files only) or a detected editor. Any paired browser may ask; the app starts on the daemon machine. A Docker or SSH side's path: `side_unsupported`. Reply `{}`. Other errors: `bad_request`, `cwd_not_allowed`, `path_not_allowed`, `not_found`, `editor_missing`, `open_failed`. */
  | { type: "fs.openExternal"; path: string; cwd: string; with: "reveal" | "default" | EditorId | "custom" }
  /** Text files only; `mtime` (ms) identifies the disk version. */
  | { type: "fs.read"; path: string }
  /** A file or folder outside the allowlisted roots (docs/spec.md "Security", GH-1112). Without `grant`: what it is (`inside`: no grant needed; `granted`; `ask`: needs the user's confirm). With `grant` (files only): grants read-only access (`fs.read`, `fs.watch`) for the daemon's lifetime, to browsers on the daemon machine. Errors: `bad_request`, `path_not_allowed` (UNC or device path), `not_local` (browser not on the daemon machine, for any path outside the roots), `not_found`, `not_a_file`. Reply FsOutsideResult. */
  | { type: "fs.outside"; path: string; grant?: true }
  /** Image, SVG, video or audio file (extension allowlist): a URL that serves its bytes to this connection (docs/spec.md "Security"). */
  /** Image, SVG, video or audio file (extension allowlist): a URL that serves its bytes to this connection (docs/spec.md "Security"). With `hash` (and `cwd`): the file at that commit, `path` relative to the repository top as in git.fileAt, at most 32 MiB (a gitlink path: `bad_request` "Submodule: open its repository"; `exact` applies with `hash` only). A side's file or commit is served by the hub (bytes read with media.read). `sessionId`: a file outside the roots is served too when it lies in that session's uploads folder or Claude scratchpad (markdown images). */
  | { type: "fs.media"; path: string; cwd?: string; hash?: string; exact?: true; sessionId?: string }
  /** Bytes of a media file, or of the file at a commit (`cwd` + `hash`, as fs.media): `length` at most 1 MiB, 0 for only size, mtime and type. The hub reads a side's media with it for GET /media. Reply MediaReadResult. */
  | { type: "media.read"; path: string; cwd?: string; hash?: string; offset: number; length: number; exact?: true; sessionId?: string }
  /** Bytes of a preview file (the page or a supporting file `key`) of a nonce this connection got from artifact.preview; `length` at most 1 MiB, 0 for only size and mtime. Hub to side only: from a browser, `bad_request`. The side checks the file with the rules of /artifact on every piece. Reply MediaReadResult; errors `unknown_nonce`, `not_found`. */
  | { type: "preview.read"; nonce: string; key: string; offset: number; length: number }
  /** Overwrites an existing file. Fails with `conflict` when `baseMtime` is given and the disk version differs. */
  | { type: "fs.write"; path: string; content: string; baseMtime?: number }
  /** Local history of a file (docs/spec.md "Local history"; `path` must be inside the roots, else `path_not_allowed`). Reply HistoryListResult, newest first. */
  | { type: "history.list"; path: string }
  /** Content of one entry (`not_found` for an unknown id). Reply `{ content }`. */
  | { type: "history.read"; path: string; id: string }
  /** Snapshots the current content (reason `restore`), then writes the entry's content like fs.write (`conflict` when `baseMtime` differs). Reply `{ mtime }`. */
  | { type: "history.restore"; path: string; id: string; baseMtime?: number }
  /** `label`: 1..100 characters, no control characters. Reply `{}`. */
  | { type: "history.rename"; path: string; id: string; label: string }
  | { type: "history.delete"; path: string; id: string }
  /** A named entry of the file on disk (no merge, no dedupe; `too_large` over 256 KB). Reply `{ entry }`. */
  | { type: "history.create"; path: string; label: string }
  /** New empty file, or folder with `dir` (one level: the parent must exist). Fails `exists`, `bad_name`, `path_not_allowed`. Reply FsPathResult. */
  | { type: "fs.create"; path: string; dir?: boolean }
  /**
   * New name in the same folder (`name`: one path segment). A link is renamed, never followed. Fails `exists`, `bad_name`, `not_found`, `root_protected`, `in_use`. Reply FsPathResult.
   * GH-555: `dir` moves it into that folder (an existing folder in the roots; `into_itself` when `dir` is `path` or below it). `replace`: an existing target is replaced (a file: Local history entry `paste`; a folder: the whole folder).
   */
  | { type: "fs.rename"; path: string; name: string; dir?: string; replace?: boolean }
  /** GH-555: every file, folder and link below `path` (`path` itself first, `rel` ""); links are never followed. Fails `not_found`, `path_not_allowed`, `too_many` (> TRANSFER_MAX_ENTRIES), `too_large` (> TRANSFER_MAX_BYTES). Reply FsWalkResult. */
  | { type: "fs.walk"; path: string }
  /** GH-555: copies one file or link to `to` (same Daemon; `to` must not exist: `exists`; a folder: `not_a_file`). Reply FsPathResult. */
  | { type: "fs.copy"; from: string; to: string }
  /** GH-555: `length` bytes (at most CHUNK_BYTES, else `bad_request`) of a file from `offset`. Fails `not_a_file`. Reply FsChunkResult. */
  | { type: "fs.readChunk"; path: string; offset: number; length: number }
  /** GH-555: `data` (base64) at `offset`. Offset 0 creates the file exclusively (`exists`); later pieces need the file to have exactly `offset` bytes (`conflict`). `mode`: permission bits. Reply `{ size }`. */
  | { type: "fs.writeChunk"; path: string; offset: number; data: string; mode?: number }
  /** Deletes for good (no trash): a file, a link (never its target) or a folder with everything in it. `dryRun`: only counts. Fails `not_found`, `root_protected`, `in_use`. Reply FsDeleteResult. */
  | { type: "fs.delete"; path: string; dryRun?: boolean }
  /** Copy of a file next to it, named "<name> copy<.ext>", "<name> copy 2<.ext>", ... Files only (`not_a_file`), at most 512 MiB (`too_large`). Reply FsPathResult. */
  | { type: "fs.duplicate"; path: string }
  /** Replaces this connection's watched files; each change on disk sends `fs.changed`. */
  | { type: "fs.watch"; paths: string[] }
  /** Starts the user's shell in a PTY in `cwd` (inside the roots). It runs until closed or its shell exits, across reconnects. */
  | { type: "terminal.create"; cwd: string; cols: number; rows: number; login?: true }
  /** The terminals running in `cwd`, oldest first. */
  | { type: "terminal.list"; cwd: string }
  /** Replies the scrollback, then streams `terminal.output` to this connection. Attaching again is a no-op for the stream. */
  | { type: "terminal.attach"; terminalId: string }
  /** Stops streaming that terminal to this connection; it keeps running. */
  | { type: "terminal.detach"; terminalId: string }
  | { type: "terminal.input"; terminalId: string; data: string }
  | { type: "terminal.resize"; terminalId: string; cols: number; rows: number }
  /** Kills the shell. */
  | { type: "terminal.close"; terminalId: string }
  /**
   * Status bar: branch and diff size of `cwd` (a session's cwd, inside the roots).
   * `exact` (every git.* message below and `fs.media` / `media.read` with `hash`): refused with `not_git` "Not a repository top" unless `cwd` is its repository's top (an uninitialised submodule folder would answer for the superproject).
   */
  | { type: "git.status"; cwd: string; exact?: true }
  /** The refs stamp of `cwd`'s repository (as `GitStatus.refs`), from file stats only (no git process, never waits for a graph read). Reply GitRefsResult. */
  | { type: "git.refs"; cwd: string; exact?: true }
  /** Repository list of `cwd` (docs/spec.md "git.repos"): own repository, nested repositories and submodules found as VS Code finds them (Settings › Git), file system only (no git process). `openFiles`: absolute paths of open editor tabs (at most 50). `fresh`: skip the 10 s cache. Reply GitReposResult. */
  | { type: "git.repos"; cwd: string; openFiles?: string[]; fresh?: true }
  /** Commit graph page (docs/spec.md "Layout"): `skip` commits already loaded; `ref` a full ref name (refs/heads/… or refs/remotes/…) or `HEAD`, else all refs; `author`/`text` case-insensitive substrings; `fresh`: skip the daemon's page and branch caches (the Refresh button). Reply GitLogResult. */
  | { type: "git.log"; cwd: string; skip?: number; limit?: number; ref?: string; author?: string; text?: string; fresh?: boolean; exact?: true; /** Timeline (GH-565): `path` relative to the top; only the commits touching that file (`HEAD --follow`, no `ref`, no `branches` in the reply). */ path?: string }
  /** Reply GitCommitResult. */
  | { type: "git.commit"; cwd: string; hash: string; exact?: true }
  /** File text at a commit (`path` relative to the repository top). Same limits and error codes as fs.read (too_large, binary, not_utf8), not_found when absent, `bad_request` "Submodule: open its repository" for a gitlink (submodule) path. Reply `{ content }`. */
  | { type: "git.fileAt"; cwd: string; hash: string; path: string; exact?: true }
  /** Annotate (GH-564): `git blame` of the working-tree file (`path` relative to the repository top), so uncommitted lines come back `null`. Reply GitBlameResult. `too_large` (with `size`) over the editor read limit (2 MiB), `not_found`, `not_a_file`, `cwd_not_allowed`, `bad_request` bad path. */
  | { type: "git.blame"; cwd: string; path: string; exact?: true }
  /** Changes tab git modes (docs/spec.md "Layout"): the working tree (staged, unstaged, untracked) against HEAD (`base: "head"`) or against the merge base of HEAD and `ref` (`base: "branch"`; full ref under refs/heads or refs/remotes; omitted: the default branch). Reply GitDiffResult. */
  | { type: "git.diff"; cwd: string; base: "head" | "branch" | "commit"; ref?: string; exact?: true; fresh?: true }
  /** Hub to Side only: the Assistant's `git_status` / `git_diff` of a Side's folder. `within`: the Project or worktree folder the Hub checked, `cwd` must be inside it (`bad_request`); `denied`: folders of Projects without access the Hub knows, `granted`: the Projects with access. One of `denied`, or a stored Project of the Side that is not in `granted`, in the same repository: `no_access`. Reply GitReadResult. */
  | { type: "git.read"; cwd: string; what: "status" | "diff"; within: string; denied: string[]; granted: string[]; file?: string; staged?: boolean }
  /** Graph tab Fetch: `git fetch --all` in `cwd`'s repository (docs/spec.md "Layout", Graph tab). Reply GitRemoteResult; `remote` null outside a git work tree. */
  | { type: "git.fetch"; cwd: string; exact?: true; /** Fetch only the default branch's remote with `--prune` (Clean up). */ defaultRemote?: boolean }
  /** Branch menu data (docs/spec.md "Layout", Graph tab): where push/pull go and the exact git argv of each; `ref` a full refs/heads/ name. Reply GitBranchResult. */
  | { type: "git.branch"; cwd: string; ref: string; exact?: true }
  /** Push `ref` as `git.branch` showed it; `local`: the sha shown; `argv`: the git command shown in the dialog (the daemon runs it only when it computes the same, else `stale`); `lease`: force push with --force-with-lease=<remoteRef>:<lease>. Reply GitRemoteResult. */
  | { type: "git.push"; cwd: string; ref: string; local: string; argv: string[]; lease?: string; /** The remote-tracking hash the dialog showed (`trackingHash`), absent when none; a different one now is `stale`. */ tracking?: string; exact?: true }
  /** Changes tab Commit: commits exactly `paths` (relative to the repository top, as `git.diff` names them; a rename: both sides) with their working-tree content; other index and work-tree entries stay; hooks run. `amend`: rewrites HEAD (no path: its message only). `push`: the reply also carries the push dialog data of HEAD's branch. Reply GitCommitFilesResult. */
  | { type: "git.commitFiles"; cwd: string; paths: string[]; message: string; amend?: boolean; push?: boolean; exact?: true }
  /** Changes tab Rollback, step 1 (GH-558): what a rollback of `paths` (as `git.commitFiles`) would do and the token it needs. Reply GitRollbackPreviewResult. */
  | { type: "git.rollbackPreview"; cwd: string; paths: string[]; exact?: true }
  /** Changes tab Rollback, step 2: `paths` back to HEAD in the work tree and the index; `token` from the preview (changed since: `stale`); `deleteAdded`: also delete added (new) files, else they stay untracked. Reply GitRollbackResult. */
  | { type: "git.rollback"; cwd: string; paths: string[]; token: string; deleteAdded?: boolean; exact?: true }
  /** Changes tab hunk Rollback: undoes one hunk of the diff of `path` in the work tree only. `hunk.lines`: unified-diff lines (" x", "-x", "+x", "\\ No newline at end of file"); `newStart`: unified convention. The text no longer matching: `stale`. Reply GitRollbackResult. */
  | { type: "git.rollbackHunk"; cwd: string; path: string; hunk: { newStart: number; lines: string[] }; exact?: true }
  /** Branch menu Merge: `git merge --no-edit <ref>` into HEAD, as `git.branch` showed it (`local`, `headRef`, `headHash` and `argv` are the shown values; a change is `stale`). A conflict is a success whose reply carries `operation`. Reply GitWriteResult. */
  | { type: "git.merge"; cwd: string; ref: string; local: string; headRef: string; headHash: string; argv: string[]; exact?: true }
  /** Branch menu Rebase: `git rebase <ref>` of HEAD, same fields as `git.merge`. Reply GitWriteResult. */
  | { type: "git.rebase"; cwd: string; ref: string; local: string; headRef: string; headHash: string; argv: string[]; exact?: true }
  /** Conflict banner Continue: marks the conflicted files resolved (refused while conflict markers remain), then `<kind> --continue`; kind `conflict` only clears the unmerged entries. `kind` is the operation the banner showed (a different one now is `stale`). Reply GitWriteResult. */
  | { type: "git.continue"; cwd: string; kind: GitOperationKind; exact?: true }
  /** Conflict banner Abort: `<kind> --abort`; kind `conflict`: `git reset --merge`. Reply GitWriteResult. */
  | { type: "git.abort"; cwd: string; kind: GitOperationKind; exact?: true }
  /** Branch menu New branch: `git branch <name> <at|HEAD>`, or with `checkout` `git switch -c <name> [<at>]`. `at`: a full commit hash (absent = HEAD). Tracked local changes that would be overwritten: error code `local_changes`; `smart` stashes them, switches and applies them again (a conflict is a success whose reply carries `operation`). Refused while a merge, rebase or conflict is unfinished. Reply GitWriteResult. */
  | { type: "git.branchCreate"; cwd: string; name: string; at?: string; checkout?: boolean; smart?: boolean; exact?: true }
  /** Graph New Tag: `git tag <name> <hash>`, or `git tag -a -m <message> <name> <hash>` when `message` has text. `hash`: a full commit hash. `argv` must equal `tagCreateArgv(name, hash, message)` (else `stale`). Existing or invalid name: `bad_request`. Allowed during an unfinished operation. Reply GitWriteResult. */
  | { type: "git.tagCreate"; cwd: string; hash: string; name: string; message?: string; sign?: boolean; argv: string[]; exact?: true }
  /** Graph New Tag dialog data: the effective signing config (`tag.gpgSign`, `gpg.format`, `user.signingKey`), no signer is run. Reply GitTagSigningResult. */
  | { type: "git.tagSigning"; cwd: string; exact?: true }
  /** Stops this connection's running signed `git.tagCreate` (it replies `cancelled`, nothing is created). Reply {}. */
  | { type: "git.tagCancel"; cwd: string; exact?: true }
  /** Graph Remove Tag dialog data: the local tag and the configured remotes (no network). Unknown tag: `bad_request`. Reply GitTagResult. */
  | { type: "git.tag"; cwd: string; name: string; exact?: true }
  /** Graph Remove Tag dialog: whether `remote` has the tag (`git ls-remote`, network, credentials never asked). Reply GitTagRemoteResult. */
  | { type: "git.tagRemote"; cwd: string; name: string; remote: string; exact?: true }
  /** Graph Remove Tag: deletes `name` on each of `remotes` (lease on the shown `hash`), then locally. `hash` and every `argv` are what `git.tag`/`git.tagRemote` and the dialog showed (a change is `stale`). A remote failure stops before the local delete. Reply GitWriteResult. */
  | { type: "git.tagDelete"; cwd: string; name: string; hash: string; argv: string[]; remotes?: { remote: string; hash: string; argv: string[] }[]; exact?: true }
  /** Branch menu Checkout: `git switch --no-guess <branch>` for `refs/heads/x`, `git switch --track <ref>` for `refs/remotes/r/b` (a new local branch). Errors, `smart` and the reply as `git.branchCreate`. */
  | { type: "git.checkout"; cwd: string; ref: string; smart?: boolean; exact?: true }
  /** Graph commit menu data (GH-562): what Undo Commit, Revert Commit, Cherry-Pick and Reset Current Branch to Here can do for `hash`, with the exact git argv of each. `hard`: also the files a hard reset would lose (`lose`, `loseCount`, `dirty`). Reply GitCommitMenuResult. */
  | { type: "git.commitMenu"; cwd: string; hash: string; hard?: true; exact?: true }
  /** Commit menu Undo Commit, Revert Commit, Cherry-Pick: run the `argv` `git.commitMenu` showed against the shown HEAD (`headRef`, `headHash`); a change is `stale`. A conflict is a success whose reply carries `operation`. Reply GitWriteResult. */
  | { type: "git.undoCommit" | "git.revert" | "git.cherryPick"; cwd: string; hash: string; headRef: string; headHash: string; argv: string[]; exact?: true }
  /** Graph Edit Commit Message: `argv` = `rewordArgv(mode, hash, message, parent)` as shown, against the shown HEAD (`headRef`, `headHash`); a change is `stale`. A signing commit (`commit.gpgSign`) ends at a short timeout or on `git.rewordCancel` with "signing did not finish". Reply GitWriteResult. */
  | { type: "git.reword"; cwd: string; hash: string; message: string; headRef: string; headHash: string; argv: string[][]; exact?: true }
  /** Aborts this connection's running `git.reword` (also on connection close); the repository is put back as before. */
  | { type: "git.rewordCancel"; cwd: string; exact?: true }
  /** Commit menu Reset Current Branch to Here: `mode` and `argv` as shown; `dirty` (required for `hard`): the `git.commitMenu` fingerprint of the files the reset would lose. Reply GitWriteResult. */
  | { type: "git.reset"; cwd: string; hash: string; mode: "soft" | "mixed" | "hard"; headRef: string; headHash: string; argv: string[]; dirty?: string; exact?: true }
  /** The unfinished git operation of `cwd`'s repository (the Changes tab banner in Session mode, which has no `git.diff`). Reply GitOperationResult. */
  | { type: "git.operation"; cwd: string; exact?: true }
  /** Graph tab stash list of `cwd`'s repository, newest first (at most 500). Reply GitStashListResult. */
  | { type: "git.stashList"; cwd: string; exact?: true }
  /** Stash the local changes (`git stash push`); `includeUntracked`: also untracked files. Nothing to save: `bad_request`. Reply GitWriteResult. */
  | { type: "git.stashPush"; cwd: string; message?: string; includeUntracked?: boolean; exact?: true }
  /** Apply, pop or drop `stash@{index}`; `hash`: the entry's commit as the list showed it (another one there now: `stale`). Apply/pop conflict: a success whose reply carries `operation`. Reply GitWriteResult. */
  | { type: "git.stashApply" | "git.stashPop" | "git.stashDrop"; cwd: string; index: number; hash: string; exact?: true }
  /** Claude writes a commit message for `paths` (GH-559). `project`: the project cwd, the key of `git.commitMessageInstructions`. */
  | { type: "git.commitMessage"; cwd: string; paths: string[]; project?: string; exact?: true }
  /** Stops this connection's running `git.commitMessage` (it replies `cancelled`). `cwd`: that request's `cwd`, routing only (the Side that runs it). */
  | { type: "git.commitMessageCancel"; cwd: string }
  /** Pull `ref` (fast-forward only) as `git.branch` showed it; `local`: the sha shown; `argv`: the command shown. Reply GitRemoteResult. */
  | { type: "git.pull"; cwd: string; ref: string; local: string; argv: string[]; /** The remote-tracking hash the dialog showed (`upstreamHash`), absent when none; a different one now is `stale`. */ tracking?: string; exact?: true }
  /**
   * Creates a worktree in `<repo>/.claude/worktrees/` (docs/spec.md "Worktrees"). `name` only: folder `<name>` on branch `worktree-<name>`; nothing: a generated
   * name. `branch` (GH-447, may contain `/`): a new Created branch, folder = `branch` with `/` → `-`; `base`: its start point (a commit-ish, the Base picker
   * sends a full ref), default the "Worktrees" base rule. `checkout`: an existing branch (`refs/heads/x`, or `refs/remotes/<remote>/x` as a new local
   * `x` tracking it), not marked; no name, branch or base with it. Reply WorktreeCreateResult. Broadcasts `sessions.changed`.
   */
  | { type: "worktree.create"; cwd: string; name?: string; branch?: string; base?: string; checkout?: string }
  /** Local and remote branches for the Create worktree modal (GH-447); `fetch`: `git fetch --prune origin` first. Reply WorktreeBranchesResult. */
  | { type: "worktree.branches"; cwd: string; fetch?: boolean }
  /** A pasted pull request link (GitHub, GitLab, Bitbucket Server) of `cwd`'s origin: the origin branches at its head commit. Reply PullRequestBranchesResult; errors pr_other_repo, pr_not_found, pr_unsupported, git_failed. */
  | { type: "worktree.pr"; cwd: string; url: string }
  /** What removing `path` loses and whether it may be removed (docs/spec.md "Worktrees"); reply WorktreeStatusResult. */
  | { type: "worktree.status"; cwd: string; path: string; /** A Clean up scan or warming read: low git priority, cancelled by `worktree.cancel`. */ scan?: string }
  /** The last preview status of each path, without git (GH-463); `stale: true` when it would be recomputed. Reply WorktreeCachedResult. */
  | { type: "worktree.cached"; cwd: string; paths: string[] }
  /** Cancels the queued and running `worktree.status` requests of `scan` (replied `cancelled`). Reply {}. `cwd`: the scan's `worktree.status` `cwd`, routing only (the Side that runs it). */
  | { type: "worktree.cancel"; cwd: string; scan: string }
  /**
   * `git worktree remove --force` of a linked worktree inside the roots (not main, not locked, not a symlink), then `git branch -D` for a Created branch (git config `branch.<name>.claudeUiCreated`, or legacy `worktree-*`; ADR 0005),
   * `git branch -d` for another one only with `deleteBranch`; `expectSafe`: refused with `stale` unless status is still safe; `expect`: refused with `stale` when the current status has more uncommitted files, commits ahead or ignored files than listed (checked before and after the sessions and terminals close). Transcripts stay.
   * Reply WorktreeRemoveResult. Broadcasts `sessions.changed`.
   */
  | { type: "worktree.remove"; cwd: string; path: string; expectSafe?: boolean; expect?: { uncommitted: number; ahead: number; ignored?: number }; deleteBranch?: boolean }
  /** `/memory`: the instruction files in effect for `cwd` (the session's own, when given). Reply MemoryListResult; errors bad_cwd, cwd_not_allowed, config_unsupported, engine_off. */
  | { type: "memory.list"; cwd: string; sessionId?: string; engine?: Engine }
  /** Claude Code's own settings (`/config`), of the project `cwd` when given. Reply EngineConfigResult; errors config_unsupported, config_failed. */
  | { type: "engineConfig.get"; cwd?: string }
  /** Sets one key through the CLI's `/config`. Reply EngineConfigResult; errors config_unsupported, config_failed (`message` is the CLI's text). */
  | { type: "engineConfig.set"; cwd?: string; key: string; value: string }
  // MCP servers dialog (docs/spec.md "Config dialogs"): the live query of `sessionId` when it has one, else the config query of `cwd`. `engine`: the Engine of the shown session or new-session tab (absent = the session's own, else claude).
  /** Reply McpListResult. */
  | { type: "mcp.list"; cwd: string; sessionId?: string; engine?: Engine }
  /** `toggleMcpServer()`: persists for new sessions of the project; reply McpListResult. */
  | { type: "mcp.toggle"; cwd: string; sessionId?: string; engine?: Engine; name: string; enabled: boolean }
  /** Reply McpListResult. */
  | { type: "mcp.reconnect"; cwd: string; sessionId?: string; engine?: Engine; name: string }
  /** Reply McpAuthResult; the CLI then waits for the OAuth redirect on its callback port. */
  | {
      type: "mcp.authenticate";
      cwd: string;
      sessionId?: string;
      engine?: Engine;
      name: string;
      /** The user pastes the address: do not let the sign-in page return to claude-ui. */
      manual?: boolean;
      /** Set by the Hub only (deleted from a browser's message): the address of this Hub's callback page. An Engine that cannot use it answers its default flow. */
      redirectUri?: string;
    }
  /** How the sign-in with the flow id `McpAuthResult.callback` ended; reply McpAuthState. */
  | { type: "mcp.authResult"; id: string }
  /** The redirect URL pasted from a browser that could not reach the CLI's callback port. */
  | { type: "mcp.oauthCallback"; cwd: string; sessionId?: string; engine?: Engine; name: string; callbackUrl: string }
  /** HTTP/SSE servers only. */
  | { type: "mcp.clearAuth"; cwd: string; sessionId?: string; engine?: Engine; name: string }
  /** `claude mcp add --scope <scope>`; running sessions do not get it. Broadcasts `config.changed`. */
  | { type: "mcp.add"; cwd: string; engine?: Engine; name: string; scope: ConfigScope; config: McpAddConfig }
  /** `claude mcp remove --scope <scope>`; running sessions keep it until restarted. Broadcasts `config.changed`. */
  | { type: "mcp.remove"; cwd: string; engine?: Engine; name: string; scope: ConfigScope }
  // "Slash commands" dialog (docs/spec.md "Config dialogs"): the live query of `sessionId` when it has one, else the config query of `cwd`.
  /** `getSkillsDialog()`; reply SkillsResult (empty when the CLI does not support it). */
  | { type: "skills.list"; cwd: string; sessionId?: string; engine?: Engine }
  /** `claude edit-skill-overrides --json`, then `reloadSkills()` and a poll until the row shows `state`; reply SkillsSetStateResult. Broadcasts `config.changed`. */
  | { type: "skills.setState"; cwd: string; sessionId?: string; engine?: Engine; name: string; state: SkillState; handles?: SkillHandles }
  // Manage Plugins dialog (docs/spec.md "Config dialogs: plugins"): `claude plugin …` in `cwd`; each write then reloads plugins in
  // every live query and broadcasts `config.changed` (kind plugins). `engine`: the Engine of the shown session or new-session tab (absent = claude); OpenCode edits the plugin list of the project's opencode.json.
  /** Reply PluginsListResult. */
  /** `available`: also what can be installed, on an Engine with `pluginListUpdates`; the others always list it. */
  | { type: "plugins.list"; cwd: string; engine?: Engine; available?: boolean }
  /** `handle`: of the row the user saw (AvailablePlugin). Reply PluginWriteResult. */
  | { type: "plugins.install"; cwd: string; engine?: Engine; pluginId: string; scope: ConfigScope; handle?: string }
  /** `scope`: the installed row's (the CLI uninstalls from user scope otherwise). */
  | { type: "plugins.uninstall"; cwd: string; engine?: Engine; pluginId: string; scope?: PluginScope }
  | { type: "plugins.setEnabled"; cwd: string; engine?: Engine; pluginId: string; enabled: boolean }
  /** Reply PluginUpdateResult. */
  | { type: "plugins.update"; cwd: string; engine?: Engine; pluginId: string; scope: PluginScope }
  /** `reloadPlugins()` in every live query; reply ReloadResult. */
  | { type: "plugins.reload"; cwd: string; engine?: Engine }
  /** Closes the session's live query; its next prompt resumes the transcript in a new CLI. Error `background_running` while background work of the session runs. */
  | { type: "plugins.restart"; cwd: string; engine?: Engine; sessionId: string }
  /** Reply MarketplacesResult. */
  | { type: "marketplace.list"; cwd: string; engine?: Engine }
  /** `source`: GitHub repo, URL or path. Reply MarketplaceWriteResult. */
  | { type: "marketplace.add"; cwd: string; engine?: Engine; source: string }
  /** Uninstalls its plugins too. Reply PluginWriteResult. */
  | { type: "marketplace.remove"; cwd: string; engine?: Engine; name: string }
  /** Refreshes its catalog; Codex updates its installed plugins too. Reply MarketplaceWriteResult. */
  | { type: "marketplace.update"; cwd: string; engine?: Engine; name: string }
  // Addons (docs/spec.md "Addons"): Hub only, never routed to a Side. Each write broadcasts `config.changed` (kind addons, cwd "").
  /** Reply AddonsListResult. Re-reads local-folder addons. */
  | { type: "addons.list" }
  /** Clones (git) or reads (local) and validates; stored with approved [] (state needs_approval). Reply AddonInfo. */
  | { type: "addons.install"; source: AddonSource }
  /** Lists the `addon.json` files of a git repository (clone without checkout, no install). Reply AddonCandidate[]. */
  | { type: "addons.discover"; source: { kind: "git"; url: string; ref?: string } }
  /** git fetch; reply AddonUpdateCheck. */
  | { type: "addons.checkUpdate"; name: string }
  /** Checks out `sha` (the last checkUpdate's latest). Reply AddonInfo. */
  | { type: "addons.update"; name: string; sha: string }
  /** Approves `capabilities` (must equal the declared set) and enables. Reply AddonInfo. */
  | { type: "addons.approve"; name: string; capabilities: string[] }
  | { type: "addons.setEnabled"; name: string; enabled: boolean }
  /** Dev mode of a local-folder addon: the daemon watches the folder while the addon is enabled (`rev` of the AddonInfo changes on an edit). Reply AddonInfo. */
  | { type: "addons.setDev"; name: string; dev: boolean }
  /** Removes the record and, for git, `<config>/addons/<name>/`. Reply `{}`. */
  | { type: "addons.uninstall"; name: string }
  /** `target`: `fence:<lang>` or `tool:<name>`. Reply `{}`. */
  | { type: "addons.pickRenderer"; target: string; name: string }
  // Updates (docs/spec.md "Updates").
  /** Asks the registry now (Settings > About, the palette); reply UpdateCheckResult. A newer version also goes out as update_available. */
  | { type: "update.check" }
  /** Installs the available version into the daemon's versions dir; reply UpdateInstallResult. The daemon keeps running. */
  | { type: "update.install" }
  /** Restarts into the installed version once every session is idle (`now`: at once); reply UpdateRestartResult. */
  | { type: "update.restart"; now?: boolean }
  /** Creates (on) or removes the OS launcher shortcut on the Hub's machine (docs/spec.md "Launcher shortcut"). Reply `{installed}`; errors shortcut_unavailable, shortcut_failed. */
  | { type: "launcher.shortcut"; on: boolean }
);

/** `PushSubscription.toJSON()`. */
export type WebPushSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };
export type PushKeyResult = { publicKey: string };
/** Decrypted Web Push payload the service worker shows as a notification. */
export type PushPayload = {
  sessionId: string;
  title: string;
  body: string;
  /** Notification tag; absent: the session ID. A newer notification with the same tag replaces the older one. */
  tag?: string;
  /** No sound or vibration. */
  silent?: boolean;
  /** Only replaces an earlier notification (a request that settled); the desktop fallback shows nothing for it. */
  replace?: boolean;
  /** Of a scheduled run: the daemon's machine shows it also while Settings › Notifications › desktop is off. */
  always?: boolean;
  /** GH-622: a click opens the session with the mark panel of this assistant part (no turn is sent). */
  backPart?: string;
};

/** Claude Code `/rewind` modes: `both` restores code, then conversation. */
export type RewindMode = "code" | "conversation" | "both";

/**
 * `pos`: set when the event updates a timeline part that already exists; the seq of that part's first event (its position in the
 * session's order). A paged client uses it to tell updates of parts in a page it has not loaded from the ones it holds.
 */
export type Event = { type: "event"; sessionId: string; seq: number; pos?: number; part: Part };

/** Paging constants (docs/spec.md "Event log and sequence numbers"): a page holds whole turns, at least PAGE_TURNS of them or PAGE_PARTS parts. */
export const PAGE_TURNS = 10;
export const PAGE_PARTS = 400;
/** A snapshot `from` a turn (after a daemon restart) is capped at this many parts; over it the last page is sent. */
export const MAX_FROM_PARTS = 3000;

/** Where a page ends: `before` = id of the oldest loaded turn start (a top-level user_text), `pos` = its first seq in this daemon run. */
export type Cursor = { before: string; pos: number };
export type PosPart = { part: Part; pos: number };
/** Whole turns, oldest part first (parts as `omitMedia` leaves them); `older` absent = the start of the session. */
export type TimelinePage = { parts: Part[]; older?: Cursor };
/**
 * Paged subscribe reply: `heads` = the latest session_state, commands, context_usage, external_turn, quick_compact, auto_continue, limit_stop, model_retry, prompt_queue, todo_update events; `aux` = parts of the
 * unloaded region that whole-session features need (subagent, turn_result, running background Bash calls).
 */
export type Snapshot = { heads: Event[]; attentionSeq: number; page: TimelinePage; aux: PosPart[] };
/** A part the client already holds: its current `partHash` equals the one the client sent in `session.subscribe` `known` (GH-771). */
export type RefPart = { ref: string };
/** The `Snapshot` as a `session.subscribe` reply carries it when the request had `known`: `refs` is set, and `page.parts` and `aux[].part` may hold `RefPart`s. The client's store merges it into a plain `Snapshot`. */
export type SnapshotWire = Omit<Snapshot, "page" | "aux"> & { refs?: true; page: { parts: (Part | RefPart)[]; older?: Cursor }; aux: { part: Part | RefPart; pos: number }[] };
/** Limits of `session.subscribe` `known`: entries, part id length, hash length. */
export const KNOWN_MAX = 5000;
export const KNOWN_ID_MAX = 200;
export const KNOWN_HASH_MAX = 16;
export type PeerTreeResult = { workers: { id: string; path: string; chain: string[] }[] };
export type PeerDelivery = "reply" | "running turn" | "wake" | "waiting" | "idle";
export type PeerDeliverResult = { delivered: PeerDelivery };
/** `resolve`: only `sessionId`, the session `to` names. */
export type PeerAnswerResult = { sessionId: string; delivered?: PeerDelivery; note?: string };
export type PageResult = { page: TimelinePage };
export type MediaResult = { dataUrl: string };
export type EditsResult = { parts: PosPart[] };
export type ArtifactsResult = { parts: PosPart[] };

export type ServerMessage =
  | Event
  | { type: "reply"; reqId: string; result: unknown }
  /** The first message on every connection (before `plan_usage`): this daemon's persistent identity (`<config dir>/daemon-id`) and the epoch of its event log. A side daemon's hello is not relayed by the Hub. */
  | { type: "daemon_hello"; daemonId: string; logEpoch: string; /** What this build supports beyond the base protocol: `remoteWorkers` = `session.create.worker`, `worker.keepOpen`; `peerMessages` = the `peer.*` messages. Absent from older daemons. */ caps?: string[] }
  /** A worker of this Side sends a Peer message over a link of the Hub; only to a connection that sent `peer.attach`. `via`: the Hub's worker it is or is below. Answered with `peer.answer`. `stopped`: worker `from` was stopped, it is told its Peers again (`to` empty, no answer). */
  | { type: "peer.request"; id: string; op: "resolve" | "send" | "stopped"; via: string; from: string; to: string; text?: string; waits?: boolean }
  /** A watched file changed on disk; `path` as given in `fs.watch`, `mtime` 0 when it was deleted. */
  | { type: "fs.changed"; path: string; mtime: number }
  /** Sent to every connection after a rename, archive, delete, project open or project remove, worktree create or remove: refetch `session.list`. `deleted`: drop that session.
   *  `resubscribe`: a Side attached again; the sessions this connection had subscribed there have no feed any more: subscribe them again. */
  | { type: "sessions.changed"; deleted?: string; resubscribe?: string[] }
  /** Assistant `ui_open`: the web app opens that place. Handler: help slice. */
  | { type: "assistant.open"; target: { kind: "settings"; section?: string } | { kind: "session"; sessionId: string } | { kind: "focus" } | { kind: "projectSettings"; project: string } }
  /** One session's hits of a running `sessions.search`; `reqId` is the search request's. */
  | ({ type: "sessions.search.result"; reqId: string } & SessionSearchHits)
  /** Progress of a running `project.clone` (`reqId` is the clone request's): `line` is git's last progress line, `phase` and `percent` when it names them. At most 5 per second. */
  | { type: "project.clone.progress"; reqId: string; line: string; phase?: string; percent?: number }
  /** Plan usage, not a session event: on connect and on each change. `usage` null: no plan limits (API key, Bedrock, Vertex). */
  | { type: "plan_usage"; usage: PlanUsage | null }
  /** Plan usage of one Claude account (GH-900): `key` = `""` Default, `"cli"` (CLI login) or a token account id. One per account in use, on connect and on each change; `plan_usage` stays the global account's. */
  | { type: "account_usage"; key: string; usage: PlanUsage | null }
  /** Plan usage of the login of an Engine with one login of its own (Codex), on connect and on each change. `usage` null: none known, or no plan limits. Never a Claude account's. */
  | { type: "engine_usage"; engine: Engine; usage: PlanUsage | null }
  /** `engine_usage` of a Side, from the Hub. A type of its own: a page that does not know it would show the limits as the Hub's. */
  | { type: "side.engine_usage"; side: string; engine: Engine; usage: PlanUsage | null }
  /** Output of an attached terminal. */
  | { type: "terminal.output"; terminalId: string; data: string }
  /** The terminal's shell exited (or it was closed); sent to every attached connection. The terminal is gone. */
  | { type: "terminal.exit"; terminalId: string; exitCode: number }
  /** To every connection: an agent opened a terminal (terminal_open) with this start folder. A panel of that folder lists it; it is not attached yet. */
  | { type: "terminal.opened"; cwd: string; terminal: TerminalInfo }
  /** To every connection when OpenCode read a changed provider set (after a login or logout): its model list is stale. */
  | { type: "opencode.providersChanged" }
  /** To every connection when the login of Codex changed, Codex ended, or a sign-in through a page ended. Never the address or the code of a sign-in. */
  | ({ type: "codex.account" } & CodexAccountResult)
  /** `codex.account` of a Side, from the Hub (see `side.engine_usage`). */
  | ({ type: "side.codex.account"; side: string } & CodexAccountResult)
  /** To every connection of this daemon after `settings.set`. */
  | { type: "settings_changed"; settings: Settings; jiraToken?: boolean; jiraTokens?: string[]; claudeAccounts?: ClaudeAccountInfo[] }
  /** On connect: this daemon runs older code than is on disk (a source checkout changed after the start, or a newer install waits for a restart). `note` says which. */
  | { type: "daemon_stale"; note: string }
  /** GH-518: the Hub's machine slept while a session ran; to every connection when found, the last one again to each new connection. */
  | { type: "daemon_slept"; at: number; gapMs: number }
  /** To every connection after a config write (e.g. `mcp.add`) in `cwd`: an open dialog of that project refreshes (`cwd` "" for addons: Hub-wide). `reloadFailed`: set when plugins were reloaded: the sessions whose reload failed (empty: none; restart banners then clear). */
  | { type: "config.changed"; kind: ConfigKind; cwd: string; reloadFailed?: string[] }
  /** A Scheduled task or one of its runs changed, of this daemon or of a connected Side: refetch `schedule.list`. */
  | { type: "schedule.changed" }
  /** A newer claude-ui is on npm: on connect and when a check finds it. */
  | { type: "update_available"; version: string; current: string }
  /** The update under way, to every connection; after an install failure `update_available` is sent again. */
  | ({ type: "update_state" } & UpdateState)
  /** `size`: bytes of the file, on an fs.read refusal (binary, not_utf8, too_large). */
  | { type: "error"; reqId?: string; code: string; message: string; size?: number };

/**
 * `installing`: npm runs. `waiting`: the restart waits for `waitingFor` busy sessions (running turn, pending input or running
 * subagent run); "Restart now" would also end `terminals` terminals. `restarting`: the daemon exits; the browser reconnects.
 */
export type UpdateState = { phase: "installing" | "restarting" } | { phase: "waiting"; waitingFor: number; terminals: number };
/** `latest`: the newer version the daemon offers, none when this one is the latest. */
export type UpdateCheckResult = { current: string; latest?: string };
export type UpdateInstallResult = { installed: string };
/** `waitingFor`: 0 when the daemon restarts at once. */
export type UpdateRestartResult = { waitingFor: number };

/** `messageId`: a prompt's transcript uuid, an answer's API message id. `snippet`: at most ~120 chars around the first match, redacted. */
export type SearchHit = { messageId: string; role: "user" | "assistant"; snippet: string };
export type SessionSearchHits = { sessionId: string; cwd: string; title: string; hits: SearchHit[] };
/** `stopped`: why the scan ended before the last transcript: cap of sessions, time or byte budget, or a newer search. */
export type SessionsSearchResult = { scannedFiles: number; scannedBytes: number; ms: number; firstMs?: number; stopped?: "sessions" | "time" | "bytes" | "canceled" };
export const MIN_SEARCH_CHARS = 2;
export const MAX_SEARCH_CHARS = 200;

/** `first`: the outcome of `session.create.first` (`error`: the session exists, its first message was not sent). Absent: no `first` in the request, or an older daemon that ignored it. */
export type CreateResult = { session: SessionInfo; first?: { taken: true; /** As `PromptResult.local`. */ local?: true } | { error: { code: string; message: string } } };
/** The first message of a new session with its start settings, sent with `session.create`. `once`: names this message; a repeat with the same `cwd` gets the first outcome. `permissionMode`: the message is sent only in this mode. */
export type FirstSend = { once: string; permissionMode: PermissionMode; agent?: string } & ({ text: string; images: string[] } | { command: string });
/** `session.firstSend`: the session whose first message with this key was taken; absent: none. */
export type FirstSendResult = { session?: SessionInfo };
/** `from`: the Aside question's user_text part id: the popup subscribes from it (only the Aside's own messages). */
/** Reply of `session.prompt`: `local` = the Engine ran the text as one of its own commands and echoes nothing. */
/** `draft`: the prompt `/undo` took back (its shown text and image URLs); only the client that sent `/undo` gets it. */
export type PromptResult = {
  local?: true;
  draft?: { text: string; images: string[] };
  /** The prompt was NOT sent: the session's cache is cold and its context large (`tokens` now, `cap` the digest estimate); the user picks Compact and send or Send. */
  cold?: { tokens: number; cap: number };
  /** The prompt was sent after a Quick compact in place (`tokens` of the digest), or after the compact was refused (`skipped`: the reason). */
  compacted?: { tokens: number; summarised: boolean } | { skipped: string };
};
/** assistant.unwatch reply: the ids whose watch was cleared. */
export type AssistantUnwatchResult = { unwatched: string[] };
export type AsideOpenResult = { session: SessionInfo; title: string; from: string };
/** discussion.point reply: the Discussion and Point as stored, the Point's Aside session and `from` (the id of its first `user_text`, as `AsideOpenResult`). */
export type DiscussionPointResult = { discussion: Discussion; point: DiscussionPoint; session: SessionInfo; from: string };
/** Reply of `session.quickCompact`: the new session, the digest's size (~chars/4) and whether a model condensed the oldest part. */
/** `fallback`: the Engine compacts in place, but could not here (e.g. an untested OpenCode version): why `session` is a new one. */
/** `source` (new-session results only): what became of the source session: `archived` (no background task: archived now), `waiting` (a background task runs: the daemon archives it when the last one ends). Absent: the archive failed, the source stays listed. */
/** session.share. */
export type SessionShareResult = { url?: string };
/** session.fork. */
export type SessionForkResult = { session: SessionInfo };
/** `auto`: the auto memory the Engine writes itself. */
export type MemoryFile = { path: string; scope: "user" | "project" | "local" | "auto"; tokens?: number };
export type MemoryListResult = { files: MemoryFile[] };
/** `scope`: where the value is stored. `value` absent: not known. `overridden`: a `user` value that the project's own settings override. */
export type EngineConfigKey = { key: string; value?: string | boolean; options?: string[]; kind: "toggle" | "select" | "text"; scope: "user" | "project"; overridden?: boolean };
export type EngineConfigResult = { keys: EngineConfigKey[] };
/** Continue on another Side (GH-725): where a session went on. */
export type ContinuedLink = { sessionId: string; side: string; sideLabel: string; cwd: string; title?: string; at: number };
export const CONTINUE_EXPORT_FILES = 20;
export type UploadsExportResult = { files: { path: string; name: string; data: string }[]; skipped: { path: string; why: "outside" | "missing" | "too_large" }[] };
export type GitRemoteUrlResult = { url: string | null; remote?: string };
export type QuickCompactResult = { session: SessionInfo; tokens: number; summarised: boolean; fallback?: string; source?: "archived" | "waiting" };
/**
 * `logEpoch` differs from the one the client sent: its store belongs to an earlier daemon run and the events are a full replay.
 * `seq`: the last event seq when `session` was read; the replayed events up to it are older than `session`.
 */
/** `title`: as `session.list` titles the session, for a tab opened before (or without) the list. */
/** `planDirs`: the folders the session's CLI keeps plan files in (absolute), to find the plan of an ExitPlanMode call written there. */
/** `catchUp` (replay reply, no snapshot; absent from an older daemon): the latest head events (state, commands, todos, ...) as of `seq`, the unread `attentionSeq`, and `replayTo`, the seq of the last event the replay will send up to `seq` (`sinceSeq` when none). The replay skips the head events that `heads` supersedes, so the client applies the current state first, then the buffered replay at once at `replayTo` (GH-1192). */
export type CatchUp = { heads: Event[]; attentionSeq: number; replayTo: number };
export type SubscribeResult = { logEpoch: string; seq: number; session: SessionInfo; title: string; snapshot?: SnapshotWire; catchUp?: CatchUp; planDirs?: string[] };
/** session.setModel, session.setPermissionMode, session.setEffort, session.setAgent. */
export type SetModelResult = { session: SessionInfo };
/** opencode.status: `missing` no binary, `old` below OPENCODE_MIN (major 1) or OPENCODE2_MIN (major 2), `failed` the last start failed, `stopped` found and not started, `running`. `major`: the OpenCode major version of the binary (absent when none was read). */
export type OpenCodeStatus = { state: "running" | "stopped" | "missing" | "old" | "failed"; version?: string; major?: 1 | 2; path?: string; message?: string };
export type OpenCodeAuthPrompt = { type: "text"; key: string; message: string; placeholder?: string; when?: { key: string; op: "eq" | "neq"; value: string } } | { type: "select"; key: string; message: string; options: { label: string; value: string; hint?: string }[]; when?: { key: string; op: "eq" | "neq"; value: string } };
export type OpenCodeAuthMethod = { type: "api" | "oauth"; label: string; prompts?: OpenCodeAuthPrompt[] };
/** `source`: where the connection comes from; only `api` and `custom` (OAuth, plugin) can be logged out. `unavailable`: why `methods` is empty (OpenCode 2: a login only OpenCode's own app can run). */
export type OpenCodeProvider = { id: string; name: string; connected: boolean; source?: "env" | "config" | "custom" | "api"; methods: OpenCodeAuthMethod[]; unavailable?: string };
/** codex.status: `missing` no binary, `old` below CODEX_MIN, `failed` the last start failed, `stopped` found and not started, `running`. */
export type CodexStatus = { state: "running" | "stopped" | "missing" | "old" | "failed"; version?: string; path?: string; message?: string };
/** `signedOut`: Codex needs a login and has none. `provider`: the configured model provider needs none of Codex's. `other`: a login claude-ui does not name (Bedrock, Google Cloud). `stopped`: Codex does not run, the login is not known. */
export type CodexAccount = { state: "stopped" | "signedOut" | "apiKey" | "provider" | "other" } | { state: "chatgpt"; email?: string; plan?: string };
/** `account` absent: it could not be read. `login`: the last sign-in through a page; `ok` absent = it waits. No address, code or key is ever in it. */
export type CodexAccountResult = { account?: CodexAccount; login?: { id: string; ok?: boolean; error?: string } };
/** codex.login with a page: `code` is what the user enters there (`device`). Sent to the asking connection only. */
export type CodexLogin = { loginId: string; url: string; code?: string };
/** opencode.providers, and the login and logout requests that end with a changed list. */
export type OpenCodeProvidersResult = { providers: OpenCodeProvider[] };
/** opencode.login with an OAuth method: open `url`; `auto` = OpenCode finishes by itself, `code` = the user pastes a code. */
export type OpenCodeLoginStart = { url: string; mode: "auto" | "code"; instructions: string };
/** session.defaultMode. */
export type DefaultModeResult = { mode: PermissionMode };
/** session.commands. */
export type CommandsResult = { commands: SlashCommand[] };
/** session.agents. */
export type AgentsResult = { agents: AgentInfo[]; /** OpenCode subagents for the `@` picker; absent for Claude. */ subagents?: AgentInfo[] };
export type UploadResult = { path: string };
/** fs.upload / session.create `draft`: a secret token, 32 random bytes as lowercase hex. */
export const DRAFT_TOKEN = /^[0-9a-f]{64}$/;
/** fs.upload size cap; the client checks it before reading the file. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
/** permission.respond and question.respond. `settled`: false when the request was already settled (or unknown) and this answer was ignored. */
export type RespondResult = { settled: boolean };
export type ModelsResult = { models: ModelInfo[] };

/**
 * WebSocket subprotocols (browsers cannot set headers on a WebSocket): the client offers
 * `[WS_PROTOCOL, TOKEN_PROTOCOL_PREFIX + token]`; the daemon answers with `WS_PROTOCOL`.
 */
export const WS_PROTOCOL = "claude-ui";
export const TOKEN_PROTOCOL_PREFIX = "token.";

/** Reply to `session.ids`. */
export type SessionIdsResult = { ids: string[] };
/** Reply to `session.read`: tail, one reply part, summary or usage. */
export type SessionReadResult =
  | { sessionId: string; state: SessionState; entries: string[] }
  | { sessionId: string; state: SessionState; part: string; text: string; offset: number; total: number; nextOffset?: number }
  | { state: SessionState; firstPrompt: string; lastResult: string; todos: { content: string; status: string }[]; turns: number; costUsd: number }
  | { turns: number; costUsd: number; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheCreationTokens: number };
/** Reply to `git.read`; `read` null outside a git work tree. */
export type GitReadResult = { read: { branch: string; ahead: number; behind: number; files: { path: string; status: string }[]; truncated?: true } | { diff: string; truncated?: true } | null };

/**
 * `projects`: added project cwds only (project.open, a created session, a deep link), newest activity first.
 * `sessions`: only sessions of those projects and of their worktrees inside the roots.
 * `recentProjects`: cwds with sessions that are not added, newest activity first: suggestions for the Open project dialog.
 * `permissionModes`: the modes a new session can start in (permissionModesFor, for the default model).
 */
export type ListResult = {
  sessions: SessionListItem[];
  /** The Assistant's folder (docs/spec.md "Assistant"): `session.create` with this cwd makes an Assistant session. Absent: an older daemon. */
  assistant?: { cwd: string };
  projects: string[];
  recentProjects: RecentProject[];
  permissionModes: PermissionMode[];
  /** Every Engine of this daemon with its flags and the modes a new session starts with; the new-session tab reads the selected one. Absent (an older daemon): claude only. */
  engines?: { engine: Engine; capabilities: EngineCapabilities; permissionModes: PermissionMode[] }[];
  /** A hub with sides: `engines` of each ready side, by side id (a side's daemon may allow other modes, e.g. bypass). The new-session tab of a folder of that side reads its entry; absent: use `engines`. */
  sideEngines?: Record<string, NonNullable<ListResult["engines"]>>;
  /** A daemon with sides (WSL distros, Docker containers): every side, this daemon's own ("local": Windows, Linux or macOS) first. Absent: no sides. */
  sides?: SideInfo[];
  /**
   * A hub with the docker command: `ok` (a running Linux container exists), `empty` (the engine runs none) or `down` (the engine does not answer).
   * Absent: no docker command, or a daemon without this field (the Docker kind then shows only when a Docker side is listed).
   */
  docker?: DockerState;
  /** A hub with the ssh command: the SSH kind shows (and Add SSH host works) even with no host in the ssh config. */
  ssh?: true;
  /** Side of each listed project, recent project and session cwd that is not local. */
  cwdSides?: Record<string, string>;
  /** Git worktrees of each listed project that is in a git repository (docs/spec.md "Projects"), the main worktree first. */
  worktrees?: Record<string, Worktree[]>;
  /**
   * Repository of each listed project that is in a git repository with an `origin` remote: host and path of the URL, lower case, without
   * scheme, user, credentials, port and `.git` (`github.com/acme/repo`). The sidebar groups the projects with one key (docs/spec.md "Projects").
   * Absent: no such project, or an older daemon.
   */
  origins?: Record<string, string>;
  /** Names this list for `session.list {since}` (docs/spec.md "Session list versions"). Absent: an older daemon, never a delta. */
  version?: string;
  /** A reply to `since`: `sessions` holds only the rows added or changed since that version, `ids` every listed session id in list order. The other fields are whole. */
  delta?: true;
  ids?: string[];
};
/**
 * A git worktree of a project's repository, identified by its directory (canonical path). `main`: the repository's own checkout.
 * `branch`: the short hash on a detached HEAD. `outsideRoots`: listed, but no session can start there. `locked`: `git worktree lock`; never removable. `detached`: HEAD is detached (`branch` is then a short hash, not a branch).
 */
export type Worktree = { path: string; branch?: string; main: boolean; outsideRoots?: boolean; locked?: true; detached?: true; /** A removal is running (`worktree.remove` holds its mark). */ removing?: true };
export type WorktreeCreateResult = { path: string; branch: string };
/** One branch name of `worktree.branches`: `local` (refs/heads), `remote` (full ref, `origin` preferred), `worktree`: the path it is checked out in. */
export type BranchRow = { name: string; local: boolean; remote?: string; worktree?: string };
/**
 * `defaultBase`: the start point a new branch gets without a base, as text (`origin/main`, `HEAD`). `fetched`: the fetch ran;
 * `fetchError`: it failed (offline), the list holds the local refs.
 */
/** `worktree.pr`: the pull request number and the origin branch names at its head (empty: merged and deleted, or pushed over). */
export type PullRequestBranchesResult = { number: number; branches: string[] };
export type WorktreeBranchesResult = { branches: BranchRow[]; defaultBase: string; fetched?: boolean; fetchError?: string };
/** A Jira ticket row of the Ticket tab. */
export type JiraTicket = { key: string; type: string; summary: string; status: string };
export type JiraSearchResult = { tickets: JiraTicket[] };
/** Why a worktree cannot be removed now. */
export type WorktreeBlock = "locked" | "symlink" | "outside_roots" | "sessions_running" | "workers_running" | "removing" | "contains_worktree";
/**
 * `uncommitted`: changed and untracked files (ignored not); `untracked`: the untracked part of it; `commits`: commits only this worktree's branch
 * (or detached HEAD) holds, 0 when the branch is kept (not a Created branch); `ahead`: commits of HEAD in neither the base branch nor the upstream
 * (nor a same-name remote branch); `branchMerged`: a kept branch (not a Created branch, not detached) has no commit outside base or upstream (`git branch -d` may delete it);
 * `ignored`: ignored files that removal deletes (ignored directories git reports as a whole are not counted); absent in the preview (counted at removal only); `headTime`: ms of HEAD's last reflog write; `running`: its sessions that run or need input. `safety`: "blocked" when `blocked` is set, else
 * "has_work" when `uncommitted` or `ahead` (unless `mergedInto`), else "safe".
 */
export type WorktreeCachedResult = { statuses: Record<string, WorktreeStatusResult & { stale?: true }> };
export type WorktreeStatusResult = { /** ms since epoch of the git read behind this result. */ checkedAt: number; uncommitted: number; untracked: number; commits: number; ahead: number; ignored?: number; branch: string; branchMerged: boolean; headTime?: number; running: number; safety: "safe" | "has_work" | "blocked"; blocked?: WorktreeBlock; /** The changes are already in this base ref (squash or rebase merged). */ mergedInto?: string; /** The upstream branch was deleted on the remote (`[gone]`). */ upstreamGone?: true; /** GH-447: the branch is a Created branch (ADR 0005); removal deletes it. */ createdBranch?: true; /** GH-663: with `blocked: "workers_running"`, the worker (chain path) whose busy tree holds the worktree; absent for a plain session. */ heldBy?: string };
/** `branchKept`: why a kept branch the caller asked to delete stays (git's message). */
/** `ignoredDeleted`: ignored files removal deleted (counted at removal; the preview does not count them). */
export type WorktreeRemoveResult = { branchKept?: string; ignoredDeleted?: number };
/** Claude Code's worktree name rule; undefined when `name` is valid. */
export function worktreeNameError(name: string): string | undefined {
  if (!name || name.length > 64) return "Name must be 1 to 64 characters";
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return "Only letters, numbers, dots, hyphens, and underscores";
  if (name === "." || name.includes("..") || name.toLowerCase() === ".git") return "Name cannot be ., .git or contain ..";
}
/**
 * One Claude Code install the daemon reaches: its own (`local`), a WSL distro (`wsl:<distro>`), a running Docker container (`docker:<name>`) or an SSH host (`ssh:<alias>`), each with its own login,
 * transcripts, settings, MCP servers and plugins. `off`: not started yet (side.start sets it up); `error`: `message` says what to do.
 */
export type SideInfo = {
  id: string;
  label: string;
  /** `reconnecting`: the pipe to the Hub of the Side dropped; that Hub keeps running and this hub attaches again. */
  state: "off" | "starting" | "ready" | "reconnecting" | "error";
  message?: string;
  phase?: SidePhase;
  /** Docker, while starting: the install uses the host-assembled bundle (no npm in the container). */
  bundle?: boolean;
  /** Docker, while starting or after a failed start: why the install uses npm in the container instead of the bundle. */
  fallback?: string;
  /** While starting: why the Node.js found in the container or distro was not used (it did not start claude-ui), so claude-ui brings its own. */
  nodeNote?: string;
  /** Saved: the hub starts this side with itself ("Start with Claude UI"). */
  autoStart?: true;
  /** Only `false`: the hub does not update this side's claude-ui by itself. */
  autoUpdate?: false;
  /** Ready: the Hub there was started by an attach and runs another build; it is replaced by this build once nothing runs there. With `phase`: this hub still downloads or installs the build. */
  updatePending?: true;
  /** `error`: the Hub there speaks no frame schema of ours (ADR 0009). `remoteOlder`: Update (side.updateRemote) can fix it; else this claude-ui must be updated. `remoteSchema` absent: a Hub without an attach socket. */
  mismatch?: { local: string; remote: string; localSchema: [number, number]; remoteSchema?: [number, number]; remoteOlder: boolean };
  /** `off` and the installed claude-ui is not this build: an update is needed (Update). */
  update?: true;
  /** A saved side the hub does not list now (a Docker container that is not running); named for Settings and the sidebar. */
  missing?: true;
};
/** What a starting side is doing (`SideInfo.phase`, only while `state` is `starting`, or `ready` with `updatePending`). `downloading`: the hub fetches bundle parts. */
export type SidePhase = "downloading" | "packing" | "copying" | "installing" | "starting";
/** The Docker engine as the hub sees it (`ListResult.docker`). */
export type DockerState = "ok" | "down" | "empty";
/** `side.start` setup mode: run only what is installed, install when needed (default), install again. */
export type SideSetup = "never" | "needed" | "force";
/** `running`/`starting`: the side is up (nothing was run); `installed`: this build is installed, or a schema-compatible Hub runs there (can start); `install`/`update`: setup is needed; `blocked`: see `reason`. */
export type SideCheckVerdict = "running" | "starting" | "installed" | "install" | "update" | "blocked";
/** Why a check is blocked. */
export type SideCheckReason = "gone" | "not_running" | "unreachable" | "no_build" | "package_unreadable" | "node_missing" | "node_old" | "build_tools_missing" | "unpack_tools_missing" | "no_writable_path" | "npm_missing" | "windows_host" | "check_failed";
export type SideCheckFacts = {
  reachable: boolean;
  running?: boolean;
  /** Node.js version, e.g. "22.4.0"; absent when there is none. */
  node?: string;
  nodeOk?: boolean;
  buildTools?: { make: boolean; python3: boolean; cxx: boolean };
  /** This build (`current`), another build (`other`, named by `installedKey`) or nothing. */
  installed: "current" | "other" | "none";
  installedKey?: string;
  /** Docker: the writable folders among /tmp, /dev/shm and the home folder. */
  writable?: string[];
  /** Docker, WSL or SSH: the CPU (`uname -m`), C library and glibc version; `os`: an SSH host's `uname -s` (absent: Linux). */
  target?: { arch: string; libc: "glibc" | "musl" | "unknown"; glibc?: string; os?: string };
  /** Docker, WSL or SSH: how an install gets claude-ui in: the host-assembled bundle, or npm in the container, distro or host (`reason`: why not the bundle). */
  install?: { method: "bundle" | "npm"; reason?: string; /** Bundle only, when the hub looked at its cache: every part file is there (`cached`), or the start must download them (`download`). */ parts?: "cached" | "download" };
  /** Docker, WSL or SSH: tools and libraries found (each item of "What this container needs"). */
  tools?: { tar: boolean; gzip: boolean; npm: boolean; git: boolean; cxxRuntime: boolean };
  /** Docker: false when the container has no network (`--network none`). */
  network?: boolean;
  /** Docker or WSL: the installed build carries its own Node.js (a bundle install). */
  bundled?: boolean;
  /** A live Hub there whose frame schema overlaps ours (GH-619): a start bridges through it, nothing is installed. */
  hub?: { version: string };
};
/** Reply of `ssh.add`: the new SSH Side (`ssh:<alias>`), already in the list. */
export type SshAddResult = { side: string };
/** Reply of `side.check`. `message`: the user's next step in plain words (blocked, install, update). `key`: this claude-ui build. */
export type SideCheck = { verdict: SideCheckVerdict; reason?: SideCheckReason; message?: string; key: string; facts: SideCheckFacts; phase?: SidePhase };
export const LOCAL_SIDE = "local";
/** `lastActivity`: ms of its newest session. */
export type RecentProject = { cwd: string; sessionCount: number; lastActivity: number };
/** `cwd`: the canonical path of the opened project. */
export type ProjectOpenResult = { cwd: string };
export type FsListResult = { entries: FsEntry[] };
/** Dry run of a code rewind: files it would restore (empty = no code options); `conversation` false for the first prompt. */
export type RewindPreview = { filesChanged: string[]; insertions: number; deletions: number; conversation: boolean; /** The modes the engine offers; absent = all the preview allows. */ modes?: RewindMode[]; /** The Engine never restores files: a rewind leaves them as they are. */ filesKept?: true; /** The last turn the rewind would cut (Codex). `session.rewind` with it is refused when there is a newer one. */ lastTurn?: string };
/** Paths relative to the searched cwd, best first; folders end with `/`. */
export type FsSearchResult = { paths: string[] };
/** One line of a file: a match line has `ranges` ([start, end) UTF-16 offsets in `text`, possibly empty), a context line has none. A gap in `n` is a break between groups. */
export type GrepLine = { n: number; text: string; ranges?: [number, number][] };
export type GrepFile = { path: string; lines: GrepLine[] };
/** `path`: relative to the cwd, "/"-separated. `stopped`: why results are partial. `cut`: a line was shortened around its match. `includeIgnored`: the value used; `git`: the cwd is in a git work tree. */
export type FsGrepResult = { files: GrepFile[]; matches: number; ms: number; includeIgnored: boolean; git: boolean; stopped?: "matches" | "files" | "bytes" | "time" | "canceled"; cut?: true };
export const REPLACE_SKIPS = ["changed", "unsaved", "path_not_allowed", "too_large", "not_utf8", "not_found", "fs_error"] as const;
export type ReplaceSkip = (typeof REPLACE_SKIPS)[number];
/** `after`: the new line, cut like GrepLine (`ranges`: inserted text); `none`: the JS regex finds nothing on this line. */
export type ReplaceLine = { n: number; after?: string; ranges?: [number, number][]; none?: true };
export type ReplaceFile = { path: string; mtime?: number; size?: number; lines?: ReplaceLine[]; skipped?: ReplaceSkip; message?: string };
/** Dry run: `files` with `lines`. Apply/undo: `changed` files and lines, `files` holds only skipped ones; `undoId` absent: cannot be undone. */
export type FsReplaceResult = { files: ReplaceFile[]; changedFiles: number; changedLines: number; undoId?: string; cut?: true };
export type FsOutsideResult = { path: string; kind: "file" | "dir"; state: "inside" | "granted" | "ask" };
export type FsReadResult = { content: string; mtime: number };
/** `url`: same-origin path, valid while this connection is open and used within 10 min. */
/** `unavailable`: published paths of supporting files named in the call that this preview does not serve (absent when none; GH-335). */
/** `title`: the publish's title (GH-400), else the file's base name: names an artifact tab whose part a paged snapshot did not load. */
/** `assets`: side to hub only, how many supporting files are served (the hub turns it into the page's asset base and strips it). */
export type ArtifactPreviewResult = { url: string; size: number; mtime: number; unavailable?: string[]; title?: string; assets?: number };
/** `outside`: the page is outside the project folder, so it has no supporting files. `assets`: side to hub only (1 when supporting files are served; the hub turns it into the page's asset base and strips it). */
export type HtmlPreviewResult = { url: string; size: number; mtime: number; outside?: true; assets?: number };
export type FsMediaResult = { url: string; mime: string; size: number; mtime: number };
/** `data`: base64 of the bytes at the offset (shorter at the end of the file); `size` of the whole file; `mtime` 0 for a file at a commit. */
export type MediaReadResult = { data: string; size: number; mtime: number; mime: string };
export type FsWriteResult = { mtime: number };
/** The path an fs.create / fs.rename / fs.duplicate made (parent as fs.list gives it, plus the name). */
export type FsPathResult = { path: string };
/** `rel`: path below the walked path with `/` ("" = the path itself); folders come before their content. `target`: the text of a link. */
export type FsWalkEntry = { rel: string; kind: "file" | "dir" | "link"; size: number; mode: number; target?: string };
export type FsWalkResult = { entries: FsWalkEntry[]; bytes: number };
/** `data`: base64; `size`: of the whole file. */
export type FsChunkResult = { data: string; size: number };
/** Limits of one paste or drop (GH-555), checked before anything is written. */
export const TRANSFER_MAX_BYTES = 512 * 1024 * 1024;
export const TRANSFER_MAX_ENTRIES = 10_000;
/** Largest piece of fs.readChunk / fs.writeChunk. */
export const CHUNK_BYTES = 1024 * 1024;
/** Entries below the folder (none for a file or link); `more`: the count stopped at 10 000 entries or 2 s. */
export type FsDeleteResult = { files: number; folders: number; more?: boolean };
/** `title`: "Terminal N", the smallest N free in its cwd. */
/** `login`: runs the Claude CLI login (`claude auth login`), not a shell. */
export type TerminalInfo = { id: string; title: string; login?: true };
export type TerminalCreateResult = { terminal: TerminalInfo };
export type TerminalListResult = { terminals: TerminalInfo[] };
/** `buffer`: the last output (capped), to replay into a fresh view. */
export type TerminalAttachResult = { buffer: string };

/** Larger `terminal.input` data (UTF-8 bytes) is refused (`too_large`); the panel sends a big paste in parts. */
export const MAX_TERMINAL_INPUT_BYTES = 64 * 1024;
/**
 * `branch`: short commit hash on a detached HEAD. `added`/`removed`: lines changed in tracked files against HEAD.
 * `refs`: opaque stamp of the repository's refs (file stats of HEAD, packed-refs, refs folders, worktree HEADs); changes when a branch, tag, HEAD or packed refs change. Compare for equality only.
 * `files`: tracked files changed against HEAD (binary and moved submodules included; a submodule with only uncommitted changes is not counted). `added`/`removed` leave submodules out.
 */
export type GitStatus = { branch: string; added: number; removed: number; files?: number; refs?: string };
/** `refs` null outside a git work tree. */
/** A repository of `git.repos`. */
export type GitRepo = {
  /** Canonical top. */
  path: string;
  /** `path` relative to the request's canonical cwd, `/` separated; "" = the cwd itself, ".." segments above it. */
  rel: string;
  /** main: the cwd's own repository; submodule: listed in its parent's `.gitmodules` and checked out; nested: any other repository found by the scan, `scanRepositories` or an open file. */
  kind: "main" | "submodule" | "nested";
  /** The listed repository that contains it (the superproject for a submodule). */
  parent?: string;
  /** Branch name, or 7 hex characters of a detached HEAD; read from files. */
  branch?: string;
  /** Its git dir, alternates or top lie outside the allowed roots: listed, never read or used. */
  outsideRoots?: true;
};
export type GitReposResult = { repos: GitRepo[]; truncated?: { scan?: "entries" | "time" | "count"; submodules?: { repo: string; count: number }[] } };
export type GitRefsResult = { refs: string | null };
/** `status` null outside a git work tree. */
export type GitStatusResult = { status: GitStatus | null };
/** Why an entry exists: a write is about to replace the stored content. `save`: editor save; `agent`: Edit/Write of the agent; `rollback`, `checkout`, `reset`, `stash-drop`: a git write; `restore`: a restore from the Timeline; `named`: made by the user. `paste`: a paste replaced the file (GH-555). */
export const HISTORY_REASONS = ["save", "agent", "rollback", "checkout", "reset", "stash-drop", "abort", "restore", "named", "paste", "replace"] as const;
export type HistoryReason = (typeof HISTORY_REASONS)[number];
/** `time`: ms since epoch; `label`: set by `named` entries and renames; `size`: bytes. */
export type HistoryEntry = { id: string; time: number; reason: HistoryReason; label?: string; size: number };
export type HistoryListResult = { entries: HistoryEntry[] };
/** `refs`: full ref names pointing here ("HEAD" first when HEAD points here). `time`: author time, unix seconds. */
export type GitCommit = { hash: string; parents: string[]; author: string; email: string; time: number; subject: string; refs: string[] };
/**
 * First page only (skip 0): `branches`: full ref names of local and remote branches. `refs`: the refs stamp (as `GitStatus.refs`).
 * `head`: the full ref HEAD points to (`refs/heads/main`); absent when detached or unknown.
 */
export type GitLog = { commits: GitCommit[]; more: boolean; branches?: string[]; refs?: string; head?: string };
/** `log` null outside a git work tree. */
export type GitLogResult = { log: GitLog | null };
/** `author` / `time` (author time, unix s) / `summary` of one blamed commit. */
export type GitBlameCommit = { author: string; time: number; summary: string };
/** `lines[i]`: full hash of the commit of line i+1, `null` = not committed. `untracked`: the file is not in HEAD (or no commit yet): `lines` empty, every line not committed. */
export type GitBlame = { commits: Record<string, GitBlameCommit>; lines: (string | null)[]; untracked?: true };
/** `blame` null outside a git work tree. */
export type GitBlameResult = { blame: GitBlame | null };
/** `added`/`removed` undefined for a binary file. `oldPath`: renamed from. `untracked`: not in the index (status A; git.diff only). `submodule`: a gitlink (mode 160000) row; `from`/`to`: full commit recorded on the before/after side (absent: not a gitlink there, or unknown: the working-tree side). Such rows have no `added`/`removed`. */
export type GitFileChange = { status: "A" | "D" | "M" | "R"; path: string; oldPath?: string; added?: number; removed?: number; untracked?: boolean; submodule?: { from?: string; to?: string } };
/** `message`: full message. `refs`: always `[]` from `git.commit` (no decoration: slow with thousands of refs); the client shows the refs of the commit from `git.log`. `truncated`: more than 3000 files changed, list cut. */
export type GitCommitDetail = GitCommit & { message: string; committer: string; committerTime: number; files: GitFileChange[]; truncated?: boolean };
export type GitCommitResult = { commit: GitCommitDetail };
/**
 * `prefix`: the request cwd relative to the repository top ("/"-separated, "" or ending with "/"); `files[].path` are relative to the top.
 * `base`: the full hash of the before side; absent before the first commit (every file A, before side empty). `ref`: the branch compared (branch mode).
 * `branches`: local and remote branches for the picker (branch mode only). `truncated`: list cut at 3000 files.
 */
export type GitDiff = { prefix: string; base?: string; ref?: string; files: GitFileChange[]; branches?: string[]; truncated?: boolean; /** The unfinished merge, rebase, cherry-pick, revert, am or unmerged state of the repository (the conflict banner). */ operation?: GitOperation };
/** `conflict`: unmerged entries and no state file (stash pop, `checkout -m`). */
export type GitOperationKind = "merge" | "rebase" | "cherry-pick" | "revert" | "am" | "conflict";
/** `conflicted`: unmerged paths relative to the repository top, at most 3000. */
export type GitOperation = { kind: GitOperationKind; conflicted: string[] };
/** `operation` null: nothing unfinished, or outside a work tree. */
export type GitOperationResult = { operation: GitOperation | null };
/** A merge, rebase, continue or abort: git's output and the refs stamp; `operation` is set when it stopped on conflicts. `written` null outside a work tree. */
export type GitWriteResult = { written: { output: string; refs: string | null; operation?: GitOperation } | null };
/** A tag as `git.tag` read it: `hash` the ref value (tag object or commit), `commit` the peeled commit, `remotes` the configured remote names (at most 20). */
export type GitTagInfo = { name: string; hash: string; commit: string; annotated: boolean; remotes: string[] };
export type GitTagResult = { tag: GitTagInfo | null };
/** What `git tag` would sign with: `gpgSign` is `tag.gpgSign`, `format` `gpg.format` (unknown values read as openpgp), `key` `user.signingKey` when set. */
export type GitTagSigning = { gpgSign: boolean; format: "openpgp" | "ssh" | "x509"; key?: string };
export type GitTagSigningResult = { signing: GitTagSigning | null };
/** `remoteTag.hash` absent: the remote has no such tag. `null` outside a work tree. */
export type GitTagRemoteResult = { remoteTag: { remote: string; hash?: string } | null };
/** One stash entry: `message` is the reflog subject ("On main: wip"), `time` seconds like \`GitCommit.time\`. */
export type GitStash = { index: number; hash: string; message: string; time: number };
/** `stashes` null outside a git work tree. */
export type GitStashListResult = { stashes: GitStash[] | null };
/** `diff` null outside a git work tree. */
export type GitDiffResult = { diff: GitDiff | null };
/** A remote operation's git output (redacted, at most 8000 chars) and the refs stamp after it. */
export type GitRemote = { output: string; refs: string | null };
/** `remote` null outside a git work tree. */
export type GitCommitted = { hash: string; output: string; refs: string | null; /** `push` was asked: `git.branch` data of HEAD's branch (the push dialog). */ push?: GitBranchInfo };
/** `committed` is null outside a git work tree. */
/** `truncated`: the diff in the prompt was cut (the file list was complete). */
/** `engine`: the Engine that wrote the message. `fellBack`: Claude failed on its login and OpenCode wrote it (GH-984). */
export type GitCommitMessageResult = { message: string; truncated?: true; engine?: Engine; fellBack?: true };
export type GitCommitFilesResult = { committed: GitCommitted | null };
/** A file a rollback acts on: `A` added or untracked, `D` deleted, `R` renamed (`path` the new name), `M` the rest. */
export type GitRollbackFile = { path: string; kind: "M" | "D" | "R" | "A"; oldPath?: string };
export type GitRollbackPreview = { files: GitRollbackFile[]; token: string };
/** `preview` is null outside a git work tree. */
export type GitRollbackPreviewResult = { preview: GitRollbackPreview | null };
/** `rolledBack` is null outside a git work tree. */
export type GitRollbackResult = { rolledBack: { output: string } | null };
export type GitRemoteResult = { remote: GitRemote | null };
/** What the branch menu shows for a local branch and the exact git argv (without "git") of each action; an absent argv is unavailable and `why` says why. */
export type GitBranchInfo = {
  ref: string;
  local: string;
  /** "here": HEAD of the session's worktree; a path: checked out in that other worktree; absent: nowhere. */
  checkedOut?: string;
  remote?: string;
  remoteRef?: string;
  tracking?: string;
  trackingHash?: string;
  upstream?: string;
  /** Hash of the upstream's remote-tracking ref (pull's stale check). */
  upstreamHash?: string;
  ahead?: number;
  behind?: number;
  isDefault?: boolean;
  push?: string[];
  forcePush?: string[];
  pull?: string[];
  /** HEAD's branch (`refs/heads/x`) and commit: what Merge and Rebase were computed against. Absent when HEAD is detached or unborn. */
  headRef?: string;
  headHash?: string;
  merge?: string[];
  rebase?: string[];
  why?: { push?: string; forcePush?: string; pull?: string; merge?: string; rebase?: string };
};
/** `branch` null outside a git work tree. */
export type GitBranchResult = { branch: GitBranchInfo | null };
/** What the commit menu shows for one commit and the exact git argv (without "git") of each action; an absent argv is unavailable and `why` says why. */
export type GitCommitMenu = {
  hash: string;
  parents: number;
  headRef?: string;
  headHash?: string;
  undo?: string[];
  revert?: string[];
  cherryPick?: string[];
  reset?: { soft: string[]; mixed: string[]; hard: string[] };
  /** Only with `hard`: the files a hard reset overwrites or deletes (at most 50), their count, and the fingerprint `git.reset` must send back. */
  lose?: string[];
  loseCount?: number;
  dirty?: string;
  /** First parent, full hash; absent on a root commit. */
  parent?: string;
  /** Edit Commit Message: `amend` (HEAD's commit) or `rebase` (an older commit of the current branch). Absent: unavailable, `why.reword` says why. */
  reword?: "amend" | "rebase";
  /** `commit.gpgSign` is on: Edit Commit Message signs, and may wait for a passphrase. */
  signs?: boolean;
  why?: { undo?: string; revert?: string; cherryPick?: string; reset?: string; reword?: string };
};
/** `commitMenu` null outside a git work tree. */
export type GitCommitMenuResult = { commitMenu: GitCommitMenu | null };
export const GIT_LOG_MAX_LIMIT = 500;

/** Where an MCP server (or plugin setting) is saved; Claude Code's term. local: this project, private; user: all projects; project: `.mcp.json`. */
export type ConfigScope = "local" | "user" | "project";
/** App-wide settings (settings.json in the daemon config dir). A later setting is one more field here, in the daemon's `DEFAULTS` and `CHECKS`. */
/** `orchestration.workerMode`: the permission mode of a new worker when the coordinator names none; `coordinator` = the coordinator's own mode. */
export const WORKER_MODES = ["coordinator", "default", "acceptEdits", "plan", "auto"] as const;
export type WorkerModeSetting = (typeof WORKER_MODES)[number];
/** `sessions.defaultMode` values: the mode of a new session when Claude settings set no `permissions.defaultMode`. */
export const SESSION_MODES = ["default", "acceptEdits", "plan", "auto"] as const;
/** `sessions.coldCacheCompact` values: what a prompt to a session with a cold prompt cache and a large context does (docs/spec.md "Quick compact" › "Cold cache"). */
export const COLD_CACHE_COMPACT_MODES = ["ask", "always", "never"] as const;
/** `git.autoRepositoryDetection` values (VS Code's git extension). */
export const AUTO_REPOSITORY_DETECTION = [true, false, "subFolders", "openEditors"] as const;
/** Custom name and icon of a project or a side (GH-515). `icon`: emoji text, or a png/webp/jpeg data URL (no svg). */
export type Label = { name?: string; icon?: string };
export const LABEL_NAME_MAX = 60;
/** UTF-16 units. */
export const LABEL_EMOJI_MAX = 16;
/** Data URL characters. */
export const LABEL_ICON_MAX = 32_000;
/** A named subset of the Projects (CONTEXT.md). `projects`: cwds as `session.list` lists them; a cwd that is not listed now is kept. */
export type Workspace = { id: string; name: string; icon?: string; projects: string[] };
/** Entries per map. */
export const LABEL_ENTRIES_MAX = 200;
/** Longest commit message instruction, global or per project (GH-559). */
export const COMMIT_INSTRUCTION_MAX = 4000;
/** What Claude is asked when no instruction is set (the Settings › Git placeholder shows it). */
export const DEFAULT_COMMIT_INSTRUCTION = "Write a conventional commit message: a subject line of at most 72 characters in the imperative mood (type(scope): summary), a blank line, then a short body that explains what changed and why. Plain text.";
/** Side of the saved square image icon, in pixels. */
export const LABEL_ICON_PX = 64;
/** Side of the saved square app icon, in pixels (the PWA icon size). */
export const APP_ICON_PX = 512;
/** Data URL characters of the app icon. */
export const APP_ICON_MAX = 300_000;
/** The app name when `Settings.app.name` is "". */
export const APP_NAME_DEFAULT = "Claude UI";
/** GH-622: a user mark on one assistant reply (docs/spec.md "I'll be back"). Times are the daemon's clock, in ms. */
export type BackMark = {
  /** The marked `assistant_text` part id (`<message id>:<index>`). */
  partId: string;
  at: number;
  /** First line of the reply, sent by the client. */
  title: string;
  /** Last line of the reply and first line of the turn's user prompt (client-sent), for the brief written without the model. */
  lastLine?: string;
  prompt?: string;
  note?: string;
  /** The interval the user typed (Snooze reuses it) and the moment it ends. */
  remindMs?: number;
  remindAt?: number;
  /** The reminder fired at this time. */
  remindedAt?: number;
  /** The answer of the last brief turn. */
  brief?: { text: string; at: number };
  briefState?: "queued" | "running" | "failed";
  briefError?: string;
};
export const BACK_TEXT_MAX = 200;
export const BACK_NOTE_MAX = 280;
export const BACK_BRIEF_MAX = 4000;
export const BACK_MARKS_MAX = 200;
export const BACK_REMIND_MIN_MS = 60_000;
export const BACK_REMIND_MAX_MS = 7 * 86_400_000;
/** First line of the brief turn's prompt; the web app folds a user_text that starts with it. */
export const BACK_TAG = /^<claude-ui-brief part="([^"]+)"\/>$/;
/** GH-1117: where a Point's excerpt sits in the reply text (a W3C text-quote selector over the reply's `textContent`). */
export type DiscussionAnchor = { quote: string; prefix: string; suffix: string };
export type DiscussionPoint = {
  id: string;
  at: number;
  /** Absent: the whole reply. */
  anchor?: DiscussionAnchor;
  /** The Point's Aside session. */
  sessionId: string;
  /** The id of the Point's first `user_text` (its timeline starts there; the popup shows only the Point's own messages). */
  from?: string;
  /** The first line of the user's question, for lists. */
  title: string;
  status: "open" | "summarizing" | "done" | "skipped" | "failed";
  outcome?: string;
  outcomeAt?: number;
  error?: string;
  /** The outcome text of the last sent turn; `outcome !== sentOutcome` = edited since sent. */
  sentOutcome?: string;
};
export type Discussion = {
  id: string;
  /** The `assistant_text` part id of the reply. */
  partId: string;
  at: number;
  /** First line of the reply, like `BackMark.title`. */
  title: string;
  state: "active" | "ending" | "sent";
  points: DiscussionPoint[];
  /** The message the user typed while ending (a normal message ends the Discussion). */
  carry?: string;
  sentAt?: number;
  updates?: number;
  notice?: string;
};
export const DISCUSSION_QUOTE_MAX = 300;
export const DISCUSSION_REPLY_MAX = 4000;
export const DISCUSSION_CONTEXT_MAX = 32;
export const DISCUSSION_OUTCOME_MAX = 1000;
export const DISCUSSION_CARRY_MAX = 20_000;
export const DISCUSSION_POINTS_MAX = 20;
export const DISCUSSION_MAX = 100;
/** First line of the announce turn's prompt (owner session); the web app folds a user_text that starts with it. `update`: the number of this update turn. */
export const DISCUSSION_TAG = /^<claude-ui-discussion id="([^"]+)" points="(\d+)"(?: update="(\d+)")?\/>$/;
/** First line of an outcome turn's prompt (Point session). */
export const OUTCOME_TAG = /^<claude-ui-outcome point="([^"]+)"\/>$/;
/** First line of a Point's first prompt (Point session). */
export const POINT_TAG = /^<claude-ui-point id="([^"]+)"\/>$/;

/** Overrides of global settings for one Project (ADR 0013); an absent field inherits the global value. Applied by the daemon that owns the Project's Sessions (docs/spec.md "Project settings"). */
export type ProjectOverrides = {
  engine?: Engine;
  /** A model of the Project's effective Engine (`ModelInfo.value`). */
  model?: string;
  effort?: Effort;
  /** New-Session Permission mode; wins over the Claude settings files. Never above what the daemon offers (`bypassPermissions` needs its flag). */
  mode?: (typeof SESSION_MODES)[number];
  /** `""` = Default, `"cli"`, or a Claude account id. Hub-local: never sent to a Side. */
  account?: string;
  inlineTask?: { model?: string; openCodeModel?: string; codexModel?: string };
  /** Commit message generator of the Project (GH-984); a field not set inherits `git.commitMessage*`. */
  commitMessage?: { engine?: Engine; model?: string; openCodeModel?: string; codexModel?: string };
  history?: { enabled?: boolean };
  jira?: { url?: string; email?: string; jql?: string; template?: string };
  /** Whether the Assistant has access to this Project (docs/spec.md "Assistant: access"); `full` after the user switched it or approved a request, else (unset, `none`) no access. */
  assistantAccess?: "full" | "none";
  /** The engines/providers the Assistant access covers (docs/spec.md "Assistant: access"): `claude`, `opencode/<provider>`; absent = ["claude"]. */
  assistantProviders?: string[];
};
/** A Project as `projects.overrides` keys it: its Side id and its own folder (never a Worktree path). */
export type ProjectRef = { side: string; cwd: string };
/** The Engine, model and effort of the last session created in a Project (Settings `projects.lastUsed`); an absent `model`/`effort` is Default. */
export type LastUsed = { engine: Engine; model?: string; effort?: Effort };
/** Most Side ids in `projects.overrides` (and in `projects.lastUsed`). */
export const PROJECT_OVERRIDES_SIDES_MAX = 20;
export type Settings = { orchestration: { enabled: boolean; /** Live workers of one root coordinator's tree, every depth, plus its worker_start calls in flight. */ workerCap: number; workerMode: WorkerModeSetting; /** Off: a worker's finished and error notify nobody but its coordinator; a worker's permission request or question still notifies the user. */ workerNotifications: boolean; /** GH-574: a worker whose turn ends settled loses its CLI (worker_send resumes it). */ closeFinished: boolean }; /** New session mode when Claude settings set none; `auto` on a model without auto support runs in `default`. */ sessions: { defaultMode: (typeof SESSION_MODES)[number]; /** The Engine of the last session created: the new-session tab starts with it. */ engine: Engine; /** A prompt to a session whose cache has expired and whose context is large: Ask (offer Quick compact), Always (compact, then send), Never. */ coldCacheCompact: (typeof COLD_CACHE_COMPACT_MODES)[number] }; /** OpenCode engine (docs/spec.md "OpenCode engine"): `path` of its binary, "" = look it up on PATH. */ opencode: { path: string; /** Model that decides OpenCode permission asks in Auto mode (`provider/model`); "" = the session's own model. */ autoModel: string; /** Auto mode policy (GH-1234), global per daemon, read at each ask. Extra bullets for the allow section of the classifier's policy; the classifier sees them as the user's own rules. */ autoAllow: string[]; /** Extra block rules; each is a "Custom rule" category on the card. */ autoBlock: string[]; /** Extra environment bullets (trusted hosts, buckets, registries, deploy targets). */ autoEnvironment: string[]; /** On: the three lists above replace the default rules instead of extending them. */ autoReplaceDefaults: boolean; /** OpenCode permission names (exact) never decided by Auto mode: the ask shows its card. */ autoSkipPermissions: string[]; /** When not empty, only these permission names are decided by Auto mode. */ autoOnlyPermissions: string[]; /** `ask`: an unsure classifier hands the ask to the user; `block`: it blocks (counts toward the block limits). */ autoUnsure: "ask" | "block"; /** GH-1205: record each auto mode decision and the answers on its cards (daemon config folder), for /auto-mode-eval and /auto-mode-improve. */ autoModeLog: boolean; /** Size limit of the decision log in MB (1 to 1000); past it the log rotates once. */ autoModeLogMaxMB: number }; /** Codex engine (docs/spec.md "Codex engine"): `path` of its binary, "" = look it up on PATH. `enabled`: the switch in Settings, off by default. */ codex: { path: string; enabled: boolean }; usageLimit: { autoContinue: boolean }; focus: { /** Claude predicts the next prompt after a turn (SDK promptSuggestions); applies to sessions started or resumed after the change. */ nextForYou: boolean }; notifications: { desktop: boolean };
  /** Keep computer awake (GH-523): the Hub holds an OS sleep inhibitor while a session runs. */
  power: { keepAwake: boolean };
  /** Performance monitor (GH-272): measures the daemon; off stops every observer and the sampling. */
  performance: { monitor: boolean };
  /** Claude in Chrome (GH-514): new non-worker sessions run the CLI with --chrome; applies when a session's query (re)starts. */
  chrome: { enabled: boolean };
  /** Inline visualizations (GH-690): the visualize skill is loaded into the CLI and ```visualize fences render in a sandboxed frame; applies when a session's query (re)starts. */
  chat: { visualize: boolean };
  /** Agent terminal access (GH-709): the session's agent may list, read and run commands in the open terminals of its project (the claude-ui MCP server's terminal tools). Read at each query start. */
  terminalAccess: { enabled: boolean };
  /** Inline tasks (GH-734): the claude-ui MCP server's `inline_task` tool runs a mid-size task on a small model with minimized context. `model`: Claude model (alias or id); `openCodeModel`: `provider/model`, "" = OpenCode's small model, else the session's model; `codexModel`: a Codex model, "" = the session's. A run has no turn limit unless the call sets `maxTurns`. Enabled is read at each query start. */
  inlineTask: { enabled: boolean; model: string; openCodeModel: string; codexModel: string };
  /** Fork subagents (GH-718), Claude sessions only: the agent may start a subagent as a fork (it inherits the conversation, only its result returns). On sets the CLI's fork gate and the fork guidance (the claude-ui MCP server's `fork` group); off turns both off. Read at each query start. */
  fork: { enabled: boolean };
  /** Claude account (GH-615): `""` = Default (the Daemon's environment), `"cli"` = the CLI login (no CLAUDE_CODE_OAUTH_TOKEN), else the id of a token account. Hub-local. */
  claude: { account: string };
  /** Local history (GH-565): `exclude` globs (matched on the absolute path with / separators) are never stored. */
  history: { enabled: boolean; exclude: string[] };
  /** Ticket tab of the Create worktree modal (GH-447): one Jira connection; `email` for Cloud only; the token is in secrets.json, never here. */
  jira: { url: string; email: string; template: string; /** Ticket filter: the JQL of the Ticket tab's list and text search; "" = my open tickets. */ jql: string };
  /** Settings › Files & Git (VS Code's git extension settings, same names and values). The scan depth (1), the submodule limit (10) and opening a repository in parent folders (always) are constants (GH-1078). */
  git: {
    autoRepositoryDetection: boolean | "subFolders" | "openEditors";
    repositoryScanIgnoredFolders: string[];
    /** Relative to the project cwd. */
    scanRepositories: string[];
    /** Absolute, or relative to the project cwd. */
    ignoredRepositories: string[];
    detectSubmodules: boolean;
    ignoreSubmodules: boolean;
    /** GH-559: what Claude is asked for when it writes a commit message; "" = the built-in instruction. At most COMMIT_INSTRUCTION_MAX chars. */
    commitMessageInstruction: string;
    /** Per project (key: project cwd) instruction; wins over `commitMessageInstruction`. Value 1..COMMIT_INSTRUCTION_MAX chars. A patch replaces the whole map. */
    commitMessageInstructions: Record<string, string>;
    /** GH-668: the daemon keeps one Haiku process ready for Generate (faster start, one idle process). Default off. */
    commitMessageWarm: boolean;
    /** GH-984: the Engine that writes the commit message. Default `claude`. */
    commitMessageEngine: Engine;
    /** Claude alias or id for Generate. 1..200 chars. Default `haiku`. */
    commitMessageModel: string;
    /** `provider/model` for Generate on OpenCode, also the fallback when Claude is not logged in; `""` = not set. */
    commitMessageOpenCodeModel: string;
    /** A Codex model for Generate on Codex; `""` = the one of Codex's configuration. */
    commitMessageCodexModel: string;
  };
  /** Custom names and icons (GH-515), shared by every browser. Key: project cwd, or side id (`local`, `wsl:<distro>`, `docker:<name>`). A patch replaces the whole map. */
  labels: { projects: Record<string, Label>; sides: Record<string, Label> };
  /** The Workspaces in menu order; a patch replaces the whole list. */
  workspaces: { list: Workspace[] };
  /** Settings › Launcher (GH-553): start options of claude-ui on the Hub's machine; apply on the next start, a flag or env var wins. */
  launcher: {
    /** Web UI port. */
    port: number;
    /** [] = home directory. */
    roots: string[];
    tailscale: boolean;
    lan: boolean;
    allowBypass: boolean;
    updateCheck: boolean;
    osNotify: boolean;
    /** Open the browser at start. */
    open: boolean;
  };
  /** The app icon and name shared by every browser (tab and installed app); served at /app-icon and in /manifest.webmanifest. */
  /** GH-622 "I'll be back": Back marks per session ID. Written only by back.set, back.done and back.brief (settings.set refuses it). */
  back: { marks: Record<string, BackMark[]> };
  /** GH-1117 Discussion mode: Discussions per owner session ID. Written only by discussion.* (settings.set refuses it). */
  discussion: { byOwner: Record<string, Discussion[]> };
  /** GH-646: the user's own editor for "Open in <name>". `command`: one line, program then arguments, `"..."` groups; `{path}` and `{root}` are replaced, else the paths are appended. `name`: menu label, "" = the program name. Only a browser on the daemon machine may change it. */
  editor: { command: string; name: string };
  /** Overrides per Project, keyed by Side id (`local` = the daemon that stores it, `wsl:<distro>`, `ssh:<alias>`, `docker:<name>`), then Project cwd. A Side receives only its own entries as `local`, without `account`. `settings.set` replaces the whole map, `settings.project` sets one Project's entry. */
  /** `lastUsed`: the last choice per Project, keyed like `overrides` (a local Worktree's session counts for its Project); written by the daemon at session.create only (settings.set refuses it), never sent to a Side; the new-session tab's fallback under the overrides. Absent from an older daemon. */
  projects: { overrides: Record<string, Record<string, ProjectOverrides>>; lastUsed?: Record<string, Record<string, LastUsed>> };
  app: { /** "" = the built-in icon; else an emoji (≤ LABEL_EMOJI_MAX) or a data:image/(png|webp|jpeg);base64 URL of a square APP_ICON_PX image (≤ APP_ICON_MAX). */ icon: string; /** "" = "Claude UI"; else 1..LABEL_NAME_MAX chars, no control characters, not only whitespace. */ name: string };
};
export type SettingsPatch = { [S in keyof Settings]?: Partial<Settings[S]> };
/** `daemon`: where the daemon runs (the desktop notification row names it) and whether it was started without desktop notifications (`--no-os-notify`). Absent from an older daemon. */
export type ClaudeAccountInfo = { id: string; name: string };
/** An editor the hub can open a path in. */
export type EditorId = "code" | "cursor" | "idea";
export type SettingsResult = { settings: Settings; daemon?: { host: string; version?: string; desktopForcedOff?: true; /** CLAUDE_UI_EXPERIMENTAL_CODEX=1 turns Codex on, whatever `codex.enabled` says. */ codexForced?: true; /** `codex.*` requests take `side`; absent from an older daemon, which would run them for its own Codex. */ codexSides?: true; /** The daemon's own environment has CLAUDE_CODE_OAUTH_TOKEN: the Default Claude account is that token. */ claudeEnvToken?: true; /** This daemon can hold a sleep inhibitor (`supported`) and the last failure (`error`, kept until the setting is turned off); absent from a side or an older daemon. */ keepAwake?: { supported: boolean; error?: string }; /** The OS launcher shortcut exists; absent: this daemon cannot make one (side, older daemon, other OS). */ shortcut?: { installed: boolean }; /** Editors found on the hub (fs.openExternal `with`); absent from a side or an older daemon. */ editors?: { id: EditorId | "custom"; label: string }[] }; /** A Jira token is saved for the global Jira URL (the token itself is write-only). */ jiraToken?: boolean; /** The daemon takes `settings.project` (a per-Project overrides patch); absent from an older daemon, which only takes the whole map. */ projectPatch?: true; /** The Jira origins (scheme + host + port; not secret) that have a saved token: the global URL's and the Project overrides'. Absent from an older daemon, which has no Jira per Project. */ jiraTokens?: string[]; /** The saved Claude token accounts, without tokens. */ claudeAccounts?: ClaudeAccountInfo[]; /** An old-format token was cleared by a security update and none is saved since (GH-487). */ jiraTokenReset?: true };
/** Spans of the daemon the monitor times (code constants; never a user value). */
/** Languages the speech engine has a model for. */
export const VOICE_LANGS = ["vi", "en"] as const;
export type VoiceLang = (typeof VOICE_LANGS)[number];
/** `base`: the path the browser loads the engine files from. */
export type VoiceInstall = { base: string };

/** First-send marks a browser reports (`perf.client`), ms since send pressed; a closed list. */
export const PERF_CLIENT_MARKS = ["firstSend.sent", "firstSend.info", "firstSend.taken", "firstSend.tab"] as const;
export type PerfClientMark = (typeof PERF_CLIENT_MARKS)[number];
export type PerfSpanName = "session.open" | "session.start" | "session.start.timeout" | "side.start" | "side.install" | "side.spawn" | "side.firstFrame" | "worktree.list" | "session.scan" | "session.scanAll";
/** An event-loop block of at least 50 ms while spans were open; `spans` = the ones open then. */
export type PerfStall = { kind: "stall"; at: number; ms: number; spans: { name: PerfSpanName; id: number }[] };
/** A child process: `cmd` and `sub` come from closed lists; `request` = the request type it served ("background" = none in flight). */
export type PerfChild = { kind: "child"; at: number; cmd: string; sub?: string; ms: number; heldMs?: number; thread: "main" | "worker"; request: string; exit: number | "error" | "signal" };
export type PerfSpan = { kind: "span"; at: number; name: PerfSpanName; id: number; parent?: number; ms: number; elu?: number };
export type PerfHandler = { kind: "handler"; at: number; request: string; ms: number };
export type PerfWorst = PerfStall | PerfChild | PerfSpan | PerfHandler;
export type PerfDaemon = {
  pid: number;
  version?: string;
  /** Epoch ms of the last Clear or the start. */
  since: number;
  monitor: boolean;
  /** Event-loop delay over the idle floor (ms) per 10 s window; resolution of the timer in ms. */
  eld: { excessP95?: number; excessMax?: number; idleP50?: number; resolutionMs: number };
  /** Event-loop utilization (0-1) of the last 10 s window. */
  elu: number;
  handlers: Record<string, HistSummary>;
  spans: Partial<Record<PerfSpanName, HistSummary>>;
  /** Key "git log", "git status", "claude", ... */
  children: Record<string, HistSummary>;
  /** Last 60 samples, one per 10 s. `cpu`: process CPU over the window, worker threads included (% of one core; absent from an older daemon). */
  memory: { at: number; rss: number; heapUsed: number; cpu?: number }[];
  /** The 50 slowest events, slowest first. */
  worst: PerfWorst[];
  /** ms from the socket message to the handler start, per request type; absent from an older daemon. */
  queue?: Record<string, HistSummary>;
  /** First-send marks reported by browsers (`perf.client`); absent from an older daemon. */
  client?: Partial<Record<PerfClientMark, HistSummary>>;
  /** The monitor's own JS time since `since` (ms) and the time it was on. */
  cost: { ownMs: number; wallMs: number };
};
export type PerfReport = { daemon: PerfDaemon };
export type ConfigKind = "mcp" | "plugins" | "skills" | "addons" | "models";
/** `McpServerStatus.status` of the SDK. */
export type McpStatus = "connected" | "failed" | "needs-auth" | "pending" | "disabled";
/**
 * `McpServerStatus` without secrets: `config` has no headers or env, `tools` only names and annotations.
 * `scope`: project, local, user, claudeai, managed, enterprise, dynamic, ... (open set). `error`: the CLI's text.
 */
export type McpServerInfo = {
  name: string;
  /** `unchecked`: the Engine tells the status only in a session (Codex, a server of the project). */
  status: McpStatus | "unchecked" | (string & {});
  scope?: string;
  source?: string;
  error?: string;
  serverInfo?: { name: string; version: string };
  config?: { type: string; command?: string; url?: string };
  tools?: { name: string; readOnly?: boolean; destructive?: boolean }[];
};
/** `applied` false: saved, but the Engine loads it when the sessions of the folder are idle (OpenCode). Absent = applied. */
export type McpListResult = { servers: McpServerInfo[]; applied?: boolean };
/** `requiresUserAction`: the user signs in at `authUrl`; the server connects once the CLI got the redirect. */
export type McpAuthResult = { authUrl?: string; requiresUserAction: boolean; /** OpenCode on a browser from the daemon machine: OpenCode opened the sign-in tab itself (no `authUrl`, nothing to paste). */ opened?: boolean; /** The sign-in page returns to claude-ui: ask `mcp.authResult` with this id; nothing to paste. */ callback?: string };
export type McpAuthState = { state: "waiting" | "done" | "denied" | "failed" | "expired"; error?: string };
/** Add form values as `claude mcp add` takes them: `env` "KEY=value", `headers` "Header-Name: value". */
export type McpAddConfig =
  | { transport: "stdio"; command: string; args: string[]; env: string[] }
  | { transport: "http" | "sse"; url: string; headers: string[] };

/** Claude Code's `skillOverrides` values; the dialog labels them On / Name only / User only / Off. OpenCode's `permission.skill` actions: `allow` = On, `ask` = Ask, `deny` = Off. */
export type SkillState = "on" | "name-only" | "user-invocable-only" | "off" | "ask";
/** `get_skills_dialog` `handles` as the CLI sends it (snake_case), passed back unchanged to `edit-skill-overrides`. */
export type SkillHandles = { unqualified_name?: string; aliases?: string[]; bare_name_reserved?: boolean; /** Codex: the file of the skill, its key (two skills can have one name). */ path?: string };
/**
 * One skill of the "Slash commands" dialog (`get_skills_dialog`). `source`: user, project, plugin, built-in, claude.ai sync, ... (open set).
 * `lockedBy`: why the state cannot be changed: plugin, author, policy, flag, reserved-name (open set). `advertised`: listed as a command.
 */
export type SkillRow = {
  name: string;
  displayName: string;
  description: string;
  source: string;
  /** Absent when the Engine reports no token count (`ConfigGap` `skillTokens`). */
  tokens?: number;
  state: SkillState | (string & {});
  lockedBy?: string;
  advertised: boolean;
  handles?: SkillHandles;
};
/** session.shellOutput: `truncated` when the file holds more than `output`. */
export type ShellOutputResult = { output: string; truncated: boolean };
/** `errors`: skill files the Engine could not read. */
export type SkillsResult = { skills: SkillRow[]; errors?: { path: string; message: string }[] };
/** `confirmed` false: saved, but the session's dialog still shows the previous state after 5 reads. */
export type SkillsSetStateResult = SkillsResult & { confirmed: boolean };
/** Scope of an installed plugin as `claude plugin list --json` reports it; `managed` and `synced` are not install targets. */
export type PluginScope = ConfigScope | "managed" | "synced" | (string & {});
/**
 * An installed plugin of this project (user, managed, synced, or project/local scope of `cwd`). `id`: `name@marketplace`.
 * `description`, `mcpServers`: from its `.claude-plugin/plugin.json` and `.mcp.json`. `updatable`: the VS Code extension's rule.
 */
export type InstalledPlugin = { id: string; version?: string; scope: PluginScope; enabled: boolean; projectPath?: string; description?: string; mcpServers?: string[]; updatable: boolean };
/** A marketplace plugin not installed in this project. `official`: from `anthropics/claude-plugins-official`. */
export type AvailablePlugin = { pluginId: string; name: string; description?: string; marketplaceName: string; official: boolean; sourceUrl?: string; installCount: number } & {
  /** Codex: where the files come from, as text: a path, an npm package, or the rest of `sourceUrl`. */
  source?: string;
  /** Codex: the address or the file of its marketplace; two marketplaces can have one name. */
  marketplaceSource?: string;
  /** Codex: goes back with `plugins.install`, which is refused when the source is another one by then. */
  handle?: string;
};
/** `claude plugin marketplace list --json` row. `source`: github (repo), git / url (url), directory / file (path), npm (package). */
export type MarketplaceInfo = { name: string; source: string; repo?: string; url?: string; path?: string; package?: string; official: boolean } & {
  /** Why it cannot be removed here. */
  removeGap?: string;
  /** false: it has nothing to refresh. */
  updatable?: false;
  /** The ids of the installed plugins that its removal uninstalls. Absent: not known. */
  uninstalls?: string[];
};
/** `errors`: marketplaces that could not be read. `off`: the Engine loads no plugin; the text says why. */
export type PluginsListResult = { installed: InstalledPlugin[]; available: AvailablePlugin[]; marketplaces: MarketplaceInfo[]; errors?: { path: string; message: string }[]; off?: string };
export type MarketplacesResult = { marketplaces: MarketplaceInfo[] };
export type MarketplaceWriteResult = { /** What happened, when it is not the usual thing. */ notice?: string };
/** `failed`: sessions whose `reloadPlugins()` threw (restart them); `errorCount`: plugin load errors summed. */
export type ReloadResult = { reloaded: number; failed: string[]; errorCount: number };
/** `applied: false` (OpenCode): saved, but the folder was busy so it is not loaded yet. `notice`: what is left to do. */
export type PluginWriteResult = { reload: ReloadResult; applied?: boolean; notice?: string };
export type PluginUpdateFailure = "timeout" | "policy" | "disabled" | "needs_consent" | "not_installed" | "not_found" | "network" | "other";
/** ok: `message` = the CLI's result line (e.g. already at the latest version); `reload` when the update needs one. */
export type PluginUpdateResult = { outcome: "ok"; message?: string; reload?: ReloadResult } | { outcome: "failed"; kind: PluginUpdateFailure; message: string };

// Addons (docs/spec.md "Addons", ADR 0006).
/** git `path`: repo-relative folder of the addon, no leading slash; absent = repo root. */
export type AddonSource = { kind: "git"; url: string; ref?: string; path?: string } | { kind: "local"; path: string };
/** An `addon.json` found in a repository by `addons.discover`; `path` "" = repo root; `error`: the file does not read. */
export type AddonCandidate = { path: string; name: string; version: string; description: string; error?: string };
export type AddonView = { id: string; title: string; entry: string; kind: "pane" | "band"; phone?: boolean };
export type AddonCommand = { name: string; description: string; argumentHint?: string };
export type AddonRenderer = ({ fence: string } | { tool: string }) & { entry: string };
/** `when` of an effect: every key must match. `focus-within` / `hover`: booleans; `attr:<data-name>`: `true` present, `false` absent, a string equal. */
export type AddonEffectWhen = Record<string, boolean | string>;
/** An effect (capability `ui.effect`, docs/spec.md "Addon effects"): a sandboxed canvas frame the host places over a part or the window. */
export type AddonEffect = {
  id: string;
  /** A part name of `EFFECT_TARGETS` or `"window"`; any other name is never mounted (lint `effect-target`). */
  target: string;
  entry: string;
  /** `below`: only with target `window`. */
  layer: "above" | "below";
  /** Pixels beyond the target on each side, 0-64. */
  bleed: number;
  when?: AddonEffectWhen;
  /** `data-*` attributes whose values are sent in `effect.state` (besides the ones `when` uses). */
  watch?: string[];
  /** A boolean theme option of this addon that toggles the effect. */
  option?: string;
};
/** Colours per palette key (themes.ts KEYS); `graph`: 8 colours for the Git graph lanes (`--graph-1..8`, the first 6 also `--context-1..6`). A mode may be partial: the web drops incomplete modes. */
export type AddonPalette = Record<string, string | string[]>;
/** Custom properties an addon theme sets per mode (`--name` -> value, protocol addon-theme.ts rules); written into the theme's colour rule. */
export type AddonThemeVars = { light?: Record<string, string>; dark?: Record<string, string> };
/** A user control of a theme (Settings > Appearance) exposed on <html> while the theme is current: `--opt-<id>` (boolean `0`/`1`, select the value, range the number, color the hex) and `data-opt-<id>` (boolean `on`/`off`, select the value). `type` absent = boolean (`default` absent = on). Rules: protocol addon-theme.ts. */
export type AddonThemeOption =
  | { id: string; label: string; type?: "boolean"; default?: boolean }
  | { id: string; label: string; type: "select"; choices: { value: string; label: string }[]; default?: string }
  | { id: string; label: string; type: "range"; min: number; max: number; step: number; default: number }
  | { id: string; label: string; type: "color"; default: string };
/** A file of the addon the manifest names by id (`assets`): the file may be missing (the user fills it), so the repository ships no art. */
export type AddonAsset = { path: string; label?: string };
/** `image` / `mobile`: ids of `assets`. */
export type AddonBackgroundImage = { image: string; mobile?: string };
/** Background of a theme: an image per mode (`mobile`: below the md breakpoint), `veil` = opacity (0..1) of the page background over the image, `panelAlpha` = opacity (0..1) of the main panels (`--panel-alpha`). Shown only while the asset file exists. */
export type AddonBackground = { light?: AddonBackgroundImage; dark?: AddonBackgroundImage; veil?: number; panelAlpha?: number };
/** Slots of a theme (docs/spec.md "Addon themes and CSS" > Slots): `loader`, `done-icon`, `send-icon` = ids of image `assets` shown instead of the built-in mark while the file exists; `thinking-phrases` = per language (`en`, `vi`, `pt-BR`, at most 4) 1..12 phrases of 1..60 characters that replace the "Thinking" label. */
export type AddonThemeSlots = { loader?: string; "done-icon"?: string; "send-icon"?: string; "thinking-phrases"?: Record<string, string[]> };
export type AddonTheme = { id: string; name: string; light?: AddonPalette; dark?: AddonPalette; vars?: AddonThemeVars; background?: AddonBackground; options?: AddonThemeOption[]; slots?: AddonThemeSlots; /** `<theme>` (same addon) or `<addon>:<theme>`: that theme's css, vars, background, slots and options apply under this theme's own (protocol addon-theme.ts `extendsChain`). */ extends?: string; /** A `.css` file of the addon that applies only while this theme is picked: the daemon scopes it when it serves it (`?theme=<id>`). */ css?: string };
export type AddonManifest = {
  name: string;
  version: string;
  description: string;
  capabilities: string[];
  themes: AddonTheme[];
  assets?: Record<string, AddonAsset>;
  /** Claude UI versions the addon works with (`*`, `x.y.z`, `>=x.y[.z]`, `^x.y[.z]`, `~x.y[.z]`; protocol addon-compat.ts). Absent = any. Outside it the addon state is `error`. */
  claudeUi?: string;
  css?: string;
  views: AddonView[];
  commands: AddonCommand[];
  commandsEntry?: string;
  renderers: AddonRenderer[];
  /** Absent when the manifest declares none. */
  effects?: AddonEffect[];
};
/** needs_approval: declared capabilities not all approved (never enabled). error: the manifest does not load. */
export type AddonState = "enabled" | "disabled" | "needs_approval" | "error";
/** One finding of the addon lint (docs/spec.md "Addon lint"). Warnings only: a finding never blocks an install or an enable. `text` is built by the client from `code` and the fields. */
export type AddonLintCode = "selects-testid" | "unknown-part" | "unprefixed-name" | "top-level-css" | "css-broken" | "css-too-large" | "css-large" | "deprecated-part" | "low-contrast" | "asset-missing" | "asset-large" | "extends-missing" | "effect-target" | "effect-attr";
export type AddonLint = {
  level: "warning";
  code: AddonLintCode;
  /** Addon-relative path of the CSS file. */
  file?: string;
  line?: number;
  /** The part name (`unknown-part` with `^=` `$=` `*=` `|=`: the value as a glob such as `side*`), `@keyframes` / `@font-face` family / `@property` name. `asset-missing` / `asset-large`: the asset id (file in `file`). `extends-missing`: `<theme>` (`suggest` = its `extends` value). `low-contrast`: `<theme>: fg on bg 3.2:1 (dark)`. */
  name?: string;
  /** The prefixed form of `name`; for `unknown-part` the nearest part name (at most 2 edits away). */
  suggest?: string;
  /** `deprecated-part`: the release that removes the part. */
  until?: string;
  /** `selects-testid`: how many selectors. `asset-large`: size in KB. */
  count?: number;
};
/** Per asset id: whether its file exists now (read on every list) and its size in bytes. */
export type AddonAssetState = { present: boolean; size?: number };
export type AddonInfo = { name: string; source: AddonSource; sha?: string; manifest?: AddonManifest; /** Per `manifest.assets` id: the file is there or not. */ assets?: Record<string, AddonAssetState>; /** Lint findings of the manifest and its CSS; absent when there are none. */ lint?: AddonLint[]; approved: string[]; state: AddonState; error?: string; /** Dev mode is on (local folders only). With `error` and a `manifest`: the manifest is the last good one. */ dev?: boolean; /** Dev mode only: changes at every edit of the folder; the client appends it to file URLs (`?v=`). */ rev?: number; /** `/addon/<nonce>/<name>/`: only when enabled. */ base?: string };
export type AddonsListResult = { addons: AddonInfo[]; picks: Record<string, string> };
export type AddonUpdateCheck = { name: string; current: string; latest: string; added: string[]; removed: string[]; error?: string };
