<script lang="ts">
  import { Combobox as C } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs, positionerAttrs } from "../_attrs";
  import { getRoot } from "./context";

  /** Portal + Positioner + Popup, anchored to the `ComboboxTrigger` (the input lives inside the popup). */
  type Props = {
    class?: string;
    positionerClass?: string;
    side?: "top" | "bottom" | "left" | "right";
    align?: "start" | "center" | "end";
    sideOffset?: number;
    alignOffset?: number;
    collisionPadding?: number;
    children?: Snippet;
    [k: string]: unknown;
  };
  let { class: className, positionerClass = "isolate z-50", side = "bottom", align = "center", sideOffset = 0, alignOffset = 0, collisionPadding, children, ...rest }: Props = $props();
  const root = getRoot();
</script>

<C.Portal>
  <C.Content {side} {align} {sideOffset} {alignOffset} {collisionPadding} customAnchor={root?.trigger ?? null} {...rest}>
    {#snippet child({ wrapperProps, props, open })}
      {@const positioner = positionerAttrs(wrapperProps, props, positionerClass)}
      {@const popup = { ...baseAttrs({ ...props, "data-state": open ? "open" : "closed" }, "popup"), ...(className ? { class: className } : {}), ...(rest.role ? { role: rest.role as string } : {}) }}
      <div {...positioner}>
        <div {...popup}>{@render children?.()}</div>
      </div>
    {/snippet}
  </C.Content>
</C.Portal>
