import { useSyncExternalStore } from "react";
import { getOverrides, specOf, subscribeKeymap } from "./keymap.ts";

/** Re-renders on a binding change; returns `specOf`. */
export function useKeymap() {
  useSyncExternalStore(subscribeKeymap, getOverrides);
  return specOf;
}
