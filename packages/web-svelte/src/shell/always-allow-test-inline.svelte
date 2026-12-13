<script lang="ts">
  // Test-only: an inline_task card with one child step (a tool card) in its run steps (always-allow.svelte.test.ts).
  import ToolCard from "@/transcript/tool-card.svelte";
  import type { ToolCall } from "@web/store.ts";

  let { inlineCall, step }: { inlineCall: ToolCall; step: ToolCall } = $props();
</script>

{#snippet steps()}
  <ToolCard call={step} />
{/snippet}

<ToolCard call={inlineCall} awaiting={true} run={{ steps, stepCount: 1, hasParts: true }} />
