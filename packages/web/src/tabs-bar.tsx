// Titlebar tabs (OpenCode titlebar-tab-strip): avatar + title + close; middle click closes, drag reorders, overflow scrolls.
// Reorder without drag (WCAG 2.5.7): Alt+Shift+Arrow or Ctrl+Shift+PageUp/PageDown on a focused tab, or the tab context menu.
// Tabs form groups by project or by worktree (Settings > Layout > Tabs) behind a chip (project icon in place of the chevron when set, name, count; click collapses; Alt+Shift+Left/Right on the chip moves the group); None or a single group: no chip. Compact tabs: every group is its chip (also one) and the chip opens a menu of its tabs.
// Below md the strip collapses into a switcher (a Select showing the active tab).
// Pinned tabs (GH-359): icon only, first in their group. Tab context menu: Close others / to the right / all, Reopen closed tab, Copy session ID / cwd path, Reveal in sidebar (GH-359), Clean up tabs submenu (GH-378); Shift+F10 or the ContextMenu key opens it.
// Clean up tabs by rule (GH-378): tab menu submenu, group chip "Clean up group", long press (or right click) on the phone close button.
import type { QuickCompactGate } from "./store.ts";
import { Fragment, createContext, memo, use, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { ContextMenu } from "@base-ui/react/context-menu";
import { Menu } from "@base-ui/react/menu";
import { AppWindowIcon, ChevronDownIcon, ChevronRightIcon, CircleAlertIcon, Columns2Icon, CrosshairIcon, FolderIcon, GitGraphIcon, LayoutGridIcon, ListTodoIcon, LoaderCircleIcon, PanelLeftIcon, PlusIcon, PuzzleIcon, Rows2Icon, SquarePenIcon, SquareTerminalIcon, XIcon } from "lucide-react";
import type { Engine, SessionState } from "@claude-ui/protocol";
import { cn, useStableProps } from "@/lib/utils";
import { TitleSkeleton } from "@/components/ui/skeleton";
import { LabelIcon } from "./label-icon.tsx";
import { useLabels } from "./labels.ts";
import { FOCUS_TAB, NEW_TAB, avatarColor, closeMany, closeTab, closeTargets, groupTabs, pinOrder, loadCollapsed, projectName, saveCollapsed, stepNoWrap, type AvatarColor } from "./tabs.ts";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { GHOST, ROW } from "./toolbar.tsx";
import { SideBadge, SideLabel } from "./sides.tsx";
import { ENGINE_NAME } from "./engine-tag.tsx";
import { ROW_SWIPE, enterFrom, mirror, opacityFor, swipe, type SwipeConfig, type SwipeState } from "./swipe.ts";
import type { CleanupMenu, CleanupRule } from "./tab-cleanup.ts";
import { openContextMenuFromKey, tabMenuSections, type TabCommand } from "./tab-menu.ts";
import { externalEntries, useOpenExternal } from "./open-external-menu.ts";
import { kindLabel, type PaneKind } from "./pane-ref.ts";
import { FileIcon } from "./file-icon.tsx";
import { t as tt, useT } from "./i18n.ts";
import { LoaderMark } from "./slots.tsx";
import { count, offer } from "./recommendations.ts";
import { usePhone } from "./lib/use-narrow.ts";
import { ringLocate, useShakeToLocate } from "./locate.ts";
import { swallowKeyFollowup } from "./context-menu-key.ts";
import { ITEM, Items, POPUP, RenameInput, usePicked, type SessionAction } from "./session-actions.tsx";

/** No tab is pinned. */
const NO_PINS: ReadonlySet<string> = new Set();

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

/** The states only the session header showed (GH-165): error and closed, noted in the switcher below md where the header row is gone. */
const stateNote = (t: TabInfo) => (t.state === "error" ? tt("app.tabs.state.error") : t.state === "closed" ? tt("app.tabs.state.closed") : "");

/** Avatar colors of the known projects (avatarColors), so no two of them look the same. */
export const AvatarColors = createContext(new Map<string, AvatarColor>());

/** 16px project initial on the project's color (OpenCode project-avatar-v2). */
export function ProjectAvatar({ cwd, unread }: { cwd: string; unread?: boolean }) {
  const c = avatarColor(cwd, use(AvatarColors));
  const icon = useLabels().projects[cwd]?.icon;
  return (
    <span
      className={cn("relative grid size-4 shrink-0 place-items-center rounded-sm font-medium text-(--av-fg) text-[11px] leading-none tabular-nums shadow-[inset_0_0_0_0.5px_var(--border)]", !icon && "bg-(--av)")}
      style={{ "--av": `var(--avatar-${c})`, "--av-fg": `var(--avatar-${c}-fg)` } as CSSProperties}
      aria-hidden
    >
      {icon ? <LabelIcon icon={icon} className="size-4 text-[12px]" /> : [...projectName(cwd)][0]?.toUpperCase()}
      {unread && <span data-dot="unread" className="-top-0.5 -right-0.5 absolute size-1.5 rounded-full bg-info ring-2 ring-background" />}
    </span>
  );
}

export function TabIcon({ s, cwd, kind, path }: { s: TabStatus; cwd?: string; kind?: PaneKind; path?: string }) {
  if (kind === "file" && path) return <FileIcon path={path} className="size-4 shrink-0" />;
  if (kind === "artifact") return <AppWindowIcon className="size-4 shrink-0 text-faint" aria-hidden />;
  if (kind === "artifacts") return <LayoutGridIcon className="size-4 shrink-0 text-faint" aria-hidden />;
  if (kind === "plan") return <ListTodoIcon className="size-4 shrink-0 text-faint" aria-hidden />;
  if (kind === "files") return <FolderIcon className="size-4 shrink-0 text-faint" aria-hidden />;
  if (kind === "graph") return <GitGraphIcon className="size-4 shrink-0 text-faint" aria-hidden />;
  if (kind === "terminal") return <SquareTerminalIcon className="size-4 shrink-0 text-faint" aria-hidden />;
  if (kind && kind.startsWith("addon:")) return <PuzzleIcon className="size-4 shrink-0 text-faint" aria-hidden />;
  if (s === "new") return <SquarePenIcon className="size-4 shrink-0 text-faint" aria-hidden />;
  if (s === "running")
    return (
      <LoaderMark>
        <LoaderCircleIcon className="size-4 shrink-0 animate-spin text-faint motion-reduce:animate-none" aria-hidden />
      </LoaderMark>
    );
  // Needs input gets its own shape, not only another dot colour than unread.
  if (s === "needs_input") return <CircleAlertIcon className="size-4 shrink-0 text-warning" aria-hidden />;
  if (!cwd) return <span className="size-4 shrink-0 rounded-[3px] border border-border" aria-hidden />;
  return <ProjectAvatar cwd={cwd} unread={s === "unread"} />;
}

/**
 * The icon slot of a session tab (strip and chip popover). In a merged project that spans several Sides (`groupSides`, GH-1051) the Side badge
 * replaces the project avatar; a running or needs-input tab keeps its status icon before the badge, an unread one its dot on the badge.
 */
export function TabLead({ s, t }: { s: TabStatus; t: TabInfo }) {
  const badge = use(SideLabel);
  if (!t.groupSides || t.kind || !t.cwd || s === "new" || !badge(t.cwd)) return <TabIcon s={s} cwd={t.cwd} kind={t.kind} path={t.path} />;
  return (
    <>
      {(s === "running" || s === "needs_input") && <TabIcon s={s} cwd={t.cwd} />}
      <span className="relative inline-flex shrink-0">
        <SideBadge cwd={t.cwd} short />
        {s === "unread" && <span data-dot="unread" className="-top-0.5 -right-0.5 absolute size-1.5 rounded-full bg-info ring-2 ring-background" />}
      </span>
    </>
  );
}

/** The accessible name parts a Side badge replaces the icon for: the Side and the Engine (the badge itself is no text for a tab's name). */
const sideNote = (t: TabInfo, side?: string) => (t.groupSides && !t.kind ? [side, t.engine && ENGINE_NAME[t.engine]].filter(Boolean) : []);

export const TAB_DRAG_TYPE = "application/x-claude-ui-tab";
let dragged: string | undefined;
/** The strip tab being dragged (dragover cannot read the data). */
export const draggedTab = () => dragged;
// A drop ends every drag; dragend does not fire on a source that was unmounted meanwhile.
if (typeof window !== "undefined") window.addEventListener("drop", () => (dragged = undefined), true);
const DRAG_TYPE = TAB_DRAG_TYPE;
const GROUP_DRAG_TYPE = "application/x-claude-ui-tab-group";
// Hover time before a compact chip opens its menu: none. Base UI's `delay` on a menu trigger is a rest time (the pointer must stop moving that long), so any value above 0 shows up as waiting; with 0 the menu opens on mouseenter. Mouse only (touch opens by tap); a drag fires no mouseenter, and the drag start closes the menu.
export const CHIP_HOVER_DELAY_MS = 0;
// The menu popup without its opening fade and scale (POPUP animates in over 100 ms, which read as a delay on top of the hover); closing keeps the fade.
export const CHIP_POPUP = cn(POPUP, "max-w-80 data-starting-style:scale-100 data-starting-style:opacity-100");

/**
 * Keeps the stored tab list grouped by project, also once the session cwds arrive (the strip draws groups; close, next tab and moves use this order).
 * It regroups only when `ready` (every tab's group key is final): on partial keys, unknown tabs of different projects form one group and the damaged order is persisted (GH-196).
 */
export function useGroupedTabs(tabs: string[], setTabs: (t: string[]) => void, cwdOf: (id: string) => string | undefined, ready = true, pinned: ReadonlySet<string> = NO_PINS) {
  const grouped = pinOrder(tabs, pinned, cwdOf);
  useEffect(() => {
    if (ready && grouped.some((id, i) => id !== tabs[i])) setTabs(grouped);
  });
}

export function TabsBar({
  tabs: given,
  activeId,
  info,
  onSelect,
  onClose,
  onSwipeClose,
  onMove,
  onMoveGroup,
  onMoveGroupTo,
  onCloseGroup,
  onCloseOtherGroups,
  onTabCommand,
  cleanupMenu,
  onCleanup,
  canReopen,
  pinned,
  canSplit,
  splitShown,
  onNew,
  home,
  onHome,
  renaming,
  renamingFromMenu,
  onAction,
  onRenamed,
  grouping = "project",
  focus,
  compact = false,
  onDragTab,
  drop,
}: {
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
}) {
  const tr = useT();
  const keyOf = (id: string) => {
    const t = info(id);
    return t.group ?? t.cwd ?? "";
  };
  const pins = pinned ?? NO_PINS;
  const groups = [...groupTabs(given, keyOf)].map(([k, ids]): [string, string[]] => [k, [...ids.filter((t) => pins.has(t)), ...ids.filter((t) => !pins.has(t))]]);
  const tabs = groups.flatMap(([, ids]) => ids);
  const named = groups.filter(([k]) => k).length;
  const chips = named > 1 || (compact && named > 0);
  // Collapsed groups are kept per grouping mode; a mode change loads that mode's set.
  const store = grouping === "worktree" ? "worktree" : "project";
  const [col, setCol] = useState(() => ({ mode: store, set: loadCollapsed(store) }));
  if (col.mode !== store) setCol({ mode: store, set: loadCollapsed(store) });
  const stored = col.mode === store ? col.set : loadCollapsed(store);
  // Compact: every group counts as collapsed; the stored set is left alone, so turning compact off brings back the user's own.
  // Memoised on the group keys: a new Set every render would re-run the reveal effect (observer, scrollIntoView) on every app render.
  const compactKeys = compact ? JSON.stringify(groups.map(([k]) => k).filter(Boolean)) : "";
  const collapsed = useMemo(() => (compact ? new Set<string>(JSON.parse(compactKeys || "[]")) : stored), [compact, compactKeys, stored]);
  const toggle = (cwd: string) => {
    const n = new Set(stored);
    if (n.delete(cwd)) return commit(n);
    n.add(cwd);
    commit(n);
    // Like Chrome: hiding the active tab activates the nearest visible tab after its group, else before it.
    if (activeId && keyOf(activeId) === cwd) {
      const open = tabs.filter((id) => !n.has(keyOf(id)));
      const at = tabs.indexOf(activeId);
      const next = open.find((id) => tabs.indexOf(id) > at) ?? [...open].reverse().find((id) => tabs.indexOf(id) < at);
      if (next) onSelect(next);
    }
  };
  const commit = (n: Set<string>) => {
    setCol({ mode: store, set: n });
    saveCollapsed(n, store);
  };
  // No other tab is visible: the active tab stays shown inside its collapsed group.
  const keepActive = chips && !!activeId && (compact || !tabs.some((id) => !collapsed.has(keyOf(id))));
  const hidden = (id: string) => chips && collapsed.has(keyOf(id)) && !(keepActive && id === activeId);
  const visible = tabs.filter((id) => !hidden(id));
  // A tab that becomes active (sidebar, next/previous tab, URL hash) inside a collapsed group expands it, like Chrome.
  const activeKey = activeId && tabs.includes(activeId) ? keyOf(activeId) : undefined;
  const activeHidden = !!activeId && tabs.includes(activeId) && !keepActive && hidden(activeId);
  useEffect(() => {
    if (!activeHidden || !activeKey) return;
    const n = new Set(stored);
    n.delete(activeKey);
    commit(n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, activeHidden]);
  const strip = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const dropRef = useRef(drop);
  dropRef.current = drop;
  useEffect(() => {
    const n = wrap.current;
    if (!n) return;
    // A strip tab's drag is the tabs' own (reorder); everything else asks `accept`.
    const mine = (e: globalThis.DragEvent) => !!dropRef.current && !e.dataTransfer?.types.includes(TAB_DRAG_TYPE) && dropRef.current.accept(e);
    const over = (e: globalThis.DragEvent) => {
      if (!mine(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "move";
      if (!dropRef.current!.over) dropRef.current!.onOver();
    };
    const leave = (e: globalThis.DragEvent) => dropRef.current && !n.contains(e.relatedTarget as Node | null) && dropRef.current.onLeave();
    const drp = (e: globalThis.DragEvent) => {
      if (!mine(e)) return;
      e.preventDefault();
      dropRef.current!.onDrop(e);
    };
    n.addEventListener("dragover", over);
    n.addEventListener("dragleave", leave);
    n.addEventListener("drop", drp);
    return () => {
      n.removeEventListener("dragover", over);
      n.removeEventListener("dragleave", leave);
      n.removeEventListener("drop", drp);
    };
  }, []);
  const newButton = useRef<HTMLButtonElement>(null);
  // Tab to focus once the parent applied a keyboard close or move; none left → the New session button.
  const refocus = useRef<{ id?: string; group?: string }>(undefined);
  useEffect(() => {
    const r = refocus.current;
    refocus.current = undefined;
    if (!r) return;
    if (r.group) return strip.current?.querySelector<HTMLElement>(`[data-group-chip="${CSS.escape(r.group)}"]`)?.focus();
    ((r.id ? strip.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(r.id)}"] [role="tab"]`) : undefined) ?? newButton.current)?.focus();
  }, [tabs]);
  const closeKeepFocus = (id: string) => {
    refocus.current = { id: closeTab(tabs, id, activeId ?? id).active };
    onClose(id);
  };
  const closeGroup = (key: string) => {
    // Pinned tabs stay.
    const ids = groups.find(([k]) => k === key)?.[1].filter((t) => !pins.has(t));
    if (!ids?.length) return;
    // One tab closes at once (no dialog): focus the tab that takes over.
    if (ids.length === 1) refocus.current = { id: closeMany(tabs, ids, activeId ?? ids[0]).active };
    onCloseGroup?.(key, ids);
  };
  const tabCommand = (id: string, c: TabCommand) => {
    // Bulk closes: focus goes to the tab that takes over.
    const kind = c === "closeOthers" ? "others" : c === "closeRight" ? "right" : c === "closeAll" ? "all" : undefined;
    // Close others keeps the clicked tab (the owner shows it): focus it, not a pinned neighbour.
    if (kind) refocus.current = { id: kind === "others" ? id : closeMany(tabs, closeTargets(tabs, pins, id, kind), activeId ?? id).active };
    onTabCommand?.(id, c);
  };
  // A cleanup never closes the active tab: focus stays there (the clicked tab may be gone).
  const cleanUp = (rule: CleanupRule, scope?: string[]) => {
    if (activeId && activeId !== FOCUS_TAB) refocus.current = { id: activeId };
    onCleanup?.(rule, scope);
  };
  const moveBy = (id: string, by: -1 | 1) => {
    const to = tabs[tabs.indexOf(id) + by];
    if (!to || keyOf(to) !== keyOf(id) || pins.has(to) !== pins.has(id)) return;
    refocus.current = { id };
    onMove(id, to);
  };
  useEffect(() => {
    const el = strip.current;
    const reveal = () => el?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    reveal();
    // The strip narrows on a window resize or sidebar toggle: keep the active tab in view.
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(reveal);
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeId, tabs.length, collapsed]);
  // GH-517: shake to locate. Compact tabs: the active tab's group chip rings instead.
  useShakeToLocate(() => {
    if (!activeId || activeId === NEW_TAB) return;
    const s = strip.current;
    const chip = compact && chips ? s?.querySelector<HTMLElement>(`[data-group-chip="${CSS.escape(keyOf(activeId))}"]`) : null;
    ringLocate(chip ?? s?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(activeId)}"]`));
  });
  // When the last swipe on a switcher row ended: the click that follows it must not select the row (base-ui commits a selection on click).
  const swiped = useRef(-Infinity);
  // Vertical swipe on the switcher button: previous / next tab in the list's order (Focus first), no wrap.
  const order = focus ? [FOCUS_TAB, ...given] : given;
  const trigger = useTriggerSwipe(order, activeId, onSelect, swiped);
  // GH-518: picking the neighbour of the active tab from the phone switcher three times suggests the swipe.
  const phone = usePhone();
  const tipSwipe = (v: string) => {
    const a = activeId ? order.indexOf(activeId) : -1;
    const b = order.indexOf(v);
    if (phone && a >= 0 && b >= 0 && Math.abs(a - b) === 1) offer("phoneSwipe", { phone, n: count("adjacentPick") });
  };
  const active = activeId && activeId !== FOCUS_TAB ? info(activeId) : undefined;
  const sideOf = use(SideLabel);
  // Below sm the session header row is gone: the switcher says where the session is, "<project or project · branch> · <side>" (GH-165).
  const place = (t: TabInfo) => [t.worktree ?? (t.cwd ? projectName(t.cwd) : ""), t.cwd ? sideOf(t.cwd)?.label : ""].filter(Boolean).join(" · ");
  // Only one tab is in the Tab order; arrows, Home and End move between tabs (WAI-ARIA tabs, automatic activation). Delete closes.
  const focusable = activeId === FOCUS_TAB ? undefined : activeId && visible.includes(activeId) ? activeId : visible[0];
  // The arrow keys also reach the pinned Focus tab, which comes first.
  const ring = focus ? [FOCUS_TAB, ...visible] : visible;
  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    const chip = target.closest<HTMLElement>("[data-group-chip]")?.dataset.groupChip;
    if (chip !== undefined) {
      if (e.key === "Delete" && chip) {
        e.preventDefault();
        return closeGroup(chip);
      }
      const by = e.altKey && e.shiftKey ? ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, -1 | 1>)[e.key] : undefined;
      if (!by) return;
      e.preventDefault();
      refocus.current = { group: chip };
      return onMoveGroup(chip, by);
    }
    const id = target.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId;
    const at = id ? ring.indexOf(id) : -1;
    if (at < 0 || target.getAttribute("role") !== "tab") return;
    // Focus is pinned: it neither closes nor moves.
    if (id === FOCUS_TAB && (e.key === "Delete" || e.altKey || e.ctrlKey)) return;
    if (e.key === "Delete") return closeKeepFocus(id!);
    const by =
      e.altKey && e.shiftKey ? { ArrowLeft: -1, ArrowRight: 1 }[e.key] : e.ctrlKey && e.shiftKey ? { PageUp: -1, PageDown: 1 }[e.key] : undefined;
    if (by) {
      e.preventDefault();
      return moveBy(id!, by as -1 | 1);
    }
    const n = ring.length;
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = ring[to % n]!;
    onSelect(next);
    strip.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(next)}"] [role="tab"]`)?.focus();
  };

  return (
    // Below md: 44px hit areas, 8px apart (touch-target-size, touch-spacing).
    <div
      ref={wrap}
      className={cn("flex min-w-0 flex-1 items-center gap-1.5 max-md:gap-2", drop?.active && "rounded-md -outline-offset-2", drop?.active && (drop.over ? "bg-primary/5 outline-2 outline-primary" : "outline-1 outline-primary/40 outline-dashed"))}
      data-testid="tab-strip-area"
      data-drop-target={drop?.active && drop.over ? "" : undefined}
    >
      {onHome && (
        <IconButton className={`w-9! max-md:hidden ${QUIET_PRESSED}`} label={tr("app.tabs.toggleSidebar")} onClick={onHome} pressed={home} testId="tab-home" command="sidebar.toggle">
          <PanelLeftIcon />
        </IconButton>
      )}
      <div
        ref={strip}
        role="tablist"
        aria-label={tr("app.tabs.openSessions")}
        className="hidden min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] md:flex [&::-webkit-scrollbar]:hidden"
        data-testid="tab-strip"
        // A vertical wheel scrolls the strip sideways, like a browser tab strip.
        onWheel={(e) => !e.deltaX && (e.currentTarget.scrollLeft += e.deltaY)}
        onKeyDown={onKeyDown}
      >
        {/* One provider for the chips: same (default) delay as the message action tooltips; moving to a neighbouring chip opens at once. */}
        <TooltipProvider>
        {focus && <FocusTab active={activeId === FOCUS_TAB} count={focus.count} focusable={activeId === FOCUS_TAB || !focusable} onSelect={() => onSelect(FOCUS_TAB)} />}
        {groups.map(([cwd, ids]) => (
          // `contents`: groups are no boxes, tabs shrink in the strip as before. The chip is a button inside the tablist (a11y trade-off, no group role).
          <div key={cwd} role="none" className="contents" data-testid="tab-group">
            {chips && cwd && <GroupChip cwd={cwd} ids={ids} hiddenIds={ids.filter(hidden)} info={info} collapsed={collapsed.has(cwd)} onToggle={() => toggle(cwd)} onMoveTo={onMoveGroupTo} onCloseGroup={() => closeGroup(cwd)} onCloseOthers={onCloseOtherGroups && (() => onCloseOtherGroups(cwd))} canCloseOthers={groups.some(([k, g]) => k !== cwd && g.some((t) => !pins.has(t)))} cleanupCount={cleanupMenu && onCleanup && (() => cleanupMenu(ids).items.find((i) => i.rule === "idle")!.count)} onCleanup={cleanupMenu && onCleanup && (() => cleanUp("idle", ids))} move={{ left: groups.findIndex(([k]) => k === cwd) > 0, right: groups.findIndex(([k]) => k === cwd) < groups.length - 1, by: (by) => ((refocus.current = { group: cwd }), onMoveGroup(cwd, by)) }} compact={!!compact} rows={{ activeId, onSelect, onClose: (id) => (ids.length === 1 ? closeKeepFocus(id) : onClose(id)) }} />}
            {ids
              .filter((id) => !hidden(id))
              .map((id) => {
                const i = tabs.indexOf(id);
                return (
                  <StableTab
                    key={id}
                    id={id}
                    t={info(id)}
                    active={id === activeId}
                    focusable={id === focusable}
                    first={keyOf(tabs[i - 1] ?? NEW_TAB) !== keyOf(id) || i === 0}
                    last={keyOf(tabs[i + 1] ?? NEW_TAB) !== keyOf(id) || i === tabs.length - 1}
                    onSelect={onSelect}
                    onClose={onClose}
                    onMove={onMove}
                    onDragTab={onDragTab}
                    cleanup={cleanupMenu && onCleanup && (() => cleanupMenu())}
                    onCleanup={cleanupMenu && onCleanup && cleanUp}
                    onMenuMove={(by) => moveBy(id, by)}
                    onMenuClose={() => closeKeepFocus(id)}
                    pinned={pins.has(id)}
                    moveFirst={keyOf(tabs[i - 1] ?? NEW_TAB) !== keyOf(id) || i === 0 || pins.has(tabs[i - 1]!) !== pins.has(id)}
                    moveLast={keyOf(tabs[i + 1] ?? NEW_TAB) !== keyOf(id) || i === tabs.length - 1 || pins.has(tabs[i + 1]!) !== pins.has(id)}
                    canOthers={tabs.some((x) => x !== id && !pins.has(x))}
                    canRight={tabs.slice(i + 1).some((x) => !pins.has(x))}
                    canAll={tabs.some((x) => !pins.has(x))}
                    canReopen={!!canReopen}
                    canSplit={canSplit?.(id)}
                    splitDir={splitShown?.id === id ? splitShown.dir : undefined}
                    splitN={splitShown?.id === id ? splitShown.n : undefined}
                    splitHidden={splitShown?.id === id && !!splitShown.hidden}
                    onCommand={onTabCommand ? (c) => tabCommand(id, c) : undefined}
                    renaming={renaming === id}
                    menuRename={!!renamingFromMenu}
                    onAction={(a) => onAction(id, a)}
                    onRenamed={(title) => onRenamed(id, title)}
                  />
                );
              })}
          </div>
        ))}
        </TooltipProvider>
      </div>
      {(given.length > 0 || focus) && (
        <div className="flex h-7 min-w-0 flex-1 max-md:h-11 md:hidden">
          <Select
            value={activeId ?? null}
            // GH-417: only a picked row (tap, click, Enter/Space: "item-press") switches tabs. base-ui also changes the value when the
            // rows change and the active tab has no row yet (a New session tab becoming its session, a /clear): it falls back to the
            // tab the switcher mounted with, which must not be opened.
            onValueChange={(v, d) => (justSwiped(swiped) ? d.cancel() : d.reason === "item-press" && v && (tipSwipe(v), onSelect(v)))}
            onOpenChange={(o, d) => (o ? d.reason === "trigger-press" : d.reason === "item-press") && justSwiped(swiped) && d.cancel()}
          >
            <SelectTrigger
              ref={trigger.ref}
              aria-label={tr("app.tabs.switchTab")}
              data-testid="tab-switcher"
              // touch-action none: a touch that starts here is never a browser scroll (no pull-to-refresh, no rubber band, no double-tap zoom), and the vertical swipe is ours.
              className={`${GHOST} max-md:h-11! min-w-0 flex-1 touch-none overflow-hidden bg-secondary! px-1.5 font-medium text-foreground`}
              {...trigger.props}
            >
              {activeId === FOCUS_TAB ? <CrosshairIcon className="size-4 shrink-0 text-faint" aria-hidden /> : active && activeId ? <TabIcon s={status(activeId, active)} cwd={active.cwd} kind={active.kind} /> : null}
              <span ref={trigger.title} className="flex min-w-0 flex-col text-left">
                <span className="truncate" data-slot="tab-switcher-title">{activeId === FOCUS_TAB ? tr("app.tabs.focus") : active?.titleLoading ? <TitleSkeleton title={active.title} /> : (active?.title ?? tr("app.tabs.openTabs"))}</span>
                {active && place(active) && <span className="truncate font-normal text-muted-foreground text-xs leading-4" data-slot="tab-switcher-place">{place(active)}</span>}
              </span>
              {focus && focus.count > 0 && <span className="ml-auto flex items-center gap-1 rounded-full bg-warning px-1.5 text-background text-xs tabular-nums" data-testid="focus-badge"><CircleAlertIcon className="size-3" aria-hidden />{focus.count}</span>}
              <span className={cn("text-muted-foreground tabular-nums", !(focus && focus.count > 0) && "ml-auto")}>{given.length}</span>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} side="bottom" align="start" className="w-auto min-w-56 max-w-[calc(100vw-2rem)] overscroll-contain p-0.5">
              {focus && (
                <SelectItem value={FOCUS_TAB} className={ROW}>
                  <CrosshairIcon className="size-4 shrink-0 text-faint" aria-hidden />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{tr("app.tabs.focus")}</span>
                  </span>
                  {focus.count > 0 && <span className="text-muted-foreground text-xs leading-none">{tr("app.tabs.waiting", { count: focus.count })}</span>}
                </SelectItem>
              )}
              {given.map((id) => {
                const t = info(id);
                const label = stateNote(t) || STATUS_LABEL[status(id, t)];
                return (
                  <SwipeRow key={id} id={id} swiped={swiped} onClose={onSwipeClose ?? onClose}>
                    <TabIcon s={status(id, t)} cwd={t.cwd} kind={t.kind} path={t.path} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      {t.titleLoading ? <TitleSkeleton title={t.title} /> : <span className="truncate">{t.title}</span>}
                      {place(t) && <span className="truncate text-muted-foreground text-xs leading-4">{place(t)}</span>}
                    </span>
                    {label && <span className="text-muted-foreground text-xs leading-none">{label}</span>}
                  </SwipeRow>
                );
              })}
            </SelectContent>
          </Select>
        </div>
      )}
      {activeId && activeId !== FOCUS_TAB && (
        <PhoneClose label={tr("app.tabs.closeTab", { title: active?.title ?? tr("app.tabs.closeTabFallback") })} onClose={() => onClose(activeId)} cleanup={cleanupMenu && onCleanup && (() => cleanupMenu())} onCleanup={cleanUp} />
      )}
      <IconButton label={tr("app.tabs.newSession")} onClick={onNew} testId="tab-new" command="session.new" ref={newButton}>
        <PlusIcon />
      </IconButton>
    </div>
  );
}

/** Clean up tabs (GH-378): one item per rule (count right, disabled at 0), then the kept line. */
function CleanupItems({ menu: read, onRun }: { menu: () => CleanupMenu; onRun: (rule: CleanupRule) => void }) {
  // Read when the popup mounts (it opens), not when the memoized tab last rendered: the counts must be current.
  const menu = read();
  return (
    <>
      {menu.items.map((i) => (
        <ContextMenu.Item key={i.rule} className={ITEM} disabled={i.count === 0} data-testid={`tab-cleanup-${i.rule}`} aria-label={`${i.label} (${i.count})`} onClick={() => onRun(i.rule)}>
          <span className="flex-1">{i.label}</span>
          <span className="ml-4 text-muted-foreground tabular-nums">{i.count}</span>
        </ContextMenu.Item>
      ))}
      {menu.kept.count > 0 && (
        // A disabled item, not a note: arrow keys reach it, so a screen reader announces it.
        <ContextMenu.Item className={cn(ITEM, "text-muted-foreground text-xs")} disabled data-testid="tab-cleanup-kept">
          {menu.kept.text}
        </ContextMenu.Item>
      )}
    </>
  );
}

/** Clean up group (GH-378): Close idle tabs on this group's tabs; disabled when none would close. */
function GroupCleanup({ X, count: read, onRun }: { X: typeof ContextMenu.Item; count: () => number; onRun: () => void }) {
  const tr = useT();
  const count = read();
  return (
    <X className={ITEM} disabled={count === 0} data-testid="tab-group-cleanup" onClick={onRun}>
      <span className="flex-1">{tr("app.tabs.cleanupGroup")}</span>
      <span className="ml-4 text-muted-foreground tabular-nums">{count}</span>
    </X>
  );
}

type ItemC = typeof ContextMenu.Item;
type GroupActionProps = { X: ItemC; cleanupCount?: () => number; onCleanup?: () => void; onCloseOthers?: () => void; canCloseOthers: boolean; onCloseGroup: () => void };

/** Move group left / right (chip context menus). */
function GroupMoveItems({ X, move }: { X: ItemC; move: { left: boolean; right: boolean; by: (by: -1 | 1) => void } }) {
  const tr = useT();
  return (
    <>
      <X className={ITEM} disabled={!move.left} onClick={() => move.by(-1)}>
        {tr("app.tabs.moveGroupLeft")}
      </X>
      <X className={ITEM} disabled={!move.right} onClick={() => move.by(1)}>
        {tr("app.tabs.moveGroupRight")}
      </X>
    </>
  );
}

/** Clean up group, Close other groups, Close group: the group actions of every chip menu that has them (GH-359, GH-378). */
function GroupActionItems({ X, cleanupCount, onCleanup, onCloseOthers, canCloseOthers, onCloseGroup }: GroupActionProps) {
  const tr = useT();
  return (
    <>
      {onCleanup && <GroupCleanup X={X} count={cleanupCount ?? (() => 0)} onRun={onCleanup} />}
      {onCloseOthers && (
        <X className={ITEM} disabled={!canCloseOthers} data-testid="tab-group-close-others" onClick={onCloseOthers}>
          {tr("app.tabs.closeOtherGroups")}
        </X>
      )}
      <X className={ITEM} data-testid="tab-group-close" onClick={onCloseGroup}>
        {tr("app.tabs.closeGroup")}
      </X>
    </>
  );
}

const COMPAT_MOUSE_MS = 700;
/** From the next pointerup on, the compat mouse events of that release (mousedown, mouseup, click) outside the cleanup menu are stopped for COMPAT_MOUSE_MS; returns the disposer. */
function keepMenuOpenAfterRelease(): () => void {
  const types = ["mousedown", "mouseup", "click"] as const;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const swallow = (e: Event) => {
    if (!(e.target as Element | null)?.closest?.('[data-testid="tab-cleanup-menu"]')) e.stopImmediatePropagation();
  };
  const dispose = () => {
    clearTimeout(timer);
    window.removeEventListener("pointerup", arm, true);
    for (const t of types) window.removeEventListener(t, swallow, true);
  };
  function arm() {
    window.removeEventListener("pointerup", arm, true);
    for (const t of types) window.addEventListener(t, swallow, true);
    timer = setTimeout(dispose, COMPAT_MOUSE_MS);
  }
  window.addEventListener("pointerup", arm, true);
  return dispose;
}

/** Phone close button (below md): a tap closes the active tab; a long press or right click opens the Clean up tabs items. */
function PhoneClose({ label, onClose, cleanup, onCleanup }: { label: string; onClose: () => void; cleanup?: () => CleanupMenu; onCleanup: (rule: CleanupRule) => void }) {
  const tr = useT();
  // After a long press opened the menu, the release fires a click: ignored until the next pointerdown, however long the press was held.
  const afterMenu = useRef(false);
  // Base UI closes the menu on the release of a long press (its mouseup rule, then the compat mousedown / click that the touch release produces land outside the popup).
  // Measured in Chromium touch (GH-378): after a hold > 500 ms touchend is followed by mousedown, mouseup and a click on the body, which close it.
  const keepOpen = useRef<() => void>(undefined);
  const stopKeeping = () => (keepOpen.current?.(), (keepOpen.current = undefined));
  useEffect(() => stopKeeping, []);
  const button = (
    <IconButton className="md:hidden" label={label} onClick={() => !afterMenu.current && onClose()} testId="tab-close-active">
      <XIcon />
    </IconButton>
  );
  if (!cleanup) return button;
  return (
    <ContextMenu.Root onOpenChange={(o) => (o ? ((afterMenu.current = true), stopKeeping(), (keepOpen.current = keepMenuOpenAfterRelease())) : stopKeeping())}>
      <ContextMenu.Trigger className="contents select-none [-webkit-touch-callout:none] md:hidden" onPointerDown={() => ((afterMenu.current = false), stopKeeping())} onKeyDown={() => (afterMenu.current = false)}>{button}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="z-50">
          <ContextMenu.Popup className={cn(POPUP, "max-w-[calc(100vw-2rem)]")} data-testid="tab-cleanup-menu">
            <ContextMenu.Group>
              <ContextMenu.GroupLabel className="px-2 py-1 text-muted-foreground text-xs">{tr("app.tabs.cleanupTabs")}</ContextMenu.GroupLabel>
              <CleanupItems menu={cleanup} onRun={onCleanup} />
            </ContextMenu.Group>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

const SWIPE_CLICK_MS = 400;
const justSwiped = (at: RefObject<number>) => performance.now() - at.current < SWIPE_CLICK_MS;
/** A touch screen is the main input: a long press must open the context menu, not start a native drag (Chrome on Android drags a draggable element instead). Reorder there: Move left / right in the menu. */
const touchPrimary = () => !!window.matchMedia?.("(pointer: coarse)").matches;
/** `touchPrimary` that follows the media query (a 2-in-1 switching between touch and mouse). */
export function useTouchPrimary() {
  return useSyncExternalStore(
    (on) => {
      const mq = window.matchMedia?.("(pointer: coarse)");
      mq?.addEventListener?.("change", on);
      return () => mq?.removeEventListener?.("change", on);
    },
    touchPrimary,
    () => false,
  );
}
const reducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

type RowView = { stage: "idle" | "drag" | "settle" | "out" | "collapse"; offset: number; width: number; height: number; sign: -1 | 1 };

/**
 * A row of the phone switcher (GH-209): a LEFT swipe closes its tab like iOS Safari's tab overview (a right swipe only rubber-bands), Delete does too.
 * Touch and pen only; `touch-action: pan-y` leaves the list's vertical scroll to the browser, the horizontal move is ours (swipe.ts).
 */
function SwipeRow({ id, swiped, onClose, children }: { id: string; swiped: RefObject<number>; onClose: (id: string) => void; children: ReactNode }) {
  const tr = useT();
  const [view, setView] = useState<RowView>({ stage: "idle", offset: 0, width: 0, height: 0, sign: -1 });
  const state = useRef<SwipeState>({ phase: "idle" });
  const cfg = useRef(ROW_SWIPE);
  const box = useRef({ width: 0, height: 0 });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // The slide-out timer outlives the render that started it: it must call the latest callback.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const later = (fn: () => void, ms: number) => void timers.current.push(setTimeout(fn, ms));
  // The pointer that started the gesture: other fingers and pointers are ignored until it ends.
  const pointer = useRef(-1);
  const signOf = () => (cfg.current.allow === "positive" ? 1 : -1) as -1 | 1;
  const settle = () => {
    setView((v) => ({ ...v, stage: "settle", offset: 0 }));
    later(() => setView((v) => (v.stage === "settle" ? { ...v, stage: "idle" } : v)), 200);
  };
  const commit = () => {
    const { width, height } = box.current;
    const sign = signOf();
    if (reducedMotion()) return onClose(id);
    setView({ stage: "out", offset: sign * width, width, height, sign });
    later(() => setView({ stage: "collapse", offset: sign * width, width, height, sign }), 180);
    later(() => (closeRef.current(id), setView({ stage: "idle", offset: 0, width, height, sign })), 330);
  };
  const feed = (e: ReactPointerEvent<HTMLElement>, type: "down" | "move" | "up") => {
    const before = state.current;
    const next = swipe(before, { type, p: { x: e.clientX, y: e.clientY, t: performance.now() } }, cfg.current, box.current.width);
    state.current = next;
    listen(next.phase === "pending" || next.phase === "dragging");
    if (next.phase === "dragging") {
      swiped.current = performance.now();
      if (before.phase !== "dragging") e.currentTarget.setPointerCapture?.(e.pointerId);
      setView({ stage: "drag", offset: next.offset, width: box.current.width, height: box.current.height, sign: signOf() });
    } else if (next.phase === "committed") {
      swiped.current = performance.now();
      commit();
    } else if (next.phase === "settling") {
      swiped.current = performance.now();
      settle();
    }
  };
  // touch-action pan-y already keeps the horizontal pan from the browser; this is the backup once the swipe is ours (never while the list scrolls).
  // GH-242 M3: the non-passive listener exists only during a gesture (a touch pointer down to its end), not on every row at mount: a non-passive touchmove listener makes the browser wait for the script on every scroll.
  const rowEl = useRef<HTMLElement | null>(null);
  const cancel = useRef((e: TouchEvent) => void (state.current.phase === "dragging" && e.cancelable && e.preventDefault()));
  const listening = useRef(false);
  const listen = (on: boolean) => {
    const el = rowEl.current;
    if (!el || on === listening.current) return;
    if (on) el.addEventListener("touchmove", cancel.current, { passive: false });
    else el.removeEventListener("touchmove", cancel.current);
    listening.current = on;
  };
  const itemRef = useCallback((el: HTMLElement | null) => {
    rowEl.current = el;
    return () => {
      if (listening.current) el?.removeEventListener("touchmove", cancel.current);
      listening.current = false;
    };
  }, []);
  const active = (e: ReactPointerEvent<HTMLElement>) => e.pointerId === pointer.current && (state.current.phase === "pending" || state.current.phase === "dragging");
  const reveal = view.stage !== "idle" && Math.sign(view.offset) === view.sign;
  const motion = { drag: "none", settle: "transform 200ms cubic-bezier(0.2,0,0,1), opacity 200ms", out: "transform 180ms ease-out, opacity 180ms ease-out", collapse: "none", idle: undefined }[view.stage];
  return (
    <div
      role="presentation"
      className="relative overflow-hidden"
      style={view.stage === "out" || view.stage === "collapse" ? { height: view.stage === "out" ? view.height : 0, transition: view.stage === "collapse" ? "height 150ms ease-out" : undefined } : undefined}
    >
      {reveal && (
        <div aria-hidden className={cn("absolute inset-0 flex items-center gap-1.5 bg-destructive/10 px-4 font-medium text-destructive text-sm", view.sign < 0 ? "justify-end" : "justify-start")}>
          <XIcon className="size-4" />
          {tr("app.tabs.closeShort")}
        </div>
      )}
      <SelectItem
        ref={itemRef}
        value={id}
        className={cn(ROW, "touch-pan-y [-webkit-touch-callout:none]")}
        aria-keyshortcuts="Delete"
        style={view.stage === "idle" ? undefined : { transform: `translateX(${view.offset}px)`, opacity: opacityFor(view.offset, view.width), transition: motion }}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" || !e.isPrimary || view.stage === "out" || view.stage === "collapse") return;
          pointer.current = e.pointerId;
          const r = e.currentTarget.getBoundingClientRect();
          box.current = { width: r.width, height: r.height };
          cfg.current = getComputedStyle(e.currentTarget).direction === "rtl" ? { ...ROW_SWIPE, allow: mirror(ROW_SWIPE.allow) } : ROW_SWIPE;
          feed(e, "down");
        }}
        onPointerMove={(e) => active(e) && feed(e, "move")}
        onPointerUp={(e) => {
          if (!active(e)) return;
          feed(e, "up");
          // Done: later moves (a mouse, a pen above the screen) must not run the outcome again.
          state.current = { phase: "idle" };
          listen(false);
        }}
        onPointerCancel={(e) => {
          if (!active(e)) return;
          state.current = { phase: "idle" };
          listen(false);
          if (view.stage === "drag") settle();
        }}
        onClickCapture={(e) => {
          if (!justSwiped(swiped)) return;
          e.preventDefault();
          e.stopPropagation();
        }}
        onKeyDown={(e) => {
          if (e.key !== "Delete" && e.key !== "Backspace") return;
          e.preventDefault();
          // The highlight and the focus go to the next row (else the previous one): the focused row is about to be removed.
          const rows = [...(e.currentTarget.closest('[role="listbox"]')?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
          const at = rows.indexOf(e.currentTarget);
          const to = rows[at + 1] ?? rows[at - 1];
          onClose(id);
          // After the closed row left the list: focusing it earlier leaves the list's highlight index one too high for the next ArrowDown/ArrowUp.
          setTimeout(() => to?.isConnected && to.focus(), 0);
        }}
      >
        {children}
      </SelectItem>
    </div>
  );
}

const TRIGGER_EDGE = 16;
const TRIGGER_BOUNCE = 12;

/**
 * The switcher button takes a vertical swipe: finger up = next tab, down = previous, one step per gesture, no wrap (the end rubber-bands).
 * Horizontal does nothing and a tap opens the list (base-ui opens it on the tap's mousedown). A touch that starts in the top 16px of the page is left to the system.
 * The browser's own scroll is stopped by `touch-action: none` on the button plus a non-passive touchmove here (React's touch listeners are passive); never on touchstart, which would kill the tap.
 */
function useTriggerSwipe(order: string[], activeId: string | undefined, onSelect: (id: string) => void, swiped: RefObject<number>) {
  // GH-507: the title is moved through its style, not React state: every pointermove re-rendered the bar, and the settle needed a second render on a timer.
  const title = useRef<HTMLElement>(null);
  const shown = useRef(0);
  const place = (y: number, animate: boolean) => {
    const el = title.current;
    if (!el) return;
    shown.current = y;
    el.style.transition = animate && !reducedMotion() ? "transform 200ms ease-out" : "none";
    el.style.transform = y ? `translateY(${y}px)` : "";
  };
  const state = useRef<SwipeState>({ phase: "idle" });
  const cfg = useRef<SwipeConfig>({ ...ROW_SWIPE, axis: "y", allow: "both", commitFraction: 0.5, commitMin: 24, flickVelocity: 0.4, flickMin: 12, rubberLimit: TRIGGER_BOUNCE });
  const height = useRef(0);
  const edge = useRef(false);
  const pointer = useRef(-1);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const start = (e: TouchEvent) => void (edge.current = (e.touches[0]?.clientY ?? Infinity) < TRIGGER_EDGE);
    const move = (e: TouchEvent) => e.cancelable && !edge.current && e.preventDefault();
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    return () => (el.removeEventListener("touchstart", start), el.removeEventListener("touchmove", move));
  }, []);
  const feed = (e: ReactPointerEvent<HTMLElement>, type: "down" | "move" | "up") => {
    const before = state.current;
    const next = swipe(before, { type, p: { x: e.clientX, y: e.clientY, t: performance.now() } }, cfg.current, height.current);
    state.current = next;
    // A horizontal lock does nothing, but the touch may still end as a tap whose mousedown would open the list.
    if (next.phase === "ignored") swiped.current = performance.now();
    if (next.phase === "dragging") {
      swiped.current = performance.now();
      if (before.phase !== "dragging") e.currentTarget.setPointerCapture?.(e.pointerId);
      // The title follows the finger up to one button height (a blocked end is already rubber-banded within TRIGGER_BOUNCE).
      place(Math.max(-height.current, Math.min(height.current, next.offset)), false);
    } else if (next.phase === "committed" || next.phase === "settling") {
      swiped.current = performance.now();
      const to = next.phase === "committed" ? stepNoWrap(order, activeId, next.dir < 0 ? 1 : -1) : undefined;
      if (to && next.phase === "committed") {
        // One transition: the new title (rendered in this event's sync flush, before the next paint) enters from the finger's far side.
        place(enterFrom(shown.current, next.dir, height.current), false);
        void title.current?.offsetHeight;
        onSelect(to);
      }
      place(0, true);
    }
  };
  const props = {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      if (e.clientY < TRIGGER_EDGE) return void (state.current = { phase: "idle" });
      pointer.current = e.pointerId;
      const i = activeId === undefined ? -1 : order.indexOf(activeId);
      // Up (negative offset) goes to the next tab, down to the previous one.
      const next = i >= 0 && i < order.length - 1;
      const prev = i > 0;
      cfg.current = { ...cfg.current, allow: next && prev ? "both" : next ? "negative" : prev ? "positive" : "none" };
      height.current = e.currentTarget.getBoundingClientRect().height;
      feed(e, "down");
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => e.pointerId === pointer.current && state.current.phase !== "idle" && feed(e, "move"),
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerId !== pointer.current || state.current.phase === "idle") return;
      feed(e, "up");
      state.current = { phase: "idle" };
    },
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerId !== pointer.current || state.current.phase === "idle") return;
      state.current = { phase: "idle" };
      place(0, true);
    },
  };
  return { ref, props, title };
}

