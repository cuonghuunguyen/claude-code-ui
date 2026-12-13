<script lang="ts">
  import { Tooltip } from "bits-ui";
  import type { Snippet } from "svelte";

  /** `delay` = Base UI `delay` (ms before a tooltip opens). */
  let { delay = 0, closeDelay: _closeDelay, children }: { delay?: number; closeDelay?: number; children?: Snippet } = $props();
</script>

<Tooltip.Provider delayDuration={delay}>{@render children?.()}</Tooltip.Provider>
