// Replaces useDefaultDiffMode (diff-mode-react.ts).
import { readMode, subscribe } from "@web/diff-mode.ts";
import { external } from "../external.svelte.ts";

/** The Settings default; follows a save here or in another tab. */
export const defaultDiffMode = () => external(subscribe, readMode);
