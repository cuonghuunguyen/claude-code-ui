import { useSyncExternalStore } from "react";
import { loadSignalOnly, subscribeSignalOnly } from "./signal.ts";

/** The setting; re-renders when it changes here (Settings, palette, shortcut) or in another tab. */
export const useSignalOnly = (): boolean => useSyncExternalStore(subscribeSignalOnly, loadSignalOnly, () => false);
