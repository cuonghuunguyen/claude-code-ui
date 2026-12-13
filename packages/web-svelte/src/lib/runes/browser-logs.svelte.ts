// Replaces useKeepLogs (browser-logs-react.ts).
import { loadKeepLogs, subscribe } from "@web/browser-logs.ts";
import { external } from "../external.svelte.ts";

export const keepLogs = () => external(subscribe, loadKeepLogs);
