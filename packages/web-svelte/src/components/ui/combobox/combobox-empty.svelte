<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  /** Render it conditionally (`{#if matches.length === 0}`); bits-ui has no empty state. */
  let { children, ...rest }: HTMLAttributes<HTMLDivElement> & { children?: Snippet } = $props();
</script>

<div {...rest}>{@render children?.()}</div>
