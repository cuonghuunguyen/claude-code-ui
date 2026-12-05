<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";

  interface Props {
    ownerId: string;
    partId: string;
    title: string;
    discussions?: Discussion[];
    request: (m: Record<string, unknown>) => Promise<unknown>;
    onOpenPoint: (p: DiscussionPoint) => void;
    onNotice?: (m: string) => void;
    children: Snippet;
  }

  let { ownerId, partId, title, discussions, request, onOpenPoint, onNotice, children }: Props = $props();
  void [ownerId, partId, title, discussions, request, onOpenPoint, onNotice, children];
</script>

<div data-stub="discussion-lazy-point-anchor"></div>
