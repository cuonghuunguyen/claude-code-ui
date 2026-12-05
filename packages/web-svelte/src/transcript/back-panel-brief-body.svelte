<script lang="ts">
  import { parseBrief } from "@web/back-marks.ts";
  import type { Key } from "@web/i18n.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";

  /** The brief: three labelled rows, or the plain text when the answer has another shape. */
  let { text }: { text: string } = $props();
  const rows = $derived(parseBrief(text));
</script>

{#if !rows}
  <MessageResponse class="text-sm leading-[1.6]" children={text} />
{:else}
  <dl class="grid gap-y-1.5 sm:grid-cols-[auto_1fr] sm:gap-x-3">
    {#each rows as r (r.label)}
      <div class="contents">
        <dt class="font-[530] text-[11px] text-muted-foreground sm:pt-0.5">{t(`app.back.${r.label}` as Key)}</dt>
        <dd class="min-w-0 text-sm leading-[1.6] [overflow-wrap:anywhere]">{r.text}</dd>
      </div>
    {/each}
  </dl>
{/if}
