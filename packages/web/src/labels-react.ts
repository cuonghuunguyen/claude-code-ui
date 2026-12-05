import { useSyncExternalStore } from "react";
import { getLabels, subscribeLabels } from "./labels.ts";

export const useLabels = () => useSyncExternalStore(subscribeLabels, getLabels);
