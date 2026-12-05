<script lang="ts">
  import type { SessionView } from "@web/store.ts";

  interface Props {
    view: SessionView;
    current?: string;
    onOpen: (id?: string) => void;
    side?: "top" | "bottom";
  }

  let { view, current, onOpen, side }: Props = $props();
  void [view, current, onOpen, side];
</script>

<div data-stub="agents"></div>
