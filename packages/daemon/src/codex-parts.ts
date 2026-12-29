// Codex thread items as claude-ui Parts (docs/spec.md "Codex engine"): one stateful mapper for the live events and the stored turns.
import { isDeepStrictEqual } from "node:util";
import { inlineNotice, inlinePlaceholderOf, type Part, type ToolStatus } from "@claude-ui/protocol";
import { toolName } from "./codex-tools.ts";
import { INLINE_LOST, INLINE_STOPPED, INLINE_TOOL } from "./inline-types.ts";
import { FORK_TOOL } from "./opencode-fork.ts";

type Json = Record<string, any>;
type ToolCall = Extract<Part, { type: "tool_call" }>;
type Call = { calls: ToolCall[]; item: Json };

const REFUSED = "The call was refused.";
const RETRY_REFUSED = "The retry without sandbox was refused. The first run in the sandbox did execute.";

/** The words of a POSIX shell line, when every character of it is literal: undefined when a shell would expand, split or redirect. */
function words(line: string): string[] | undefined {
  const out: string[] = [];
  let word: string | undefined;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === " ") {
      if (word !== undefined) out.push(word);
      word = undefined;
      continue;
    }
    word ??= "";
    if (c === "'") {
      const end = line.indexOf("'", i + 1);
      if (end < 0) return undefined;
      word += line.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      for (i++; line[i] !== '"'; i++) {
        let d = line[i];
        if (d === undefined || d === "$" || d === "`") return undefined;
        if (d === "\\" && /["\\$`\n]/.test(line[i + 1] ?? "")) d = line[++i] === "\n" ? "" : line[i];
        word += d;
      }
    } else if (c === "\\" && line[i + 1] !== undefined && line[i + 1] !== "\n") word += line[++i];
    else if (/[\w\-./=:,@%+]/.test(c)) word += c;
    else return undefined;
  }
  if (word !== undefined) out.push(word);
  return out;
}

/**
 * A command as Codex runs it (`/bin/zsh -lc '…'`) without its shell; as it is when that is not exactly the script of one shell.
 * Never Codex's `commandActions`: they leave out parts of the command.
 */
export function commandText(item: { command?: string }): string {
  const command = item.command ?? "";
  const w = words(command);
  return w?.length === 3 && /(^|\/)(ba|z|da)?sh$/.test(w[0]!) && /^-l?c$/.test(w[1]!) ? w[2]! : command;
}

/** A diff without the line that Codex appends for a moved file. */
export const hunksOf = (diff: string) => diff.replace(/\n\nMoved to: [^\n]*\n?$/, "");

/** The old and new text of a unified diff's hunks. */
export function toEdit(diff: string): { old_string: string; new_string: string } {
  const before: string[] = [];
  const after: string[] = [];
  let inHunk = false;
  for (const line of hunksOf(diff).replace(/\n$/, "").split("\n")) {
    if (line.startsWith("@@")) inHunk = true;
    else if (!inHunk || line.startsWith("\\")) continue;
    else if (line.startsWith("-")) before.push(line.slice(1));
    else if (line.startsWith("+")) after.push(line.slice(1));
    else (before.push(line.slice(1)), after.push(line.slice(1)));
  }
  return { old_string: before.join("\n"), new_string: after.join("\n") };
}

/** The tool call of one file of a `fileChange` item. */
function fileCall(change: Json): { tool: string; input: Json; done: string } {
  const path: string = change.path;
  const moved: string | undefined = change.kind?.move_path ?? undefined;
  if (change.kind?.type === "add") return { tool: "Write", input: { file_path: path, content: change.diff }, done: `File created successfully at: ${path}` };
  if (change.kind?.type === "delete") return { tool: "Edit", input: { file_path: path, old_string: change.diff, new_string: "" }, done: `Deleted ${path}` };
  return { tool: "Edit", input: { file_path: moved ?? path, ...toEdit(change.diff) }, done: moved ? `Moved ${path} to ${moved}` : `Updated ${path}` };
}

const failureOf = (item: Json): string => {
  const text = item.error?.message ?? item.error ?? "The call failed.";
  return typeof text === "string" ? text : JSON.stringify(text);
};
/** `v` with each string of it through `f`. */
const deep = (v: unknown, f: (s: string) => string): unknown =>
  typeof v === "string" ? f(v) : Array.isArray(v) ? v.map((x) => deep(x, f)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x, f)])) : v;

