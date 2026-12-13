<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { getItem } from "./context";

  /** Rendered only while its `ComboboxItem` is selected (Base UI `ItemIndicator`). */
  let { children, ...rest }: HTMLAttributes<HTMLSpanElement> & { children?: Snippet } = $props();
  const item = getItem();
</script>

{#if item?.selected}
  <span {...rest}>{@render children?.()}</span>
{/if}
