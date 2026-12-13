<script lang="ts">
  // The lanes of one row, drawn with SVG: input lines from the top, parent lines to the bottom, the node. One path per lane color.
  import { cellPaths } from "@web/git-graph-panel-model.ts";
  import type { GraphRow } from "@web/git-graph.ts";

  let { row, head, h }: { row: GraphRow; head: boolean; h: number } = $props();
  const col = (n: number) => `var(--graph-${n + 1})`;
  const cell = $derived(cellPaths(row, h));
</script>

<svg width={cell.width} height={h} class="shrink-0" aria-hidden="true" fill="none" stroke-width="1.5" data-testid="commit-graph">
  {#each cell.paths as p (p.color)}
    <path d={p.d} stroke={col(p.color)} />
  {/each}
  <circle cx={cell.cx} cy={cell.mid} r={head ? 4.5 : 3.5} fill={head ? "var(--card)" : col(row.color)} stroke={col(row.color)} />
  {#if head}<circle cx={cell.cx} cy={cell.mid} r="2" fill={col(row.color)} stroke="none" />{/if}
</svg>
