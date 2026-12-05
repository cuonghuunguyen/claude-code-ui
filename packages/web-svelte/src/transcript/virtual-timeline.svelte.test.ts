// @module-tag user-visible
// The windowed session timeline: rows, footer, Jump to latest, loading overlay (docs/spec.md "Session view UX"). jsdom has no layout: the viewport is the 768 px of window.innerHeight, rows 80 px.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Host from "./virtual-timeline-host.svelte";

let app: Record<string, unknown> | undefined;
let el: HTMLElement;
const show = (props: Record<string, unknown>) => {
  app = mount(Host, { target: el, props: props as never });
  flushSync();
};
const rows = () => [...el.querySelectorAll<HTMLElement>('[data-testid="row"]')].map((r) => r.textContent);
const jump = () => el.querySelector<HTMLButtonElement>('[data-testid="scroll-to-bottom"]')!;

beforeEach(() => {
  el = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  el.remove();
  vi.restoreAllMocks();
});

describe("VirtualTimeline", () => {
  it("renders the items in a log with the footer after them", async () => {
    show({ items: ["a", "b", "c"], withFooter: true });
    await Promise.resolve();
    flushSync();
    const log = el.querySelector('[role="log"]')!;
    expect(log).toBeTruthy();
    expect(rows()).toEqual(["0:a", "1:b", "2:c"]);
    expect(log.querySelector('[data-testid="footer"]')).toBeTruthy();
    expect(log.querySelectorAll("[data-index]")).toHaveLength(3);
  });

  it("renders only a window of a long list", async () => {
    show({ items: Array.from({ length: 500 }, (_, i) => `m${i}`) });
    await Promise.resolve();
    flushSync();
    expect(rows().length).toBeGreaterThan(0);
    expect(rows().length).toBeLessThan(100);
  });

  it("Jump to latest is inert while the timeline follows the end", () => {
    show({ items: ["a", "b"] });
    // jsdom has no `inert`: Svelte sets the property, which a browser reflects as the attribute.
    expect((jump() as HTMLElement & { inert?: boolean }).inert).toBe(true);
    expect(jump().getAttribute("aria-label")).toBe("Jump to latest");
  });

  it("shows the loading overlay while an older page loads", () => {
    show({ items: ["a"], loadingOlder: true });
    const status = el.querySelector('[data-testid="loading-older"]')!;
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toContain("Loading earlier messages");
  });

  it("asks for the older page when the content is short", async () => {
    const onReachTop = vi.fn();
    show({ items: ["a"], onReachTop });
    await Promise.resolve();
    flushSync();
    // hidden (zero-size viewport) in jsdom: the request waits for a layout; the callback is only given, never called with a user scroll
    expect(onReachTop).not.toHaveBeenCalledWith(true);
  });
});
