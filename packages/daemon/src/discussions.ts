// Discussion mode (docs/spec.md "Discussion mode"): the rules, the prompts the daemon builds, and `createDiscussions`, the only writer of the records.
import { randomUUID } from "node:crypto";
import { DISCUSSION_REPLY_MAX, DISCUSSION_CARRY_MAX, DISCUSSION_CONTEXT_MAX, DISCUSSION_MAX, DISCUSSION_OUTCOME_MAX, DISCUSSION_POINTS_MAX, DISCUSSION_QUOTE_MAX, OUTCOME_TAG, type ClientMessage, type Discussion, type DiscussionAnchor, type DiscussionPoint, type DiscussionPointResult, type SessionInfo } from "@claude-ui/protocol";
import { followTurn, type FollowedTurns } from "./follow-turn.ts";
import type { PromptQueue, QueueItem, QueueKinds } from "./prompt-queue.ts";
import type { Session } from "./session.ts";
import type { Fail, Sessions } from "./sessions.ts";
import type { AppSettings } from "./settings.ts";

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

export type DiscussionMessage = Extract<ClientMessage, { type: `discussion.${string}` }>;
export type DiscussionsDeps = {
  store: Pick<AppSettings, "get" | "changeDiscussions">;
  /** settings_changed to every browser. */
  broadcast(): void;
  queue: Pick<PromptQueue, "enqueue" | "items" | "take" | "refresh" | "setNotLive">;
  sessions: Pick<Sessions, "get" | "open" | "find" | "prompt" | "remove">;
  /** Forks `owner` into the Aside of Point `pointId` and sends `prompt`. */
  spawnPoint(owner: Session, title: string, prompt: string, pointId: string): Promise<{ session: SessionInfo; from: string } | Fail>;
  /** The session of a Point is already gone: its link goes. */
  dropLink(sessionId: string): void;
  /** A prompt went out: a scheduled automatic continue of the session ends. */
  cancelContinue(sessionId: string): void;
  clock(): number;
};
export type Discussions = {
  /** One discussion.* request of `owner`. */
  request(owner: Session, msg: DiscussionMessage): Promise<{ result: object } | { error: Fail }>;
  /** Follows the outcome turns of a session. */
  track(s: Session): void;
  queueKinds: Required<Pick<QueueKinds, "outcome" | "discussion">>;
  /** A Point's record names this session: its Aside is kept. */
  hasPoint(sessionId: string): boolean;
  /** The session was deleted: its Discussions go, with their Point sessions. */
  forget(sessionId: string): Promise<void>;
};

type Reply = { result: object } | { error: Fail };
const ok = (result: object = {}): Reply => ({ result });
const no = (code: string, message: string): Reply => ({ error: { code, message } });
const saveFailed = (e: Error) => no("save_failed", e.message);
const anotherActive = () => no("discussion_active", "this session has a discussion on another reply");
/** Points whose outcome is still to come (the announce turn waits for them). */
const waiting = (d: Discussion) => d.points.filter((p) => p.status === "open" || p.status === "summarizing").length;

