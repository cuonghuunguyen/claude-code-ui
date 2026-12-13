// Pure parts of the todo dock, shared by todo-dock.tsx and the Svelte port.
import type { SessionState, TodoItem } from "@claude-ui/protocol";
import { t as tr } from "./i18n.ts";

/**
 * OpenCode shows the dock only while the session works or waits for an answer, and hides it once all items are done.
 * `blocked` = a permission or question panel is open: OpenCode hides the whole composer region then, dock included.
 */
export const showTodoDock = (state: SessionState, items: TodoItem[], blocked: boolean) =>
  !blocked && (state === "running" || state === "needs_input") && items.some((i) => i.status !== "completed");

// Collapsed or not, kept per browser across reloads.
const COLLAPSED_KEY = "claude-ui.todoDockCollapsed";
export const loadOpen = () => {
  try {
    return localStorage.getItem(COLLAPSED_KEY) !== "1";
  } catch {
    return true;
  }
};
export const saveOpen = (open: boolean) => {
  try {
    if (open) localStorage.removeItem(COLLAPSED_KEY);
    else localStorage.setItem(COLLAPSED_KEY, "1");
  } catch {
    // Storage blocked: the state lasts until the page reloads.
  }
};
// Screen-reader status; the mark is aria-hidden and strikethrough is not announced.
// Getters: the text is read at render time, in the language then current.
export const statusText = {
  get completed() {
    return tr("session.todo.completed");
  },
  get in_progress() {
    return tr("session.todo.inProgress");
  },
  get pending() {
    return tr("session.todo.pending");
  },
};
