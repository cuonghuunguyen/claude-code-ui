<script lang="ts">
  import { RING_C, RING_R, ringOffset } from "@web/context-meter-logic.ts";

  /** OpenCode ProgressCircle v2: 14px, stroke 1.5, from 12 o'clock. `progress`: the stroke class of the filled arc. */
  let { percent, progress = "stroke-ring-progress" }: { percent: number; progress?: string } = $props();
</script>

<svg viewBox="0 0 14 14" class="size-3.5 shrink-0 -rotate-90" aria-hidden="true">
  <circle cx="7" cy="7" r={RING_R} fill="none" stroke-width="1.5" class="stroke-ring-track" />
  <circle
    cx="7"
    cy="7"
    r={RING_R}
    fill="none"
    stroke-width="1.5"
    stroke-dasharray={RING_C}
    stroke-dashoffset={ringOffset(percent)}
    class="{progress} transition-[stroke-dashoffset] duration-350 ease-[cubic-bezier(0.65,0,0.35,1)] motion-reduce:transition-none"
  />
</svg>
