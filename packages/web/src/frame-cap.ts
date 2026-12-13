// Endless CSS animations (spinners, theme effects such as Neon's rain and glow) at a capped frame rate.
// Each running animation makes the browser restyle, paint and layerize the page on every display frame (60/s); with a session running that held a
// CPU core at 50-80 %. steps() does not help: the browser still ticks every frame. One clock owns the endless animations instead: it pauses them and
// moves their time forward FRAME_CAP_FPS times a second, so the page renders that often. Finite animations (a pop-in, a fade) keep the native rate.

/** Frames per second of the endless animations. */
export const FRAME_CAP_FPS = 25;

/** What the clock uses of an Animation. */
type Clocked = { currentTime: CSSNumberish | null; readonly playState: AnimationPlayState; pause(): void; play(): void; readonly effect: { getComputedTiming(): { iterations?: number } } | null };
type Host = { getAnimations?: () => Clocked[]; visibilityState: DocumentVisibilityState };

/**
 * Starts the clock; returns its stop, which hands the animations back to the browser. An animation already paused when the clock first sees it
 * (a theme's own `animation-play-state: paused`) is left alone. While the page is hidden nothing ticks (index.css pauses them too).
 */
export function startFrameCap(fps = FRAME_CAP_FPS, host: Host = document, now: () => number = () => performance.now()): () => void {
  if (typeof host.getAnimations !== "function") return () => {};
  // Per owned animation: its time minus the clock's, so it keeps its phase.
  const offset = new Map<Clocked, number>();
  const tick = () => {
    if (host.visibilityState === "hidden") return;
    const t = now();
    const seen = new Set<Clocked>();
    for (const a of host.getAnimations!()) {
      if (a.effect?.getComputedTiming().iterations !== Infinity) continue;
      seen.add(a);
      let off = offset.get(a);
      if (off === undefined) {
        if (a.playState !== "running") continue;
        off = Number(a.currentTime ?? 0) - t;
        offset.set(a, off);
        a.pause();
      }
      a.currentTime = off + t;
    }
    // Animations that ended (element gone, class removed) are dropped.
    for (const a of offset.keys()) if (!seen.has(a)) offset.delete(a);
  };
  tick();
  const timer = setInterval(tick, 1000 / fps);
  return () => {
    clearInterval(timer);
    for (const a of offset.keys()) a.play();
    offset.clear();
  };
}
