import { useCallback, useMemo, useSyncExternalStore } from "react";
import { DEFAULT_LAYOUT, loadLayout, subscribeLayout, type Layout } from "./layout.ts";

export const useLayout = (): Layout => useSyncExternalStore(subscribeLayout, loadLayout, () => DEFAULT_LAYOUT);

/** True while the viewport is at least `px` wide; follows resizes. */
export function useMinWidth(px: number): boolean {
  const query = `(min-width: ${px}px)`;
  // One MediaQueryList per query, not one per render (`subscribe` is stable while `query` is).
  const mql = useMemo(() => (typeof matchMedia === "function" ? matchMedia(query) : undefined), [query]);
  return useSyncExternalStore(
    useCallback(
      (l: () => void) => {
        mql?.addEventListener("change", l);
        return () => mql?.removeEventListener("change", l);
      },
      [mql],
    ),
    () => mql?.matches ?? false,
    () => false,
  );
}
