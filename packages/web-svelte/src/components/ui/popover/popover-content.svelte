<script lang="ts">
  import { Popover as P } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs, focusHandler, positionerAttrs, type FocusTarget } from "../_attrs";

  /** Portal + Positioner + Popup. `positionerClass` = Base UI `Positioner className` (default `isolate z-50`); `class` = Popup className. */
  type Props = {
    class?: string;
    positionerClass?: string;
    side?: "top" | "bottom" | "left" | "right";
    align?: "start" | "center" | "end";
    sideOffset?: number;
    alignOffset?: number;
    collisionPadding?: number;
    anchor?: HTMLElement | null;
    initialFocus?: FocusTarget;
    finalFocus?: FocusTarget;
    ref?: HTMLElement | null;
    children?: Snippet;
    [k: string]: unknown;
  };
  let { class: className, positionerClass = "isolate z-50", side = "bottom", align = "center", sideOffset = 0, alignOffset = 0, collisionPadding, anchor, initialFocus, finalFocus, ref = $bindable(null), children, ...rest }: Props = $props();
</script>

<P.Portal>
  <P.Content bind:ref {side} {align} {sideOffset} {alignOffset} {collisionPadding} customAnchor={anchor ?? null} onOpenAutoFocus={focusHandler(initialFocus)} onCloseAutoFocus={focusHandler(finalFocus)} {...rest}>
    {#snippet child({ wrapperProps, props })}
      {@const positioner = positionerAttrs(wrapperProps, props, positionerClass)}
      {@const popup = { ...baseAttrs(props, "popup"), ...(className ? { class: className } : {}) }}
      <div {...positioner}>
        <div {...popup}>{@render children?.()}</div>
      </div>
    {/snippet}
  </P.Content>
</P.Portal>
