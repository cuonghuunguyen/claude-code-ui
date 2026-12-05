// Replaces useSignalOnly (signal-react.ts).
import { loadSignalOnly, subscribeSignalOnly } from "@web/signal.ts";
import { external } from "../external.svelte.ts";

export const signalOnly = () => external(subscribeSignalOnly, loadSignalOnly);
