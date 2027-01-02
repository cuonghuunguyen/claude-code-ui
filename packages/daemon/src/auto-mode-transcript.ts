// The transcript and the action the auto mode classifier reads (GH-1195), as JSONL it treats as data. One JSON.stringify'd record per line (a user text is `{"user": …}`, a tool call `{"tool": name, "input": …}`: a tool named `user` cannot look like a user record): an embedded newline is
// escaped, so a user text or a command can never forge a second record. Only user text and the *inputs* of the main agent's tool calls go in: never assistant text,
// tool output or a subagent's steps. Built from the session's parts (the daemon's own part index), so both OpenCode adapters share it.
import { ORCHESTRATION_KEEPWARM, ORCHESTRATION_NOTICE, PEER_LINK, PEER_MESSAGE, type Part } from "@claude-ui/protocol";

export type TranscriptPart = Extract<Part, { type: "user_text" | "tool_call" }>;

export const TRANSCRIPT_CHARS = 60_000;
export const RECORD_CHARS = 2_000;
/** Most records read from the parts: the newest ones. */
const MAX_RECORDS = 2_000;

/** `v` as a display string; objects are JSON-encoded, nullish becomes "". */
function str(v: unknown): string {
  if (v == null) return "";
  return typeof v === "string" ? v : (JSON.stringify(v) ?? "");
}
const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…(truncated)` : s);
/** Compact `k=v k2=v2 …` rendering of an object, for unknown and MCP tool inputs. */
function compactKV(obj: unknown, max: number): string {
  if (!obj || typeof obj !== "object") return truncate(str(obj), max);
  return truncate(Object.entries(obj).map(([k, v]) => `${k}=${str(v)}`).join(" "), max);
}

/** One cheap line for a tool call's input, by the tool's claude-ui name (OpenCode's lower-case names too: an unmapped tool keeps its own). */
export function projectCall(tool: string, input: unknown, max = RECORD_CHARS): string {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  switch (tool) {
    case "Bash":
    case "bash":
    case "shell":
      return truncate(str(i.command), max);
    case "Edit":
      return truncate(`${str(i.file_path)}: ${str(i.new_string)}`, max);
    case "Write":
      return truncate(`${str(i.file_path)}: ${str(i.content)}`, max);
    case "patch":
    case "apply_patch":
      return truncate(str(i.patchText ?? i.patch ?? i.input), max) || compactKV(i, max);
    case "WebFetch":
    case "webfetch":
      return truncate(str(i.url), max);
    case "WebSearch":
    case "websearch":
    case "codesearch":
      return truncate(str(i.query), max);
    case "Read":
    case "read":
      return truncate(str(i.file_path ?? i.filePath), max);
    case "Grep":
    case "Glob":
    case "grep":
    case "glob":
    case "list":
      return truncate([str(i.path), str(i.pattern)].filter(Boolean).join(" "), max);
    case "TodoWrite":
    case "todowrite":
      return `${Array.isArray(i.todos) ? i.todos.length : 0} items`;
    case "task":
    case "subagent":
      return truncate(`(${str(i.subagent_type ?? i.agent)}): ${str(i.prompt)}`, max);
    default:
      return compactKV(i, max);
  }
}

/** The records kept within `budget` characters: always the first record (the first user request), then the newest ones that fit. */
export function truncateRecords(records: readonly string[], budget = TRANSCRIPT_CHARS): string[] {
  if (!records.length) return [];
  const [first, ...rest] = records as [string, ...string[]];
  const kept: string[] = [];
  let total = first.length;
  for (let i = rest.length - 1; i >= 0; i--) {
    const line = rest[i]!;
    if (total + line.length + 1 > budget) break;
    kept.unshift(line);
    total += line.length + 1;
  }
  return [first, ...kept];
}

export const isDaemonText = (text: string) => [ORCHESTRATION_KEEPWARM, ORCHESTRATION_NOTICE, PEER_MESSAGE, PEER_LINK].some((p) => text.startsWith(p));

/** The transcript as JSONL text: user texts and main-thread tool calls, oldest to newest (empty when there are none). */
export function encodeTranscript(parts: readonly TranscriptPart[], o: { budget?: number } = {}): string {
  const records: string[] = [];
  for (const p of parts.slice(-MAX_RECORDS)) {
    if (p.type === "user_text") {
      if (!p.parentId && !isDaemonText(p.text)) records.push(JSON.stringify({ user: truncate(p.text, RECORD_CHARS) }));
    } else if (!p.parentId) records.push(JSON.stringify({ tool: p.tool, input: projectCall(p.tool, p.input) }));
  }
  return truncateRecords(records, o.budget).join("\n");
}

/** The final `{"action": …}` record: the permission OpenCode asks, its patterns and the call's tool and input. */
export function actionRecord(a: { permission: string; patterns: readonly string[]; tool: string; input: unknown }): string {
  return JSON.stringify({ action: { permission: a.permission, patterns: a.patterns, tool: a.tool, input: projectCall(a.tool, a.input) } });
}
