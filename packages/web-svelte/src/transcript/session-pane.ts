// Pure helpers of session-pane.svelte (shared ones re-exported from the React client modules). Run and todo logic: @web/agents-runs.ts, @web/todo-dock-logic.ts.

export { noticeMarker, peerText } from "@web/notice-marker.ts";
export { modesOf } from "@web/toolbar-logic.ts";

/** Elements a pane's Esc handler treats as zones: an Aside overlay, a docked session, a dock tab button (App.tsx). */
export const ZONE = "[data-aside-overlay],[data-docked-session],[data-docked-tab]";
