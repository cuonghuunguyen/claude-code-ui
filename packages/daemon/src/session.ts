// A live session: the shared event log, state and permission bridge of one conversation. The Engine runtime behind it (claude-engine.ts) owns the agent query and its messages.
import type { HolderClient } from "./cli-holder-client.ts";
import { randomUUID } from "node:crypto";
import { artifactFileOf, type ArtifactFile } from "./artifact-preview.ts";
import {
  MAX_FROM_PARTS,
  ORCHESTRATION_KEEPWARM,
  ASSISTANT_NOTICE,
  ORCHESTRATION_NOTICE,
  QUESTION_ANSWER,
  omitMedia,
  HEAD_PART_TYPES,
  quickCompactOf,
  partHash,
  type Effort,
  type Event,
  type ContextUsage,
  type Part,
  type PermissionMode,
  type PermissionDecision,
  type PosPart,
  type Snapshot,
  type SnapshotWire,
  type RefPart,
  type TimelinePage,
  type RewindMode,
  type RewindPreview,
  type ScheduledEnd,
  type SessionInfo,
  type SessionState,
} from "@claude-ui/protocol";
import type { PlanTracker } from "./plan-usage.ts";
import type { runBash } from "./bash.ts";
import type { TranscriptPart } from "./auto-mode-transcript.ts";
import { PartIndex } from "./part-index.ts";
import type { TranscriptEnd } from "./transcript.ts";
import { tierAsync, type Tier, type TierContext } from "./risk-tier.ts";
import { claudeEngine, ClaudeSession, type Options, type Query, type QueryFn, type SessionMessage, type Transcript } from "./claude-engine.ts";
import type { Engine, EngineSession, Reply, Restored } from "./engine.ts";
import { DeniedRetryError } from "./denied-retry.ts";
import type { McpEngine, PermissionBatch, PermissionDetails } from "./daemon-mcp.ts";
import type { ToolKey, ToolList, ToolServers } from "./codex-tools.ts";
import { answerPrompt, DETACHED_RESULT } from "./coordinator-question.ts";

// The SDK-facing code lives in claude-engine.ts; these names stay importable from here.
export { withQuery, openQuery, queuedQuery, listModels, transcriptModel, THROWAWAY_TIMEOUT_MS, CLI_TURN_WAIT_MS, EXTERNAL_TURN_QUIET_MS, STALE_TURN_MS, INTERRUPT_GRACE_MS, BASH_BACKGROUND_WAIT_MS, type Transcript } from "./claude-engine.ts";

type Listener = (e: Event) => void;
type PermissionCard = { input: Record<string, unknown>; title?: string; onAllow?: () => void; batch?: PermissionBatch; details?: PermissionDetails };
type PermissionPart = Extract<Part, { type: "permission_request" }>;
type QuestionPart = Extract<Part, { type: "question" }>;

/**
 * sessions.json's copy of a coordinator's open detached questions (server.ts, docs/spec.md "Coordinator questions"). Every call changes the latest file:
 * daemons that share it never undo each other's change. A restart restores the stored questions as open cards (`restoreDetached`).
 */
export type QuestionStore = {
  /** Stores `parts` under session `id`; one with the same requestId is replaced and loses its claim. */
  put(id: string, parts: QuestionPart[]): void;
  /** Removes these questions of session `id` (the answer was delivered). */
  drop(id: string, requestIds: string[]): void;
  /** /clear: moves these questions, claims kept, from session `from` to session `to`. */
  move(from: string, to: string, requestIds: string[]): void;
  /** Before an answer is delivered: marks the stored question as delivered by this daemon. False when it is gone (another daemon delivered it) or a running daemon claimed it. */
  claim(id: string, requestId: string): boolean;
};
type Answer = { decision: "allow" | "allow_always" | "deny"; ruleIndex?: number; message?: string; updatedInput?: Record<string, unknown> };

/** `allowBypass`: daemon config enables bypassPermissions (docs/spec.md "Security"). */
/** `uploadDir`: the folder of this session's fs.uploads by its id (created on call), readable by Claude without a permission request. */
export type SessionSettings = Pick<SessionInfo, "model" | "permissionMode" | "effort"> & { /** Engines with `agents` only. */ agent?: string };
/**
 * `onSettings`: called after model, permission mode or effort changed (the daemon persists them for a restore). `fields`: the
 * settings this change set; none when the first query starts or a /clear heir begins (saved only if the session has no entry).
 * `onCleared`: a /clear handed the live query of `from` (the session that was cleared) to `heir`, a new session (the daemon lists it).
 */
