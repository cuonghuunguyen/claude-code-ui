<script lang="ts">
  import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";

  interface Props {
    discussion: Discussion;
    point: DiscussionPoint;
    request: (m: Record<string, unknown>) => Promise<unknown>;
    stale?: boolean;
    onClose?: () => void;
  }

  let { discussion, point, request, stale, onClose }: Props = $props();
  void [discussion, point, request, stale, onClose];
</script>

<div data-stub="discussion-lazy-point-footer"></div>
