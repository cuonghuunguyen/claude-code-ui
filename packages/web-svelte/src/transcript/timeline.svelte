<script lang="ts">
  import { awaitingPermission, timeline, type SessionView, type TimelineItem } from "@web/store.ts";
  import { itemKey } from "@/lib/session.svelte";
  import { thinkingShown } from "@/lib/runes/thinking.svelte";
  import ContextGroup from "./tool-card-context-group.svelte";
  import PartView from "./timeline-part-view.svelte";
  import { resultOf } from "./timeline.ts";

  interface Props {
    view: SessionView;
    parentId?: string;
    items?: TimelineItem[];
  }

  let { view, parentId, items }: Props = $props();
  // Top-level parts, or with `parentId` the child parts of that subagent.
  const shown = $derived(items ?? timeline(view, parentId, { thinking: thinkingShown.current }));
</script>

{#each shown as item (itemKey(item))}
  {#if item.kind === "context"}
    <ContextGroup calls={item.calls} result={(c) => resultOf(view, c)} awaiting={(c) => awaitingPermission(view).has(c.toolUseId)} />
  {:else}
    <PartView part={item.part} {view} />
  {/if}
{/each}