export type SessionOpts = Partial<Omit<SessionSettings, "agent">> & {
  /** The title a new session starts with (Claude only). */
  title?: string;
  /** The Engine the session runs on; default: the Claude Engine. */
  engine?: Engine;
  /** A restored session: when its transcript was last written (ms). */
  idleSince?: number;
  /** The CLI holder (cli-holder-client.ts): main session CLIs run under it and a restore reattaches to the one a previous daemon left. */
  holder?: HolderClient;
  allowBypass?: boolean;
  /** Whether a model value (`ModelInfo.value`) supports auto mode (`supportsAutoMode`); none = no model does. */
  supportsAuto?: (model: string, cwd?: string) => boolean;
  uploadDir?: (id: string) => string | undefined;
  /** The `subagents` folder of the session's transcript (`<projects>/<cwd key>/<id>/subagents`): where an inline run's steps are stored (inline-transcript.ts). Absent: not stored. */
  subagentsDir?: (id: string, cwd: string) => string | undefined;
  query?: QueryFn;
  onSettings?: (s: SessionSettings, id: string, fields: (keyof SessionSettings)[]) => void;
  onCleared?: (heir: Session, from: Session) => void;
  /** A CLI process started or was dropped (worker_close, Plugins Restart, idle close, rewind): the session's `live` changed, the daemon re-lists it. */
  onLiveChange?: (id: string) => void;
  /** An Edit or Write of the agent replaced an existing file: `original` is the text it had before (Local history, GH-565). A new file (originalFile null) calls nothing. */
  onFileEdit?: (path: string, original: string) => void;
  /** The turn just ended because the plan usage limit was hit (assistant error rate_limit); `resetsAt` ms from its rejected rate_limit_event. */
  /** `relative`: `resetsAt` is computed from the hit (OpenCode), so it differs at every hit of one limit. */
  onLimitStop?: (id: string, resetsAt: number | undefined, relative?: boolean) => void;
  /** The daemon's queue is about to send a prompt of the user (Codex: the end notice of a background inline task lets it go first). */
  promptQueued?: (id: string) => boolean;
  /** A turn ended without a limit stop (OpenCode engines): ends the count of automatic continues after a relative limit stop. */
  onTurnEnded?: (id: string) => void;
  /** The turn that ends now has nothing to tell the user (a scheduled run without findings): its idle carries `keepWarm`. */
  quietEnd?: (id: string) => boolean;
  /** Set while a scheduled run drives the session: what its task says about notifications. */
  scheduledEnd?: (id: string) => ScheduledEnd | undefined;
  /** GH-1287: the session became busy (running, needs_input, or idle with a background task of its own query) or settled. */
  onBusyChange?: (id: string, busy: boolean) => void;
  /** Asks the CLI for a predicted next prompt after each turn (Settings › Focus › Next for you); read when the CLI starts. */
  promptSuggestions?: () => boolean;
  /** Claude in Chrome setting (GH-514); read at every query start. Workers never get it. */
  chrome?: () => boolean;
  /** The env of the session's Claude CLI processes (Project Claude account, GH-894); read at every CLI start and inline run. Absent: the daemon's account. */
  claudeEnv?: (cwd: string) => NodeJS.ProcessEnv;
  /** Fork subagents setting (GH-718); read at every query start. Absent = off. */
  fork?: () => boolean;
  /** The visualize plugin folder to load into the CLI (GH-690), or undefined while the setting is off; read at every query start. */
  visualizePlugin?: () => string | undefined;
  /** The scheduled-tasks plugin's folder; undefined: this session has no Scheduled task tools. */
  schedulePlugin?: (id: string) => string | undefined;
  /** A tool that asks in every mode, with no "don't ask again" (daemon-mcp.ts). */
  alwaysAsks?: (tool: string, mcpServer?: { name: string; source: string }) => boolean;
  /** The markdown-style plugin folder (GH-1052): always on, so the server gives it unconditionally; the Claude CLI loads it, OpenCode gets its text as `system`. */
  markdownStylePlugin?: () => string | undefined;
  /**
   * The plan usage tracker of the Claude account the CLI of a session in `cwd` runs on (GH-900): told of each rate_limit_event, refreshed after each turn.
   * Read together with `claudeEnv` at every CLI start, so a CLI reports into the account it bills.
   */
  plan?: (cwd: string) => Pick<PlanTracker, "refresh" | "rateLimit" | "current">;
  /** Reads the session's SDK transcript: its main chain and each subagent run's messages (sync()). */
  readTranscript?: (id: string, cwd: string) => Promise<Transcript>;
  /** Whether a terminal CLI process still runs a turn of this session (its own report): the quiet time then ends no external turn. */
  cliTurnRunning?: (id: string) => boolean;
  /** The live Claude Code processes with the session open, idle too (transcript.ts cliHolders): `sdk` = an SDK started it (ours or another daemon's), else a terminal CLI. A quick compact in place refuses while another holds it. */
  cliHolders?: (id: string) => { pid: number; sdk: boolean }[];
  /** The folders the CLI keeps plan files in for a session in `cwd` (plan-dirs.ts); absent: `.claude/plans`. */
  planDirs?: (cwd: string) => string[];
  /** The transcript's size and last main-chain record, read cheaply for the stale-turn check (GH-239). */
  transcriptEnd?: (id: string, cwd: string) => Promise<TranscriptEnd>;
  /** MCP servers of each new query of session `id` (orchestration.ts: a coordinator's server); read at every query start. */
  /** `engine`: the OpenCode engine asks which servers its route attaches (a tool group may be Claude-only); default Claude. */
  mcpServers?: (id: string, engine?: McpEngine) => Options["mcpServers"];
  /** The daemon's tools for an engine that sends their calls to the daemon (codex-tools.ts): what a new thread is told, and the tools of session `id` (undefined: off). */
  daemonTools?: { definitions: () => ToolServers; tools: (id: string, key: ToolKey) => ToolList };
  /** The claude-ui MCP server's OpenCode side (daemon-mcp.ts): rules of the session's own server in a mode block, and the MCP client timeout. */
  /** The Assistant's own server for an OpenCode session (same shape as `daemonMcp`). */
  assistantMcp?: { openCodeRules: (name: string, ask: "ask" | "allow" | "deny") => { permission: string; pattern: string; action: "allow" | "ask" | "deny" }[]; timeoutMs: () => number };
  daemonMcp?: { openCodeRules: (name: string, ask: "ask" | "allow" | "deny") => { permission: string; pattern: string; action: "allow" | "ask" | "deny" }[]; timeoutMs: () => number };
  /** Tools removed from session `id`'s CLI (Aside: no edits while read-only, no orchestration tools); read at every query start. */
  disallowedTools?: (id: string) => string[] | undefined;
  /** The Claude settings scopes session `id`'s CLI loads (Assistant: user only); undefined: user, project and local. Read at every query start. */
  settingSources?: (id: string) => ("user" | "project" | "local")[] | undefined;
  /** For a session whose prompts carry extra context (Assistant notes): the function that gives the text to add to the model's context at each prompt (UserPromptSubmit hook, Claude only; undefined or "" adds nothing). Read at every query start; undefined: no hook. */
  promptContext?: (id: string) => (() => string | undefined) | undefined;
  /** Agent type the main thread of session `id` runs as (from the worker link); read at every query start. */
  agent?: (id: string) => string | undefined;
  /**
   * Host policy for a tool call (orchestration.ts, by MCP server source): "allow" runs it without a permission request,
   * "no_rules" asks without "don't ask again" suggestions; none = a normal request.
   */
  /** Test seam for bash mode's shell command. */
  runBash?: typeof runBash;
  toolPolicy?: (tool: string, mcpServer?: { name: string; source: string }) => "allow" | "no_rules" | undefined;
  /** Host rewrite of a permission card (orchestration.ts worker_start): the input shown and returned on allow, and its title. */
  /** Test seam for the permission tier (risk-tier.ts tierAsync). */
  tier?: typeof tierAsync;
  /** Whether the session is a worker (linked to a coordinator): its CLI runs with the shell cwd pinned, which lets read-only git be `low` (risk-tier.ts). */
  worker?: (id: string) => boolean;
  /** The message when a tool call is refused before any card (orchestration.ts preflight); the call then runs and the tool returns its own error. */
  preflight?: (id: string, tool: string, input: Record<string, unknown>, mcpServer?: { name: string; source: string }) => string | undefined;
  /** Whether a question of session `id` is detached: answered to the engine at once, the user's answer comes later as a prompt (orchestration.ts: a coordinator). */
  /** Stop (the user, worker_stop, worker_close) of a running or waiting turn (orchestration.ts: a stopped worker is not woken). */
  onStop?: (id: string) => void;
  detachQuestion?: (id: string) => boolean;
  /** Sends the answer prompt of a detached question to the session; resolves to an error text when it cannot. */
  questionAnswered?: (s: Session, text: string) => Promise<string | undefined>;
  /** Where the open detached questions are stored for a restart and claimed before delivery; none: in memory only (tests). */
  questionStore?: QuestionStore;
  permissionCard?: (id: string, tool: string, input: Record<string, unknown>, mcpServer?: { name: string; source: string }) => PermissionCard | Promise<PermissionCard | undefined> | undefined;
};

