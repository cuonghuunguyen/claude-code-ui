<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";

  let { class: className, children, ...rest }: { class?: string; children?: Snippet; [k: string]: unknown } = $props();
</script>

<M.Group class={className} {...rest}>{@render children?.()}</M.Group>
