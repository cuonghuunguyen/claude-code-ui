<script lang="ts">
  // Signal only (GH-159): the folded row of a run of tool cards.
  import type { Snippet } from "svelte";
  import type { ToolCall } from "@web/store.ts";
  import { foldLabel } from "@web/signal.ts";
  import { Tool, ToolChevron, ToolContent, toolRowClass } from "@/components/ai-elements/tool";
  import { CollapsibleTrigger } from "@/components/ui/collapsible";
  import { useExpanded } from "./tool-card.svelte.ts";

  interface Props {
    id: string;
    calls: ToolCall[];
    children: Snippet;
  }

  let { id, calls, children }: Props = $props();
  const exp = useExpanded(() => id);
</script>

<!-- A run of tool calls as one line; clicking it shows the cards in place. -->
<Tool data-testid="signal-fold" open={exp.open} onOpenChange={exp.onOpenChange}>
  <CollapsibleTrigger class={toolRowClass}>
    <span class="truncate font-mono text-muted-foreground text-xs">{foldLabel(calls)}</span>
    <span class="ml-auto flex shrink-0 items-center gap-2">
      <ToolChevron />
    </span>
  </CollapsibleTrigger>
  <ToolContent class="space-y-1 pl-3">{@render children()}</ToolContent>
</Tool>
