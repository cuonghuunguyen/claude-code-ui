import { useSyncExternalStore } from "react";
import { loadSendMode, subscribeSendMode, type SendMode } from "./send-mode.ts";

/** The setting; re-renders when it is saved here or in another tab. */
export const useSendMode = (): SendMode => useSyncExternalStore(subscribeSendMode, loadSendMode, () => "steer");
