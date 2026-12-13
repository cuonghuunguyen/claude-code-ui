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
  let { class: className, positionerClass = "isolate z-50", side, align, sideOffset, alignOffset, collisionPadding, anchor, finalFocus, ref = $bindable(null), children, ...rest }: Props = $props();
  // Base UI ContextMenu Positioner defaults: align start; with no `side` and an align other than center the popup sits 2px right of and 5px above the pointer (alignOffset 2, sideOffset -5).
  const preset = $derived(!side && align !== "center");
  const place = $derived({
    side: side ?? "bottom",
    align: align ?? "start",
    alignOffset: alignOffset ?? 0,
    sideOffset: sideOffset ?? (preset ? -5 : 0),
  });
  // bits-ui does not apply `alignOffset` to a pointer-anchored popup placed below the point (the x offset is lost), so the default 2px is a margin of the positioner.
  const margin = $derived(alignOffset === undefined && preset ? "margin-left:2px" : undefined);
</script>

<M.Portal>
  <M.Content bind:ref {...place} {collisionPadding} customAnchor={anchor ?? null} onCloseAutoFocus={focusHandler(finalFocus)} {...rest}>
    {#snippet child({ wrapperProps, props })}
      {@const positioner = positionerAttrs(wrapperProps, props, positionerClass)}
      {@const popup = { ...baseAttrs(props, "popup"), ...(className ? { class: className } : {}) }}
      <div {...positioner} style={margin ? `${positioner.style};${margin}` : positioner.style} use:clampToViewport={collisionPadding ?? 5}>
        <div {...popup}>{@render children?.()}</div>
      </div>
    {/snippet}
  </M.Content>
</M.Portal>
