// @module-tag user-visible
// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { badgeText, BUBBLE_KEY, bubbleBadge, bubbleBottom, fitRect, loadBubblePrefs, overlayRect, pickTarget } from "./assistant-bubble.ts";
import type { Waiting } from "./focus.ts";

const s = (id: string, o: Partial<SessionListItem> = {}): SessionListItem => ({ id, cwd: "/p", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title: id, lastActivity: 0, archived: false, transcript: true, ...o });
const w = (sessionId: string) => ({ sessionId, part: { id: `r-${sessionId}` }, since: 0 }) as unknown as Waiting;

describe("assistant bubble", () => {
  it("the target is the stored Assistant session, else the newest, never an archived or non-Assistant one", () => {
    const list = [s("old", { assistant: true, lastActivity: 1 }), s("new", { assistant: true, lastActivity: 5 }), s("gone", { assistant: true, lastActivity: 9, archived: true }), s("proj", { lastActivity: 99 })];
    expect(pickTarget(list, "old")).toBe("old");
    expect(pickTarget(list, "gone")).toBe("new");
    expect(pickTarget(list, "proj")).toBe("new");
    expect(pickTarget(list)).toBe("new");
    expect(pickTarget([s("proj")])).toBeUndefined();
  });

  it("a scheduled run neither takes the place of the user's own Assistant session nor counts in the badge", () => {
    const own = { id: "own", assistant: true, archived: false, lastActivity: 1 };
    const run = { id: "run", assistant: true, archived: false, lastActivity: 9, scheduledTaskId: "t1" };
    expect(pickTarget([own, run] as never)).toBe("own");
    expect(pickTarget([run] as never)).toBeUndefined();
    expect(pickTarget([own, run] as never, "run")).toBe("run");
    expect(bubbleBadge([own, run] as never, [], new Set(["own", "run"]))).toBe(1);
  });

  it("the badge counts watched sessions' requests and unread Assistant sessions", () => {
    const list = [s("A", { assistant: true }), s("W", { watchedBy: "A" }), s("X"), s("Z", { watchedBy: "A", archived: true })];
    expect(bubbleBadge(list, [w("W"), w("X"), w("Z")], new Set())).toBe(1);
    expect(bubbleBadge(list, [w("W")], new Set(["A", "X"]))).toBe(2);
    expect(bubbleBadge(list, [], new Set(["X"]))).toBe(0);
    expect(badgeText(120)).toBe("99+");
    expect(badgeText(7)).toBe("7");
  });

  it("the bubble stays in the corner when no prompt box is under it and rises above one that is", () => {
    const vp = { w: 1440, h: 900 };
    expect(bubbleBottom(vp, [{ left: 336, right: 1104, top: 760, bottom: 884 }])).toBe(16);
    expect(bubbleBottom(vp, [{ left: 760, right: 1432, top: 780, bottom: 892 }])).toBe(128);
    expect(bubbleBottom(vp, [])).toBe(16);
  });

  it("the overlay opens above the bubble inside the viewport", () => {
    const r = overlayRect({ w: 1440, h: 900 }, 68);
    expect(r.x).toBe(1004);
    expect(r.w).toBe(420);
    expect(r.y + r.h).toBe(900 - 68 - 8);
    const small = overlayRect({ w: 360, h: 640 }, 68);
    expect(small.w).toBeGreaterThanOrEqual(320);
    expect(small.x).toBeGreaterThanOrEqual(0);
  });

  it("a rect stored on a bigger screen is moved and shrunk wholly into the viewport", { tags: ["regression"] }, () => {
    expect(fitRect({ x: 1000, y: 100, w: 420, h: 700 }, { w: 1280, h: 800 })).toEqual({ x: 860, y: 100, w: 420, h: 700 });
    expect(fitRect({ x: 1000, y: 300, w: 420, h: 700 }, { w: 1280, h: 800 })).toEqual({ x: 860, y: 100, w: 420, h: 700 });
    expect(fitRect({ x: -50, y: -9, w: 2000, h: 2000 }, { w: 1000, h: 700 })).toEqual({ x: 0, y: 0, w: 1000, h: 700 });
    expect(fitRect({ x: 0, y: 0, w: 100, h: 100 }, { w: 1000, h: 700 })).toMatchObject({ w: 320, h: 240 });
  });

  describe("prefs", () => {
    beforeEach(() => localStorage.clear());
    it("survive bad storage", () => {
      localStorage.setItem(BUBBLE_KEY, "{garbage");
      expect(loadBubblePrefs()).toEqual({});
      localStorage.setItem(BUBBLE_KEY, JSON.stringify({ hidden: true, target: "A", rect: { x: 1, y: "no", w: 3, h: 4 } }));
      expect(loadBubblePrefs()).toEqual({ hidden: true, target: "A" });
    });
  });
});
