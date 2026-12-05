// Replaces useAppIcon, useAppName (app-icon-react.ts).
import { getAppIcon, getAppName, subscribe } from "@web/app-icon.ts";
import { external } from "../external.svelte.ts";

export const appIcon = () => external(subscribe, getAppIcon);
/** The effective name: the set one, else "Claude UI". */
export const appName = () => external(subscribe, getAppName);
