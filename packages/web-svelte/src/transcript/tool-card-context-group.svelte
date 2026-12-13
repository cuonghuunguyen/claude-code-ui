<script lang="ts">
  // Consecutive read/search calls as one row: "Exploring"/"Explored" and the counts (OpenCode context group).
  import type { ToolCall } from "@web/store.ts";
  import { Shimmer } from "@/components/ai-elements/shimmer";
  import { Tool, ToolChevron, ToolContent, ToolStatusMark, toolRowClass } from "@/components/ai-elements/tool";
  import { CollapsibleTrigger } from "@/components/ui/collapsible";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { ToolResult } from "./tool-card.types.ts";
  import { useExpanded } from "./tool-card.svelte.ts";
  import ToolCardView from "./tool-card.svelte";

  interface Props {
    calls: ToolCall[];
    result: (call: ToolCall) => ToolResult | undefined;
    awaiting?: (call: ToolCall) => boolean;
  }

  let { calls, result, awaiting = () => false }: Props = $props();
  const failed = $derived(calls.some((c) => c.status === "error" || c.status === "denied"));
  const busy = $derived(calls.some((c) => c.status === "pending" || c.status === "running"));
  const reads = $derived(calls.filter((c) => c.tool === "Read").length);
  const counts = $derived([reads ? t("session.toolCard.reads", { count: reads }) : "", calls.length - reads ? t("session.toolCard.searches", { count: calls.length - reads }) : ""].filter(Boolean).join(", "));
  const exp = useExpanded(() => `context:${calls[0]!.id}`, () => calls.some(awaiting));
</script>

<Tool data-testid="context-group" open={exp.open} onOpenChange={exp.onOpenChange}>
  <CollapsibleTrigger class={toolRowClass}>
    {#if busy}<Shimmer as="span" class="font-medium" text={t("session.toolCard.exploring")} />{:else}<span class="font-medium">{t("session.toolCard.explored")}</span>{/if}
    <span class="truncate text-muted-foreground">{counts}</span>
    <span class="ml-auto flex shrink-0 items-center gap-2">
      {#if failed}<ToolStatusMark state="output-error" />{/if}
      <ToolChevron />
    </span>
  </CollapsibleTrigger>
  <ToolContent class="space-y-1 pl-3">
    {#each calls as c (c.id)}
      <ToolCardView call={c} result={result(c)} awaiting={awaiting(c)} />
    {/each}
  </ToolContent>
</Tool>