/** The row of an item about a subagent. */
export type AgentRow = { tool: string; input: Json };
/** Items about a subagent: their row has the name other engines give it. */
export const SUBAGENT_ITEMS = new Set(["collabAgentToolCall", "subAgentActivity"]);
/** A call of the `fork` tool: its card is the run (docs/spec.md "Fork runs"). */
export const isFork = (item: Json) => item.type === "dynamicToolCall" && toolName(item.namespace, item.tool) === FORK_TOOL;

/** A call of the `inline_task` tool: the call shows the run (docs/spec.md "Inline tasks"). */
export const isInline = (item: Json) => item.type === "dynamicToolCall" && toolName(item.namespace, item.tool) === INLINE_TOOL;

/** The id of a message that is the end notice of a background inline task, before the id of the task. */
export const INLINE_NOTICE = "inline-notice:";

const stamp = (turn: Json) => `${turn.id}:${turn.status}:${turn.items?.length}`;

export class CodexMapper {
  /**
   * `redact`: for what Codex itself says about a failed call; not for the output of a tool, nor for what the model wrote.
   * `onAgent`: shows an item about a subagent itself (codex-agents.ts), or gives its row. Without it: the row `Agent`.
   */
  constructor(
    private readonly redact: (text: string) => string,
    private readonly onAgent?: (item: Json, completed: boolean, status: ToolStatus) => Part[] | AgentRow | undefined,
  ) {}

  /** Prompts sent here: their `user_text` is shown already. */
  readonly own = new Set<string>();
  /** Turns that are shown and over: a later read of the thread leaves them out. */
  readonly shown = new Set<string>();
  /** The last turn as it was shown while Codex had stored no end of it. */
  private open?: string;
  /** The running turn is a `/compact` of the user. */
  manualCompact = false;
  /** A review runs: its own `userMessage` is Codex's, not the user's. */
  private reviewing = false;
  /** The text of a review that no answer has repeated yet. */
  private findings?: { id: string; text: string };
  private readonly text = new Map<string, { type: "assistant_text" | "thinking"; parts: string[] }>();
  private readonly calls = new Map<string, Call>();
  private readonly outputs = new Map<string, string>();
  private readonly running = new Map<string, Json>();
  private readonly refused = new Set<string>();
  /** Commands that ran in the sandbox and whose retry without it was refused. */
  private readonly retryRefused = new Set<string>();
  private readonly denials = new Map<string, ToolCall["denial"]>();
  private readonly stopping = new Set<string>();
  private readonly over = new Set<string>();
  /** Answers of stopped calls of daemon tools: Codex keeps none for a call that it interrupted. */
  private readonly answers = new Map<string, string>();
  private readonly background = new Set<string>();
  /** Calls of `inline_task` that run in the background, by the title of the run, until their result is known. */
  readonly placeholders = new Map<string, string>();

  event(method: string, p: Json): Part[] {
    switch (method) {
      case "item/started":
        return this.item(p.item, false);
      case "item/completed":
        return this.item(p.item, true);
      case "item/agentMessage/delta":
      case "item/plan/delta":
        return this.delta(p.itemId, "assistant_text", 0, p.delta);
      case "item/reasoning/summaryTextDelta":
        return this.delta(p.itemId, "thinking", p.summaryIndex ?? 0, p.delta);
      case "item/commandExecution/outputDelta":
        return this.shellDelta(p.itemId, p.delta);
      case "item/autoApprovalReview/completed":
        return this.review(p);
      default:
        return [];
    }
  }

  /** The stored turns that are not shown as they are now. */
  unseen(turns: Json[]): Json[] {
    return turns.filter((turn) => !this.shown.has(turn.id) && this.open !== stamp(turn));
  }

  /** The stored turns of a thread that are not shown yet, with the part ids of the live run. */
  history(turns: Json[]): Part[] {
    const reviews = new Set(turns.filter((turn) => turn.items?.some((i: Json) => i.type === "enteredReviewMode")).map((turn) => turn.id));
    return turns.flatMap((turn, n): Part[] => {
      // The turn a review runs in holds only the prompt that Codex made for it.
      if (turn.rootTurnId !== turn.id && reviews.has(turn.rootTurnId)) this.shown.add(turn.id);
      if (this.shown.has(turn.id)) return [];
      // Codex stores no end of the last turn: another Codex still runs it, or was killed. Its parts come again with the next read.
      const open = n === turns.length - 1 && (turn.status === "inProgress" || (turn.status === "interrupted" && turn.completedAt === null));
      if (open) this.open = stamp(turn);
      else this.shown.add(turn.id);
      // A compaction of Codex's own stands in the turn of a prompt.
      this.manualCompact = turn.items?.length === 1;
      const parts = [...(turn.items ?? []).flatMap((item: Json) => this.item(item, true, true)), ...this.unrepeated()];
      this.manualCompact = false;
      this.reviewing = false;
      if (turn.status === "failed") parts.push({ type: "notice", id: `error:${turn.id}`, level: "warning", text: turn.error?.message ?? "The turn failed." });
      if (turn.status === "interrupted" && !open) parts.push({ type: "turn_interrupted", id: `interrupted:${turn.id}` });
      return parts;
    });
  }

