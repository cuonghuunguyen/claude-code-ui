// Replaces useGraphFocus (graph-focus-react.ts).
import { pending, subscribe } from "@web/graph-focus.ts";
import { external } from "../external.svelte.ts";

/** The request of `repoPath` no panel has taken yet. */
export const graphFocus = (repoPath: () => string) => external(subscribe, () => pending(repoPath()));
