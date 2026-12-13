// Replaces useKeyContextMenu (context-menu-key-react.ts). Handlers for Svelte event attributes: `<div {...keyContextMenu()}>` or `onkeydown={m.onkeydown}`.
import { swallowKeyFollowup } from "@web/context-menu-key.ts";
import { openContextMenuFromKey } from "@web/tab-menu.ts";

/**
 * A key press inside the element (a focused button of the row) opens its context menu at that element's bottom-left,
 * and the browser's follow-up event is swallowed. A key already handled (a text field, an open popup) is left alone.
 */
export function keyContextMenu() {
  const keyOpenedAt = { current: -Infinity };
  return {
    onkeydown: (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.target instanceof HTMLElement) || e.target instanceof HTMLInputElement) return;
      if (openContextMenuFromKey(e, e.target)) keyOpenedAt.current = performance.now();
    },
    oncontextmenu: (e: MouseEvent) => swallowKeyFollowup({ nativeEvent: e, preventDefault: () => e.preventDefault() }, keyOpenedAt),
  };
}
