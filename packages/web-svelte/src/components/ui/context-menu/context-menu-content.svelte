<script lang="ts">
  import { ContextMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";
  import { clampToViewport } from "../_clamp";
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
    /** Anchor element instead of the trigger (Base UI Positioner `anchor`). */
    anchor?: HTMLElement | null;
    finalFocus?: FocusTarget;
    ref?: HTMLElement | null;
    children?: Snippet;
    [k: string]: unknown;
  };
  let { class: className, positionerClass = "isolate z-50", side = "bottom", align = "center", sideOffset = 0, alignOffset = 0, collisionPadding, anchor, finalFocus, ref = $bindable(null), children, ...rest }: Props = $props();
</script>

<M.Portal>
  <M.Content bind:ref {side} {align} {sideOffset} {alignOffset} {collisionPadding} customAnchor={anchor ?? null} onCloseAutoFocus={focusHandler(finalFocus)} {...rest}>
    {#snippet child({ wrapperProps, props })}
      {@const positioner = positionerAttrs(wrapperProps, props, positionerClass)}
      {@const popup = { ...baseAttrs(props, "popup"), ...(className ? { class: className } : {}) }}
      <div {...positioner} use:clampToViewport={collisionPadding ?? 5}>
        <div {...popup}>{@render children?.()}</div>
      </div>
    {/snippet}
  </M.Content>
</M.Portal>
