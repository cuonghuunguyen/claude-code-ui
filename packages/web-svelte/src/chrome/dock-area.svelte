<script lang="ts">
  import type { Snippet } from "svelte";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import { AREA_LABEL, canMain, paneLabel, paneTabText, type Area, type DockArea, type DockSide, type PaneId } from "@web/layout.ts";
  import { MENU_BUTTON } from "@web/menu-keyboard.ts";
  import { ITEM, POPUP } from "@web/session-action.ts";
  import { STATUS_LABEL, status } from "@web/tab-status.ts";
  import { Button } from "@/components/ui/button";
  import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
  import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import { keyboardOpen } from "@/lib/runes/menu-keyboard.svelte";
  import OverflowTabs from "../shell/overflow-tabs.svelte";
  import { DOCKED_DRAG_TYPE, PANE_DRAG_TYPE, droppedPane, isPaneDrag, type DockedCommand, type DockedSession, type DragEv, type DropAt } from "./dock-area.ts";
  import TabsBarTabIcon from "./tabs-bar-tab-icon.svelte";
  import { touchPrimary } from "./tabs-bar.svelte.ts";

  /** Wide screens only (below lg the panes are the pane switcher). `extra`: area buttons left of the menu. */
  interface Props {
    area: DockArea;
    panes: PaneId[];
    active?: PaneId;
    changes: number;
    side?: DockSide;
    onSelect: (p: PaneId) => void;
    onMove: (p: PaneId, to: Area, before?: PaneId) => void;
    onFlipSide?: () => void;
    onReset: () => void;
    extra?: Snippet;
    /** The pane being dragged, and where it would land (App state: browsers hide drag data until the drop). */
    drag?: PaneId;
    dropAt?: DropAt;
    onDrag: (p?: PaneId) => void;
    onDropAt: (d?: DropAt) => void;
    /** GH-402: drags other than a dock pane tab (a strip tab, a docked session tab) that a pane tab accepts, and what dropping one before pane tab `before` does. `"before"`: the drop honours the position (marks the tab); `true`: it lands in the area (the whole area is the target). Absent: only dock pane tabs. */
    accepts?: (e: DragEv) => boolean | "before";
    onDropTab?: (e: DragEv, before: PaneId) => void;
    /** GH-402: a docked session tab starts (id) or ends (undefined) a drag. */
    onDragDocked?: (id?: string) => void;
    /** GH-401: sessions docked here, in strip order: a tab each after the pane tabs; `activeSession` is the selected one (no pane tab is then). */
    sessions?: DockedSession[];
    activeSession?: string;
    onSelectSession?: (id: string) => void;
    onSessionCommand?: (id: string, c: DockedCommand) => void;
    /** GH-1243: a pane tab (`pane`) or docked session tab (`docked`) was dragged out of the window (dragend outside, no target): a Popup window. */
    onDragOut?: (what: { pane: PaneId } | { docked: string }, e: DragEvent) => void;
    /** GH-1265: a Popup window has no main area: "Move to main area" is not offered. */
    noMain?: boolean;
  }

  let { area, panes, active, changes, side, onSelect, onMove, onFlipSide, onReset, extra, drag, dropAt, onDrag, onDropAt, accepts, onDropTab, onDragDocked, sessions, activeSession, onSelectSession, onSessionCommand, onDragOut, noMain }: Props = $props();

  const other = $derived<DockArea>(area === "side" ? "bottom" : "side");
  // A menu that moved a pane does not return the focus (finalFocus false): App focuses the moved tab once the move is rendered.
  // The menu's own return runs when its popup unmounts, which can be in the move's commit (the tab's context menu, or an area
  // that empties), before the moved tab exists; its fallback (the trigger, else an earlier focused element such as the prompt box)
  // would win over the moved tab.
  let moved = false;
  const finalFocus = () => !moved;
  const move = (p: PaneId) => ((moved = true), onMove(p, other));
  const moveTo = (p: PaneId, to: Area) => ((moved = true), onMove(p, to));
  const coarse = touchPrimary();
  const ctxKb = keyboardOpen();
  const menuKb = keyboardOpen();
  // A menu that closes without a move returns the focus to its trigger: forget the previous move when one opens.
  // TODO(primitive): the menus' onOpenChange has no event; the window event stands in for it (keyboard opens focus the first item).
  const opening = (kb: ReturnType<typeof keyboardOpen>) => (o: boolean) => {
    if (o) moved = false;
    kb.onOpenChange(o, window.event ?? new Event(""));
  };

  const keys = $derived([...panes, ...(sessions ?? []).map((s) => `s:${s.id}`)]);
  const selected = $derived(activeSession ? `s:${activeSession}` : active);
  const sessionOf = (k: string) => (k.startsWith("s:") ? sessions?.find((s) => `s:${s.id}` === k) : undefined);
  const paneCommand = (p: PaneId) => (p === "files" || p === "changes" || p === "graph" ? `pane.${p}` : undefined);
  const menuItem = (k: string) => {
    const tab = sessionOf(k);
    if (tab) return { onSelect: () => onSelectSession?.(tab.id), testId: "docked-tab" };
    const p = k as PaneId;
    return { onSelect: () => onSelect(p), testId: `pane-${p}`, command: paneCommand(p) };
  };
