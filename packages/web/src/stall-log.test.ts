// @module-tag user-visible
import { describe, expect, it, vi } from "vitest";
import { createStallLog, type StallSeams } from "./stall-log.ts";

/** Fake clock, interval and PerformanceObserver: `tick(ms)` advances the clock and runs the sampler once. */
function rig(over: Partial<StallSeams> = {}) {
  let t = 1_000_000;
  let tickFn: (() => void) | undefined;
  let visible = true;
  const warn = vi.fn();
  class FakeObserver {
    static supportedEntryTypes = ["longtask"];
    observe() {}
    disconnect() {}
  }
  let visibleCb: (() => void) | undefined;
  let unsubscribed = 0;
  const log = createStallLog({
    onVisible: (cb) => ((visibleCb = cb), () => ((visibleCb = undefined), unsubscribed++)),
    now: () => t,
    setInterval: (f) => ((tickFn = f), 1 as never),
    clearInterval: () => (tickFn = undefined),
    visible: () => visible,
    PerformanceObserver: FakeObserver as never,
    warn,
    ...over,
  });
  return {
    log,
    warn,
    hide: (v: boolean) => (visible = !v),
    /** The timer fires `ms` after the previous tick. */
    tick: (ms: number) => ((t += ms), tickFn?.()),
    advance: (ms: number) => void (t += ms),
    running: () => tickFn !== undefined,
    unsubscribed: () => unsubscribed,
    /** The page became visible again (visibilitychange, pageshow, resume). */
    becomeVisible: () => visibleCb?.(),
  };
}

describe("stall log", () => {
  it("lag is the delay beyond the 250 ms tick", { tags: ["regression"] }, () => {
    const r = rig();
    r.log.start();
    r.tick(250);
    r.tick(1_250); // 1 s late
    r.tick(750); // 0.5 s late
    expect(r.log.lag30()).toEqual({ max: 1000, total: 1500 });
  });

  it("does not sample while hidden: the wait of a throttled timer is not lag", { tags: ["regression"] }, () => {
    const r = rig();
    r.log.start();
    r.hide(true);
    r.tick(5_000);
    r.hide(false);
    r.tick(250);
    expect(r.log.lag30()).toEqual({ max: 0, total: 0 });
  });

  it("warns once after a 1.5 s lag", () => {
    const r = rig();
    r.log.start();
    r.tick(1_750);
    for (let i = 0; i < 40; i++) r.tick(250);
    expect(r.warn).toHaveBeenCalledTimes(1);
  });

  it("lag30 covers the last three windows, then forgets", { tags: ["regression"] }, () => {
    const r = rig();
    r.log.start();
    r.tick(1_250);
    expect(r.log.lag30().total).toBe(1000);
    for (let i = 0; i < 40 * 4; i++) r.tick(250);
    expect(r.log.lag30()).toEqual({ max: 0, total: 0 });
  });

  it("a page resumed after a suspension does not count the suspension as lag", { tags: ["regression"] }, () => {
    const r = rig();
    r.log.start();
    r.tick(250);
    r.hide(true); // suspended: no tick runs
    r.tick(0);
    r.hide(false);
    // 60 s pass without a tick, then the page is visible again.
    r.advance(60_000);
    r.becomeVisible();
    r.tick(250);
    expect(r.log.lag30().max).toBeLessThan(1000);
    for (let i = 0; i < 40; i++) r.tick(250);
    expect(r.warn).not.toHaveBeenCalled();
  });

  it("stop ends the visibility listener", { tags: ["regression"] }, () => {
    const r = rig();
    r.log.start();
    expect(r.unsubscribed()).toBe(0);
    r.log.stop();
    expect(r.unsubscribed()).toBe(1);
    r.becomeVisible();
    expect(r.running()).toBe(false);
  });
});
