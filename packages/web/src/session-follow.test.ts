// @module-tag user-visible
import type { Event, Part, SessionListItem, SubscribeResult } from "@claude-ui/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionFollow, type FollowHost } from "./session-follow.ts";
import { emptySession, type SessionView } from "./store.ts";

type Msg = { type: string; sessionId: string; background?: boolean; from?: string; sinceSeq?: number; addProject?: boolean };
type Call = { msg: Msg; ok(v?: unknown): void; fail(code: string, message?: string): void };

const flush = () => vi.advanceTimersByTimeAsync(0);
const reply = (id: string): SubscribeResult => ({ logEpoch: "e1", seq: 7, title: id, session: { id } as never });
const error = (code: string, message = code) => Object.assign(new Error(message), { code });

/** A `Client` whose requests wait until the test settles them (or `auto` answers them at once). */
function fakeClient(auto?: (msg: Msg) => unknown) {
  const calls: Call[] = [];
  const request = (msg: Msg) =>
    new Promise((resolve, reject) => {
      if (auto) {
        try {
          return resolve(auto(msg));
        } catch (e) {
          return reject(e);
        }
      }
      calls.push({ msg, ok: (v) => resolve(v ?? reply(msg.sessionId)), fail: (code, message) => reject(error(code, message)) });
    });
  const of = (type: string) => calls.filter((c) => c.msg.type === type);
  return { client: { request } as never, calls, of, subs: () => of("session.subscribe") };
}

function setup(over: Partial<FollowHost> = {}, auto?: (msg: Msg) => unknown) {
  const fake = fakeClient(auto);
  let clock = 1_000_000;
  const listed = new Map<string, SessionListItem>();
  const shown = new Map<string, "hash" | "aside" | "tab">();
  const unread = new Set<string>();
  const host = {
    client: () => fake.client,
    listed: (id: string) => listed.get(id),
    isLocal: () => true,
    shownAs: (id: string) => shown.get(id),
    hashId: () => [...shown].find(([, v]) => v === "hash")?.[0],
    unread: (id: string) => unread.has(id),
    pageVisible: () => true,
    onScreen: () => true,
    refreshList: vi.fn(() => Promise.resolve()),
    replied: vi.fn(),
    dropped: vi.fn(),
    gone: vi.fn(),
    failed: vi.fn(),
    error: vi.fn(),
    now: () => clock,
    ...over,
  } satisfies FollowHost;
  const follow = createSessionFollow(host);
  return { follow, host, fake, listed, shown, unread, advance: (ms: number) => (clock += ms) };
}

