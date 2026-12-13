<script lang="ts">
  import { cn } from "@web/lib/utils";
  import type { CleanupMenu, CleanupRule } from "@web/tab-cleanup.ts";
  import { ContextMenuItem } from "@/components/ui/context-menu";
  import { ITEM } from "./tabs-bar";

  /** Clean up tabs: one item per rule (count right, disabled at 0), then the kept line. */
  let { menu: read, onRun }: { menu: () => CleanupMenu; onRun: (rule: CleanupRule) => void } = $props();
  // Read when the popup mounts (it opens): the counts must be current.
  const menu = $derived(read());
</script>

{#each menu.items as i (i.rule)}
  <ContextMenuItem class={ITEM} disabled={i.count === 0} data-testid={`tab-cleanup-${i.rule}`} aria-label={`${i.label} (${i.count})`} onSelect={() => onRun(i.rule)}>
    <span class="flex-1">{i.label}</span>
    <span class="ml-4 text-muted-foreground tabular-nums">{i.count}</span>
  </ContextMenuItem>
{/each}
{#if menu.kept.count > 0}
  <!-- A disabled item, not a note: arrow keys reach it, so a screen reader announces it. -->
  <ContextMenuItem class={cn(ITEM, "text-muted-foreground text-xs")} disabled data-testid="tab-cleanup-kept">
    {menu.kept.text}
  </ContextMenuItem>
{/if}
