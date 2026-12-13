// Replaces useSmoothText (smooth-react.ts).
import { untrack } from "svelte";
import { nextRevealLength } from "@web/smooth.ts";

/** The prefix of `text` to show now. Text that was never streamed is shown at once. */
export function smoothText(text: () => string, streaming: () => boolean): { readonly current: string } {
  let shown = $state(streaming() ? 0 : text().length);
  let shownNow = shown;
  let animate = streaming();
  $effect.pre(() => {
    if (streaming()) animate = true;
  });
  $effect(() => {
    const t = text();
    if (!untrack(() => animate)) return void (shown = shownNow = t.length);
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      shownNow = nextRevealLength(shownNow, t.length, now - last);
      last = now;
      shown = shownNow;
      if (shownNow < t.length) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });
  return {
    get current() {
      return text().slice(0, shown);
    },
  };
}
