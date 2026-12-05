import { useLayoutEffect, type RefObject } from "react";
import { land } from "./flight.ts";

/** In a user message row: the row a just-sent prompt lands in. */
export function useLanding(ref: RefObject<HTMLElement | null>, text: string) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: on mount only
  useLayoutEffect(() => land(ref.current, text), []);
}
