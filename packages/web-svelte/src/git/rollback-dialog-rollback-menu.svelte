<script lang="ts">
  // Right click, long press or Shift+F10 on the row (`child`) offers Add to prompt (`onMention`), its `sections` (GH-612: open, copy path, open in app) and, when `enabled`, Rollback… for its paths.
  // React `children` (the trigger element, `render={children}`) is the `child` snippet: `{#snippet child({ props })}<div {...props}>…</div>{/snippet}`.
  import { cn } from "@web/lib/utils";
  import { POPUP, ITEM } from "@web/session-action.ts";
  import type { ChildSnippet } from "@/components/ui/_attrs";
  import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
  import { keyContextMenu } from "@/lib/runes/context-menu-key.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { RowMenuItem } from "./rollback-dialog.types";

  type Props = { child: ChildSnippet; enabled: boolean; onRollback: () => void; onMention?: () => void; class?: string; sections?: RowMenuItem[][] };
  let { child, enabled, onRollback, onMention, class: className, sections = [] }: Props = $props();
  const key = keyContextMenu();
  const groups = $derived(sections.filter((x) => x.length));
  const plain = $derived(!enabled && !onMention && !groups.length);
</script>

{#if plain}
  {@render child({ props: {} })}
{:else}
  <ContextMenu>
    <ContextMenuTrigger {child} {...key} />
    <ContextMenuContent positionerClass="z-50" side="right" align="start" sideOffset={2} alignOffset={-5} collisionPadding={5} class={cn(POPUP, "max-w-[calc(100vw-2rem)]", className)}>
      {#if onMention}
        <ContextMenuItem class={ITEM} onclick={onMention} data-testid="row-mention">
          {t("files.menu.mention")}
        </ContextMenuItem>
      {/if}
      {#each groups as g, i (i)}
        <div role="none">
          {#if i > 0}<ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />{/if}
          {#each g as x (x.testId)}
            <ContextMenuItem class={ITEM} disabled={x.disabled} onclick={x.run} data-testid={x.testId} title={x.title}>
              {x.label}
            </ContextMenuItem>
          {/each}
        </div>
      {/each}
      {#if enabled && groups.length > 0}<ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />{/if}
      {#if enabled}
        <ContextMenuItem class={ITEM} onclick={onRollback} data-testid="row-rollback">
          {t("files.changes.rollbackMenu")}
        </ContextMenuItem>
      {/if}
    </ContextMenuContent>
  </ContextMenu>
{/if}
