<script lang="ts">
  import type { PlanWindow } from "@claude-ui/protocol";

  interface Props {
    w: PlanWindow;
    now: number;
  }

  let { w, now }: Props = $props();
  void [w, now];
</script>

<div data-stub="plan-meter-plan-window-row"></div>
