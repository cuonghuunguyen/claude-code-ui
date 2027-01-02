// Assistant tools of slice "watch" (docs/spec.md "Assistant: watch"): the Assistant is told when a watched session's turn ends, it asks
// the user something, or it fails or stalls. Events queue per Assistant, one digest notice wakes it, session_wait reads them.
// No tool answers a session's question or permission request: only the user does (answer authority).
import { basename, sep } from "node:path";
import { z } from "zod";
import { ASSISTANT_NOTICE, type Event } from "@claude-ui/protocol";
import { ToolError } from "../daemon-mcp.ts";
import { ORCHESTRATION_LIMITS, waitingForUser } from "../orchestration.ts";
import { MAX_WAIT_MS } from "../wait-limit.ts";
import type { Session } from "../session.ts";
import { cut, replay, turnError } from "../session-text.ts";
import type { Access } from "./access.ts";
import { BATCH, eachItem, exactlyOne } from "./batch.ts";
import type { AssistantDeps } from "./deps.ts";
import type { AssistantTool } from "./tools.ts";

const UNKNOWN = "unknown project or session";
export const WATCH_EVENT_TYPES = ["turn_end", "question", "permission", "error", "stalled"] as const;
type EventType = (typeof WATCH_EVENT_TYPES)[number];
/** What session_wait returns per event. `title`: the session's title when it is read. */
export type WatchEvent = { sessionId: string; type: EventType; at: number; result?: string; summary?: string; reason?: string; interrupted?: true; isError?: boolean; /** Why the turn failed, when the Engine tells it outside the reply (Codex, OpenCode). */ error?: string };
type Queued = WatchEvent & { cwd: string };
type Waiter = { assistant: string; match: (e: WatchEvent) => boolean; done: (r: { events: Queued[] } | Error) => void };

export const WATCH_LIMITS = {
  /** A notice goes out this long after the last event of a burst... */
  quietMs: 3000,
  /** ...or this long after the first one, whichever comes first. */
  maxMs: 15_000,
  /** Events kept per Assistant; the oldest drop. */
  queue: 200,
  /** `turn_end.result`. */
  result: 1500,
  /** Longest title in a notice. */
  noticeTitle: 40,
  /** Titles listed in one notice. */
  noticeListed: 5,
  sweepMs: 15_000,
  defaultWaitMs: 5 * 60_000,
};
const SEEN_MAX = 1000;
const oneLine = (t: string, n: number) => t.replace(/\s+/g, " ").trim().slice(0, n);

