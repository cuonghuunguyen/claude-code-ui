<script lang="ts">
  // Group header: project color, name, tab count; a collapsed group shows its most urgent tab state.
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { cn } from "@web/lib/utils";
  import { avatarColor, projectName } from "@web/tabs.ts";
  import LabelIcon from "@/components/app/label-icon.svelte";
  import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
  import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
  import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
  import { AvatarColors } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { keyContextMenu } from "@/lib/runes/context-menu-key.svelte";
  import { labels } from "@/lib/runes/labels.svelte";
  import GroupItems from "./tabs-bar-group-items.svelte";
  import GroupTabRows from "./tabs-bar-group-tab-rows.svelte";
  import { touchPrimary } from "./tabs-bar.svelte.ts";
  import { CHIP_HOVER_DELAY_MS, CHIP_POPUP, GROUP_DRAG_TYPE, ITEM, POPUP, STATUS_LABEL, status, type TabInfo } from "./tabs-bar";

  type TabRowsProps = { activeId?: string; onSelect: (id: string) => void; onClose: (id: string) => void };
  type Props = {
    cleanupCount?: () => number;
    onCleanup?: () => void;
    onCloseGroup: () => void;
    onCloseOthers?: () => void;
    canCloseOthers: boolean;
    move: { left: boolean; right: boolean; by: (by: -1 | 1) => void };
    rows: TabRowsProps;
    compact: boolean;
    onMoveTo: (from: string, to: string) => void;
    cwd: string;
    ids: string[];
    hiddenIds: string[];
    info: (id: string) => TabInfo;
    collapsed: boolean;
    onToggle: () => void;
  };
  let { cwd, ids, hiddenIds, info, collapsed, onToggle, onMoveTo, onCloseGroup, onCloseOthers, canCloseOthers, cleanupCount, onCleanup, move, rows, compact }: Props = $props();

  const colors = AvatarColors.get();
  const stored = labels();
  const coarse = touchPrimary();
  const pathId = $props.id();
  const first = $derived(info(ids[0]!));
  const c = $derived(avatarColor(first.groupColor ?? cwd, colors.current));
  const icon = $derived(stored.current.projects[first.groupColor ?? cwd]?.icon);
  const states = $derived(hiddenIds.map((id) => status(id, info(id))));
  const urgent = $derived(states.includes("needs_input") ? "needs_input" : states.includes("running") ? "running" : states.includes("unread") ? "unread" : undefined);
  const name = $derived(first.groupLabel ?? projectName(cwd));
  const sub = $derived(first.groupSub);
  // A merged project's key is no path (`repo:…`): its primary project's folder stands in; across Sides the per-tab badges replace the path line (the path is in each item's tooltip).
  const path = $derived(first.groupSides ? undefined : cwd.startsWith("repo:") ? (first.groupColor ?? cwd) : cwd);
  const shown = $derived(collapsed || compact);

  let open = $state(false);
  // Compact chip: its context menu is open (the hover menu stays closed meanwhile).
  let ctxOpen = $state(false);
  const m = keyContextMenu();

  // Hover opens the compact menu (CHIP_HOVER_DELAY_MS), leaving the chip and its menu closes it; a click or key opening is not closed by the pointer.
  const HOVER_CLOSE_MS = 120;
  let byHover = false;
  let pressedOpen = false;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  const clearTimers = () => (clearTimeout(openTimer), clearTimeout(closeTimer));
  $effect(() => clearTimers);
  const hoverEnter = (e: PointerEvent) => {
    if (e.pointerType === "touch" || ctxOpen) return;
    clearTimeout(closeTimer);
    if (open) return;
    clearTimeout(openTimer);
    openTimer = setTimeout(() => ((byHover = true), (open = true)), CHIP_HOVER_DELAY_MS);
  };
  const hoverLeave = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    clearTimeout(openTimer);
    if (!open || !byHover) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => ((byHover = false), (open = false)), HOVER_CLOSE_MS);
  };
  const openChange = (o: boolean) => {
    if (ctxOpen) return;
    clearTimeout(openTimer);
    // A press on a chip whose menu the hover opened keeps it open (the press is the user taking over), as Base UI does.
    if (!o && byHover && pressedOpen) {
      byHover = false;
      pressedOpen = false;
      return;
    }
    pressedOpen = false;
    byHover = false;
    open = o;
  };

  const attrs = $derived({
    "aria-describedby": pathId,
    "aria-label": `${t("app.tabs.groupLabel", { name: `${name}${sub ? ` (${sub})` : ""}`, count: ids.length })}${urgent ? `, ${STATUS_LABEL[urgent]}` : ""}`,
    "data-group-chip": cwd,
    "data-testid": "tab-group-chip",
    class: "flex h-6 max-w-40 shrink-0 cursor-pointer items-center gap-1 rounded-md bg-[color-mix(in_oklab,var(--av)_18%,var(--background))] px-1.5 font-medium text-foreground text-xs shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--av)_60%,transparent)] outline-none focus-visible:ring-2 focus-visible:ring-ring",
    style: `--av: var(--avatar-${c})`,
    draggable: !coarse.current,
    // Middle click closes the group; its mousedown would start autoscroll (and must not open the compact menu).
    onmousedown: (e: MouseEvent) => e.button === 1 && e.preventDefault(),
    onauxclick: (e: MouseEvent) => {
      if (e.button !== 1) return;
      e.preventDefault();
      onCloseGroup();
    },
    ondragstart: (e: DragEvent) => {
      clearTimers();
      open = false;
      e.dataTransfer!.setData(GROUP_DRAG_TYPE, cwd);
      e.dataTransfer!.effectAllowed = "move";
    },
    ondragover: (e: DragEvent) => {
      if (!e.dataTransfer!.types.includes(GROUP_DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "move";
    },
    ondrop: (e: DragEvent) => {
      const from = e.dataTransfer!.getData(GROUP_DRAG_TYPE);
      if (!from) return;
      e.preventDefault();
      onMoveTo(from, cwd);
    },
  });
</script>

{#snippet body()}
  {#if icon}<span class="contents" data-icon="project"><LabelIcon {icon} class="size-4 text-[12px]" /></span>{:else}<ChevronDownIcon class={cn("size-3 shrink-0 transition-transform", shown && "-rotate-90")} aria-hidden="true" />{/if}
  <span class="min-w-0 truncate">{name}</span>
  <span class="tabular-nums" aria-hidden="true">{ids.length}</span>
  {#if shown && urgent === "running"}<LoaderCircleIcon class="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" data-icon="running" aria-hidden="true" />{/if}
  {#if shown && urgent === "needs_input"}<CircleAlertIcon class="size-3.5 shrink-0" data-icon="needs_input" aria-hidden="true" />{/if}
  {#if shown && urgent === "unread"}<span data-dot="unread" class="size-1.5 shrink-0 rounded-full bg-info" aria-hidden="true"></span>{/if}
{/snippet}

{#if compact}
  <!-- Compact: a menu button (click, Enter, Space, ArrowDown; hover, at once). A path tooltip would fight the hover menu, so the menu header carries name and path.
       The menu lists the tabs only; the group actions are in the chip's context menu. The chip strip shows from md up only, so there is no phone variant. -->
  <ContextMenu
    onOpenChange={(o: boolean) => {
      ctxOpen = o;
      if (o) open = false;
    }}
  >
    <ContextMenuTrigger class="contents" oncontextmenu={m.oncontextmenu}>
      <!-- Not modal: a modal menu opened by the press puts a backdrop over the other chips, and a chip drag could not drop. A drag start closes the menu. -->
      <Menu modal={false} open={open && !ctxOpen} onOpenChange={openChange}>
        <MenuTrigger {...attrs} onpointerenter={hoverEnter} onpointerleave={hoverLeave} onpointerdowncapture={() => (pressedOpen = open)} onkeydown={m.onkeydown}>
          {@render body()}
        </MenuTrigger>
        <span id={pathId} hidden>{path ?? name}</span>
        <MenuContent
          align="start"
          sideOffset={4}
          positionerClass="z-50"
          class={CHIP_POPUP}
          data-testid="tab-group-menu"
          preventScroll={false}
          onpointerenter={() => clearTimeout(closeTimer)}
          onpointerleave={hoverLeave}
        >
          <div class="flex flex-col px-2 py-1 text-xs" aria-hidden="true">
            <span class="font-medium">{sub ?? name}</span>
            {#if path}<span class="truncate text-muted-foreground">{path}</span>{/if}
          </div>
          <GroupTabRows {ids} {info} {rows} kind="menu" />
        </MenuContent>
      </Menu>
    </ContextMenuTrigger>
    <ContextMenuContent positionerClass="z-50" class={cn(POPUP, "max-w-80")} data-testid="tab-group-context-menu">
      <GroupItems part="move" {move} />
      <ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />
      <GroupItems part="actions" {cleanupCount} {onCleanup} {onCloseOthers} {canCloseOthers} {onCloseGroup} />
    </ContextMenuContent>
  </ContextMenu>
{:else}
  <!-- Right click (long press on touch): the menu the compact chip has, for a chip whose click collapses. -->
  <ContextMenu>
    <ContextMenuTrigger class="contents" oncontextmenu={m.oncontextmenu}>
      <Tooltip>
        <TooltipTrigger aria-expanded={!collapsed} {...attrs} onclick={onToggle} onkeydown={m.onkeydown}>
          {@render body()}
        </TooltipTrigger>
        <span id={pathId} hidden>{path ?? name}</span>
        <TooltipContent class="flex-col items-start gap-0.5">
          <span class="font-medium">{sub ?? name}</span>
          {#if path}<span class="break-all opacity-80">{path}</span>{/if}
        </TooltipContent>
      </Tooltip>
    </ContextMenuTrigger>
    <ContextMenuContent positionerClass="z-50" class={cn(POPUP, "max-w-80")} data-testid="tab-group-menu">
      <ContextMenuItem class={ITEM} onclick={onToggle}>{collapsed ? t("app.tabs.expandGroup") : t("app.tabs.collapseGroup")}</ContextMenuItem>
      <GroupItems part="move" {move} />
      <ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />
      <GroupTabRows {ids} {info} {rows} kind="context" />
      <ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />
      <GroupItems part="actions" {cleanupCount} {onCleanup} {onCloseOthers} {canCloseOthers} {onCloseGroup} />
    </ContextMenuContent>
  </ContextMenu>
{/if}
