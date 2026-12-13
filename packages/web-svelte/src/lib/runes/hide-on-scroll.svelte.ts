// Replaces useHideOnScroll (lib/hide-on-scroll-react.ts).
import { SCROLL_START, scrolled } from "@web/lib/hide-on-scroll.ts";

/**
 * True while the reader scrolls up through the transcript of `card` (the element holding the `role="log"` scroller): the caller hides the dock.
 * Only while `enabled`; `keep` shows it regardless.
 */
export function hideOnScroll(card: () => HTMLElement | null | undefined, enabled: () => boolean, keep: () => boolean): { readonly current: boolean } {
  let hidden = $state(false);
  $effect(() => {
    const el = card();
    if (!el || !enabled() || keep()) return void (hidden = false);
    let s = SCROLL_START;
    const onScroll = (e: Event) => {
      const t = e.target as HTMLElement;
      if (t.getAttribute?.("role") !== "log") return;
      s = scrolled(s, t.scrollTop, t.scrollHeight - t.clientHeight - t.scrollTop, false);
      hidden = s.hidden;
    };
    // Capture: scroll events do not bubble.
    el.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll, { capture: true });
      hidden = false;
    };
  });
  return {
    get current() {
      return hidden;
    },
  };
}