export function createWatch(deps: AssistantDeps, access: Pick<Access, "levelOf" | "need">) {
  const queues = new Map<string, Queued[]>();
  /** Assistants that got a notice since their last session_wait: one notice per batch. */
  const notified = new Set<string>();
  /** Assistants whose turn ended once with unread events after a notice: the second such end sends no more (no loop). Cleared by session_wait. */
  const renoticed = new Set<string>();
  /** Per Assistant: when its first unnotified event came, and the quiet-period timer. */
  const pending = new Map<string, { first: number; timer: ReturnType<typeof setTimeout> }>();
  const waiters = new Set<Waiter>();
  /** A /clear of the Assistant moves its notices: a send decided before it must not land in the new conversation. */
  const epochs = new Map<string, number>();
  const lastText = new Map<string, string>();
  /** Open requests already reported (a part is re-emitted when its tier is read), `<session>\0<request>`. */
  const seen = new Set<string>();
  /** Sessions reported as stalled, with the CLI message count then: the next CLI message ends the stall. */
  const stalled = new Map<string, number>();
  /** /clear hand-overs, old session id -> new one: the tools of a live query stay bound to the id it started with. Bounded. */
  const aliases = new Map<string, string>();

  /** A failed save keeps the change in memory (session-settings.ts) and must not break /clear or a delete: log it, go on. */
  const save = (change: () => void) => {
    try {
      change();
    } catch (err) {
      console.error("assistant: saving a watch link failed:", err);
    }
  };
  const linkOf = (id: string) => deps.links.get(id);
  const watcherOf = (id: string) => linkOf(id)?.watchedBy;
  const isAssistant = (id: string) => !!linkOf(id)?.assistant;

  async function titleOf(id: string) {
    try {
      const s = deps.sessions.get(id) ?? (await deps.sessions.find(id, true));
      return s ? (await deps.catalogues.ownerOf(id, s)?.title(s)) || "session" : "session";
    } catch {
      return "session";
    }
  }
  /** What the Assistant may see of an event now: nothing for a Project it has no access to. */
  function visible(e: Queued, assistant?: string): WatchEvent | undefined {
    if (access.levelOf(e.cwd, assistant) !== "full") return undefined;
    const { cwd: _, ...out } = e;
    return out;
  }
  const withTitles = (events: Queued[]) =>
    Promise.all(
      events.flatMap((e) => {
        const v = visible(e);
        return v ? [titleOf(e.sessionId).then((title) => ({ title, ...v }))] : [];
      }),
    );

  // --- digest -----------------------------------------------------------------------------------------------------------------

  function clearPending(assistant: string) {
    const p = pending.get(assistant);
    if (p) clearTimeout(p.timer);
    pending.delete(assistant);
  }
  /** Arms the digest: 3 s after the latest event, never later than 15 s after the first unnotified one. */
  function schedule(assistant: string, now = Date.now()) {
    if (notified.has(assistant) || !(queues.get(assistant)?.length)) return;
    const first = pending.get(assistant)?.first ?? now;
    clearPending(assistant);
    const wait = Math.max(0, Math.min(WATCH_LIMITS.quietMs, first + WATCH_LIMITS.maxMs - now));
    const timer = setTimeout(() => void digest(assistant), wait);
    timer.unref?.();
    pending.set(assistant, { first, timer });
  }
  const LABEL: Record<EventType, string> = { turn_end: "turn end", question: "question", permission: "permission request", error: "error", stalled: "stalled" };
  /** One notice for the queued events: titles and types only. The titles are the session's text, so they are short and one line. */
  async function digest(assistant: string) {
    pending.delete(assistant);
    const q = (queues.get(assistant) ?? []).flatMap((e) => (visible(e, assistant) ? [e] : []));
    if (!q.length || notified.has(assistant)) return;
    const a = deps.sessions.get(assistant);
    // No notice that would start a CLI nobody asked for: the events wait for the Assistant's next turn end (observe).
    if (!a?.isLive() || !a.live()) return;
    notified.add(assistant);
    const epoch = epochs.get(assistant) ?? 0;
    const names = await Promise.all(q.slice(0, WATCH_LIMITS.noticeListed).map(async (e) => `"${oneLine(await titleOf(e.sessionId), WATCH_LIMITS.noticeTitle).replaceAll('"', "'")}" ${LABEL[e.type]}`));
    if ((epochs.get(assistant) ?? 0) !== epoch) return;
    const more = q.length > names.length ? `, +${q.length - names.length} more` : "";
    const text = `${ASSISTANT_NOTICE} ${q.length} event${q.length === 1 ? "" : "s"}: ${names.join(", ")}${more}. Call session_wait.`;
    const err = await deps.sessions.prompt(a, text, [], () => (epochs.get(assistant) ?? 0) === epoch);
    if (!err) return;
    // The next event, or the Assistant's next turn end, tries again.
    if ((epochs.get(assistant) ?? 0) === epoch) notified.delete(assistant);
    console.warn(`assistant: watch notice to ${assistant} not sent: ${err.message}`);
  }

  // --- events -----------------------------------------------------------------------------------------------------------------

  function push(assistant: string, e: Queued) {
    // A waiting session_wait takes the event at once: no notice.
    for (const w of waiters) {
      if (w.assistant === assistant && w.match(e)) return w.done({ events: [e] });
    }
    const q = queues.get(assistant) ?? [];
    q.push(e);
    // ponytail: bounded queue drops the oldest event; an Assistant that never waits loses them (sessions_list still shows state).
    if (q.length > WATCH_LIMITS.queue) q.shift();
    queues.set(assistant, q);
    schedule(assistant);
  }
  function emit(s: Session, assistant: string, type: EventType, extra: Partial<WatchEvent> = {}) {
    if (access.levelOf(s.cwd, assistant) !== "full") return;
    push(assistant, { sessionId: s.id, type, at: Date.now(), cwd: s.cwd, ...extra });
  }
  /** `end`: the end of the turn. */
  const resultOf = (s: Session, end: string) => {
    let text = lastText.get(s.id);
    if (text === undefined) {
      // Watched mid-turn: the reply started before the watch. A turn without a reply has none, not the one of the turn before.
      for (const p of replay(s, true).values()) {
        if (p.type === "assistant_text") text = p.text;
        else if (p.type === "user_text" || ((p.type === "turn_result" || p.type === "turn_interrupted") && p.id !== end)) text = undefined;
      }
    }
    return cut(text ?? "", WATCH_LIMITS.result);
  };

  const failure = (s: Session) => {
    const why = turnError(s);
    return why === undefined ? {} : { error: cut(why, WATCH_LIMITS.result) };
  };

  /** Follows every tracked session's live events (server.ts track). */
  function observe(s: Session, { part: p }: Event) {
    if (isAssistant(s.id)) {
      // The Assistant's own turn ended with events unread (the notice was judged stale, or never sent): notice again, once.
      if (p.type === "turn_result" && (queues.get(s.id)?.length ?? 0) > 0) {
        const was = notified.delete(s.id);
        if (!(was && renoticed.delete(s.id))) {
          if (was) renoticed.add(s.id);
          schedule(s.id);
        }
      }
      return;
    }
    const assistant = watcherOf(s.id);
    if (!assistant) return;
    if (p.type === "assistant_text" && !p.parentId) return void lastText.set(s.id, p.text);
    if (p.type === "user_text" && !p.parentId) return void lastText.delete(s.id);
    if (p.type === "turn_result") {
      emit(s, assistant, "turn_end", { result: resultOf(s, p.id), ...(p.isError && { isError: true, ...failure(s) }) });
      lastText.delete(s.id);
    } else if (p.type === "turn_interrupted") {
      emit(s, assistant, "turn_end", { result: resultOf(s, p.id), interrupted: true });
      lastText.delete(s.id);
    } else if ((p.type === "question" && !p.detached) || p.type === "permission_request") {
      if (p.settled) return void seen.delete(`${s.id}\0${p.requestId}`);
      const key = `${s.id}\0${p.requestId}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value!);
      emit(s, assistant, p.type === "question" ? "question" : "permission", { summary: waitingForUser([p])[0]?.summary });
    } else if (p.type === "session_state" && p.state === "error") emit(s, assistant, "error");
  }

  /** A watched session that runs and sends nothing for `stallMinutes` is reported once (orchestration's constant). */
  function sweep(now = Date.now()) {
    const minutes = ORCHESTRATION_LIMITS.stallMinutes;
    for (const s of deps.sessions.values()) {
      const id = s.id;
      const assistant = watcherOf(id);
      if (!assistant) continue;
      const { at, received } = s.activity();
      if (stalled.has(id)) {
        if (stalled.get(id) !== received) stalled.delete(id);
        else continue;
      }
      if (minutes > 0 && s.live() && s.info().state === "running" && now - at >= minutes * 60_000) {
        stalled.set(id, received);
        emit(s, assistant, "stalled", { reason: `no output for ${minutes} minutes` });
      }
    }
  }
  const timer = setInterval(() => sweep(), WATCH_LIMITS.sweepMs);
  timer.unref();

  // --- ownership changes --------------------------------------------------------------------------------------------------------

  /** A /clear handed the conversation of `from` to `to`: as a watched session its events and watch follow; as an Assistant its queue, waiters and notices do. */
  function handOver(from: string, to: string) {
    aliases.set(from, to);
    if (aliases.size > 1000) aliases.delete(aliases.keys().next().value!);
    for (const q of queues.values()) for (const e of q) if (e.sessionId === from) e.sessionId = to;
    const text = lastText.get(from);
    if (text !== undefined) (lastText.delete(from), lastText.set(to, text));
    // The watches of an Assistant follow its heir (the heir's own link is copied by server.ts onCleared).
    for (const [id, l] of deps.links.entries()) if (l.watchedBy === from) save(() => deps.links.set(id, { watchedBy: to }, ["watchedBy"]));
    epochs.set(from, (epochs.get(from) ?? 0) + 1);
    const q = queues.get(from);
    if (q) {
      queues.delete(from);
      queues.set(to, [...q, ...(queues.get(to) ?? [])].slice(-WATCH_LIMITS.queue));
    }
    // The notice that set the flag went into the conversation /clear removed: reset, do not move.
    for (const id of [from, to]) (notified.delete(id), renoticed.delete(id), clearPending(id));
    for (const w of waiters) if (w.assistant === from) w.assistant = to;
    schedule(to);
  }
  /** A deleted session leaves nothing behind: its events, and the queue and waiters of an Assistant. */
  function forget(id: string) {
    for (const [a, q] of queues) {
      const kept = q.filter((e) => e.sessionId !== id);
      if (kept.length !== q.length) queues.set(a, kept);
    }
    lastText.delete(id);
    stalled.delete(id);
    for (const k of [...seen]) if (k.startsWith(`${id}\0`)) seen.delete(k);
    queues.delete(id);
    notified.delete(id);
    renoticed.delete(id);
    epochs.delete(id);
    clearPending(id);
    // The sessions a deleted Assistant watched have nobody to tell.
    for (const [sid, l] of deps.links.entries()) {
      if (l.watchedBy !== id) continue;
      save(() => deps.links.set(sid, { watchedBy: undefined }, ["watchedBy"]));
      lastText.delete(sid);
      stalled.delete(sid);
    }
    for (const w of [...waiters]) if (w.assistant === id) w.done(new ToolError("The Assistant session was deleted."));
  }
  /** The session a tool call of `id` acts for: the heir after a /clear. */
  function current(id: string) {
    for (let i = 0; aliases.has(id) && i < 20; i++) id = aliases.get(id)!;
    return id;
  }
  /** A new query of `id` starts: it acts for itself again (a resumed conversation of a cleared Assistant). */
  const release = (id: string) => void aliases.delete(id);
  function shutdown() {
    clearInterval(timer);
    for (const p of pending.values()) clearTimeout(p.timer);
    pending.clear();
    for (const w of [...waiters]) w.done(new ToolError("The claude-ui daemon stopped while waiting. After it is back, call session_wait again."));
  }

  // --- tools ------------------------------------------------------------------------------------------------------------------

  const norm = (p: string) => (deps.real(p) ?? p).replace(/[\\/]+$/, "");
  const within = (dir: string, p: string) => p === dir || p.startsWith(dir + sep) || p.startsWith(`${dir}/`);
  /** A session of a Project the Assistant has access to that it may watch: not an Assistant session, not an Aside. Throws unknown / the request_access hint. */
  async function watchable(sessionId: string) {
    const link = linkOf(sessionId);
    const loc = link?.assistant || link?.ownerId || link?.forkOf || link?.inlineOf ? undefined : await deps.sessions.locate(sessionId);
    if (!loc) throw new ToolError(UNKNOWN);
    const list = await deps.sessions.list();
    const c = norm(loc.cwd);
    let best: { dir: string; name: string } | undefined;
    for (const path of list.projects) {
      const dirs = [path, ...(list.worktrees?.[path] ?? []).filter((w) => !w.main && !w.outsideRoots && !w.removing).map((w) => w.path)];
      for (const d of dirs) if (within(norm(d), c) && (!best || norm(d).length > best.dir.length)) best = { dir: norm(d), name: basename(path) };
    }
    if (!best) throw new ToolError(UNKNOWN);
    access.need(best.dir, best.name);
    return loc;
  }
  const watched = (assistant: string) => [...deps.links.entries()].filter(([, l]) => l.watchedBy === assistant).map(([id]) => id);

  /** Watches `sessionId` for `assistant` (no broadcast: the caller does). */
  async function watchOne(assistant: string, sessionId: string) {
    await watchable(sessionId);
    // The previous watcher no longer hears of this session.
    const prev = watcherOf(sessionId);
    if (prev && prev !== assistant) queues.set(prev, (queues.get(prev) ?? []).filter((e) => e.sessionId !== sessionId));
    deps.links.set(sessionId, { watchedBy: assistant }, ["watchedBy"]);
    return { watched: true };
  }
  /** Stops `assistant` watching `sessionId` and drops its queued events (no broadcast: the caller does). */
  function unwatchOne(assistant: string, sessionId: string): { watched: false } {
    if (watcherOf(sessionId) !== assistant) throw new ToolError(`You do not watch session ${sessionId}.`);
    deps.links.set(sessionId, { watchedBy: undefined }, ["watchedBy"]);
    const q = queues.get(assistant);
    if (q) queues.set(assistant, q.filter((e) => e.sessionId !== sessionId));
    lastText.delete(sessionId);
    stalled.delete(sessionId);
    return { watched: false };
  }

  /** The user's Unwatch (`assistant.unwatch`): `ids` absent = every session `assistant` watches. Skips ids it does not watch; broadcasts once. Returns the ids cleared. */
  function unwatchByUser(assistant: string, ids?: string[]): string[] {
    const cleared = (ids ?? watched(assistant)).filter((id) => {
      try {
        unwatchOne(assistant, id);
        return true;
      } catch {
        return false;
      }
    });
    if (cleared.length) deps.broadcast({ type: "sessions.changed" });
    return cleared;
  }

  const tools: AssistantTool[] = [
    {
      name: "watch",
      description:
        "Watch a session: you get a notice when its turn ends, it asks the user a question or a permission, it fails or stalls. Only for a Project you have access to. A session you start is watched already (session_start `watch`). One Assistant watches a session: a new watch replaces the old one. You never answer for the session: the user does. `sessionIds` (at most 50) watches many at once: `results: [{sessionId, ok, watched | error}]`.",
      shape: { sessionId: z.string().min(1).max(200).optional(), sessionIds: z.array(z.string().min(1).max(200)).min(1).max(BATCH.watch, `At most ${BATCH.watch} sessions per call: split the list.`).optional() },
      permission: "allow",
      run: async (ctx, a: { sessionId?: string; sessionIds?: string[] }) => {
        exactlyOne(a, ["sessionId", "sessionIds"], "Give exactly one of sessionId or sessionIds.");
        if (a.sessionId !== undefined) {
          const r = await watchOne(ctx.sessionId, a.sessionId);
          deps.broadcast({ type: "sessions.changed" });
          return { sessionId: a.sessionId, ...r };
        }
        const results = await eachItem(a.sessionIds!, "sessionId", (sid) => watchOne(ctx.sessionId, sid), "watch");
        deps.broadcast({ type: "sessions.changed" });
        return { results };
      },
    },
    {
      name: "unwatch",
      description: "Stop watching a session. Its queued events are dropped. `sessionIds` (at most 50) stops many at once: `results: [{sessionId, ok, watched | error}]`.",
      shape: { sessionId: z.string().min(1).max(200).optional(), sessionIds: z.array(z.string().min(1).max(200)).min(1).max(BATCH.watch, `At most ${BATCH.watch} sessions per call: split the list.`).optional() },
      permission: "allow",
      run: async (ctx, a: { sessionId?: string; sessionIds?: string[] }) => {
        exactlyOne(a, ["sessionId", "sessionIds"], "Give exactly one of sessionId or sessionIds.");
        if (a.sessionId !== undefined) {
          const r = unwatchOne(ctx.sessionId, a.sessionId);
          deps.broadcast({ type: "sessions.changed" });
          return { sessionId: a.sessionId, ...r };
        }
        const results = await eachItem(a.sessionIds!, "sessionId", async (sid) => unwatchOne(ctx.sessionId, sid), "unwatch");
        deps.broadcast({ type: "sessions.changed" });
        return { results };
      },
    },
    {
      name: "session_wait",
      description: `Wait for events of watched sessions: turn_end (\`result\`: first ${WATCH_LIMITS.result} characters of the reply; \`error\`: why a turn failed), question and permission (\`summary\`: what the session asks; only the user answers it, tell them where), error, stalled (\`reason\`; a report only). Returns the unread events at once, else waits up to timeoutMs (default ${WATCH_LIMITS.defaultWaitMs}, max ${MAX_WAIT_MS}); an empty list on timeout. Call it after a notice, once per notice, never in a loop.`,
      shape: {
        sessionIds: z.array(z.string().min(1).max(200)).max(50).optional(),
        types: z.array(z.enum(WATCH_EVENT_TYPES)).max(WATCH_EVENT_TYPES.length).optional(),
        timeoutMs: z.number().int().min(0).max(MAX_WAIT_MS).optional(),
      },
      permission: "allow",
      alwaysLoad: true,
      run: async (ctx, a) => {
        const me = ctx.sessionId;
        const mine = new Set(watched(me));
        const unknown = (a.sessionIds ?? []).filter((id: string) => !mine.has(id));
        if (unknown.length) throw new ToolError(`You do not watch ${unknown.join(", ")}.`);
        const match = (e: WatchEvent) => (!a.sessionIds?.length || a.sessionIds.includes(e.sessionId)) && (!a.types?.length || a.types.includes(e.type));
        notified.delete(me);
        renoticed.delete(me);
        clearPending(me);
        // A notice being built (its titles are read) is stale now: it is not sent.
        epochs.set(me, (epochs.get(me) ?? 0) + 1);
        const q = queues.get(me) ?? [];
        const events = q.filter(match);
        queues.set(me, q.filter((e) => !match(e)));
        if (events.length || a.timeoutMs === 0) return { events: await withTitles(events) };
        const got = await new Promise<{ events: Queued[] }>((resolve, reject) => {
          if (ctx.signal?.aborted) return reject(new ToolError("session_wait was cancelled."));
          const w: Waiter = {
            assistant: me,
            match,
            done: (r) => {
              waiters.delete(w);
              clearTimeout(timeout);
              ctx.signal?.removeEventListener("abort", abort);
              if (r instanceof Error) reject(r);
              else resolve(r);
            },
          };
          const timeout = setTimeout(() => w.done({ events: [] }), a.timeoutMs ?? WATCH_LIMITS.defaultWaitMs);
          const abort = () => w.done(new ToolError("session_wait was cancelled."));
          ctx.signal?.addEventListener("abort", abort, { once: true });
          waiters.add(w);
        });
        return { events: await withTitles(got.events) };
      },
    },
  ];

  return { tools, observe, handOver, forget, sweep, shutdown, current, release, /** Stops `assistant` watching a session (the `unwatch` tool's path); throws ToolError when it does not watch it. Does not broadcast. */ unwatchOne, unwatchByUser };
}
export type Watch = ReturnType<typeof createWatch>;
