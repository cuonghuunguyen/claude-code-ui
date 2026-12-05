<script lang="ts">
  // The graph's own copy of changes-panel's `StatsText` (a React export of changes-panel.tsx; never imported).
  let { stats }: { stats: { added: number; removed: number } } = $props();
</script>

<span class="shrink-0 font-mono text-xs" data-testid="change-stats">
  <span class="text-success">+{stats.added}</span><span class="ml-1 text-destructive">-{stats.removed}</span>
</span>
