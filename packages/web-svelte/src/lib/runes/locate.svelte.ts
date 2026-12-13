// Replaces useShakeLocate, useShakeToLocate (locate-react.ts).
import { loadShakeLocate, onShake, subscribeShakeLocate } from "@web/locate.ts";
import { external } from "../external.svelte.ts";
import { phone } from "./narrow.svelte.ts";

export const shakeLocate = () => external(subscribeShakeLocate, loadShakeLocate);

/** Subscribes while the setting is on and the screen is no phone. `fn` is read at each shake, so it may close over changing state. */
export function shakeToLocate(fn: () => void) {
  const on = shakeLocate();
  const isPhone = phone();
  $effect(() => (on.current && !isPhone.current ? onShake(() => fn()) : undefined));
}
