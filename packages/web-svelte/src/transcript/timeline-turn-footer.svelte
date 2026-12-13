<script lang="ts">
  import type { Part } from "@claude-ui/protocol";
  import { t } from "@/lib/runes/i18n.svelte";

  let { part }: { part: Extract<Part, { type: "turn_result" }> } = $props();
  const input = $derived(part.usage.inputTokens + part.usage.cacheReadTokens + part.usage.cacheCreationTokens);
  const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
</script>

<div class="text-muted-foreground text-xs" data-testid="turn-result">
  {#if part.isError}<span class="mr-2 text-destructive">{t("app.timeline.error")}</span>{/if}{t("app.timeline.turnStats", { seconds: (part.durationMs / 1000).toFixed(1), input: fmt(input), output: fmt(part.usage.outputTokens) })}{#if part.costUsd !== undefined}{` · $${part.costUsd.toFixed(4)}`}{/if}
</div>
