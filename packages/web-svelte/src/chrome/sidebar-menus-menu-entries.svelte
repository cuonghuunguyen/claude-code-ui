<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { ITEM } from "@web/session-action.ts";
  import type { MenuEntry } from "@web/sidebar-menus.ts";
  import SideIcon from "@/components/app/sides-side-icon.svelte";
  import { ContextMenuCheckboxItem, ContextMenuGroup, ContextMenuGroupLabel, ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
  import { MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuItem, MenuSeparator } from "@/components/ui/menu";
  import { CHECK_ITEM, type SideIconRef } from "./sidebar-menus.ts";
  import Tick from "./sidebar-menus-tick.svelte";

  let { kind, entries }: { kind: "menu" | "context"; entries: MenuEntry[] } = $props();
  const Item = $derived(kind === "menu" ? MenuItem : ContextMenuItem);
  const Separator = $derived(kind === "menu" ? MenuSeparator : ContextMenuSeparator);
  const CheckItem = $derived(kind === "menu" ? MenuCheckboxItem : ContextMenuCheckboxItem);
  const Group = $derived(kind === "menu" ? MenuGroup : ContextMenuGroup);
  const GroupLabel = $derived(kind === "menu" ? MenuGroupLabel : ContextMenuGroupLabel);
  // A label groups the items after it up to the next separator.
  type Part = { entry: MenuEntry } | { label: string; entries: MenuEntry[] };
  const parts = $derived.by(() => {
    const out: Part[] = [];
    let i = 0;
    while (i < entries.length) {
      const e = entries[i]!;
      if (e.kind !== "label") {
        out.push({ entry: e });
        i++;
        continue;
      }
      let j = i + 1;
      while (j < entries.length && entries[j]!.kind !== "sep" && entries[j]!.kind !== "label") j++;
      out.push({ label: e.label, entries: entries.slice(i + 1, j) });
      i = j;
    }
    return out;
  });
</script>

{#snippet body(e: MenuEntry)}
  {#if e.kind === "sep"}
    <Separator class="-mx-1 my-1 h-px bg-border" />
  {:else if e.kind === "check"}
    <CheckItem class={CHECK_ITEM} checked={e.checked} onCheckedChange={e.onChange} data-testid={e.id}>
      <Tick on={e.checked} />
      {e.label}
    </CheckItem>
  {:else if e.kind === "item"}
    <Item class={cn(ITEM, !!e.icon && "gap-2", e.destructive && "text-destructive")} disabled={e.disabled} onclick={e.onSelect} data-testid={e.id}>
      {#if e.icon}<SideIcon cwd={(e.icon as SideIconRef).sideCwd} />{/if}
      {e.label}
    </Item>
  {:else if e.kind === "info"}
    <div class="flex max-w-72 items-center gap-2 px-2 py-1 text-muted-foreground text-xs" aria-hidden="true" data-testid="menu-info">
      {#if e.icon}<SideIcon cwd={(e.icon as SideIconRef).sideCwd} />{/if}
      <span class="min-w-0 truncate">{e.label}</span>
    </div>
  {/if}
{/snippet}

{#each parts as part}
  {#if "entry" in part}
    {@render body(part.entry)}
  {:else}
    <Group>
      <GroupLabel class="px-2 py-1 text-muted-foreground text-xs">{part.label}</GroupLabel>
      {#each part.entries as e}{@render body(e)}{/each}
    </Group>
  {/if}
{/each}
