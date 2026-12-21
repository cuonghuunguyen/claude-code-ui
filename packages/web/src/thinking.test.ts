// @module-tag user-visible
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { endsInLiveThinking, loadThinking, saveThinking, subscribeThinking, THINKING_KEY, thinkingPreview, toggleThinking } from "./thinking.ts";

beforeEach(() => localStorage.clear());

describe("Show thinking preference", () => {
  it("hides by default; show saves claude-ui.thinking=show and notifies; toggleThinking flips and returns the mode", () => {
    expect(loadThinking()).toBe("hide");
    const listener = vi.fn();
    const off = subscribeThinking(listener);
    saveThinking("show");
    expect(localStorage.getItem(THINKING_KEY)).toBe("show");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(toggleThinking()).toBe("hide");
    expect(localStorage.getItem(THINKING_KEY)).toBeNull();
    expect(toggleThinking()).toBe("show");
    expect(loadThinking()).toBe("show");
    expect(listener).toHaveBeenCalledTimes(3);
    off();
    saveThinking("hide");
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe("thinkingPreview", () => {
  it("is the bold title, else the first line without Markdown markers, at most 200 characters", () => {
    expect(thinkingPreview("**Planning the fix**\n\nFirst I read the file.")).toBe("Planning the fix");
    expect(thinkingPreview("\n## Look at `a.ts` now\nmore")).toBe("Look at a.ts now");
    expect(thinkingPreview("  \n> *quoted* text")).toBe("quoted text");
    expect(thinkingPreview("x".repeat(300))).toHaveLength(200);
    expect(thinkingPreview("")).toBe("");
  });
});

describe("endsInLiveThinking", () => {
  it("is true only when the last item is a streaming thinking part", () => {
    const k = (streaming: boolean) => ({ kind: "part", part: { type: "thinking" as const, id: "k", text: "x", streaming } });
    const t = { kind: "part", part: { type: "assistant_text" as const, id: "t", text: "x", streaming: false } };
    expect(endsInLiveThinking([t, k(true)])).toBe(true);
    expect(endsInLiveThinking([k(true), t])).toBe(false);
    expect(endsInLiveThinking([k(false)])).toBe(false);
    expect(endsInLiveThinking([])).toBe(false);
  });
});
