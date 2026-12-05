import { useRef, type KeyboardEvent, type MouseEvent } from "react";
import { swallowKeyFollowup } from "./context-menu-key.ts";
import { openContextMenuFromKey } from "./tab-menu.ts";

/**
 * Props for a `ContextMenu.Trigger`: a key press inside it (a focused button of the row) opens the menu at that element's bottom-left,
 * and the browser's follow-up event is swallowed. A key already handled (a text field, an open popup) is left alone.
 */
export function useKeyContextMenu() {
  const keyOpenedAt = useRef(-Infinity);
  return {
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.defaultPrevented || !(e.target instanceof HTMLElement) || e.target instanceof HTMLInputElement) return;
      if (openContextMenuFromKey(e, e.target)) keyOpenedAt.current = performance.now();
    },
    onContextMenu: (e: MouseEvent) => swallowKeyFollowup(e, keyOpenedAt),
  };
}
