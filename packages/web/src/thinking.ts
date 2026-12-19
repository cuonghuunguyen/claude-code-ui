// Show thinking (GH-1311): one preference for the whole browser; the timeline shows the model's thinking as a collapsed row.
import type { Part } from "@claude-ui/protocol";

export type ThinkingMode = "show" | "hide";

/** Key of the preference; "hide" when hidden, absent when shown (the default). GH-1310's `/thinking` flips it with `toggleThinking`. */
export const THINKING_KEY = "claude-ui.thinking";
const listeners = new Set<() => void>();
// Storage blocked: the choice lasts while the page is open.
let memory: ThinkingMode = "show";

export function loadThinking(): ThinkingMode {
  try {
    return localStorage.getItem(THINKING_KEY) === "hide" ? "hide" : "show";
  } catch {
    return memory;
  }
}

export function saveThinking(mode: ThinkingMode) {
  memory = mode;
  try {
    if (mode === "hide") localStorage.setItem(THINKING_KEY, "hide");
    else localStorage.removeItem(THINKING_KEY);
  } catch {
    // See `memory`.
  }
  listeners.forEach((l) => l());
}

/** Flips the mode and returns the new one. */
export function toggleThinking(): ThinkingMode {
  const next = loadThinking() === "show" ? "hide" : "show";
  saveThinking(next);
  return next;
}

export function subscribeThinking(l: () => void) {
  listeners.add(l);
  // Another tab of this browser changed it.
  const onStorage = (e: StorageEvent) => (e.key === THINKING_KEY || e.key === null) && l();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

const MARKERS = /^[\s#>*_`-]+|[*_`]+/g;

/** One line for the collapsed row: the first **Title** block, else the first non-empty line, Markdown markers removed, at most 200 characters. */
export function thinkingPreview(text: string): string {
  const bold = /^\s*\*\*([^*\n]+)\*\*/.exec(text)?.[1];
  const line = bold ?? text.split("\n").find((l) => l.replace(MARKERS, "").trim()) ?? "";
  return line.replace(MARKERS, "").replace(/\s+/g, " ").trim().slice(0, 200);
}

/** Whether the last item is a thinking block that still streams (it replaces the footer "Thinking" row). */
export function endsInLiveThinking(items: readonly { kind: string; part?: Part }[]): boolean {
  const last = items.at(-1);
  return last?.kind === "part" && last.part?.type === "thinking" && last.part.streaming;
}
