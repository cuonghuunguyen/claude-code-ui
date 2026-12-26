// How a session's timeline reads as text for another session: worker_read (orchestration.ts) and session_read (assistant/observe.ts).
import type { Part, SessionReadResult } from "@claude-ui/protocol";
import { ToolError } from "./daemon-mcp.ts";
import type { Session } from "./session.ts";

const FIRST_PROMPT = 500;
const LAST_RESULT = 1500;
const READ_TOOL = "session_read";

/** Longest text field in a tool result (result text, a part in worker_read, a permission input). */
export const MAX_TEXT = 4000;
/** One `worker_read` page of a reply part. */
export const PAGE = 16_000;
/** Longest worker_read result. */
export const MAX_READ = 20_000;

export const cut = (s: string, max = MAX_TEXT, more = "") => (s.length > max ? `${s.slice(0, max)}… [${s.length - max} more characters]${more && ` ${more}`}` : s);
/** Names the call that reads what `cut` dropped: `worker_read` with the worker's name, `session_read` with the session id. */
export const readMore = (name: string, part: string, offset = MAX_TEXT, tool = "worker_read") => `read them: ${tool} ${JSON.stringify(tool === "worker_read" ? { name, part, offset } : { sessionId: name, part, offset })}`;

/** The latest state of every part of a session (by id); `main`: without a subagent's parts. */
export function replay(s: Pick<Session, "subscribe">, main = false) {
  const parts = new Map<string, Part>();
  s.subscribe(0, (e) => {
    if (!main || !e.part.parentId) parts.set(e.part.id, e.part);
  })();
  return parts;
}

/** Codex and OpenCode tell in a notice why a turn failed (or their process ended); Claude tells it as its reply. */
const isTurnError = (p: Part) => p.type === "notice" && /^(error|crash):/.test(p.id);

/** Why the last turn of a session failed; undefined when no notice tells it. */
export function turnError(s: Pick<Session, "subscribe">): string | undefined {
  let text: string | undefined;
  for (const p of replay(s, true).values()) {
    if (p.type === "user_text") text = undefined;
    else if (p.type === "notice" && isTurnError(p)) text = p.text;
  }
  return text;
}

/** One timeline line of a main-thread part; none for parts with nothing to read. `tool`: the read call a cut reply names. */
export function partText(p: Part, name: string, tool = "worker_read"): string[] {
  switch (p.type) {
    case "user_text":
      return [`prompt: ${cut(p.text)}`];
    case "assistant_text":
      return [`reply: ${cut(p.text, MAX_TEXT, readMore(name, p.id, MAX_TEXT, tool))}`];
    case "tool_call":
      return [`tool ${p.tool} (${p.status}): ${cut(JSON.stringify(p.input) ?? "", 300)}`];
    case "question":
      return [`question ${p.requestId} (${p.settled ? (p.answers ? `answered: ${cut(JSON.stringify(p.answers), 500)}` : "cancelled") : "pending, waiting for the user"}): ${cut(p.questions.map((q) => q.question).join(" | "), 1000)}`];
    case "permission_request":
      return [`permission request ${p.requestId} for ${p.tool} (${p.settled ? `${p.decision ?? "settled"}` : "pending, waiting for the user"})`];
    case "notice":
      return isTurnError(p) ? [`error: ${cut(p.text)}`] : [];
    case "turn_result":
      return [`turn ended${p.isError ? " with an error" : ""}`];
    case "turn_interrupted":
      return ["turn interrupted"];
    default:
      return [];
  }
}

/** The Assistant's `session_read` (tail, one reply part, summary) and `usage` of one session: this computer and, for the Hub, a Side. */
export function readSession(s: Pick<Session, "id" | "info" | "subscribe">, a: { mode?: "tail" | "summary" | "usage"; lastN?: number; part?: string; offset?: number }): SessionReadResult {
  const state = s.info().state;
  const parts = replay(s, true);
  const all = [...parts.values()];
  const results = all.filter((p): p is Extract<Part, { type: "turn_result" }> => p.type === "turn_result");
  const sum = (f: (p: (typeof results)[number]) => number) => results.reduce((n, p) => n + f(p), 0);
  const costUsd = Math.round(sum((p) => p.costUsd ?? 0) * 1e6) / 1e6;
  if (a.mode === "usage") {
    return {
      turns: results.length,
      costUsd,
      inputTokens: sum((p) => p.usage.inputTokens),
      outputTokens: sum((p) => p.usage.outputTokens),
      cacheReadTokens: sum((p) => p.usage.cacheReadTokens),
      cacheCreationTokens: sum((p) => p.usage.cacheCreationTokens),
    };
  }
  if (a.part !== undefined) {
    const p = parts.get(a.part);
    if (p?.type !== "assistant_text") throw new ToolError(`Session ${s.id} has no reply part ${a.part}. session_read lists replies.`);
    const o = a.offset ?? 0;
    return { sessionId: s.id, state, part: a.part, text: p.text.slice(o, o + PAGE), offset: o, total: p.text.length, ...(o + PAGE < p.text.length && { nextOffset: o + PAGE }) };
  }
  const lastOf = <T extends Part["type"]>(type: T) => all.filter((p): p is Extract<Part, { type: T }> => p.type === type).at(-1);
  if (a.mode === "summary") {
    const first = all.find((p): p is Extract<Part, { type: "user_text" }> => p.type === "user_text");
    const last = lastOf("assistant_text");
    const todos = lastOf("todo_update");
    return {
      state,
      firstPrompt: cut(first?.text ?? "", FIRST_PROMPT),
      lastResult: cut(last?.text ?? "", LAST_RESULT, last && `read them: ${READ_TOOL} ${JSON.stringify({ sessionId: s.id, part: last.id, offset: LAST_RESULT })}`),
      todos: (todos?.items ?? []).map((t) => ({ content: cut(t.content, 200), status: t.status })),
      turns: results.length + all.filter((p) => p.type === "turn_interrupted").length,
      costUsd,
    };
  }
  const lines = all.flatMap((p) => partText(p, s.id, READ_TOOL)).slice(-(a.lastN ?? 20));
  // Newest last; the oldest lines go first when the total is too long.
  let total = 0;
  const kept: string[] = [];
  for (const l of lines.reverse()) {
    if ((total += l.length) > MAX_READ) break;
    kept.unshift(l);
  }
  return { sessionId: s.id, state, entries: kept };
}
