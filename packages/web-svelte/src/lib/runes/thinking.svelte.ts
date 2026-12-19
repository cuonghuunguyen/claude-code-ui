import { loadThinking, subscribeThinking } from "@web/thinking.ts";
import { external } from "../external.svelte.ts";

/** Whether this browser shows thinking rows (Settings > Timeline > Show thinking). One shared subscription: many rows read it. */
export const thinkingShown = external(subscribeThinking, () => loadThinking() === "show");
