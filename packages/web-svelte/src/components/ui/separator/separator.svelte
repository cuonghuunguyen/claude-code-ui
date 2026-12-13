<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";

  type Props = HTMLAttributes<HTMLDivElement> & { orientation?: "horizontal" | "vertical" };
  let { class: className, orientation = "horizontal", ...rest }: Props = $props();
</script>

<div
  role="separator"
  aria-orientation={orientation === "vertical" ? "vertical" : undefined}
  data-slot="separator"
  data-orientation={orientation}
  data-horizontal={orientation === "horizontal" ? "" : undefined}
  data-vertical={orientation === "vertical" ? "" : undefined}
  class={cn("shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch", className)}
  {...rest}
></div>
