<script lang="ts">
  // Collapsible `<details>` sections in Markdown (GH-1052, docs/spec.md "Collapsible sections"): a card with a clickable summary row, closed unless `open` is set.
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
  import { DetailsStreamingContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { cn } from "@web/lib/utils";
  import { untrack } from "svelte";
  import HastNode from "./hast-node.svelte";
  import type { NodeProps } from "./context";
  import { isElement } from "./hast";

  let { node, open }: NodeProps & { open?: unknown } = $props();
  const streaming = DetailsStreamingContext.get();
  const summary = $derived(node.children.find((c) => isElement(c, "summary")));
  const body = $derived(node.children.filter((c) => c !== summary));
  // An open `<details>` runs to the end of the text, so its last child is an element: a closed one ends with the whitespace before its closing tag.
  const unfinished = $derived(streaming.current && node.children.at(-1)?.type === "element");
  const label = $derived(summary && isElement(summary) && summary.children.length ? summary.children : undefined);
  // Set once, as React's `defaultOpen`.
  const defaultOpen = untrack(() => !!open || open === "");
</script>

<Collapsible {defaultOpen} class="group not-prose my-3 w-full min-w-0 rounded-lg border border-border bg-card text-card-foreground first:mt-0 last:mb-0" data-details>
  <CollapsibleTrigger class="group/row flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm font-medium outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11">
    <ChevronRightIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground transition-transform in-data-panel-open:rotate-90 motion-reduce:transition-none" />
    <span class="min-w-0 flex-1 break-words">{#if label}{#each label as c, i (i)}<HastNode node={c} />{/each}{:else}{t("session.details.label")}{/if}</span>
    {#if unfinished}
      <span class="flex shrink-0 items-center gap-1 text-muted-foreground text-xs" data-details-streaming>
        <LoaderCircleIcon aria-hidden="true" class="size-3.5 animate-spin motion-reduce:animate-none" />
        <span class="sr-only">{t("session.details.streaming")}</span>
      </span>
    {/if}
  </CollapsibleTrigger>
  <CollapsibleContent class={cn("min-w-0 space-y-3 border-t border-border px-3 py-3 text-sm", "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0")}>{#each body as c, i (i)}<HastNode node={c} />{/each}</CollapsibleContent>
</Collapsible>
