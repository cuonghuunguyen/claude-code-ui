// Adapter: converts raw SDK messages into parts (CONTEXT.md "Adapter").
// One adapter instance per session; it holds the accumulated text of streaming blocks and the known tool calls.
import { INLINE_TASK_TOOL, inlineNotice, inlineOrphan, isInlinePlaceholder } from "./inline-notice.ts";
import type { SDKMessage, SlashCommand as SDKSlashCommand } from "@anthropic-ai/claude-agent-sdk";
import { alwaysRuleString } from "./always-rule.ts";
import type { Part, TodoItem, ToolStatus } from "./parts.ts";

type Call = Extract<Part, { type: "tool_call" | "subagent" }>;

// Tools that run a subagent; they become `subagent` parts instead of tool cards.
const SUBAGENT_TOOLS = new Set(["Agent", "Task"]);

/** `startedAt`: a subagent run's start (ms), kept from an earlier part of the same call. */
function callPart(id: string, tool: string, input: unknown, status: ToolStatus, startedAt: number): Call {
  if (!SUBAGENT_TOOLS.has(tool)) return { type: "tool_call", id, toolUseId: id, tool, input, status };
  const { description, subagent_type: agentType } = input as { description?: unknown; subagent_type?: unknown };
  return { type: "subagent", id, toolUseId: id, description: typeof description === "string" ? description : "", status, startedAt, ...(typeof agentType === "string" && agentType && { agentType }) };
}

/** Start of the tool_result text of a call the auto mode classifier denied (Claude Code transcripts; GH-711). */
export const CLASSIFIER_DENIAL_PREFIX = "Permission for this action was denied by the Claude Code auto mode classifier.";
const CLASSIFIER_REASON = /Reason: (\[[^\]]+\])/;

const ENDED = new Set<ToolStatus>(["done", "error", "denied", "stopped"]);

