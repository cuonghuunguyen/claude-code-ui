// The Engine interface (CONTEXT.md "Engine", ADR 0012): the agent runtime behind a Session: the Claude Engine and the OpenCode Engine.
import { gapReason, type Effort, type Engine as EngineName, type EngineCapabilities, type Feature, type PermissionMode, type RewindMode, type RewindPreview, type SupportTable } from "@claude-ui/protocol";
import type { ForkResult, ForkSpec, InlineHooks, InlineRunner, InlineTaskOutput } from "./inline-types.ts";
import type { Session, SessionOpts, SessionSettings } from "./session.ts";

/** A call of a feature the Engine's support table marks as a gap; the message is the table's reason. */
export class UnsupportedError extends Error {
  readonly code = "unsupported" as const;
}

/** `restartQuery` refuses: background work of the session's own runtime would end with it (GH-146). */
export class BackgroundRunningError extends Error {
  readonly code = "background_running" as const;
  constructor() {
    super("Background work still runs in this session (a subagent or a shell command). Wait for it or stop it, then try again.");
  }
}

/** The body of an `EngineSession` method of a gap: throws the table's reason (ADR 0012: no method is optional and none is a silent no-op). */
export const gap = (table: SupportTable, feature: Feature): never => {
  throw new UnsupportedError(gapReason(table[feature]) ?? `${feature} is not supported`);
};

export interface Engine {
  readonly name: EngineName;
  /** What the adapter has and lacks, per feature; the conformance suite (test/conformance) runs every `supported` feature against recorded fixtures. */
  readonly support: SupportTable;
  /** The wire flags: the table-derived ones come from `support` (capabilitiesFromSupport). */
  readonly capabilities: EngineCapabilities;
  /** Modes a session can switch to now. */
  permissionModes(o: { allowBypass?: boolean; supportsAuto?: boolean }): PermissionMode[];
  /** The runtime of one Session. It emits nothing until `begin()`. */
  open(session: Session, opts: SessionOpts, restored?: Restored): EngineSession;
}

/** `history`: the Engine's own transcript messages of a restored session; none = a new session with a given id. */
export type Restored = { id: string; history?: readonly unknown[]; read?: Iterable<string> };

/** The engine-neutral answer to a pending permission request or question; the runtime turns it into its own reply. */
export type Reply =
  | { kind: "allow"; decision: "allow" | "allow_always"; ruleIndex?: number; updatedInput?: Record<string, unknown> }
  | { kind: "deny"; message?: string } // user "No"; no message stops the turn
  | { kind: "interrupt" } // Stop or Esc
  | { kind: "answer"; answers: Record<string, string>; choices?: Record<string, string[]> }
  | { kind: "cancel"; message: string }
  | { kind: "expire"; message: string } // nobody answered in time (scheduled run): a denial that never ends the turn; the model reads the message
  | { kind: "detach"; message: string }; // coordinator question: answer the tool call now; the user's answer comes later as a prompt

/** The engine-specific half of a Session: the Session forwards its public calls here and calls the hooks. */
export interface EngineSession {
  /** Starts what the constructor must not (it emits through the Session, whose `run` is set only after `open`). */
  begin(): void;
  settings(): SessionSettings;
  /** A client subscribes; `Infinity` = the daemon's own observer. */
  subscribed(sinceSeq: number): void;
  /** Session state changes: before and after its session_state event. */
  beforeStateEvent(): void;
  idle(): void;
  bashCwdPinned(): boolean;
  /** The login or account changed: the live runtime is replaced at the end of the running turn. */
  staleLogin: boolean;

