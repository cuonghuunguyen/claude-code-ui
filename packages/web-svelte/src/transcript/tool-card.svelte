<script lang="ts">
  import type { ToolCall } from "@web/store.ts";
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
  void [call, result, awaiting, plan, run];
</script>

<div data-stub="tool-card"></div>
