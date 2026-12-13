<script lang="ts">
  import { ContextMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";

  let { class: className, children, ...rest }: { class?: string; children?: Snippet; [k: string]: unknown } = $props();
</script>

<M.GroupHeading class={className} {...rest}>{@render children?.()}</M.GroupHeading>
