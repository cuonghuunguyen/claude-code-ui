<script lang="ts">
  import type { ToolCall } from "@web/store.ts";
  import type { Part } from "@claude-ui/protocol";
  import type { RunSteps } from "./run-card.types.ts";

  interface Props {
    call: ToolCall;
    result?: Extract<Part, { type: "tool_result" }>;
    awaiting?: boolean;
    run?: RunSteps;
  }

  let { call, result, awaiting, run }: Props = $props();
  void [call, result, awaiting, run];
</script>

<div data-stub="run-card-inline-task-card"></div>
