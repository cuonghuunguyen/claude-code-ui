// @module-tag user-visible
// GH-774: a session tab with no view yet shows the session skeleton (layout of the session pane, placeholders), replaced in place by the pane.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import SessionSkeleton from "./session-skeleton.svelte";

let width = 1440;
const matches = (query: string) => {
  const max = /width < (\d+(?:\.\d+)?)rem/.exec(query);
  return max ? width < +max[1]! * 16 : false;
};
let app: Record<string, unknown> | undefined;
let el: HTMLElement;
const show = (props: Record<string, unknown>) => {
  app = mount(SessionSkeleton, { target: el, props: props as never });
  flushSync();
};

beforeEach(() => {
  width = 1440;
  window.matchMedia = ((query: string) => ({ get matches() { return matches(query); }, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never;
  el = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  el.remove();
});

describe("SessionSkeleton", () => {
  it("shows the header of the session, the timeline placeholders and the prompt placeholder", () => {
    show({ session: { cwd: "/p/demo", engine: "claude" } });
    const sk = el.querySelector('[data-testid="session-skeleton"]')!;
    expect(sk.getAttribute("aria-busy")).toBe("true");
    expect(sk.querySelector('[data-testid="session-header"]')).toBeTruthy();
    expect(sk.querySelector('[data-testid="session-project"]')!.textContent).toBe("demo");
    expect(sk.querySelector('[data-testid="timeline-skeleton"]')).toBeTruthy();
    expect(sk.querySelector('[data-testid="prompt-skeleton"]')).toBeTruthy();
    expect(sk.querySelector('[role="status"]')!.textContent).toBe("Loading…");
  });

  it("shows the worktree place instead of the project name", () => {
    show({ session: { cwd: "/p/demo", engine: "claude" }, place: "demo · feature" });
    expect(el.querySelector('[data-testid="session-project"]')!.textContent).toBe("demo · feature");
  });

  it("before the session list arrives the header is placeholder bars", () => {
    show({});
    expect(el.querySelector('[data-testid="session-header"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="session-project"]')).toBeNull();
    expect(el.querySelectorAll('[data-testid="session-header"] [data-slot="skeleton"]')).toHaveLength(3);
  });

  it("on a phone the skeleton has no header", () => {
    width = 390;
    show({ session: { cwd: "/p/demo", engine: "claude" } });
    expect(el.querySelector('[data-testid="session-header"]')).toBeNull();
    expect(el.querySelector('[data-testid="prompt-skeleton"]')).toBeTruthy();
  });
});
