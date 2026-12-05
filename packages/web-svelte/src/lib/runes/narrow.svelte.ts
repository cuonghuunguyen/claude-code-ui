// Replaces useNarrow, usePhone (lib/use-narrow.ts). Same media queries; no matchMedia: wide.
import { external } from "../external.svelte.ts";

// One MediaQueryList per (query, matchMedia function): tests swap matchMedia; each call to it makes a new list.
const cache = new Map<string, { fn: typeof window.matchMedia; mq: MediaQueryList }>();
const list = (query: string) => {
  const fn = window.matchMedia;
  if (!fn) return undefined;
  const hit = cache.get(query);
  if (hit?.fn === fn) return hit.mq;
  const mq = fn.call(window, query);
  cache.set(query, { fn, mq });
  return mq;
};
const watch = (query: string) =>
  external(
    (cb) => {
      const mq = list(query);
      mq?.addEventListener?.("change", cb);
      return () => mq?.removeEventListener?.("change", cb);
    },
    () => !!list(query)?.matches,
  );

// Tailwind's `md` (48rem) and `sm` (40rem), as in the React side.
/** True below `md` (phone and narrow tablet widths). */
export const narrow = () => watch("(width < 48rem)");
/** True below `sm` (phones). */
export const phone = () => watch("(width < 40rem)");
