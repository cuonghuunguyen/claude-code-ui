import { useSyncExternalStore } from "react";
import { getBack, subscribeBack } from "./back-marks.ts";

export const useBack = () => useSyncExternalStore(subscribeBack, getBack);
