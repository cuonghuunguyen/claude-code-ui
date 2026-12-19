// @module-tag user-visible
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { TIMESTAMPS_KEY, loadTimestamps, stampText, subscribeTimestamps, toggleTimestamps } from "./timestamps.ts";

afterEach(() => localStorage.clear());

it("timestamps are hidden by default; toggling saves claude-ui.timestamps=show and notifies", () => {
  const seen = vi.fn();
  const off = subscribeTimestamps(seen);
  expect(loadTimestamps()).toBe(false);
  expect(toggleTimestamps()).toBe(true);
  expect(localStorage.getItem(TIMESTAMPS_KEY)).toBe("show");
  expect(loadTimestamps()).toBe(true);
  expect(toggleTimestamps()).toBe(false);
  expect(localStorage.getItem(TIMESTAMPS_KEY)).toBeNull();
  expect(seen).toHaveBeenCalledTimes(2);
  off();
});

it("stampText shows the time for today and the date and time for another day", () => {
  const now = new Date(2026, 9, 5, 15, 30).getTime();
  const today = stampText(new Date(2026, 9, 5, 9, 5).getTime(), now);
  const other = stampText(new Date(2026, 9, 3, 9, 5).getTime(), now);
  expect(today).toBe(new Date(2026, 9, 5, 9, 5).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  expect(other).toContain("2026");
  expect(other).not.toBe(today);
});