const row = (id: string, state: SessionListItem["state"] = "running", extra: Partial<SessionListItem> = {}) => ({ id, state, lastActivity: 1_000_000, cwd: "/p", ...extra }) as SessionListItem;
const view = (extra: Partial<SessionView> = {}): SessionView => ({ ...emptySession(), ...extra });
/** A view with an older page to load. */
const paged = () => view({ logEpoch: "e1", older: { before: "c1", pos: 3 }, order: ["u1"], parts: new Map([["u1", { type: "user_text", id: "u1", text: "hi" } as never]]) });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("reconnect with hundreds of Sessions", () => {
  const seedMany = (t: ReturnType<typeof setup>) => {
    for (let i = 0; i < 300; i++) t.follow.seed(`s${i}`, view());
    t.shown.set("s0", "hash");
    t.shown.set("s1", "tab");
    t.follow.opened(undefined);
  };

  it("shown Sessions resubscribe at once holding; background ones wait for the list and the shown ones, at most 4 in flight, every one in the end", async () => {
    let release!: () => void;
    const list = new Promise<void>((r) => (release = r));
    const t = setup({ refreshList: () => list });
    seedMany(t);
    void t.follow.resync();
    await flush();
    expect(t.fake.subs().map((c) => [c.msg.sessionId, !!c.msg.background])).toEqual([["s0", false], ["s1", false]]);
    t.fake.subs().forEach((c) => c.ok());
    await flush();
    expect(t.fake.subs()).toHaveLength(2); // the list is still out
    expect(t.follow.synced()).toBe(false);
    release();
    await flush();
    expect(t.follow.synced()).toBe(true);
    const done = new Set<string>();
    let max = 0;
    for (let guard = 0; guard < 400; guard++) {
      const open = t.fake.subs().filter((c) => c.msg.background && !done.has(c.msg.sessionId));
      max = Math.max(max, open.length);
      if (!open.length) break;
      for (const c of open) (done.add(c.msg.sessionId), c.ok());
      await flush();
    }
    expect(max).toBe(4);
    expect(done.size).toBe(298);
  });

  it("goes on after 15 s when a shown subscribe hangs", async () => {
    const t = setup();
    seedMany(t);
    void t.follow.resync();
    await flush();
    expect(t.fake.subs()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(t.fake.subs()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.fake.subs().filter((c) => c.msg.background)).toHaveLength(4);
  });

  it("a second connection stops the queue of the old one", async () => {
    const t = setup();
    seedMany(t);
    const resync = t.follow.resync();
    await flush();
    t.fake.subs().forEach((c) => c.ok());
    await flush();
    const first = t.fake.subs().filter((c) => c.msg.background);
    expect(first).toHaveLength(4);
    t.follow.opened(undefined);
    first.forEach((c) => c.ok());
    await flush();
    await resync;
    expect(t.fake.subs().filter((c) => c.msg.background)).toHaveLength(4);
  });

  it("a queued Session opened before its turn keeps its hold: the queue skips it", { tags: ["regression"] }, async () => {
    const t = setup();
    seedMany(t);
    void t.follow.resync();
    await flush();
    t.fake.subs().forEach((c) => c.ok());
    await flush();
    const first = t.fake.subs().filter((c) => c.msg.background).map((c) => c.msg.sessionId);
    expect(first).toEqual(["s2", "s3", "s4", "s5"]);
    const waiting = "s10"; // still in the queue
    t.shown.set(waiting, "tab");
    void t.follow.show(waiting);
    await flush();
    const holds = t.fake.subs().filter((c) => c.msg.sessionId === waiting);
    expect(holds.map((c) => !!c.msg.background)).toEqual([false]);
    holds[0]!.ok();
    const sent: string[] = [];
    for (let guard = 0; guard < 400; guard++) {
      const open = t.fake.calls.splice(0);
      if (!open.length) break;
      for (const c of open) (c.msg.background && sent.push(c.msg.sessionId), c.ok());
      await flush();
    }
    expect(sent).not.toContain(waiting);
    expect(sent.length).toBeGreaterThan(200);
  });

  it("a background view of a Session that is not live is dropped unless it is unread, without unsubscribing", async () => {
    const t = setup();
    t.follow.seed("idle", view());
    t.follow.seed("kept", view());
    t.listed.set("idle", row("idle", "idle", { live: false }));
    t.listed.set("kept", row("kept", "idle", { live: false }));
    t.unread.add("kept");
    t.follow.opened(undefined);
    void t.follow.resync();
    await flush();
    expect(Object.keys(t.follow.views())).toEqual(["kept"]);
    expect(t.host.dropped).toHaveBeenCalledWith("idle");
    expect(t.fake.of("session.unsubscribe")).toHaveLength(0);
  });
});

describe("side_not_ready burst", () => {
  const sideStopped = (calls: string[] = []) => (msg: Msg) => {
    calls.push(msg.sessionId);
    throw error("side_not_ready", "side stopped");
  };
  const ids = Array.from({ length: 50 }, (_, i) => `s${i}`);

  it("a Session shown before the first connection reports no failure; the connection's resync subscribes it", { tags: ["regression"] }, async () => {
    let connected = false;
    const t = setup({ client: () => (connected ? fake.client : undefined) });
    const fake = t.fake;
    t.shown.set("a", "hash");
    void t.follow.show("a");
    await flush();
    expect(t.host.failed).not.toHaveBeenCalled();
    expect(t.host.error).not.toHaveBeenCalled();
    connected = true;
    t.follow.opened(undefined);
    void t.follow.resync();
    await flush();
    expect(t.fake.subs().map((c) => c.msg.sessionId)).toEqual(["a"]);
  });

  it("one failure report for 50 Sessions", async () => {
    const t = setup({}, sideStopped());
    t.follow.opened(undefined);
    ids.forEach((id) => t.follow.ensure(id));
    await flush();
    expect(t.host.failed).toHaveBeenCalledTimes(1);
    expect(t.host.failed).toHaveBeenCalledWith(ids, "side stopped");
  });

  it("a list reply does not ask again; a side that became ready asks each once", async () => {
    const calls: string[] = [];
    const t = setup({}, sideStopped(calls));
    const gen = t.follow.opened(undefined);
    const rows = ids.map((id) => row(id));
    t.follow.listReplied(gen, rows, []);
    await flush();
    expect(calls).toHaveLength(50);
    t.follow.listReplied(gen, rows, []);
    await flush();
    expect(calls).toHaveLength(50);
    t.follow.listReplied(gen, rows, ["side1"]);
    await flush();
    expect(calls).toHaveLength(100);
    expect(new Set(calls.slice(50)).size).toBe(50);
  });
});

describe("paging", () => {
  const stale = (code: string, sent: Msg[]) => (msg: Msg) => {
    sent.push(msg);
    if (msg.type === "session.page") throw error(code);
    return reply(msg.sessionId);
  };

  it("stale_epoch resubscribes from the oldest loaded turn and keeps a held Session held", async () => {
    const sent: Msg[] = [];
    const t = setup({}, stale("stale_epoch", sent));
    t.follow.seed("a", paged());
    await t.follow.show("a");
    sent.length = 0;
    await t.follow.loadOlder("a");
    const sub = sent.find((m) => m.type === "session.subscribe")!;
    expect(sub.from).toBe("u1");
    expect(sub.background).toBeUndefined();
  });

  it("stale_epoch of a background Session stays background", async () => {
    const sent: Msg[] = [];
    const t = setup({}, stale("stale_epoch", sent));
    t.follow.seed("a", paged());
    await t.follow.background("a");
    sent.length = 0;
    await t.follow.loadOlder("a");
    expect(sent.find((m) => m.type === "session.subscribe")).toMatchObject({ background: true, from: "u1" });
  });

  it("unknown_cursor takes a fresh snapshot", async () => {
    const sent: Msg[] = [];
    const t = setup({}, stale("unknown_cursor", sent));
    t.follow.seed("a", paged());
    await t.follow.show("a");
    sent.length = 0;
    await t.follow.loadOlder("a");
    const sub = sent.find((m) => m.type === "session.subscribe")!;
    expect(sub.sinceSeq).toBe(0);
    expect(sub.from).toBeUndefined();
  });

  it("another error toasts once per cursor and is retried only by a user scroll after 3 s", async () => {
    const sent: Msg[] = [];
    const t = setup({}, stale("boom", sent));
    const pages = () => sent.filter((m) => m.type === "session.page").length;
    t.follow.seed("a", paged());
    await t.follow.loadOlder("a");
    await t.follow.loadOlder("a", { user: true }); // within 3 s
    expect(pages()).toBe(1);
    t.advance(3000);
    await t.follow.loadOlder("a"); // a layout pass never retries
    expect(pages()).toBe(1);
    await t.follow.loadOlder("a", { user: true });
    expect(pages()).toBe(2);
    expect(t.host.error).toHaveBeenCalledTimes(1);
  });
});

describe("close then Undo", () => {
  it("a holding subscribe follows the background one still in flight and the Session ends held", async () => {
    const t = setup();
    t.follow.seed("a", view());
    void t.follow.background("a");
    void t.follow.show("a");
    await flush();
    expect(t.fake.subs().map((c) => !!c.msg.background)).toEqual([true, false]);
    t.fake.subs().forEach((c) => c.ok());
    await flush();
    void t.follow.show("a");
    await flush();
    expect(t.fake.subs()).toHaveLength(2); // held already: nothing more
  });

  it("a background subscribe that fails after the Session was dropped does not bring the intent back", async () => {
    const t = setup();
    void t.follow.show("a");
    await flush();
    t.fake.subs()[0]!.ok();
    await flush();
    void t.follow.background("a");
    await flush();
    t.follow.drop("a");
    t.fake.subs()[1]!.fail("boom");
    await flush();
    void t.follow.show("a");
    await flush();
    expect(t.fake.subs()).toHaveLength(3);
  });

  it("a failed holding subscribe is asked again by the next show", async () => {
    const t = setup();
    void t.follow.show("a");
    await flush();
    t.fake.subs()[0]!.fail("boom");
    await flush();
    void t.follow.show("a");
    await flush();
    expect(t.fake.subs()).toHaveLength(2);
  });
});

describe("catch-up after a reconnect (GH-1192)", () => {
  const ev = (seq: number, part?: Partial<Part>): Event => ({ type: "event", sessionId: "a", seq, part: { type: "assistant_text", id: `t${seq}`, text: `w${seq}`, ...part } as never });
  const state = (seq: number, s: string) => ev(seq, { type: "session_state", id: "session_state", state: s } as never);
  const caught = (replayTo: number, seq = 20, heads: Event[] = [state(19, "running")]): SubscribeResult => ({ ...reply("a"), seq, catchUp: { heads, attentionSeq: 3, replayTo } });
  /** A shown Session at seq 5 whose resubscribe was answered with `r`. */
  async function reconnected(r: SubscribeResult | undefined = caught(17)) {
    const t = setup();
    t.follow.seed("a", view({ logEpoch: "e1", lastSeq: 5, state: "idle" }));
    t.shown.set("a", "tab");
    const changed = vi.fn();
    t.follow.onChange(changed);
    void t.follow.resync();
    await flush();
    t.fake.subs()[0]!.ok(r);
    await flush();
    changed.mockClear();
    return { t, changed, v: () => t.follow.views().a! };
  }

  it("shows the current state at the reply, buffers the replay and applies it in one render when its last event arrived", async () => {
    const { t, changed, v } = await reconnected();
    expect(v().state).toBe("running");
    expect(v().attentionSeq).toBe(3);
    expect(v().lastSeq).toBe(5);
    expect(t.follow.syncing("a")).toBe(true);
    t.follow.apply([ev(6), ev(7)]);
    t.follow.apply([ev(8)]);
    expect(v().order).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
    t.follow.apply([ev(17)]);
    expect(v().order).toEqual(["t6", "t7", "t8", "t17"]);
    expect(v().lastSeq).toBe(17);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(t.follow.syncing("a")).toBe(false);
    // Live after the catch-up: applied as always, a newer state wins.
    t.follow.apply([ev(21), state(22, "idle")]);
    expect(v().order.at(-1)).toBe("t21");
    expect(v().state).toBe("idle");
  });

  it("a state event after the reply wins over the heads", async () => {
    const { t, v } = await reconnected(caught(10));
    t.follow.apply([ev(6), ev(10), state(21, "idle")]);
    expect(v().state).toBe("idle");
    expect(v().order).toEqual(["t6", "t10"]);
  });

  it("a resubscribe during the catch-up keeps the buffer; the new replay starts from the view's seq and each event applies once", async () => {
    const { t, v } = await reconnected();
    t.follow.apply([ev(6), ev(7)]);
    void t.follow.resync();
    await flush();
    expect(t.fake.subs()[1]!.msg.sinceSeq).toBe(5);
    t.follow.apply([ev(8), ev(17)]); // the old feed, before the new reply: nothing flushes yet
    expect(v().order).toEqual([]);
    t.fake.subs()[1]!.ok(caught(9, 20, []));
    await flush();
    expect(t.follow.syncing("a")).toBe(true);
    t.follow.apply([ev(6), ev(7), ev(8), ev(9)]);
    expect(v().order).toEqual(["t6", "t7", "t8", "t9", "t17"]);
    expect(t.follow.syncing("a")).toBe(false);
  });

  it("a resubscribe that fails during the catch-up loses nothing: the old feed's events still apply", async () => {
    const { t, v } = await reconnected();
    t.follow.apply([ev(6), ev(7)]);
    void t.follow.resync();
    await flush();
    t.follow.apply([ev(8)]);
    t.fake.subs()[1]!.fail("boom");
    await flush();
    t.follow.apply([ev(17)]);
    expect(v().order).toEqual(["t6", "t7", "t8", "t17"]);
    expect(t.follow.syncing("a")).toBe(false);
  });

  it("an unread seq above the view's counts as attention for the hidden-page push even when the state ends as it began", async () => {
    const t = setup({ pageVisible: () => false });
    t.follow.seed("a", view({ logEpoch: "e1", lastSeq: 5, state: "idle", attentionSeq: 1 }));
    t.shown.set("a", "tab");
    void t.follow.resync();
    await flush();
    t.fake.subs()[0]!.ok(caught(5, 20, [state(19, "idle")]));
    await flush();
    expect(t.follow.takeHiddenNeed()).toBe(true);
  });

  it("a reply without catchUp (an older daemon) applies the events as they arrive", async () => {
    const { t, v } = await reconnected(reply("a"));
    expect(t.follow.syncing("a")).toBe(false);
    t.follow.apply([ev(6)]);
    expect(v().order).toEqual(["t6"]);
  });

  it("a turn that ended offline still notifies a hidden page when the next turn is already running at the reconnect", async () => {
    const t = setup({ pageVisible: () => false });
    t.follow.seed("a", view({ logEpoch: "e1", lastSeq: 5, state: "running", attentionSeq: 1 }));
    t.shown.set("a", "tab");
    void t.follow.resync();
    await flush();
    t.fake.subs()[0]!.ok(caught(5, 20, [state(19, "running")]));
    await flush();
    expect(t.follow.takeHiddenNeed()).toBe(true);
  });

  it("no hidden-page need when nothing unread happened offline", async () => {
    const t = setup({ pageVisible: () => false });
    t.follow.seed("a", view({ logEpoch: "e1", lastSeq: 5, state: "running", attentionSeq: 3 }));
    t.shown.set("a", "tab");
    void t.follow.resync();
    await flush();
    t.fake.subs()[0]!.ok(caught(5, 20, [state(19, "running")])); // attentionSeq 3 = the view's
    await flush();
    expect(t.follow.takeHiddenNeed()).toBe(false);
  });

  it("nothing to wait for when the replay ends at the view's seq: heads applied, not syncing", async () => {
    const { t, v } = await reconnected(caught(5));
    expect(v().state).toBe("running");
    expect(t.follow.syncing("a")).toBe(false);
  });
});

describe("a Side attached again", { tags: ["regression"] }, () => {
  it("resubscribe asks again for shown Sessions (hold) and background views, from the view's seq (GH-1342)", async () => {
    const t = setup();
    for (const id of ["a", "b"]) t.follow.seed(id, view({ lastSeq: 5, logEpoch: "e1" }));
    t.shown.set("a", "hash");
    t.follow.resubscribe(["a", "b", "c"]);
    await flush();
    expect(t.fake.subs().map((c) => [c.msg.sessionId, c.msg.sinceSeq, !!c.msg.background])).toEqual([["a", 5, false], ["b", 5, true]]);
  });
});
