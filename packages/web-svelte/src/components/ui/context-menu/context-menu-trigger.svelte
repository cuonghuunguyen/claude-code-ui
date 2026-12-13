<script lang="ts">
  import { ContextMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs, type ChildSnippet } from "../_attrs";

  /** Right-click / long-press area (renders a `<div>`); `child` replaces the element (React `render`). */
  type Props = { class?: string; disabled?: boolean; child?: ChildSnippet; children?: Snippet; [k: string]: unknown };
  let { class: className, child: render, children, ...rest }: Props = $props();
</script>

<M.Trigger {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "trigger"), ...(className ? { class: className } : {}) }}
    {#if render}
      {@render render({ props: attrs })}
    {:else}
      <div {...attrs}>{@render children?.()}</div>
    {/if}
  {/snippet}
</M.Trigger>
