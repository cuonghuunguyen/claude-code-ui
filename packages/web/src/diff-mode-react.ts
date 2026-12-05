import { useSyncExternalStore } from "react";
import { readMode, subscribe, type DiffMode } from "./diff-mode.ts";

/** The Settings default; re-renders when it is saved here or in another tab. */
export const useDefaultDiffMode = (): DiffMode => useSyncExternalStore(subscribe, readMode, () => "uncommitted");
