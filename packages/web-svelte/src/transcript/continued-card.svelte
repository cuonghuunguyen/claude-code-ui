<script lang="ts">
  import { continuedOf } from "@claude-ui/protocol";
  import ArrowRightLeft from "@lucide/svelte/icons/arrow-right-left";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import { QuickCompactSourceContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The first message of a session continued from another Side (GH-725): a link to the source session and the handoff folded below it. */
  let { text }: { text: string } = $props();
  const source = QuickCompactSourceContext.get();
  let shown = $state(false);
  const info = $derived(continuedOf(text));
  const title = $derived(info ? source?.title(info.sourceId) : undefined);
</script>

{#if info}
  <div class="my-3 rounded-lg border bg-card text-card-foreground text-sm" data-testid="continued-card">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
      <ArrowRightLeft class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <button type="button" class="min-w-0 cursor-pointer text-left text-primary underline-offset-2 hover:underline max-md:min-h-11 [overflow-wrap:anywhere]" onclick={() => source?.open(info.sourceId)} data-testid="continued-from">
        {t("app.continue.from", { title: title ?? t("app.continue.fromSide", { side: info.side }) })}
      </button>
      <button
        type="button"
        class="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-md px-2 text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11"
        aria-expanded={shown}
        onclick={() => (shown = !shown)}
        data-testid="continued-toggle"
      >
        {#if shown}<ChevronDown class="size-3.5" aria-hidden="true" />{:else}<ChevronRight class="size-3.5" aria-hidden="true" />{/if}
        {t("app.continue.handoffShow")}
      </button>
    </div>
    {#if shown}<pre class="max-h-[60vh] overflow-auto whitespace-pre-wrap border-t px-3 py-2 text-xs [overflow-wrap:anywhere]" data-testid="continued-text">{info.body}</pre>{/if}
  </div>
{/if}
