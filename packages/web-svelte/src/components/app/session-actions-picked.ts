// Replaces usePicked (session-actions.tsx). Plain closure: no reactive state.
import type { SessionAction } from "@web/session-action.ts";
import { shownPrompt } from "./config-dialog.svelte";

/**
 * The picked action and where the closing menu puts the focus: Quick compact to the shown prompt box (the next prompt is typed there; on the trigger, the
 * typed text drove the menu and renamed the session, GH-1071); any other action to `otherwise` (default: the trigger, the menu's default).
 */
export function picked(onAction: (a: SessionAction) => void, otherwise: () => HTMLElement | boolean | null = () => true) {
  let last: SessionAction | undefined;
  const pick = (a: SessionAction) => ((last = a), onAction(a));
  const finalFocus = () => {
    const a = last;
    last = undefined;
    return (a === "quick-compact" && shownPrompt()) || otherwise();
  };
  return { pick, finalFocus };
}