  /** The message id of the prompt (its `user_text` is emitted); undefined = the Engine ran the text as its own command and echoes nothing. */
  prompt(text: string, images?: string[]): string | undefined;
  /** After a `prompt()` that returned undefined: settles when the local command ended; the prompt `/undo` took back, if any. */
  localDraft(): Promise<{ text: string; images: string[] } | undefined>;
  setModel(model: string): Promise<void>;
  setPermissionMode(mode: PermissionMode): Promise<void>;
  setEffort(effort: Effort): Promise<void>;
  /** An Engine whose `agents` is a gap throws its reason (`gap()`). */
  setAgent(agent: string): Promise<void>;
  /** Engines with `agents`: reads the agent list again and emits the `agents` part (the chooser's retry); an Engine whose `agents` is a gap throws its reason (`gap()`). */
  refreshAgents(): Promise<void>;
  interrupt(): Promise<void>;
  /** Runs an inline task (GH-734) as a child of the running `inline_task` call; an Engine without it throws a ToolError. */
  inlineTask: InlineRunner;
  /** Runs an inline task in the background (GH-1075, `run_in_background`): the engine delivers its end as a notice. */
  readonly inlineBackground?: boolean;
  /** `inline_task_output` (GH-1075): progress or result of background run `id` of this session; undefined when it knows no such run. */
  inlineOutput?(id: string): InlineTaskOutput | undefined;
  /** `inline_task_stop` (GH-1075): stops background run `id`; `ended`: it had ended already. Undefined when this session knows no such run. */
  inlineStop?(id: string): { status: string; ended?: true } | undefined;
  /** The daemon `fork` tool's run (docs/spec.md "Fork runs"): a child of the running `fork` call, foreground, settles when the fork ended. Claude runs a fork run through its own Agent tool (`subagent_type: "fork"`); the daemon offers the `fork` tool to OpenCode and Codex sessions only (`fork-guidance.ts`), so Claude's throws. */
  forkRun(spec: ForkSpec, hooks: InlineHooks): Promise<ForkResult>;
  stopSubagent(callId: string): Promise<boolean>;
  backgroundShell(toolUseId: string): Promise<boolean>;
  /** Allow and retry (GH-711), Claude only: approves the classifier-denied call once and sends the follow-up message; throws DeniedRetryError (`unsupported` on the other Engines). */
  allowDenied(toolUseId: string): string | undefined;
  /** Always allow (GH-756), Claude only: saves the call's allow rule for `scope`, then like allowDenied; throws DeniedRetryError (`unsupported` on the other Engines). */
  alwaysAllowDenied(toolUseId: string, scope: "session" | "local"): Promise<string | undefined>;
  stopShell(id: string): Promise<boolean>;
  shellOutput(toolUseId: string): Promise<{ output: string; truncated: boolean } | undefined>;
  previewRewind(userMessageId: string): Promise<RewindPreview>;
  /** `lastTurn`: `RewindPreview.lastTurn` of the preview the user confirmed. */
  rewind(userMessageId: string, mode: RewindMode, lastTurn?: string): Promise<void>;
  sync(): Promise<void>;
  /** Before a prompt of an idle session: throws why the Engine cannot run it now. The prompt is then not taken and stays with its sender. Absent: it always can. */
  ready?(text: string, images: string[]): Promise<void>;
  close(): Promise<void>;
  activity(): { received: number; at: number; progress: number };
  /** The runtime process of the session runs (Claude: its CLI query). */
  live(): boolean;
  reloadPlugins(): Promise<number | undefined>;
  /** Drops the runtime; the next prompt resumes. Throws BackgroundRunningError while background work runs, an Error while a turn runs. */
  restartQuery(): void;
  releaseQuery(): boolean;
  externalTurnRunning(): boolean;
  untitled(): boolean;
  bash(command: string): void;
  bashRunning(): boolean;
  working(): boolean;
  /** An update restart must wait for this session: `working()` minus what survives the restart (Claude: a turn or background task of a CLI the holder keeps). Absent: `working()`. */
  restartWaits?(): boolean;
  takesQueued(): boolean;
  /** Quick compact in place (`quickCompactInPlace`): why the session cannot be compacted now (a turn or background task runs); undefined when it can. An Engine whose flag is a gap returns its reason. */
  compactBlock(): string | undefined;
  /** A quick compact in place runs: prompts wait in the queue. */
  quickCompacting(): boolean;
  /**
   * Quick compact in place: locks the queue (a `quick_compact` part tells every tab), runs `prepare` (the digest), stops the runtime where it must (Claude), calls the plan's
   * `append` (the catalogue writes the digest into the session's store; it throws to abort), emits the `compaction` part and opens the queue; false when `prepare` returns nothing.
   * Throws `quick_compact_busy` (code) with the reason when `compactBlock()` says so. An Engine whose flag is a gap throws its reason.
   */
  compactInPlace(prepare: () => Promise<CompactPlan | undefined>): Promise<boolean>;
}

/** What a quick compact in place writes (`EngineSession.compactInPlace`). `append` returns the id of the `compaction` part (`summary`) and of the last row written (`ack`). */
export type CompactPlan = { digest: string; /** The digest's size: the context usage after the compact. */ tokens?: number; append: () => Promise<{ summary: string; ack: string }> };
