// Assistant origin (docs/spec.md "Assistant: origin"): the "from Assistant" prompt marker and the requests of watched sessions.
import { ASSISTANT_ORIGIN, peerMessageOf, scheduledPromptOf, type SessionListItem, type SessionState } from "@claude-ui/protocol";
import type { Waiting } from "./focus.ts";
import { t } from "./i18n.ts";
import { summarizePasted } from "./pasted-text.ts";

/** The prompt text without the Assistant marker, or undefined when the prompt does not come from an Assistant. */
export const fromAssistant = (text: string): string | undefined => (text.startsWith(ASSISTANT_ORIGIN) ? text.slice(ASSISTANT_ORIGIN.length) : undefined);

/** A user prompt as a one-line preview (Focus recent context, sticky label, rewind list, Back mark): the Assistant marker dropped, pasted text summarized, a Peer message named by its sender. */
export const promptPreview = (text: string): string => {
  const peer = peerMessageOf(text);
  if (peer) return `${t("app.peer.from", { name: peer.name })}: ${summarizePasted(peer.text)}`;
  return summarizePasted(fromAssistant(text) ?? scheduledPromptOf(text)?.text ?? text);
};

/** The requests (Focus order kept) of the sessions this Assistant session watches: the user answers them in the Assistant chat. */
export function watchedRequests(list: SessionListItem[], waiting: Waiting[], assistantId: string): Waiting[] {
  const watched = new Set(list.filter((s) => s.watchedBy === assistantId && !s.archived).map((s) => s.id));
  return waiting.filter((w) => watched.has(w.sessionId));
}

/** The sessions this Assistant watches (archived too: still watched): those that need the user first, then running, then the most recent. `state`: the state the sidebar row shows. */
export function watchedSessions(list: SessionListItem[], assistantId: string, state: (s: SessionListItem) => SessionState = (s) => s.state): SessionListItem[] {
  const rank = (s: SessionListItem) => ({ needs_input: 0, running: 1 })[state(s) as "needs_input" | "running"] ?? 2;
  return list.filter((s) => s.watchedBy === assistantId).sort((a, b) => rank(a) - rank(b) || b.lastActivity - a.lastActivity);
}
