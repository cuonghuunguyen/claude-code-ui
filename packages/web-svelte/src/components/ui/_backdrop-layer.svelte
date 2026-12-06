<script lang="ts" module>
  /** Backdrops currently mounted (open or animating out) across Dialog and AlertDialog, oldest first. */
  let mounted = $state.raw<object[]>([]);
</script>

<script lang="ts">
  import { onDestroy } from "svelte";
  import type { Attrs } from "./_attrs";

  /** Base UI does not render the Backdrop of a dialog opened inside another dialog: only the first one draws. A dialog that replaces a closing one (exit animation still running) takes over when the old backdrop goes. */
  let { attrs }: { attrs: Attrs } = $props();
  const me = {};
  mounted = [...mounted, me];
  const nested = $derived(mounted[0] !== me);
  onDestroy(() => {
    mounted = mounted.filter((m) => m !== me);
  });
</script>

{#if !nested}
  <div {...attrs}></div>
{/if}
