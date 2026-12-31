// Normalized message model (docs/spec.md "Message model"). The UI renders only parts.
// Every part has an `id`; the client store is keyed by it and replaces a part on update.
import type { PermissionUpdate } from "@anthropic-ai/claude-agent-sdk";

/** How a session asks before a tool runs; the modes an Engine offers are in `EngineCapabilities.permissionModes`. */
/** `config` (OpenCode only): no rules of claude-ui's own; OpenCode's permission config and the agent decide. */
export type PermissionMode = "config" | "default" | "acceptEdits" | "bypassPermissions" | "plan" | "dontAsk" | "auto";
/** Thinking effort levels a model can offer. */
export type EffortLevel = "low" | "medium" | "high" | "xhigh" | "max";
/** Claude's rule shape (inside `permission_request.suggestions`); stays the SDK type until another Engine maps its rules. */
export type { PermissionUpdate };

/** A primary agent of an Engine with `agents` (OpenCode): what the agent chooser lists. */
export type AgentInfo = { name: string; description?: string };

/** Thinking effort; "default" = the model's default (no `effort` option). */
export type Effort = EffortLevel | "default";

export type SessionState = "idle" | "running" | "needs_input" | "error" | "closed";

/** `stopped`: a subagent run or background task stopped (Stop agent, or its CLI exited mid-run). */
export type ToolStatus = "pending" | "running" | "done" | "error" | "denied" | "stopped";

/** "allow" = Yes, "allow_always" = Yes and don't ask again, "deny" = No; "cancelled" = the SDK withdrew the request. */
export type PermissionDecision = "allow" | "allow_always" | "deny" | "cancelled";

/** One `AskUserQuestion` question as the SDK sends it; "Other" is not among `options`, the UI adds it. */
export type Question = {
  question: string;
  header: string;
  options: { label: string; description: string; preview?: string }[];
  multiSelect: boolean;
  /** A typed free answer (OpenCode 2 form field): the answer box is this input, checked before Next/Submit. */
  input?: QuestionInput;
  /** Shown only while every condition holds (OpenCode 2 `when`). */
  when?: QuestionCondition[];
  /** May be left empty (OpenCode 2 field with `required: false`). */
  optional?: boolean;
  /** Pre-filled answer (OpenCode 2 field `default`, as an option label or text). */
  default?: string;
};

/** The kind of a typed free answer; `pattern` is an ECMAScript regex, unanchored (JSON Schema). */
export type QuestionInput = {
  type: "text" | "number" | "integer" | "date" | "date-time" | "email" | "uri";
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  placeholder?: string;
};

/** `question` = another question's text, `value` = an answer of it (an option label, Yes/No, or text). */
export type QuestionCondition = { question: string; op: "eq" | "neq"; value: string };

export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
};

/**
 * Claude Code `/context` numbers (`getContextUsage()`): `totalTokens` of the `maxTokens` window, `percentage` rounded.
 * `categories`: what fills the window, deferred ones (not loaded) left out; `kind` `buffer` (autocompact reserve) and `free` are not in `totalTokens`.
 */
export type ContextUsage = { totalTokens: number; maxTokens: number; percentage: number; categories: { name: string; tokens: number; kind: "used" | "free" | "buffer" }[] };

/**
 * One Claude Code `/usage` plan window as the server sends it (`kind` e.g. session, weekly_all, weekly_scoped; `label` made from kind and scope).
 * `percent` 0-100; `resetsAt` ms; `severity` the server's grade (normal, warning, critical); `active` the server's headline window.
 */
export type PlanWindow = { kind: string; label: string; percent: number; resetsAt: number | null; severity: string; active: boolean };
/**
 * Claude subscription limits, account-wide. `plan`: subscription type (pro, max, team, enterprise).
 * `status`: last `rate_limit_event`; allowed_warning = near a limit, rejected = a limit is hit, until `statusResetsAt` (ms).
 * `statusLimit`: label of the window that status is about (e.g. "Current week (Opus)"), when the event names it.
 * `auth`: "oauth_token" when the Daemon's Claude login is CLAUDE_CODE_OAUTH_TOKEN (claude setup-token, inference-only scope): the CLI
 * cannot read plan usage, so `windows` are the session and week windows of the last rate_limit_event, empty before one.
 */