// Known SDK messages the UI does not show. Anything else unhandled becomes a `raw` part.
const IGNORED = new Set([
  "rate_limit_event",
  "command_lifecycle",
  "system:status",
  "system:session_title_changed",
  "system:thinking_tokens",
  "system:task_progress",
  "system:background_tasks_changed",
  "system:hook_started",
  "system:hook_progress",
  "system:hook_response",
  // The effort picker shows the effort; Claude Code prints no line for it.
  "system:per_turn_effort_changed",
  "tool_progress",
  // /clear: the daemon moves the live query to the session the CLI continues in (session_cleared part).
  "conversation_reset",
]);
// After an interrupt the CLI sends this user text, then a result with an aborted terminal_reason (SDK 0.3.285).
const INTERRUPTED = /^\[Request interrupted by user( for tool use)?\]$/;
// CLI text that is no prompt (SDK 0.3.285): a local command's output (live an assistant message; the setModel() echo is
// shown by the session_model part).
// ponytail: output of a command run in the terminal CLI is dropped too; show it if terminal sessions need it.
const CLI_OUTPUT = /^<(local-command-stdout|local-command-stderr)>.*<\/\1>$/s;
// CLI text sent to the model, not typed by the user: flagged isSynthetic (live) or isMeta (transcript); the nudge after
// an empty response also matched by text, as its live flags are unverified (SDK 0.3.285).
const BASH_INPUT = /^<bash-input>([\s\S]*)<\/bash-input>$/;
const BASH_OUTPUT = /^<bash-stdout>([\s\S]*?)<\/bash-stdout>(?:<bash-stderr>([\s\S]*?)<\/bash-stderr>)?(?:<bash-exit-code>(-?\d+)<\/bash-exit-code>)?$/;
// A killed or timed-out command: the daemon ends its stderr with one of these lines.
const STOPPED = /(^|\n)(Stopped by user|Timed out after \d+ s)$/;
export const escapeBash = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unescapeBash = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[e]!);
/** The two transcript records of bash mode, as the terminal CLI writes them (exit code tag only when not 0). */
export function bashRecords(command: string, stdout: string, stderr: string, exitCode?: number): [string, string] {
  return [
    `<bash-input>${command}</bash-input>`,
    `<bash-stdout>${escapeBash(stdout)}</bash-stdout><bash-stderr>${escapeBash(stderr)}</bash-stderr>${exitCode ? `<bash-exit-code>${exitCode}</bash-exit-code>` : ""}`,
  ];
}
const NUDGE = /^\[Your previous response had no visible output\./;
// A background subagent's placeholder tool_result names its agentId, which is the task ID of its notifications (SDK 0.3.285).
const ASYNC_LAUNCHED = /^Async agent launched successfully\.[\s\S]*?^agentId: (\w+)/m;
// A background Bash call's tool_result names its task and output file (run_in_background, or moved there; SDK 0.3.285).
// The file name must be <taskId>.output. The daemon reads the file only inside the CLI's task folder (shell-output.ts).
// A bash mode command moved to the background: its output record names the task (terminal CLI 2.1.312; claude-ui uses the part id, GH-485).
const BASH_BACKGROUNDED = /^Command was manually backgrounded by user with ID: ([\w-]+)\./;
const SHELL_PLACEHOLDER = /^Command (?:running in background|was manually backgrounded by user) with ID: (\w+)\. Output is being written to: (.+?[\\/]\1\.output)\./;
// SendMessage's tool_result when it resumed a finished subagent run (SDK 0.3.285); a queued message names no resumedAgentId.
const RESUMED = /"resumedAgentId":"(\w+)"/;
// A transcript records a background task's notification as this user text; a notice after the run resumed has no tool-use-id,
// or the SendMessage call's.
const NOTIFICATION_TAG = /<(task-id|tool-use-id|status|summary)>(.*?)<\/\1>/g;
// A transcript records a slash command as these tags; live the prompt's own user_text shows it.
const COMMAND_TAG = /<(command-name|command-message|command-args)>(.*?)<\/\1>/gs;

/** The prompt `/name args` of a slash command record; undefined for other text. */
function commandPrompt(text: string): string | undefined {
  if (text.replace(COMMAND_TAG, "").trim()) return undefined;
  const tags = new Map([...text.matchAll(COMMAND_TAG)].map((t) => [t[1], t[2]!.trim()]));
  const name = tags.get("command-name");
  return name ? [name, tags.get("command-args")].filter(Boolean).join(" ") : undefined;
}

// Not shown as a prompt: /model (its echo is the session_model part); /clear and its aliases open a cleared session's
// transcript, whose timeline starts empty as in the VS Code extension.
const HIDDEN_COMMANDS = new Set(["/model", "/clear", "/reset", "/new"]);

/** A user message's string content as parts; the /model and /clear records are dropped. */
function userString(id: string, content: string, at?: number): Part[] {
  if (CLI_OUTPUT.test(content) || NUDGE.test(content)) return [];
  const command = commandPrompt(content);
  if (HIDDEN_COMMANDS.has(command?.split(" ")[0] ?? "")) return [];
  return [{ type: "user_text", id, text: command ?? content, images: [], ...(at !== undefined && { at }) }];
}
const NOTICE_STATUS = { completed: "done", failed: "error", stopped: "stopped", limit: "limit", denied: "denied" } as const;
/** The title of an `inline_task` call: the first line of its prompt, at most 60 chars (as the daemon makes it). */
const inlineTitle = (input: unknown) => {
  const p = (input as { prompt?: unknown } | null)?.prompt;
  return typeof p === "string" ? (p.split("\n")[0] ?? "").trim().slice(0, 60) : "";
};
const ABORTED = new Set(["aborted_streaming", "aborted_tools"]);

// Text/thinking part id = `<API message id>:<content block index>`. Streamed blocks know their index from the
// stream event. Complete assistant messages arrive split, one SDK message per content block with the
// same API message id (see test/fixtures), so their index is the count of blocks seen for that id.
// `resumed`: the session's query resumes a transcript, whose saved total the first result already includes.
export function createAdapter(opts: { resumed?: boolean } = {}) {
  let streamingMessageId = "";
  const streamedText = new Map<string, string>();
  // Start time of a streamed thinking block, for its duration (history has no clock).
  const thinkStart = new Map<string, number>();
  const blocksSeen = new Map<string, number>();
  const calls = new Map<string, Call>();
  const denied = new Set<string>();
  // Subagents running in the background: their tool_result is a placeholder, task_notification ends them.
  const background = new Set<string>();
  // Background task ID -> its tool_use_id, for a notification that names only the task.
  const tasks = new Map<string, string>();
  // Background Bash call -> its task output file (GH-442 shells list).
  const outputs = new Map<string, string>();
  // Background inline task calls (GH-1075) whose result is still the placeholder, by call id -> title: running until their notice.
  const inlineBg = new Map<string, string>();
  // Bash mode commands moved to the background (GH-485), by task ID: running until their notice.
  const bashShells = new Map<string, Extract<Part, { type: "bash" }>>();
  // Subagent run ID -> time of its latest message, the end of a run that stopped without a notice.
  const lastSeen = new Map<string, number>();
  // Paths whose original file was already sent: the changes tab needs only the first one.
  const originals = new Set<string>();
  // SDK message uuid -> ids of the parts made from it (assistant blocks, tool results), for a refusal fallback's retraction.
  const partsOf = new Map<string, string[]>();
  // total_cost_usd is cumulative per query; a turn's cost is the difference to the previous result. Undefined = unknown.
  // ponytail: the first turn after a daemon restart shows no cost; the CLI saves the resumed total only in the transcript's cost-state.
  let costTotal: number | undefined = opts.resumed ? undefined : 0;
  // Live compact_boundary waiting for its summary, the synthetic user message that follows it (SDK 0.3.285).
  let compacting: Extract<Part, { type: "compaction" }> | undefined;
  // Bash mode record waiting for its output record.
  let lastBash: Extract<Part, { type: "bash" }> | undefined;

  // Time of the message being converted: its transcript timestamp, else now (live messages carry none).
  let now = 0;
  /** The transcript timestamp of the message being converted; undefined without one. */
  let stamp: number | undefined;
  const startOf = (id: string) => {
    const call = calls.get(id);
    return call?.type === "subagent" ? call.startedAt : now;
  };

  /** `again`: a later end of a run that resumed moves its endedAt, even with the same status. */
  function setStatus(toolUseId: string, status: ToolStatus, again = false): Part[] {
    const call = calls.get(toolUseId);
    if (!call || (call.status === status && !(again && call.type === "subagent"))) return [];
    const next = (call.type === "subagent" || call.startedAt !== undefined) && ENDED.has(status) ? { ...call, status, endedAt: now } : call.type === "tool_call" && call.tool === "Artifact" && status === "done" && stamp !== undefined ? { ...call, status, endedAt: stamp } : { ...call, status };
    calls.set(toolUseId, next);
    return [next];
  }

  /** Marks Bash call `toolUseId` as a foreground task or a background shell (GH-440). */
  function markShell(toolUseId: string, shell: "foreground" | "background"): Part[] {
    const call = calls.get(toolUseId);
    if (call?.type !== "tool_call" || call.tool !== "Bash" || call.shell === shell) return [];
    const next = { ...call, shell, startedAt: call.startedAt ?? now };
    calls.set(toolUseId, next);
    return [next];
  }

  /** A background task's notification (live or from a transcript) ends its call; a resumed run's names the SendMessage call. */
  function taskEnded(taskId: string | undefined, toolUseId: string | undefined, status: string | undefined, summary?: string): Part[] {
    const id = (taskId ? tasks.get(taskId) : undefined) ?? toolUseId;
    // A transcript records a stopped task as "killed" (CLI 2.1.285); live it is "stopped".
    const parts = id ? setStatus(id, status === "completed" ? "done" : status === "stopped" || status === "killed" ? "stopped" : "error", true) : [];
    // The CLI's own endings only ("... failed with exit code N", "... completed (exit code N)"): the command text before them may say anything.
    const m = status === "stopped" || status === "killed" ? null : /(?:failed with exit code (\d+)|completed \(exit code (\d+)\))$/.exec(summary ?? "");
    const code = m?.[1] ?? m?.[2];
    const call = id ? calls.get(id) : undefined;
    if (code === undefined || call?.type !== "tool_call") return parts;
    const next = { ...call, exitCode: Number(code) };
    calls.set(call.id, next);
    return [next];
  }

  /** A background inline task's end notice (GH-1075): the call's result becomes the final result (same part id), as the live card got it. */
  function inlineEnded(n: NonNullable<ReturnType<typeof inlineNotice>>): Part[] {
    const id = n.toolUseId;
    if (!id) return [];
    inlineBg.delete(id);
    const r = n.result ?? { status: NOTICE_STATUS[n.status], text: "", filesChanged: [] };
    return [{ type: "tool_result", id: `${id}:result`, toolUseId: id, output: JSON.stringify({ ...r, background: true }), isError: false }];
  }

  /**
   * Restore: background inline calls whose notice is not in the transcript (the daemon stopped while they ran). Each ends stopped with the
   * orphan flag (its card says so); `id` and `title` let the engine tell the model. Once: the list is cleared.
   */
  function endInline(): { id: string; title: string; part: Extract<Part, { type: "tool_result" }> }[] {
    const out = [...inlineBg].map(([id, title]) => ({ id, title, part: { type: "tool_result" as const, id: `${id}:result`, toolUseId: id, output: JSON.stringify(inlineOrphan()), isError: false } }));
    inlineBg.clear();
    return out;
  }

  /** The daemon delivered the end of background inline run `id` itself (the live notice echo is skipped): its placeholder is no orphan, and the entry goes. */
  function forgetInline(id: string) {
    inlineBg.delete(id);
  }

  /** SendMessage resumed the ended background run of task `taskId`: it runs again in its own subagent part. */
  function resume(taskId: string): Part[] {
    const id = tasks.get(taskId);
    const call = id ? calls.get(id) : undefined;
    if (call?.type !== "subagent" || !ENDED.has(call.status)) return [];
    const { endedAt: _, ...next } = { ...call, status: "running" as const };
    calls.set(call.id, next);
    background.add(call.id);
    return [next];
  }

  // Classifier denials of main-thread calls (GH-711), by tool_use_id; also kept for a denial that arrives before its tool_use.
  type Denial = NonNullable<Extract<Part, { type: "tool_call" }>["denial"]>;
  const denials = new Map<string, Denial>();

  /** The denial with the allow rule Always allow would save (GH-756), when one fits the call. */
  const withRule = (call: Extract<Part, { type: "tool_call" }>, d: Denial): Denial => {
    const rule = alwaysRuleString(call.tool, call.input);
    return rule ? { ...d, rule } : d;
  };

  /** `denial`: the auto mode classifier's (main thread only); the call keeps it with its status. */
  function deny(toolUseId: string, denial?: { by: "classifier"; reason?: string }): Part[] {
    denied.add(toolUseId);
    if (denial) denials.set(toolUseId, denial);
    const before = calls.get(toolUseId);
    const info = denials.get(toolUseId);
    if (before?.type === "tool_call" && info && !before.parentId && !before.denial) calls.set(toolUseId, { ...before, denial: withRule(before, info) });
    const parts = setStatus(toolUseId, "denied");
    const after = calls.get(toolUseId);
    return parts.length || !after || after === before ? parts : [after];
  }

  /** The classifier-denied main-thread call `toolUseId` that is not allowed yet; marks nothing. */
  function deniedCall(toolUseId: string): Extract<Part, { type: "tool_call" }> | undefined {
    const call = calls.get(toolUseId);
    if (call?.type !== "tool_call" || call.status !== "denied" || call.parentId || call.denial?.by !== "classifier" || call.denial.allowed) return undefined;
    return call;
  }

  /** Allow and retry: the classifier-denied main-thread call `toolUseId`, once; marks its part allowed (and `always` for Always allow). */
  function allowRetry(toolUseId: string, always?: "session" | "local"): { call: Extract<Part, { type: "tool_call" }>; parts: Part[] } | undefined {
    const call = deniedCall(toolUseId);
    if (!call?.denial) return undefined;
    const next = { ...call, denial: { ...call.denial, allowed: true as const, ...(always && { always }) } };
    calls.set(toolUseId, next);
    denials.set(toolUseId, next.denial);
    return { call: next, parts: [next] };
  }

  let knownCommands: SDKSlashCommand[] | undefined;
  // Terminal-only names arrive only with system/init, i.e. after the first prompt; until then use the
  // set seen from SDK 0.3.285. ponytail: hardcoded fallback goes stale on SDK upgrades; cache the last
  // init set daemon-wide if that happens.
  let terminalOnly = new Set(["doctor", "color", "focus", "reload-plugins"]);

  /** The full command list (supportedCommands() or a commands_changed push), minus terminal-only commands. */
  function commands(list: SDKSlashCommand[]): Part[] {
    knownCommands = list;
    // Rows can share a name; /name runs the builtin one.
    const byName = new Map<string, SDKSlashCommand>();
    for (const c of list) if (!terminalOnly.has(c.name) && (!byName.has(c.name) || c.builtin)) byName.set(c.name, c);
    const commands = [...byName.values()].map(({ name, description, argumentHint, aliases }) =>
      aliases?.length ? { name, description, argumentHint, aliases } : { name, description, argumentHint },
    );
    return [{ type: "commands", id: "commands", commands }];
  }

  /** Parts from inside a subagent get `parentId` = the subagent's toolUseId. */
  function convert(m: SDKMessage): Part[] {
    const timestamp = (m as { timestamp?: unknown }).timestamp;
    stamp = (typeof timestamp === "string" && Date.parse(timestamp)) || undefined;
    now = stamp ?? Date.now();
    const parts = convertMessage(m);
    if ((m.type === "assistant" || m.type === "user") && m.uuid)
      partsOf.set(m.uuid, parts.flatMap((p) => (m.type === "assistant" || p.type === "tool_result" ? [p.id] : [])));
    const parentId = "parent_tool_use_id" in m ? m.parent_tool_use_id : null;
    if (!parentId) return parts;
    lastSeen.set(parentId, now);
    return parts.map((p) => {
      const tagged = { ...p, parentId };
      if (calls.get(p.id) === p) calls.set(p.id, tagged as Call);
      return tagged;
    });
  }

  function convertMessage(m: SDKMessage): Part[] {
    switch (m.type) {
      case "stream_event": {
        const e = m.event;
        if (e.type === "message_start") streamingMessageId = e.message.id;
        if (e.type === "content_block_start" && e.content_block.type === "tool_use") {
          const { id, name } = e.content_block;
          const call = callPart(id, name, {}, "pending", startOf(id));
          calls.set(id, call);
          return [call];
        }
        if (e.type === "content_block_start" && e.content_block.type === "thinking") thinkStart.set(`${streamingMessageId}:${e.index}`, now);
        if (e.type !== "content_block_delta") return [];
        const id = `${streamingMessageId}:${e.index}`;
        if (e.delta.type === "text_delta") {
          const text = (streamedText.get(id) ?? "") + e.delta.text;
          streamedText.set(id, text);
          return [{ type: "assistant_text", id, text, streaming: true }];
        }
        if (e.delta.type === "thinking_delta") {
          const text = (streamedText.get(id) ?? "") + e.delta.thinking;
          if (!thinkStart.has(id)) thinkStart.set(id, now);
          streamedText.set(id, text);
          // With thinking display "omitted" the deltas are empty; nothing to show.
          return text ? [{ type: "thinking", id, text, streaming: true }] : [];
        }
        return [];
      }
      case "assistant": {
        const msgId = m.message.id;
        const failed: Part[] = m.error === "authentication_failed" ? [{ type: "raw", id: `${m.uuid ?? msgId}:error`, message: { error: m.error } }] : [];
        return [...failed, ...m.message.content.flatMap((block): Part[] => {
          const index = blocksSeen.get(msgId) ?? 0;
          blocksSeen.set(msgId, index + 1);
          const id = `${msgId}:${index}`;
          if (block.type === "text") {
            streamedText.delete(id);
            return [{ type: "assistant_text", id, text: block.text, streaming: false }];
          }
          if (block.type === "thinking") {
            streamedText.delete(id);
            const t0 = thinkStart.get(id);
            thinkStart.delete(id);
            return block.thinking ? [{ type: "thinking", id, text: block.thinking, streaming: false, ...(t0 !== undefined && { durationMs: Math.max(0, now - t0) }) }] : [];
          }
          if (block.type === "redacted_thinking") return [];
          if (block.type === "tool_use") {
            const call = callPart(block.id, block.name, block.input, denied.has(block.id) ? "denied" : "running", startOf(block.id));
            const early = denials.get(block.id);
            if (early && call.type === "tool_call" && !m.parent_tool_use_id) call.denial = withRule(call, early);
            calls.set(block.id, call);
            const todos = (block.input as { todos?: TodoItem[] }).todos;
            if (block.name !== "TodoWrite" || m.parent_tool_use_id || !Array.isArray(todos)) return [call];
            return [call, { type: "todo_update", id: `${block.id}:todos`, items: todos }];
          }
          return [{ type: "raw", id, message: block }];
        })];
      }
      case "user": {
        const content = m.message.content;
        const id = m.uuid ?? crypto.randomUUID();
        // is_meta: a meta queued_command attachment (a subagent's hand-back) as getSessionMessages() returns it.
        const synthetic = m.isSynthetic === true || (m as { isMeta?: boolean }).isMeta === true || (m as { is_meta?: boolean }).is_meta === true;
        const boundary = compacting;
        compacting = undefined;
        if (typeof content === "string") {
          // Transcript: isCompactSummary; live: the synthetic message right after the boundary.
          if ((m as { isCompactSummary?: boolean }).isCompactSummary) return [{ type: "compaction", id, summary: content }];
          if (synthetic && boundary) return [{ ...boundary, summary: content }];
          if (content.startsWith("<task-notification>")) {
            const inline = inlineNotice(content);
            if (inline) return inlineEnded(inline);
            const tags = new Map([...content.matchAll(NOTIFICATION_TAG)].map((t) => [t[1], t[2]]));
            const shell = bashShells.get(tags.get("task-id") ?? "");
            if (shell) {
              bashShells.delete(tags.get("task-id")!);
              const out = BASH_OUTPUT.exec(content.slice(content.indexOf("</task-notification>") + 20).trim());
              const code = /(?:failed with exit code (\d+)|completed \(exit code (\d+)\))$/.exec(tags.get("summary") ?? "");
              const st = tags.get("status");
              return [{ ...shell, status: st === "completed" ? "done" : st === "killed" || st === "stopped" ? "stopped" : "error", ...(code && { exitCode: Number(code[1] ?? code[2]) }), ...(out && { stdout: unescapeBash(out[1]!), stderr: unescapeBash(out[2] ?? "") }) }];
            }
            return taskEnded(tags.get("task-id"), tags.get("tool-use-id"), tags.get("status"), tags.get("summary"));
          }
          if (synthetic) return [];
          const input = BASH_INPUT.exec(content);
          if (input) return [(lastBash = { type: "bash", id, command: input[1]!, stdout: "", stderr: "", status: "done" })];
          const out = BASH_OUTPUT.exec(content);
          if (out) {
            const exitCode = out[3] ? Number(out[3]) : undefined;
            const part: Part = {
              ...(lastBash ?? { type: "bash", id, command: "" }),
              stdout: unescapeBash(out[1]!.replace(/^<persisted-output>\n?([\s\S]*?)\n?<\/persisted-output>\s*$/, "$1")),
              stderr: unescapeBash(out[2] ?? ""),
              status: STOPPED.test(out[2] ?? "") && (exitCode ?? 0) >= 128 ? "stopped" : exitCode ? "error" : "done",
              ...(exitCode !== undefined ? { exitCode } : {}),
            };
            lastBash = undefined;
            const moved = part.type === "bash" ? BASH_BACKGROUNDED.exec(part.stdout) : null;
            if (moved && part.type === "bash") {
              const p = { ...part, status: "running" as const, shell: "background" as const };
              bashShells.set(moved[1]!, p);
              return [p];
            }
            return [part];
          }
          return userString(id, content, stamp);
        }
        const parts: Part[] = [];
        const rest = content.filter((b) => {
          if (b.type !== "tool_result") return true;
          const isError = b.is_error ?? false;
          const output =
            Array.isArray(b.content) && b.content.every((c) => c.type === "text")
              ? b.content.map((c) => c.text).join("\n")
              : b.content;
          const result: Part = { type: "tool_result", id: `${b.tool_use_id}:result`, toolUseId: b.tool_use_id, output, isError };
          const call = calls.get(b.tool_use_id);
          const path = call?.type === "tool_call" ? (call.input as { file_path?: unknown }).file_path : undefined;
          const original = (m.tool_use_result as { originalFile?: unknown } | undefined)?.originalFile;
          if (typeof path === "string" && (typeof original === "string" || original === null) && !originals.has(path)) {
            originals.add(path);
            result.original = original;
          }
          parts.push(result);
          if (call?.type === "tool_call" && call.tool === INLINE_TASK_TOOL && isInlinePlaceholder(output)) inlineBg.set(b.tool_use_id, inlineTitle(call.input));
          // Only the tools' own results: any other output may quote these texts.
          const resumed = typeof output === "string" && call?.type === "tool_call" && call.tool === "SendMessage" ? RESUMED.exec(output) : null;
          if (resumed) parts.push(...resume(resumed[1]!));
          const launched = typeof output === "string" && call?.type === "subagent" ? ASYNC_LAUNCHED.exec(output) : null;
          if (launched) {
            background.add(b.tool_use_id);
            tasks.set(launched[1]!, b.tool_use_id);
          }
          const shell = typeof output === "string" && call?.type === "tool_call" && call.tool === "Bash" ? SHELL_PLACEHOLDER.exec(output) : null;
          // Live: the task_started / task_updated before it marked the call; replay only (no tool_use_result): the text marks it.
          if (shell && call?.type === "tool_call" && (call.shell === "background" || m.tool_use_result === undefined)) {
            outputs.set(b.tool_use_id, shell[2]!);
            background.add(b.tool_use_id);
            tasks.set(shell[1]!, b.tool_use_id);
            parts.push(...markShell(b.tool_use_id, "background"));
          }
          // A stopped run's tool_result is an error ("Agent stopped"); it stays stopped.
          // Restore: the transcript has no permission_denied entry, only the classifier's error text.
          if (isError && typeof output === "string" && output.startsWith(CLASSIFIER_DENIAL_PREFIX) && call?.type === "tool_call" && !m.parent_tool_use_id && !denied.has(b.tool_use_id)) {
            const reason = CLASSIFIER_REASON.exec(output)?.[1];
            parts.push(...deny(b.tool_use_id, { by: "classifier", ...(reason && { reason }) }));
          }
          if (!background.has(b.tool_use_id) && call?.status !== "stopped")
            parts.push(...setStatus(b.tool_use_id, denied.has(b.tool_use_id) ? "denied" : isError ? "error" : "done"));
          return false;
        });
        if (rest.length === 0 || synthetic) return parts;
        if (rest.length === 1 && rest[0]!.type === "text" && INTERRUPTED.test(rest[0]!.text)) return [...parts, { type: "turn_interrupted", id }];
        if (rest.every((b) => b.type === "text" || (b.type === "image" && b.source.type === "base64"))) {
          const text = rest.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
          const images = rest.flatMap((b) =>
            b.type === "image" && b.source.type === "base64" ? [`data:${b.source.media_type};base64,${b.source.data}`] : [],
          );
          return [...parts, { type: "user_text", id, text, images, ...(stamp !== undefined && { at: stamp }) }];
        }
        return [...parts, { type: "raw", id, message: m }];
      }
      case "result": {
        const total = m.total_cost_usd;
        // A lower total: the CLI started over (a resume without a saved total, /clear).
        const costUsd = costTotal === undefined ? undefined : total >= costTotal ? total - costTotal : total;
        costTotal = total;
        const u = m.usage;
        // The CLI's own turn after a background task notification, and a /clear, end with a result of no tokens: no footer for
        // them and a shouldQuery:false append (bash mode); a resumed total is no reason to show one.
        const empty = !m.is_error && u.input_tokens === 0 && u.output_tokens === 0 && !u.cache_read_input_tokens && !u.cache_creation_input_tokens;
        return [
          ...(m.permission_denials ?? []).flatMap((d) => deny(d.tool_use_id)),
          // An aborted turn has its turn_interrupted instead.
          ...(ABORTED.has(m.terminal_reason ?? "") || empty ? [] : [{
            type: "turn_result",
            id: m.uuid,
            durationMs: m.duration_ms,
            costUsd,
            usage: {
              inputTokens: m.usage.input_tokens,
              outputTokens: m.usage.output_tokens,
              cacheReadTokens: m.usage.cache_read_input_tokens ?? 0,
              cacheCreationTokens: m.usage.cache_creation_input_tokens ?? 0,
            },
            isError: m.is_error,
          } satisfies Part]),
        ];
      }
      default:
        if (m.type === "prompt_suggestion") return [{ type: "prompt_suggestion", id: "prompt_suggestion", text: m.suggestion }];
        if (m.type === "system" && m.subtype === "commands_changed") return commands(m.commands);
        if (m.type === "system" && m.subtype === "init") {
          terminalOnly = new Set(m.terminal_slash_commands);
          return knownCommands ? commands(knownCommands) : [];
        }
        if (m.type === "system" && m.subtype === "permission_denied") {
          const a = m as { decision_reason_type?: string; decision_reason?: string; agent_id?: string };
          return a.decision_reason_type === "classifier" && !a.agent_id ? deny(m.tool_use_id, { by: "classifier", ...(a.decision_reason && { reason: a.decision_reason }) }) : deny(m.tool_use_id);
        }
        if (m.type === "system" && m.subtype === "compact_boundary") {
          compacting = { type: "compaction", id: m.uuid, trigger: m.compact_metadata.trigger };
          return [compacting];
        }
        if (m.type === "system" && m.subtype === "task_started") {
          // A known task: SendMessage resumed its run; tool_use_id is the SendMessage call, whose card ends at its tool_result.
          if (tasks.has(m.task_id)) return resume(m.task_id);
          if (m.is_backgrounded && m.tool_use_id) background.add(m.tool_use_id);
          if (m.tool_use_id) tasks.set(m.task_id, m.tool_use_id);
          return m.tool_use_id && m.task_type === "local_bash" ? markShell(m.tool_use_id, m.is_backgrounded ? "background" : "foreground") : [];
        }
        // A foreground task moved to the background (Run in background, a timeout): its tool_result is a placeholder now.
        if (m.type === "system" && m.subtype === "task_updated") {
          const id = tasks.get(m.task_id);
          if (!id || !m.patch.is_backgrounded) return [];
          background.add(id);
          return markShell(id, "background");
        }
        if (m.type === "system" && m.subtype === "task_notification") return taskEnded(m.task_id, m.tool_use_id, m.status, m.summary);
        // Claude Code's banners: "info" only in its transcript mode, "notice" gray, the rest prominent. Progress notices of one
        // tool call (tool_use_id) share one line.
        if (m.type === "system" && m.subtype === "informational")
          return m.level === "info" ? [] : [{ type: "notice", id: m.tool_use_id ? `${m.tool_use_id}:notice` : m.uuid, level: m.level === "notice" ? "notice" : "warning", text: m.content }];
        if (m.type === "system" && m.subtype === "model_refusal_fallback") {
          // The refused partial answer: the CLI asks hosts to remove these messages.
          const partIds = (m.retracted_message_uuids ?? []).flatMap((u) => partsOf.get(u) ?? []);
          const notice: Part = { type: "notice", id: m.uuid, level: "warning", text: m.content };
          return partIds.length ? [notice, { type: "retract", id: `${m.uuid}:retract`, partIds }] : [notice];
        }
        if (m.type === "system" && m.subtype === "model_refusal_no_fallback") return [{ type: "notice", id: m.uuid, level: "warning", text: m.content }];
        // Retrying a login that failed is no news: the assistant message that ends the turn carries the error (and the login button).
        if (m.type === "system" && m.subtype === "api_retry" && (m as { error?: unknown }).error === "authentication_failed") return [];
        if (IGNORED.has(m.type) || IGNORED.has(`${m.type}:${"subtype" in m ? m.subtype : ""}`)) return [];
        return [{ type: "raw", id: ("uuid" in m && m.uuid) || crypto.randomUUID(), message: m }];
    }
  }

  /** The user edited the call's input before accepting it (permission panel); later updates keep the applied input. */
  function edit(toolUseId: string, input: unknown): Part[] {
    const call = calls.get(toolUseId);
    if (call?.type !== "tool_call") return [];
    const next = { ...call, input, editedByUser: true };
    calls.set(toolUseId, next);
    return [next];
  }

  /** Calls still pending or running. */
  function openCalls(): Call[] {
    return [...calls.values()].filter((c) => !ENDED.has(c.status));
  }

  /**
   * Ends every call still pending or running as stopped (a run at its last message): no query runs it any more. `keep`: only
   * the parts, the calls stay open here (a /clear hands them to a new session; the old one shows them stopped).
   */
  function endCalls(keep = false): Part[] {
    const ended: Part[] = openCalls().map((c) => {
      const next: Call = c.type === "subagent" ? { ...c, status: "stopped", endedAt: lastSeen.get(c.id) ?? c.startedAt } : { ...c, status: "stopped" };
      if (!keep) calls.set(c.id, next);
      return next;
    });
    for (const b of bashShells.values()) ended.push({ ...b, status: "stopped" });
    if (!keep) bashShells.clear();
    return ended;
  }

  /** The call that started background task `taskId` (its Agent call for a subagent run, also after SendMessage resumed it). */
  const taskCall = (taskId: string) => tasks.get(taskId);

  /** The task output file of background Bash call `toolUseId` (from its placeholder result). */
  const outputFile = (toolUseId: string) => outputs.get(toolUseId);

  /** deny: marks a tool call denied now; its later tool_result keeps status denied. */
  return { allowRetry, deniedCall, convert, commands, deny, edit, endCalls, endInline, forgetInline, openCalls, outputFile, taskCall };
}
