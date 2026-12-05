<script lang="ts" module>
  /** Backdrops currently mounted (open or animating out) across Dialog and AlertDialog. */
  let mounted = 0;
</script>

<script lang="ts">
  import { onDestroy } from "svelte";
  import type { Attrs } from "./_attrs";

  /** Base UI does not render the Backdrop of a dialog opened inside another dialog: only the first one draws. */
  let { attrs }: { attrs: Attrs } = $props();
  // Captured at mount: an earlier backdrop is already up.
  const nested = mounted > 0;
  mounted++;
  onDestroy(() => {
    mounted--;
  });
</script>

{#if !nested}
  <div {...attrs}></div>
{/if}
