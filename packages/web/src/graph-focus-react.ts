import { useSyncExternalStore } from "react";
import { pending, subscribe, type GraphFocus } from "./graph-focus.ts";

/** The request of `repoPath` no panel has taken yet. */
export const useGraphFocus = (repoPath: string): GraphFocus | undefined => useSyncExternalStore(subscribe, () => pending(repoPath));
