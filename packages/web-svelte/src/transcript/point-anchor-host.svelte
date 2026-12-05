<script lang="ts">
  // Test host: a reply wrapped by PointAnchor, optionally with the Discussion panel and the Discuss selection button beside it.
  import type { Discussion } from "@claude-ui/protocol";
  import type { PointDraft } from "@web/aside.ts";
  import PointAnchor from "./discussion-lazy-point-anchor.svelte";
  import Panel from "./discussion-lazy.svelte";
  import DiscussSelection from "./discussion-lazy-discuss-selection.svelte";

  let { discussions, request, onOpenPoint, onDiscuss, title = "T", panel = false, selection = false }: {
    discussions?: Discussion[];
    request: (m: Record<string, unknown>) => Promise<unknown>;
    onOpenPoint: () => void;
    onDiscuss?: (ownerId: string, draft: PointDraft) => void;
    title?: string;
    panel?: boolean;
    selection?: boolean;
  } = $props();
</script>

<PointAnchor ownerId="s" partId="m:0" {title} {discussions} {request} {onOpenPoint}>
  <div data-testid="assistant-text"><p>Use option A for the cache.</p></div>
</PointAnchor>
{#if panel && discussions?.[0]}
  <Panel discussion={discussions[0]} {request} {onOpenPoint} />
{/if}
<p id="elsewhere">Plain text</p>
{#if selection}
  <DiscussSelection onDiscuss={onDiscuss ?? (() => {})} />
{/if}
