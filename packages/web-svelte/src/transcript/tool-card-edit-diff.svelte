<script lang="ts">
  // Unified diff built from the Edit/Write input; the JSON parameters until the input has streamed in. The result text only on error.
  import { text } from "@web/tool-card-logic.ts";
  import { ToolInput, ToolOutput } from "@/components/ai-elements/tool";
  import InputDiff from "./tool-card-input-diff.svelte";
  import type { ToolCall } from "@web/store.ts";
  import type { ToolResult } from "./tool-card.types.ts";

  let { call, result }: { call: ToolCall; result?: ToolResult } = $props();
</script>

<InputDiff tool={call.tool} input={call.input}>
  {#snippet fallback()}<ToolInput input={call.input} />{/snippet}
</InputDiff>
{#if result?.isError}<ToolOutput output={undefined} errorText={text(result.output)} />{/if}
