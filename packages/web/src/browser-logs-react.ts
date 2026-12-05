import { useSyncExternalStore } from "react";
import { loadKeepLogs, subscribe } from "./browser-logs.ts";

export const useKeepLogs = (): boolean => useSyncExternalStore(subscribe, loadKeepLogs, () => true);