export type PlanUsage = { plan: string | null; windows: PlanWindow[]; status: "allowed" | "allowed_warning" | "rejected"; statusResetsAt?: number; statusLimit?: string; auth?: "oauth_token"; /** Name of the active Claude account ("CLI login" for the CLI login); absent for Default. */ account?: string };

/** A slash command or skill; invoked by sending `/name args` as prompt text. */
export type SlashCommand = { name: string; description: string; argumentHint: string; aliases?: string[] };

/** One TodoWrite item. */
export type TodoItem = { content: string; status: "pending" | "in_progress" | "completed"; activeForm?: string };

/** What the task of a scheduled run says about notifications (docs/spec.md "Unattended runs"). */
export type ScheduledEnd = "notify" | "silent";
/** `parentId` = the subagent part id when the part comes from inside that subagent. */
export type Part = { parentId?: string } & (
  | { type: "user_text"; id: string; text: string; images: string[]; /** When it was sent (ms): the transcript or OpenCode message time, else the daemon clock. Absent in older logs. */ at?: number }
  | { type: "assistant_text"; id: string; text: string; streaming: boolean }
  | { type: "thinking"; id: string; text: string; streaming: boolean; /** Thinking time (ms) where the source has a clock: OpenCode 1 part times, live Claude / OpenCode 2 (daemon clock). */ durationMs?: number }
  /**
   * `id` = `toolUseId`; re-emitted on every status change. `editedByUser`: `input` is the user's edit of Claude's input, accepted in the permission panel.
   * `shell` (Bash calls only; GH-440): "foreground" = the CLI registered the call's task in the foreground (task_started
   * is_backgrounded false), so Run in background applies while it runs; "background" = it runs as a background shell
   * (run_in_background, or moved there: task_updated is_backgrounded, a transcript's "manually backgrounded" result).
   * `startedAt`/`endedAt`: a Bash call the CLI ran as a task (shell set): its task registration (a restored moved shell: its placeholder result) and its end, daemon clock. `endedAt` alone on a done Artifact call (GH-176): its publish time (the result's transcript timestamp; absent without one).
   * `exitCode`: from the end notification's summary ("... exit code N"); none when killed or unknown.
   * `denial` (GH-711): the auto mode classifier denied this main-thread call (`reason` e.g. "[Git Destructive]"); `allowed`: Allow and retry
   * was used for it (daemon-emitted, in memory only: not restored); `rule` (GH-756): the allow rule Always allow would save (absent when no rule fits); `always`: Always allow saved it for that scope (memory only, with `allowed`). Absent for calls denied by the user, a rule, a mode or inside a subagent. OpenCode's auto mode (GH-1195) sets `denial` too (`by` "classifier", `reason` the block category in brackets, e.g. "[Secrets]", GH-1213; no Allow and retry there). An allowed call carries no note.
   */
  | { type: "tool_call"; id: string; toolUseId: string; tool: string; input: unknown; status: ToolStatus; editedByUser?: boolean; denial?: { by: "classifier"; reason?: string; rule?: string; allowed?: true; always?: "session" | "local" }; shell?: "foreground" | "background"; startedAt?: number; endedAt?: number; exitCode?: number }
  /**
   * `id` = `<toolUseId>:result`. `original`: the file before this call, on the first Edit/Write of a path in a live
   * query (null = the call created it); absent in a restored transcript, which does not keep it.
   */
  | { type: "tool_result"; id: string; toolUseId: string; output: unknown; isError: boolean; original?: string | null }
  /**
   * Bash mode (`!` in the prompt box, or a terminal CLI record): a shell command the user ran in the session cwd; Claude sees it
   * with the next prompt. `id` = its `<bash-input>` record's uuid. Live: re-emitted while output arrives (at most every 500 ms) and
   * at the end. `exitCode`: absent while running and in records without one. `stopped`: killed (Esc/Stop) or timed out.
   */
  | { type: "bash"; id: string; command: string; stdout: string; stderr: string; status: "running" | "done" | "error" | "stopped"; exitCode?: number; /** Moved to the background (Run in background, GH-485): runs on as a background shell; the session is free. */ shell?: "background" }
  /**
   * `id` = `requestId`; re-emitted once settled. `suggestions` are the SDK's rules for "don't ask again";
   * `title` is the SDK's prompt sentence when it sends one.
   */
  | {
      type: "permission_request";
      id: string;
      requestId: string;
      toolUseId: string;
      tool: string;
      input: unknown;
      /** ExitPlanMode: the plan text to show when the CLI's `input` has none (it keeps the plan in a file). Display only: never sent back as the input. */
      plan?: string;
      title?: string;
      /** The Engine cannot run an edited input (OpenCode): the panel hides "Edit content"; the diff stays. */
      noEdit?: true;
      /** A batch tool's card (Assistant session_send, GH-1288): `input[key]` is an array and `rows[i]` names its item i. The user unticks rows; the answer's `updatedInput` keeps the ticked items and lists the dropped row ids in `unticked`. */
      batch?: { key: string; rows: { id: string; label: string; detail?: string; side?: string }[]; /** Issued with the card: the answer echoes it as `untickedToken` in `updatedInput`, else the daemon ignores `unticked` (the model cannot set it). */ token?: string };
      /** What the call does, in words (Assistant schedule tools): shown in place of the raw input. */
      details?: { label: string; value: string }[];
      suggestions: PermissionUpdate[];
      settled: boolean;
      decision?: PermissionDecision;
      /** Feedback sent to Claude with a "deny" decision. */
      message?: string;
      /** Accepted with the user's edit: `input` is then the applied input. */
      editedByUser?: boolean;
      /** Orchestration (docs/spec.md): the daemon marks a worker's request when it arrives; it goes to the user, the coordinator gets no event. */
      escalated?: boolean;
      /** When the daemon asked (ms, its clock): the Focus page's wait time. Absent in a restored or older log. */
      at?: number;
      /** "low" when the request is low tier (risk-tier.ts). Absent = high, or not read yet: Focus offers no Always allow. Sent as a second event of this part once read. */
      tier?: "low";
    }
  /**
   * `AskUserQuestion` waiting for an answer. `id` = `requestId`; re-emitted once settled.
   * `answers`: question text -> answer (several choices joined with ", "); absent when settled = cancelled.
   */
  | {
      type: "question";
      id: string;
      requestId: string;
      toolUseId: string;
      questions: Question[];
      settled: boolean;
      answers?: Record<string, string>;
      /** Same as on `permission_request`. */
      escalated?: boolean;
      /** Same as on `permission_request`. */
      at?: number;
      /** Orchestration: a coordinator's question. The daemon already answered the tool call and the session is not `needs_input`; the user's answer goes to the session as a new prompt starting with `QUESTION_ANSWER`. */
      detached?: true;
      /** A detached question settled without an answer here: `moved` = a /clear moved it to the new session; `elsewhere` = another daemon that shares sessions.json handled it (delivered its answer or moved it). */
      closed?: "moved" | "elsewhere";
    }
  /** `working`: only with `idle`; a background task (subagent run, background shell) of the session's own query still runs (Session.working()). */
  /** Assistant `request_access`: a card in the Assistant session the user approves (access to the project) or denies (`assistant.access`). `settled` once answered; `approved` then tells which. */
  | { type: "access_request"; id: string; project: string; cwd: string; /** The Side's label ("SSH: example-host"); absent: this computer. */ side?: string; reason: string; /** The access key the request is for (`opencode/<provider>`); absent = claude. */ provider?: string; settled?: boolean; approved?: boolean; /** request_access with `projects` (GH-1288): one row per project; `project`/`cwd` are the first row's. Settled rows carry `approved` and, when the grant failed, `error`. */ items?: { id: string; project: string; cwd: string; side?: string; approved?: boolean; error?: string }[] }
  | { type: "session_state"; id: string; state: SessionState; working?: true; /** The idle that ends a keep-warm tick turn (the daemon's own) or a scheduled run with nothing to report: it makes no session unread and no finished notification. */ keepWarm?: true; /** The end of a scheduled run: `silent` (its task has notifications off) makes no finished notification; the card of `notify` stays until dismissed. */ run?: ScheduledEnd }
  /** Model switched with session.setModel. `model` is a `ModelInfo.value`; "default" = the SDK default. */
  | { type: "session_model"; id: string; model: string }
  /** Permission mode changed: by session.setPermissionMode, or by the CLI (plan approved, "all edits this session"). */
  | { type: "session_permission_mode"; id: string; mode: PermissionMode }
  /** Effort changed with session.setEffort. */
  | { type: "session_effort"; id: string; effort: Effort }
  /** The agent prompts run as changed (Engines with `agents`): session.setAgent, or the user's choice in the Engine's own UI. */
  | { type: "session_agent"; id: "session_agent"; agent: string }
  /** The primary agents to choose from (Engines with `agents`), read at begin and every resync. */
  | { type: "agents"; id: "agents"; agents: AgentInfo[]; /** Subagents (mode subagent or all, not hidden) the prompt box offers for an `@` mention (OpenCode); the chooser does not list them. */ subagents?: AgentInfo[]; /** OpenCode did not answer: the list is empty for now; the web offers a retry. */ failed?: true }
  | { type: "commands"; id: "commands"; commands: SlashCommand[] }
  /** `costUsd`: this turn's cost; absent when unknown (first turn after a daemon restart). */
  | { type: "turn_result"; id: string; durationMs: number; costUsd?: number; usage: TokenUsage; isError: boolean }
  /** Context window usage, after each turn and each compaction; a restored session gets it before its first prompt. */
  | { type: "context_usage"; id: "context_usage"; usage: ContextUsage }
  /** Latest TodoWrite list of the main agent; `id` = `<toolUseId>:todos`. */
  | { type: "todo_update"; id: string; items: TodoItem[] }
  /**
   * A subagent run (Agent/Task call); `id` = `toolUseId`, its `tool_result` is `<toolUseId>:result`, child parts have `parentId` = `id`.
   * Its own `parentId`: the run that started it (absent = the session). `startedAt` / `endedAt` (ms): transcript timestamps, else the
   * daemon's clock; `endedAt` once the status is done, error, denied or stopped (a background run: at its task_notification; a run
   * no query runs any more: at its last message). `agentType`: the Agent input `subagent_type`; `"fork"` = a Fork run (docs/spec.md "Fork runs").
   */
  | { type: "subagent"; id: string; toolUseId: string; description: string; status: ToolStatus; startedAt: number; endedAt?: number; agentType?: string }
  /** The turn was stopped (session.interrupt, or No without feedback); replaces its turn_result. */
  | { type: "turn_interrupted"; id: string }
  /** A CLI banner (system/informational, model refusal fallback): `notice` gray, `warning` prominent; `id` = its uuid. */
  | { type: "notice"; id: string; level: "notice" | "warning"; text: string }
  | { type: "raw"; id: string; message: unknown }
  /**
   * Compaction: live from `system/compact_boundary` (`trigger`), re-emitted with `summary` once the CLI sends the summary
   * Claude continues from; a restored transcript starts at that summary (no boundary).
   */
  | { type: "compaction"; id: string; trigger?: "manual" | "auto"; summary?: string }
  /** Conversation rewind: the client drops `userMessageId` and every part after it. */
  | { type: "rewind"; id: string; userMessageId: string }
  /** Refusal fallback (`retracted_message_uuids`): the client drops these parts of the refused messages. `id` = `<notice id>:retract`. */
  | { type: "retract"; id: string; partIds: string[] }
  /**
   * /clear (SDK `conversation_reset`): the live query goes on as session `sessionId`, a new transcript; this session keeps its
   * history and resumes its own transcript on its next prompt. Not rendered; a tab that shows this session live switches to `sessionId`.
   */
  | { type: "session_cleared"; id: string; sessionId: string }
  /**
   * A terminal CLI turn runs in this session (the live mirror sees its transcript growing, its last message not ending a turn);
   * the web app sends no prompt until `running` is false.
   */
  | { type: "external_turn"; id: "external_turn"; running: boolean }
  /** A quick compact in place runs in this session (docs/spec.md "Quick compact"): every tab blocks the prompt box and queues messages until `running` is false. A head. */
  | { type: "quick_compact"; id: "quick_compact"; running: boolean }
  /** A continue prompt is scheduled at `at` (ms) after a usage limit (docs/spec.md "Continue after a usage limit"); null = none. */
  | { type: "auto_continue"; id: "auto_continue"; at: number | null }
  /** The last turn ended at the plan usage limit (docs/spec.md "Focus"), whether or not a continue is scheduled; the next turn clears it. `resetsAt` ms when known. */
  | { type: "limit_stop"; id: "limit_stop"; stopped: boolean; resetsAt?: number }
  /** OpenCode is retrying the model call (`session.status retry`, docs/spec.md "OpenCode engine"): the attempt, why the last one failed and when the next starts (`next`: epoch ms of the daemon host); null = not retrying. A head, not persisted. */
  | { type: "model_retry"; id: "model_retry"; retry: { attempt: number; message: string; next?: number; /** OpenCode's retry action (upsell link, https only). */ action?: { label: string; link: string; title?: string } } | null }
  /** "Next for you" (docs/spec.md "Focus"): the CLI's prediction of the user's next prompt after a turn (SDK `promptSuggestions`); null when the next turn starts. Not in the transcript, so not restored. */
  | { type: "prompt_suggestion"; id: "prompt_suggestion"; text: string | null }
  /** The session's queued messages (docs/spec.md "Queued messages"), sent one per turn when it is idle; `held`: sending is paused (usage limit until `until` ms, or the session cannot take prompts). */
  | { type: "prompt_queue"; id: "prompt_queue"; items: QueuedPrompt[]; held?: { reason: "usage_limit" | "not_live"; until?: number } }
);

