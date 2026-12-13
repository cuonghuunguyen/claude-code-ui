<script lang="ts">
  import { Collapsible as C } from "bits-ui";
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { baseAttrs, type ChildSnippet } from "../_attrs";

  type Props = Omit<HTMLButtonAttributes, "children"> & { disabled?: boolean; child?: ChildSnippet; children?: Snippet };
  let { class: className, child: render, children, ...rest }: Props = $props();
</script>

<C.Trigger data-slot="collapsible-trigger" {...(rest as Record<string, never>)}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "panel-trigger"), ...(className ? { class: className } : {}) }}
    {#if render}
      {@render render({ props: attrs })}
    {:else}
      <button {...attrs}>{@render children?.()}</button>
    {/if}
  {/snippet}
</C.Trigger>
