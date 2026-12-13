<script lang="ts">
  import type { ComponentProps } from "svelte";
  import { cn } from "@web/lib/utils";
  import Separator from "../separator/separator.svelte";

  let { class: className, orientation = "vertical", ...rest }: ComponentProps<typeof Separator> = $props();
</script>

<Separator
  data-slot="button-group-separator"
  {orientation}
  class={cn("relative self-stretch bg-input data-horizontal:mx-px data-horizontal:w-auto data-vertical:my-px data-vertical:h-auto", className)}
  {...rest}
/>
