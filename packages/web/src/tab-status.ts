// Pure tab status, drag state and chip constants (no React); tabs-bar.tsx re-exports them.
import type { Engine, SessionState } from "@claude-ui/protocol";
import { cn } from "cn";
import { POPUP } from "./session-action.ts";
import { t as tt } from "./i18n.ts";
import type { PaneKind } from "./pane-ref.ts";
import type { QuickCompactGate } from "./store.ts";
import { NEW_TAB } from "./tabs.ts";

export type TabInfo = {
  title: string;
  cwd?: string;
  /** Group key (tab-grouping.ts tabGroup): "" = no group; falls back to `cwd` when unset. */
  group?: string;
  /** Chip text of the tab's group, its branch in worktree grouping, and the cwd whose avatar color the chip takes. */
  groupLabel?: string; groupSub?: string; groupColor?: string;
  /** The group is a merged project that spans several Sides (GH-1051): its tabs show their Side badge in place of the icon. */
  groupSides?: boolean;
  /** The session's Engine: named in the tooltip and label of a tab that shows its Side badge. */
  engine?: Engine;
  /** "<project> · <branch>" of a session in a linked worktree: a tooltip line. */
  worktree?: string; state?: SessionState; compactGate?: QuickCompactGate; unread: boolean; archived?: boolean;
  transcript?: boolean;
  /** Prompted but the SDK title is not there yet (GH-133): the title shows a skeleton. */
  titleLoading?: boolean;
  /** A pane tab (GH-395: `plan:<session>`): its kind's icon, no session state, a pane tab menu. */
  kind?: PaneKind;
  /** A file tab (GH-399): its absolute path (icon by file type, tooltip). */
  path?: string;
  /** A file tab opened by path (GH-1112): no session behind it. */
  standalone?: boolean;
};

export type TabStatus = "new" | "running" | "needs_input" | "unread" | "idle";

export const status = (id: string, t: TabInfo): TabStatus =>
  id === NEW_TAB ? "new" : t.state === "running" ? "running" : t.state === "needs_input" ? "needs_input" : t.unread ? "unread" : "idle";

export const STATUS_LABEL: Record<TabStatus, string> = {
  new: "",
  get running() {
    return tt("app.tabs.status.running");
  },
  get needs_input() {
    return tt("app.tabs.status.needsInput");
  },
  get unread() {
    return tt("app.tabs.status.unread");
  },
  idle: "",
};


export const TAB_DRAG_TYPE = "application/x-claude-ui-tab";
let dragged: string | undefined;
/** Sets the dragged strip tab (undefined ends the drag). */
export const setDraggedTab = (id: string | undefined) => void (dragged = id);
/** The strip tab being dragged (dragover cannot read the data). */
export const draggedTab = () => dragged;
// A drop ends every drag; dragend does not fire on a source that was unmounted meanwhile.
if (typeof window !== "undefined") window.addEventListener("drop", () => (dragged = undefined), true);

// Hover time before a compact chip opens its menu: none. Base UI's `delay` on a menu trigger is a rest time (the pointer must stop moving that long), so any value above 0 shows up as waiting; with 0 the menu opens on mouseenter. Mouse only (touch opens by tap); a drag fires no mouseenter, and the drag start closes the menu.
export const CHIP_HOVER_DELAY_MS = 0;
// The menu popup without its opening fade and scale (POPUP animates in over 100 ms, which read as a delay on top of the hover); closing keeps the fade.
export const CHIP_POPUP = cn(POPUP, "max-w-80 data-starting-style:scale-100 data-starting-style:opacity-100");