/** A queued message as the clients see it: images are counted, not sent. */
export type QueuedPrompt = { id: string; text: string; imageCount: number; /** Bash mode command (text = command, no `!`); runs like session.bash. */ bash?: true; /** Why the item was not taken and stays at the head. */ error?: string; /** GH-622: the brief turn of a Back mark (the chip reads "Brief for your mark", no Edit). */ brief?: true; /** GH-725: the handoff turn of Continue on Side (the chip reads "Handoff", no Edit). */ handoff?: true; /** GH-1117: the outcome turn of a Point (the chip reads "Writing outcome", no Edit). */ outcome?: true; /** GH-1117: the announce turn of a Discussion (the chip reads "Discussion: N points", or "Waiting for N outcomes"; no Edit, Delete = Cancel send). */ discussion?: { id: string; points: number; waiting: boolean; /** Outcomes still to come. */ pending: number } };

/** Part types that are not timeline entries: they set session state or edit the order (never in `order`). The daemon's PartIndex skips them; the web store handles each one explicitly in applyEvent. */
export const TIMELINE_EXCLUDED: ReadonlySet<Part["type"]> = new Set<Part["type"]>([
  "session_state", "session_model", "session_permission_mode", "session_effort", "session_agent", "agents", "commands", "context_usage", "todo_update", "external_turn", "quick_compact", "auto_continue", "limit_stop", "model_retry", "prompt_suggestion", "prompt_queue", "session_cleared", "rewind", "retract",
]);