  /** The daemon refused the call: its cards show as denied from now on. */
  deny(itemId: string): Part[] {
    this.refused.add(itemId);
    return this.again(itemId);
  }

  /** The user or the mode refused a retry without sandbox: the call ran once, it is not denied. */
  ran(itemId: string) {
    this.retryRefused.add(itemId);
  }

  /** What a stopped call of a daemon tool did: it shows on its card, at once when the call ended before. */
  answered(itemId: string, text: string): Part[] {
    this.answers.set(itemId, text);
    this.placeholders.delete(itemId);
    return this.running.has(itemId) ? [] : this.result(itemId);
  }

  /** The end of the background inline task of this call: its result shows on the card. */
  inlineEnd(callId: string, result: object): Part[] {
    return this.answered(callId, this.readable(JSON.stringify({ ...result, background: true })));
  }

  private result(itemId: string): Part[] {
    const output = this.answers.get(itemId);
    return output === undefined || !this.calls.has(itemId) ? [] : [{ type: "tool_result", id: `${itemId}:result`, toolUseId: itemId, output, isError: false }];
  }

  /** Stop: a command that ends now was stopped, it did not fail. */
  stop(itemId: string) {
    this.stopping.add(itemId);
  }

  /** Codex answered that it ended the command; the completion of the item comes later. */
  stopped(itemId: string) {
    this.over.add(itemId);
  }

  call(itemId: string): ToolCall | undefined {
    return this.calls.get(itemId)?.calls[0];
  }

  /** The changes of a `fileChange` item. */
  changes(itemId: string): Json[] {
    const item = this.calls.get(itemId)?.item;
    return item?.type === "fileChange" ? (item.changes ?? []) : [];
  }

  /** The running call of an MCP tool with these arguments: an elicitation names no item. Without arguments: the only running call of the tool. */
  mcpCall(tool: string, args?: unknown): string | undefined {
    const found = [...this.running].filter(([, i]) => i.type === "mcpToolCall" && `mcp__${i.server}__${i.tool}` === tool && (args === undefined || isDeepStrictEqual(i.arguments ?? {}, args)));
    return args !== undefined || found.length === 1 ? found[0]?.[0] : undefined;
  }

  runningCommands(): { itemId: string; command: string }[] {
    return [...this.running].filter(([id, i]) => i.type === "commandExecution" && !this.over.has(id)).map(([itemId, i]) => ({ itemId, command: commandText(i) }));
  }

  output(itemId: string): string | undefined {
    return this.outputs.get(itemId);
  }

  /** The turn ended: open streams end; a command that still runs goes on in the background, anything else stopped. */
  endTurn(): Part[] {
    const out: Part[] = this.unrepeated();
    this.manualCompact = false;
    this.reviewing = false;
    for (const [id, t] of this.text) {
      const text = t.parts.join("\n\n");
      if (text) out.push({ type: t.type, id, text, streaming: false });
    }
    this.text.clear();
    for (const [id, item] of [...this.running]) {
      if (item.type === "commandExecution") {
        // A Stop is ending it: its own completion follows.
        if (this.stopping.has(id)) continue;
        this.background.add(id);
        if (item.source !== "userShell") out.push(...this.again(id));
      } else {
        this.running.delete(id);
        out.push(...this.again(id).map((c): Part => (this.refused.has(id) ? c : ({ ...c, status: "stopped" }) as Part)), ...this.result(id));
      }
    }
    return out;
  }

  /** The process ended: nothing runs any more. */
  lost(): Part[] {
    const out = this.endTurn();
    const stopped: Part[] = [];
    for (const [id, item] of this.running) {
      if (item.source === "userShell") stopped.push({ type: "bash", id, command: commandText(item), stdout: this.outputs.get(id) ?? "", stderr: "", status: "stopped" });
      else stopped.push(...(this.calls.get(id)?.calls ?? []).map((c): Part => ({ ...c, status: "stopped" })));
    }
    this.running.clear();
    this.background.clear();
    return [...out, ...stopped];
  }

