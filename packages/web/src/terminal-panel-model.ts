// Terminal panel: the pure parts (the selected terminal per folder, a big paste in parts) shared by the React and Svelte panels.
import { MAX_TERMINAL_INPUT_BYTES } from "@claude-ui/protocol";

/** The selected terminal's ID per project folder (`{ [cwd]: id }`), so a reload selects it again. */
export const ACTIVE_KEY = "claude-ui.terminalActive";
const readMap = (): Record<string, string> => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(ACTIVE_KEY) ?? "");
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {}; // Blocked, absent or the legacy plain id: the first terminal is selected.
  }
};
export const storage = {
  get: (cwd: string) => readMap()[cwd],
  set: (cwd: string, id: string) => {
    try {
      // shortcut: one entry per folder ever opened, never pruned; prune to listed folders if the key grows large.
      localStorage.setItem(ACTIVE_KEY, JSON.stringify({ ...readMap(), [cwd]: id }));
    } catch {
      // Storage blocked: a reload selects the first terminal.
    }
  },
};

/** 3 UTF-8 bytes at most per UTF-16 unit, so a part of this many units stays within MAX_TERMINAL_INPUT_BYTES. */
const PART = Math.floor(MAX_TERMINAL_INPUT_BYTES / 3);

/** A big paste in parts the daemon accepts; a part does not end inside a surrogate pair. */
export function inputParts(data: string): string[] {
  const parts: string[] = [];
  for (let i = 0; i < data.length; ) {
    let end = Math.min(i + PART, data.length);
    if (end < data.length && /[\uD800-\uDBFF]/.test(data[end - 1]!)) end--;
    parts.push(data.slice(i, end));
    i = end;
  }
  return parts;
}