/** `partHash` memo: the index replaces an entry's part object on every update, so the object is a valid key (GH-771). */
const hashes = new WeakMap<Part, string>();
const hashOf = (p: Part): string => {
  let h = hashes.get(p);
  if (h === undefined) hashes.set(p, (h = partHash(p)));
  return h;
};

const isNotice = (text: string) => [ORCHESTRATION_NOTICE, ORCHESTRATION_KEEPWARM, QUESTION_ANSWER, ASSISTANT_NOTICE].some((p) => text.startsWith(p));

export class Session {
  readonly id: string;
  readonly createdAt = Date.now();
  private state: SessionState = "idle";
  // ponytail: in-memory log grows with the session's distinct parts (a streaming update replaces the previous one, GH-139); trim when memory matters.
  private readonly log: Event[] = [];
  private readonly index = new PartIndex();
  /** Seq of the last emitted event; the log has gaps where a replaceable event was replaced. */
  private lastSeq = 0;
  /** Per part id with a replaceable latest event: that event, or "first" while it is the id's first event (kept: its timeline position). */
  private readonly latest = new Map<string, Event | "first">();
  private readonly listeners = new Set<Listener>();
  /**
   * Pending permission requests and questions by requestId (docs/spec.md "Permission bridge", "Questions"). `reply`: the Engine's
   * half of the answer. `ctx`: the Engine's request flags the permission tier reads (blockedPath, defaultToNo, requiresUserInteraction).
   */
  private readonly pending = new Map<
    string,
    { part: PermissionPart | QuestionPart; reply: (r: Reply) => void; ctx?: Omit<TierContext, "cwd">; onAllow?: () => void; tier?: { epoch: number; value: Promise<Tier> } }
  >();
  /** Detached questions by requestId: open for the user, not part of a turn. Stop, abort and a CLI end (`interruptPending`, `cancel`, `cancelAll`) read `pending` only and leave them. */
  private readonly detached = new Map<string, QuestionPart>();
  /** Detached questions the user answered whose answer prompt is not delivered yet: still stored (claimed), so a restart before delivery shows them again. */
  private readonly delivering = new Map<string, QuestionPart>();
  /** /clear moved this session's detached questions here (`handDetachedTo`): an answer still in delivery then settles on the heir. */
  private detachedHeir?: Session;
  /**
   * Bumped by whatever may change files in the cwd: an allowed request, a tool call or bash command that ended. A request's tier
   * read before the last bump is stale and read again (permissionTier).
   */
  private epoch = 0;
  /** When the epoch last moved (performance.now()): a repository scan started before it is not shared (repoSafetyAsync). */
  private epochAt = performance.now();
  private continueAt: number | null = null;
  private limitStopped = false;
  /** A prompt suggestion is shown (set by the Engine when it emits one). */
  suggested = false;
  /**
   * Whose upload folder the running CLI was started with (`uploadDir(uploadOwner)`). A /clear heir keeps its parent's until
   * its CLI closes (`dropQuery`: idle close, restart, rewind) and a query of its own starts: the CLI cannot get another directory, so uploads go where it already reads.
   */
  uploadOwner: string;

