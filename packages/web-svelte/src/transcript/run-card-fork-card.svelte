<script lang="ts">
  import type { Subagent, RunSteps } from "./run-card.types.ts";

  interface Props {
    part: Subagent;
    awaiting?: boolean;
    run: RunSteps;
    text?: string;
    onOpen?: () => void;
  }

  let { part, awaiting, run, text, onOpen }: Props = $props();
  void [part, awaiting, run, text, onOpen];
</script>

<div data-stub="run-card-fork-card"></div>
