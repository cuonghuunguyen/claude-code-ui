// How a session's timeline reads as text for another session: worker_read (orchestration.ts) and session_read (assistant/observe.ts).
import type { Part } from "@claude-ui/protocol";
import type { Session } from "./session.ts";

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
    case "turn_result":
      return [`turn ended${p.isError ? " with an error" : ""}`];
    case "turn_interrupted":
      return ["turn interrupted"];
    default:
      return [];
  }
}
