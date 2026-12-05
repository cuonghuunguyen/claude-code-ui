<script lang="ts">
  import type { TabInfo } from "@web/tab-status.ts";
  import type { TabCommand } from "@web/tab-menu.ts";
  import type { CleanupMenu, CleanupRule } from "@web/tab-cleanup.ts";
  import type { SessionAction } from "@web/session-action.ts";

  interface Props {
    /** GH-402: a strip tab starts (id) or ends (undefined) a drag; App shows what the tab can be dropped on. */
    onDragTab?: (id?: string) => void;
    /** GH-402: the whole strip takes drags that are no strip tab (a dock pane tab, a docked session tab): `active` outlines it while one that fits is dragged, `over` fills it. Native listeners (as `useAreaDrop`). */
    drop?: { active: boolean; over: boolean; accept: (e: { dataTransfer: DataTransfer | null }) => boolean; onOver: () => void; onLeave: () => void; onDrop: (e: globalThis.DragEvent) => void };
    /** The pinned Focus tab (docs/spec.md "Focus"), first in the strip and never closable; `count`: sessions waiting for the user. Absent: no Focus tab. */
    focus?: { count: number };
    tabs: string[];
    /** Selects the collapsed-state storage; group keys come from `info().group`. */
    grouping?: "project" | "worktree" | "none";
    /** Compact tabs (md and up): every group is its chip, the chip opens a menu of its tabs; the active tab stays after its chip. */
    compact?: boolean;
    activeId?: string;
    info: (id: string) => TabInfo;
    onSelect: (id: string, click?: boolean) => void;
    onClose: (id: string) => void;
    /** A row of the phone switcher closed by a left swipe or Delete (the list stays open); default `onClose`. The owner can offer Undo. */
    onSwipeClose?: (id: string) => void;
    onMove: (from: string, to: string) => void;
    /** Moves the group of a project one place left or right. */
    onMoveGroup: (cwd: string, by: -1 | 1) => void;
    /** Chip drag: the group of `from` takes the slot of the group of `to`. */
    onMoveGroupTo: (from: string, to: string) => void;
    /** Closes a group's tabs (chip menu, middle click, Delete on the chip): `key` is the group key, `ids` its tabs in strip order. The owner asks first for 2 or more. */
    onCloseGroup?: (key: string, ids: string[]) => void;
    /** Close other groups (chip menu): closes the tabs of every group but `key`, no question asked (the owner offers Undo). */
    onCloseOtherGroups?: (key: string) => void;
    /** The tab menu's commands for tab `id` (close others / right / all, reopen, pin, copy, reveal); absent: the menu has Move and Close tab only. */
    onTabCommand?: (id: string, c: TabCommand) => void;
    /** Clean up tabs (GH-378): counts and kept line for the whole strip or for `scope` (a group's ids); read when a menu opens. Absent: no cleanup items. */
    cleanupMenu?: (scope?: string[]) => CleanupMenu;
    /** Runs a cleanup rule; `scope`: only those tabs (Clean up group = rule "idle" on the group's ids). */
    onCleanup?: (rule: CleanupRule, scope?: string[]) => void;
    /** A closed tab can be reopened. */
    canReopen?: boolean;
    /** Pinned session tabs (GH-359): first in their group, icon only, no close button, skipped by the bulk closes; they never cross the unpinned ones. */
    pinned?: ReadonlySet<string>;
    /** Split view (GH-356): the tab menu offers Split right / down per tab (disabled while `canSplit(id)` is false); absent (narrow screen): no split items. */
    canSplit?: (id: string) => boolean;
    /** The tab shown in the split that is not active: marked with the split's icon. */
    splitShown?: { id: string; dir: "row" | "col"; /** Its split, 1 = left or top. */ n: number; /** The split is not drawn for lack of room. */ hidden?: boolean };
    onNew: () => void;
    /** Sidebar toggle (md and up), OpenCode's legacy-layout `sidebar` icon: aria-pressed while the sessions sidebar shows, no pressed fill.
     * Not OpenCode's `grid-plus`: that one opens its Home page, this one only shows and hides the sidebar. */
    home?: boolean;
    onHome?: () => void;
    /** Session tab that shows the title editor. */
    renaming?: string;
    /** The editor was opened from a menu (RenameInput `fromMenu`). */
    renamingFromMenu?: boolean;
    onAction: (id: string, a: SessionAction) => void;
    onRenamed: (id: string, title: string | undefined) => void;
  }

  let { tabs, activeId, info, onSelect, onClose, onSwipeClose, onMove, onMoveGroup, onMoveGroupTo, onCloseGroup, onCloseOtherGroups, onTabCommand, cleanupMenu, onCleanup, canReopen, pinned, canSplit, splitShown, onNew, home, onHome, renaming, renamingFromMenu, onAction, onRenamed, grouping, focus, compact, onDragTab, drop }: Props = $props();
  void [tabs, activeId, info, onSelect, onClose, onSwipeClose, onMove, onMoveGroup, onMoveGroupTo, onCloseGroup, onCloseOtherGroups, onTabCommand, cleanupMenu, onCleanup, canReopen, pinned, canSplit, splitShown, onNew, home, onHome, renaming, renamingFromMenu, onAction, onRenamed, grouping, focus, compact, onDragTab, drop];
</script>

<div data-stub="tabs-bar"></div>
