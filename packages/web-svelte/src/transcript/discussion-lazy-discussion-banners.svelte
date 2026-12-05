<script lang="ts">
  import type { Discussion } from "@claude-ui/protocol";

  interface Props {
    discussions: Discussion[];
    queue?: readonly { id: string; discussion?: { id: string } }[];
    request: (m: Record<string, unknown>) => Promise<unknown>;
    onNotice?: (m: string) => void;
    /** Take the queued announce item back (its text returns to the prompt box). */
    onCancelQueued: (itemId: string) => void;
    /** The typed message of an interrupted send goes back into the prompt box. */
    onTakeBack: (text: string) => void;
  }

  let { discussions, queue, request, onNotice, onCancelQueued, onTakeBack }: Props = $props();
  void [discussions, queue, request, onNotice, onCancelQueued, onTakeBack];
</script>

<div data-stub="discussion-lazy-discussion-banners"></div>
