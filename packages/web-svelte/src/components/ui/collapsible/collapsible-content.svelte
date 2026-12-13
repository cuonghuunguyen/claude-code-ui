<script lang="ts">
  import { Collapsible as C } from "bits-ui";
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { baseAttrs } from "../_attrs";

  /** Closed panel is not in the DOM (Base UI `keepMounted=false`); it stays until the exit animation ends. */
  type Props = Omit<HTMLAttributes<HTMLDivElement>, "children"> & { hiddenUntilFound?: boolean; children?: Snippet };
  let { class: className, children, ...rest }: Props = $props();
</script>

<C.Content data-slot="collapsible-content" {...(rest as Record<string, never>)}>
  {#snippet child({ props })}
    {#if !props.hidden}
      {@const style = `${props.style ?? ""};--collapsible-panel-height:var(--bits-collapsible-content-height,auto);--collapsible-panel-width:var(--bits-collapsible-content-width,auto)`}
      {@const attrs = { ...baseAttrs(props, "popup"), style, ...(className ? { class: className } : {}) }}
      <div {...attrs}>{@render children?.()}</div>
    {/if}
  {/snippet}
</C.Content>
