import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePhone } from "./lib/use-narrow.ts";
import { loadShakeLocate, onShake, subscribeShakeLocate } from "./locate.ts";

export const useShakeLocate = (): boolean => useSyncExternalStore(subscribeShakeLocate, loadShakeLocate, () => true);

/** Subscribes while the setting is on and the screen is no phone. `fn` may change every render. */
export function useShakeToLocate(fn: () => void) {
  const on = useShakeLocate();
  const phone = usePhone();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => (on && !phone ? onShake(() => ref.current()) : undefined), [on, phone]);
}