  /** When the last turn ended (ms); the transcript's last write for a restored session; undefined = unknown (docs/spec.md "Quick compact" › "Cold cache"). */
  private idleAt?: number;
  /** The Engine runtime of this session (engine use). */
  readonly run: EngineSession;
  private readonly engine: Engine;
  /** What this session's Engine has and lacks (ADR 0012). */
  get support() {
    return this.engine.support;
  }

  constructor(
    readonly cwd: string,
    private readonly opts: SessionOpts = {},
    /** Without `history`: a new session with a given id (a claimed draft, see uploads.ts). */
    restored?: Restored & { history?: SessionMessage[] },
  ) {
    this.id = restored?.id ?? randomUUID();
    this.uploadOwner = this.id;
    this.idleAt = opts.idleSince;
    this.engine = opts.engine ?? claudeEngine;
    this.run = this.engine.open(this, opts, restored);
    this.run.begin();
  }

  /**
   * Rebuilds a session from its SDK transcript (`getSessionMessages()`); a prompt resumes it with the same ID. `read`: the uuids of every
   * message read for it, logged or not (`interleaveRuns` prunes orphan runs), so a sync does not bring the left-out ones back.
   */
  static restore(id: string, cwd: string, history: SessionMessage[], opts: SessionOpts = {}, read?: Iterable<string>) {
    return new Session(cwd, opts, { id, history, read });
  }

  /** The new session of a /clear (engine use): same cwd and options, the settings of the cleared one. */
  heir(id: string, settings: Omit<SessionSettings, "agent">) {
    return Session.restore(id, this.cwd, [], { ...this.opts, ...settings });
  }

  info(): SessionInfo {
    const { model, permissionMode, effort, agent } = this.run.settings();
    return {
      id: this.id,
      cwd: this.cwd,
      state: this.state,
      model,
      permissionMode,
      effort,
      ...(agent !== undefined && { agent }),
      permissionModes: this.engine.permissionModes({ allowBypass: this.opts.allowBypass, supportsAuto: this.opts.supportsAuto?.(model, this.cwd) }),
      capabilities: this.engine.capabilities,
      engine: this.engine.name,
    };
  }

  /** Seq of the last logged event. */
  seq() {
    return this.lastSeq;
  }

  /** The user texts and tool calls of the session so far, in order (what OpenCode's auto mode classifier reads, auto-mode-transcript.ts). */
  transcript(): TranscriptPart[] {
    return this.index.timeline((p) => p.type === "user_text" || p.type === "tool_call") as TranscriptPart[];
  }

  /** The timeline parts from the part `id` on; none when it is unknown. */
  partsFrom(id: string): Part[] {
    const all = this.index.timeline(() => true);
    const at = all.findIndex((p) => p.id === id);
    return at < 0 ? [] : all.slice(at);
  }

  /**
   * The paged subscribe snapshot at the current seq (synchronous: subscribe with this seq right after, no event falls between).
   * `known` (part id -> `partHash` the client holds): a loaded or aux part with the same hash goes as `{ref}`; heads stay whole (GH-771).
   */
  snapshot(from?: string): { seq: number; snapshot: Snapshot };
  snapshot(from: string | undefined, known: ReadonlyMap<string, string>): { seq: number; snapshot: SnapshotWire };
  snapshot(from?: string, known?: ReadonlyMap<string, string>): { seq: number; snapshot: Snapshot | SnapshotWire } {
    const page = (from !== undefined && this.index.pageFrom(from, MAX_FROM_PARTS)) || this.index.lastPage();
    const aux = page.older ? this.index.aux(page.older.pos, this.planDirs()) : [];
    const heads = this.index.heads();
    const attentionSeq = this.index.attentionSeq;
    if (!known) return { seq: this.seq(), snapshot: { heads, attentionSeq, page: { ...page, parts: page.parts.map(omitMedia) }, aux } };
    const wire = (p: Part): Part | RefPart => (known.get(p.id) === hashOf(p) ? { ref: p.id } : omitMedia(p));
    return { seq: this.seq(), snapshot: { heads, attentionSeq, refs: true, page: { ...page, parts: page.parts.map(wire) }, aux: aux.map((a) => ({ pos: a.pos, part: wire(a.part) })) } };
  }

  /** The page before the part `before`; undefined = unknown cursor. */
  page(before: string, until?: string): TimelinePage | undefined {
    const page = this.index.pageBefore(before, until);
    return page && { ...page, parts: page.parts.map(omitMedia) };
  }

  /** Data URL of a base64 payload a snapshot or page left out (`session.media`); undefined when the part or payload is unknown. */
  media(partId: string, index: number): string | undefined {
    const part = this.index.get(partId);
    if (part?.type === "user_text") {
      const image = part.images[index];
      return image?.startsWith("data:") ? image : undefined;
    }
    if (part?.type === "tool_result" && Array.isArray(part.output)) {
      const src = (part.output[index] as { source?: { type?: unknown; media_type?: unknown; data?: unknown } } | undefined)?.source;
      return src?.type === "base64" && typeof src.data === "string" ? `data:${String(src.media_type)};base64,${src.data}` : undefined;
    }
    return undefined;
  }

  /** The file an Artifact publish part of this session names (artifact.preview, GH-175). */
  artifactFile(partId: string): ArtifactFile {
    return artifactFileOf(this.index.get(partId), this.cwd);
  }

  /** Edit/Write parts older than the part `before`; undefined = unknown cursor. */
  edits(before: string): PosPart[] | undefined {
    const pos = this.index.posOf(before);
    return pos === undefined ? undefined : this.index.edits(pos);
  }

