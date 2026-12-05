<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";

  let { class: className, ...rest }: HTMLAttributes<HTMLSpanElement> = $props();
</script>

<!-- Loading placeholder (shadcn Skeleton as a span: valid inside buttons). Decorative. -->
<span data-slot="skeleton" aria-hidden="true" class={cn("block animate-pulse rounded-md bg-foreground/10 motion-reduce:animate-none", className)} {...rest}></span>
