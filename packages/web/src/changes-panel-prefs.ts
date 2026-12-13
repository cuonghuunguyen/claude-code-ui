// Per-browser choices of the Changes tab (diff style, file list view, file list width). Pure: shared by the React and the Svelte panel.
export type DiffStyle = "unified" | "split";
export type ListView = "tree" | "list";

// Diff style like OpenCode's review panel: split by default, the choice kept per browser; below md always unified.
const STYLE_KEY = "claude-ui.diffStyle";
export function loadStyle(): DiffStyle {
  try {
    return localStorage.getItem(STYLE_KEY) === "unified" ? "unified" : "split";
  } catch {
    return "split";
  }
}
export function saveStyle(s: DiffStyle) {
  try {
    localStorage.setItem(STYLE_KEY, s);
  } catch {
    // Storage blocked: the choice lasts while the panel is open.
  }
}

// Wide file sidebar as a folder tree (default) or a flat list by path, per browser.
const LIST_VIEW_KEY = "claude-ui.changesListView";
export function loadListView(): ListView {
  try {
    return localStorage.getItem(LIST_VIEW_KEY) === "list" ? "list" : "tree";
  } catch {
    return "tree";
  }
}
export function saveListView(v: ListView) {
  try {
    localStorage.setItem(LIST_VIEW_KEY, v);
  } catch {
    // Storage blocked: the choice lasts while the panel is open.
  }
}

// File sidebar width after a drag, per browser; unset: OpenCode's 240px (200px in a narrow panel).
const LIST_WIDTH_KEY = "claude-ui.changesListWidth";
export function loadListWidth(key = LIST_WIDTH_KEY): number | undefined {
  try {
    const n = Number(localStorage.getItem(key));
    return n > 0 ? n : undefined;
  } catch {
    return undefined;
  }
}
export function saveListWidth(w: number | undefined, key = LIST_WIDTH_KEY) {
  try {
    if (w) localStorage.setItem(key, String(w));
    else localStorage.removeItem(key);
  } catch {
    // Storage blocked: the width lasts while the panel is open.
  }
}

/** Drag handle clamp: 160px up to the panel width less 240px for the diff. */
export function clampListWidth(w: number, room: number) {
  return Math.round(Math.max(160, Math.min(w, room - 240)));
}
