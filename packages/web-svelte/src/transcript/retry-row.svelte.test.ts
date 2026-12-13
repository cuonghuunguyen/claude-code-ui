// @module-tag user-visible
// The retry line (GH-683): the reason, a countdown to the next try, a quiet announcement for screen readers.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RetryRow from "./retry-row.svelte";

type Retry = { attempt: number; message: string; next?: number; action?: { label: string; link: string; title?: string } };
const NOW = 1_700_000_000_000;
let app: Record<string, unknown> | undefined;
let el: HTMLElement;
const show = (retry: Retry) => {
  if (app) unmount(app);
  app = mount(RetryRow, { target: el, props: { retry } });
  flushSync();
};
const tick = (ms: number) => {
  vi.advanceTimersByTime(ms);
  flushSync();
};
const countdown = () => el.querySelector('[data-testid="retry-countdown"]')!.textContent;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  el = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  el.remove();
  vi.useRealTimers();
});

describe("RetryRow", () => {
  it("shows the reason and counts down to the next try each second", () => {
    show({ attempt: 2, message: "Rate limit reached for m1", next: NOW + 4000 });
    expect(el.querySelector('[data-testid="retry-reason"]')!.textContent).toBe("Rate limit reached for m1");
    expect(el.querySelector('[data-testid="retry-reason"]')!.getAttribute("title")).toBe("Rate limit reached for m1");
    expect(countdown()).toBe("Retrying in 4s · attempt 2");
    tick(1000);
    expect(countdown()).toBe("Retrying in 3s · attempt 2");
    tick(3000);
    expect(countdown()).toBe("Retrying now · attempt 2");
  });

  it("at or past next it says retrying now; without next too", () => {
    show({ attempt: 1, message: "x", next: NOW - 5000 });
    expect(countdown()).toBe("Retrying now · attempt 1");
    show({ attempt: 3, message: "x" });
    expect(countdown()).toBe("Retrying now · attempt 3");
  });

  it("minutes format", () => {
    show({ attempt: 1, message: "x", next: NOW + 65_000 });
    expect(countdown()).toBe("Retrying in 1m 05s · attempt 1");
  });

  it("the status text for screen readers names the attempt and reason once; the countdown is aria-hidden", () => {
    show({ attempt: 2, message: "Rate limit reached for m1", next: NOW + 4000 });
    const status = el.querySelector('[role="status"]')!;
    expect(status.querySelector(".sr-only")!.textContent).toBe("Retrying, attempt 2: Rate limit reached for m1");
    expect(el.querySelector('[data-testid="retry-countdown"]')!.getAttribute("aria-hidden")).toBe("true");
    expect(status.querySelector('[data-testid="retry-reason"]')!.closest("[aria-hidden]")!.getAttribute("aria-hidden")).toBe("true");
    tick(2000);
    expect(status.querySelector(".sr-only")!.textContent).toBe("Retrying, attempt 2: Rate limit reached for m1");
  });

  it("an action shows a safe new-tab link; without one there is no link", () => {
    show({ attempt: 1, message: "Free usage exceeded", next: NOW + 3000, action: { label: "subscribe", link: "https://opencode.ai/go", title: "Free limit reached" } });
    const a = el.querySelector("a")!;
    expect(a.getAttribute("href")).toBe("https://opencode.ai/go");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toMatch(/noopener/);
    expect(a.getAttribute("rel")).toMatch(/noreferrer/);
    expect(a.textContent!.trim()).toBe("Subscribe");
    expect(a.getAttribute("title")).toBe("Free limit reached");
    expect(a.getAttribute("aria-label")).toBe("Subscribe (opens in a new tab)");
    expect(a.closest("[aria-hidden]")).toBeNull();
    const cls = a.className.split(/\s+/);
    expect(cls).toContain("text-info");
    expect(cls).toEqual(expect.arrayContaining(["min-h-11", "md:min-h-0", "focus-visible:ring-2", "focus-visible:ring-ring"]));
    show({ attempt: 1, message: "Free usage exceeded", next: NOW + 3000 });
    expect(el.querySelector("a")).toBeNull();
  });
});
