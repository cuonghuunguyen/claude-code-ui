// The Claude Engine: the Agent SDK query of a Session and its messages (ADR 0012). The only daemon session file that imports the SDK.
import { CLAUDE_APP_COMMANDS } from "./app-command-tables.ts";
import { randomUUID } from "node:crypto";
import {
  query as sdkQuery,
  type CanUseTool,
  type HookInput,
  type HookJSONOutput,
  type ModelInfo,
  type Options,
  type PermissionResult,
  type PermissionUpdate,
  type Query,
  type SDKControlGetContextUsageResponse,
  type SDKConversationResetMessage,
  type SDKMessage,
  type SDKUserMessage,
  type SessionMessage,
  type SettingSource,
} from "@anthropic-ai/claude-agent-sdk";
import {
  PERMISSION_MODES,
  bashRecords,
  capabilitiesFromSupport,
  escapeBash,
  alwaysRule,
  createAdapter,
  imageBlock,
  inlineNotice,
  inlineNoticeText,
  inlineOrphan,
  permissionModesFor,
  ruleString,
  type Effort,
  type EngineCapabilities,
  type Part,
  type PermissionMode,
  type Question,
  type RewindMode,
  type RewindPreview,
  type SupportTable, PEER_LINK, PEER_MESSAGE } from "@claude-ui/protocol";
import { ToolError } from "./daemon-mcp.ts";
import type { ForkResult } from "./inline-types.ts";
import { sharedDirs } from "./shared-dirs.ts";
import { claudeEnv } from "./claude-env.ts";
import { runBash, type BashResult, type BashRun } from "./bash.ts";
import { readTail, taskDirs } from "./shell-output.ts";
import { perf, type PerfSpanHandle } from "./perf.ts";
import { DeniedRetryError, followUp, followUpAlways, OneShots, retryKey } from "./denied-retry.ts";
import { addLocalAllowRule, localSettingsFile, SettingsFileError } from "./local-settings.ts";
import { interleaveRuns, type TranscriptEnd } from "./transcript.ts";
import { BackgroundRunningError, gap, type CompactPlan, type Engine, type EngineSession, type Reply, type Restored } from "./engine.ts";
import { markInlineStopped, openInlineTranscript, readInlineStopped, type InlineStopReason } from "./inline-transcript.ts";
import { gitDirty, runInlineClaude, type InlineBridge } from "./inline-claude.ts";
import { INLINE_BACKGROUND_TIMEOUT_MS, INLINE_TIMEOUT_MS, INLINE_ENDED_KEEP, INLINE_ENDED_KEEP_MS, type InlineHooks, type InlineProgress, type InlineResult, type InlineSpec, type InlineTaskOutput } from "./inline-types.ts";
import type { Session, SessionOpts, SessionSettings } from "./session.ts";
import { isVisualizeWrite } from "./visualize-write.ts";
import type { HeldEntry } from "./cli-holder-proto.ts";

/** The SDK types the rest of the daemon's session code names; session.ts imports them from here, never from the SDK. */
/** A running background inline run (GH-1075). */
type BgInline = { title: string; startedAt: number; model: string; progress?: InlineProgress; silent?: true; /** A stop (card, model, list) came: if the run is already finishing and ends `done`, it still ends stopped. */ stopRequested?: true };
export type QueryFn = typeof sdkQuery;
export type { ModelInfo, Options, Query, SessionMessage };

/** How long a restart waits for a bash mode command moved to the background (GH-485). Only the wait ends; the command is never killed for time. */
export const BASH_BACKGROUND_WAIT_MS = 30 * 60_000;

// Claude Code's wording, so Claude reads the feedback as the user's instruction rather than as tool output.
const REJECTED = "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).";

// Claude Code's sources: "local" (.claude/settings.local.json) holds the rules "don't ask again" saves.
const SETTING_SOURCES: SettingSource[] = ["user", "project", "local"];
/** Quick compact in place: how long the own CLI may take to exit, then how long its sessions file may outlive that. */
const CLI_EXIT_WAIT_MS = 5000;
const HOLDER_GONE_WAIT_MS = 2000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref());

export type Transcript = {
  main: SessionMessage[];
  runs: SessionMessage[][];
  /** Raw main-transcript lines, when read through JsonlTail (restore: mode and effort fallback). */
  entries?: readonly unknown[];
};

// ExitPlanMode comes without suggestions; Claude Code's "Yes, and auto-accept edits" (verified: the CLI then runs in acceptEdits).
const ACCEPT_EDITS: PermissionUpdate = { type: "setMode", mode: "acceptEdits", destination: "session" };
// Plain allow must name its mode too: without one the CLI restores the mode active before plan mode (acceptEdits after Shift+Tab).
const MANUAL_EDITS: PermissionUpdate = { type: "setMode", mode: "default", destination: "session" };

// The CLI's echo of a model switch, with the resolved model ID in parentheses.
const SET_MODEL = /^<local-command-stdout>Set model to `.*\(([^()\s]+)\)`<\/local-command-stdout>$/s;

/** Model ID a transcript last ran on (main-thread reply) or switched to (model switch echo); undefined when it has none. */
export function transcriptModel(history: SessionMessage[]): string | undefined {
  let model: string | undefined;
  for (const m of history) {
    const { model: used, content } = m.message as { model?: unknown; content?: unknown };
    // "<synthetic>": a CLI-made reply (API error), no model ran.
    if (m.type === "assistant" && !m.parent_tool_use_id && typeof used === "string" && !used.startsWith("<")) model = used;
    if (m.type === "user" && typeof content === "string") model = SET_MODEL.exec(content)?.[1] ?? model;
  }
  return model;
}
/** How long a task notification waits for the CLI's own turn before the session stops counting one. */
export const CLI_TURN_WAIT_MS = 10_000;


/**
 * A terminal CLI turn without transcript growth for this long counts as ended (a CLI that died mid-turn writes no end), unless
 * a running CLI process reports the session busy or waiting (a long tool, a terminal permission prompt): then it is checked again.
 */
export const EXTERNAL_TURN_QUIET_MS = 120_000;

/** A running turn without a stream message for this long is checked for an end the session missed (GH-239). */
export const STALE_TURN_MS = 120_000;
/** After Stop, a turn without its result for this long gets the stale check at once (GH-239). */
export const INTERRUPT_GRACE_MS = 5_000;