  /** Done Artifact publish parts older than the part `before`; undefined = unknown cursor (GH-176). */
  artifacts(before: string): PosPart[] | undefined {
    const pos = this.index.posOf(before);
    return pos === undefined ? undefined : this.index.artifacts(pos);
  }

  /** Replays events with seq > sinceSeq, then follows. Returns an unsubscribe function. `replay` false: follows only (the caller replays with `eventsAfter`, GH-767). */
  subscribe(sinceSeq: number, listener: Listener, replay = true): () => void {
    this.run.subscribed(sinceSeq);
    if (replay) for (const e of this.log) if (e.seq > sinceSeq) listener(e);
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Index of the first log event with seq > `seq`: the log is seq-sorted (a replaced streaming event leaves a gap, never a disorder). */
  private after(seq: number): number {
    let lo = 0;
    let hi = this.log.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.log[mid]!.seq > seq) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  /** The events a `subscribe(seq)` replays, in order, without copying the log. The log must not change while it is iterated. */
  *eventsAfter(seq: number): Generator<Event> {
    for (let i = this.after(seq); i < this.log.length; i++) yield this.log[i]!;
  }

  /** Latest head events (state, commands, todos, ...) and the unread seq, as of now: the catch-up of a replay reply (GH-1192). */
  heads(): { heads: Event[]; attentionSeq: number } {
    return { heads: this.index.heads(), attentionSeq: this.index.attentionSeq };
  }

  /** Start pos of the latest page, and whether older parts exist: a gap that begins before it holds more than a page (GH-1192). */
  latestPageStart(): { older: boolean; pos: number } {
    const page = this.index.lastPage();
    return { older: !!page.older, pos: this.index.startPos(page) };
  }

  /** Seq of the last event a replay after `since` sends up to `through`, with head events skipped: the last non-head log event with seq <= `through`, else `since`. */
  replayEnd(since: number, through: number): number {
    for (let i = this.after(through) - 1; i >= 0; i--) {
      const e = this.log[i]!;
      if (e.seq <= since) break;
      if (!HEAD_PART_TYPES.has(e.part.type)) return e.seq;
    }
    return since;
  }

  /** How many events `eventsAfter(seq)` yields. */
  countAfter(seq: number): number {
    return this.log.length - this.after(seq);
  }


  // The Engine runtime does these (same signatures, same docs: see claude-engine.ts).
  close() {
    return this.run.close();
  }
  activity() {
    return this.run.activity();
  }
  /** Whether the Engine's runtime process runs. */
  live(): boolean {
    return this.run.live();
  }
  /** The running Claude query, for the config dialogs; none for another Engine or before the first prompt. */
  claudeQuery(): Query | undefined {
    return this.run instanceof ClaudeSession ? this.run.liveQuery() : undefined;
  }
  reloadPlugins() {
    return this.run.reloadPlugins();
  }
  restartQuery() {
    return this.run.restartQuery();
  }
  releaseQuery() {
    return this.run.releaseQuery();
  }
  externalTurnRunning() {
    return this.run.externalTurnRunning();
  }
  /** The window of the latest `/context` numbers of this session (Claude); undefined before its first turn here. */
  contextUsage(): ContextUsage | undefined {
    for (const e of this.index.heads().reverse()) if (e.part.type === "context_usage") return e.part.usage;
    return undefined;
  }
  untitled() {
    return this.run.untitled();
  }
  bashRunning() {
    return this.run.bashRunning();
  }
  bash(command: string) {
    return this.run.bash(command);
  }
  prompt(text: string, images: string[] = []) {
    return this.run.prompt(text, images);
  }
  localDraft() {
    return this.run.localDraft();
  }
  setModel(model: string) {
    return this.run.setModel(model);
  }
  setPermissionMode(mode: PermissionMode) {
    return this.run.setPermissionMode(mode);
  }
  refreshAgents() {
    return this.run.refreshAgents();
  }
  setAgent(agent: string) {
    return this.run.setAgent(agent);
  }
  setEffort(effort: Effort) {
    return this.run.setEffort(effort);
  }
  interrupt() {
    if (this.state === "running" || this.state === "needs_input") this.opts.onStop?.(this.id);
    return this.run.interrupt();
  }
  stopSubagent(callId: string) {
    return this.run.stopSubagent(callId);
  }
  /** Allow and retry (GH-711); `unsupported` without the Engine's support (OpenCode). */
  allowDenied(toolUseId: string) {
    return this.run.allowDenied(toolUseId);
  }
  /** Always allow (GH-756); `unsupported` without the Engine's support (OpenCode). */
  alwaysAllowDenied(toolUseId: string, scope: "session" | "local") {
    return this.run.alwaysAllowDenied(toolUseId, scope);
  }
  backgroundShell(toolUseId: string) {
    return this.run.backgroundShell(toolUseId);
  }
  stopShell(id: string) {
    return this.run.stopShell(id);
  }
  shellOutput(toolUseId: string) {
    return this.run.shellOutput(toolUseId);
  }
  previewRewind(userMessageId: string): Promise<RewindPreview> {
    return this.run.previewRewind(userMessageId);
  }
  rewind(userMessageId: string, mode: RewindMode, lastTurn?: string) {
    return this.run.rewind(userMessageId, mode, lastTurn);
  }
  sync() {
    return this.run.sync();
  }
  ready(text: string, images: string[]) {
    return this.run.ready?.(text, images);
  }
  /** The turn that runs is a keep-warm tick (set by the orchestration): its idle carries `keepWarm`, once. */
  keepWarmTurn = false;
  working() {
    return this.run.working();
  }
  /** An update restart waits for this session (docs/spec.md "Updates"). */
  restartWaits() {
    return this.run.restartWaits?.() ?? this.run.working();
  }
  takesQueued() {
    return this.run.takesQueued();
  }
  compactBlock() {
    return this.run.compactBlock();
  }
  quickCompacting() {
    return this.run.quickCompacting();
  }
  compactInPlace(prepare: Parameters<EngineSession["compactInPlace"]>[0]) {
    return this.run.compactInPlace(prepare);
  }
  /** The CLI must be replaced (login, account or read-only change): at the end of the running turn or background work. */
  get staleLogin() {
    return this.run.staleLogin;
  }
  set staleLogin(v: boolean) {
    this.run.staleLogin = v;
  }

  /** False once the query ended or failed: nothing reads the input queue any more. */
  isLive() {
    return this.state !== "error" && this.state !== "closed";
  }


  /** Shows (ms) or clears (null) the scheduled continue after a usage limit (auto-continue.ts). */
  setContinueAt(at: number | null) {
    if (at === this.continueAt) return;
    this.continueAt = at;
    this.emit({ type: "auto_continue", id: "auto_continue", at });
  }

  /** Settings › Focus › Next for you was turned off: the shown suggestion goes. */
  clearSuggestion() {
    if (!this.suggested) return;
    this.suggested = false;
    this.emit({ type: "prompt_suggestion", id: "prompt_suggestion", text: null });
  }

  /** The turn ended at the usage limit (`resetsAt` ms when known): the Focus page's limit row, also with auto-continue off. Cleared when the next turn starts. */
  setLimitStop(resetsAt: number | undefined) {
    this.limitStopped = true;
    this.emit({ type: "limit_stop", id: "limit_stop", stopped: true, ...(resetsAt && { resetsAt }) });
  }

  /** The last turn ended at the usage limit and no turn has started since. */
  get limitStop() {
    return this.limitStopped;
  }

  /** Shows the queued messages and why they are paused (prompt-queue.ts). */
  setQueue(items: { id: string; text: string; images: string[]; bash?: true; brief?: string; handoff?: string; outcome?: string; discussionChip?: { id: string; points: number; waiting: boolean; pending: number }; error?: string }[], held: { reason: "usage_limit" | "not_live"; until?: number } | undefined) {
    const next = { items: items.map((i) => ({ id: i.id, text: i.text, imageCount: i.images.length, ...(i.bash && { bash: true as const }), ...(i.brief && { brief: true as const }), ...(i.handoff && { handoff: true as const }), ...(i.outcome && { outcome: true as const }), ...(i.discussionChip && { discussion: i.discussionChip }), ...(i.error && { error: i.error }) })), ...(held && { held }) };
    if (JSON.stringify(next) === JSON.stringify(this.queueShown)) return;
    this.queueShown = next;
    this.emit({ type: "prompt_queue", id: "prompt_queue", ...next });
  }
  private queueShown: { items: unknown[]; held?: unknown } = { items: [] };

  // Engine use: what the runtime needs of the shared half.
  currentState() {
    return this.state;
  }

  pendingCount() {
    return this.pending.size;
  }

  /** The plan of an ExitPlanMode call, folded from the plan files of this session's folders. */
  planOf(toolUseId: string) {
    return this.index.planOf(toolUseId, this.planDirs());
  }

  /**
   * The runtime asks the user: the request waits in `pending` until respond, answer or cancel settles it through `reply`. A
   * worker's request is marked `escalated` before its first emit: it goes to the user, never to the coordinator.
   */
  request(e: { part: PermissionPart | QuestionPart; ctx?: Omit<TierContext, "cwd">; onAllow?: () => void; reply: (r: Reply) => void }) {
    const part = this.opts.worker?.(this.id) ? { ...e.part, escalated: true as const } : e.part;
    if (part.type === "question" && this.opts.detachQuestion?.(this.id)) {
      const shown = { ...part, detached: true as const };
      this.detached.set(shown.requestId, shown);
      this.emit(shown);
      this.opts.questionStore?.put(this.id, [shown]);
      e.reply({ kind: "detach", message: DETACHED_RESULT });
      return;
    }
    this.pending.set(part.requestId, { part, reply: e.reply, ctx: e.ctx, onAllow: e.onAllow });
    this.emit(part);
    // An ask while no turn runs (a background subagent, GH-1014): the answer leads back to idle, not to a turn that does not exist.
    if (this.state === "idle") this.askedIdle = true;
    this.setState("needs_input");
    if (part.type === "permission_request") this.markLowTier(part.requestId);
  }

  private askedIdle = false;

  /** Stop (Esc): denies pending permission requests and cancels pending questions. */
  interruptPending() {
    for (const [id, { part, reply }] of [...this.pending]) {
      reply({ kind: "interrupt" });
      this.settle(id, part.type === "question" ? {} : { decision: "deny" }, false);
    }
  }

  /** A cancelled permission request gets decision "cancelled"; a cancelled question settles without answers. */
  cancel(requestId: string, message: string) {
    const req = this.pending.get(requestId);
    if (!req) return;
    req.reply({ kind: "cancel", message });
    this.settle(requestId, req.part.type === "permission_request" ? { decision: "cancelled" as PermissionDecision } : {}, false);
  }

  cancelAll(message: string) {
    for (const id of [...this.pending.keys()]) this.cancel(id, message);
  }

  /** The plan folders of this session's CLI. */
  planDirs(): string[] | undefined {
    return this.opts.planDirs?.(this.cwd);
  }

  /** A low tier request is sent again with `tier: "low"` once its tier is read (the Focus page offers Always allow only then); high or unknown stays unmarked. A later read that says otherwise sends it again without the mark. */
  private markLowTier(requestId: string) {
    void this.permissionTier(requestId).then((tier) => {
      const req = this.pending.get(requestId);
      if (req?.part.type !== "permission_request" || (tier === "low") === (req.part.tier === "low")) return;
      const { tier: _, ...rest } = req.part;
      req.part = tier === "low" ? { ...rest, tier } : rest;
      this.emit(req.part);
    });
  }

  /** The pending permission request or question with this ID; undefined once settled or unknown. */
  pendingRequest(requestId: string): PermissionPart | QuestionPart | undefined {
    return this.pending.get(requestId)?.part;
  }

  /**
   * The permission tier of a pending permission request (docs/spec.md "Permission tiers"); undefined for a question or unknown ID.
   * Read once per request off the event loop (tierAsync: git runs as a child process) and reused until the session's epoch moves (an allow, a tool that ended): then read again.
   */
  permissionTier(requestId: string): Promise<Tier | undefined> {
    const req = this.pending.get(requestId);
    if (req?.part.type !== "permission_request") return Promise.resolve(undefined);
    if (req.tier?.epoch !== this.epoch) {
      const again = !!req.tier;
      req.tier = { epoch: this.epoch, value: this.readTier(req.part, req.ctx, this.epochAt) };
      // A re-read can change what the Focus page was told.
      if (again) this.markLowTier(requestId);
    }
    return req.tier.value;
  }

  /** One read of a request's tier off the event loop; `since`: share no repository scan that started before it. Any error is high. */
  private readTier(part: PermissionPart, ctx: Omit<TierContext, "cwd"> | undefined, since: number): Promise<Tier> {
    const read = this.opts.tier ?? tierAsync;
    return Promise.resolve()
      .then(() => read(part.tool, part.input, { cwd: this.cwd, bashCwdPinned: this.run.bashCwdPinned(), since, ...ctx }))
      .catch(() => "high" as const);
  }

  /** The permission requests and questions that hold the session. */
  openRequests(): (PermissionPart | QuestionPart)[] {
    return [...this.pending.values()].map((r) => r.part);
  }

  /** Nobody answered in time (scheduled run): denies with `message`, and the turn goes on. False when already settled or unknown. */
  expire(requestId: string, message: string): boolean {
    const req = this.pending.get(requestId);
    if (!req) return false;
    req.reply({ kind: "expire", message });
    return this.settle(requestId, req.part.type === "permission_request" ? { decision: "deny", message } : {}, false);
  }

  /**
   * Answers a pending permission request. False when it is already settled or unknown: the first answer wins.
   */
  respond(requestId: string, answer: Answer): boolean {
    const req = this.pending.get(requestId);
    if (req?.part.type !== "permission_request") return false;
    const { decision, ruleIndex, message, updatedInput } = answer;
    const text = message?.trim();
    if (decision === "deny") {
      req.reply({ kind: "deny", ...(text ? { message: text } : {}) });
      return this.settle(requestId, { decision: "deny", ...(text ? { message: text } : {}) }, false);
    }
    req.reply({ kind: "allow", decision, ruleIndex, updatedInput });
    req.onAllow?.();
    return this.settle(requestId, { decision, ...(updatedInput ? { input: updatedInput, editedByUser: true } : {}) }, true);
  }

  /** Answers a pending question (answers: question text -> answer). False when already settled or unknown: the first answer wins. */
  answer(requestId: string, answers: Record<string, string>, choices?: Record<string, string[]>): boolean {
    const d = this.detached.get(requestId);
    if (d) return this.answerDetached(d, answers);
    const req = this.pending.get(requestId);
    if (req?.part.type !== "question") return false;
    req.reply({ kind: "answer", answers, ...(choices && { choices }) });
    return this.settle(requestId, { answers }, true);
  }

  /**
   * The user answered a detached question (an empty `answers` = dismissed): claim it in the store, settle the card, send the answer as a prompt; a failed delivery
   * opens the card again. Claimed already (another daemon that shares sessions.json delivers or delivered it): the card closes here, nothing is sent, false.
   */
  private answerDetached(d: QuestionPart, answers: Record<string, string>) {
    this.detached.delete(d.requestId);
    if (this.opts.questionStore && !this.opts.questionStore.claim(this.id, d.requestId)) {
      this.emit({ ...d, settled: true, closed: "elsewhere" });
      return false;
    }
    this.delivering.set(d.requestId, d);
    const given = Object.keys(answers).length ? answers : undefined;
    this.emit({ ...d, settled: true, ...(given && { answers: given }) });
    void Promise.resolve(this.opts.questionAnswered?.(this, answerPrompt(d.questions, given))).then((err) => {
      // A /clear during the delivery moved the question on (handDetachedTo): it settles, or opens again, on the session that holds it now.
      let owner: Session = this;
      while (!owner.delivering.has(d.requestId) && owner.detachedHeir) owner = owner.detachedHeir;
      owner.delivering.delete(d.requestId);
      if (err) {
        console.warn(`session ${owner.id}: question answer not delivered: ${err}`);
        owner.detached.set(d.requestId, d);
        owner.emit(d);
        owner.opts.questionStore?.put(owner.id, [d]);
      } else owner.opts.questionStore?.drop(owner.id, [d.requestId]);
    });
    return true;
  }

  /** /clear: the detached questions, open and in delivery, leave this session for `heir` (open cards settle here as `moved` and open there; the store moves them). */
  handDetachedTo(heir: Session) {
    const open = [...this.detached.values()];
    const inFlight = [...this.delivering.values()];
    if (!open.length && !inFlight.length) return;
    this.detachedHeir = heir;
    this.detached.clear();
    this.delivering.clear();
    for (const p of open) this.emit({ ...p, settled: true, closed: "moved" });
    for (const p of inFlight) heir.delivering.set(p.requestId, p);
    this.opts.questionStore?.move(this.id, heir.id, [...open, ...inFlight].map((p) => p.requestId));
    heir.restoreDetached(open);
  }

  /** After a daemon restart (or a /clear hand-over): the open detached questions show here as open cards; answering them sends the answer prompt as before. */
  restoreDetached(parts: QuestionPart[]) {
    for (const p of parts) {
      if (p.type !== "question" || !p.requestId || this.detached.has(p.requestId) || this.delivering.has(p.requestId) || this.pending.has(p.requestId)) continue;
      const { closed: _, ...rest } = p;
      const shown: QuestionPart = { ...rest, detached: true, settled: false };
      this.detached.set(shown.requestId, shown);
      this.emit(shown);
    }
  }

  /** The open detached question with this ID; undefined once answered or unknown. */
  detachedQuestion(requestId: string): QuestionPart | undefined {
    return this.detached.get(requestId);
  }

  /** `allowed`: the answer lets the tool run (a file may change: the tier epoch moves). The Engine's reply was sent before. */
  private settle(requestId: string, done: Partial<PermissionPart> | Partial<QuestionPart>, allowed: boolean) {
    const req = this.pending.get(requestId);
    if (!req) return false;
    this.pending.delete(requestId);
    if (allowed) this.bump();
    this.emit({ ...req.part, ...done, settled: true } as Part);
    if (!this.pending.size && this.state === "needs_input") {
      const idle = this.askedIdle;
      this.askedIdle = false;
      this.setState(idle ? "idle" : "running");
    }
    return true;
  }


  /** When the last turn ended; undefined = unknown. */
  idleSince() {
    return this.state === "idle" ? this.idleAt : Date.now();
  }

  /**
   * A compact boundary (a `compaction` part, native or quick) lies after the last user prompt: a compact now would compact a compact.
   * Notices of the orchestration are not prompts.
   */
  compactedSincePrompt() {
    for (let i = this.log.length - 1; i >= 0; i--) {
      const p = this.log[i]!.part;
      if (p.type === "compaction") return true;
      if (p.type === "user_text" && !quickCompactOf(p.text) && !isNotice(p.text)) return false;
    }
    return false;
  }

  private wasBusy = false;

  /** Engine use. */
  setState(state: SessionState) {
    if (state === "idle" && this.state !== "idle") this.idleAt = Date.now();
    this.state = state;
    if (state !== "needs_input") this.askedIdle = false; // the ask from idle is over (a turn or an end settled the state)
    if (state === "running" && this.limitStopped) {
      this.limitStopped = false;
      this.emit({ type: "limit_stop", id: "limit_stop", stopped: false });
    }
    if (state === "running" && this.suggested) {
      this.suggested = false;
      this.emit({ type: "prompt_suggestion", id: "prompt_suggestion", text: null });
    }
    this.run.beforeStateEvent();
    const keepWarm = state === "idle" && (this.keepWarmTurn || (!this.working() && !!this.opts.quietEnd?.(this.id)));
    if (state === "idle") this.keepWarmTurn = false;
    const run = !keepWarm && (state === "error" || (state === "idle" && !this.working())) ? this.opts.scheduledEnd?.(this.id) : undefined;
    this.emit({ type: "session_state", id: "session_state", state, ...(state === "idle" && this.working() ? { working: true as const } : {}), ...(keepWarm ? { keepWarm: true as const } : {}), ...(run && { run }) });
    const busy = state === "running" || state === "needs_input" || (state === "idle" && this.working());
    if (busy !== this.wasBusy) {
      this.wasBusy = busy;
      this.opts.onBusyChange?.(this.id, busy);
    }
    if (state === "idle") this.run.idle();
  }

  /** Engine use: the turn ended. A card that stays open (a subagent that outlives the turn asks) keeps `needs_input`: lists and notifications show it. Its answer leads to idle. */
  turnOver() {
    if (this.pending.size) this.askedIdle = true;
    else this.setState("idle");
  }

  /** Engine use: a turn that no prompt started. A card that is open (of another subagent) keeps `needs_input`; its answer leads to running. */
  turnStarted() {
    if (this.pending.size) this.askedIdle = false;
    else this.setState("running");
  }

  private bump() {
    this.epoch++;
    this.epochAt = performance.now();
  }

  /** Engine use. */
  emit(part: Part) {
    // A tool call or bash command that ended may have changed files: pending tiers are stale.
    if ((part.type === "tool_call" || part.type === "bash") && part.status !== "running" && part.status !== "pending") this.bump();
    const seq = ++this.lastSeq;
    const pos = this.index.apply({ type: "event", sessionId: this.id, seq, part });
    const e: Event = { type: "event", sessionId: this.id, seq, ...(pos !== undefined && { pos }), part };
    // A streaming text/thinking or running bash part carries the whole state so far: the log keeps the id's first event and its latest (GH-139).
    const prev = this.latest.get(part.id);
    if (prev && prev !== "first") {
      const i = this.log.lastIndexOf(prev);
      if (i >= 0) this.log.splice(i, 1);
    }
    if (replaceable(part)) this.latest.set(part.id, prev ? e : "first");
    else this.latest.delete(part.id);
    this.log.push(e);
    for (const l of this.listeners) l(e);
  }
}

/** A part that carries its whole state so far, so the next event of its id makes it obsolete in the log (GH-139). */
const replaceable = (p: Part) => ((p.type === "assistant_text" || p.type === "thinking") && p.streaming) || (p.type === "bash" && p.status === "running");
