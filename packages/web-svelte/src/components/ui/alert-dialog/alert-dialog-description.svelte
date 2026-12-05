<script lang="ts">
  import { AlertDialog as D } from "bits-ui";
  import type { Snippet } from "svelte";

  let { class: className, children, ...rest }: { class?: string; children?: Snippet; [k: string]: unknown } = $props();
</script>

<D.Description {...rest}>
  {#snippet child({ props })}
    <p {...props} class={className}>{@render children?.()}</p>
  {/snippet}
</D.Description>
