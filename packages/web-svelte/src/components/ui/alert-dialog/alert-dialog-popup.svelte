<script lang="ts">
  import { AlertDialog as D } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs, focusHandler, type FocusTarget } from "../_attrs";

  type Props = {
    class?: string;
    /** Focus target on open: element | () => element | true (default) | false. */
    initialFocus?: FocusTarget;
    /** Focus target on close: element | () => element | true (default) | false. */
    finalFocus?: FocusTarget;
    ref?: HTMLElement | null;
    children?: Snippet;
    [k: string]: unknown;
  };
  let { class: className, initialFocus, finalFocus, ref = $bindable(null), children, ...rest }: Props = $props();
</script>

<D.Content bind:ref onOpenAutoFocus={focusHandler(initialFocus)} onCloseAutoFocus={focusHandler(finalFocus)} {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "popup"), ...(className ? { class: className } : {}) }}
    <div {...attrs}>{@render children?.()}</div>
  {/snippet}
</D.Content>
