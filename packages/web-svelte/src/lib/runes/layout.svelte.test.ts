// @module-tag user-visible
// The runes of layout.svelte.ts (React: useLayout and useMinWidth of layout-react.ts); the layout logic itself is tested in packages/web/src/layout.test.ts.
import { flushSync } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_LAYOUT, areaOf, loadLayout, movePane, resetLayout, saveLayout } from "@web/layout.ts";
import { layout, minWidth } from "./layout.svelte.ts";

afterEach(() => (vi.restoreAllMocks(), resetLayout(), localStorage.clear()));

/** Runs `read` in an effect, as a component's template would, and collects what it returns on every run. */
function observe<T>(read: () => T) {
  const seen: T[] = [];
  const stop = $effect.root(() => {
    $effect(() => void seen.push(read()));
  });
  flushSync();
  return { seen, stop };
}

it("layout re-renders on save and on another tab's storage event", () => {
  const l = layout();
  const { seen, stop } = observe(() => `${areaOf(l.current, "terminal")} ${l.current.side}`);
  expect(seen.at(-1)).toBe("bottom right");
  saveLayout(movePane(loadLayout(), "terminal", "side"));
  flushSync();
  expect(seen.at(-1)).toBe("side right");
  localStorage.setItem("claude-ui.layout", JSON.stringify({ ...DEFAULT_LAYOUT, side: "left" }));
  window.dispatchEvent(new StorageEvent("storage", { key: "claude-ui.layout" }));
  flushSync();
  expect(seen.at(-1)).toBe("bottom left");
  stop();
});

it("minWidth follows matchMedia change events", () => {
  let wide = true;
  const ls = new Set<() => void>();
  const original = window.matchMedia;
  window.matchMedia = ((q: string) => ({
    get matches() {
      return wide;
    },
    media: q,
    addEventListener: (_: string, l: () => void) => ls.add(l),
    removeEventListener: (_: string, l: () => void) => ls.delete(l),
  })) as never;
  try {
    const w = minWidth(() => 1024);
    const { seen, stop } = observe(() => String(w.current));
    expect(seen.at(-1)).toBe("true");
    wide = false;
    ls.forEach((l) => l());
    flushSync();
    expect(seen.at(-1)).toBe("false");
    stop();
  } finally {
    window.matchMedia = original;
  }
});
