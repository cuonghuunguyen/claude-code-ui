// Applies a markdown format to a textarea (no React); markdown-toolbar.tsx and the Svelte port import it.
import { formatEdit, type MarkdownFormat } from "./markdown-format.ts";

/** Apply `format` to the textarea's selection as one native edit (Ctrl+Z undoes it); the input event follows from the input event. */
export function applyFormat(el: HTMLTextAreaElement, format: MarkdownFormat) {
  const { from, to, insert, selectionStart, selectionEnd } = formatEdit(el.value, el.selectionStart, el.selectionEnd, format);
  el.focus();
  el.setSelectionRange(from, to);
  // execCommand is deprecated but the only way to keep the textarea's undo stack; setRangeText is the fallback (jsdom, a browser that refuses).
  const ok = typeof document.execCommand === "function" && document.execCommand("insertText", false, insert);
  if (!ok) {
    el.setRangeText(insert, from, to, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  el.setSelectionRange(selectionStart, selectionEnd);
}

