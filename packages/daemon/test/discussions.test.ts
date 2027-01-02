// @module-tag contract
import { describe, expect, it, vi } from "vitest";
import { DISCUSSION_TAG, OUTCOME_TAG, POINT_TAG, type Discussion } from "@claude-ui/protocol";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSettings } from "../src/settings.ts";
import { createPromptQueue } from "../src/prompt-queue.ts";
import type { Session } from "../src/session.ts";
import { fakeSessions } from "./fake-sessions.ts";
import { sanitizeDiscussions, announceText, changedSinceSent, checkCarry, checkPoint, discussionsOk, includable, newPoint, openOf, outcomePrompt, POINT_GUIDE, pointFrame, settled, updateText, createDiscussions, type Discussions } from "../src/discussions.ts";

const disc = (over: Partial<Discussion> = {}): Discussion => ({
  id: "d1", partId: "m1:0", at: 1, title: "Reply", state: "active",
  points: [
    { id: "p1", at: 1, sessionId: "a1", title: "q1", status: "done", outcome: "Use A.\nKeep B.", anchor: { quote: 'say "hi"', prefix: "", suffix: "" } },
    { id: "p2", at: 2, sessionId: "a2", title: "q2", status: "done", outcome: "No decision." },
    { id: "p3", at: 3, sessionId: "a3", title: "q3", status: "skipped", outcome: "x" },
    { id: "p4", at: 4, sessionId: "a4", title: "q4", status: "failed" },
  ],
  ...over,
});

describe("prompts", () => {
  it("every tag line matches its protocol regexp", () => {
    const d = disc();
    expect(DISCUSSION_TAG.exec(announceText(d).split("\n")[0]!)?.slice(1)).toEqual(["d1", "2", undefined]);
    expect(DISCUSSION_TAG.exec(updateText(d, 3).split("\n")[0]!)?.[3]).toBe("3");
    expect(OUTCOME_TAG.exec(outcomePrompt("p1").split("\n")[0]!)?.[1]).toBe("p1");
    expect(POINT_TAG.exec(pointFrame("p1", undefined, "reply", "why?").split("\n")[0]!)?.[1]).toBe("p1");
  });
  it("announce lists included Points only, one line outcome, quote without quotes or newlines, and the carried message", () => {
    const t = announceText(disc(), "Go on");
    expect(t).toContain('1. On: "say  hi "');
    expect(t).toContain("   Outcome: Use A. / Keep B.");
    expect(t).toContain("2. On your whole reply");
    expect(t).not.toContain("3. ");
    expect(t.endsWith("User message:\nGo on")).toBe(true);
    expect(announceText(disc())).not.toContain("User message:");
  });
  it("point frame: excerpt, or the whole reply cut to 4000", () => {
    expect(pointFrame("p", { quote: "the quote", prefix: "", suffix: "" }, "ignored", "why?")).toContain('"""\nthe quote\n"""');
    expect(pointFrame("p", undefined, "x".repeat(5000), "why?").length).toBeLessThan(4300 + POINT_GUIDE.length);
    expect(pointFrame("p", undefined, "r", "why?")).toContain(`${POINT_GUIDE}\nThe user's question:\nwhy?`);
  });
});

