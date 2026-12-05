<script lang="ts">
  import type { PerfDaemon } from "@claude-ui/protocol";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Two lines (RSS, heap) over the last samples, each scaled to the RSS maximum. */
  let { memory }: { memory: PerfDaemon["memory"] } = $props();
  const max = $derived(Math.max(...memory.map((m) => m.rss), 1));
  const pts = (f: (m: PerfDaemon["memory"][number]) => number) => memory.map((m, i) => `${(i / (memory.length - 1)) * 100},${32 - (f(m) / max) * 30 - 1}`).join(" ");
</script>

{#if memory.length < 2}
  <span class="text-muted-foreground text-xs">{t("perf.collecting")}</span>
{:else}
  <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="h-8 w-full" role="img" aria-label={t("perf.memoryChart")}>
    <polyline points={pts((m) => m.rss)} fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" class="text-primary" />
    <polyline points={pts((m) => m.heapUsed)} fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" class="text-muted-foreground" />
  </svg>
{/if}
