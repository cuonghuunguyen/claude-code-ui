<script lang="ts">
  import type { Snippet } from "svelte";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import { t } from "@/lib/runes/i18n.svelte";

  /** A disclosure button (aria-expanded) over `count` rows; collapsed on every mount. */
  let { id, count, children }: { id: string; count: number; children?: Snippet } = $props();
  let open = $state(false);
  const panel = $props.id();
</script>

{#if count}
  <div class="flex flex-col border-t" data-testid={`settings-${id}-advanced`}>
    <button
      type="button"
      aria-expanded={open}
      aria-controls={panel}
      onclick={() => (open = !open)}
      class="flex h-8 cursor-pointer items-center gap-1 self-start rounded-md pr-2 text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
      data-testid={`settings-${id}-advanced-toggle`}
    >
      <ChevronRightIcon aria-hidden="true" class={`size-4 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`} />
      {t("settings.advanced", { n: String(count) })}
    </button>
    <div id={panel} hidden={!open} class="flex flex-col">{@render children?.()}</div>
  </div>
{/if}
