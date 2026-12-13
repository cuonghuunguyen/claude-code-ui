// Steady-pace reveal of streamed text: network chunks arrive in bursts, the reader sees a constant flow.

const MIN_CHARS_PER_SEC = 120;
const CATCH_UP_SEC = 0.5; // a large backlog is revealed within about this time

export function nextRevealLength(shown: number, target: number, dtMs: number): number {
  const backlog = target - shown;
  if (backlog <= 0) return target;
  const rate = Math.max(MIN_CHARS_PER_SEC, backlog / CATCH_UP_SEC);
  return Math.min(target, shown + Math.max(1, Math.round((rate * dtMs) / 1000)));
}
