<script lang="ts">
  import type { ToolCall } from "@web/store.ts";
  import type { ToolResult } from "./tool-card.types.ts";

  interface Props {
    call: ToolCall;
    result?: ToolResult;
    plan?: string;
    tail?: boolean;
  }

  let { call, result, plan, tail }: Props = $props();
  void [call, result, plan, tail];
</script>

<div data-stub="tool-card-tool-body"></div>