  private unrepeated(): Part[] {
    const found = this.findings;
    this.findings = undefined;
    return found ? [{ type: "assistant_text", id: found.id, text: found.text, streaming: false }] : [];
  }

  private again(id: string): Part[] {
    return (this.calls.get(id)?.calls ?? []).map((c): Part => {
      const denial = this.denials.get(c.id);
      const next = { ...c, ...(this.refused.has(id) && { status: "denied" as const }), ...(denial && { denial }), ...(this.background.has(id) && { shell: "background" as const }) };
      return next;
    });
  }

  private delta(id: string, type: "assistant_text" | "thinking", index: number, delta: string): Part[] {
    const t = this.text.get(id) ?? { type, parts: [] };
    this.text.set(id, t);
    while (t.parts.length <= index) t.parts.push("");
    t.parts[index] += delta;
    return [{ type, id, text: t.parts.filter(Boolean).join("\n\n"), streaming: true }];
  }

  private shellDelta(id: string, delta: string): Part[] {
    this.outputs.set(id, (this.outputs.get(id) ?? "") + delta);
    const item = this.running.get(id);
    return item?.source === "userShell" ? [this.bash(item, "running")] : [];
  }

  private bash(item: Json, status: "running" | "done" | "error" | "stopped"): Part {
    const exit = typeof item.exitCode === "number" ? item.exitCode : undefined;
    return { type: "bash", id: item.id, command: commandText(item), stdout: item.aggregatedOutput ?? this.outputs.get(item.id) ?? "", stderr: "", status, ...(exit !== undefined && { exitCode: exit }) };
  }

  private review(p: Json): Part[] {
    if (p.review?.status !== "denied") return [];
    if (!p.targetItemId || !this.calls.has(p.targetItemId))
      return [{ type: "notice", id: `review:${p.reviewId}`, level: "warning", text: `Codex's reviewer denied a call: ${p.review.rationale ?? "no reason"}` }];
    for (const c of this.calls.get(p.targetItemId)!.calls) this.denials.set(c.id, { by: "classifier", ...(p.review.rationale && { reason: p.review.rationale }) });
    this.refused.add(p.targetItemId);
    return this.again(p.targetItemId);
  }

  private status(item: Json, completed: boolean, ended: boolean): ToolStatus {
    if (this.retryRefused.has(item.id) && completed) return "error";
    if (this.refused.has(item.id) || item.status === "declined") return "denied";
    if (this.stopping.has(item.id) && completed) return "stopped";
    if (item.status === "failed") return "error";
    if (item.status === "inProgress") return ended ? "stopped" : "running";
    if (!item.status) return completed ? "done" : "running";
    return item.type === "commandExecution" && item.exitCode ? "error" : "done";
  }

  /** The answer of a daemon tool. */
  private answer(item: Json, status: ToolStatus): string {
    const text = this.answers.get(item.id) ?? (item.contentItems ?? []).map((c: Json) => c.text ?? JSON.stringify(c)).join("\n");
    if (!isInline(item)) return text;
    // Codex keeps no answer of a call that it interrupted, or that ran when it crashed; the page reads the result as JSON.
    if (!text) return status === "stopped" ? INLINE_STOPPED : status === "error" ? INLINE_LOST : text;
    const task = this.answers.has(item.id) ? undefined : inlinePlaceholderOf(text);
    if (task) this.placeholders.set(item.id, task.title);
    return this.readable(text);
  }

  /** The result of an inline task. Codex keeps it for the model: an old one can hold a credential that is known only now. */
  private readable(text: string): string {
    try {
      const r = JSON.parse(text) as Json;
      return typeof r?.error === "string" ? JSON.stringify({ ...r, error: this.redact(r.error) }) : text;
    } catch {
      return this.redact(text);
    }
  }

