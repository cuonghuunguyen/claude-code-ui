import { useEffect, useState, type RefObject } from "react";
import { SCROLL_START, scrolled } from "./hide-on-scroll.ts";

/**
 * True while the reader scrolls up through the transcript of `card` (the element holding the `role="log"` scroller): the caller hides the dock.
 * Only while `enabled`; `keep` shows it regardless.
 */
export function useHideOnScroll(card: RefObject<HTMLElement | null>, enabled: boolean, keep: boolean) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const el = card.current;
    if (!el || !enabled || keep) return void setHidden(false);
    let s = SCROLL_START;
    const onScroll = (e: Event) => {
      const t = e.target as HTMLElement;
      if (t.getAttribute?.("role") !== "log") return;
      s = scrolled(s, t.scrollTop, t.scrollHeight - t.clientHeight - t.scrollTop, false);
      setHidden(s.hidden);
    };
    // Capture: scroll events do not bubble.
    el.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll, { capture: true });
      setHidden(false);
    };
  }, [card, enabled, keep]);
  return hidden;
}
