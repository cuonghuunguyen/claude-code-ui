// @module-tag user-visible
// Ported from packages/web/src/lifecycle.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptySession } from "@web/store.ts";
import { HOLD_MS, phaseOf, type Phase } from "@web/lifecycle.ts";
import { justFinished, rootLifecycle } from "@/lib/runes/lifecycle.svelte.ts";

const view = (state: "idle" | "running" | "needs_input" | "error" | "closed", extra = {}) => ({ ...emptySession(), state, ...extra });

describe("phaseOf", () => {
  it.each([
    ["running", "thinking"],
    ["needs_input", "waiting"],
    ["idle", "idle"],
    ["error", "idle"],
    ["closed", "idle"],
  ] as const)("%s is %s", (state, phase) => expect(phaseOf(view(state))).toBe(phase));
  it("OpenCode retry row counts as thinking", () => expect(phaseOf(view("running", { retry: { attempt: 2, message: "rate limited" } }))).toBe("thinking"));
  it("no view is idle", () => expect(phaseOf(undefined)).toBe("idle"));
});

let stop: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
});

/** Mounts justFinished with props the test sets one by one. */
function mountProbe() {
  const props = $state<{ id: string; phase: Phase }>({ id: "", phase: "idle" });
  let result!: { readonly current: boolean };
  stop = $effect.root(() => {
    result = justFinished(
      () => props.id,
      () => props.phase,
    );
  });
  return {
    render(id: string, phase: Phase) {
      props.id = id;
      props.phase = phase;
      flushSync();
    },
    finished: () => result.current,
  };
}
const tick = (ms: number) => {
  vi.advanceTimersByTime(ms);
  flushSync();
};

describe("useJustFinished", () => {
  it("is set for 1200 ms after thinking -> idle, then cleared", () => {
    const p = mountProbe();
    p.render("a", "thinking");
    expect(p.finished()).toBe(false);
    p.render("a", "idle");
    expect(p.finished()).toBe(true);
    tick(HOLD_MS - 1);
    expect(p.finished()).toBe(true);
    tick(1);
    expect(p.finished()).toBe(false);
  });
  it("is not set on another session shown, within the hold or straight after a running one", () => {
    const p = mountProbe();
    p.render("a", "thinking");
    p.render("a", "idle");
    tick(100);
    p.render("b", "idle");
    expect(p.finished()).toBe(false);
    p.render("c", "thinking");
    p.render("d", "idle");
    expect(p.finished()).toBe(false);
  });
  it("is not set again when switching back to the finished session within the hold", () => {
    const p = mountProbe();
    p.render("a", "thinking");
    p.render("a", "idle");
    p.render("b", "idle");
    p.render("a", "idle");
    expect(p.finished()).toBe(false);
  });
  it("is cleared at once when a new run starts", () => {
    const p = mountProbe();
    p.render("a", "thinking");
    p.render("a", "idle");
    p.render("a", "thinking");
    expect(p.finished()).toBe(false);
  });
  it("restarts the hold on the next finish", () => {
    const p = mountProbe();
    p.render("a", "thinking");
    p.render("a", "idle");
    tick(1000);
    p.render("a", "thinking");
    p.render("a", "idle");
    tick(1000);
    expect(p.finished()).toBe(true);
    tick(200);
    expect(p.finished()).toBe(false);
  });
  it("is not set when waiting -> idle", () => {
    const p = mountProbe();
    p.render("a", "waiting");
    p.render("a", "idle");
    expect(p.finished()).toBe(false);
  });
});

describe("useRootLifecycle", () => {
  const html = document.documentElement;
  let reduce = false;
  let onChange: (() => void) | undefined;
  beforeEach(() => {
    reduce = false;
    onChange = undefined;
    window.matchMedia = ((q: string) => ({
      get matches() {
        return q.includes("prefers-reduced-motion") && reduce;
      },
      addEventListener: (_: string, f: () => void) => (onChange = f),
      removeEventListener: () => (onChange = undefined),
    })) as never;
  });
  afterEach(() => {
    for (const a of ["data-phase", "data-motion", "data-page-hidden"]) html.removeAttribute(a);
  });
  function mountRoot() {
    const props = $state<{ phase: Phase }>({ phase: "idle" });
    stop = $effect.root(() => rootLifecycle(() => props.phase));
    flushSync();
    return {
      set(phase: Phase) {
        props.phase = phase;
        flushSync();
      },
    };
  }

  it("sets data-phase on <html>", () => {
    const r = mountRoot();
    r.set("waiting");
    expect(html.getAttribute("data-phase")).toBe("waiting");
    r.set("thinking");
    expect(html.getAttribute("data-phase")).toBe("thinking");
  });
  it("data-motion follows prefers-reduced-motion live", () => {
    mountRoot();
    expect(html.getAttribute("data-motion")).toBe("on");
    reduce = true;
    onChange!();
    flushSync();
    expect(html.getAttribute("data-motion")).toBe("off");
  });
  it("data-page-hidden is set while the tab is hidden", () => {
    mountRoot();
    expect(html.hasAttribute("data-page-hidden")).toBe(false);
    const state = vi.spyOn(document, "visibilityState", "get");
    state.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    flushSync();
    expect(html.hasAttribute("data-page-hidden")).toBe(true);
    state.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    flushSync();
    expect(html.hasAttribute("data-page-hidden")).toBe(false);
    state.mockRestore();
  });
});
