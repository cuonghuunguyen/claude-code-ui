// Queued messages (docs/spec.md "Queued messages"): per-session list of prompts and bash mode commands the daemon sends, one per turn, when the session is next idle.
import { randomUUID } from "node:crypto";

export const MAX_QUEUED = 20;
export type QueueItem = { id: string; text: string; images: string[]; bash?: true; /** GH-622: the part id of the Back mark this brief turn belongs to. */ brief?: string; /** GH-725: the handoff id of a Continue on Side handoff turn (the chip reads "Handoff"). */ handoff?: string; /** GH-1117: the Point id whose outcome turn this is (the Point session's queue). */ outcome?: string; /** GH-1117: the id of the Discussion whose announce turn this is (the text is built when it is sent; held until the Points settle). */ discussion?: string; /** GH-1117: with `discussion`: an update turn of a sent Discussion (not the announce turn). */ update?: true; /** Why the item was not taken and stays at the head. */ error?: string };
/** Refusals that pass by themselves: no error on the item. */
const RETRYABLE = new Set(["session_not_live", "external_turn", "session_busy", "bash_running", "cancelled"]);
export type QueueHeld = { reason: "usage_limit" | "not_live"; until?: number };
type Err = { code: string; message: string };
/** What an item the daemon made (brief, outcome turn, announce turn) does other than a typed message. */
export type QueueKind = {
  /** Names the item in a refusal: "The <noun> waits for the current turn to end". */
  noun: string;
  /** The item may be sent now; default yes. */
  ready?(ownerId: string, item: QueueItem): boolean;
  /** Sends the item; default: as a prompt. */
  send?(ownerId: string, item: QueueItem): Promise<Err | undefined>;
  /** Extra fields of the shown item. */
  chip?(ownerId: string, item: QueueItem): Pick<ShownItem, "discussionChip"> | undefined;
  /** The user deleted the item: the text handed back to the prompt box, undefined = the item's own text. */
  removed?(ownerId: string, item: QueueItem): string | undefined | void;
};
export type QueueKinds = Partial<Record<"brief" | "outcome" | "discussion", QueueKind>>;
export type ShownItem = QueueItem & { discussionChip?: { id: string; points: number; waiting: boolean; pending: number } };
export type PromptQueue = ReturnType<typeof createPromptQueue>;
type Entry = { items: QueueItem[]; held?: QueueHeld; timer?: NodeJS.Timeout; inflight: boolean; /** Send nows running: like inflight, no kick sends meanwhile. */ now: number };

