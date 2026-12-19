// @module-tag regression
// The bubble rises above a restored Aside overlay in the corner (UI test of GH-1308).
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { startLift } from "./assistant-bubble-lift.ts";

const rectOf = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON() {} }) as DOMRect;

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("assistant bubble placement", () => {
  it("rises above an Aside overlay over the corner, not above the bubble's own overlay", async () => {
    Object.assign(window, { innerWidth: 1440, innerHeight: 900 });
    document.body.innerHTML = '<div data-testid="work-area"></div><section data-aside-overlay="true" id="aside"></section><section data-aside-overlay="true" data-assistant-overlay="" id="own"></section>';
    vi.spyOn(document.getElementById("aside")!, "getBoundingClientRect").mockReturnValue(rectOf(800, 140, 1440, 900));
    vi.spyOn(document.getElementById("own")!, "getBoundingClientRect").mockReturnValue(rectOf(1000, 200, 1424, 840));
    const seen: number[] = [];
    const lift = startLift((b) => seen.push(b));
    await new Promise((r) => requestAnimationFrame(() => r(0)));
    expect(seen.at(-1)).toBe(900 - 140 + 8);
    document.getElementById("aside")!.remove();
    lift.rescan();
    await new Promise((r) => requestAnimationFrame(() => r(0)));
    expect(seen.at(-1)).toBe(16);
    lift.stop();
  });
});
