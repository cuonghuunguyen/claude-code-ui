// Discussion mode (docs/spec.md "Discussion mode"): the Discussions of the daemon's `discussion` setting in one module store, plus the pure rules the panel, the timeline and Focus share.
import { useSyncExternalStore } from "react";
import { BACK_TAG, DISCUSSION_TAG, OUTCOME_TAG, POINT_TAG, type Discussion, type DiscussionPoint, type Settings } from "@claude-ui/protocol";

type ByOwner = Settings["discussion"]["byOwner"];
const EMPTY: ByOwner = {};
let cur = EMPTY;
const subs = new Set<() => void>();

/** From settings.get and settings_changed; an older daemon has no `discussion`. */
export function setDiscussions(d: Settings["discussion"] | undefined) {
  const next = d?.byOwner ?? EMPTY;
  if (JSON.stringify(next) === JSON.stringify(cur)) return;
  cur = next;
  subs.forEach((f) => f());
}
export const getDiscussions = () => cur;
export const useDiscussions = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), getDiscussions);
/** Test seam. */
export const resetDiscussions = () => (cur = EMPTY);

/** The Discussion of a session that is not sent yet (active or ending). */
/** The Discussion the banner shows: the active one, else one that waits for its send. */
export const openDiscussion = (all: ByOwner, sessionId: string): Discussion | undefined => all[sessionId]?.find((d) => d.state === "active") ?? all[sessionId]?.find((d) => d.state === "ending");
/** The Discussion of `partId` (the open one, else the last sent one). */
export const discussionOf = (all: ByOwner, sessionId: string, partId: string): Discussion | undefined => {
  const l = all[sessionId]?.filter((d) => d.partId === partId) ?? [];
  return l.find((d) => d.state !== "sent") ?? l.at(-1);
};
/** Every Discussion on `partId`, the sent ones first (a reply can have a sent Discussion and a newer one). */
export const discussionsOfPart = (all: ByOwner, sessionId: string, partId: string): Discussion[] => {
  const l = all[sessionId]?.filter((d) => d.partId === partId) ?? [];
  return [...l.filter((d) => d.state === "sent"), ...l.filter((d) => d.state !== "sent")];
};
/** The Point whose Aside session is `sessionId`, with its Discussion and owner. */
export function pointBySession(all: ByOwner, sessionId: string): { ownerId: string; discussion: Discussion; point: DiscussionPoint } | undefined {
  for (const [ownerId, list] of Object.entries(all))
    for (const discussion of list) {
      const point = discussion.points.find((p) => p.sessionId === sessionId);
      if (point) return { ownerId, discussion, point };
    }
}

export type Counts = { open: number; summarizing: number; done: number; skipped: number; failed: number };
export const counts = (d: Discussion): Counts => {
  const c: Counts = { open: 0, summarizing: 0, done: 0, skipped: 0, failed: 0 };
  for (const p of d.points) c[p.status]++;
  return c;
};
/** The Point's outcome was edited after the Discussion was sent. */
export const editedSinceSent = (d: Discussion, p: DiscussionPoint) => d.state === "sent" && d.sentAt !== undefined && p.status === "done" && !!p.outcome && p.outcome !== p.sentOutcome;
/** A Discussion that ended without a send holds outcomes written since (a retried Point): Send update sends them. */
export const canSendOutcomes = (d: Discussion) => d.state === "sent" && d.sentAt === undefined && d.points.some((p) => p.status === "done" && !!p.outcome && !p.sentOutcome);
/** Discussions the banner shows: active or waiting for their send, or holding a typed message the user can put back. */
export const bannerDiscussions = (all: ByOwner, sessionId: string): Discussion[] => (all[sessionId] ?? []).filter((d) => d.state !== "sent" || !!d.carry);
/** The first 60 characters of the Point's excerpt, or undefined for the whole reply. */
export const excerptOf = (p: DiscussionPoint, max = 60) => (p.anchor ? (p.anchor.quote.length > max ? `${p.anchor.quote.slice(0, max - 1)}…` : p.anchor.quote) : undefined);

// ---- tags ----
export const outcomeTag = (text: string) => OUTCOME_TAG.exec(text.split("\n")[0] ?? "")?.[1];
export const pointTag = (text: string) => POINT_TAG.exec(text.split("\n")[0] ?? "")?.[1];
export const discussionTag = (text: string) => {
  const m = DISCUSSION_TAG.exec(text.split("\n")[0] ?? "");
  return m && { id: m[1]!, points: Number(m[2]), update: m[3] === undefined ? undefined : Number(m[3]) };
};
/** The outcome of a done Point is stale when the user wrote a message in the Point session after its last outcome turn. `undefined` view (not loaded) = unknown. Parts carry no time, so the order of the session decides. */
export function outcomeStale(view: { order: readonly string[]; parts: ReadonlyMap<string, { type: string; text?: string | null }> } | undefined): boolean | undefined {
  if (!view) return undefined;
  let stale = false;
  for (const id of view.order) {
    const part = view.parts.get(id);
    if (part?.type !== "user_text") continue;
    const text = part.text ?? "";
    if (outcomeTag(text)) stale = false;
    else if (!foldedTag(text)) stale = true;
  }
  return stale;
}

// Last known staleness per Point session: the row in the Discussion panel reads it after the popup (and its view) is gone.
let staleBy: ReadonlyMap<string, boolean> = new Map();
const staleSubs = new Set<() => void>();
export function setPointStale(sessionId: string, stale: boolean | undefined) {
  if (stale === undefined || staleBy.get(sessionId) === stale) return;
  staleBy = new Map(staleBy).set(sessionId, stale);
  staleSubs.forEach((f) => f());
}
export function usePointStale(sessionId: string): boolean | undefined {
  return useSyncExternalStore(
    (f) => (staleSubs.add(f), () => void staleSubs.delete(f)),
    () => staleBy.get(sessionId),
  );
}

/** A turn the daemon sent that the timeline folds into one row (brief, outcome or announce turn). */
export const foldedTag = (text: string): "brief" | "outcome" | "discussion" | undefined => {
  const line = text.split("\n")[0] ?? "";
  return BACK_TAG.test(line) ? "brief" : OUTCOME_TAG.test(line) ? "outcome" : DISCUSSION_TAG.test(line) ? "discussion" : undefined;
};

/** The message the user typed with an announce turn (the `User message:` block), or undefined. */
export function carriedOf(text: string): string | undefined {
  const at = text.indexOf("\nUser message:\n");
  return at < 0 ? undefined : text.slice(at + "\nUser message:\n".length);
}

/** The question of a Point's first prompt (the text after the frame), else the text unchanged. */
export function questionOf(text: string): string {
  if (!pointTag(text)) return text;
  const at = text.indexOf("\nThe user's question:\n");
  return at < 0 ? text : text.slice(at + "\nThe user's question:\n".length);
}