/** Part types of which only the latest event matters ("heads": session state, commands, context usage, todos, ...). The daemon's PartIndex keeps the latest of each; a reconnect replay skips the superseded ones (GH-1192). */
export const HEAD_PART_TYPES: ReadonlySet<Part["type"]> = new Set<Part["type"]>(["session_state", "commands", "agents", "context_usage", "external_turn", "quick_compact", "auto_continue", "limit_stop", "model_retry", "prompt_suggestion", "prompt_queue", "todo_update"]);

/** A session_state that makes the session unread: needs input, or finished (idle without background work, or error) after being busy. */
export function isAttention(prev: SessionState, part: { state: SessionState; working?: true; keepWarm?: true }): boolean {
  if (part.keepWarm) return false;
  const busy = prev === "running" || prev === "needs_input";
  return part.state === "needs_input" || (busy && (part.state === "error" || (part.state === "idle" && !part.working)));
}

/** A Bash call that runs or ran as a background shell: `run_in_background`, or moved to the background (GH-440). Any status. */
export const isBackgroundShell = (p: Part): p is Extract<Part, { type: "tool_call" }> =>
  p.type === "tool_call" && p.tool === "Bash" && (p.shell === "background" || (p.input as { run_in_background?: unknown } | null)?.run_in_background === true);
