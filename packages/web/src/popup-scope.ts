// GH-1265 (docs/spec.md "Popup window"): a session Popup window keeps its dock state under its own localStorage keys, so it never changes the main window's layout.
const PREFIX = "claude-ui.";
const POPUP_PREFIX = "claude-ui.popupDocks.";
let popup = false;
/** Once per page, before the shell slices read a key (createApp): true on a session Popup window. */
export function setPopupScope(on: boolean): void {
  popup = on;
}
/** The main window's `key`, or its session-popup twin. */
export const scopedKey = (key: string): string => (popup && key.startsWith(PREFIX) ? POPUP_PREFIX + key.slice(PREFIX.length) : key);