/** The pinned Focus tab: first in the strip, a count of the sessions waiting for the user (a shape and a number, not only a color). */
function FocusTab({ active, count, focusable, onSelect }: { active: boolean; count: number; focusable: boolean; onSelect: () => void }) {
  const tr = useT();
  return (
    <div
      className={cn("relative flex h-7 shrink-0 items-center rounded-md transition-colors", active ? "bg-secondary" : "hover:bg-secondary/70")}
      data-active={active || undefined}
      data-testid="focus-tab" data-part="focus-tab"
      data-tab-id={FOCUS_TAB}
    >
      <button
        role="tab"
        data-command="focus.open"
        aria-selected={active}
        tabIndex={focusable ? 0 : -1}
        aria-label={count ? tr("app.tabs.focusNeeds", { count }) : tr("app.tabs.focus")}
        className={cn("flex h-full cursor-pointer items-center gap-1.5 rounded-md px-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", active ? "text-foreground" : "text-muted-foreground")}
        onClick={onSelect}
      >
        <CrosshairIcon className="size-4 shrink-0" aria-hidden />
        <span className="leading-4">{tr("app.tabs.focus")}</span>
        {count > 0 && (
          <span className="flex items-center gap-1 rounded-full bg-warning px-1.5 text-background text-xs tabular-nums leading-4" data-testid="focus-badge" aria-hidden>
            <CircleAlertIcon className="size-3" aria-hidden />
            {count}
          </span>
        )}
      </button>
    </div>
  );
}

