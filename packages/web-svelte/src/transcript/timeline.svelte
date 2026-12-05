<script lang="ts">
  import type { SessionView, TimelineItem } from "@web/store.ts";

  interface Props {
    view: SessionView;
    parentId?: string;
    items?: TimelineItem[];
  }

  let { view, parentId, items }: Props = $props();
  void [view, parentId, items];
</script>

<div data-stub="timeline"></div>
