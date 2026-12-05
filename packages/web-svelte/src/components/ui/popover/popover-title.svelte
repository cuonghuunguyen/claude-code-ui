<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  /** Base UI `Popover.Title` (an `<h2>`). */
  let { children, ...rest }: HTMLAttributes<HTMLHeadingElement> & { children?: Snippet } = $props();
</script>

<h2 {...rest}>{@render children?.()}</h2>
