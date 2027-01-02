// Follows a session's events for a tagged turn the daemon sent (the brief of a Back mark, the outcome of a Point).
import type { Session } from "./session.ts";

/** The tagged turn running per session: its key, the record's start time, the last assistant text so far. */
export type FollowedTurns = Map<string, { key: string; at: number; text?: string }>;

/** The parts of a tagged turn's events a follower needs. */
type TurnPart = { type: string; text?: string; streaming?: boolean; isError?: boolean; state?: string };
/**
 * Follows a session's events for a tagged turn the daemon sent (brief, outcome): starts at the user_text whose first line matches `tag`, takes the last assistant text, ends at the result.
 * `claim(key)`: the record's start time when the turn is still wanted; `fail` and `done` end it, `noun` names it in the reasons.
 */
export function followTurn(caps: FollowedTurns, s: Pick<Session, "id">, e: { part: { type: string } }, h: { tag: RegExp; noun: string; claim(key: string): number | undefined; running(key: string): void; fail(key: string, why: string, at: number): void; done(key: string, text: string | undefined, at: number): void }) {
  const part = e.part as TurnPart;
  const cap = caps.get(s.id);
  if (part.type === "user_text") {
    const key = h.tag.exec((part.text ?? "").split("\n")[0] ?? "")?.[1];
    // Another prompt (a steer) during the turn: its text would become the answer.
    if (!key && cap) (caps.delete(s.id), h.fail(cap.key, `Another message arrived during the ${h.noun}`, cap.at));
    if (!key) return;
    const at = h.claim(key);
    if (at === undefined) return;
    caps.set(s.id, { key, at });
    h.running(key);
  } else if (!cap) return;
  else if (part.type === "assistant_text") cap.text = part.text;
  else if (part.type === "turn_result") {
    caps.delete(s.id);
    if (part.isError) h.fail(cap.key, `The ${h.noun} turn failed`, cap.at);
    else h.done(cap.key, cap.text, cap.at);
  } else if (part.type === "turn_interrupted") (caps.delete(s.id), h.fail(cap.key, `The ${h.noun} turn was stopped`, cap.at));
  else if (part.type === "session_state" && (part.state === "error" || part.state === "closed")) (caps.delete(s.id), h.fail(cap.key, part.state === "error" ? "The session stopped with an error" : "The session closed", cap.at));
}
