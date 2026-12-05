import { useSyncExternalStore } from "react";
import { loadUsageRing, subscribeUsageRing, type UsageRing } from "./usage-ring.ts";

/** The setting; re-renders when it is saved here or in another tab. */
export const useUsageRing = (): UsageRing => useSyncExternalStore(subscribeUsageRing, loadUsageRing, () => "highest");