type TabRowsProps = { activeId?: string; onSelect: (id: string) => void; onClose: (id: string) => void };

/** The tab rows of a group chip menu (compact dropdown and chip context menu): a select item and a close item per tab (GH-277). */
function GroupTabRows({ ids, info, rows }: { ids: string[]; info: (id: string) => TabInfo; rows: TabRowsProps }) {
  const tr = useT();
  const badge = use(SideLabel);
  const sideLabel = (cwd?: string) => (cwd ? badge(cwd)?.label : undefined);
  // The focused close item is about to unmount: focus goes to the next row's close item, else the previous one's, else Close group (non-compact context menu only).
  // After the row left the list (setTimeout), as in SwitcherRow: earlier leaves the list's highlight index off by one.
  const close = (id: string, e: { currentTarget: HTMLElement }) => {
    const popup = e.currentTarget.closest<HTMLElement>('[data-testid="tab-group-menu"]');
    const all = [...(popup?.querySelectorAll<HTMLElement>("[data-menu-close]") ?? [])];
    const at = all.indexOf(e.currentTarget);
    const to = all[at + 1] ?? all[at - 1] ?? popup?.querySelector<HTMLElement>('[data-testid="tab-group-close"]');
    rows.onClose(id);
    setTimeout(() => to?.isConnected && to.focus(), 0);
  };
  return ids.map((id) => {
    const t = info(id);
    const s = status(id, t);
    const label = stateNote(t) || STATUS_LABEL[s];
    return (
      <div key={id} role="none" className="flex items-center gap-0.5">
        <Menu.Item
          className={cn(ITEM, "min-w-0 flex-1 gap-2")}
          aria-current={id === rows.activeId ? "true" : undefined}
          data-menu-tab={id}
          aria-label={t.groupSides ? [t.title, ...sideNote(t, sideLabel(t.cwd))].join(", ") : undefined}
          title={t.groupSides ? [t.title, ...sideNote(t, sideLabel(t.cwd)), t.cwd].filter(Boolean).join("\n") : undefined}
          onClick={() => rows.onSelect(id)}
          // Middle click closes the tab, like on the tab itself; the menu stays open.
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          onAuxClick={(e) => {
            if (e.button !== 1) return;
            e.preventDefault();
            rows.onClose(id);
          }}
        >
          <TabLead s={s} t={t} />
          {t.titleLoading ? <TitleSkeleton title={t.title} /> : <span className={cn("min-w-0 flex-1 truncate", id === rows.activeId && "font-medium")}>{t.title}</span>}
          {label && <span className="text-muted-foreground text-xs leading-none">{label}</span>}
        </Menu.Item>
        <Menu.Item
          aria-label={tr("app.tabs.closeTab", { title: t.title })}
          closeOnClick={false}
          data-menu-close={id}
          data-testid="tab-group-tab-close"
          className={cn(ITEM, "w-8 shrink-0 justify-center px-0 text-faint data-highlighted:text-foreground pointer-coarse:h-11 pointer-coarse:w-11")}
          onClick={(e) => close(id, e)}
        >
          <XIcon className="size-3.5" aria-hidden />
        </Menu.Item>
      </div>
    );
  });
}

