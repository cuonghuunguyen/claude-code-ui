// Replaces useDiscussions, usePointStale (discussions-react.ts).
import { getDiscussions, pointStaleOf, subscribeDiscussions, subscribePointStale } from "@web/discussions.ts";
import { external } from "../external.svelte.ts";

export const discussions = () => external(subscribeDiscussions, getDiscussions);
export const pointStale = (sessionId: () => string) => external(subscribePointStale, () => pointStaleOf(sessionId()));