/** Recovers at creation: what an earlier run left `summarizing` or `ending` (the queue lives in memory). */
export function createDiscussions({ store, broadcast, queue, sessions, spawnPoint, dropLink, cancelContinue, clock }: DiscussionsDeps): Discussions {
  /** The outcome turn running per Point session. */
  const outcomes: FollowedTurns = new Map();
  const all = () => store.get().discussion.byOwner;
  const find = (ownerId: string, id: string) => all()[ownerId]?.find((d) => d.id === id);
  const pointBySession = (sessionId: string, pointId?: string) =>
    Object.values(all()).flatMap((l) => l.flatMap((d) => d.points)).find((p) => p.sessionId === sessionId && (pointId === undefined || p.id === pointId));
  /** The only write. `fn` returns the owner it changed. A failed save keeps the change in memory (json-file.ts). */
  function write(fn: (all: ByOwner) => string | undefined): { owner?: string; error?: Error } {
    let owner: string | undefined;
    try {
      store.changeDiscussions((map) => void (owner = fn(map)));
    } catch (error) {
      return { owner, error: error as Error };
    }
    return { owner };
  }
  /** The browsers see the change; a waiting announce turn is looked at again. */
  const tell = (ownerId: string) => (broadcast(), queue.refresh(ownerId));
  /** A change nobody waits for: a failed save is logged, the change in memory is told. */
  function edit(fn: (all: ByOwner) => string | undefined): boolean {
    const { owner, error } = write(fn);
    if (error) console.error("saving discussions failed:", error);
    if (owner) tell(owner);
    return !!owner;
  }
  /** One change to a Point, found by its id under any owner; `fn` returns false for no change. */
  const editPoint = (pointId: string, fn: (p: DiscussionPoint) => void | false) =>
    edit((map) => {
      let changed: string | undefined;
      for (const [ownerId, list] of Object.entries(map))
        for (const d of list) {
          const p = d.points.find((x) => x.id === pointId);
          if (p && fn(p) !== false) changed = ownerId;
        }
      return changed;
    });
  const editOne = (ownerId: string, id: string, fn: (d: Discussion) => void) =>
    edit((map) => {
      const d = map[ownerId]?.find((x) => x.id === id);
      if (!d) return undefined;
      fn(d);
      return ownerId;
    });
  const removeOne = (ownerId: string, id: string) => (map: ByOwner) => ((map[ownerId] = (map[ownerId] ?? []).filter((x) => x.id !== id)), ownerId);

  // ---- The outcome turn of a Point ----
  const outcomeFailed = (pointId: string, why: string) =>
    editPoint(pointId, (p) => {
      // An `open` Point fails too (its side session is gone before its outcome turn could start).
      if (p.status !== "summarizing" && p.status !== "open") return false;
      p.status = "failed";
      p.error = why.slice(0, 200);
    });
  const outcomeDone = (pointId: string, text: string | undefined) => {
    const t = text?.trim().slice(0, DISCUSSION_OUTCOME_MAX);
    if (!t) return void outcomeFailed(pointId, "The outcome was empty");
    editPoint(pointId, (p) => {
      if (p.status !== "summarizing") return false;
      p.status = "done";
      p.outcome = t;
      p.outcomeAt = clock();
      delete p.error;
    });
  };
  const observe = (s: Session, e: { part: { type: string } }) =>
    followTurn(outcomes, s, e, {
      tag: OUTCOME_TAG,
      noun: "outcome",
      claim: (pointId) => {
        const p = pointBySession(s.id, pointId);
        return p?.status === "summarizing" ? p.at : undefined;
      },
      running: () => {},
      fail: (pointId, why) => void outcomeFailed(pointId, why),
      done: (pointId, text) => outcomeDone(pointId, text),
    });
  /** Done on a Point: status `summarizing`, then the outcome turn through the Point session's queue (it sends at once when the session takes a prompt). */
  function startOutcome(s: Session, pointId: string) {
    editPoint(pointId, (p) => void ((p.status = "summarizing"), delete p.error));
    const r = queue.enqueue(s.id, { text: outcomePrompt(pointId), images: [], outcome: pointId });
    if (typeof r !== "string") return void outcomeFailed(pointId, r.message);
    queue.setNotLive(s.id, !s.isLive());
  }

  // ---- The announce and update turns of the owner ----
  /**
   * The one way back from `ending`: the Discussion is `active` again (notice `notice`). One `active` Discussion per owner: when another is active already
   * (an ending one does not block a new one) this one ends without a send instead (`sent`, no `sentAt`, notice says so). `keepCarry`: the typed message stays in the record (a restart).
   */
  function backToActive(ownerId: string, id: string, notice: string, keepCarry = false) {
    const another = (all()[ownerId] ?? []).some((o) => o.id !== id && o.state === "active");
    return editOne(ownerId, id, (x) => {
      if (another) {
        x.state = "sent";
        delete x.sentAt;
        x.notice = "Not sent: a discussion on another reply is active";
      } else {
        x.state = "active";
        if (notice) x.notice = notice;
        else delete x.notice;
      }
      if (!keepCarry) delete x.carry;
    });
  }
  /** The announce turn of an ending Discussion goes to the owner: its text is built now from the outcomes; sent = state `sent`, `sentOutcome` recorded. A cancelled Discussion sends nothing. */
  async function sendAnnounce(s: Session, item: QueueItem) {
    const d = item.discussion ? find(s.id, item.discussion) : undefined;
    if (item.update) {
      // The update turn of a sent Discussion: the Points whose outcome changed since the last send, built now.
      if (!d || d.state !== "sent") return undefined;
      // Ended without a send, outcomes written since (a retried Point): they go as the announce turn now.
      const first = d.sentAt === undefined;
      const changed = (first ? includable(d) : changedSinceSent(d)).map((p) => p.id);
      if (!changed.length) return undefined;
      const err = await sessions.prompt(s, first ? announceText(d) : updateText(d, (d.updates ?? 0) + 1), []);
      if (err) return err;
      cancelContinue(s.id);
      editOne(s.id, d.id, (x) => {
        if (first) (x.sentAt = clock()), delete x.notice;
        else x.updates = (x.updates ?? 0) + 1;
        for (const p of x.points) if (changed.includes(p.id)) p.sentOutcome = p.outcome;
      });
      return undefined;
    }
    if (!d || d.state !== "ending") return undefined;
    const text = includable(d).length ? announceText(d, d.carry) : (d.carry ?? "");
    if (!text.trim()) {
      // No outcome to send (every outcome failed or was skipped, the last Point was deleted) and no message: the Discussion must not stay `ending`.
      backToActive(s.id, d.id, "Nothing was sent: no point has an outcome");
      if (!d.points.length) edit(removeOne(s.id, d.id));
      return undefined;
    }
    const err = await sessions.prompt(s, text, item.images);
    if (err) return err;
    cancelContinue(s.id);
    editOne(s.id, d.id, (x) => {
      x.state = "sent";
      x.sentAt = clock();
      delete x.carry;
      for (const p of x.points) if (p.status === "done" && p.outcome) p.sentOutcome = p.outcome;
    });
    return undefined;
  }
  /** The announce item left the queue unsent (Cancel send, or Delete on its chip): the Discussion is active again; the carried text. */
  function sendTaken(ownerId: string, id: string): string | undefined {
    const carry = find(ownerId, id)?.carry;
    backToActive(ownerId, id, "");
    return carry;
  }

  // ---- Requests ----
  /** Deletes a Point's Aside session (its link too when the session is already gone). */
  async function dropPointSession(sessionId: string) {
    const err = await sessions.remove(sessionId, { force: true }).catch((e: Error) => ({ code: "delete_failed", message: e.message }));
    if (err?.code === "unknown_session") dropLink(sessionId);
    else if (err) console.error(`point session ${sessionId}: delete failed: ${err.message}`);
  }
  async function addPoint(owner: Session, msg: Extract<DiscussionMessage, { type: "discussion.point" }>): Promise<Reply> {
    const bad = checkPoint(msg);
    if (bad) return no("bad_request", bad);
    const open = openOf(all(), owner.id);
    if (open && open.partId !== msg.partId) return anotherActive();
    if (open && open.points.length >= DISCUSSION_POINTS_MAX) return no("too_many_points", `at most ${DISCUSSION_POINTS_MAX} points`);
    if (!open && total(all()) >= DISCUSSION_MAX) return no("too_many_points", `at most ${DISCUSSION_MAX} discussions`);
    const pointId = randomUUID().slice(0, 8);
    const text = msg.text.trim();
    const out = await spawnPoint(owner, text.split("\n")[0]!.trim().slice(0, 80), pointFrame(pointId, msg.anchor, msg.reply, text), pointId);
    if ("code" in out) return { error: out };
    const point = newPoint(pointId, out.session.id, msg.anchor, text, clock(), out.from);
    let found: Discussion | undefined;
    let conflict = false;
    const { error } = write((map) => {
      const list = (map[owner.id] ??= []);
      let d = list.find((x) => x.state === "active");
      if (d && (d.partId !== msg.partId || d.points.length >= DISCUSSION_POINTS_MAX)) return void (conflict = true);
      if (!d) list.push((d = { id: randomUUID().slice(0, 8), partId: msg.partId, at: clock(), title: msg.title, state: "active", points: [] }));
      d.points.push(point);
      found = d;
      return owner.id;
    });
    if (!found) {
      await dropPointSession(out.session.id);
      return conflict ? anotherActive() : saveFailed(error ?? new Error("save failed"));
    }
    tell(owner.id);
    return ok({ discussion: found, point, session: out.session, from: out.from } satisfies DiscussionPointResult);
  }
  /** End on a Discussion (or a normal message while one is active): open Points get outcome turns, one announce item waits in the owner's queue. */
  async function end(owner: Session, id: string, carry?: { text: string; images?: string[] }): Promise<Reply> {
    const ended = () => no("discussion_busy", "the discussion is already ending or sent");
    const first = find(owner.id, id);
    if (!first) return no("unknown_discussion", "no such discussion");
    if (first.state !== "active") return ended();
    // A failed outcome is tried again (a restart fails the Points that were writing), unless its side session is gone: that retry could never work, so the Point counts as settled and stays out of the turn.
    const gone = new Set<string>();
    for (const p of first.points) if (p.status === "failed" && !(await sessions.find(p.sessionId).catch(() => undefined))) gone.add(p.id);
    // Checked again after the awaits: two tabs pressing End must not both go on.
    const d = find(owner.id, id);
    if (!d || d.state !== "active") return ended();
    // A message kept from a restart is sent with the new one (never cut: refused when too long).
    const text = [d.carry, carry?.text].filter((t) => t?.trim()).join("\n\n");
    if (text.length > DISCUSSION_CARRY_MAX) return no("bad_request", `the message is too long together with the one kept from the restart (at most ${DISCUSSION_CARRY_MAX} characters): put the kept one back first`);
    const retry = (p: { id: string; status: string }) => p.status === "open" || (p.status === "failed" && !gone.has(p.id));
    const open = d.points.filter(retry);
    // A Point whose outcome is being written counts: the turn waits for it.
    const nothing = !d.points.some((p) => retry(p) || p.status === "summarizing") && !includable(d).length && !text.trim();
    for (const pid of gone) editPoint(pid, (p) => void (p.error = "The side session is gone"));
    editOne(owner.id, id, (x) => {
      // Nothing to send: ended without a send (`sentAt` stays unset: the panel says so and no update can follow).
      x.state = nothing ? "sent" : "ending";
      if (nothing) delete x.sentAt;
      else if (text.trim()) x.carry = text;
      delete x.notice;
    });
    if (nothing) return ok();
    for (const p of open) {
      const ps = await sessions.find(p.sessionId).catch(() => undefined);
      if (ps) startOutcome(ps, p.id);
      else outcomeFailed(p.id, "The side session is gone");
    }
    const r = queue.enqueue(owner.id, { text: "", images: carry?.images ?? [], discussion: id });
    if (typeof r !== "string") {
      backToActive(owner.id, id, "Not sent: the queue is full");
      return { error: r };
    }
    queue.setNotLive(owner.id, !owner.isLive());
    return ok();
  }
  /** Send update: one update turn with the changed outcomes of a sent Discussion, through the owner's queue. */
  function update(owner: Session, d: Discussion): Reply {
    if (d.state !== "sent") return no("discussion_busy", "the discussion is not sent yet");
    if (!(d.sentAt === undefined ? includable(d) : changedSinceSent(d)).length) return no("bad_request", "no outcome to send");
    if (queue.items(owner.id).some((i) => i.discussion === d.id && i.update)) return no("discussion_busy", "an update is already queued");
    const r = queue.enqueue(owner.id, { text: "", images: [], discussion: d.id, update: true });
    if (typeof r !== "string") return { error: r };
    queue.setNotLive(owner.id, !owner.isLive());
    return ok();
  }
  /** The queued announce item of a Discussion leaves the queue; false when there is none. */
  function dropItem(ownerId: string, id: string): boolean {
    const item = queue.items(ownerId).find((i) => i.discussion === id);
    if (item) queue.take(ownerId, item.id);
    return !!item;
  }
  /** Cancel send: the announce item leaves the queue and the Discussion is active again; the carried text, for the prompt box. */
  function cancelSend(ownerId: string, d: Discussion): Reply {
    // After a restart the message of an interrupted send waits in `carry` of the active Discussion: Cancel send hands it back.
    if (d.state !== "ending" && d.carry) {
      editOne(ownerId, d.id, (x) => void (delete x.carry, delete x.notice));
      return ok({ carry: d.carry });
    }
    if (d.state !== "ending") return no("discussion_busy", "the discussion is not waiting to be sent");
    if (!dropItem(ownerId, d.id)) return no("discussion_busy", "the message is being sent");
    const carry = sendTaken(ownerId, d.id);
    return ok(carry ? { carry } : {});
  }
  /** A request's own change to the records: a failed save is answered and nothing is told. */
  function commit(ownerId: string, fn: (all: ByOwner) => string | undefined): Error | undefined {
    const { error } = write(fn);
    if (!error) tell(ownerId);
    return error;
  }
  async function cancel(ownerId: string, d: Discussion): Promise<Reply> {
    dropItem(ownerId, d.id);
    const error = commit(ownerId, removeOne(ownerId, d.id));
    if (error) return saveFailed(error);
    await Promise.all(d.points.map((p) => dropPointSession(p.sessionId)));
    return ok();
  }
  const changePoint = (ownerId: string, id: string, pointId: string, fn: (p: DiscussionPoint) => void): Reply => {
    const error = commit(ownerId, (map) => {
      const p = map[ownerId]?.find((x) => x.id === id)?.points.find((x) => x.id === pointId);
      if (p) fn(p);
      return ownerId;
    });
    return error ? saveFailed(error) : ok();
  };
  function skip(ownerId: string, id: string, pointId: string, skipped: unknown): Reply {
    if (typeof skipped !== "boolean") return no("bad_request", "skipped must be a boolean");
    return changePoint(ownerId, id, pointId, (p) => {
      if (skipped) p.status = "skipped";
      else if (p.status === "skipped") p.status = p.outcome ? "done" : "open";
    });
  }
  function setOutcome(ownerId: string, id: string, pointId: string, outcome: unknown): Reply {
    if (typeof outcome !== "string" || !outcome.trim() || outcome.length > DISCUSSION_OUTCOME_MAX) return no("bad_request", `outcome must be 1 to ${DISCUSSION_OUTCOME_MAX} characters`);
    return changePoint(ownerId, id, pointId, (p) => ((p.outcome = outcome.trim()), (p.outcomeAt = clock()), (p.status = "done"), delete p.error));
  }
  async function deletePoint(ownerId: string, id: string, point: DiscussionPoint): Promise<Reply> {
    const error = commit(ownerId, (map) => {
      const d = map[ownerId]?.find((x) => x.id === id);
      if (!d) return ownerId;
      d.points = d.points.filter((p) => p.id !== point.id);
      if (!d.points.length && d.state === "active") map[ownerId] = map[ownerId]!.filter((x) => x !== d);
      return ownerId;
    });
    if (error) return saveFailed(error);
    await dropPointSession(point.sessionId);
    return ok();
  }
  async function done(point: DiscussionPoint): Promise<Reply> {
    if (point.status === "summarizing") return no("discussion_busy", "the outcome is already being written");
    const o = await sessions.open(point.sessionId);
    if (!o.session) return { error: o.refused ?? { code: "unknown_session", message: `no session ${point.sessionId}` } };
    startOutcome(o.session, point.id);
    return ok();
  }

  async function request(owner: Session, msg: DiscussionMessage): Promise<Reply> {
    if (msg.type === "discussion.point") return addPoint(owner, msg);
    if (typeof msg.id !== "string") return no("bad_request", "id must be a string");
    const d = find(owner.id, msg.id);
    if (!d) return no("unknown_discussion", "no such discussion");
    switch (msg.type) {
      case "discussion.end": {
        const bad = checkCarry(msg.carry);
        return bad ? no("bad_request", bad) : end(owner, d.id, msg.carry);
      }
      case "discussion.update":
        return update(owner, d);
      case "discussion.cancelSend":
        return cancelSend(owner.id, d);
      case "discussion.cancel":
        return cancel(owner.id, d);
    }
    const point = d.points.find((p) => p.id === (msg as { pointId?: unknown }).pointId);
    if (!point) return no("unknown_point", "no such point");
    try {
      switch (msg.type) {
        case "discussion.skip":
          return skip(owner.id, d.id, point.id, msg.skipped);
        case "discussion.outcome":
          return setOutcome(owner.id, d.id, point.id, msg.outcome);
        case "discussion.deletePoint":
          return await deletePoint(owner.id, d.id, point);
        case "discussion.done":
          return await done(point);
        default:
          return no("discussion_unsupported", "not available yet");
      }
    } catch (e) {
      return saveFailed(e as Error);
    }
  }

  async function forget(sessionId: string) {
    outcomes.delete(sessionId);
    const gone = all()[sessionId];
    if (!gone) return;
    const { error } = write((map) => (delete map[sessionId], sessionId));
    if (error) console.error(`session ${sessionId}: removing its discussions failed:`, error);
    else broadcast();
    // Not recursive: a Point session owns no Discussion.
    for (const p of gone.flatMap((d) => d.points)) await dropPointSession(p.sessionId);
  }

  const queueKinds: Discussions["queueKinds"] = {
    outcome: { noun: "outcome", removed: (_id, item) => void outcomeFailed(item.outcome!, "Removed from queue") },
    discussion: {
      noun: "discussion",
      ready: (id, item) => {
        const d = find(id, item.discussion!);
        return !d || d.state !== "ending" || waiting(d) === 0;
      },
      send: async (id, item) => {
        const s = sessions.get(id);
        return s ? sendAnnounce(s, item) : { code: "session_not_live", message: `no session ${id}` };
      },
      chip: (id, item) => {
        const d = find(id, item.discussion!);
        return d && { discussionChip: { id: d.id, points: d.points.filter((p) => p.status !== "skipped").length, waiting: waiting(d) > 0, pending: waiting(d) } };
      },
      removed: (id, item) => (item.update ? undefined : sendTaken(id, item.discussion!)),
    },
  };

  /** A restart ends every queued or running outcome turn and loses every queue item. */
  function recover() {
    const stuck = Object.values(all()).flatMap((l) => l.flatMap((d) => d.points.filter((p) => p.status === "summarizing").map((p) => p.id)));
    for (const id of stuck) outcomeFailed(id, "Interrupted by a restart");
    // An ending Discussion is active again, the user presses End again. The typed message stays in `carry`: the banner puts it back into the prompt box, and End again sends it.
    const ending = Object.entries(all()).flatMap(([o, l]) => l.filter((d) => d.state === "ending").map((d) => [o, d.id, d.carry] as const));
    for (const [o, id, carry] of ending) backToActive(o, id, "Sending was interrupted by a restart. Press End again" + (carry ? "; your message was not sent." : "."), true);
  }
  recover();

  return {
    request,
    track: (s) => void s.subscribe(Infinity, (e) => observe(s, e)),
    queueKinds,
    hasPoint: (sessionId) => !!pointBySession(sessionId),
    forget,
  };
}