/** Group header: project color, name, tab count; a collapsed group shows its most urgent tab state. */
function GroupChip({ cwd, ids, hiddenIds, info, collapsed, onToggle, onMoveTo, onCloseGroup, onCloseOthers, canCloseOthers, cleanupCount, onCleanup, move, rows, compact }: { cleanupCount?: () => number; onCleanup?: () => void; onCloseGroup: () => void; onCloseOthers?: () => void; canCloseOthers: boolean; move: { left: boolean; right: boolean; by: (by: -1 | 1) => void }; rows: TabRowsProps; compact: boolean; onMoveTo: (from: string, to: string) => void; cwd: string; ids: string[]; hiddenIds: string[]; info: (id: string) => TabInfo; collapsed: boolean; onToggle: () => void }) {
  const tr = useT();
  const first = info(ids[0]!);
  const c = avatarColor(first.groupColor ?? cwd, use(AvatarColors));
  const icon = useLabels().projects[first.groupColor ?? cwd]?.icon;
  const states = hiddenIds.map((id) => status(id, info(id)));
  const urgent = states.includes("needs_input") ? "needs_input" : states.includes("running") ? "running" : states.includes("unread") ? "unread" : undefined;
  const name = first.groupLabel ?? projectName(cwd);
  const sub = first.groupSub;
  // A merged project's key is no path (`repo:…`): its primary project's folder stands in; across Sides the per-tab badges replace the path line (the path is in each item's tooltip).
  const path = first.groupSides ? undefined : cwd.startsWith("repo:") ? (first.groupColor ?? cwd) : cwd;
  const pathId = useId();
  const shown = collapsed || compact;
  const [open, setOpen] = useState(false);
  // Compact chip: its context menu is open (the hover menu stays closed meanwhile).
  const [ctxOpen, setCtxOpen] = useState(false);
  const keyOpenedAt = useRef(-Infinity);
  const coarse = useTouchPrimary();
  const props = {
    "aria-describedby": pathId,
    "aria-label": `${tr("app.tabs.groupLabel", { name: `${name}${sub ? ` (${sub})` : ""}`, count: ids.length })}${urgent ? `, ${STATUS_LABEL[urgent]}` : ""}`,
    "data-group-chip": cwd,
    "data-testid": "tab-group-chip",
    className: "flex h-6 max-w-40 shrink-0 cursor-pointer items-center gap-1 rounded-md bg-[color-mix(in_oklab,var(--av)_18%,var(--background))] px-1.5 font-medium text-foreground text-xs shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--av)_60%,transparent)] outline-none focus-visible:ring-2 focus-visible:ring-ring",
    style: { "--av": `var(--avatar-${c})` } as CSSProperties,
    draggable: !coarse,
    // Middle click closes the group; its mousedown would start autoscroll (and must not open the compact menu).
    onMouseDown: (e: ReactMouseEvent) => e.button === 1 && e.preventDefault(),
    onAuxClick: (e: ReactMouseEvent) => {
      if (e.button !== 1) return;
      e.preventDefault();
      onCloseGroup();
    },
    onDragStart: (e: DragEvent) => {
      setOpen(false);
      e.dataTransfer.setData(GROUP_DRAG_TYPE, cwd);
      e.dataTransfer.effectAllowed = "move";
    },
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(GROUP_DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    },
    onDrop: (e: DragEvent) => {
      const from = e.dataTransfer.getData(GROUP_DRAG_TYPE);
      if (!from) return;
      e.preventDefault();
      onMoveTo(from, cwd);
    },
  };
  const body = (
    <>
      {icon ? <span className="contents" data-icon="project"><LabelIcon icon={icon} className="size-4 text-[12px]" /></span> : <ChevronDownIcon className={cn("size-3 shrink-0 transition-transform", shown && "-rotate-90")} aria-hidden />}
      <span className="min-w-0 truncate">{name}</span>
      <span className="tabular-nums" aria-hidden>{ids.length}</span>
      {shown && urgent === "running" && <LoaderCircleIcon className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" data-icon="running" aria-hidden />}
      {shown && urgent === "needs_input" && <CircleAlertIcon className="size-3.5 shrink-0" data-icon="needs_input" aria-hidden />}
      {shown && urgent === "unread" && <span data-dot="unread" className="size-1.5 shrink-0 rounded-full bg-info" aria-hidden />}
    </>
  );
  if (compact) {
    // Compact: a menu button (click, Enter, Space, ArrowDown; hover, at once). A path tooltip would fight the hover menu, so the menu header carries name and path.
    // The menu lists the tabs only; the group actions are in the chip's context menu (GH-431). The chip strip shows from md up only (`hidden md:flex`; below md the switcher shows), so there is no phone variant.
    const menu = (
      // Not modal: a modal menu opened by the press puts a backdrop over the other chips, and a chip drag could not drop. A drag start closes the menu.
      <Menu.Root modal={false} open={open && !ctxOpen} onOpenChange={(o) => !ctxOpen && setOpen(o)}>
        <Menu.Trigger {...props} openOnHover delay={CHIP_HOVER_DELAY_MS} onKeyDown={(e) => openContextMenuFromKey(e, e.currentTarget) && (keyOpenedAt.current = performance.now())}>
          {body}
        </Menu.Trigger>
        <span id={pathId} hidden>{path ?? name}</span>
        <Menu.Portal>
          <Menu.Positioner align="start" sideOffset={4} className="z-50">
            <Menu.Popup className={CHIP_POPUP} data-testid="tab-group-menu">
              <div className="flex flex-col px-2 py-1 text-xs" aria-hidden>
                <span className="font-medium">{sub ?? name}</span>
                {path && <span className="truncate text-muted-foreground">{path}</span>}
              </div>
              <GroupTabRows ids={ids} info={info} rows={rows} />
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    );
    return (
      <ContextMenu.Root onOpenChange={(o) => { setCtxOpen(o); if (o) setOpen(false); }}>
        <ContextMenu.Trigger className="contents" onContextMenu={(e) => swallowKeyFollowup(e, keyOpenedAt)}>
          {menu}
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Positioner className="z-50">
            <ContextMenu.Popup className={cn(POPUP, "max-w-80")} data-testid="tab-group-context-menu">
              <GroupMoveItems X={ContextMenu.Item} move={move} />
              <ContextMenu.Separator className="-mx-1 my-1 h-px bg-border" />
              <GroupActionItems X={ContextMenu.Item} cleanupCount={cleanupCount} onCleanup={onCleanup} onCloseOthers={onCloseOthers} canCloseOthers={canCloseOthers} onCloseGroup={onCloseGroup} />
            </ContextMenu.Popup>
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    );
  }
  return (
    // Right click (long press on touch): the menu the compact chip has, for a chip whose click collapses.
    <ContextMenu.Root>
      <ContextMenu.Trigger className="contents" onContextMenu={(e) => swallowKeyFollowup(e, keyOpenedAt)}>
        <Tooltip>
          <TooltipTrigger aria-expanded={!collapsed} {...props} onClick={onToggle} onKeyDown={(e) => openContextMenuFromKey(e, e.currentTarget) && (keyOpenedAt.current = performance.now())}>
            {body}
          </TooltipTrigger>
          <span id={pathId} hidden>{path ?? name}</span>
          <TooltipContent className="flex-col items-start gap-0.5">
            <span className="font-medium">{sub ?? name}</span>
            {path && <span className="break-all opacity-80">{path}</span>}
          </TooltipContent>
        </Tooltip>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="z-50">
          <ContextMenu.Popup className={cn(POPUP, "max-w-80")} data-testid="tab-group-menu">
            <ContextMenu.Item className={ITEM} onClick={onToggle}>
              {collapsed ? tr("app.tabs.expandGroup") : tr("app.tabs.collapseGroup")}
            </ContextMenu.Item>
            <GroupMoveItems X={ContextMenu.Item} move={move} />
            <ContextMenu.Separator className="-mx-1 my-1 h-px bg-border" />
            <GroupTabRows ids={ids} info={info} rows={rows} />
            <ContextMenu.Separator className="-mx-1 my-1 h-px bg-border" />
            <GroupActionItems X={ContextMenu.Item} cleanupCount={cleanupCount} onCleanup={onCleanup} onCloseOthers={onCloseOthers} canCloseOthers={canCloseOthers} onCloseGroup={onCloseGroup} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

// A tab re-renders only when what it shows changes (info by value), not for App's new closures and info objects on every render.
const MemoTab = memo(Tab, (a, b) =>
  (Object.keys(b) as (keyof typeof b)[]).every((k) => (k === "t" ? (Object.keys(b.t) as (keyof TabInfo)[]).every((f) => a.t[f] === b.t[f]) : a[k] === b[k])),
);
function StableTab(props: ComponentProps<typeof Tab>) {
  return <MemoTab {...useStableProps(props)} />;
}

function Tab({
  id,
  t,
  active,
  focusable,
  first,
  last,
  pinned,
  moveFirst,
  moveLast,
  onSelect,
  onClose,
  onMove,
  onDragTab,
  cleanup,
  onCleanup,
  onMenuMove,
  onMenuClose,
  canOthers,
  canRight,
  canAll,
  canReopen,
  canSplit,
  splitDir,
  splitN,
  splitHidden,
  onCommand,
  renaming,
  menuRename,
  onAction,
  onRenamed,
}: {
  id: string;
  t: TabInfo;
  active: boolean;
  focusable: boolean;
  first: boolean;
  last: boolean;
  /** Pinned: icon only, no close button. */
  pinned: boolean;
  /** No move left / right: at the end of the group or of the pinned block. */
  moveFirst: boolean;
  moveLast: boolean;
  onSelect: (id: string, click?: boolean) => void;
  onClose: (id: string) => void;
  onMove: (from: string, to: string) => void;
  /** Clean up tabs submenu (GH-378): read when the menu renders; absent: no submenu. */
  cleanup?: () => CleanupMenu;
  onCleanup?: (rule: CleanupRule) => void;
  onMenuMove: (by: -1 | 1) => void;
  onMenuClose: () => void;
  canOthers: boolean;
  canRight: boolean;
  canAll: boolean;
  canReopen: boolean;
  canSplit?: boolean;
  /** This tab is the non-active split's: row = side by side, col = stacked. */
  splitDir?: "row" | "col";
  splitN?: number;
  splitHidden?: boolean;
  /** The menu's commands beyond Move and Close tab; absent: those items are not shown. */
  onCommand?: (c: TabCommand) => void;
  renaming: boolean;
  menuRename: boolean;
  onAction: (a: SessionAction) => void;
  onRenamed: (title: string | undefined) => void;
  onDragTab?: (id?: string) => void;
}) {
  const tr = useT();
  const openExt = useOpenExternal();
  const s = status(id, t);
  const session = id !== NEW_TAB && !t.kind;
  const dragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };
  useEffect(() => () => void (dragged === id && (dragged = undefined)), [id]);
  const button = useRef<HTMLButtonElement>(null);
  const keyOpenedAt = useRef(-Infinity);
  const coarse = useTouchPrimary();
  // A pinned tab is its icon; the title editor needs the room.
  const narrow = pinned && !renaming;
  const sideLabel = use(SideLabel)(t.cwd ?? "")?.label;
  const popup = useRef<HTMLDivElement>(null);
  // Dismissed (Escape, outside click): back to this tab; the trigger div is not focusable. Move and Close tab already focused a tab (refocus),
  // Rename and Delete… focused the title editor or the dialog: leave those. A closed tab has no button: nothing to do.
  // Quick compact: the shown prompt box (GH-1071).
  const { pick, finalFocus } = usePicked(onAction, () => {
    const a = document.activeElement;
    return (!a || a === document.body || !!popup.current?.contains(a)) && (button.current ?? false);
  });
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        className={cn(
          "group relative flex h-7 items-center rounded-md transition-colors",
          narrow ? (t.groupSides ? "min-w-9 max-w-28 shrink-0" : "w-9 min-w-9 max-w-9 shrink-0") : "w-56 min-w-24 max-w-56 shrink",
          // OpenCode separator: 1.5×12px bar 3.75px left of each tab, hidden at the first tab and beside the active or hovered one.
          "before:-left-[3.75px] before:absolute before:top-2 before:h-3 before:w-[1.5px] before:rounded-full before:bg-tab-separator data-first:before:hidden hover:before:hidden data-active:before:hidden [:hover+&]:before:hidden [[data-active]+&]:before:hidden",
          active ? "bg-secondary" : "hover:bg-secondary/70",
        )}
        data-active={active || undefined}
        data-pinned={pinned || undefined}
        data-first={first || undefined}
        draggable={!renaming && !coarse}
        onDragEnd={() => ((dragged = undefined), onDragTab?.(undefined))}
        onDragStart={(e) => {
          dragged = id;
          e.dataTransfer.setData(DRAG_TYPE, id);
          e.dataTransfer.effectAllowed = "move";
          onDragTab?.(id);
        }}
        onDragOver={dragOver}
        onDrop={(e) => {
          const from = e.dataTransfer.getData(DRAG_TYPE);
          if (!from) return;
          e.preventDefault();
          onMove(from, id);
        }}
        // Middle click closes; its mousedown would start autoscroll.
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onAuxClick={(e) => e.button === 1 && onClose(id)}
        onContextMenu={(e) => swallowKeyFollowup(e, keyOpenedAt)}
        data-testid="tab" data-part="tab"
        data-tab-id={id}
        data-state={s}
        title={[STATUS_LABEL[s] ? tr("app.tabs.withStatus", { title: t.title, status: STATUS_LABEL[s] }) : t.title, ...sideNote(t, sideLabel), t.worktree, t.path ?? t.cwd].filter(Boolean).join("\n")}
      >
        {renaming ? (
          <div className="flex h-full min-w-0 flex-1 items-center gap-1.5 pr-1 pl-1.5">
            <TabLead s={s} t={t} />
            <RenameInput title={t.title} onDone={onRenamed} fromMenu={menuRename} />
          </div>
        ) : (
          <button
            ref={button}
            role="tab"
            aria-selected={active}
            tabIndex={focusable ? 0 : -1}
            aria-label={pinned || splitDir || STATUS_LABEL[s] || sideNote(t, sideLabel).length ? [t.title, ...sideNote(t, sideLabel), pinned && tr("app.tabs.pinned"), splitDir && !splitHidden && tr("app.tabs.splitShown", { n: splitN ?? 2 }), STATUS_LABEL[s]].filter(Boolean).join(", ") + (splitHidden ? tr("app.tabs.hiddenNoRoom") : "") : undefined}
            className={cn(
              "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              pinned ? "justify-center px-0" : "pr-7 pl-1.5",
              active ? "text-foreground" : "text-muted-foreground",
            )}
            onClick={(e) => onSelect(id, e.detail > 0)}
            onKeyDown={(e) => openContextMenuFromKey(e, e.currentTarget) && (keyOpenedAt.current = performance.now())}
            // OpenCode: double click on the title renames.
            onDoubleClick={() => session && t.transcript !== false && onAction("rename-inline")}
          >
            <TabLead s={s} t={t} />
            {splitDir && !pinned && (splitDir === "row" ? <Columns2Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" data-testid="tab-split-mark" /> : <Rows2Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" data-testid="tab-split-mark" />)}
            {!pinned && (t.titleLoading ? <TitleSkeleton title={t.title} /> : <span className="truncate leading-4">{t.title}</span>)}
          </button>
        )}
        {!renaming && !pinned && (
          <button
            aria-label={tr("app.tabs.closeTab", { title: t.title })}
            // Out of the Tab order (roving tabindex); Delete on the tab closes it.
            tabIndex={-1}
            className={cn(
              "absolute top-0.5 right-0.5 grid size-6 cursor-pointer place-items-center rounded-sm text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset group-hover:opacity-100",
              active ? "opacity-100" : "opacity-0",
            )}
            onClick={() => onClose(id)}
            data-testid="tab-close"
          >
            <XIcon className="size-3.5" />
          </button>
        )}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="z-50">
          <ContextMenu.Popup ref={popup} finalFocus={finalFocus} className={POPUP}>
            {tabMenuSections({ session: id !== NEW_TAB, pane: t.kind ? { label: kindLabel(t.kind), item: t.kind === "file" || t.kind === "artifact" ? t.kind : undefined, standalone: t.standalone } : undefined, pinned: session || t.kind ? pinned : undefined, first: moveFirst, last: moveLast, canOthers, canRight, canAll, canReopen, hasCwd: !!t.cwd, dock: canSplit !== undefined, split: canSplit === undefined ? undefined : { can: canSplit, whole: t.kind === "graph" }, external: openExt && t.kind === "file" && t.cwd && openExt.canOpen(t.cwd) ? externalEntries({ isDir: false, editors: openExt.editors, local: !t.cwd || openExt.isLocal(t.cwd) }) : undefined })
              // Without onCommand: Move and Close tab only.
              .map((sec) => sec.filter((x) => onCommand || x.id === "close" || x.id.startsWith("move")))
              .filter((sec) => sec.length)
              .map((sec, i) => (
                <Fragment key={sec[0]!.id}>
                  {i > 0 && <ContextMenu.Separator className="-mx-1 my-1 h-px bg-border" />}
                  {sec.map((x) => (
                    <ContextMenu.Item
                      key={x.id}
                      className={x.id === "splitNote" ? cn(ITEM, "text-muted-foreground text-xs") : ITEM}
                      disabled={x.disabled}
                      data-testid={x.testId}
                      title={x.title}
                      onClick={() => (x.id === "moveLeft" ? onMenuMove(-1) : x.id === "moveRight" ? onMenuMove(1) : x.id === "close" ? onMenuClose() : x.id === "splitNote" ? undefined : onCommand?.(x.id))}
                    >
                      {x.label}
                    </ContextMenu.Item>
                  ))}
                  {sec[0]!.id === "close" && cleanup && onCleanup && (
                    <ContextMenu.SubmenuRoot>
                      <ContextMenu.SubmenuTrigger className={ITEM} data-testid="tab-menu-cleanup">
                        <span className="flex-1">{tr("app.tabs.cleanupTabs")}</span>
                        <ChevronRightIcon className="ml-4 size-3.5" aria-hidden />
                      </ContextMenu.SubmenuTrigger>
                      <ContextMenu.Portal>
                        <ContextMenu.Positioner className="z-50">
                          <ContextMenu.Popup className={POPUP} data-testid="tab-cleanup-menu">
                            <CleanupItems menu={cleanup} onRun={onCleanup} />
                          </ContextMenu.Popup>
                        </ContextMenu.Positioner>
                      </ContextMenu.Portal>
                    </ContextMenu.SubmenuRoot>
                  )}
                </Fragment>
              ))}
            {session && (
              <>
                <ContextMenu.Separator className="-mx-1 my-1 h-px bg-border" />
                <Items
                  kind="context"
                  target={{ title: t.title, archived: !!t.archived, busy: t.state === "running" || t.state === "needs_input", transcript: t.transcript !== false, compactGate: t.compactGate }}
                  onAction={pick}
                />
              </>
            )}
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

/** The look of an icon button; `aria-disabled` keeps it focusable and its tooltip readable. */
export const ICON_BUTTON =
  "grid size-7 shrink-0 cursor-pointer place-items-center max-md:size-11 pointer-coarse:size-11 rounded-md text-faint outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-secondary aria-pressed:text-foreground aria-pressed:shadow-[inset_0_-2px_0_var(--foreground)] aria-expanded:bg-secondary aria-expanded:text-foreground aria-expanded:shadow-[inset_0_-2px_0_var(--foreground)] [&_svg]:size-4 aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-faint";

/** Quiet pressed state of the aria-pressed toggles (sidebar, titlebar terminal, side panel header terminal; not the aria-expanded side panel toggle): no fill, no shadow, faint icon; hover shows the accent. */
export const QUIET_PRESSED =
  "aria-pressed:bg-transparent aria-pressed:text-faint aria-pressed:shadow-none aria-pressed:hover:bg-accent aria-pressed:hover:text-foreground";

export function IconButton({
  label,
  title,
  onClick,
  children,
  className,
  testId,
  command,
  pressed,
  expanded,
  controls,
  disabled,
  onWarm,
  ref,
}: {
  label: string;
  /** Pointer enter or focus: the action behind the button may start preparing. */
  onWarm?: () => void;
  /** The tooltip; defaults to `label`. */
  title?: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
  className?: string;
  testId?: string;
  /** The app command (shortcuts registry id) the button runs: the guided tour spotlights it by this. */
  command?: string;
  pressed?: boolean;
  expanded?: boolean;
  controls?: string;
  /** Looks and acts disabled but stays focusable (`aria-disabled`); put the reason in `label`. */
  disabled?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      aria-label={label}
      title={title ?? label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-controls={controls}
      aria-disabled={disabled || undefined}
      className={cn(ICON_BUTTON, className)}
      onClick={disabled ? undefined : onClick}
      onPointerEnter={onWarm}
      onFocus={onWarm}
      data-testid={testId}
      data-command={command}
    >
      {children}
    </button>
  );
}
