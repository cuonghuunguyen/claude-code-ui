// Ctrl/Cmd+B, I, E in the prompt box: format and prevent the browser and the global shortcuts (markdown-toolbar.tsx formatShortcut, for a native event).
import { FORMAT_KEYS } from "@web/markdown-format.ts";
import { applyFormat } from "@web/markdown-apply.ts";
import { matchesKey } from "@web/shortcuts.ts";

export function formatShortcut(e: KeyboardEvent, el: HTMLTextAreaElement): boolean {
  const f = (Object.keys(FORMAT_KEYS) as (keyof typeof FORMAT_KEYS)[]).find((k) => matchesKey(FORMAT_KEYS[k], e));
  if (!f) return false;
  e.preventDefault();
  applyFormat(el, f);
  return true;
}
