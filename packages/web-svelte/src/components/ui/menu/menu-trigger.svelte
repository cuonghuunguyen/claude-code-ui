<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs, type ChildSnippet } from "../_attrs";

  /** `openOnHover` / `delay` (Base UI) are not supported by bits-ui: accepted and ignored. */
  type Props = { class?: string; disabled?: boolean; openOnHover?: boolean; delay?: number; child?: ChildSnippet; children?: Snippet; [k: string]: unknown };
  let { class: className, child: render, children, openOnHover: _h, delay: _d, ...rest }: Props = $props();
</script>

<M.Trigger {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "trigger"), ...(className ? { class: className } : {}) }}
    {#if render}
      {@render render({ props: attrs })}
    {:else}
      <button {...attrs}>{@render children?.()}</button>
    {/if}
  {/snippet}
</M.Trigger>
