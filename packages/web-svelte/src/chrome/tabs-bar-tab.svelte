<script lang="ts">
  // A strip tab: status icon + title + close button, its context menu (move, close, bulk closes, pin, split, clean up, session actions).
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import Columns2Icon from "@lucide/svelte/icons/columns-2";
  import Rows2Icon from "@lucide/svelte/icons/rows-2";
  import XIcon from "@lucide/svelte/icons/x";
  import { cn } from "@web/lib/utils";
  import { externalEntries } from "@web/open-external-menu.ts";
  import { kindLabel } from "@web/pane-ref.ts";
  import type { SessionAction } from "@web/session-action.ts";
  import type { CleanupMenu, CleanupRule } from "@web/tab-cleanup.ts";
  import { tabMenuSections, type TabCommand } from "@web/tab-menu.ts";
  import { FOCUS_TAB, NEW_TAB } from "@web/tabs.ts";
  import { picked } from "@/components/app/session-actions-picked";
  import Items from "@/components/app/session-actions.svelte";
  import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from "@/components/ui/context-menu";
  import { TitleSkeleton } from "@/components/ui/skeleton";
  import RenameInput from "@/components/app/session-actions-rename-input.svelte";
  import { OpenExternalContext, SideLabel } from "@/lib/context";
  import { keyContextMenu } from "@/lib/runes/context-menu-key.svelte";
  import { t as tr } from "@/lib/runes/i18n.svelte";
  import CleanupItems from "./tabs-bar-cleanup-items.svelte";
  import TabLead from "./tabs-bar-tab-lead.svelte";
  import { touchPrimary } from "./tabs-bar.svelte.ts";
  import { ITEM, POPUP, STATUS_LABEL, TAB_DRAG_TYPE, draggedTab, setDraggedTab, sideNote, status, type TabInfo } from "./tabs-bar";

  type Props = {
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
    /** Clean up tabs submenu: read when the menu renders; absent: no submenu. */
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
    onDragTab?: (id?: string, end?: DragEvent) => void;
  };
  let { id, t, active, focusable, first, pinned, moveFirst, moveLast, onSelect, onClose, onMove, onDragTab, cleanup, onCleanup, onMenuMove, onMenuClose, canOthers, canRight, canAll, canReopen, canSplit, splitDir, splitN, splitHidden, onCommand, renaming, menuRename, onAction, onRenamed }: Props = $props();

  const openExtRef = OpenExternalContext.get();
  const openExt = $derived(openExtRef.current);
  const badge = SideLabel.get();
  const coarse = touchPrimary();
  const m = keyContextMenu();
  const s = $derived(status(id, t));
  const session = $derived(id !== NEW_TAB && !t.kind);
  // A pinned tab is its icon; the title editor needs the room.
  const narrow = $derived(pinned && !renaming);
  const sideLabel = $derived(badge(t.cwd ?? "")?.label);
  const dragOver = (e: DragEvent) => {
    if (!e.dataTransfer!.types.includes(TAB_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = "move";
  };
  $effect(() => {
    const mine = id;
    return () => void (draggedTab() === mine && setDraggedTab(undefined));
  });
  let button = $state<HTMLButtonElement | null>(null);
  let popup = $state<HTMLElement | null>(null);
  // Dismissed (Escape, outside click): back to this tab; the trigger div is not focusable. Move and Close tab already focused a tab (refocus),
  // Rename and Delete… focused the title editor or the dialog: leave those. A closed tab has no button: nothing to do.
  // Quick compact: the shown prompt box.
  const { pick, finalFocus } = picked(
    (a) => onAction(a),
    () => {
      const a = document.activeElement;
      return (!a || a === document.body || !!popup?.contains(a)) && (button ?? false);
    },
  );
  const sections = $derived(
    tabMenuSections({
      session: id !== NEW_TAB,
      pane: t.kind ? { label: kindLabel(t.kind), item: t.kind === "file" || t.kind === "artifact" ? t.kind : undefined, standalone: t.standalone } : undefined,
      pinned: session || t.kind ? pinned : undefined,
      first: moveFirst,
      last: moveLast,
      canOthers,
      canRight,
      canAll,
      canReopen,
      hasCwd: !!t.cwd,
      dock: canSplit !== undefined,
      popup: canSplit !== undefined && id !== FOCUS_TAB,
      split: canSplit === undefined ? undefined : { can: canSplit, whole: t.kind === "graph" },
      external: openExt && t.kind === "file" && t.cwd && openExt.canOpen(t.cwd) ? externalEntries({ isDir: false, editors: openExt.editors, local: !t.cwd || openExt.isLocal(t.cwd) }) : undefined,
    })
      // Without onCommand: Move and Close tab only.
      .map((sec) => sec.filter((x) => onCommand || x.id === "close" || x.id.startsWith("move")))
      .filter((sec) => sec.length),
  );
  const ariaLabel = $derived(
    pinned || splitDir || STATUS_LABEL[s] || sideNote(t, sideLabel).length
      ? [t.title, ...sideNote(t, sideLabel), pinned && tr("app.tabs.pinned"), splitDir && !splitHidden && tr("app.tabs.splitShown", { n: splitN ?? 2 }), STATUS_LABEL[s]].filter(Boolean).join(", ") + (splitHidden ? tr("app.tabs.hiddenNoRoom") : "")
      : undefined,
  );
</script>

<ContextMenu>
  <ContextMenuTrigger
    class={cn(
      "group relative flex h-7 items-center rounded-md transition-colors",
      narrow ? (t.groupSides ? "min-w-9 max-w-28 shrink-0" : "w-9 min-w-9 max-w-9 shrink-0") : "w-56 min-w-24 max-w-56 shrink",
      // OpenCode separator: 1.5×12px bar 3.75px left of each tab, hidden at the first tab and beside the active or hovered one.
      "before:-left-[3.75px] before:absolute before:top-2 before:h-3 before:w-[1.5px] before:rounded-full before:bg-tab-separator data-first:before:hidden hover:before:hidden data-active:before:hidden [:hover+&]:before:hidden [[data-active]+&]:before:hidden",
      active ? "bg-secondary" : "hover:bg-secondary/70",
    )}
    data-active={active || undefined}
    data-pinned={pinned || undefined}
    data-first={first || undefined}
    draggable={!renaming && !coarse.current}
    ondragend={(e: DragEvent) => (setDraggedTab(undefined), onDragTab?.(undefined, e))}
    ondragstart={(e: DragEvent) => {
      setDraggedTab(id);
      e.dataTransfer!.setData(TAB_DRAG_TYPE, id);
      e.dataTransfer!.effectAllowed = "move";
      onDragTab?.(id);
    }}
    ondragover={dragOver}
    ondrop={(e: DragEvent) => {
      const from = e.dataTransfer!.getData(TAB_DRAG_TYPE);
      if (!from) return;
      e.preventDefault();
      onMove(from, id);
    }}
    onmousedown={(e: MouseEvent) => e.button === 1 && e.preventDefault()}
    onauxclick={(e: MouseEvent) => e.button === 1 && onClose(id)}
    oncontextmenu={m.oncontextmenu}
    data-testid="tab"
    data-part="tab"
    data-tab-id={id}
    title={[STATUS_LABEL[s] ? tr("app.tabs.withStatus", { title: t.title, status: STATUS_LABEL[s] }) : t.title, ...sideNote(t, sideLabel), t.worktree, t.path ?? t.cwd].filter(Boolean).join("\n")}
  >
    {#snippet child({ props })}
      <!-- The trigger's own data-state (open / closed) is replaced by the tab status. -->
      <div {...props} data-state={s}>
        {#if renaming}
          <div class="flex h-full min-w-0 flex-1 items-center gap-1.5 pr-1 pl-1.5">
            <TabLead {s} {t} />
            <RenameInput title={t.title} onDone={onRenamed} fromMenu={menuRename} />
          </div>
        {:else}
          <button
            bind:this={button}
            role="tab"
            aria-selected={active}
            tabindex={focusable ? 0 : -1}
            aria-label={ariaLabel}
            class={cn(
              "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              pinned ? "justify-center px-0" : "pr-7 pl-1.5",
              active ? "text-foreground" : "text-muted-foreground",
            )}
            onclick={(e) => onSelect(id, e.detail > 0)}
            onkeydown={m.onkeydown}
            ondblclick={() => session && t.transcript !== false && onAction("rename-inline")}
          >
            <TabLead {s} {t} />
            {#if splitDir && !pinned}
              {#if splitDir === "row"}<Columns2Icon aria-hidden="true" class="size-3 shrink-0 text-muted-foreground" data-testid="tab-split-mark" />{:else}<Rows2Icon aria-hidden="true" class="size-3 shrink-0 text-muted-foreground" data-testid="tab-split-mark" />{/if}
            {/if}
            {#if !pinned}{#if t.titleLoading}<TitleSkeleton title={t.title} />{:else}<span class="truncate leading-4">{t.title}</span>{/if}{/if}
          </button>
        {/if}
        {#if !renaming && !pinned}
          <button
            aria-label={tr("app.tabs.closeTab", { title: t.title })}
            tabindex={-1}
            class={cn(
              "absolute top-0.5 right-0.5 grid size-6 cursor-pointer place-items-center rounded-sm text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset group-hover:opacity-100",
              active ? "opacity-100" : "opacity-0",
            )}
            onclick={() => onClose(id)}
            data-testid="tab-close"
          >
            <XIcon class="size-3.5" />
          </button>
        {/if}
      </div>
    {/snippet}
  </ContextMenuTrigger>
  <ContextMenuContent bind:ref={popup} positionerClass="z-50" {finalFocus} class={POPUP}>
    {#each sections as sec, i (sec[0]!.id)}
      {#if i > 0}<ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />{/if}
      {#each sec as x (x.id)}
        <ContextMenuItem
          class={x.id === "splitNote" ? cn(ITEM, "text-muted-foreground text-xs") : ITEM}
          disabled={x.disabled}
          data-testid={x.testId}
          title={x.title}
          onSelect={() => (x.id === "moveLeft" ? onMenuMove(-1) : x.id === "moveRight" ? onMenuMove(1) : x.id === "close" ? onMenuClose() : x.id === "splitNote" ? undefined : onCommand?.(x.id))}
        >
          {x.label}
        </ContextMenuItem>
      {/each}
      {#if sec[0]!.id === "close" && cleanup && onCleanup}
        <ContextMenuSub>
          <ContextMenuSubTrigger class={ITEM} data-testid="tab-menu-cleanup">
            <span class="flex-1">{tr("app.tabs.cleanupTabs")}</span>
            <ChevronRightIcon class="ml-4 size-3.5" aria-hidden="true" />
          </ContextMenuSubTrigger>
          <ContextMenuSubContent positionerClass="z-50" class={POPUP} data-testid="tab-cleanup-menu">
            <CleanupItems menu={cleanup} onRun={onCleanup} />
          </ContextMenuSubContent>
        </ContextMenuSub>
      {/if}
    {/each}
    {#if session}
      <ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />
      <Items kind="context" target={{ title: t.title, archived: !!t.archived, busy: t.state === "running" || t.state === "needs_input", transcript: t.transcript !== false, compactGate: t.compactGate }} onAction={pick} />
    {/if}
  </ContextMenuContent>
</ContextMenu>
