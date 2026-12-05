import { useSyncExternalStore } from "react";
import { loadKeyTips, subscribeKeyTips } from "./key-tips.ts";

/** On/off; re-renders on a change here or in another tab. The snapshot is a primitive so useSyncExternalStore stays stable. */
export const useKeyTipsOn = () => useSyncExternalStore(subscribeKeyTips, () => !loadKeyTips().off, () => false);
