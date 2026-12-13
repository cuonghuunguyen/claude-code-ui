<script lang="ts">
  // The group items of the chip context menus: Move group left / right, then Clean up group, Close other groups, Close group.
  import { ContextMenuItem } from "@/components/ui/context-menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import { ITEM } from "./tabs-bar";

  type Props = {
    part: "move" | "actions";
    move?: { left: boolean; right: boolean; by: (by: -1 | 1) => void };
    cleanupCount?: () => number;
    onCleanup?: () => void;
    onCloseOthers?: () => void;
    canCloseOthers?: boolean;
    onCloseGroup?: () => void;
  };
  let { part, move, cleanupCount, onCleanup, onCloseOthers, canCloseOthers = false, onCloseGroup }: Props = $props();
  // Clean up group: Close idle tabs on this group's tabs; disabled when none would close.
  const count = $derived(cleanupCount ? cleanupCount() : 0);
</script>

{#if part === "move" && move}
  <ContextMenuItem class={ITEM} disabled={!move.left} onSelect={() => move.by(-1)}>{t("app.tabs.moveGroupLeft")}</ContextMenuItem>
  <ContextMenuItem class={ITEM} disabled={!move.right} onSelect={() => move.by(1)}>{t("app.tabs.moveGroupRight")}</ContextMenuItem>
{:else if part === "actions"}
  {#if onCleanup}
    <ContextMenuItem class={ITEM} disabled={count === 0} data-testid="tab-group-cleanup" onSelect={onCleanup}>
      <span class="flex-1">{t("app.tabs.cleanupGroup")}</span>
      <span class="ml-4 text-muted-foreground tabular-nums">{count}</span>
    </ContextMenuItem>
  {/if}
  {#if onCloseOthers}
    <ContextMenuItem class={ITEM} disabled={!canCloseOthers} data-testid="tab-group-close-others" onSelect={onCloseOthers}>{t("app.tabs.closeOtherGroups")}</ContextMenuItem>
  {/if}
  <ContextMenuItem class={ITEM} data-testid="tab-group-close" onclick={onCloseGroup}>{t("app.tabs.closeGroup")}</ContextMenuItem>
{/if}
