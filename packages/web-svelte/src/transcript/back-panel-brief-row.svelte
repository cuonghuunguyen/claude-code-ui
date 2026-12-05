<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    answer?: string;
    children?: Snippet;
  }

  let { answer, children }: Props = $props();
  void [answer, children];
</script>

<div data-stub="back-panel-brief-row"></div>
