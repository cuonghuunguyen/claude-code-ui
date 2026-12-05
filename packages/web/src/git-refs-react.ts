import { useSyncExternalStore } from "react";
import { refsOf, subscribeRefs } from "./git-refs.ts";

export const useRefsStamp = (cwd: string): string | undefined => useSyncExternalStore(subscribeRefs, () => refsOf(cwd));
