// Discussion mode (docs/spec.md "Discussion mode"): pure rules for Discussions and their Points: validation, upsert, the prompts the daemon builds. The server owns the effects (Point sessions, queue, observer).
import { DISCUSSION_REPLY_MAX, DISCUSSION_CARRY_MAX, DISCUSSION_CONTEXT_MAX, DISCUSSION_MAX, DISCUSSION_OUTCOME_MAX, DISCUSSION_POINTS_MAX, DISCUSSION_QUOTE_MAX, type Discussion, type DiscussionAnchor, type DiscussionPoint } from "@claude-ui/protocol";

export type ByOwner = Record<string, Discussion[]>;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max: number, min = 0): v is string => typeof v === "string" && v.length >= min && v.length <= max && !v.includes("\0");
const optStr = (v: unknown, max: number) => v === undefined || str(v, max);
const optTime = (v: unknown) => v === undefined || (Number.isInteger(v) && (v as number) >= 0);
const STATUS = ["open", "summarizing", "done", "skipped", "failed"];
const STATE = ["active", "ending", "sent"];
const noQuote = (s: string) => s.replace(/["\n\r]/g, " ");

const anchorOk = (a: unknown): a is DiscussionAnchor => isObj(a) && str(a.quote, DISCUSSION_QUOTE_MAX, 1) && str(a.prefix, DISCUSSION_CONTEXT_MAX) && str(a.suffix, DISCUSSION_CONTEXT_MAX);
const pointOk = (p: unknown): p is DiscussionPoint =>
  isObj(p) &&
  str(p.id, 100, 1) &&
  optTime(p.at) && p.at !== undefined &&
  (p.anchor === undefined || anchorOk(p.anchor)) &&
  str(p.sessionId, 4096, 1) && optStr(p.from, 4096) &&
  str(p.title, 200) &&
  STATUS.includes(p.status as string) &&
  optStr(p.outcome, DISCUSSION_OUTCOME_MAX) && optTime(p.outcomeAt) && optStr(p.error, 200) && optStr(p.sentOutcome, DISCUSSION_OUTCOME_MAX);
const discussionOk = (d: unknown): d is Discussion =>
  isObj(d) &&
  str(d.id, 100, 1) && str(d.partId, 200, 1) && optTime(d.at) && d.at !== undefined && str(d.title, 200) &&
  STATE.includes(d.state as string) &&
  Array.isArray(d.points) && d.points.length <= DISCUSSION_POINTS_MAX && d.points.every(pointOk) && new Set(d.points.map((p: DiscussionPoint) => p.id)).size === d.points.length &&
  optStr(d.carry, DISCUSSION_CARRY_MAX) && optTime(d.sentAt) && optTime(d.updates) && optStr(d.notice, 200);

/** The whole `discussion.byOwner` map as stored (a hand-edited or old one that fails is dropped with its section): at most DISCUSSION_MAX Discussions in total, one active or ending per owner. */
export function discussionsOk(v: unknown): v is ByOwner {
  if (!isObj(v)) return false;
  let n = 0;
  return Object.entries(v).every(([id, list]) => {
    if (!str(id, 4096, 1) || !Array.isArray(list)) return false;
    n += list.length;
    return n <= DISCUSSION_MAX && list.every(discussionOk) && list.filter((d) => d.state === "active").length <= 1 && new Set(list.map((d) => d.id)).size === list.length;
  });
}

/**
 * What is usable of a stored (or about to be stored) map: an invalid Discussion is dropped (with the rest of its owner kept), a second `active` one of an owner ends as `sent` without `sentAt`,
 * and at most DISCUSSION_MAX are kept. One bad entry never empties the map. undefined when `v` is no object.
 */
export function sanitizeDiscussions(v: unknown): ByOwner | undefined {
  if (!isObj(v)) return undefined;
  const out: ByOwner = {};
  let n = 0;
  for (const [owner, list] of Object.entries(v)) {
    if (!str(owner, 4096, 1) || !Array.isArray(list)) continue;
    const seen = new Set<string>();
    let active = false;
    for (const d of list) {
      if (n >= DISCUSSION_MAX || !discussionOk(d) || seen.has(d.id)) continue;
      seen.add(d.id);
      const keep: Discussion = { ...d };
      if (keep.state === "active") {
        if (active) (keep.state = "sent"), delete keep.sentAt, (keep.notice = "Not sent: a discussion on another reply is active");
        active = true;
      }
      (out[owner] ??= []).push(keep);
      n++;
    }
  }
  return out;
}

export const total = (all: ByOwner) => Object.values(all).reduce((n, l) => n + l.length, 0);
/** The active Discussion of an owner (one at a time; an `ending` one waits for its send and does not block a new one), if any. */
export const openOf = (all: ByOwner, ownerId: string) => all[ownerId]?.find((d) => d.state === "active");

export type PointInput = { partId: unknown; title: unknown; anchor?: unknown; reply?: unknown; text: unknown };

/** The first problem of a discussion.point (trust boundary), or undefined. */
export function checkPoint(m: PointInput): string | undefined {
  if (!str(m.partId, 200, 1)) return "partId must be 1 to 200 characters";
  if (!str(m.title, 200)) return "title must be at most 200 characters";
  if (m.anchor !== undefined && !anchorOk(m.anchor)) return `anchor needs a quote of 1 to ${DISCUSSION_QUOTE_MAX} characters and a prefix and suffix of at most ${DISCUSSION_CONTEXT_MAX}`;
  if (!optStr(m.reply, DISCUSSION_REPLY_MAX)) return `reply must be at most ${DISCUSSION_REPLY_MAX} characters`;
  if (typeof m.text !== "string" || !m.text.trim()) return "text must be a non-empty string";
}

/** The first problem of a discussion.end carry, or undefined. */
export function checkCarry(c: unknown): string | undefined {
  if (c === undefined) return;
  if (!isObj(c) || !str(c.text, DISCUSSION_CARRY_MAX)) return `carry.text must be at most ${DISCUSSION_CARRY_MAX} characters`;
  if (c.images !== undefined && (!Array.isArray(c.images) || !c.images.every((i) => typeof i === "string"))) return "carry.images must be strings";
}

/** A Point: its id, and the text a user question about it starts with. */
export const newPoint = (id: string, sessionId: string, anchor: DiscussionAnchor | undefined, text: string, now: number, from?: string): DiscussionPoint => ({
  id, at: now, sessionId, ...(from ? { from } : {}), status: "open", title: text.trim().split("\n")[0]!.slice(0, 200), ...(anchor ? { anchor } : {}),
});

/** How the Point session behaves: discussion only, the decisions reach the main session as the Outcome. */
export const POINT_GUIDE = [
  "You are in a discussion about this point only. When it ends, its decisions go back to the main session as a short outcome.",
  "- Discuss: explain, give options with trade-offs, recommend one, ask the user when the choice is theirs.",
  "- Stay on this point. Do not continue the main task.",
  "- Do not edit files, commit or run commands that change state. Reading and searching to check facts is allowed.",
  "- Keep answers short.",
].join("\n");

/** The Point's first prompt: the tag line, the anchor, the guide and the question. The daemon builds it; `reply` is the whole reply text when the Point has no excerpt (cut to 4000). The web shows only the text after "The user's question:". */
export function pointFrame(pointId: string, anchor: DiscussionAnchor | undefined, reply: string | undefined, text: string): string {
  const about = anchor ? anchor.quote : (reply ?? "").slice(0, 4000);
  return [`<claude-ui-point id="${pointId.replace(/"/g, "")}"/>`, "Side discussion about this part of your reply:", about ? `"""\n${about}\n"""` : "(the whole reply)", POINT_GUIDE, "The user's question:", text].join("\n");
}

/** The outcome turn's prompt (Point session). */
export function outcomePrompt(pointId: string): string {
  return [
    `<claude-ui-outcome point="${pointId.replace(/"/g, "")}"/>`,
    "The user ended this side discussion. Write its outcome for the main session in at most 3 short lines: what the user decided or accepted, and any question still open. Plain text, no preamble, no tools. If nothing was decided, write exactly: No decision.",
  ].join("\n");
}

/** Points the announce turn lists: done ones with an outcome. Skipped, failed and open ones are left out. */
export const includable = (d: Discussion) => d.points.filter((p) => p.status === "done" && !!p.outcome);
/** Every Point of the Discussion has settled (no open or summarizing one). */
export const settled = (d: Discussion) => d.points.every((p) => p.status !== "open" && p.status !== "summarizing");
/** Edited since sent: the outcome differs from the one in the last sent turn. */
export const changedSinceSent = (d: Discussion) => d.sentAt === undefined ? [] : d.points.filter((p) => p.status === "done" && !!p.outcome && p.outcome !== p.sentOutcome);

const lineOf = (n: number, p: DiscussionPoint) => [p.anchor ? `${n}. On: "${noQuote(p.anchor.quote).slice(0, DISCUSSION_QUOTE_MAX)}"` : `${n}. On your whole reply`, `   Outcome: ${(p.outcome ?? "").trim().replace(/\n+/g, " / ")}`];

/** The announce turn's text (owner session), built when it is sent. `carry`: the user's message. First line is DISCUSSION_TAG. */
export function announceText(d: Discussion, carry?: string): string {
  const pts = includable(d);
  return [
    `<claude-ui-discussion id="${d.id.replace(/"/g, "")}" points="${pts.length}"/>`,
    "The user discussed your reply point by point in side discussions. These are the user's decisions. Take them into account; no reply per point is needed.",
    ...pts.flatMap((p, i) => lineOf(i + 1, p)),
    ...(carry?.trim() ? ["User message:", carry] : []),
  ].join("\n");
}

/** The update turn's text: only the Points whose outcome changed since the last sent turn; `n` is the update number. */
export function updateText(d: Discussion, n: number): string {
  const pts = changedSinceSent(d);
  return [`<claude-ui-discussion id="${d.id.replace(/"/g, "")}" points="${pts.length}" update="${n}"/>`, "The user changed these outcomes since the last message:", ...pts.flatMap((p, i) => lineOf(i + 1, p))].join("\n");
}