// User text that ends a turn: a local command's output, an interrupt.
const TURN_END = /^(<local-command-std(out|err)>|<bash-(input|stdout)>|\[Request interrupted by user)/;


/** Whether a transcript's last main-chain message leaves a turn open: a prompt, a tool result, a reply calling a tool or cut mid-stream. */
function turnOpen(m: SessionMessage) {
  const { content, stop_reason } = (m.message ?? {}) as { content?: unknown; stop_reason?: unknown };
  if (m.type === "assistant") return stop_reason === "tool_use" || stop_reason == null;
  if (typeof content === "string") return !TURN_END.test(content);
  return !(Array.isArray(content) && content.some((b) => (b as { type?: unknown })?.type === "text" && TURN_END.test((b as { text?: string }).text ?? "")));
}

/** Text of a `<task-notification>` user message; "" for any other message. */
function noticeText(m: SessionMessage) {
  const content = (m.message as { content?: unknown } | undefined)?.content;
  return m.type === "user" && typeof content === "string" && content.startsWith("<task-notification>") ? content : "";
}

/** Call ID (`<tool-use-id>`) of a `<task-notification>` user message; undefined for any other message. */
function noticeCall(m: SessionMessage) {
  return /<tool-use-id>(.*?)<\/tool-use-id>/.exec(noticeText(m))?.[1];
}

/** Task ID (`<task-id>`) of a `<task-notification>` user message; undefined for any other message. */
function noticeTask(m: SessionMessage) {
  return /<task-id>(.*?)<\/task-id>/.exec(noticeText(m))?.[1];
}

/** Index of the last message matching `pred`, -1 when none (Array#findLastIndex is ES2023). */
function lastIndex(ms: SessionMessage[], pred: (m: SessionMessage) => boolean) {
  for (let i = ms.length - 1; i >= 0; i--) if (pred(ms[i]!)) return i;
  return -1;
}

/** Tail of the daemon-wide queue of throwaway queries: one throwaway CLI at a time (a reload subscribes every restored tab at once, FIX-LEAK). */
let throwawayTail: Promise<unknown> = Promise.resolve();

/** Runs `task` in the daemon-wide throwaway queue. */
function queued<T>(task: () => Promise<T>): Promise<T> {
  const run = throwawayTail.then(task);
  throwawayTail = run.catch(() => {});
  return run;
}

const contextUsage = (u: SDKControlGetContextUsageResponse) => ({
  totalTokens: u.totalTokens,
  maxTokens: u.maxTokens,
  percentage: u.percentage,
  categories: u.categories.flatMap(({ name, tokens, kind }) => (kind === "deferred" ? [] : [{ name, tokens, kind }])),
});

/** A throwaway CLI that does not answer within this time is closed (killed) and the request fails. */
export const THROWAWAY_TIMEOUT_MS = 30_000;

/**
 * Control requests outside a live query (supportedModels(), plan usage, context usage, commands) need a query; this one
 * gets no prompt and is closed right after the answer or after THROWAWAY_TIMEOUT_MS. disableAllHooks: viewing a session
 * must not run the user's hooks (SessionStart fires on every CLI start, resume included; verified with SDK 0.3.285).
 */
export async function withQuery<T>(fn: (q: Query) => Promise<T>, query: typeof sdkQuery = sdkQuery, options: Options = {}, prompt?: AsyncIterable<SDKUserMessage>): Promise<T> {
  const q = openQuery(query, options, prompt);
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer from the CLI within ${THROWAWAY_TIMEOUT_MS} ms`)), THROWAWAY_TIMEOUT_MS);
  });
  try {
    return await Promise.race([fn(q), timeout]);
  } finally {
    clearTimeout(timer);
    q.close();
  }
}

/** A query for control requests (withQuery, config queries), without a prompt unless `prompt` sends one (a local command); the caller closes it. */
export const openQuery = (query: typeof sdkQuery = sdkQuery, options: Options = {}, prompt: AsyncIterable<SDKUserMessage> = new InputQueue()): Query =>
  query({
    prompt,
    options: {
      settingSources: SETTING_SOURCES,
      env: claudeEnv(),
      ...options,
      // Merged: a caller's settings must not drop disableAllHooks.
      settings: typeof options.settings === "object" ? { disableAllHooks: true, ...options.settings } : (options.settings ?? { disableAllHooks: true }),
    },
  });

/** withQuery() in the daemon-wide throwaway queue. */
export const queuedQuery = <T,>(fn: (q: Query) => Promise<T>, query: typeof sdkQuery = sdkQuery, options: Options = {}, prompt?: AsyncIterable<SDKUserMessage>): Promise<T> => queued(() => withQuery(fn, query, options, prompt));

/** The model list as the account of `env` sees it (absent: the daemon's account). */
export const listModels = (query: typeof sdkQuery = sdkQuery, env?: NodeJS.ProcessEnv): Promise<ModelInfo[]> => withQuery((q) => q.supportedModels(), query, env ? { env } : {});


/** Why auto mode ignores the allow rule of a denied `tool` call (user-facing). */
const ignoredWhy = (tool: string) =>
  tool === "Bash" || tool === "PowerShell"
    ? "Auto mode sends this command to its classifier anyway: autoMode.classifyAllShell is on, or the command starts an interpreter or shell."
    : "Claude Code drops this kind of rule in auto mode.";

/**
 * Whether auto mode keeps the allow rule `rule`: a throwaway auto mode CLI with only that rule as a flag rule lists the rules it
 * applies (it omits the ones auto mode ignores). Not the session's CLI: the session may not run in auto mode when the user clicks.
 */
export async function autoModeKeeps(cwd: string, rule: string, query?: typeof sdkQuery, env?: NodeJS.ProcessEnv): Promise<{ kept: boolean; managedOnly: boolean }> {
  const { state } = await queuedQuery(
    (q) => (q as unknown as { listPermissionRules(): Promise<{ state: { rules: { behavior: string; source: string }[]; managedOnly: boolean } }> }).listPermissionRules(),
    query,
    { cwd, permissionMode: "auto", persistSession: false, ...(env && { env }), ...(process.env.CLAUDE_UI_E2E_CLAUDE_CLI && { pathToClaudeCodeExecutable: process.env.CLAUDE_UI_E2E_CLAUDE_CLI }), settings: { permissions: { allow: [rule] } } },
  );
  return { managedOnly: state.managedOnly, kept: state.rules.some((r) => r.behavior === "allow" && r.source === "flagSettings") };
}

const sessionRules = (g: PermissionUpdate[]) => g.flatMap((u) => (u.type === "addRules" && u.behavior === "allow" ? u.rules.map(ruleString) : []));

const sessionDirs = (g: PermissionUpdate[]) => g.flatMap((u) => (u.type === "addDirectories" ? u.directories : []));

/** Async iterable fed by prompt(); stays open for the session lifetime (streaming input mode). */
class InputQueue implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = [];
  private wake?: () => void;

  push(m: SDKUserMessage) {
    this.items.push(m);
    this.wake?.();
  }

  async *[Symbol.asyncIterator]() {
    for (;;) {
      while (this.items.length) yield this.items.shift()!;
      await new Promise<void>((r) => (this.wake = r));
    }
  }
}

export class ClaudeSession implements EngineSession {
  private input = new InputQueue();
  private query?: Query;
  /** The running drive() loop; it ends after the CLI process exited. */
  private driving?: Promise<void>;
  /** The session the live query's permission requests go to: this one, until a /clear hands the query over. */
  private owner?: { run: ClaudeSession };
  private model: string;
  private permissionMode: PermissionMode;
  private effort: Effort;
  private adapter: ReturnType<typeof createAdapter>;
  /** Bumped when a conversation rewind drops the query; the old drive loop then stops logging. */
  private generation = 0;
  /**
   * Checkpoints: user prompt UUID -> UUID of the last main-thread assistant message before it, which is the
   * `resumeSessionAt` fork point of a conversation rewind (undefined for the first prompt). Insertion order = prompt order.
   */
  private readonly checkpoints = new Map<string, string | undefined>();
  private lastAssistant?: string;
  /** Fork point for the next start() after a conversation rewind. */
  private resumeAt?: string;
  /** True while rewind() awaits rewindFiles(): a prompt then would run on the query the rewind closes. */
  private rewinding = false;
  /** The bash mode command that runs now (`bash()`). */
  private bashRun?: BashRun & { id: string; toBackground(): void };
  /** Bash mode commands moved to the background (GH-485), by bash part id. `cleared`: a /clear took the query; its end notice is dropped. */
  private bashShells = new Map<string, { run: BashRun; since: number; cleared?: true }>();
  /**
   * Daemon notices that wait for the turn (or a bash mode command) to end: the CLI takes them after the turn, in end order. The end of a `!`
   * command moved to the background (GH-485) and of a background inline task (GH-1075). `turn` false: appended without a turn (a kill, a stop).
   */
  private notices: { turn: boolean; content: string }[] = [];
  /** uuids of the Peer messages and intros steered into a running turn: a Stop takes the waiting ones back. */
  private peerSteered = new Set<`${string}-${string}-${string}-${string}-${string}`>();
  /** Background inline runs (GH-1075) by call id. `silent`: close or /clear stopped it; its end sends no notice. `progress`: the runner's latest (`inline_task_output`). */
  private readonly bgInline = new Map<string, BgInline>();
  /** Foreground inline runs that can still move to the background (GH-1075 slice 5), by call id: the card's button and the time limit. */
  private readonly fgInline = new Map<string, () => boolean>();
  /** Restore: background inline calls that ended with the daemon; the first prompt tells the model (GH-1075). */
  private orphans: { id: string; title: string; reason?: InlineStopReason }[] = [];
  /**
   * Background inline runs that ended, by call id, in end order: the final result JSON (a placeholder streamed after the end must not replace it) and what
   * `inline_task_output` reads. Kept for INLINE_ENDED_KEEP runs and INLINE_ENDED_KEEP_MS.
   */
  private readonly endedInline = new Map<string, { output: string; title: string; result: InlineResult; steps: string[]; at: number }>();
  /** Session-scoped grants the user gave (destination "session"): re-applied at each query start, the CLI forgets them on exit. */
  private grants: PermissionUpdate[] = [];
  /** SDK task ID of each running subagent run by its Agent call's toolUseId (task_started, a resume's too; dropped at task_notification). */
  private tasks = new Map<string, string>();
  /** Session IDs this session's live query ran under before a /clear handed it over: their CLI task folders hold the output files of the shells it took over. */
  private taskSessions: string[] = [];
  /** Bumped per refreshUsage(): an older answer that arrives later is dropped. */
  private usageRequest = 0;
  /** Open from start() until the CLI sends its first message (performance monitor, GH-272). */
  private startSpan?: PerfSpanHandle;
  /** False until the first start(): the first query creates the transcript (sessionId), every later one resumes it. */
  private started: boolean;
  /** The CLI a previous daemon left in the holder (restore): the next start() attaches to it instead of starting one. */
  private reattach?: HeldEntry;
  /** Reattach: uuids of the messages the restore logged from the transcript; the holder's replay of one of them is skipped. Dropped at the first result. */
  private fromTranscript?: Set<string>;
  /** The current query's CLI keeps every Bash command in the cwd (CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR). */
  private bashPinned = false;
  /** Born by a /clear hand-over and not prompted yet: its title is "New session" without reading its transcript. */
  private cleared = false;
  /** Allow and retry (GH-711): approvals armed for the classifier-denied calls the user retries; the PreToolUse hook consumes one per matching call. */
  private readonly oneShots = new OneShots();
  /** Message IDs of Allow and retry follow-ups the CLI did not take yet; `retryRan`: one was taken, so the next idle drops the unused approvals. */
  private readonly retryEchoes = new Set<string>();
  /** Always allow (GH-756) saves that run: a second click on the same call is refused. */
  private readonly savingAlways = new Set<string>();
  private retryRan = false;
  /** Converts transcript messages (restore and sync); the live adapter converts the query's stream. */
  private readonly transcript = createAdapter();
  /** UUID of every transcript message the session logged or its own query streamed: the rest are external turns. */
  private readonly known = new Set<string>();
  /** Main-chain message UUIDs the timeline shows, in log order; a rewind cuts it. */
  private readonly timeline: string[] = [];
  /** tool_use IDs of the session's own query: their subagent runs are not external. */
  private readonly ownCalls = new Set<string>();
  /** Call IDs of the own query's Monitor calls: their expiry notice is `stopped` but the CLI runs a turn on it (probe GH-852). */
  private readonly monitorCalls = new Set<string>();
  /** True from a task_notification to the next result: the CLI runs a turn of its own for it, while the session is idle. */
  private cliTurn = false;
  private cliTurnTimer?: NodeJS.Timeout;
  /** Non-ambient task IDs of the CLI's last background_tasks_changed level (GH-239); reset when a CLI process starts. */
  private backgroundLevel = new Set<string>();
  /** Call ID of each ambient task by its task ID: not activity, but tracked again if the level turns its flag false. */
  private ambientTasks = new Map<string, string>();
  /** Fires STALE_TURN_MS after the last stream message of a running turn: checks whether the session missed the turn's end (GH-239). */
  private staleTimer?: NodeJS.Timeout;
  /** Stream messages received so far: a stale check that sees a newer one keeps the turn. */
  private received = 0;
  /** Date.now() of the last stream message (or of this object): the stall watchdog reads it with `received` (activity()). */
  private receivedAt = Date.now();
  /** Assistant, result, stream, tool progress, compaction status and prompt hook messages received so far (activity()). */
  private progress = 0;
  /** The first stale check that found the turn ended: the transcript size and message count it saw; a second one must see the same. */
  private staleSeen?: { size: number; received: number };
  /** The CLI compacts the conversation (status compacting until compact_boundary or another status): a silent turn. */
  private compacting = false;
  /** hook_started IDs without their hook_response (includeHookEvents): a hook may run long without a message. */
  private readonly hooks = new Set<string>();
  /** A sync was asked while the session was busy: it runs at the end of the turn. */
  private syncDeferred = false;
  private syncing?: Promise<void>;
  private syncAgain = false;
  /** UUIDs of the prompts and messages of the session's own query: a transcript ending in one is no external turn. */
  private readonly own = new Set<string>();
  /** A terminal CLI turn runs (external_turn part); ends with its turn, or EXTERNAL_TURN_QUIET_MS after the last growth. */
  private externalTurn = false;
  private externalQuiet?: NodeJS.Timeout;
  /** The turn hit the plan usage limit (assistant error rate_limit) and the reset time of its rejected rate_limit_event (ms). */
  private limitHit = false;
  private limitResetsAt?: number;
  /** The throwaway commands query was asked (once; a failure asks again at the next subscribe). */
  private commandsAsked = false;
  /** After a failed load no new throwaway starts before this time (ms). */
  private commandsRetryAt = 0;
  /** The plan tracker each CLI process reports into, chosen when it started. */
  private readonly trackers = new WeakMap<Query, NonNullable<ReturnType<NonNullable<SessionOpts["plan"]>>>>();
  /** The env of this session's CLI processes: the Project's Claude account when it sets one, else the daemon's. */
  private cliEnv() {
    return this.opts.claudeEnv?.(this.cwd) ?? claudeEnv();
  }
  constructor(
    private readonly session: Session,
    private readonly opts: SessionOpts,
    private readonly restored?: Restored,
  ) {
    this.model = opts.model ?? "default";
    this.permissionMode = opts.permissionMode ?? "default";
    this.effort = opts.effort ?? "default";
    this.adapter = createAdapter({ resumed: !!restored?.history });
    this.started = !!restored?.history;
  }

  private get id() {
    return this.session.id;
  }

  private get cwd() {
    return this.session.cwd;
  }

  /** Called by the Session once `session.run` is set: the constructor must not emit before that. */
  begin() {
    const restored = this.restored;
    // The CLI starts on the first prompt; until then a throwaway query lists the commands for the / menu.
    if (!restored?.history) {
      void this.loadCommands();
      return;
    }
    // ADR 0001: after a daemon restart the SDK transcript is the history; the query resumes on the first prompt. The live query
    // shares the adapter: a task notification after the resume finds a restored run.
    // Every message read is known, also those the restore left out (pruned orphan runs): a sync must not log them after all.
    for (const u of restored.read ?? []) this.known.add(u);
    // A CLI of this session runs on in the holder (the daemon restarted under it): its turn window replays the cut turn as live messages. The
    // transcript is logged whole; a replayed message the transcript already had is skipped in receive() (docs/spec.md "CLI holder").
    const held = (this.reattach = this.opts.holder?.take(this.id));
    if (held) this.fromTranscript = new Set([...(restored.read ?? []), ...(restored.history as SessionMessage[]).map((m) => m.uuid)]);
    this.logTranscript(restored.history as SessionMessage[], this.adapter);
    // No query runs: a call or run without its end in the transcript (the CLI exited mid-run) is no longer running.
    if (!held) for (const part of this.adapter.endCalls()) this.session.emit(part);
    // A background inline run whose notice is not in the transcript ended with the daemon (GH-1075): stopped, and the model is told on the next prompt.
    // A close or /clear recorded its cause (`markInlineStopped`); without one the daemon stopped it.
    const stoppedDir = this.opts.subagentsDir?.(this.id, this.cwd);
    for (const o of this.adapter.endInline()) {
      const reason = stoppedDir ? readInlineStopped(stoppedDir, o.id) : undefined;
      this.session.emit(reason ? { ...o.part, output: JSON.stringify(inlineOrphan(reason)) } : o.part);
      this.orphans.push({ id: o.id, title: o.title, ...(reason && { reason }) });
    }
    if (held) {
      console.log(`session ${this.id}: reattached to CLI ${held.pid} (${held.state}${held.truncated ? ", window cut" : ""})`);
      this.start(false);
      // A pending permission request or question comes again from the CLI (initialize) and sets needs_input itself.
      this.session.setState(held.state === "idle" ? "idle" : "running");
    } else this.session.setState("idle");
    void this.refreshUsage();
  }

  settings(): SessionSettings {
    return { model: this.model, permissionMode: this.permissionMode, effort: this.effort };
  }

  /** A client subscribes (`Infinity`: the daemon's own observer, no tab). */
  subscribed(sinceSeq: number) {
    // A restored session has no query before its first prompt: its commands load when a tab first opens it.
    if (sinceSeq !== Infinity && !this.query) void this.loadCommands();
  }

  /** Before the session_state event: arms or clears the stale-turn check. */
  beforeStateEvent() {
    this.armStale();
  }

  /** After the session_state idle event. */
  idle() {
    this.flushNotices();
    // The turn of an Allow and retry follow-up ended: an approval its call did not use must not serve a later, unrelated identical call.
    if (this.retryRan) this.dropApprovals();
    // A login or account change came while busy: the finished turn drops the old CLI, the next prompt resumes in a new one.
    if (this.staleLogin && this.session.releaseQuery()) {
      this.staleLogin = false;
      console.log(`session ${this.id}: CLI settings changed while busy, CLI closed`);
    }
  }

  private dropApprovals() {
    this.oneShots.clear();
    this.retryEchoes.clear();
    this.retryRan = false;
  }

  /** PreToolUse hook (SDK callback, runs before the classifier): an armed approval for this exact call allows it, once. */
  private async preToolUse(input: HookInput): Promise<HookJSONOutput> {
    if (input.hook_event_name !== "PreToolUse" || !this.oneShots.size || !this.oneShots.take(retryKey(input.tool_name, input.tool_input))) return {};
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", permissionDecisionReason: "Allowed once from claude-ui (Allow and retry)" } };
  }

  /**
   * Allow and retry (GH-711): approves the classifier-denied main-thread call `toolUseId` once and asks Claude, in a follow-up
   * user message, to run it again. Throws DeniedRetryError (`unknown_call` when no such call is denied or it is allowed already).
   */
  allowDenied(toolUseId: string): string | undefined {
    if (!this.session.isLive()) throw new DeniedRetryError("session_not_live", `session ${this.id} is not live (${this.session.currentState()})`);
    if (this.bashRun) throw new DeniedRetryError("bash_running", "a shell command is running: stop it first");
    // Before allowRetry marks the call: prompt() refuses a rewind, and a marked call would keep a dead button.
    if (this.rewinding) throw new DeniedRetryError("session_busy", "session is rewinding");
    const r = this.adapter.allowRetry(toolUseId);
    if (!r) throw new DeniedRetryError("unknown_call", "no call denied by auto mode with that ID, or it is allowed already");
    const id = this.prompt(followUp(r.call.tool, r.call.input));
    // The CLI runs the hook only after it took the message, so arming right after the push is in time.
    this.oneShots.arm(retryKey(r.call.tool, r.call.input));
    this.retryEchoes.add(id);
    for (const p of r.parts) this.session.emit(p);
    return id;
  }

  /**
   * Always allow (GH-756): saves the allow rule of the classifier-denied call `toolUseId` for `scope`, then asks Claude to run it
   * again. Nothing is saved when a throwaway auto mode CLI would ignore the rule. Throws DeniedRetryError.
   */
  async alwaysAllowDenied(toolUseId: string, scope: "session" | "local"): Promise<string | undefined> {
    this.guardRetry();
    if (this.savingAlways.has(toolUseId)) throw new DeniedRetryError("session_busy", "a save for this call is running");
    const call = this.adapter.deniedCall(toolUseId);
    if (!call) throw new DeniedRetryError("unknown_call", "no call denied by auto mode with that ID, or it is allowed already");
    const rule = call.denial?.rule;
    if (!rule) throw new DeniedRetryError("no_rule", `no allow rule fits this ${call.tool} call`);
    this.savingAlways.add(toolUseId);
    try {
      const check = await autoModeKeeps(this.cwd, rule, this.opts.query, this.cliEnv()).catch((e: Error) => {
        throw new DeniedRetryError("check_failed", `Could not check the rule against auto mode: ${e.message}`);
      });
      if (check.managedOnly) throw new DeniedRetryError("managed_only", "Your organization allows managed permission rules only.");
      if (!check.kept) throw new DeniedRetryError("ignored_in_auto", ignoredWhy(call.tool));
      // The state may have changed while the check ran.
      this.guardRetry();
      if (!this.adapter.deniedCall(toolUseId)) throw new DeniedRetryError("unknown_call", "no call denied by auto mode with that ID, or it is allowed already");
      if (scope === "local") {
        try {
          addLocalAllowRule(await localSettingsFile(this.cwd), rule);
        } catch (e) {
          if (e instanceof SettingsFileError) throw new DeniedRetryError("settings_write_failed", e.message);
          throw new DeniedRetryError("settings_write_failed", `cannot save the rule: ${(e as Error).message}`);
        }
      }
      // The rule is saved from here on (grants re-apply it at each CLI start): a failure below says so.
      try {
        // Both scopes: re-applied as allowedTools at each query start, and live now.
        const value = alwaysRule(call.tool, call.input);
        if (!("toolName" in value)) throw new Error(`no allow rule fits this ${call.tool} call`);
        if (!sessionRules(this.grants).includes(rule)) this.grants.push({ type: "addRules", rules: [value], behavior: "allow", destination: "session" });
        await this.query?.applyFlagSettings({ permissions: { allow: sessionRules(this.grants) } });
        this.guardRetry();
        const r = this.adapter.allowRetry(toolUseId, scope);
        if (!r) throw new Error("the call is gone or allowed already");
        const id = this.prompt(followUpAlways(r.call.tool, r.call.input, rule, scope));
        for (const p of r.parts) this.session.emit(p);
        return id;
      } catch (e) {
        throw new DeniedRetryError("rule_saved", e instanceof DeniedRetryError ? e.message : (e as Error).message);
      }
    } finally {
      this.savingAlways.delete(toolUseId);
    }
  }

  private guardRetry() {
    if (!this.session.isLive()) throw new DeniedRetryError("session_not_live", `session ${this.id} is not live (${this.session.currentState()})`);
    if (this.bashRun) throw new DeniedRetryError("bash_running", "a shell command is running: stop it first");
    if (this.rewinding) throw new DeniedRetryError("session_busy", "session is rewinding");
  }

  bashCwdPinned() {
    return this.bashPinned;
  }

  /** The parent's own query's callback (the SDK calls it through the owner). */
  private readonly canUseTool: CanUseTool = (tool, input, opts) => this.askPermission(tool, input, opts);

  /** Inline task runs (GH-734) by the `inline_task` call's tool_use id: each one's abort. */
  private readonly inlineRuns = new Map<string, () => void>();

  /**
   * Rules already saved never reach this callback. No timeout: the promise waits for the Session's answer or the SDK's abort.
   * `bridge`: a step of an inline run asks through the same flow; its call lives in the run's own adapter and its parts get the run's parentId.
   */
  private async askPermission(tool: string, input: Record<string, unknown>, opts: Parameters<CanUseTool>[2], bridge?: InlineBridge): Promise<PermissionResult> {
    const { signal, toolUseID, title: sdkTitle, mcpServer, blockedPath, defaultToNo } = opts;
    let suggestions = opts.suggestions ?? [];
    // Forwarded by sdk.mjs (0.3.347) but not declared in its CanUseTool type.
    const { requiresUserInteraction } = opts as { requiresUserInteraction?: boolean };
    const policy = this.opts.toolPolicy?.(tool, mcpServer);
    if (policy === "allow") return Promise.resolve({ behavior: "allow", updatedInput: input });
    if (policy === "no_rules") suggestions = [];
    // The visualize skill's HTML file in the upload folder the CLI was granted (GH-807): no card in Ask or Plan mode.
    if (tool === "Write" && isVisualizeWrite(tool, input, this.opts.uploadDir?.(this.session.uploadOwner))) return { behavior: "allow", updatedInput: input };
    // A call over a limit shows no card: it runs and the tool refuses it with its own error (a card would stall an unattended run).
    if (this.opts.preflight?.(this.id, tool, input, mcpServer) !== undefined) return { behavior: "allow", updatedInput: input };
    const made = this.opts.permissionCard?.(this.id, tool, input, mcpServer);
    const card = made instanceof Promise ? await made : made;
    // The SDK may abort while the card's git read runs.
    if (made instanceof Promise && signal.aborted) return { behavior: "deny", message: "Request cancelled" };
    // A background inline run asks while the parent may be idle (GH-1075): the request names the run.
    const title = bridge?.background !== undefined ? `Background inline task "${bridge.background}" asks to use ${tool}` : (card?.title ?? sdkTitle);
    return new Promise((resolve) => {
      const requestId = randomUUID();
      const part: Parameters<Session["request"]>[0]["part"] =
        tool === "AskUserQuestion"
          ? { type: "question", id: requestId, requestId, toolUseId: toolUseID, questions: (input as { questions: Question[] }).questions, settled: false, at: Date.now() }
          : {
              type: "permission_request",
              id: requestId,
              requestId,
              toolUseId: toolUseID,
              tool,
              input: card?.input ?? input,
              ...this.planField(tool, toolUseID, input),
              ...(title ? { title } : {}),
              ...(card?.batch && { batch: card.batch }),
              ...(card?.details && { details: card.details }),
              suggestions: tool === "ExitPlanMode" && !suggestions.length ? [ACCEPT_EDITS] : suggestions,
              settled: false,
              at: Date.now(),
            };
      this.session.request({ part, ctx: { blockedPath, defaultToNo, requiresUserInteraction }, onAllow: card?.onAllow, reply: (r) => this.reply(part, resolve, r, bridge) });
      signal.addEventListener("abort", () => this.session.cancel(requestId, "Request cancelled"), { once: true });
    });
  }

  /** The Session's answer to a pending request, as the SDK's `PermissionResult` (the Claude-specific half of respond, answer, cancel). */
  private reply(part: Parameters<Session["request"]>[0]["part"], resolve: (r: PermissionResult) => void, r: Reply, bridge?: InlineBridge) {
    const { toolUseId } = part;
    const adapter = bridge?.adapter ?? this.adapter;
    const emit = bridge?.emit ?? ((p: Part) => this.session.emit(p));
    const denyCard = () => {
      for (const p of adapter.deny(toolUseId)) emit(p);
    };
    switch (r.kind) {
      case "allow": {
        if (part.type !== "permission_request") return resolve({ behavior: "deny", message: REJECTED });
        const { decision, ruleIndex, updatedInput } = r;
        const { input, suggestions } = part;
        const updatedPermissions =
          part.tool === "ExitPlanMode"
            ? [decision === "allow_always" ? ACCEPT_EDITS : MANUAL_EDITS]
            : decision === "allow_always"
              ? ruleIndex === undefined
                ? suggestions
                : suggestions.slice(ruleIndex, ruleIndex + 1)
              : undefined;
        if (updatedPermissions) this.grants.push(...updatedPermissions.filter((u) => u.destination === "session"));
        // Edit before accept: the timeline shows what runs, not Claude's proposal.
        if (updatedInput) for (const p of adapter.edit(toolUseId, updatedInput)) emit(p);
        return resolve({ behavior: "allow", updatedInput: updatedInput ?? (input as Record<string, unknown>), ...(updatedPermissions ? { updatedPermissions } : {}) });
      }
      case "deny":
        denyCard();
        // Like Claude Code: "No" with feedback lets Claude continue with it; a bare "No" stops the turn.
        // A step of an inline run: no interrupt (it would end the whole run as an error); the model sees the denial and goes on.
        return resolve(r.message ? { behavior: "deny", message: `${REJECTED} To tell you how to proceed, the user said:\n${r.message}` } : bridge ? { behavior: "deny", message: REJECTED } : { behavior: "deny", message: REJECTED, interrupt: true });
      case "interrupt":
        // The parent's Stop never stops a background inline run (GH-1075): its pending step is denied, the run goes on.
        if (bridge?.background !== undefined) {
          denyCard();
          return resolve({ behavior: "deny", message: REJECTED });
        }
        // Stop: an inline run ends as stopped.
        bridge?.stop();
        if (part.type === "question") return resolve({ behavior: "deny", message: REJECTED });
        denyCard();
        return resolve({ behavior: "deny", message: REJECTED, interrupt: true });
      case "expire":
        if (part.type === "permission_request") denyCard();
        // No `interrupt`: the turn goes on with the message.
        return resolve({ behavior: "deny", message: r.message });
      case "answer":
        // The SDK docs: updatedInput must carry the original questions next to the answers.
        return resolve({ behavior: "allow", updatedInput: { questions: (part as { questions: unknown }).questions, answers: r.answers } });
      case "cancel":
      case "detach":
        // A coordinator question: not a refusal, no interrupt; the model reads the message and ends its turn or goes on.
        return resolve({ behavior: "deny", message: r.message });
    }
  }


  /** `timed` false: no prompt follows (rewind, bash records), so the CLI may stay silent and there is no start to time. */
  private start(timed = true) {
    this.startSpan?.end();
    this.startSpan = timed ? perf.span("session.start") : undefined;
    // A new CLI reads the current login: an earlier login change is no reason to drop it.
    this.staleLogin = false;
    const owner = (this.owner = { run: this as ClaudeSession });
    // The level is per CLI process (SDK): a new one starts empty.
    this.backgroundLevel = new Set();
    this.ambientTasks.clear();
    const up = this.opts.uploadDir?.(this.id);
    const agent = this.opts.agent?.(this.id);
    const promptContext = this.opts.promptContext?.(this.id);
    // A worker's Bash starts in its cwd every time (`cd` does not carry over), so a read-only git command is judged by that cwd.
    this.bashPinned = !!this.opts.worker?.(this.id);
    const dirs = this.workingDirs(up);
    const rules = sessionRules(this.grants);
    const disallowed = this.opts.disallowedTools?.(this.id);
    const plugins = [this.opts.markdownStylePlugin?.(), this.opts.visualizePlugin?.(), this.opts.schedulePlugin?.(this.id)].filter((p): p is string => !!p).map((path) => ({ type: "local" as const, path }));
    // The account of this CLI: its env (below, cliEnv()) and its plan tracker come from the same settings, read here in one tick.
    const plan = this.opts.plan?.(this.cwd);
    const attach = this.reattach;
    this.reattach = undefined;
    const q = (this.query = (this.opts.query ?? sdkQuery)({
      prompt: this.input,
      options: {
        ...(this.started ? { resume: this.id } : { sessionId: this.id }),
        resumeSessionAt: this.resumeAt,
        ...(!this.started && this.opts.title && { title: this.opts.title }),
        // Checkpoints: file backups per user message, and the user message UUIDs echoed back.
        enableFileCheckpointing: true,
        cwd: this.cwd,
        additionalDirectories: dirs.length ? dirs : undefined,
        ...(rules.length && { allowedTools: rules }),
        // Not a canUseTool deny: a user settings allow rule (e.g. Edit) would skip canUseTool.
        ...(disallowed && { disallowedTools: disallowed }),
        model: this.model === "default" ? undefined : this.model,
        permissionMode: this.permissionMode as Exclude<PermissionMode, "config">, // config is OpenCode's; never set on a Claude session
        allowDangerouslySkipPermissions: !!this.opts.allowBypass,
        effort: this.effort === "default" ? undefined : this.effort,
        includePartialMessages: true,
        // hook_started/hook_response: the stale-turn check waits for a running hook (GH-239); the adapter ignores them.
        includeHookEvents: true,
        promptSuggestions: this.opts.promptSuggestions?.(),
        ...(plugins.length && { plugins }),
        // Assistant sessions read the user scope only (assistant/index.ts).
        settingSources: this.opts.settingSources?.(this.id) ?? SETTING_SOURCES,
        // Thinking text is omitted by default; summaries feed the thinking parts.
        extraArgs: { "thinking-display": "summarized", "replay-user-messages": null, ...(this.opts.chrome?.() && !this.bashPinned && { chrome: null }) },
        // Subagent text and thinking too, not only its tool calls: the UI shows the nested transcript.
        forwardSubagentText: true,
        // ADR 0002: subscription login only. An inherited API key would take precedence and bill per token.
        // Todo tools are off by default on current models; TodoWrite (not the Task* tools) sends the whole list.
        // Artifact tools and skills are on in the TUI but off in SDK sessions; CLAUDE_CODE_ARTIFACT (undocumented) turns them on.
        env: {
          CLAUDE_CODE_ENABLE_TODO_TOOLS: "1",
          CLAUDE_CODE_ENABLE_TASKS: "0",
          CLAUDE_CODE_ARTIFACT: "1",
          ...this.cliEnv(),
          // The CLI's fork gate (CLI 2.1.285, undocumented): unset it is on only for an interactive CLI. Explicit "0" so an inherited value cannot turn it on.
          CLAUDE_CODE_FORK_SUBAGENT: this.opts.fork?.() ? "1" : "0",
          ...(this.bashPinned ? { CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: "1" } : {}),
        },
        canUseTool: (tool, input, o) => owner.run.canUseTool(tool, input, o),
        // Allow and retry (GH-711): the one-shot approval of a call auto mode denied; returns {} for every other call.
        hooks: {
          PreToolUse: [{ hooks: [(input) => owner.run.preToolUse(input)] }],
          // Assistant notes (assistant/notes.ts): added to the model's context at each prompt, not recorded in the user's message.
          ...(promptContext && { UserPromptSubmit: [{ hooks: [async () => { const c = promptContext(); return c ? { hookSpecificOutput: { hookEventName: "UserPromptSubmit" as const, additionalContext: c } } : {}; }] }] }),
        },
        mcpServers: this.opts.mcpServers?.(this.id),
        ...(agent && { agent }),
        // E2E harness only: a fake CLI (packages/e2e/support/fake-claude-cli.mjs) for what the real one does only sometimes, e.g. a prompt suggestion.
        ...(process.env.CLAUDE_UI_E2E_CLAUDE_CLI && { pathToClaudeCodeExecutable: process.env.CLAUDE_UI_E2E_CLAUDE_CLI }),
        // The CLI runs under the holder and outlives a daemon restart; a reattach connects to the CLI already running.
        ...(this.opts.holder && { spawnClaudeCodeProcess: this.opts.holder.spawner(this.id, attach, (state) => state === "idle" && this.session.currentState() === "running" && this.session.setState("idle")) }),
      },
    }));
    if (plan) this.trackers.set(q, plan);
    this.resumeAt = undefined;
    // The first query creates the transcript: saved now, defaults too. A restore without an entry reads the transcript, whose
    // replies record the effort they ran with (the model's default, e.g. medium), not "default".
    if (!this.started) this.settingsChanged([]);
    this.started = true;
    this.driving = this.drive(q);
    this.opts.onLiveChange?.(this.id);
    // Later changes arrive as system/commands_changed through drive().
    q.supportedCommands().then(
      (list) => this.adapter.commands(list).forEach((p) => this.session.emit(p)),
      (err) => console.error(`session ${this.id}: supportedCommands failed:`, err),
    );
    return q;
  }

  /**
   * Ends the query for good and resolves once its message loop ended (the CLI process exited). The CLI writes
   * session metadata to the transcript on exit, so a transcript delete must wait for this.
   */
  async close() {
    this.bashRun?.kill();
    for (const b of this.bashShells.values()) ((b.cleared = true), b.run.kill());
    this.stopInlineSilently("closed");
    for (const stop of [...this.inlineRuns.values()]) stop();
    clearTimeout(this.externalQuiet);
    clearTimeout(this.staleTimer);
    this.generation++;
    this.query?.close();
    this.query = undefined;
    this.dropApprovals();
    // ponytail: 5 s cap in case the CLI hangs on exit; a later write then leaves a metadata-only transcript stub.
    await Promise.race([this.driving, new Promise((r) => setTimeout(r, 5000).unref())]);
  }

  /**
   * What the CLI sent: all messages and when the last came (a long tool call still sends a heartbeat every 30 s), and `progress`,
   * the messages that show the turn runs (not the echo of the prompt, which the CLI sends once it took it).
   */
  activity() {
    return { received: this.received, at: this.receivedAt, progress: this.progress };
  }

  /** The running query, for control requests of the config dialogs; none before the first prompt or after it ended. */
  liveQuery(): Query | undefined {
    return this.session.isLive() ? this.query : undefined;
  }

  live() {
    return !!this.liveQuery();
  }

  /** Plugins dialog: `reloadPlugins()` on the running query (none: undefined); the new command list becomes the commands part. */
  async reloadPlugins(): Promise<number | undefined> {
    const q = this.liveQuery();
    if (!q) return undefined;
    // As the VS Code extension 2.1.283 does: get_settings first makes the CLI re-read the settings files a plugin write just
    // changed; without it the reload can miss a plugin installed a moment ago (seen with CLI 2.1.285). `getSettings` is in
    // sdk.mjs 0.3.347 but not in sdk.d.ts.
    await (q as Query & { getSettings(): Promise<unknown> }).getSettings();
    const r = await q.reloadPlugins();
    this.adapter.commands(r.commands).forEach((p) => this.session.emit(p));
    return r.error_count;
  }

  /** Plugins dialog "Restart": drops the running query; the next prompt resumes the transcript in a new CLI (same model, mode, effort). Refused while background work runs (GH-146). */
  restartQuery() {
    if (!this.session.isLive()) throw new Error(`session ${this.id} is not live (${this.session.currentState()})`);
    if (this.session.currentState() !== "idle") throw new Error("session is running: interrupt the turn first");
    // Not releaseQuery's whole check: a transcript sync runs after every turn end, and an external turn or a moved shell command survives the drop.
    if (this.tasks.size || this.cliTurn || this.bashRun) throw new BackgroundRunningError();
    if (this.busy()) throw new Error("session is busy: try again when its current step ends");
    this.dropQuery();
  }

  /** The CLI must be replaced (login, account or read-only change): at the end of the running turn or background work. */
  staleLogin = false;

  /** Idle close (docs/spec.md "Idle close"): drops the live query when nothing runs or waits; the next prompt resumes. False when busy or no query. */
  releaseQuery() {
    if (!this.query || !this.session.isLive() || this.busy() || this.externalTurn || this.bashRun || this.bashShells.size || this.syncing) return false;
    this.dropQuery();
    return true;
  }

  /** A terminal CLI turn runs in this session: a prompt now would fork the transcript (docs/spec.md "Terminal CLI and web app on one session"). */
  externalTurnRunning() {
    return this.externalTurn;
  }

  /** A /clear heir before its first prompt. */
  untitled() {
    return this.cleared;
  }

  bashRunning() {
    return !!this.bashRun;
  }

  /**
   * Bash mode: runs `command` in the cwd and logs a `bash` part, then appends the CLI's two records to the transcript with
   * shouldQuery: false (no turn; Claude sees them with the next prompt).
   */
  bash(command: string) {
    if (!this.session.isLive()) throw new Error(`session ${this.id} is not live (${this.session.currentState()})`);
    if (this.session.currentState() !== "idle" || this.session.pendingCount() || this.rewinding || this.cliTurn || this.externalTurn) throw new Error("session is busy: wait for the turn to end");
    if (this.bashRun) throw new Error("a shell command is already running");
    const id = randomUUID();
    const outId = randomUUID();
    const generation = this.generation;
    let bg = false;
    const part = (p: Partial<Extract<Part, { type: "bash" }>>) => this.session.emit({ type: "bash", id, command, stdout: "", stderr: "", status: "running", ...(bg && { shell: "background" as const }), ...p });
    part({});
    let last = 0;
    let shown = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latest: [string, string] = ["", ""];
    const flush = () => {
      timer = undefined;
      last = Date.now();
      const key = latest.join("\0");
      if (key === shown) return;
      shown = key;
      part({ stdout: latest[0], stderr: latest[1] });
    };
    const raw = (this.opts.runBash ?? runBash)(command, this.cwd, (stdout, stderr) => {
      latest = [stdout, stderr];
      // At most every 500 ms, with a trailing update for the last output.
      if (!timer) timer = setTimeout(flush, Math.max(0, 500 - (Date.now() - last)));
    });
    const run = (this.bashRun = {
      ...raw,
      done: raw.done,
      id,
      // Run in background (GH-485): the command runs on without the session; the CLI's two records go in at once.
      toBackground: () => {
        raw.background();
        bg = true;
        this.bashRun = undefined;
        this.bashShells.set(id, { run: raw, since: Date.now() });
        clearTimeout(timer);
        flush();
        part({ stdout: latest[0], stderr: latest[1] });
        this.appendBashRecords([id, outId], [`<bash-input>${command}</bash-input>`, `<bash-stdout>Command was manually backgrounded by user with ID: ${id}. You will be notified with its output when it ends.</bash-stdout><bash-stderr></bash-stderr>`]);
      },
    });
    void run.done.then((r) => {
      clearTimeout(timer);
      const shell = this.bashShells.get(id);
      if (bg) this.bashShells.delete(id);
      else this.bashRun = undefined;
      part({ stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode, status: r.stopped ? "stopped" : r.exitCode ? "error" : "done" });
      // A moved command outlives a dropped query (sync, rewind); close() and /clear mark it `cleared`.
      if (!this.session.isLive() || (!bg && generation !== this.generation)) return;
      if (bg) return shell?.cleared ? undefined : this.bashEnded(id, command, r);
      this.appendBashRecords([id, outId], bashRecords(command, r.stdout, r.stderr, r.exitCode));
      this.flushNotices();
    });
  }

  /** Appends Bash mode records as own user messages; no turn (`shouldQuery: false`). The next prompt forks after the last one. */
  private appendBashRecords(uuids: `${string}-${string}-${string}-${string}-${string}`[], contents: string[]) {
    for (const u of uuids) {
      this.known.add(u);
      this.own.add(u);
      this.timeline.push(u);
    }
    // The next prompt's rewind fork point is after the records, else rewinding it would drop them from Claude's view.
    this.lastAssistant = uuids.at(-1);
    if (!this.query) this.start(false);
    contents.forEach((content, i) => this.input.push({ type: "user", uuid: uuids[i], shouldQuery: false, message: { role: "user", content }, parent_tool_use_id: null }));
  }

  /**
   * End notice of a `!` command moved to the background (GH-485): the CLI's <task-notification> plus the output records. It starts
   * a turn like the CLI does; a killed one waits for the next message. While a turn (or a bash mode command) runs it waits for its end.
   */
  private bashEnded(id: string, command: string, r: BashResult) {
    const status = r.stopped ? "killed" : r.exitCode ? "failed" : "completed";
    const cmd = escapeBash(command);
    const summary = status === "killed" ? `Background command "${cmd}" was stopped` : status === "failed" ? `Background command "${cmd}" failed with exit code ${r.exitCode}` : `Background command "${cmd}" completed (exit code 0)`;
    const content = `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>\n${bashRecords(command, r.stdout, r.stderr, r.exitCode)[1]}`;
    this.notices.push({ turn: status !== "killed", content });
    this.flushNotices();
  }

  private flushNotices() {
    if (!this.notices.length || !this.session.takesQueued()) return;
    for (const { turn, content } of this.notices.splice(0)) {
      const uuid = randomUUID();
      this.known.add(uuid);
      this.own.add(uuid);
      this.timeline.push(uuid);
      // No reply follows a killed notice: it is the rewind fork point like the other records.
      if (!turn) this.lastAssistant = uuid;
      if (!this.query) this.start(turn);
      if (turn) this.session.setState("running");
      this.input.push({ type: "user", uuid, ...(!turn && { shouldQuery: false }), message: { role: "user", content }, parent_tool_use_id: null });
    }
  }

  /** `images`: data URLs already checked with imageBlock(). Returns the user_text part id. */
  prompt(text: string, images: string[] = []): string {
    if (!this.session.isLive()) throw new Error(`session ${this.id} is not live (${this.session.currentState()})`);
    if (this.bashRun) throw new Error("a shell command is running: stop it first");
    if (this.rewinding) throw new Error("session is rewinding");
    this.cleared = false;
    // A login or account change that could not replace the CLI at the end of a turn (a background shell kept it): now.
    if (this.staleLogin && this.session.currentState() === "idle" && this.session.releaseQuery()) {
      this.staleLogin = false;
      console.log(`session ${this.id}: CLI settings changed while busy, CLI closed`);
    }
    // Restore found background inline runs that ended with the daemon: the model learns before this prompt, without a turn of their own (GH-1075).
    for (const o of this.orphans.splice(0)) {
      const u = randomUUID();
      this.known.add(u);
      this.own.add(u);
      this.timeline.push(u);
      this.lastAssistant = u;
      this.input.push({ type: "user", uuid: u, shouldQuery: false, message: { role: "user", content: inlineNoticeText({ id: o.id, toolUseId: o.id, title: o.title, result: inlineOrphan(o.reason) }) }, parent_tool_use_id: null });
    }
    const uuid = randomUUID();
    this.known.add(uuid);
    this.own.add(uuid);
    this.timeline.push(uuid);
    this.checkpoints.set(uuid, this.lastAssistant);
    this.session.emit({ type: "user_text", id: uuid, text, images, at: Date.now() });
    if (this.session.currentState() !== "idle" && (text.startsWith(PEER_MESSAGE) || text.startsWith(PEER_LINK))) this.peerSteered.add(uuid);
    this.session.setState(this.session.pendingCount() ? "needs_input" : "running");
    if (!this.query) this.start();
    const content = images.length
      ? [...(text ? [{ type: "text" as const, text }] : []), ...images.map((i) => imageBlock(i)!)]
      : text;
    this.input.push({ type: "user", uuid, message: { role: "user", content }, parent_tool_use_id: null });
    return uuid;
  }

  /** Switches the live query's model; "default" resets to the SDK default. A restored session not yet resumed resumes with it. */
  async setModel(model: string) {
    if (!this.session.isLive()) throw new Error(`session ${this.id} is not live (${this.session.currentState()})`);
    await this.query?.setModel(model);
    this.model = model;
    this.session.emit({ type: "session_model", id: "session_model", model });
    // Auto needs a model that supports it: back to ask, as the web toast says.
    try {
      if (this.permissionMode === "auto" && !this.opts.supportsAuto?.(model, this.cwd)) {
        await this.query?.setPermissionMode("default");
        this.setMode("default");
      }
    } finally {
      this.settingsChanged(["model"]);
    }
    // The window size can differ per model.
    void this.refreshUsage();
  }

  /** Applies from the next turn on; before the query runs it becomes the start option. */
  async setPermissionMode(mode: PermissionMode) {
    if (!this.session.isLive()) throw new Error(`session ${this.id} is not live (${this.session.currentState()})`);
    if (!this.session.info().permissionModes.includes(mode)) throw new Error(`permission mode ${mode} is not enabled`);
    await this.query?.setPermissionMode(mode as Exclude<PermissionMode, "config">); // refused above unless offered
    // The user's pick is saved even when unchanged here: another daemon may have saved a different mode meanwhile.
    if (mode === this.permissionMode) this.settingsChanged(["permissionMode"]);
    else this.setMode(mode);
  }

  /** Claude runs a fork run through its own Agent tool; the daemon `fork` tool is offered to OpenCode sessions only. */
  forkRun(): Promise<ForkResult> {
    return Promise.reject(new ToolError(CLAUDE_FORKS_ITSELF));
  }

  /** Claude has no agents: the table's gap (`CLAUDE_SUPPORT.agents`). */
  setAgent = async (_agent: string): Promise<void> => gap(CLAUDE_SUPPORT, "agents");
  refreshAgents = async (): Promise<void> => gap(CLAUDE_SUPPORT, "agents");

  /** Claude runs no local command (its `prompt()` always returns an id), so there is never a draft. */
  localDraft = (): Promise<undefined> => Promise.resolve(undefined);

  /** Applies from the next turn on; "default" goes back to the model's default effort. */
  async setEffort(effort: Effort) {
    if (!this.session.isLive()) throw new Error(`session ${this.id} is not live (${this.session.currentState()})`);
    await this.query?.applyFlagSettings({ effortLevel: effort === "default" ? null : effort });
    this.effort = effort;
    this.session.emit({ type: "session_effort", id: "session_effort", effort });
    this.settingsChanged(["effort"]);
  }

  private setMode(mode: PermissionMode) {
    if (mode === this.permissionMode) return;
    this.permissionMode = mode;
    this.session.emit({ type: "session_permission_mode", id: "session_permission_mode", mode });
    this.settingsChanged(["permissionMode"]);
  }

  private settingsChanged(fields: (keyof SessionSettings)[]) {
    this.opts.onSettings?.({ model: this.model, permissionMode: this.permissionMode, effort: this.effort }, this.id, fields);
  }

  /**
   * Claude Code's Esc: denies pending permission requests and cancels pending questions, then `interrupt()`. The CLI
   * ends the turn with a turn_interrupted marker and an aborted result, which returns the session to idle; the query stays live.
   */
  async interrupt() {
    if (this.bashRun) return this.bashRun.kill();
    if (this.session.currentState() === "idle" && (this.tasks.size || this.cliTurn)) return this.resetWorking();
    this.dropApprovals();
    if (!this.query || (this.session.currentState() !== "running" && this.session.currentState() !== "needs_input")) return;
    if (this.peerSteered.size) await this.withdrawPeerMessages();
    this.session.interruptPending();
    await this.query?.interrupt();
    // Stop on a turn whose end the session missed (GH-239): an idle CLI sends no result for the interrupt.
    setTimeout(() => void this.checkStale(true), INTERRUPT_GRACE_MS).unref();
  }

  /**
   * Peer messages that wait in the CLI's queue would start a turn of their own after the Stop (docs/spec.md "Peer links").
   * Taken back before the interrupt: after it the CLI takes the next queued message at once. One the model has read stays.
   */
  private async withdrawPeerMessages() {
    const query = this.query as (Query & { cancelAsyncMessage?: (uuid: string) => Promise<boolean> }) | undefined;
    const uuids = [...this.peerSteered];
    this.peerSteered.clear();
    await Promise.all(
      uuids.map(async (uuid) => {
        if (!(await query?.cancelAsyncMessage?.(uuid).catch((e: Error) => void console.warn(`session ${this.id}: Peer message not withdrawn: ${e.message}`)))) return;
        // The transcript never gets it: a rewind or sync must not look for it.
        const at = this.timeline.lastIndexOf(uuid);
        if (at >= 0) this.timeline.splice(at, 1);
        this.checkpoints.delete(uuid);
      }),
    );
  }

  /**
   * Stop on an idle session that still counts background work (GH-239): the web shows it running. Tasks the CLI's last level
   * does not name are dropped (a missed task_notification, a foreground run, a CLI without levels) and the wait for the CLI's
   * own turn ends; a background run the level names keeps it working (its own Stop agent stops it).
   */
  private resetWorking() {
    for (const [call, task] of this.tasks) if (!this.backgroundLevel.has(task)) this.tasks.delete(call);
    this.cliTurn = false;
    clearTimeout(this.cliTurnTimer);
    this.session.setState("idle");
  }

  /** Additional working directories of a query: upload folder, session grants, and (worker only) the shared scratch folders. The inline task (GH-792) gets the same list. */
  private workingDirs(up: string | undefined): string[] {
    // A worker's scratch folder is a link to the main checkout (shared-dirs.ts): a write through it resolves outside the cwd,
    // which the CLI asks about even in auto mode. As a working directory it needs no prompt.
    const shared = this.bashPinned ? sharedDirs(this.cwd) : [];
    return [...new Set([...(up ? [up] : []), ...sessionDirs(this.grants), ...shared])];
  }

  /**
   * Drops the queued notices and marks every running background inline run silent (close or /clear: its end sends no notice). A later restore finds
   * these calls without a notice, so the real cause is recorded for each (the dropped notices' too) under this session's id.
   */
  private stopInlineSilently(reason: InlineStopReason) {
    const dir = this.opts.subagentsDir?.(this.id, this.cwd);
    const ids = [...this.bgInline.keys()];
    for (const n of this.notices) {
      const id = inlineNotice(n.content)?.toolUseId;
      if (id) ids.push(id);
    }
    this.notices = [];
    for (const b of this.bgInline.values()) b.silent = true;
    if (dir) for (const id of ids) markInlineStopped(dir, id, reason);
  }

  /** Background inline runs (GH-1075): the run's end is delivered as a notice. */
  readonly inlineBackground = true;

  /** Inline task (GH-734): a minimized query on a small model; its steps are child parts of the running `inline_task` call. */
  inlineTask = (spec: InlineSpec, hooks: InlineHooks): Promise<InlineResult> => {
    const id = hooks.toolUseId;
    const failed = (e: unknown, t0: number): InlineResult => ({ status: "error", error: (e as Error).message || String(e), text: "", model: spec.model ?? hooks.settings?.model ?? "haiku", turns: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, filesChanged: [], durationMs: Date.now() - t0 });
    const t0 = Date.now();
    if (!hooks.background) {
      if (!id || !hooks.moved) return this.runInline(spec, hooks);
      // Foreground (GH-1075 slice 5): it can move to the background (the card's button, or the time limit): then it is a background run.
      const entry: BgInline = { title: spec.title, startedAt: t0, model: spec.model ?? hooks.settings?.model ?? "haiku" };
      let moved = false;
      let over = false;
      const move = () => {
        // `inlineRuns` ends with the query, before the stored steps and the git state are read: past that the result is on its way.
        if (moved || over || !this.inlineRuns.has(id)) return false;
        moved = true;
        this.fgInline.delete(id);
        this.bgInline.set(id, entry);
        hooks.moved!();
        return true;
      };
      this.fgInline.set(id, move);
      const end = () => ((over = true), this.fgInline.delete(id));
      return this.runInline(spec, { ...hooks, progress: (p) => (entry.progress = p) }, () => (move() || moved ? INLINE_BACKGROUND_TIMEOUT_MS - INLINE_TIMEOUT_MS : undefined)).then(
        (r) => (end(), moved && this.inlineEnded(id, entry, r), r),
        (e: unknown) => {
          end();
          if (!moved) throw e;
          const r = failed(e, t0);
          this.inlineEnded(id, entry, r);
          return r;
        },
      );
    }
    // Background (GH-1075): the call already returned its placeholder; the end updates the card and sends the notice.
    if (!id) return Promise.reject(new ToolError("A background inline task needs its call id."));
    const entry: BgInline = { title: spec.title, startedAt: t0, model: spec.model ?? hooks.settings?.model ?? "haiku" };
    this.bgInline.set(id, entry);
    return this.runInline(spec, { ...hooks, progress: (p) => (entry.progress = p) })
      .catch((e: unknown): InlineResult => ({ status: "error", error: (e as Error).message || String(e), text: "", model: spec.model ?? hooks.settings?.model ?? "haiku", turns: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, filesChanged: [], durationMs: Date.now() - t0 }))
      .then((r) => (this.inlineEnded(id, entry, r), r));
  };

  /** A background inline run ended (GH-1075): the card gets the final result at once; the notice waits for the turn (gate) unless close or /clear stopped it. */
  private inlineEnded(id: string, entry: BgInline, r: InlineResult) {
    // A stop that came while the run was finishing: the run ended `done` (or failed) after it, but the user or model asked for a stop.
    if (entry.stopRequested && r.status !== "stopped" && r.status !== "limit") r = { ...r, status: "stopped" };
    this.bgInline.delete(id);
    // The live notice echo is skipped, so the adapter never sees the end: it forgets the call here.
    this.adapter.forgetInline(id);
    const output = JSON.stringify({ ...r, background: true });
    this.endedInline.set(id, { output, title: entry.title, result: r, steps: entry.progress?.steps ?? r.steps ?? [], at: Date.now() });
    while (this.endedInline.size > INLINE_ENDED_KEEP) this.endedInline.delete(this.endedInline.keys().next().value!);
    this.session.emit({ type: "tool_result", id: `${id}:result`, toolUseId: id, output, isError: false });
    if (entry.silent || !this.session.isLive()) return;
    this.notices.push({ turn: r.status !== "stopped", content: inlineNoticeText({ id, toolUseId: id, title: entry.title, result: r }) });
    this.flushNotices();
    // Nothing started a turn: clients drop `working`.
    if (this.session.currentState() === "idle") this.session.setState("idle");
  }

  private runInline(spec: InlineSpec, hooks: InlineHooks, onTimeLimit?: () => number | undefined): Promise<InlineResult> {
    // The Settings model applies when the spec names none.
    const model = spec.model ?? hooks.settings?.model;
    return runInlineClaude(
      {
        query: (p) => (this.opts.query ?? sdkQuery)(p as never),
        parent: () => {
          const dirs = this.workingDirs(this.opts.uploadDir?.(this.id));
          const rules = sessionRules(this.grants);
          const disallowed = this.opts.disallowedTools?.(this.id);
          return {
            cwd: this.cwd,
            ...(disallowed?.length && { disallowedTools: disallowed }),
            permissionMode: this.permissionMode as Exclude<PermissionMode, "config">,
            allowBypass: !!this.opts.allowBypass,
            ...(dirs.length && { additionalDirectories: dirs }),
            ...(rules.length && { allowedTools: rules }),
          };
        },
        parentQuery: () => this.liveQuery(),
        supportsAuto: (m) => !!this.opts.supportsAuto?.(m, this.cwd),
        defaultModel: () => "haiku", // server.ts fills spec.model from Settings.inlineTask.model
        emit: (p) => this.session.emit(p),
        // Read at each ask: a foreground run moved to the background asks as one.
        // A getter: an ask open at the move answers as a background run's too (the parent's Stop must not stop the moved run).
        canUseTool: (tool, input, o, bridge) => {
          const id = hooks.toolUseId;
          return this.askPermission(tool, input, o, Object.defineProperty({ ...bridge }, "background", { enumerable: true, get: () => (id && this.bgInline.has(id) ? spec.title : undefined) }));
        },
        gitDirty,
        env: () => this.cliEnv(),
        runs: this.inlineRuns,
        transcript: (toolUseId, title) => {
          const dir = this.opts.subagentsDir?.(this.id, this.cwd);
          return dir ? openInlineTranscript({ dir, sessionId: this.id, cwd: this.cwd, toolUseId, description: title }) : undefined;
        },
        ...(hooks.background && { limits: { timeoutMs: INLINE_BACKGROUND_TIMEOUT_MS } }),
        ...(onTimeLimit && { onTimeLimit }),
      },
      model ? { ...spec, model } : spec,
      hooks,
    );
  }

  /** `inline_task_output` (GH-1075): the progress of a running background run, or the result of one that ended less than an hour ago (the last 20). */
  inlineOutput(id: string): InlineTaskOutput | undefined {
    const b = this.bgInline.get(id);
    if (b) {
      const p = b.progress;
      return { status: "running", title: b.title, model: p?.model ?? b.model, turns: p?.turns ?? 0, tokens: p?.tokens ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, durationMs: Date.now() - b.startedAt, steps: p?.steps ?? [] };
    }
    const e = this.endedInline.get(id);
    if (!e) return undefined;
    if (Date.now() - e.at > INLINE_ENDED_KEEP_MS) return this.endedInline.delete(id), undefined;
    const r = e.result;
    return { status: r.status, title: e.title, model: r.model, turns: r.turns, tokens: r.tokens, durationMs: r.durationMs, steps: e.steps, result: r };
  }

  /** `inline_task_stop` (GH-1075): stops a running background run; its stopped notice is appended without a turn. An ended one reports its status. */
  inlineStop(id: string): { status: string; ended?: true } | undefined {
    const b = this.bgInline.get(id);
    if (b) {
      b.stopRequested = true;
      this.inlineRuns.get(id)?.();
      return { status: "stopped" };
    }
    const e = this.inlineOutput(id);
    return e && { status: e.status, ended: true };
  }

  /**
   * Stops the task of call `callId`: a subagent run (Stop agent; the parent turn goes on with the run's error result) or a
   * background shell (Kill, GH-442). False when no task of that call runs in the live query.
   */
  async stopSubagent(callId: string): Promise<boolean> {
    const inline = this.inlineRuns.get(callId);
    if (inline) {
      const b = this.bgInline.get(callId);
      if (b) b.stopRequested = true;
      return inline(), true;
    }
    // A background run that is finishing (its abort is gone, the result is being collected): the stop still counts.
    const finishing = this.bgInline.get(callId);
    if (finishing) return (finishing.stopRequested = true), true;
    const task = this.tasks.get(callId);
    if (!task || !this.query) return false;
    await this.query.stopTask(task);
    return true;
  }

  /** Run in background (GH-440; GH-1075: also a foreground inline task): `backgroundTasks()` of the Bash call `toolUseId`, or the running bash mode command with that part id (GH-485). False without a live query or when the CLI runs no foreground task of that call. */
  async backgroundShell(toolUseId: string): Promise<boolean> {
    const inline = this.fgInline.get(toolUseId);
    if (inline) return inline();
    if (this.bashRun?.id === toolUseId) return this.bashRun.toBackground(), true;
    return this.query ? this.query.backgroundTasks(toolUseId) : false;
  }

  /** Kill (GH-442): a bash mode command moved to the background (GH-485), else the task of call `id` (Stop agent's way). */
  async stopShell(id: string): Promise<boolean> {
    const b = this.bashShells.get(id);
    if (b) return b.run.kill(), true;
    return this.stopSubagent(id);
  }

  /** Shells list (GH-442): the tail of background Bash call `toolUseId`'s output file; undefined when none is known, it lies outside the CLI's task folder, or it is gone. */
  async shellOutput(toolUseId: string) {
    const file = this.adapter.outputFile(toolUseId);
    return file ? readTail(file, [this.id, ...this.taskSessions].flatMap((id) => taskDirs(this.cwd, id))) : undefined;
  }

  /** Dry run of a code rewind to before this prompt. */
  async previewRewind(userMessageId: string): Promise<RewindPreview> {
    const r = await this.control(userMessageId).rewindFiles(userMessageId, { dryRun: true });
    // canRewind false: no file checkpoint for this message, so nothing to restore.
    const files = r.canRewind ? (r.filesChanged ?? []) : [];
    return {
      filesChanged: files,
      insertions: files.length ? (r.insertions ?? 0) : 0,
      deletions: files.length ? (r.deletions ?? 0) : 0,
      conversation: this.checkpoints.get(userMessageId) !== undefined,
    };
  }

  /** Claude Code `/rewind` to before this prompt: files via `rewindFiles()`, conversation via `resumeSessionAt` on the next prompt. */
  async rewind(userMessageId: string, mode: RewindMode) {
    // A background inline run writes files and reports into this conversation: a rewind under it would restore files it then changes, or cut the call its notice names.
    // The user stops it first (Stop on its card). Claude Code keeps background shells running through a rewind, but its shells report nothing into a cut conversation.
    if (this.bgInline.size) throw new Error("A background inline task is running: stop it first (Stop on its card), then rewind.");
    const q = this.control(userMessageId);
    const forkAt = this.checkpoints.get(userMessageId);
    if (mode !== "code" && forkAt === undefined) throw new Error("cannot rewind the conversation to before the first prompt");
    if (mode !== "conversation") {
      this.rewinding = true;
      try {
        const r = await q.rewindFiles(userMessageId);
        if (!r.canRewind) throw new Error(r.error ?? "cannot rewind files");
      } finally {
        this.rewinding = false;
      }
    }
    if (mode === "code") {
      // A notice that came during the rewind waits for nothing else: no turn follows it.
      this.flushNotices();
      return;
    }
    // The running CLI holds the full conversation: drop it; the next prompt resumes the transcript truncated at forkAt.
    // resumeDropsTurn is not passed: it refuses any discarded range longer than one turn (verified with SDK 0.3.285).
    this.dropQuery();
    this.resumeAt = this.lastAssistant = forkAt;
    this.cut(userMessageId);
    // The window now holds the conversation up to forkAt only.
    void this.refreshUsage();
  }

  /** Closes the live query for good; the next prompt starts a fresh one that resumes the transcript. */
  private dropQuery() {
    const hadTasks = this.tasks.size > 0;
    const hadQuery = !!this.query;
    this.generation++;
    this.query?.close();
    this.query = undefined;
    this.dropApprovals();
    // The next query is granted this session's own folder (a /clear heir read its parent's until now).
    this.session.uploadOwner = this.id;
    // The old drive loop's finally skips this (newer generation): a background run of the closed query stops with it.
    this.tasks.clear();
    for (const part of this.adapter.endCalls()) this.session.emit(part);
    this.input = new InputQueue();
    if (hadTasks) this.session.setState(this.session.currentState()); // clients drop `working`
    // Nothing to drop (a transcript sync, Plugins Restart of a session without a CLI): `live` did not change.
    if (hadQuery) this.opts.onLiveChange?.(this.id);
  }

  /** Drops this prompt and everything after it from the timeline (a `rewind` event). */
  private cut(userMessageId: string) {
    let drop = false;
    for (const id of [...this.checkpoints.keys()]) if ((drop ||= id === userMessageId)) this.checkpoints.delete(id);
    const at = this.timeline.indexOf(userMessageId);
    if (at >= 0) this.timeline.length = at;
    this.session.emit({ type: "rewind", id: randomUUID(), userMessageId });
  }

  /** Logs transcript messages (main chain, then subagent runs) through the transcript adapter (restore: the live one). */
  private logTranscript(messages: SessionMessage[], adapter = this.transcript) {
    for (const m of messages) {
      this.known.add(m.uuid);
      if (!m.parent_tool_use_id) this.timeline.push(m.uuid);
      for (const part of adapter.convert(m as SDKMessage)) {
        // A subagent run's prompt is no checkpoint.
        if (part.type === "user_text" && !part.parentId) this.checkpoints.set(part.id, this.lastAssistant);
        this.session.emit(part);
      }
      if (m.type === "assistant" && !m.parent_tool_use_id) this.lastAssistant = m.uuid;
      // Bash mode's output record: the fork point of the next prompt (restore, sync).
      const c = (m.message as { content?: unknown } | undefined)?.content;
      if (m.type === "user" && !m.parent_tool_use_id && typeof c === "string" && c.startsWith("<bash-stdout>")) this.lastAssistant = m.uuid;
    }
  }

  /**
   * A turn runs (also one the CLI starts by itself on a task notification), input is pending or a background task (subagent
   * run, background shell) of the own query runs: an update restart waits for it (docs/spec.md "Updates").
   */
  working() {
    return this.session.currentState() === "running" || this.session.currentState() === "needs_input" || this.session.pendingCount() > 0 || this.tasks.size > 0 || this.cliTurn || !!this.bashRun || this.bgInline.size > 0 || [...this.bashShells.values()].some((b) => Date.now() - b.since < BASH_BACKGROUND_WAIT_MS);
  }

  /**
   * An update restart waits for this session: `working()`, except a turn, a pending prompt or a background task of the CLI itself while the
   * holder keeps that CLI (it runs on and the next daemon reattaches). Work of the daemon itself (a shell command, an inline run), a terminal
   * CLI's turn and a CLI that is no holder child still end with the daemon, so they wait.
   */
  restartWaits() {
    if (!this.working()) return false;
    if (!this.opts.holder?.isHeld(this.id)) return true;
    return this.cliTurn || !!this.bashRun || this.inlineRuns.size > 0 || this.bgInline.size > 0 || [...this.bashShells.values()].some((b) => Date.now() - b.since < BASH_BACKGROUND_WAIT_MS);
  }

  /** A turn, a decision or a rewind is under way, or a subagent run of the own query still runs: a sync now would cut into it. */
  private busy() {
    return this.compactingInPlace || this.session.currentState() !== "idle" || this.session.pendingCount() > 0 || this.rewinding || this.tasks.size > 0 || this.cliTurn;
  }

  /**
   * Appends external turns (docs/spec.md "Terminal CLI and web app on one session"): transcript messages after the last
   * one the session knows. When the timeline's last message left the main chain (a terminal CLI rewind), a `rewind` event
   * first cuts the timeline back to the common message. Found any: the live query, which misses them, is dropped. A busy
   * session syncs at the end of its turn; calls during a sync run it once more after it.
   */
  sync(): Promise<void> {
    this.syncAgain = !!this.syncing;
    return (this.syncing ??= (async () => {
      do {
        this.syncAgain = false;
        await this.syncOnce();
      } while (this.syncAgain);
    })().finally(() => (this.syncing = undefined)));
  }

  private async syncOnce() {
    if (!this.started || !this.opts.readTranscript || !this.session.isLive()) return;
    if (this.busy()) return void (this.syncDeferred = true);
    let t: Transcript;
    try {
      t = await this.opts.readTranscript(this.id, this.cwd);
    } catch (err) {
      return void console.error(`session ${this.id}: reading the transcript failed:`, err);
    }
    if (!this.session.isLive()) return;
    if (this.busy()) return void (this.syncDeferred = true);
    const chain = t.main.filter((m) => !m.parent_tool_use_id);
    // The own CLI's notice of its own background call that it only logs (queueTranscriptOnly, e.g. a run that handed its
    // report back in a message): no stream message, no turn. Own: no external turn, the live query stays.
    // Also the own CLI's artifact-auto-react notice after an interrupt (GH-513): it names no call. A terminal CLI's call-less notices (Monitor, orphan shells) stay external.
    // A hand-back notice (SendMessage) has no <tool-use-id>: its <task-id> maps to the launching call.
    const ownNotice = (m: SessionMessage) => {
      const task = noticeTask(m);
      return this.ownCalls.has(noticeCall(m) ?? (task ? this.adapter.taskCall(task) : undefined) ?? "");
    };
    const notices = chain.filter((m) => !this.known.has(m.uuid) && (ownNotice(m) || /<task-type>artifact-auto-react<\/task-type>/.test(noticeText(m))));
    for (const m of notices) this.own.add(m.uuid);
    this.logTranscript(notices, this.adapter);
    const tail = this.timeline.at(-1);
    // A daemon-run message not in the transcript (yet): the timeline forked from the transcript at the last message both have.
    const forked = tail !== undefined && !chain.some((m) => m.uuid === tail);
    const timeline = new Set(this.timeline);
    const from = forked ? lastIndex(chain, (m) => timeline.has(m.uuid)) : lastIndex(chain, (m) => this.known.has(m.uuid));
    const fresh = chain.slice(from + 1).filter((m) => !this.known.has(m.uuid));
    // A run of an external Agent call; the own query's runs stream to the session (their first prompt does not).
    const runs = t.runs
      .map((run) => (run.some((m) => m.parent_tool_use_id && this.ownCalls.has(m.parent_tool_use_id)) ? [] : run.slice(lastIndex(run, (m) => this.known.has(m.uuid)) + 1).filter((m) => !this.known.has(m.uuid))))
      .filter((run) => run.length);
    // A compaction (terminal CLI /compact or auto-compact) puts its summary before the preserved messages the session knows.
    const summaries = chain.slice(0, from + 1).filter((m) => (m as { isCompactSummary?: boolean }).isCompactSummary && !this.known.has(m.uuid));
    // External messages that open or continue a turn: a CLI turn runs. A read without new ones (a prompt's sync) only ends it.
    const last = chain.at(-1);
    const open = !!last && !this.own.has(last.uuid) && turnOpen(last);
    if (!open || fresh.length || runs.length) this.setExternalTurn(open);
    // Nothing new: e.g. the transcript lags behind the own query's last messages.
    if (!fresh.length && !runs.length && !summaries.length) return;
    if (forked && from >= 0) {
      const common = this.timeline.lastIndexOf(chain[from]!.uuid);
      const prompt = this.timeline.slice(common + 1).find((u) => this.checkpoints.has(u));
      if (prompt) this.cut(prompt);
      this.timeline.length = common + 1;
    }
    if (this.query) console.log(`session ${this.id}: transcript has messages the CLI did not send (external turn), CLI closed`);
    this.dropQuery();
    this.resumeAt = undefined;
    this.lastAssistant = chain[lastIndex(chain.slice(0, from + 1), (m) => m.type === "assistant")]?.uuid;
    // Chain order, as a restore shows it: the divider before the messages after it.
    this.logTranscript([...summaries, ...interleaveRuns(fresh, runs)]);
    void this.refreshUsage();
  }

  /** The session takes a queued message as a new turn now: idle and nothing else going on. A background task alone does not count as busy. A quick compact in place holds the queue. */
  takesQueued() {
    return this.session.isLive() && this.session.currentState() === "idle" && !this.session.pendingCount() && !this.rewinding && !this.bashRun && !this.externalTurn && !this.cliTurn && !this.compactingInPlace;
  }

  /** A quick compact in place runs (`compactInPlace`): prompts wait in the queue. */
  private compactingInPlace = false;

  quickCompacting() {
    return this.compactingInPlace;
  }

  /** Quick compact in place needs a stopped CLI: a turn, a background task (it ends with the CLI) or a second compact refuses it. */
  compactBlock(): string | undefined {
    if (this.compactingInPlace) return "Quick compact running";
    return this.idleBlock();
  }

  private idleBlock(): string | undefined {
    if (this.session.currentState() !== "idle" || this.session.pendingCount() || this.rewinding || this.externalTurn || this.bashRun) return "Turn running";
    if (this.working()) return "Background task running";
    return undefined;
  }

  /**
   * Quick compact in place (docs/spec.md "Quick compact"). The queue lock holds from the start: `prepare` (the catalogue builds the digest, up to minutes with a summary
   * model) runs locked, so prompts and orchestration notices sent meanwhile wait in the queue. Then the CLI is stopped, `plan.append` writes the compact into the transcript
   * (it throws to abort, nothing is written then) and the next prompt resumes the same session ID in a new CLI. `prepare` returns undefined when there is nothing to compact (false).
   */
  async compactInPlace(prepare: () => Promise<CompactPlan | undefined>): Promise<boolean> {
    const busy = (reason: string) => Object.assign(new Error(reason), { code: "quick_compact_busy" });
    // Another process with the session open refuses before the digest is built (up to minutes with a summary model), not after.
    const block = this.compactBlock() ?? this.heldBy(!this.driving);
    if (block) throw busy(block);
    this.setCompacting(true);
    try {
      const plan = await prepare();
      if (!plan) return false;
      // Locked since the start, so only a turn that was already on its way (a sync, a bash command) can show up.
      const late = this.idleBlock();
      if (late) throw busy(late);
      // The CLI writes its exit metadata first: rows appended before it exited would sit before them and the CLI could skip them.
      const exited = this.driving;
      this.dropQuery();
      const stopped = !exited || (await Promise.race([exited.then(() => true, () => true), sleep(CLI_EXIT_WAIT_MS).then(() => false)]));
      if (!stopped) throw busy("Claude Code did not stop in time; try again");
      // The own CLI's sessions file may outlive its stream end for a moment: only a holder still there after that refuses.
      const until = Date.now() + HOLDER_GONE_WAIT_MS;
      while (this.opts.cliHolders?.(this.id).length && Date.now() < until) await sleep(100);
      // A terminal CLI with the session open keeps writing on the old chain: its next turn would skip the compact.
      const held = this.heldBy(true);
      if (held) throw busy(held);
      const rows = await plan.append();
      this.known.add(rows.summary);
      this.known.add(rows.ack);
      this.timeline.push(rows.summary, rows.ack);
      this.lastAssistant = rows.ack;
      this.resumeAt = undefined;
      this.session.emit({ type: "compaction", id: rows.summary, trigger: "manual", summary: plan.digest });
      void this.refreshUsage();
      return true;
    } finally {
      this.setCompacting(false);
      // Queued prompts and worker notices start now: the state event kicks the queue.
      this.session.setState(this.session.currentState());
    }
  }

  /** The queue lock of a quick compact in place; the `quick_compact` part blocks the prompt box of every tab. */
  private setCompacting(on: boolean) {
    this.compactingInPlace = on;
    this.session.emit({ type: "quick_compact", id: "quick_compact", running: on });
  }

  /** Another Claude Code process has the session open: a terminal CLI, or (`anySdk`: this session runs no CLI of its own now) an SDK one of another daemon. */
  private heldBy(anySdk: boolean): string | undefined {
    const holders = this.opts.cliHolders?.(this.id) ?? [];
    if (holders.some((h) => !h.sdk)) return "Open in a terminal CLI";
    if (anySdk && holders.length) return "Open in another Claude Code process";
    return undefined;
  }

  private setExternalTurn(running: boolean) {
    clearTimeout(this.externalQuiet);
    // A CLI that died mid-turn leaves no end in the transcript; the quiet time ends the turn unless the CLI still reports it.
    if (running) this.externalQuiet = setTimeout(() => this.setExternalTurn(!!this.opts.cliTurnRunning?.(this.id)), EXTERNAL_TURN_QUIET_MS).unref();
    if (running === this.externalTurn) return;
    this.externalTurn = running;
    this.session.emit({ type: "external_turn", id: "external_turn", running });
    if (!running) this.flushNotices();
  }

  /** The query to send control requests to, started (resumed) without a prompt if none runs. */
  private control(userMessageId: string): Query {
    if (!this.session.isLive()) throw new Error(`session ${this.id} is not live (${this.session.currentState()})`);
    if (this.rewinding) throw new Error("session is rewinding");
    if (this.bashRun) throw new Error("a shell command is running: stop it first");
    if (this.session.currentState() !== "idle") throw new Error("session is running: interrupt the turn first");
    if (!this.checkpoints.has(userMessageId)) throw new Error(`unknown user message ${userMessageId}`);
    return this.query ?? this.start(false);
  }

  /**
   * The plan the approval request shows (display data `plan`; the Plan pane and the plan card use it for this call). The CLI fills `input.plan` from its plan
   * file when the call runs, so after an Edit of the same message ran: that wins. Without it (Claude Code 2.1.294 also asks with an empty input) the plan-file
   * fold (planOfCall), which may miss an Edit whose result has not streamed in yet. `input` stays what the CLI sent, as it is what goes back on Approve (a
   * changed plan input would make the CLI rewrite its plan file).
   */
  private planField(tool: string, toolUseId: string, input: unknown): { plan?: string } {
    if (tool !== "ExitPlanMode") return {};
    const own = (input as { plan?: unknown } | null)?.plan;
    const plan = typeof own === "string" && own ? own : this.session.planOf(toolUseId);
    return plan ? { plan } : {};
  }

  private async drive(q: Query) {
    // The session the query's messages belong to: a /clear hands the query to a new one.
    let s: ClaudeSession = this;
    let generation = this.generation;
    // After a conversation_reset the CLI writes a new transcript, named by the session_id of its next messages (not by
    // new_conversation_id; development-docs/GH-52/probe-clear.log, CLI 2.1.285).
    let reset: SDKConversationResetMessage | undefined;
    try {
      for await (const m of q) {
        if (generation !== s.generation) return;
        if (m.type === "conversation_reset") reset = m;
        else if (reset && m.session_id && m.session_id !== s.id) {
          s = s.handOver(m.session_id, reset.user_message_uuid);
          generation = s.generation;
          reset = undefined;
        }
        this.startSpan?.end();
        this.startSpan = undefined;
        s.receive(m, q);
      }
      if (generation === s.generation) s.session.setState("closed");
    } catch (err) {
      if (generation !== s.generation) return;
      console.error(`session ${s.id} failed:`, err);
      s.session.emit({ type: "raw", id: randomUUID(), message: { error: String(err) } });
      s.session.setState("error");
    } finally {
      this.startSpan?.end();
      this.startSpan = undefined;
      // Nothing waits for these answers any more, and no call of this query runs.
      s.session.cancelAll("Session ended");
      // A newer generation (conversation rewind) already ended them, and its query may run tasks of its own.
      if (generation === s.generation) {
        s.tasks.clear();
        s.dropApprovals();
        for (const part of s.adapter.endCalls()) s.session.emit(part);
      }
    }
  }

  /** Edit/Write call id -> file_path, until its result arrives. */
  private editCalls = new Map<string, string>();
  /** Reports the text an Edit or Write replaced (`tool_use_result.originalFile`, the data the adapter reads for the changes tab). */
  private trackEdits(m: SDKMessage) {
    if (m.type === "assistant") {
      for (const b of m.message.content) {
        if (b.type !== "tool_use" || (b.name !== "Edit" && b.name !== "Write")) continue;
        const path = (b.input as { file_path?: unknown }).file_path;
        if (typeof path === "string") this.editCalls.set(b.id, path);
      }
    } else if (m.type === "user" && !("isReplay" in m && m.isReplay) && Array.isArray(m.message.content)) {
      const original = (m.tool_use_result as { originalFile?: unknown } | undefined)?.originalFile;
      const results = m.message.content.filter((b) => b.type === "tool_result");
      for (const b of results) {
        const path = this.editCalls.get(b.tool_use_id);
        this.editCalls.delete(b.tool_use_id);
        // One tool_use_result per message: with several results it cannot be told which one it belongs to.
        if (path && results.length === 1 && !b.is_error && typeof original === "string") this.opts.onFileEdit?.(path, original);
      }
    }
  }

  /** One SDK message of this session's live query. */
  private receive(m: SDKMessage, q: Query) {
    // Reattach: a message the transcript already showed, replayed by the holder. Its bookkeeping runs (own message, own calls, edits: the CLI is
    // this session's), only its parts are not emitted again.
    const shown = !!this.fromTranscript && (m.type === "user" || m.type === "assistant") && !!m.uuid && this.fromTranscript.has(m.uuid) && !("isReplay" in m && m.isReplay);
    if (m.type === "result") this.fromTranscript = undefined;
    this.received++;
    this.receivedAt = Date.now();
    // Compaction and a prompt hook run before the first reply of a healthy turn: they count, so no_start does not fire on them.
    if (["assistant", "result", "stream_event", "tool_progress"].includes(m.type) || (m.type === "system" && (m.subtype === "status" || m.subtype === "compact_boundary" || (m.subtype === "hook_started" && m.hook_event === "UserPromptSubmit")))) this.progress++;
    this.armStale();
    if ((m.type === "user" || m.type === "assistant") && m.uuid) {
      this.known.add(m.uuid);
      this.own.add(m.uuid);
      if (!m.parent_tool_use_id && !("isReplay" in m && m.isReplay) && !shown) this.timeline.push(m.uuid);
    }
    if (m.type === "assistant") for (const b of m.message.content) if (b.type === "tool_use") {
        this.ownCalls.add(b.id);
        if (b.name === "Monitor") this.monitorCalls.add(b.id);
      }
    if (this.opts.onFileEdit) this.trackEdits(m);
    // Echo of a prompt() message (replay-user-messages); its user_text is already logged. The CLI took it now:
    // a steering message pushed as the turn ended starts a turn of its own. Other replays (the model switch echo) start none.
    if (m.type === "user" && "isReplay" in m && m.isReplay) {
      if (m.uuid && this.retryEchoes.delete(m.uuid)) this.retryRan = true;
      if (this.session.currentState() === "idle" && m.uuid && this.checkpoints.has(m.uuid)) this.session.setState("running");
      return;
    }
    if (m.type === "assistant" && !m.parent_tool_use_id) this.lastAssistant = m.uuid;
    // The CLI's own turn (answer to a task notification) starts without a prompt: its first main-chain message (a slow
    // first answer streams before the assistant message) sets running until its result.
    if ((m.type === "assistant" || m.type === "stream_event") && !m.parent_tool_use_id && this.session.currentState() === "idle") {
      clearTimeout(this.cliTurnTimer);
      this.session.setState("running");
    }
    // A run SendMessage resumed: its task messages name the SendMessage call; the adapter knows the task's Agent call.
    // An ambient task is no activity (SDK: hosts exclude it from activity indicators), e.g. the comment monitor an Artifact
    // publish arms: it lives while the artifact is watched, so counting it kept the session working for good (GH-239).
    if (m.type === "system" && m.subtype === "task_started") {
      const id = this.adapter.taskCall(m.task_id) ?? m.tool_use_id;
      if (id && m.ambient) this.ambientTasks.set(m.task_id, id);
      else if (id) this.tasks.set(id, m.task_id);
    }
    if (m.type === "system" && m.subtype === "background_tasks_changed") this.levelChanged(m.tasks);
    if (m.type === "system" && m.subtype === "status") this.compacting = m.status === "compacting";
    if (m.type === "system" && m.subtype === "compact_boundary") this.compacting = false;
    if (m.type === "system" && m.subtype === "hook_started") this.hooks.add(m.hook_id);
    if (m.type === "system" && m.subtype === "hook_response") this.hooks.delete(m.hook_id);
    if (m.type === "system" && m.subtype === "task_notification") {
      const id = this.adapter.taskCall(m.task_id) ?? m.tool_use_id;
      if (id) this.tasks.delete(id);
      this.ambientTasks.delete(m.task_id);
      // A stopped task (Kill, Stop agent) gets no turn of its own while the session is idle: the CLI hands the notice to Claude with the next message (probe, GH-442).
      // Except a Monitor's expiry: it is `stopped` too, but the CLI runs a turn on it (probe, GH-852).
      // Also a task a resumed CLI closes from the transcript (`reason: "unfinished_at_resume"`, stopped or failed): it starts no turn (SDK 0.3.347).
      this.cliTurn = m.reason !== "unfinished_at_resume" && (m.status !== "stopped" || (!!id && this.monitorCalls.has(id)));
      // Idle: `working` may end now. The CLI's own turn, if any, shows running from its first assistant message.
      if (this.session.currentState() === "idle") this.session.setState("idle");
      // ponytail: a stopped or killed task may get no CLI turn, so no result clears cliTurn; give up after 10 s. Upgrade: clear on a CLI signal if one exists.
      clearTimeout(this.cliTurnTimer);
      this.cliTurnTimer = setTimeout(() => {
        if (this.cliTurn && this.session.currentState() === "idle") {
          this.cliTurn = false;
          this.session.setState("idle");
        }
      }, CLI_TURN_WAIT_MS).unref();
    }
    // The CLI changes the mode itself too (plan approved, "all edits this session"); init and status carry it.
    if (m.type === "system" && (m.subtype === "init" || m.subtype === "status") && m.permissionMode) this.setMode(m.permissionMode);
    // A CLI started while the setting was on goes on suggesting after it is turned off: no new chip then.
    const late = m.type === "prompt_suggestion" && !this.opts.promptSuggestions?.();
    // A background inline run that ended before the CLI streamed its placeholder result (GH-1075): the final result stays on the card.
    if (!late && !shown) for (const part of this.adapter.convert(m)) this.session.emit(part.type === "tool_result" && this.endedInline.has(part.toolUseId) ? (this.adapter.forgetInline(part.toolUseId), { ...part, output: this.endedInline.get(part.toolUseId)!.output }) : part);
    if (m.type === "prompt_suggestion" && !late) this.session.suggested = true;
    if (m.type === "rate_limit_event") void this.trackers.get(q)?.rateLimit(m.rate_limit_info, q);
    if (m.type === "rate_limit_event" && m.rate_limit_info.status === "rejected" && m.rate_limit_info.resetsAt) this.limitResetsAt = m.rate_limit_info.resetsAt * 1000;
    if (m.type === "assistant" && !m.parent_tool_use_id && m.error === "rate_limit") this.limitHit = true;
    if (m.type === "result") {
      this.cliTurn = false;
      this.compacting = false;
      this.hooks.clear();
      this.session.setState("idle");
      const hit = this.limitHit, at = this.limitResetsAt;
      this.limitHit = false;
      this.limitResetsAt = undefined;
      // The plan fallback only while the plan says rejected: another 429 (per-model, credits) during a warning is no usage limit.
      const plan = this.trackers.get(q)?.current();
      if (hit) this.opts.onLimitStop?.(this.id, at ?? (plan?.status === "rejected" ? plan.statusResetsAt : undefined));
      // Not on a query the login change just dropped.
      if (this.query === q) void this.trackers.get(q)?.refresh(q);
      if (this.syncDeferred && !this.busy()) {
        this.syncDeferred = false;
        void this.session.sync();
      }
    }
    if (m.type === "result" || (m.type === "system" && m.subtype === "compact_boundary")) void this.refreshUsage();
  }

  /**
   * /clear (SDK conversation_reset; also plan mode exit with clear context): the CLI goes on in a new transcript `id`. A new
   * session takes over the live query, its state, model, mode and effort; this one keeps its history without the /clear prompt
   * (`clearId`; its transcript does not record it), and its next prompt resumes its own transcript in a CLI of its own.
   */
  private handOver(id: string, clearId: string | undefined): ClaudeSession {
    // The CLI now writes the heir's transcript: the holder keys it by the heir, so this session's next prompt starts a CLI of its own.
    this.opts.holder?.rekey(this.id, id);
    const heir = this.session.heir(id, { model: this.model, permissionMode: this.permissionMode, effort: this.effort }).run as ClaudeSession;
    heir.cleared = true;
    heir.session.uploadOwner = this.session.uploadOwner;
    // Background calls (shells, subagent runs) still run in the CLI: the heir owns them (shells list, Stop agent, their
    // notification); here they end as a restore of this transcript shows them.
    for (const part of this.adapter.endCalls(true)) this.session.emit(part);
    for (const call of this.adapter.openCalls()) {
      heir.ownCalls.add(call.id);
      if (this.monitorCalls.has(call.id)) heir.monitorCalls.add(call.id);
      heir.session.emit(call);
    }
    // A command moved to the background keeps running here (list, Kill); its end notice is dropped: the heir's CLI does not know it.
    for (const b of this.bashShells.values()) b.cleared = true;
    // A notice queued before `cleared` was set (the command ended during the /clear turn) would start a CLI turn here at the setState below.
    // A background inline run asks and reports through this conversation: /clear stops it (its card shows Stopped, no notice; GH-1075).
    // The heir takes this adapter: its end-of-run forgetInline would never reach it, so each run's entry goes now.
    for (const id of this.bgInline.keys()) this.adapter.forgetInline(id);
    this.stopInlineSilently("cleared");
    for (const id of [...this.bgInline.keys()]) this.inlineRuns.get(id)?.();
    heir.tasks = this.tasks;
    heir.taskSessions = [...this.taskSessions, this.id];
    this.tasks = new Map();
    heir.backgroundLevel = this.backgroundLevel;
    heir.ambientTasks = this.ambientTasks;
    this.backgroundLevel = new Set();
    this.ambientTasks = new Map();
    // The heir runs in the CLI that holds the grants; this session's old transcript resumes in a new CLI with them too.
    heir.grants = [...this.grants];
    // The CLI's cost total and command list carry over; this session starts over like a restored one.
    heir.adapter = this.adapter;
    this.adapter = createAdapter({ resumed: true });
    heir.query = this.query;
    heir.input = this.input;
    heir.driving = this.driving;
    heir.owner = this.owner;
    if (heir.owner) heir.owner.run = heir;
    this.query = this.driving = this.owner = undefined;
    this.input = new InputQueue();
    heir.session.setState(this.session.currentState());
    heir.settingsChanged([]);
    this.opts.onCleared?.(heir.session, this.session);
    if (clearId && this.checkpoints.has(clearId)) this.cut(clearId);
    this.session.emit({ type: "session_cleared", id: randomUUID(), sessionId: id });
    this.session.setState("idle");
    return heir;
  }

  /**
   * Logs a context_usage part from `getContextUsage()`. A session without a query (restored, or after a conversation rewind)
   * asks a throwaway query resumed on its transcript, at the rewind's fork point if any; persistSession: false, else the CLI
   * appends a cost-state line on close and the bumped mtime moves the session to the top of the list. "summary": no
   * token-count requests. A queued throwaway is dropped when the session got a real query or a newer request meanwhile.
   * A failed or timed-out read is logged; the meter keeps its last value (none for a restored session).
   */
  private async refreshUsage() {
    const request = ++this.usageRequest;
    const read = async (q: Query) => {
      const u = await q.getContextUsage({ detail: "summary" });
      if (request === this.usageRequest) this.session.emit({ type: "context_usage", id: "context_usage", usage: contextUsage(u) });
    };
    try {
      if (this.query) return await read(this.query);
      await queued(async () => {
        if (this.query || request !== this.usageRequest) return;
        const model = this.model === "default" ? undefined : this.model;
        // A new session before its first prompt has no transcript: the window of a fresh conversation.
        const at = this.started ? { resume: this.id, resumeSessionAt: this.resumeAt } : {};
        await withQuery(read, this.opts.query, { ...at, persistSession: false, cwd: this.cwd, model, env: this.cliEnv() });
      });
    } catch (err) {
      console.error(`session ${this.id}: context usage failed:`, err);
    }
  }

  /** Commands and skills of a new or restored session before its first prompt (the CLI's start lists them once it runs). */
  private async loadCommands() {
    if (this.commandsAsked || Date.now() < this.commandsRetryAt) return;
    this.commandsAsked = true;
    try {
      const list = await queued(async () => (this.query ? undefined : withQuery((q) => q.supportedCommands(), this.opts.query, { cwd: this.cwd, persistSession: false, env: this.cliEnv() })));
      if (list && !this.query) this.adapter.commands(list).forEach((p) => this.session.emit(p));
    } catch (err) {
      this.commandsAsked = false;
      this.commandsRetryAt = Date.now() + 60_000;
      console.error(`session ${this.id}: supportedCommands failed:`, err);
    }
  }

  /**
   * The CLI's level of live background tasks (REPLACE semantics; a foreground run is in none). A tracked task it flags ambient
   * ends now (an ambient one it no longer flags is tracked again); one it named before and names no more ends CLI_TURN_WAIT_MS
   * later unless its task_notification ended it first or it is back (the level usually comes first; ending it at once would
   * flash idle before the CLI's own turn). GH-239: a missed bookend must not keep the session working.
   */
  private levelChanged(list: { task_id: string; ambient?: boolean }[]) {
    const ambient = new Set(list.filter((t) => t.ambient).map((t) => t.task_id));
    const live = new Set(list.filter((t) => !t.ambient).map((t) => t.task_id));
    const gone = [...this.tasks].filter(([, task]) => this.backgroundLevel.has(task) && !live.has(task) && !ambient.has(task));
    this.backgroundLevel = live;
    let changed = false;
    for (const [call, task] of this.tasks)
      if (ambient.has(task)) {
        this.tasks.delete(call);
        this.ambientTasks.set(task, call);
        changed = true;
      }
    for (const [task, call] of this.ambientTasks)
      if (live.has(task)) {
        this.ambientTasks.delete(task);
        this.tasks.set(call, task);
        changed = true;
      }
    if (changed && this.session.currentState() === "idle") this.session.setState("idle");
    if (!gone.length) return;
    setTimeout(() => {
      let late = false;
      // Still the same task of that call (not a new run started on it), and not named again.
      for (const [call, task] of gone) if (this.tasks.get(call) === task && !this.backgroundLevel.has(task)) late = this.tasks.delete(call);
      if (late && this.session.currentState() === "idle") this.session.setState("idle");
    }, CLI_TURN_WAIT_MS).unref();
  }

  /** Arms (running, nothing pending) or clears the stale-turn check. */
  private armStale() {
    clearTimeout(this.staleTimer);
    if (this.session.currentState() === "running" && !this.session.pendingCount()) this.staleTimer = setTimeout(() => void this.checkStale(), STALE_TURN_MS).unref();
  }

  /**
   * Safety net (GH-239): a running turn whose result the session missed. The turn has ended when the CLI reports no turn of the
   * session (an SDK CLI's sessions file says busy for its whole turn: transcript.ts cliTurnRunning) and the transcript ends with a
   * reply that ended the turn. Not while the CLI compacts or a hook runs: both are silent and leave the transcript as it was.
   * Quiet checks (STALE_TURN_MS after the last stream message) must find this twice, with the same transcript size and no message
   * between; Stop (`now`) once.
   */
  private async checkStale(now = false) {
    const { transcriptEnd, cliTurnRunning } = this.opts;
    const at = this.received;
    const candidate = () => this.session.currentState() === "running" && !this.session.pendingCount() && at === this.received;
    if (!candidate() || !transcriptEnd || !cliTurnRunning) return;
    if (!now && (this.compacting || this.hooks.size)) return this.armStale();
    let end: TranscriptEnd | undefined;
    if (!cliTurnRunning(this.id)) {
      try {
        end = await transcriptEnd(this.id, this.cwd);
      } catch (err) {
        console.error(`session ${this.id}: reading the transcript end failed:`, err);
      }
    }
    // A stream message, a permission request or the turn's end came during the read.
    if (!candidate()) return;
    const ended = !!end?.last && end.last.type === "assistant" && !turnOpen(end.last);
    const seen = this.staleSeen;
    this.staleSeen = ended ? { size: end!.size, received: at } : undefined;
    if (!ended || (!now && (seen?.size !== end!.size || seen.received !== at))) return void (now || this.armStale());
    console.warn(`session ${this.id}: the CLI ended the turn without a result the session saw; idle again`);
    this.staleSeen = undefined;
    this.cliTurn = false;
    this.session.setState("idle");
  }
}

export const CLAUDE_FORKS_ITSELF = "Claude runs a fork run with its own Agent tool; the daemon fork tool is for OpenCode sessions.";

/** What Claude has: every feature of the table except the ones it has no use for (primary agents, providers). */
export const CLAUDE_SUPPORT: SupportTable = {
  shell: "supported", permissions: "supported", questions: "supported", interrupt: "supported", deniedRetry: "supported", subagents: "supported", backgroundSubagents: "supported", inlineTask: "supported", forkRun: "supported", rewind: "supported", fileRewind: "supported", steering: "supported",
  effort: "supported", aside: "supported", forkSession: "supported", review: "supported", goal: "supported", forkAt: { gap: "Claude Code forks a whole session only." }, agents: { gap: "Claude has no primary agents to choose." }, contextUsage: "supported", planMeter: "supported", account: "supported", providers: { gap: "Claude models come from the Claude login, not from providers." }, slashCommands: "supported", quickCompact: "supported", quickCompactInPlace: "supported", quickCompactKeepsTasks: { gap: "The compact stops the CLI, which ends its in-process background tasks." },
  share: { gap: "Claude sessions have no share link." },
  idleStop: { gap: "Claude Code's Stop does not end background work." },
};
/** No `config`: Claude has the full set of the config dialogs. */
export const CLAUDE_CAPABILITIES: EngineCapabilities = capabilitiesFromSupport(CLAUDE_SUPPORT, { permissionModes: PERMISSION_MODES, appCommands: CLAUDE_APP_COMMANDS });

export const claudeEngine: Engine = {
  name: "claude",
  support: CLAUDE_SUPPORT,
  capabilities: CLAUDE_CAPABILITIES,
  permissionModes: (o) => permissionModesFor(o),
  open: (session, opts, restored) => new ClaudeSession(session, opts, restored),
};
