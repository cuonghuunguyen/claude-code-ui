// Replaces useLayout, useMinWidth (layout-react.ts).
import { createSubscriber } from "svelte/reactivity";
import { loadLayout, subscribeLayout } from "@web/layout.ts";
import { external } from "../external.svelte.ts";

export const layout = () => external(subscribeLayout, loadLayout);

/** True while the viewport is at least `px` wide; follows resizes. One MediaQueryList per `px`. */
export function minWidth(px: () => number): { readonly current: boolean } {
  const mql = $derived(typeof matchMedia === "function" ? matchMedia(`(min-width: ${px()}px)`) : undefined);
  const track = $derived(
    mql &&
      createSubscriber((update) => {
        const m = mql;
        m.addEventListener("change", update);
        return () => m.removeEventListener("change", update);
      }),
  );
  return {
    get current() {
      track?.();
      return mql?.matches ?? false;
    },
  };
}