</script>

{#snippet tab(k: string)}
  {@const tab = sessionOf(k)}
  {#if tab}
    {@const label = STATUS_LABEL[status(tab.id, tab)]}
    <ContextMenu onOpenChange={opening(ctxKb)} onOpenChangeComplete={ctxKb.onOpenChangeComplete}>
      <ContextMenuTrigger class="contents">
        <Button
          size="sm"
          variant={tab.id === activeSession ? "secondary" : "ghost"}
          class="pointer-coarse:h-11 max-w-48 shrink-0"
          draggable={!coarse.current}
          ondragstart={(e) => {
            e.dataTransfer!.setData(DOCKED_DRAG_TYPE, tab.id);
            e.dataTransfer!.effectAllowed = "move";
            onDragDocked?.(tab.id);
          }}
          ondragend={(e: DragEvent) => (onDragDocked?.(undefined), onDropAt(undefined), onDragOut?.({ docked: tab.id }, e))}
          {...ctxKb.trigger}
          role="tab"
          aria-selected={tab.id === activeSession}
          onclick={() => onSelectSession?.(tab.id)}
          data-testid="docked-tab"
          data-docked-tab={tab.id}
          data-overflow-key="s:{tab.id}"
          title={tab.title}
        >
          <TabsBarTabIcon s={status(tab.id, tab)} cwd={tab.cwd} />
          <span class="truncate">{tab.title}</span>
          {#if label}<span class="sr-only">{label}</span>{/if}
        </Button>
      </ContextMenuTrigger>
      <ContextMenuContent positionerClass="z-50" class={POPUP} {finalFocus} bind:ref={ctxKb.popup}>
        <ContextMenuItem class={ITEM} onclick={() => ((moved = true), onSessionCommand?.(tab.id, other === "side" ? "moveSide" : "moveBottom"))} data-testid="docked-move">
          {t("app.dock.moveTo", { area: AREA_LABEL[other].toLowerCase() })}
        </ContextMenuItem>
        <ContextMenuItem class={ITEM} onclick={() => ((moved = true), onSessionCommand?.(tab.id, "main"))} data-testid="docked-move-main">
          {t("app.dock.moveToMain")}
        </ContextMenuItem>
        <ContextMenuItem class={ITEM} onclick={() => ((moved = true), onSessionCommand?.(tab.id, "popup"))} data-testid="docked-move-popup">
          {t("app.popup.open")}
        </ContextMenuItem>
        <ContextMenuItem class={ITEM} onclick={() => onSessionCommand?.(tab.id, "close")} data-testid="docked-close">
          {t("app.dock.closeTab")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  {:else}
    {@const p = k as PaneId}
    <ContextMenu onOpenChange={opening(ctxKb)} onOpenChangeComplete={ctxKb.onOpenChangeComplete}>
      <ContextMenuTrigger class="contents">
        <Button
          size="sm"
          variant={p === active && !activeSession ? "secondary" : "ghost"}
          class="pointer-coarse:h-11 relative data-drop-before:before:absolute data-drop-before:before:inset-y-1 data-drop-before:before:-left-1 data-drop-before:before:w-0.5 data-drop-before:before:rounded-full data-drop-before:before:bg-primary"
          draggable={true}
          {...ctxKb.trigger}
          data-drop-before={(drag || accepts) && dropAt?.area === area && dropAt.before === p ? "" : undefined}
          ondragstart={(e) => {
            e.dataTransfer!.setData(PANE_DRAG_TYPE, p);
            e.dataTransfer!.effectAllowed = "move";
            onDrag(p);
          }}
          ondragend={(e: DragEvent) => (onDrag(undefined), onDropAt(undefined), onDragOut?.({ pane: p }, e))}
          ondragover={(e: DragEvent) => {
            const ok = isPaneDrag(e) ? "before" : accepts?.(e);
            if (!ok) return;
            e.preventDefault();
            // Dragging a tab onto another inserts before it; the area section ignores it (stopPropagation).
            e.stopPropagation();
            e.dataTransfer!.dropEffect = "move";
            const before = ok === "before" ? p : undefined;
            if (dropAt?.area !== area || dropAt.before !== before) onDropAt({ area, before });
          }}
          ondrop={(e: DragEvent) => {
            const d = droppedPane(e);
            const otherDrag = !d && onDropTab && accepts?.(e);
            if (!d && !otherDrag) return;
            e.preventDefault();
            e.stopPropagation();
            onDrag(undefined);
            onDropAt(undefined);
            if (d) onMove(d, area, p);
            else onDropTab!(e as DragEv, p);
          }}
          role="tab"
          aria-selected={p === active && !activeSession}
          onclick={() => onSelect(p)}
          data-testid="pane-{p}"
          data-pane-tab={p}
          data-overflow-key={p}
          data-command={paneCommand(p)}
        >
          {paneTabText(p)}
          {#if p === "changes" && changes > 0}<span class="text-muted-foreground tabular-nums">{changes}</span>{/if}
        </Button>
      </ContextMenuTrigger>
      <ContextMenuContent positionerClass="z-50" class={POPUP} {finalFocus} bind:ref={ctxKb.popup}>
        <ContextMenuItem class={ITEM} onclick={() => move(p)} data-testid="pane-move">
          {t("app.dock.moveTo", { area: AREA_LABEL[other].toLowerCase() })}
        </ContextMenuItem>
        {#if !noMain && canMain(p)}
          <ContextMenuItem class={ITEM} onclick={() => moveTo(p, "main")} data-testid="pane-move-main">
            {t("app.dock.moveToMain")}
          </ContextMenuItem>
        {/if}
        <ContextMenuItem class={ITEM} onclick={() => moveTo(p, "popup")} data-testid="pane-move-popup">
          {t("app.dock.moveToPopup")}
        </ContextMenuItem>
        <ContextMenuItem class={ITEM} onclick={onReset} data-testid="pane-reset">
          {t("app.dock.reset")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  {/if}
{/snippet}

{#snippet menuLabel(k: string)}
  {@const tab = sessionOf(k)}
  {#if tab}
    {tab.title}
  {:else}
    {@const p = k as PaneId}
    {paneTabText(p)}
    {#if p === "changes" && changes > 0}<span class="ml-1 text-muted-foreground tabular-nums">{changes}</span>{/if}
  {/if}
{/snippet}

<div class="hidden items-center gap-1 border-b px-2 py-1 lg:flex">
  <OverflowTabs {keys} {selected} label={AREA_LABEL[area]} {tab} {menuLabel} {menuItem} />
  <div class="ml-auto flex shrink-0 items-center gap-1">
    {@render extra?.()}
    <Menu onOpenChange={opening(menuKb)} onOpenChangeComplete={menuKb.onOpenChangeComplete}>
      <MenuTrigger aria-label={t("app.dock.actions", { area: AREA_LABEL[area] })} title={t("app.dock.actions", { area: AREA_LABEL[area] })} class={MENU_BUTTON} data-testid="dock-menu-{area}" {...menuKb.trigger}>
        <Ellipsis aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end" sideOffset={4} positionerClass="z-50" class={POPUP} {finalFocus} bind:ref={menuKb.popup}>
        {#if active}
          <MenuItem class={ITEM} onclick={() => move(active)} data-testid="dock-move">
            {t("app.dock.movePane", { pane: paneLabel(active), area: AREA_LABEL[other].toLowerCase() })}
          </MenuItem>
          {#if !noMain && canMain(active)}
            <MenuItem class={ITEM} onclick={() => moveTo(active, "main")} data-testid="dock-move-main">
              {t("app.dock.movePaneMain", { pane: paneLabel(active) })}
            </MenuItem>
          {/if}
          <MenuItem class={ITEM} onclick={() => moveTo(active, "popup")} data-testid="dock-move-popup">
            {t("app.dock.movePanePopup", { pane: paneLabel(active) })}
          </MenuItem>
        {/if}
        {#if area === "side" && onFlipSide}
          <MenuItem class={ITEM} onclick={onFlipSide} data-testid="dock-side-flip">
            {t(side === "left" ? "app.cmd.flipRight" : "app.cmd.flipLeft")}
          </MenuItem>
        {/if}
        <MenuItem class={ITEM} onclick={onReset} data-testid="dock-reset">
          {t("app.dock.reset")}
        </MenuItem>
      </MenuContent>
    </Menu>
  </div>
</div>
