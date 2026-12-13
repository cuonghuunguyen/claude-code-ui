<script lang="ts">
  import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The details of a side message behind a toggle (`Details`), below the row it belongs to. */
  let { details, testId, open = $bindable(false), onOpenChange }: { details: string; testId?: string; open?: boolean; onOpenChange?: (open: boolean) => void } = $props();
</script>

<Collapsible class="min-w-0" bind:open={() => open, (o) => {
    open = o;
    onOpenChange?.(o);
  }}>
  <CollapsibleTrigger class="h-6 rounded-md border px-2 text-foreground text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11">
    {t("side.details")}
  </CollapsibleTrigger>
  <CollapsibleContent>
    <pre class="mt-1 max-h-48 text-left select-text overflow-y-auto whitespace-pre-wrap font-mono text-xs [overflow-wrap:anywhere]" data-testid={testId}>{details}</pre>
  </CollapsibleContent>
</Collapsible>
