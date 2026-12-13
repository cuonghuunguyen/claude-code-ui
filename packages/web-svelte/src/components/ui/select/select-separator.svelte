<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";

  let { class: className, ...rest }: HTMLAttributes<HTMLDivElement> = $props();
</script>

<div role="separator" data-slot="select-separator" class={cn("pointer-events-none -mx-1 my-1 h-px bg-border", className)} {...rest}></div>
