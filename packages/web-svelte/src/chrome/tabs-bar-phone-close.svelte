<script lang="ts">
  // Phone close button (below md): a tap closes the active tab; a long press or right click opens the Clean up tabs items.
  import XIcon from "@lucide/svelte/icons/x";
  import { cn } from "@web/lib/utils";
  import type { CleanupMenu, CleanupRule } from "@web/tab-cleanup.ts";
  import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuGroupLabel, ContextMenuTrigger } from "@/components/ui/context-menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import CleanupItems from "./tabs-bar-cleanup-items.svelte";
  import IconButton from "./tabs-bar-icon-button.svelte";
  import { POPUP, keepMenuOpenAfterRelease } from "./tabs-bar";

  let { label, onClose, cleanup, onCleanup }: { label: string; onClose: () => void; cleanup?: () => CleanupMenu; onCleanup: (rule: CleanupRule) => void } = $props();
  // After a long press opened the menu, the release fires a click: ignored until the next pointerdown, however long the press was held.
  let afterMenu = false;
  // The menu closes on the release of a long press (its mouseup rule, then the compat mousedown / click that the touch release produces land outside the popup).
  // After a hold > 500 ms touchend is followed by mousedown, mouseup and a click on the body, which close it.
  let keepOpen: (() => void) | undefined;
  const stopKeeping = () => (keepOpen?.(), (keepOpen = undefined));
  $effect(() => stopKeeping);
  const openChange = (o: boolean) => {
    if (o) {
      afterMenu = true;
      stopKeeping();
      keepOpen = keepMenuOpenAfterRelease();
    } else stopKeeping();
  };
</script>

{#snippet button()}
  <IconButton class="md:hidden" {label} onClick={() => !afterMenu && onClose()} testId="tab-close-active"><XIcon /></IconButton>
{/snippet}

{#if !cleanup}
  {@render button()}
{:else}
  <ContextMenu onOpenChange={openChange}>
    <ContextMenuTrigger class="contents select-none [-webkit-touch-callout:none] md:hidden" onpointerdown={() => ((afterMenu = false), stopKeeping())} onkeydown={() => (afterMenu = false)}>
      {@render button()}
    </ContextMenuTrigger>
    <ContextMenuContent positionerClass="z-50" class={cn(POPUP, "max-w-[calc(100vw-2rem)]")} data-testid="tab-cleanup-menu">
      <ContextMenuGroup>
        <ContextMenuGroupLabel class="px-2 py-1 text-muted-foreground text-xs">{t("app.tabs.cleanupTabs")}</ContextMenuGroupLabel>
        <CleanupItems menu={cleanup} onRun={onCleanup} />
      </ContextMenuGroup>
    </ContextMenuContent>
  </ContextMenu>
{/if}
