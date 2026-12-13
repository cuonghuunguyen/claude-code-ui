<script lang="ts">
  import { Tooltip } from "bits-ui";
  import type { Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { baseAttrs, positionerAttrs, stripTransform } from "../_attrs";

  type Props = {
    class?: string;
    side?: "top" | "bottom" | "left" | "right";
    sideOffset?: number;
    align?: "start" | "center" | "end";
    alignOffset?: number;
    children?: Snippet;
    [k: string]: unknown;
  };
  let { class: className, side = "top", sideOffset = 4, align = "center", alignOffset = 0, children, ...rest }: Props = $props();
</script>

<Tooltip.Portal>
  <Tooltip.Content {side} {sideOffset} {align} {...rest}>
    {#snippet child({ wrapperProps, props, open })}
      {@const positioner = positionerAttrs(wrapperProps, props, "isolate z-50")}
      {@const popup = {
        ...baseAttrs({ ...props, "data-state": open ? "open" : "closed" }, "popup"),
        "data-slot": "tooltip-content",
        class: cn(
          "z-50 inline-flex w-fit max-w-xs origin-(--transform-origin) items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs text-background has-data-[slot=kbd]:pr-1.5 data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-sm data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className,
        ),
      }}
      <div {...positioner}>
        <div {...popup}>
          {@render children?.()}
          <Tooltip.Arrow>
            {#snippet child({ props: arrow })}
              <div
                {...arrow}
                style={stripTransform(arrow.style)}
                class="z-50 size-2.5 translate-y-[calc(-50%-2px)] rotate-45 rounded-[2px] bg-foreground fill-foreground data-[side=bottom]:top-1 data-[side=inline-end]:top-1/2! data-[side=inline-end]:-left-1 data-[side=inline-end]:-translate-y-1/2 data-[side=inline-start]:top-1/2! data-[side=inline-start]:-right-1 data-[side=inline-start]:-translate-y-1/2 data-[side=left]:top-1/2! data-[side=left]:-right-1 data-[side=left]:-translate-y-1/2 data-[side=right]:top-1/2! data-[side=right]:-left-1 data-[side=right]:-translate-y-1/2 data-[side=top]:-bottom-2.5"
              ></div>
            {/snippet}
          </Tooltip.Arrow>
        </div>
      </div>
    {/snippet}
  </Tooltip.Content>
</Tooltip.Portal>
