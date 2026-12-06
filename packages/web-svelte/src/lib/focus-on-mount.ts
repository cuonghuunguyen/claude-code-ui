import type { Attachment } from "svelte/attachments";

/** React `autoFocus`: focuses the element when it mounts, whatever holds the focus (Svelte's `autofocus` only acts while the body has it, so it loses to a dialog's close button). */
export const focusOnMount: Attachment<HTMLElement> = (el) => {
  el.focus();
  // Not attached to the document yet (a portal that mounts after this runs): once more after it did.
  if (document.activeElement !== el) queueMicrotask(() => el.isConnected && el.focus());
};
