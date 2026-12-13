// Pure helpers of session-pane.svelte (shared ones re-exported from the React client modules). Run and todo logic: @web/agents-runs.ts, @web/todo-dock-logic.ts.

export { noticeMarker } from "@web/notice-marker.ts";
export { modesOf } from "@web/toolbar-logic.ts";

/** Elements a pane's Esc handler treats as zones: an Aside popup, a docked session, a dock tab button (App.tsx). */
export const ZONE = "[data-aside-popup],[data-docked-session],[data-docked-tab]";
