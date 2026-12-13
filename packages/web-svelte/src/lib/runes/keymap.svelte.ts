// Replaces useKeymap (keymap-react.ts). Returns `specOf`; a call reads the bindings, so a template or derived that calls it follows a binding change.
import { getOverrides, specOf, subscribeKeymap } from "@web/keymap.ts";
import { external } from "../external.svelte.ts";

export function keymap(): typeof specOf {
  const overrides = external(subscribeKeymap, getOverrides);
  return ((id: string, mac?: boolean) => (void overrides.current, specOf(id, mac))) as typeof specOf;
}
