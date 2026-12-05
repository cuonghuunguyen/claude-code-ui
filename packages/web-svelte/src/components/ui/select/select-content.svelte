<script lang="ts">
  import { Select as S } from "bits-ui";
  import type { Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { baseAttrs, positionerAttrs } from "../_attrs";

  type Props = {
    class?: string;
    side?: "top" | "bottom" | "left" | "right";
    sideOffset?: number;
    align?: "start" | "center" | "end";
    alignOffset?: number;
    /** Accepted for API parity; bits-ui always positions below/above the trigger (no item alignment). */
    alignItemWithTrigger?: boolean;
    /** Pinned to the bottom edge of the popup: stays visible while the items scroll; not an option. */
    footer?: Snippet;
    children?: Snippet;
    [k: string]: unknown;
  };
  let { class: className, side = "bottom", sideOffset = 4, align = "center", alignOffset = 0, alignItemWithTrigger = true, footer, children, ...rest }: Props = $props();
</script>

<S.Portal>
  <S.Content {side} {sideOffset} {align} {alignOffset} collisionPadding={16} {...rest}>
    {#snippet child({ wrapperProps, props, open })}
      {@const positioner = positionerAttrs(wrapperProps, props, "isolate z-50")}
      {@const popup = {
        ...baseAttrs({ ...props, "data-state": open ? "open" : "closed" }, "popup"),
        "data-slot": "select-content",
        "data-align-trigger": alignItemWithTrigger,
        class: cn(
          "relative isolate z-50 max-h-(--available-height) w-(--anchor-width) min-w-36 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-2xl border bg-popover text-popover-foreground shadow-floating duration-100 data-[align-trigger=true]:animate-none data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className,
        ),
      }}
      <div {...positioner}>
        <div {...popup}>
          {@render children?.()}
          {#if footer}
            <div data-slot="select-footer" class="sticky -bottom-0.5 z-10 -mx-0.5 -mb-0.5 border-t bg-popover px-0.5 pt-0.5 pb-0.5">{@render footer()}</div>
          {/if}
        </div>
      </div>
    {/snippet}
  </S.Content>
</S.Portal>
