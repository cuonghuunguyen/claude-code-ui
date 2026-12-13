<script lang="ts">
  // Tool cards, context groups and thinking blocks (docs/spec.md "Message model", "Session view UX").
  // `awaiting`: the call waits for a permission answer, so the card is held open; except an Edit/Write with a diff,
  // which stays collapsed because the permission panel shows that diff (GH-86); a click still expands it.
  import type { ToolCall } from "@web/store.ts";
  import { inlineTaskTool } from "@web/tools.ts";
  import InlineTaskCard from "./run-card-inline-task-card.svelte";
  import PlainToolCard from "./tool-card-plain-tool-card.svelte";
  import type { ToolResult, RunSteps } from "./tool-card.types.ts";

  interface Props {
    call: ToolCall;
    result?: ToolResult;
    awaiting?: boolean;
    /** An ExitPlanMode call's plan (planOfPart); absent: its `input.plan`. */
    plan?: string;
    /** An inline_task call's child steps (GH-734). */
    run?: RunSteps;
  }

  let { call, result, awaiting, plan, run }: Props = $props();
</script>

<!-- GH-734: the inline_task call is a run card with the steps of its child parts. -->
{#if inlineTaskTool(call.tool)}
  <InlineTaskCard {call} {result} {awaiting} {run} />
{:else}
  <PlainToolCard {call} {result} {awaiting} {plan} />
{/if}
