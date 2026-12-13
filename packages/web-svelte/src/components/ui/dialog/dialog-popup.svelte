<script lang="ts">
  import { Dialog as D } from "bits-ui";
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
  // Base UI keeps a focus that already sits inside the popup (an `autoFocus` field); bits-ui moves it to the first tabbable (the close button): put it back after that move.
  // (`preventDefault` on the event would keep it too, but also stops Escape from closing the dialog.)
  const openFocus = (e: Event) => {
    if (initialFocus !== undefined) return focusHandler(initialFocus)?.(e);
    const kept = document.activeElement;
    if (kept instanceof HTMLElement && ref?.contains(kept) && kept !== ref) queueMicrotask(() => kept.isConnected && kept.focus());
  };
</script>

<D.Content bind:ref onOpenAutoFocus={openFocus} onCloseAutoFocus={focusHandler(finalFocus)} {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "popup"), ...(className ? { class: className } : {}) }}
    <div {...attrs}>{@render children?.()}</div>
  {/snippet}
</D.Content>
