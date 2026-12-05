<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ToolCall } from "@web/store.ts";

  interface Props {
    id: string;
    calls: ToolCall[];
    children: Snippet;
  }

  let { id, calls, children }: Props = $props();
  void [id, calls, children];
</script>

<div data-stub="signal-fold"></div>
