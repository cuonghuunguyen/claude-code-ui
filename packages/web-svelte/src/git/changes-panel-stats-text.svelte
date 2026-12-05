<script lang="ts">
  import type { Stats } from "@web/changes.ts";

  let { stats }: { stats: Stats } = $props();
</script>

<span class="shrink-0 font-mono text-xs" data-testid="change-stats">
  <span class="text-success">+{stats.added}</span>
  <span class="ml-1 text-destructive">-{stats.removed}</span>
</span>
