<script lang="ts">
  import { AlertDialog as D } from "bits-ui";
  import type { Snippet } from "svelte";
  import type { ChildSnippet } from "../_attrs";

  /** A button that confirms and closes the dialog. */
  type Props = { class?: string; child?: ChildSnippet; children?: Snippet; [k: string]: unknown };
  let { class: className, child: render, children, ...rest }: Props = $props();
</script>

<D.Action {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...props, ...(className ? { class: className } : {}) }}
    {#if render}
      {@render render({ props: attrs })}
    {:else}
      <button {...attrs}>{@render children?.()}</button>
    {/if}
  {/snippet}
</D.Action>
