// Assistant origin (docs/spec.md "Assistant: origin"): the "from Assistant" prompt marker and the requests of watched sessions.
import { ASSISTANT_ORIGIN, type SessionListItem } from "@claude-ui/protocol";
import type { Waiting } from "./focus.ts";

/** The prompt text without the Assistant marker, or undefined when the prompt does not come from an Assistant. */
export const fromAssistant = (text: string): string | undefined => (text.startsWith(ASSISTANT_ORIGIN) ? text.slice(ASSISTANT_ORIGIN.length) : undefined);

/** The requests (Focus order kept) of the sessions this Assistant session watches: the user answers them in the Assistant chat. */
export function watchedRequests(list: SessionListItem[], waiting: Waiting[], assistantId: string): Waiting[] {
  const watched = new Set(list.filter((s) => s.watchedBy === assistantId && !s.archived).map((s) => s.id));
  return waiting.filter((w) => watched.has(w.sessionId));
}
