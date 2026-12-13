<script lang="ts">
  import { AlertDialog as D } from "bits-ui";
  import type { Snippet } from "svelte";

  let { class: className, children, ...rest }: { class?: string; children?: Snippet; [k: string]: unknown } = $props();
</script>

<D.Title {...rest}>
  {#snippet child({ props })}
    <h2 {...props} class={className}>{@render children?.()}</h2>
  {/snippet}
</D.Title>
