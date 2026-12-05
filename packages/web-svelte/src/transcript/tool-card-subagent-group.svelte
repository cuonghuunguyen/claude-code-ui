<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Subagent, ToolResult } from "./tool-card.types.ts";

  interface Props {
    part: Subagent;
    result?: ToolResult;
    awaiting?: boolean;
    onOpen?: () => void;
    children: Snippet;
  }

  let { part, result, awaiting, onOpen, children }: Props = $props();
  void [part, result, awaiting, onOpen, children];
</script>

<div data-stub="tool-card-subagent-group"></div>
