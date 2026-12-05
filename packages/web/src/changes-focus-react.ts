import { useSyncExternalStore } from "react";
import { changesFocus, subscribe } from "./changes-focus.ts";

export const useChangesFocus = () => useSyncExternalStore(subscribe, changesFocus, changesFocus);
