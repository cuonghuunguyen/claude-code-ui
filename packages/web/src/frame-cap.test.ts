// @module-tag regression
// Endless animations ran at the display rate and repainted the page 60 times a second while a session ran (CPU core at 50-80 %).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startFrameCap } from "./frame-cap.ts";

type Fake = { currentTime: number | null; playState: AnimationPlayState; effect: { getComputedTiming: () => { iterations: number } }; pause: () => void; play: () => void };
const anim = (iterations: number, currentTime = 0, playState: AnimationPlayState = "running"): Fake => {
  const a: Fake = {
    currentTime,
    playState,
    effect: { getComputedTiming: () => ({ iterations }) },
    pause: () => void (a.playState = "paused"),
    play: () => void (a.playState = "running"),
  };
  return a;
};

describe("startFrameCap", () => {
  let clock = 0;
  beforeEach(() => {
    vi.useFakeTimers();
    clock = 1000;
  });
  afterEach(() => vi.useRealTimers());

  it("drives endless animations at the capped rate and leaves finite and theme-paused ones alone", () => {
    const spin = anim(Infinity, 300);
    const pop = anim(1, 50);
    const themePaused = anim(Infinity, 70, "paused");
    const list: Fake[] = [spin, pop, themePaused];
    const host = { getAnimations: () => list, visibilityState: "visible" as DocumentVisibilityState };
    const stop = startFrameCap(25, host, () => clock);

    expect(spin.playState).toBe("paused");
    expect(pop.playState).toBe("running");
    expect(themePaused.currentTime).toBe(70);

    clock += 40;
    vi.advanceTimersByTime(40);
    expect(spin.currentTime).toBe(340);
    expect(pop.currentTime).toBe(50);

    // Hidden page: no ticks.
    host.visibilityState = "hidden";
    clock += 400;
    vi.advanceTimersByTime(400);
    expect(spin.currentTime).toBe(340);

    // An animation added later is picked up on the next tick.
    host.visibilityState = "visible";
    const late = anim(Infinity, 10);
    list.push(late);
    clock += 40;
    vi.advanceTimersByTime(40);
    expect(late.playState).toBe("paused");
    expect(spin.currentTime).toBe(780);

    stop();
    expect(spin.playState).toBe("running");
    expect(late.playState).toBe("running");
  });

  it("does nothing without getAnimations", () => {
    expect(() => startFrameCap(25, { visibilityState: "visible" })()).not.toThrow();
  });
});
