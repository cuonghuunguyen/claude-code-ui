<script lang="ts">
  import type { PointDraft } from "@web/aside.ts";

  interface Props {
    onDiscuss: (ownerId: string, draft: PointDraft) => void;
  }

  let { onDiscuss }: Props = $props();
  void [onDiscuss];
</script>

<div data-stub="discussion-lazy-discuss-selection"></div>
