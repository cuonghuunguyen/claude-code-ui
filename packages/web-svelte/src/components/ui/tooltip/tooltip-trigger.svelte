<script lang="ts">
  import { Tooltip } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs, type ChildSnippet } from "../_attrs";

  /** Renders a `<button>`; pass `child` (React `render`) to put the trigger props on your own element. */
  type Props = { class?: string; child?: ChildSnippet; children?: Snippet; [k: string]: unknown };
  let { class: className, child: render, children, ...rest }: Props = $props();
</script>

<Tooltip.Trigger data-slot="tooltip-trigger" {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "trigger"), ...(className ? { class: className } : {}) }}
    {#if render}
      {@render render({ props: attrs })}
    {:else}
      <button {...attrs}>{@render children?.()}</button>
    {/if}
  {/snippet}
</Tooltip.Trigger>