export function createPromptQueue(o: {
  /** The session takes a prompt as a new turn now. */
  ready: (id: string) => boolean;
  /** Sends the item like session.prompt (a bash item runs like session.bash); the reason when it is not taken. */
  send: (id: string, item: QueueItem) => Promise<Err | undefined>;
  show: (id: string, items: ShownItem[], held: QueueHeld | undefined) => void;
  /** The kinds of daemon-made items; a function, they are made after the queue. */
  kinds?: () => QueueKinds;
}) {
  const map = new Map<string, Entry>();
  const entry = (id: string) => map.get(id) ?? (map.set(id, { items: [], inflight: false, now: 0 }), map.get(id)!);
  const kindOf = (item: QueueItem) => {
    const kinds = o.kinds?.();
    return item.brief ? kinds?.brief : item.outcome ? kinds?.outcome : item.discussion ? kinds?.discussion : undefined;
  };
  const itemReady = (id: string, item: QueueItem) => kindOf(item)?.ready?.(id, item) ?? true;
  const send = (id: string, item: QueueItem) => kindOf(item)?.send?.(id, item) ?? o.send(id, item);
  const show = (id: string) => {
    const e = map.get(id);
    o.show(id, e ? e.items.map((i) => ({ ...i, ...kindOf(i)?.chip?.(id, i) })) : [], e?.held);
  };
  const clearTimer = (e: Entry) => (clearTimeout(e.timer), (e.timer = undefined));

  async function run(id: string) {
    const e = map.get(id);
    if (!e || e.inflight || e.now || e.held || !e.items.length || !o.ready(id) || !itemReady(id, e.items[0]!)) return;
    const item = e.items.shift()!;
    e.inflight = true;
    show(id);
    const err = await send(id, item).catch((x): Err => ({ code: "prompt_failed", message: String(x) }));
    e.inflight = false;
    if (!err) return;
    item.error = RETRYABLE.has(err.code) ? undefined : err.message;
    e.items.unshift(item);
    if (err.code === "session_not_live") e.held = { reason: "not_live" };
    show(id);
  }
  // Deferred: a kick comes from inside event emission and must not start a prompt there.
  const kick = (id: string) => void queueMicrotask(() => void run(id));

  function take(id: string, itemId: string): QueueItem | undefined {
    const e = map.get(id);
    const at = e?.items.findIndex((i) => i.id === itemId) ?? -1;
    if (!e || at < 0) return undefined;
    const [item] = e.items.splice(at, 1);
    show(id);
    return item;
  }

  return {
    /** The new item's id, or the reason it is refused. */
    enqueue(id: string, item: { text: string; images: string[]; bash?: true; brief?: string; handoff?: string; outcome?: string; discussion?: string; update?: true }): string | Err {
      const e = entry(id);
      if (e.items.length >= MAX_QUEUED) return { code: "queue_full", message: `at most ${MAX_QUEUED} queued messages` };
      const full = { id: randomUUID(), ...item };
      e.items.push(full);
      show(id);
      kick(id);
      return full.id;
    },
    take,
    /** The user deletes an item: its kind is told; `text` goes back to the prompt box. */
    remove(id: string, itemId: string): { item: QueueItem; text: string } | undefined {
      const item = take(id, itemId);
      return item && { item, text: kindOf(item)?.removed?.(id, item) ?? item.text };
    },
    /** Why Send now is refused during a turn: an item of a kind never steers into a running turn. */
    turnOnly(id: string, itemId: string): string | undefined {
      const item = map.get(id)?.items.find((i) => i.id === itemId);
      const noun = item && kindOf(item)?.noun;
      return noun ? `The ${noun} waits for the current turn to end` : undefined;
    },
    /** Send now: sends the item at once (also while a turn runs); a failed send puts it back at its place. */
    async sendNow(id: string, itemId: string): Promise<Err | undefined> {
      const e = map.get(id);
      const at = e?.items.findIndex((i) => i.id === itemId) ?? -1;
      if (!e || at < 0) return { code: "unknown_item", message: "queued message not found (already sent?)" };
      const [item] = e.items.splice(at, 1);
      show(id);
      e.now++;
      const err = await send(id, item!).catch((x): Err => ({ code: "prompt_failed", message: String(x) }));
      e.now--;
      if (err) {
        e.items.splice(Math.min(at, e.items.length), 0, item!);
        show(id);
      }
      return err;
    },
    kick,
    /** The shown queue changed meaning (a Discussion's Points settled): shown again, then sent when ready. */
    refresh(id: string) {
      if (map.has(id)) show(id);
      kick(id);
    },
    /** A send of the queue is in flight (a command arriving now must queue behind it to keep the submit order). */
    sending: (id: string) => !!map.get(id) && (map.get(id)!.inflight || map.get(id)!.now > 0),
    /** The queue sends now or in a moment: a turn that nobody asked for waits. Not for an item that was refused, or one that cannot go yet. Each look sends what can go: nothing else may do it while the session is idle. */
    sends(id: string) {
      const e = map.get(id);
      if (!e) return false;
      if (e.inflight || e.now > 0) return true;
      if (e.held || !e.items.length || e.items[0]!.error || !o.ready(id) || !itemReady(id, e.items[0]!)) return false;
      kick(id);
      return true;
    },
    /** Pauses sending until `until` (ms) or, without it, until release(). */
    hold(id: string, until?: number) {
      const e = entry(id);
      clearTimer(e);
      e.held = { reason: "usage_limit", until };
      if (until !== undefined) {
        e.timer = setTimeout(() => this.release(id), Math.min(Math.max(until - Date.now(), 0), 2 ** 31 - 1)).unref();
      }
      show(id);
    },
    release(id: string) {
      const e = map.get(id);
      if (!e || !e.held) return;
      clearTimer(e);
      e.held = undefined;
      show(id);
      kick(id);
    },
    /** The session cannot take prompts (error, closed): the queue is shown paused; back to normal: the pause ends. */
    setNotLive(id: string, notLive: boolean) {
      const e = map.get(id);
      if (!e) return;
      if (notLive) {
        if (!e.items.length || e.held?.reason === "not_live") return;
        clearTimer(e);
        e.held = { reason: "not_live" };
        show(id);
      } else if (e.held?.reason === "not_live") this.release(id);
    },
    /** /clear: the queue follows the conversation. */
    move(from: string, to: string) {
      const a = map.get(from);
      if (!a?.items.length) return;
      const b = entry(to);
      b.items.push(...a.items);
      a.items = [];
      show(from);
      show(to);
    },
    drop(id: string) {
      const e = map.get(id);
      if (e) clearTimer(e);
      map.delete(id);
    },
    items: (id: string) => [...(map.get(id)?.items ?? [])],
  };
}
