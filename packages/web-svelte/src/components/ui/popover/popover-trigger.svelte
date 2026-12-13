<script lang="ts">
  import { Popover as P } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs, type ChildSnippet } from "../_attrs";

  type Props = { class?: string; child?: ChildSnippet; children?: Snippet; [k: string]: unknown };
  let { class: className, child: render, children, ...rest }: Props = $props();
</script>

<P.Trigger {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "trigger"), ...(className ? { class: className } : {}) }}
    {#if render}
      {@render render({ props: attrs })}
    {:else}
      <button {...attrs}>{@render children?.()}</button>
    {/if}
  {/snippet}
</P.Trigger>
