<script lang="ts">
  // The tab rows of a group chip menu (compact dropdown and chip context menu): a select item and a close item per tab.
  import XIcon from "@lucide/svelte/icons/x";
  import { cn } from "@web/lib/utils";
  import { MenuItem } from "@/components/ui/menu";
  import { ContextMenuItem } from "@/components/ui/context-menu";
  import { TitleSkeleton } from "@/components/ui/skeleton";
  import { SideLabel } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import TabLead from "./tabs-bar-tab-lead.svelte";
  import { ITEM, STATUS_LABEL, rowStatusText, sideNote, status, type TabInfo } from "./tabs-bar";

  type TabRowsProps = { activeId?: string; onSelect: (id: string) => void; onClose: (id: string) => void };
  /** `kind`: the menu the rows sit in (the compact dropdown is a menu, the chip's right-click menu a context menu). */
  let { ids, info, rows, kind }: { ids: string[]; info: (id: string) => TabInfo; rows: TabRowsProps; kind: "menu" | "context" } = $props();
  const badge = SideLabel.get();
  const sideLabel = (cwd?: string) => (cwd ? badge(cwd)?.label : undefined);
  const Item = $derived(kind === "menu" ? MenuItem : ContextMenuItem);
  // The error and closed states only the session header showed: noted in the rows.
  const stateNote = (x: TabInfo) => (x.state === "error" ? t("app.tabs.state.error") : x.state === "closed" ? t("app.tabs.state.closed") : "");
  // The focused close item is about to unmount: focus goes to the next row's close item, else the previous one's, else Close group (non-compact context menu only).
  // After the row left the list (setTimeout): earlier leaves the list's highlight index off by one.
  const close = (id: string, e: { currentTarget: EventTarget | null }) => {
    const el = e.currentTarget as HTMLElement;
    const popup = el.closest<HTMLElement>('[data-testid="tab-group-menu"]');
    const all = [...(popup?.querySelectorAll<HTMLElement>("[data-menu-close]") ?? [])];
    const at = all.indexOf(el);
    const to = all[at + 1] ?? all[at - 1] ?? popup?.querySelector<HTMLElement>('[data-testid="tab-group-close"]');
    rows.onClose(id);
    setTimeout(() => to?.isConnected && to.focus(), 0);
  };
</script>

{#each ids as id (id)}
  {@const x = info(id)}
  {@const s = status(id, x)}
  {@const label = rowStatusText(s, stateNote(x))}
  {@const hidden = !label && s !== "new" ? STATUS_LABEL[s] : ""}
  {@const name = [x.title, ...(x.groupSides ? sideNote(x, sideLabel(x.cwd)) : []), hidden].filter(Boolean)}
  <div role="none" class="flex items-center gap-0.5">
    <Item
      class={cn(ITEM, "min-w-0 flex-1 gap-2")}
      aria-current={id === rows.activeId ? "true" : undefined}
      data-menu-tab={id}
      aria-label={x.groupSides || hidden ? name.join(", ") : undefined}
      title={x.groupSides ? [x.title, ...sideNote(x, sideLabel(x.cwd)), x.cwd].filter(Boolean).join("\n") : undefined}
      onclick={() => rows.onSelect(id)}
      onmousedown={(e: MouseEvent) => e.button === 1 && e.preventDefault()}
      onauxclick={(e: MouseEvent) => {
        // Middle click closes the tab, like on the tab itself; the menu stays open.
        if (e.button !== 1) return;
        e.preventDefault();
        rows.onClose(id);
      }}
    >
      <TabLead {s} t={x} aligned />
      {#if x.titleLoading}<TitleSkeleton title={x.title} />{:else}<span class={cn("min-w-0 flex-1 truncate", id === rows.activeId && "font-medium")}>{x.title}</span>{/if}
      {#if label}<span class="text-muted-foreground text-xs leading-none">{label}</span>{/if}
    </Item>
    <Item
      aria-label={t("app.tabs.closeTab", { title: x.title })}
      closeOnClick={false}
      data-menu-close={id}
      data-testid="tab-group-tab-close"
      class={cn(ITEM, "w-8 shrink-0 justify-center px-0 text-faint data-highlighted:text-foreground pointer-coarse:h-11 pointer-coarse:w-11")}
      onclick={(e: MouseEvent) => close(id, e)}
    >
      <XIcon class="size-3.5" aria-hidden="true" />
    </Item>
  </div>
{/each}
