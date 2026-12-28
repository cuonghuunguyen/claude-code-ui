<script lang="ts">
  // Titlebar tabs (OpenCode titlebar-tab-strip): avatar + title + close; middle click closes, drag reorders, overflow scrolls.
  // Reorder without drag (WCAG 2.5.7): Alt+Shift+Arrow or Ctrl+Shift+PageUp/PageDown on a focused tab, or the tab context menu.
  // Tabs form groups by project or by worktree (Settings > Layout > Tabs) behind a chip (project icon in place of the chevron when set, name, count; click collapses; Alt+Shift+Left/Right on the chip moves the group); None or a single group: no chip. Compact tabs: every group is its chip (also one) and the chip opens a menu of its tabs.
  // Below md the strip collapses into a switcher (a Select showing the active tab).
  // Pinned tabs: icon only, first in their group. Tab context menu: Close others / to the right / all, Reopen closed tab, Copy session ID / cwd path, Reveal in sidebar, Clean up tabs submenu; Shift+F10 or the ContextMenu key opens it.
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import CalendarClockIcon from "@lucide/svelte/icons/calendar-clock";
  import CrosshairIcon from "@lucide/svelte/icons/crosshair";
  import PanelLeftIcon from "@lucide/svelte/icons/panel-left";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { untrack } from "svelte";
  import { cn } from "@web/lib/utils";
  import { ringLocate } from "@web/locate.ts";
  import { count, offer } from "@web/recommendations.ts";
  import type { SessionAction } from "@web/session-action.ts";
  import type { CleanupMenu, CleanupRule } from "@web/tab-cleanup.ts";
  import type { TabCommand } from "@web/tab-menu.ts";
  import { FOCUS_TAB, isAppPage, NEW_TAB, SCHEDULED_TAB, closeMany, closeTab, closeTargets, groupTabs, loadCollapsed, projectName, saveCollapsed } from "@web/tabs.ts";
  import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
  import { TitleSkeleton } from "@/components/ui/skeleton";
  import { TooltipProvider } from "@/components/ui/tooltip";
  import { SideLabel } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { shakeToLocate } from "@/lib/runes/locate.svelte";
  import { phone as phoneRune } from "@/lib/runes/narrow.svelte";
  import FocusTab from "./tabs-bar-focus-tab.svelte";
  import ScheduledTab from "./tabs-bar-scheduled-tab.svelte";
  import GroupChip from "./tabs-bar-group-chip.svelte";
  import IconButton from "./tabs-bar-icon-button.svelte";
  import PhoneClose from "./tabs-bar-phone-close.svelte";
  import SwipeRow from "./tabs-bar-swipe-row.svelte";
  import TabIcon from "./tabs-bar-tab-icon.svelte";
  import Tab from "./tabs-bar-tab.svelte";
  import { createTriggerSwipe } from "./tabs-bar-trigger-swipe";
  import { GHOST, NO_PINS, QUIET_PRESSED, ROW, STATUS_LABEL, TAB_DRAG_TYPE, justSwiped, rowStatusText, srStatus, status, type TabInfo } from "./tabs-bar";

  interface Props {
    /** GH-402: a strip tab starts (id) or ends (undefined) a drag; App shows what the tab can be dropped on. */
    /** `end`: the dragend event that ended the drag (the drag-out of the window opens a Popup window). */
    onDragTab?: (id?: string, end?: DragEvent) => void;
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


  let { tabs: given, activeId, info, onSelect, onClose, onSwipeClose, onMove, onMoveGroup, onMoveGroupTo, onCloseGroup, onCloseOtherGroups, onTabCommand, cleanupMenu, onCleanup, canReopen, pinned, canSplit, splitShown, onNew, home, onHome, renaming, renamingFromMenu, onAction, onRenamed, grouping = "project", focus, compact = false, onDragTab, drop }: Props = $props();

  // The states only the session header showed: error and closed, noted in the switcher below md where the header row is gone.
  const stateNote = (x: TabInfo) => (x.state === "error" ? t("app.tabs.state.error") : x.state === "closed" ? t("app.tabs.state.closed") : "");
  const keyOf = (id: string) => {
    const x = info(id);
    return x.group ?? x.cwd ?? "";
  };
  const pins = $derived(pinned ?? NO_PINS);
  const groups = $derived([...groupTabs(given, keyOf)].map(([k, ids]): [string, string[]] => [k, [...ids.filter((x) => pins.has(x)), ...ids.filter((x) => !pins.has(x))]]));
  const tabs = $derived(groups.flatMap(([, ids]) => ids));
  const named = $derived(groups.filter(([k]) => k).length);
  const chips = $derived(named > 1 || (compact && named > 0));
  // Collapsed groups are kept per grouping mode; a mode change loads that mode's set.
  const store = $derived(grouping === "worktree" ? "worktree" : "project");
  let col = $state.raw(untrack(() => ({ mode: store, set: loadCollapsed(store) })));
  $effect.pre(() => {
    if (col.mode !== store) col = { mode: store, set: loadCollapsed(store) };
  });
  const stored = $derived(col.mode === store ? col.set : loadCollapsed(store));
  // Compact: every group counts as collapsed; the stored set is left alone, so turning compact off brings back the user's own.
  // Keyed on the group keys: a new Set on every change would re-run the reveal effect (observer, scrollIntoView).
  const compactKeys = $derived(compact ? JSON.stringify(groups.map(([k]) => k).filter(Boolean)) : "");
  const collapsed = $derived(compact ? new Set<string>(JSON.parse(compactKeys || "[]")) : stored);
  const commit = (n: Set<string>) => {
    col = { mode: store, set: n };
    saveCollapsed(n, store);
  };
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
  // No other tab is visible: the active tab stays shown inside its collapsed group.
  const keepActive = $derived(chips && !!activeId && (compact || !tabs.some((id) => !collapsed.has(keyOf(id)))));
  const hidden = (id: string) => chips && collapsed.has(keyOf(id)) && !(keepActive && id === activeId);
  const visible = $derived(tabs.filter((id) => !hidden(id)));
  // A tab that becomes active (sidebar, next/previous tab, URL hash) inside a collapsed group expands it, like Chrome.
  const activeKey = $derived(activeId && tabs.includes(activeId) ? keyOf(activeId) : undefined);
  const activeHidden = $derived(!!activeId && tabs.includes(activeId) && !keepActive && hidden(activeId));
  $effect(() => {
    void activeId;
    if (!activeHidden || !activeKey) return;
    untrack(() => {
      const n = new Set(stored);
      n.delete(activeKey);
      commit(n);
    });
  });

  let strip = $state<HTMLDivElement | null>(null);
  let wrap = $state<HTMLDivElement | null>(null);
  let switcher = $state<HTMLDivElement | null>(null);
  let newButton = $state<HTMLButtonElement | null>(null);
  $effect(() => {
    const n = wrap;
    if (!n) return;
    // A strip tab's drag is the tabs' own (reorder); everything else asks `accept`.
    const mine = (e: globalThis.DragEvent) => !!drop && !e.dataTransfer?.types.includes(TAB_DRAG_TYPE) && drop.accept(e);
    const over = (e: globalThis.DragEvent) => {
      if (!mine(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "move";
      if (!drop!.over) drop!.onOver();
    };
    const leave = (e: globalThis.DragEvent) => drop && !n.contains(e.relatedTarget as Node | null) && drop.onLeave();
    const drp = (e: globalThis.DragEvent) => {
      if (!mine(e)) return;
      e.preventDefault();
      drop!.onDrop(e);
    };
    n.addEventListener("dragover", over);
    n.addEventListener("dragleave", leave);
    n.addEventListener("drop", drp);
    return () => {
      n.removeEventListener("dragover", over);
      n.removeEventListener("dragleave", leave);
      n.removeEventListener("drop", drp);
    };
  });
  // Tab to focus once the parent applied a keyboard close or move; none left → the New session button.
  let refocus: { id?: string; group?: string } | undefined;
  $effect(() => {
    void tabs;
    const r = refocus;
    refocus = undefined;
    if (!r) return;
    if (r.group) return strip?.querySelector<HTMLElement>(`[data-group-chip="${CSS.escape(r.group)}"]`)?.focus();
    ((r.id ? strip?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(r.id)}"] [role="tab"]`) : undefined) ?? newButton)?.focus();
  });
  const closeKeepFocus = (id: string) => {
    refocus = { id: closeTab(tabs, id, activeId ?? id).active };
    onClose(id);
  };
  const closeGroup = (key: string) => {
    // Pinned tabs stay.
    const ids = groups.find(([k]) => k === key)?.[1].filter((x) => !pins.has(x));
    if (!ids?.length) return;
    // One tab closes at once (no dialog): focus the tab that takes over.
    if (ids.length === 1) refocus = { id: closeMany(tabs, ids, activeId ?? ids[0]).active };
    onCloseGroup?.(key, ids);
  };
  const tabCommand = (id: string, c: TabCommand) => {
    // Bulk closes: focus goes to the tab that takes over.
    const kind = c === "closeOthers" ? "others" : c === "closeRight" ? "right" : c === "closeAll" ? "all" : undefined;
    // Close others keeps the clicked tab (the owner shows it): focus it, not a pinned neighbour.
    if (kind) refocus = { id: kind === "others" ? id : closeMany(tabs, closeTargets(tabs, pins, id, kind), activeId ?? id).active };
    onTabCommand?.(id, c);
  };
  // A cleanup never closes the active tab: focus stays there (the clicked tab may be gone).
  const cleanUp = (rule: CleanupRule, scope?: string[]) => {
    if (activeId && !isAppPage(activeId)) refocus = { id: activeId };
    onCleanup?.(rule, scope);
  };
  const moveBy = (id: string, by: -1 | 1) => {
    const to = tabs[tabs.indexOf(id) + by];
    if (!to || keyOf(to) !== keyOf(id) || pins.has(to) !== pins.has(id)) return;
    refocus = { id };
    onMove(id, to);
  };
  // The count, not the array: `tabs` is a new array on every render with equal props, and the effect below must not re-run for that.
  const tabCount = $derived(tabs.length);
  // Same for the collapsed set (a new Set whenever its derived is re-evaluated): its content as a string.
  const collapsedSig = $derived([...collapsed].join("\n"));
  const activeTab = $derived(activeId);
  $effect(() => {
    void activeTab;
    void tabCount;
    void collapsedSig;
    const el = strip;
    const reveal = () => el?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    // The strip narrows on a window resize or sidebar toggle: keep the active tab in view. The observer's first callback (after layout,
    // before paint) is the reveal for this change: a direct call here forced a synchronous layout of the page inside the commit.
    if (!el || typeof ResizeObserver === "undefined") return reveal();
    const ro = new ResizeObserver(reveal);
    ro.observe(el);
    return () => ro.disconnect();
  });
  // Shake to locate. Compact tabs: the active tab's group chip rings instead.
  shakeToLocate(() => {
    if (!activeId || activeId === NEW_TAB) return;
    const chip = compact && chips ? strip?.querySelector<HTMLElement>(`[data-group-chip="${CSS.escape(keyOf(activeId))}"]`) : null;
    ringLocate(chip ?? strip?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(activeId)}"]`));
  });
  // When the last swipe on a switcher row ended: the click that follows it must not select the row (the select commits a selection on click).
  const swiped = { at: -Infinity };
  // The pinned pages: Focus, and Scheduled while it is shown.
  const pages = $derived([...(focus ? [FOCUS_TAB] : []), ...(activeId === SCHEDULED_TAB ? [SCHEDULED_TAB] : [])]);
  // Vertical swipe on the switcher button: previous / next tab in the list's order (Focus first), no wrap.
  const order = $derived([...pages, ...given]);
  const trigger = createTriggerSwipe({ order: () => order, activeId: () => activeId, onSelect: (id) => onSelect(id), swiped });
  const showSwitcher = $derived(given.length > 0 || pages.length > 0);
  $effect(() => {
    if (!showSwitcher) return;
    const el = switcher?.querySelector<HTMLElement>('[data-testid="tab-switcher"]');
    return el ? trigger.attach(el) : undefined;
  });
  // Picking the neighbour of the active tab from the phone switcher three times suggests the swipe.
  const phone = phoneRune();
  const tipSwipe = (v: string) => {
    const a = activeId ? order.indexOf(activeId) : -1;
    const b = order.indexOf(v);
    if (phone.current && a >= 0 && b >= 0 && Math.abs(a - b) === 1) offer("phoneSwipe", { phone: phone.current, n: count("adjacentPick") });
  };
  const active = $derived(activeId && !isAppPage(activeId) ? info(activeId) : undefined);
  const sideOf = SideLabel.get();
  // Below sm the session header row is gone: the switcher says where the session is, "<project or project · branch> · <side>".
  const place = (x: TabInfo) => [x.worktree ?? (x.cwd ? projectName(x.cwd) : ""), x.cwd ? sideOf(x.cwd)?.label : ""].filter(Boolean).join(" · ");
  // Only one tab is in the Tab order; arrows, Home and End move between tabs (WAI-ARIA tabs, automatic activation). Delete closes.
  const focusable = $derived(isAppPage(activeId) ? undefined : activeId && visible.includes(activeId) ? activeId : visible[0]);
  // The arrow keys also reach the pinned Focus tab, which comes first.
  const ring = $derived([...pages, ...visible]);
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
      refocus = { group: chip };
      return onMoveGroup(chip, by);
    }
    const id = target.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId;
    const at = id ? ring.indexOf(id) : -1;
    if (at < 0 || target.getAttribute("role") !== "tab") return;
    // A page is pinned: it neither closes nor moves.
    if (isAppPage(id) && (e.key === "Delete" || e.altKey || e.ctrlKey)) return;
    if (e.key === "Delete") return closeKeepFocus(id!);
    const by = e.altKey && e.shiftKey ? { ArrowLeft: -1, ArrowRight: 1 }[e.key] : e.ctrlKey && e.shiftKey ? { PageUp: -1, PageDown: 1 }[e.key] : undefined;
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
    strip?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(next)}"] [role="tab"]`)?.focus();
  };

  // The switcher's selected value follows the active tab; a swipe-cancelled pick is put back.
  let selected = $state("");
  $effect.pre(() => {
    selected = activeId ?? "";
  });
  let selectOpen = $state(false);
</script>

<!-- Below md: 44px hit areas, 8px apart (touch-target-size, touch-spacing). -->
<div
  bind:this={wrap}
  class={cn("flex min-w-0 flex-1 items-center gap-1.5 max-md:gap-2", drop?.active && "rounded-md -outline-offset-2", drop?.active && (drop.over ? "bg-primary/5 outline-2 outline-primary" : "outline-1 outline-primary/40 outline-dashed"))}
  data-testid="tab-strip-area"
  data-drop-target={drop?.active && drop.over ? "" : undefined}
>
  {#if onHome}
    <IconButton class={`w-9! max-md:hidden ${QUIET_PRESSED}`} label={t("app.tabs.toggleSidebar")} onClick={onHome} pressed={home} testId="tab-home" command="sidebar.toggle">
      <PanelLeftIcon />
    </IconButton>
  {/if}
  <!-- A vertical wheel scrolls the strip sideways, like a browser tab strip. -->
  <!-- svelte-ignore a11y_interactive_supports_focus (roving tabindex lives on the tabs) -->
  <div
    bind:this={strip}
    role="tablist"
    aria-label={t("app.tabs.openSessions")}
    class="hidden min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] md:flex [&::-webkit-scrollbar]:hidden"
    data-testid="tab-strip"
    onwheel={(e) => !e.deltaX && (e.currentTarget.scrollLeft += e.deltaY)}
    onkeydown={onKeyDown}
  >
    <!-- One provider for the chips: same (default) delay as the message action tooltips; moving to a neighbouring chip opens at once. -->
    <TooltipProvider>
      {#if focus}<FocusTab active={activeId === FOCUS_TAB} count={focus.count} focusable={activeId === FOCUS_TAB || (!focusable && activeId !== SCHEDULED_TAB)} onSelect={() => onSelect(FOCUS_TAB)} />{/if}
      {#if activeId === SCHEDULED_TAB}<ScheduledTab onSelect={() => onSelect(SCHEDULED_TAB)} />{/if}
      {#each groups as [cwd, ids] (cwd)}
        <!-- `contents`: groups are no boxes, tabs shrink in the strip as before. The chip is a button inside the tablist (a11y trade-off, no group role). -->
        <div role="none" class="contents" data-testid="tab-group">
          {#if chips && cwd}
            {@const at = groups.findIndex(([k]) => k === cwd)}
            <GroupChip
              {cwd}
              {ids}
              hiddenIds={ids.filter(hidden)}
              {info}
              collapsed={collapsed.has(cwd)}
              onToggle={() => toggle(cwd)}
              onMoveTo={onMoveGroupTo}
              onCloseGroup={() => closeGroup(cwd)}
              onCloseOthers={onCloseOtherGroups && (() => onCloseOtherGroups(cwd))}
              canCloseOthers={groups.some(([k, g]) => k !== cwd && g.some((x) => !pins.has(x)))}
              cleanupCount={cleanupMenu && onCleanup ? () => cleanupMenu(ids).items.find((i) => i.rule === "idle")!.count : undefined}
              onCleanup={cleanupMenu && onCleanup ? () => cleanUp("idle", ids) : undefined}
              move={{ left: at > 0, right: at < groups.length - 1, by: (by) => ((refocus = { group: cwd }), onMoveGroup(cwd, by)) }}
              {compact}
              rows={{ activeId, onSelect, onClose: (id) => (ids.length === 1 ? closeKeepFocus(id) : onClose(id)) }}
            />
          {/if}
          {#each ids.filter((id) => !hidden(id)) as id (id)}
            {@const i = tabs.indexOf(id)}
            <Tab
              {id}
              t={info(id)}
              active={id === activeId}
              focusable={id === focusable}
              first={keyOf(tabs[i - 1] ?? NEW_TAB) !== keyOf(id) || i === 0}
              last={keyOf(tabs[i + 1] ?? NEW_TAB) !== keyOf(id) || i === tabs.length - 1}
              {onSelect}
              {onClose}
              {onMove}
              {onDragTab}
              cleanup={cleanupMenu && onCleanup ? () => cleanupMenu() : undefined}
              onCleanup={cleanupMenu && onCleanup ? cleanUp : undefined}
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
          {/each}
        </div>
      {/each}
    </TooltipProvider>
  </div>
  {#if showSwitcher}
    <div bind:this={switcher} class="flex h-7 min-w-0 flex-1 max-md:h-11 md:hidden">
      <!-- Only a picked row (tap, click, Enter/Space) switches tabs. A pick right after a swipe is undone; a value the select changes by itself (rows changing under the active tab) is no pick. -->
      <Select
        repick
        bind:value={selected}
        bind:open={selectOpen}
        onValueChange={(v) => {
          selected = activeId ?? "";
          if (justSwiped(swiped) || !v) return;
          tipSwipe(v);
          onSelect(v);
        }}
        onOpenChange={(o) => justSwiped(swiped) && (selectOpen = !o)}
      >
        <SelectTrigger
          aria-label={t("app.tabs.switchTab")}
          data-testid="tab-switcher"
          class={`${GHOST} max-md:h-11! min-w-0 flex-1 touch-none overflow-hidden bg-secondary! px-1.5 font-medium text-foreground`}
          {...trigger.props}
        >
          {#if activeId === FOCUS_TAB}<CrosshairIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />{:else if activeId === SCHEDULED_TAB}<CalendarClockIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />{:else if active && activeId}<TabIcon s={status(activeId, active)} cwd={active.cwd} kind={active.kind} />{/if}
          <span {@attach (el) => (trigger.setTitle(el), () => trigger.setTitle(null))} class="flex min-w-0 flex-col text-left">
            <span class="truncate" data-slot="tab-switcher-title">
              {#if activeId === FOCUS_TAB}{t("app.tabs.focus")}{:else if activeId === SCHEDULED_TAB}{t("schedule.title")}{:else if active?.titleLoading}<TitleSkeleton title={active.title} />{:else}{active?.title ?? t("app.tabs.openTabs")}{/if}
            </span>
            {#if active && place(active)}<span class="truncate font-normal text-muted-foreground text-xs leading-4" data-slot="tab-switcher-place">{place(active)}</span>{/if}
          </span>
          {#if focus && focus.count > 0}<span class="ml-auto flex items-center gap-1 rounded-full bg-warning px-1.5 text-background text-xs tabular-nums" data-testid="focus-badge"><CircleAlertIcon class="size-3" aria-hidden="true" />{focus.count}</span>{/if}
          <span class={cn("text-muted-foreground tabular-nums", !(focus && focus.count > 0) && "ml-auto")}>{given.length}</span>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} side="bottom" align="start" class="w-auto min-w-56 max-w-[calc(100vw-2rem)] overscroll-contain p-0.5">
          {#if focus}
            <SelectItem value={FOCUS_TAB} class={ROW}>
              <CrosshairIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
              <span class="flex min-w-0 flex-1 flex-col"><span class="truncate">{t("app.tabs.focus")}</span></span>
              {#if focus.count > 0}<span class="text-muted-foreground text-xs leading-none">{t("app.tabs.waiting", { count: focus.count })}</span>{/if}
            </SelectItem>
          {/if}
          {#if activeId === SCHEDULED_TAB}
            <SelectItem value={SCHEDULED_TAB} class={ROW}>
              <CalendarClockIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
              <span class="flex min-w-0 flex-1 flex-col"><span class="truncate">{t("schedule.title")}</span></span>
            </SelectItem>
          {/if}
          {#each given as id (id)}
            {@const x = info(id)}
            {@const s = status(id, x)}
            {@const label = rowStatusText(s, stateNote(x))}
            {@const srName = srStatus(s, stateNote(x))}
            <SwipeRow {id} {swiped} label={srName ? [x.title, place(x), srName].filter(Boolean).join(", ") : undefined} onClose={onSwipeClose ?? onClose}>
              <TabIcon {s} cwd={x.cwd} kind={x.kind} path={x.path} />
              <span class="flex min-w-0 flex-1 flex-col">
                {#if x.titleLoading}<TitleSkeleton title={x.title} />{:else}<span class="truncate">{x.title}</span>{/if}
                {#if place(x)}<span class="truncate text-muted-foreground text-xs leading-4">{place(x)}</span>{/if}
              </span>
              {#if label}<span class="text-muted-foreground text-xs leading-none">{label}</span>{/if}
            </SwipeRow>
          {/each}
        </SelectContent>
      </Select>
    </div>
  {/if}
  {#if activeId && !isAppPage(activeId)}
    <PhoneClose label={t("app.tabs.closeTab", { title: active?.title ?? t("app.tabs.closeTabFallback") })} onClose={() => onClose(activeId)} cleanup={cleanupMenu && onCleanup ? () => cleanupMenu() : undefined} onCleanup={cleanUp} />
  {/if}
  <IconButton label={t("app.tabs.newSession")} onClick={onNew} testId="tab-new" command="session.new" bind:ref={newButton}>
    <PlusIcon />
  </IconButton>
</div>