  private item(item: Json, completed: boolean, ended = false): Part[] {
    const id: string = item.id;
    switch (item.type) {
      case "userMessage": {
        const key: string = item.clientId ?? id;
        if (this.own.has(key) || (this.reviewing && !item.clientId)) return [];
        const content: Json[] = item.content ?? [];
        const text = content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
        if (key.startsWith(INLINE_NOTICE)) {
          const end = ended ? inlineNotice(text) : undefined;
          return end?.result ? this.inlineEnd(end.toolUseId, end.result) : [];
        }
        const images = content.filter((c) => c.type === "image").map((c) => c.url as string);
        return text || images.length ? [{ type: "user_text", id: key, text, images, ...(item.startedAtMs && { at: item.startedAtMs }) }] : [];
      }
      case "agentMessage":
      case "plan":
      case "reasoning": {
        const type = item.type === "reasoning" ? "thinking" : "assistant_text";
        if (!completed) return [];
        if (type === "assistant_text") this.findings = undefined;
        const streamed = this.text.get(id);
        this.text.delete(id);
        const text: string = (item.type === "reasoning" ? (item.summary ?? []).filter(Boolean).join("\n\n") : item.text) || streamed?.parts.join("\n\n") || "";
        return text ? [{ type, id, text, streaming: false }] : [];
      }
      case "contextCompaction":
        return completed ? [{ type: "compaction", id, trigger: this.manualCompact ? "manual" : "auto" }] : [];
      case "enteredReviewMode":
        this.reviewing = true;
        return completed ? [{ type: "notice", id, level: "notice", text: "Review started" }] : [];
      case "exitedReviewMode":
        this.reviewing = false;
        if (completed && item.review) this.findings = { id, text: item.review };
        return [];
      case "hookPrompt":
      case "sleep":
      case "functionCallOutput":
        return [];
    }
    const status = this.status(item, completed, ended);
    const agent = SUBAGENT_ITEMS.has(item.type) || isFork(item) ? this.onAgent?.(item, completed, status) : undefined;
    if (Array.isArray(agent)) return agent;
    if (status === "running") this.running.set(id, item);
    else this.running.delete(id);
    if (item.type === "commandExecution" && item.source === "userShell") return [this.bash(item, status === "running" ? "running" : status === "done" ? "done" : status === "error" ? "error" : "stopped")];

    let calls: { id: string; tool: string; input: unknown; result: unknown }[];
    switch (item.type) {
      case "commandExecution":
        let result: string = item.aggregatedOutput ?? this.outputs.get(id) ?? "";
        if (this.retryRefused.has(id)) result = [result.replace(/\n+$/, ""), RETRY_REFUSED].filter(Boolean).join("\n\n");
        calls = [{ id, tool: "Bash", input: { command: commandText(item), ...(item.cwd && { cwd: item.cwd }) }, result }];
        break;
      case "fileChange":
        calls = (item.changes ?? []).map((change: Json, n: number) => {
          const { tool, input, done } = fileCall(change);
          return { id: n ? `${id}:${n}` : id, tool, input, result: status === "done" ? done : "The change failed." };
        });
        break;
      case "mcpToolCall":
        calls = [{ id, tool: `mcp__${item.server}__${item.tool}`, input: item.arguments ?? {}, result: item.result ? (item.result.content ?? []).map((c: Json) => c.text ?? JSON.stringify(c)).join("\n") : this.redact(failureOf(item)) }];
        break;
      case "dynamicToolCall":
        calls = [{ id, tool: toolName(item.namespace, item.tool), input: item.arguments ?? {}, result: this.answer(item, status) }];
        break;
      case "webSearch":
        calls = [{ id, tool: "WebSearch", input: { query: item.query ?? "" }, result: "" }];
        break;
      case "imageView":
        calls = [{ id, tool: "Read", input: { file_path: item.path }, result: "" }];
        break;
      default: {
        // An item this version does not know is shown, never dropped.
        const { id: _, type, status: __, startedAtMs: ___, completedAtMs: ____, ...rest } = item;
        // The errors of its subagents stand in `agentsStates`.
        for (const key of ["error", "agentsStates"]) if (rest[key]) rest[key] = deep(rest[key], this.redact);
        calls = [{ id, tool: agent?.tool ?? (SUBAGENT_ITEMS.has(type) ? "Agent" : String(type)), input: agent?.input ?? rest, result: "" }];
      }
    }
    const background = this.background.has(id);
    const parts: ToolCall[] = calls.map((c) => ({ type: "tool_call", id: c.id, toolUseId: c.id, tool: c.tool, input: c.input, status }));
    this.calls.set(id, { calls: parts, item });
    const out = this.again(id);
    if (status !== "running") {
      if (background) this.background.delete(id);
      const isError = status === "denied" || status === "error";
      for (const c of calls) out.push({ type: "tool_result", id: `${c.id}:result`, toolUseId: c.id, // The answer of a daemon tool says why.
        output: status === "denied" ? (item.type === "dynamicToolCall" && c.result) || REFUSED : c.result, isError });
    }
    return out;
  }
}
