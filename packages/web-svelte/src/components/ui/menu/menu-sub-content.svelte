<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs, positionerAttrs } from "../_attrs";

  /** Portal + Positioner + Popup of a submenu. */
  type Props = { class?: string; positionerClass?: string; sideOffset?: number; alignOffset?: number; collisionPadding?: number; children?: Snippet; [k: string]: unknown };
  let { class: className, positionerClass = "isolate z-50", sideOffset = 0, alignOffset = 0, collisionPadding, children, ...rest }: Props = $props();
</script>

<M.Portal>
  <M.SubContent {sideOffset} {alignOffset} {collisionPadding} {...rest}>
    {#snippet child({ wrapperProps, props })}
      {@const positioner = positionerAttrs(wrapperProps, props, positionerClass)}
      {@const popup = { ...baseAttrs(props, "popup"), ...(className ? { class: className } : {}) }}
      <div {...positioner}>
        <div {...popup}>{@render children?.()}</div>
      </div>
    {/snippet}
  </M.SubContent>
</M.Portal>