describe("state", () => {
  it("includable, settled, changedSinceSent", () => {
    const d = disc();
    expect(includable(d).map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(settled(d)).toBe(true);
    expect(settled(disc({ points: [{ ...d.points[0]!, status: "summarizing" }] }))).toBe(false);
    // Nothing sent yet (no sentAt): nothing can have changed since.
    expect(changedSinceSent(d)).toEqual([]);
    d.sentAt = 5;
    d.points[0]!.sentOutcome = "Use A.\nKeep B.";
    d.points[1]!.sentOutcome = "old";
    expect(changedSinceSent(d).map((p) => p.id)).toEqual(["p2"]);
    expect(updateText(d, 1)).toContain("changed these outcomes");
  });
  it("openOf finds the not sent one", () => {
    expect(openOf({ s: [disc({ state: "sent" }), disc({ id: "d2" })] }, "s")?.id).toBe("d2");
    expect(openOf({ s: [disc({ state: "sent" })] }, "s")).toBeUndefined();
  });
  it("newPoint titles with the first line of the question", () => {
    expect(newPoint("p", "s", undefined, "  first\nsecond", 5)).toMatchObject({ title: "first", status: "open", at: 5 });
  });
});

describe("validation", () => {
  it("checkPoint and checkCarry name the first problem", () => {
    expect(checkPoint({ partId: "m:0", title: "t", text: "q" })).toBeUndefined();
    expect(checkPoint({ partId: "", title: "t", text: "q" })).toMatch(/partId/);
    expect(checkPoint({ partId: "m:0", title: "t", text: " " })).toMatch(/text/);
    expect(checkPoint({ partId: "m:0", title: "t", text: "q", anchor: { quote: "x".repeat(301), prefix: "", suffix: "" } })).toMatch(/anchor/);
    expect(checkCarry({ text: "x".repeat(20_001) })).toMatch(/carry/);
    expect(checkCarry({ text: "ok", images: ["data:image/png;base64,AA"] })).toBeUndefined();
  });
  it("discussionsOk accepts a stored map and rejects two open Discussions of one owner, unknown status and too many Points", () => {
    expect(discussionsOk({ s: [disc()] })).toBe(true);
    expect(discussionsOk({ s: [disc(), disc({ id: "d2" })] })).toBe(false);
    expect(discussionsOk({ s: [disc({ points: [{ ...disc().points[0]!, status: "weird" as never }] })] })).toBe(false);
    expect(discussionsOk({ s: [disc({ points: Array.from({ length: 21 }, (_, i) => ({ ...disc().points[0]!, id: `p${i}` })) })] })).toBe(false);
    expect(discussionsOk([])).toBe(false);
  });
});

describe("stored map", () => {
  it("one bad entry or a second active Discussion never empties the map", { tags: ["regression"] }, () => {
    const good = disc({ id: "g" });
    const out = sanitizeDiscussions({ a: [good, { id: "bad" }, disc({ id: "g2" })], b: [disc({ id: "s", state: "sent", sentAt: 1 })], c: "nope" })!;
    expect(Object.keys(out).sort()).toEqual(["a", "b"]);
    expect(out.a!.map((d) => [d.id, d.state])).toEqual([["g", "active"], ["g2", "sent"]]);
    expect(out.a![1]!.notice).toContain("another reply is active");
    expect(sanitizeDiscussions([])).toBeUndefined();
  });
  it("a settings file with a bad Discussion and a good one loads the good one", { tags: ["regression"] }, () => {
    const file = join(mkdtempSync(join(tmpdir(), "disc-")), "settings.json");
    writeFileSync(file, JSON.stringify({ discussion: { byOwner: { s: [disc({ id: "ok" }), { id: "broken", state: "weird" }] } } }));
    expect(createSettings({ file }).get().discussion.byOwner.s!.map((d) => d.id)).toEqual(["ok"]);
  });
  it("changeDiscussions never writes two active Discussions of one owner", { tags: ["regression"] }, () => {
    const file = join(mkdtempSync(join(tmpdir(), "disc-")), "settings.json");
    const s = createSettings({ file });
    s.changeDiscussions((all) => void (all.s = [disc({ id: "a" }), disc({ id: "b" })]));
    expect(s.get().discussion.byOwner.s!.filter((d) => d.state === "active")).toHaveLength(1);
    // The file itself holds one active (the reader would hide a bad write).
    const raw = JSON.parse(readFileSync(file, "utf8")) as { discussion: { byOwner: { s: { state: string }[] } } };
    expect(raw.discussion.byOwner.s.filter((d) => d.state === "active")).toHaveLength(1);
  });
});

const flush = () => new Promise((r) => setTimeout(r, 0));

type Seeded = Partial<Discussion> & { state?: Discussion["state"] };
const pointOf = (id: string, sessionId: string, status: Discussion["points"][number]["status"] = "open", over: object = {}) => ({ id, at: 1, sessionId, title: "q", status, ...over });

/** The module over the real settings store and prompt queue; sessions are fakes that answer on demand. */
function harness(seeded?: (store: ReturnType<typeof createSettings>) => void) {
  const store = createSettings();
  seeded?.(store);
  const loaded = new Map<string, ReturnType<typeof fakeSession>>();
  function fakeSession(id: string) {
    const listeners: ((e: { part: { type: string } }) => void)[] = [];
    const s = {
      id, idle: true, prompts: [] as string[], shown: [] as any[],
      subscribe: (_since: number, fn: (e: { part: { type: string } }) => void) => (listeners.push(fn), () => {}),
      emit: (part: { type: string; [k: string]: unknown }) => listeners.forEach((fn) => fn({ part })),
      isLive: () => true,
      takesQueued: () => s.idle,
      setQueue: (items: any[]) => void (s.shown = items),
    };
    return s;
  }
  let queue!: ReturnType<typeof createPromptQueue>;
  let discussions!: Discussions;
  const prompt = async (s: ReturnType<typeof fakeSession>, text: string) => {
    s.prompts.push(text);
    s.idle = false;
    s.emit({ type: "user_text", text });
    return undefined;
  };
  const remove = async (id: string) => void loaded.delete(id);
  const sessions = fakeSessions(loaded, { prompt, remove });
  queue = createPromptQueue({
    ready: (id) => !!loaded.get(id)?.idle,
    kinds: () => discussions.queueKinds,
    send: async (id, item) => prompt(loaded.get(id)!, item.text),
    show: (id, items) => loaded.get(id)?.setQueue(items),
  });
  const counts = { broadcasts: 0, forks: 0 };
  const dropped: string[] = [];
  const add = (id: string) => {
    const s = fakeSession(id);
    loaded.set(id, s);
    discussions?.track(s as unknown as Session);
    return s;
  };
  discussions = createDiscussions({
    store,
    broadcast: () => void counts.broadcasts++,
    queue,
    sessions,
    spawnPoint: async () => {
      const s = add(`fork${++counts.forks}`);
      return { session: { id: s.id } as never, from: "f" };
    },
    dropLink: (id) => void dropped.push(id),
    cancelContinue: () => {},
    clock: () => 100,
  });
  const owner = add("owner");
  const request = async (msg: { type: string; [k: string]: unknown }, o = owner) => {
    const out = await discussions.request(o as unknown as Session, { sessionId: o.id, ...msg } as never);
    return "error" in out ? { code: out.error.code, result: undefined } : { code: undefined, result: out.result as any };
  };
  const answer = async (s: ReturnType<typeof fakeSession>, text?: string, isError?: boolean) => {
    if (text) s.emit({ type: "assistant_text", text });
    s.emit({ type: "turn_result", isError });
    s.idle = true;
    queue.kick(s.id);
    await flush();
  };
  /** A Discussion `d1` of the owner, one fake Point session `s1`, `s2`, … per status. */
  const seed = (statuses: Discussion["points"][number]["status"][], over: Seeded = {}) => {
    statuses.forEach((_, i) => add(`s${i + 1}`));
    store.changeDiscussions((all) => void (all.owner = [{ id: "d1", partId: "m:0", at: 1, title: "Reply", state: "active", points: statuses.map((st, i) => pointOf(`p${i + 1}`, `s${i + 1}`, st, st === "done" ? { outcome: `Use ${i + 1}.` } : {})), ...over }]));
  };
  const d = (id = "d1") => store.get().discussion.byOwner.owner?.find((x) => x.id === id);
  const end = (extra: object = {}) => request({ type: "discussion.end", id: "d1", ...extra });
  return { store, loaded, add, queue, discussions, owner, request, answer, seed, d, end, counts, dropped, s: (n: number) => loaded.get(`s${n}`)! };
}

describe("Discussions module", { tags: ["user-visible"] }, () => {
  describe("End waits for every open Point", () => {
    it("End writes the outcome of each open Point first, then sends exactly one turn with all", async () => {
      const h = harness();
      h.seed(["open", "open"]);
      await h.end();
      await flush();
      expect(h.s(1).prompts[0]!.split("\n")[0]).toBe('<claude-ui-outcome point="p1"/>');
      await h.answer(h.s(1), "Use A.");
      expect(h.owner.prompts).toEqual([]);
      await h.answer(h.s(2), "Use B.");
      expect(h.owner.prompts).toHaveLength(1);
      expect(h.owner.prompts[0]).toContain('points="2"');
      expect(h.owner.prompts[0]).toContain("Use B.");
      expect(h.d()).toMatchObject({ state: "sent", sentAt: 100 });
    });
    it("End while the only Point is summarizing and nothing typed waits for the outcome, then sends it when the outcome really arrives", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["open"]);
      await h.request({ type: "discussion.done", id: "d1", pointId: "p1" });
      await flush();
      expect(h.d()!.points[0]!.status).toBe("summarizing");
      await h.end();
      await flush();
      expect(h.d()!.state).toBe("ending");
      expect(h.owner.prompts).toEqual([]);
      await h.answer(h.s(1), "Use A.");
      expect(h.d()!.state).toBe("sent");
      expect(h.owner.prompts[0]).toContain("1. On your whole reply");
    });
  });

  describe("a failed or empty outcome does not block", () => {
    it.each([["failed turn", "x", true], ["empty answer", undefined, false]] as const)("%s: the other Point is sent alone", async (_n, text, isError) => {
      const h = harness();
      h.seed(["open", "open"]);
      await h.end();
      await flush();
      await h.answer(h.s(1), text, isError);
      await h.answer(h.s(2), "Use B.");
      expect(h.d()!.points[0]!.status).toBe("failed");
      expect(h.owner.prompts).toHaveLength(1);
      expect(h.owner.prompts[0]).toContain('points="1"');
    });
    it("a failed Point whose session is gone is left out of the turn while the others are sent", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["done", "failed"]);
      h.loaded.delete("s2");
      await h.end();
      await flush();
      expect(h.d()).toMatchObject({ state: "sent", sentAt: 100 });
      expect(h.owner.prompts[0]).toContain('points="1"');
    });
    it("End where the only open Point's session is gone does not leave the Discussion ending: Cancel send, End and a Point on another reply work", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["open"]);
      h.loaded.delete("s1");
      expect((await h.end()).code).toBeUndefined();
      await flush();
      expect(h.d()!.state).toBe("active");
      expect(h.d()!.notice).toContain("Nothing was sent");
      expect(h.owner.prompts).toEqual([]);
      expect((await h.end()).code).toBeUndefined();
      expect(h.d()!.state).toBe("sent");
      expect(h.d()!.sentAt).toBeUndefined();
      expect(h.d()!.points[0]).toMatchObject({ status: "failed", error: "The side session is gone" });
    });
  });

  it("Cancel send takes the queued message back with the carried text; Cancel sends nothing", async () => {
    const h = harness();
    h.seed(["done"]);
    h.owner.idle = false;
    await h.end({ carry: { text: "typed" } });
    expect(h.d()!.state).toBe("ending");
    expect(h.owner.shown).toMatchObject([{ discussionChip: { points: 1, waiting: false } }]);
    expect((await h.request({ type: "discussion.cancelSend", id: "d1" })).result).toEqual({ carry: "typed" });
    expect(h.d()!.state).toBe("active");
    expect(h.owner.shown).toEqual([]);
    expect((await h.request({ type: "discussion.cancelSend", id: "d1" })).code).toBe("discussion_busy");
    await h.end();
    expect(h.owner.shown).toHaveLength(1);
    await h.request({ type: "discussion.cancel", id: "d1" });
    expect(h.owner.shown).toEqual([]);
    expect(h.d()).toBeUndefined();
    expect(h.loaded.has("s1")).toBe(false);
    expect(h.owner.prompts).toEqual([]);
  });

  it("a message queued behind the announce turn goes out when the Discussion is cancelled", { tags: ["regression"] }, async () => {
    const h = harness();
    h.seed(["summarizing"]);
    h.store.changeDiscussions((all) => void (all.owner![0]!.state = "ending"));
    h.queue.enqueue("owner", { text: "", images: [], discussion: "d1" });
    h.queue.enqueue("owner", { text: "after", images: [] });
    await flush();
    expect(h.owner.prompts).toEqual([]);
    await h.request({ type: "discussion.cancel", id: "d1" });
    await flush();
    expect(h.owner.prompts).toEqual(["after"]);
  });

  describe("two Discussions on one session", () => {
    const second = (h: ReturnType<typeof harness>) =>
      h.store.changeDiscussions((all) => void all.owner!.push({ id: "d2", partId: "m:5", at: 2, title: "R2", state: "active", points: [pointOf("p9", "zz", "done", { outcome: "B" })] }));
    const ids = (h: ReturnType<typeof harness>) => h.store.get().discussion.byOwner.owner?.map((x) => x.id).sort();

    it("a Point on another reply is refused while one is active, and nothing is forked", async () => {
      const h = harness();
      h.seed(["open"]);
      expect((await h.request({ type: "discussion.point", partId: "m:9", title: "t", text: "q" })).code).toBe("discussion_active");
      expect(h.counts.forks).toBe(0);
    });
    it("Cancel send of an ending Discussion while another is active keeps both; the ended one hands its message back", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["done"]);
      h.owner.idle = false;
      await h.end({ carry: { text: "typed" } });
      second(h);
      expect((await h.request({ type: "discussion.cancelSend", id: "d1" })).result).toEqual({ carry: "typed" });
      expect(ids(h)).toEqual(["d1", "d2"]);
      expect(h.d()).toMatchObject({ state: "sent", notice: expect.stringContaining("another reply is active") });
      expect(h.d()!.sentAt).toBeUndefined();
      expect(h.store.get().discussion.byOwner.owner!.filter((x) => x.state === "active")).toHaveLength(1);
    });
    it("the ending Discussion's outcome fails while another is active: both stay", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["open"]);
      h.s(1).idle = false;
      await h.end();
      second(h);
      h.queue.remove("s1", h.queue.items("s1")[0]!.id);
      await flush();
      expect(h.d()!.state).toBe("sent");
      expect(ids(h)).toEqual(["d1", "d2"]);
    });
    it("a restart with an ending and an active Discussion keeps every Discussion and the typed message", { tags: ["regression"] }, () => {
      const pt = (id: string) => [pointOf(id, id, "done", { outcome: "o" })];
      const h = harness((s) => {
        s.changeDiscussions((all) => void (all.sess = [{ id: "d1", partId: "m:0", at: 1, title: "t", state: "ending", carry: "msg", points: pt("p1") }]));
        s.changeDiscussions((all) => void all.sess!.push({ id: "d2", partId: "m:5", at: 2, title: "t", state: "active", points: pt("p2") }));
        s.changeDiscussions((all) => void (all.other = [{ id: "d0", partId: "m:7", at: 0, title: "t", state: "sent", sentAt: 1, points: pt("p0") }]));
      });
      expect(Object.keys(h.store.get().discussion.byOwner).sort()).toEqual(["other", "sess"]);
      expect(h.store.get().discussion.byOwner.sess!.map((x) => [x.id, x.state, x.carry])).toEqual([["d1", "sent", "msg"], ["d2", "active", undefined]]);
    });
  });

  describe("restart", () => {
    const seedSess = (d: Partial<Discussion>) => (s: ReturnType<typeof createSettings>) =>
      s.changeDiscussions((all) => void (all.owner = [{ id: "d1", partId: "m:0", at: 1, title: "t", state: "active", points: [pointOf("p1", "x", "done", { outcome: "o" })], ...d }]));
    it("a restart turns an ending Discussion active again with a notice and keeps the whole typed message; Cancel send hands it back", async () => {
      const long = "m".repeat(500);
      const h = harness(seedSess({ state: "ending", carry: long }));
      expect(h.d()).toMatchObject({ state: "active", carry: long, notice: expect.stringContaining("interrupted by a restart") });
      expect((await h.request({ type: "discussion.cancelSend", id: "d1" })).result).toEqual({ carry: long });
      expect(h.d()!.carry).toBeUndefined();
    });
    it("a restart turns a summarizing Point into failed", () => {
      const h = harness(seedSess({ points: [pointOf("p1", "x", "summarizing")] }));
      expect(h.d()!.points[0]).toMatchObject({ status: "failed", error: "Interrupted by a restart" });
    });
  });

  describe("restart while ending, then End again", () => {
    it("End again sends the message kept from the restart (with the retried outcome), joined with a new one", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["failed"], { carry: "my long message", notice: "Sending was interrupted by a restart. Press End again; your message was not sent." });
      expect((await h.end({ carry: { text: "and more" } })).code).toBeUndefined();
      await flush();
      await h.answer(h.s(1), "Use A.");
      expect(h.d()!.state).toBe("sent");
      expect(h.owner.prompts[0]).toContain("1. On your whole reply");
      expect(h.owner.prompts[0]).toContain("my long message\n\nand more");
      expect(h.d()!.carry).toBeUndefined();
    });
    it("End again with only the kept message and nothing else to write still sends it; the banner data (carry) is there until then", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["skipped"], { carry: "kept" });
      await h.end();
      await flush();
      expect(h.owner.prompts).toEqual(["kept"]);
    });
    it("a Point retried after the Discussion ended without a send reaches the agent with Send update (the announce turn)", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["skipped"]);
      await h.end();
      expect(h.d()!.state).toBe("sent");
      await h.request({ type: "discussion.skip", id: "d1", pointId: "p1", skipped: false });
      await h.request({ type: "discussion.outcome", id: "d1", pointId: "p1", outcome: "Use A." });
      expect((await h.request({ type: "discussion.update", id: "d1" })).code).toBeUndefined();
      await flush();
      expect(h.d()!.sentAt).toBeDefined();
      expect(h.owner.prompts[0]!.split("\n")[0]).toBe('<claude-ui-discussion id="d1" points="1"/>');
    });
  });

  describe("other rules", () => {
    it("a kept message and a new one that together pass the cap are refused whole, nothing is cut", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["done"], { carry: "k".repeat(19_990) });
      expect((await h.end({ carry: { text: "TAIL-OF-NEW-MESSAGE" } })).code).toBe("bad_request");
      expect(h.d()!.state).toBe("active");
      expect(h.d()!.carry).toHaveLength(19_990);
    });
    it("the last Point deleted while ending (no message) ends cleanly: the empty Discussion is removed", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["open"]);
      h.s(1).idle = false;
      await h.end();
      expect(h.d()!.state).toBe("ending");
      await h.request({ type: "discussion.deletePoint", id: "d1", pointId: "p1" });
      await vi.waitFor(() => expect(h.d()).toBeUndefined());
      expect((await h.request({ type: "discussion.point", partId: "m:9", title: "t", text: "q" })).code).toBeUndefined();
    });
    it("Skip of the only waiting Point while ending sends the held message", { tags: ["regression"] }, async () => {
      const h = harness();
      h.seed(["open"]);
      h.s(1).idle = false;
      await h.end({ carry: { text: "go on" } });
      await h.request({ type: "discussion.skip", id: "d1", pointId: "p1", skipped: true });
      await flush();
      expect(h.d()!.state).toBe("sent");
      expect(h.owner.prompts).toEqual(["go on"]);
    });
    it("End with only skipped Points ends without a send: no sentAt, nothing to update; End twice is refused", async () => {
      const h = harness();
      h.seed(["skipped"]);
      expect((await h.end()).code).toBeUndefined();
      await flush();
      expect(h.d()!.state).toBe("sent");
      expect(h.d()!.sentAt).toBeUndefined();
      expect(h.owner.prompts).toEqual([]);
      expect((await h.request({ type: "discussion.update", id: "d1" })).code).toBe("bad_request");
      expect((await h.end()).code).toBe("discussion_busy");
    });
  });
});
