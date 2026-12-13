<script lang="ts">
  import type { Stats } from "@web/changes.ts";

  let { stats }: { stats: Stats } = $props();
</script>

<!-- The sign and the number are separate text nodes (React renders `+{n}` that way): Chromium rounds their widths one by one, a single "+24" node is 1/64 px narrower and shifts the row. -->
<span class="shrink-0 font-mono text-xs" data-testid="change-stats"><span class="text-success">+{#key stats.added}{stats.added}{/key}</span><span class="ml-1 text-destructive">-{#key stats.removed}{stats.removed}{/key}</span></span>
