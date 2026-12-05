// Replaces useSendMode (send-mode-react.ts).
import { loadSendMode, subscribeSendMode } from "@web/send-mode.ts";
import { external } from "../external.svelte.ts";

/** The setting; follows a save here or in another tab. */
export const sendMode = () => external(subscribeSendMode, loadSendMode);
