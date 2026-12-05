<script lang="ts">
  import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";

  interface Props {
    discussion: Discussion;
    request: (m: Record<string, unknown>) => Promise<unknown>;
    onOpenPoint: (p: DiscussionPoint) => void;
    onNotice?: (m: string) => void;
  }

  let { discussion, request, onOpenPoint, onNotice }: Props = $props();
  void [discussion, request, onOpenPoint, onNotice];
</script>

<div data-stub="discussion-lazy"></div>
