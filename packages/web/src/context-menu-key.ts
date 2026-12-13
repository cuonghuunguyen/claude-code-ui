// Keyboard opening of context menus (GH-358, helpers of GH-359's tab menu): Shift+F10 / the ContextMenu key.
import { KEY_FOLLOWUP_MS } from "./tab-menu.ts";

/** The browser's own contextmenu right after Shift+F10 / the ContextMenu key (Firefox fires one on key release, at another place) must not reopen the menu elsewhere. A synthetic event is untrusted and passes. */
export function swallowKeyFollowup(e: { nativeEvent: { isTrusted: boolean }; preventDefault(): void }, keyOpenedAt: { current: number }) {
  if (!e.nativeEvent.isTrusted || performance.now() - keyOpenedAt.current > KEY_FOLLOWUP_MS) return;
  e.preventDefault();
  (e as typeof e & { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.();
}
