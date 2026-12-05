<script lang="ts">
  import type { ToolCall } from "@web/store.ts";
  import type { ToolResult } from "./tool-card.types.ts";

  interface Props {
    calls: ToolCall[];
    result: (call: ToolCall) => ToolResult | undefined;
    awaiting?: (call: ToolCall) => boolean;
  }

  let { calls, result, awaiting }: Props = $props();
  void [calls, result, awaiting];
</script>

<div data-stub="tool-card-context-group"></div>
