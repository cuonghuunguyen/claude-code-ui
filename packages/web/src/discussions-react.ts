import { useSyncExternalStore } from "react";
import { getDiscussions, pointStaleOf, subscribeDiscussions, subscribePointStale } from "./discussions.ts";

export const useDiscussions = () => useSyncExternalStore(subscribeDiscussions, getDiscussions);
export function usePointStale(sessionId: string): boolean | undefined {
  return useSyncExternalStore(subscribePointStale, () => pointStaleOf(sessionId));
}
