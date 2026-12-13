<script lang="ts">
  import type { GitCommit } from "@claude-ui/protocol";
  import { cn } from "@web/lib/utils";
  import { DATETIME, when } from "@web/git-graph-panel-model.ts";
  import type { GraphRow } from "@web/git-graph.ts";
  import { dateFormat } from "@web/i18n.ts";
  import GraphCell from "./git-graph-panel-graph-cell.svelte";
  import RefChips from "./git-graph-panel-ref-chips.svelte";

  type Props = { c: GitCommit; row: GraphRow; start: number; on: boolean; filtered: boolean; h: number; setsize: number; posinset: number; onPick: (hash: string) => void };
  let { c, row, start, on, filtered, h, setsize, posinset, onPick }: Props = $props();
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  id={`commit-${c.hash}`}
  role="option"
  aria-selected={on}
  aria-setsize={setsize}
  aria-posinset={posinset}
  tabindex="-1"
  onclick={() => onPick(c.hash)}
  class={cn("absolute top-0 left-0 flex w-full cursor-pointer items-center gap-2 px-2 text-sm hover:bg-accent [[data-popup-open]_&]:hover:bg-transparent", on && "bg-secondary")}
  style="height: {h}px; transform: translateY({start}px)"
  data-testid="commit-row"
  data-hash={c.hash}
>
  {#if !filtered}<GraphCell {row} head={c.refs.includes("HEAD")} {h} />{/if}
  <RefChips refs={c.refs} />
  <span class="min-w-0 flex-1 truncate">{c.subject}</span>
  <span class="hidden max-w-32 shrink-0 truncate text-muted-foreground @md:inline">{c.author}</span>
  <span class="shrink-0 text-muted-foreground text-xs" title={dateFormat(DATETIME).format(new Date(c.time * 1000))}>
    {when(c)}
  </span>
  <span class="shrink-0 font-mono text-muted-foreground text-xs">{c.hash.slice(0, 7)}</span>
</div>
