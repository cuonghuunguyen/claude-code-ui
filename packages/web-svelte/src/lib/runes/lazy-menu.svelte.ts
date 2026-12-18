// A menu mounted on its first opening event: rows keep only their own element until a user opens the menu (GH-1156, DOM node count).
import { flushSync } from "svelte";
import type { Attrs } from "@/components/ui/_attrs";

/** `armed`: the menu is mounted. `props`: the bits-ui trigger props (set by TriggerProps) to spread on the trigger element. `arm`: handler for an opening event before the menu is mounted: mounts it, then gives the same event to the now-wired element. */
export function lazyMenu() {
  let armed = $state(false);
  let props = $state.raw<Attrs>({});
  return {
    get armed() { return armed; },
    get props() { return props; },
    set: (p: Attrs) => void (props = p),
    arm(e: Event) {
      const el = e.currentTarget as HTMLElement;
      e.preventDefault();
      e.stopImmediatePropagation();
      armed = true;
      flushSync();
      el.dispatchEvent(new (e.constructor as typeof Event)(e.type, e as EventInit));
    },
  };
}
