import { useSyncExternalStore } from "react";
import { getMissing, subscribeMissing } from "./point-highlights.ts";

export const useMissing = () => useSyncExternalStore(subscribeMissing, getMissing);
