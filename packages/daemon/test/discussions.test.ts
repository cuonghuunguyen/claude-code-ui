// @module-tag contract
import { describe, expect, it } from "vitest";
import { DISCUSSION_TAG, OUTCOME_TAG, POINT_TAG, type Discussion } from "@claude-ui/protocol";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSettings } from "../src/settings.ts";
import { sanitizeDiscussions, announceText, changedSinceSent, checkCarry, checkPoint, discussionsOk, includable, newPoint, openOf, outcomePrompt, POINT_GUIDE, pointFrame, settled, updateText } from "../src/discussions.ts";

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
