// Runes of tabs-bar.tsx: useTouchPrimary, useGroupedTabs.
import { pinOrder } from "@web/tabs.ts";
import { external } from "@/lib/external.svelte";
import { NO_PINS, touchPrimaryNow } from "./tabs-bar";

/** `touchPrimary` that follows the media query (a 2-in-1 switching between touch and mouse). */
export const touchPrimary = () =>
  external(
    (on) => {
      const mq = window.matchMedia?.("(pointer: coarse)");
      mq?.addEventListener?.("change", on);
      return () => mq?.removeEventListener?.("change", on);
    },
    touchPrimaryNow,
  );

/**
 * Keeps the stored tab list grouped by project, also once the session cwds arrive (the strip draws groups; close, next tab and moves use this order).
 * It regroups only when `ready` (every tab's group key is final): on partial keys, unknown tabs of different projects form one group and the damaged order is persisted.
 */
export function groupedTabs(tabs: () => string[], setTabs: (t: string[]) => void, cwdOf: (id: string) => string | undefined, ready: () => boolean = () => true, pinned: () => ReadonlySet<string> = () => NO_PINS) {
  $effect(() => {
    const current = tabs();
    const grouped = pinOrder(current, pinned(), cwdOf);
    if (ready() && grouped.some((id, i) => id !== current[i])) setTabs(grouped);
  });
}
