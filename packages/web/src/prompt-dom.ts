// DOM helpers of the prompt box (App.tsx PromptBox) and its Svelte port.
import type { SendMode } from "./send-mode.ts";

/** Fallback where CSS field-sizing is missing: measure with the parent's height held, so the timeline above is not resized by the temporary collapse. */
export function fitHeight(el: HTMLTextAreaElement) {
  const parent = el.parentElement!;
  parent.style.minHeight = `${parent.offsetHeight}px`;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
  parent.style.minHeight = "";
}

/** Replaces `from..to` of the textarea (default: the selection) with `text` as one native edit, which keeps the undo stack; setRangeText is the fallback (jsdom, a browser that refuses). */
export function replaceRange(el: HTMLTextAreaElement, text: string, from = el.selectionStart, to = el.selectionEnd) {
  if (typeof document.execCommand === "function" && document.execCommand("insertText", false, text)) return;
  el.setRangeText(text, from, to, "end");
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** What Enter and Alt+Enter do: while a turn runs and a queue exists, the Sending setting decides which of send and queue Enter does and Alt+Enter does the other one. */
export function sendHows(running: boolean, hasQueue: boolean, sendMode: SendMode, noSteer: boolean): { enter: "send" | "queue"; alt: "send" | "queue" } {
  return { enter: running && hasQueue && sendMode === "queue" ? "queue" : "send", alt: running && hasQueue && sendMode === "queue" && !noSteer ? "send" : "queue" };
}
