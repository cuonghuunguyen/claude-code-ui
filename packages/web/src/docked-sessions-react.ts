import { useSyncExternalStore } from "react";
import { loadDocked, NONE, subscribeDocked, type Docked } from "./docked-sessions.ts";

export const useDocked = (): Docked => useSyncExternalStore(subscribeDocked, loadDocked, () => NONE);
