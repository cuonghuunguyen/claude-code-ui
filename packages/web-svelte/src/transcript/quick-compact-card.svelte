<script lang="ts">
  import { quickCompactOf } from "@claude-ui/protocol";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import ScrollText from "@lucide/svelte/icons/scroll-text";
  import { QuickCompactSourceContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The first message of a quick-compacted session (docs/spec.md "Quick compact"): the digest folded in a card with a link to the source session. `inPlace`: the digest is in this session (a compaction part): no source to open. */
  interface Props {
    text: string;
    inPlace?: boolean;
  }

  let { text, inPlace = false }: Props = $props();
  const source = QuickCompactSourceContext.get();
  let shown = $state(false);
  const info = $derived(quickCompactOf(text));
  const title = $derived(inPlace || !info ? "" : (source?.title(info.sourceId) ?? info.sourceId));
</script>

{#if info}
  <div class="my-3 rounded-lg border bg-card text-card-foreground text-sm" data-testid="quick-compact-card">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
      <ScrollText class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span class="font-medium">{t(inPlace ? "app.quickCompact.inPlace" : "app.quickCompact.label")}</span>
      {#if !inPlace}
        <button type="button" class="min-w-0 cursor-pointer truncate text-primary underline-offset-2 hover:underline max-md:min-h-11" onclick={() => source?.open(info.sourceId)} data-testid="quick-compact-source">
          {t("app.quickCompact.from", { title })}
        </button>
      {/if}
      <span class="text-muted-foreground text-xs">{t("app.quickCompact.tokens", { n: Math.round(text.length / 4) })}</span>
      {#if info.summarised}<span class="text-muted-foreground text-xs">{t("app.quickCompact.summarised")}</span>{/if}
      <button
        type="button"
        class="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-md px-2 text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11"
        aria-expanded={shown}
        onclick={() => (shown = !shown)}
        data-testid="quick-compact-toggle"
      >
        {#if shown}<ChevronDown class="size-3.5" aria-hidden="true" />{:else}<ChevronRight class="size-3.5" aria-hidden="true" />{/if}
        {t(shown ? "app.quickCompact.hide" : "app.quickCompact.show")}
      </button>
    </div>
    {#if shown}<pre class="max-h-[60vh] overflow-auto whitespace-pre-wrap border-t px-3 py-2 text-xs [overflow-wrap:anywhere]" data-testid="quick-compact-text">{text}</pre>{/if}
  </div>
{/if}
