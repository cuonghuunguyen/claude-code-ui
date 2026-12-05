import { useSyncExternalStore } from "react";
import { getAppIcon, getAppName, subscribe } from "./app-icon.ts";

export const useAppIcon = () => useSyncExternalStore(subscribe, getAppIcon);
/** The effective name: the set one, else "Claude UI". */
export const useAppName = () => useSyncExternalStore(subscribe, getAppName);
