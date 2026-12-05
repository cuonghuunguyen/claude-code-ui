<script lang="ts">
  import { cn } from "@web/lib/utils";
  import Skeleton from "./skeleton.svelte";

  /** A title that is still a placeholder: a skeleton bar, with the placeholder text kept for screen readers. */
  let { title, class: className }: { title: string; class?: string } = $props();
</script>

<span class="flex min-w-0 flex-1 items-center">
  <Skeleton class={cn("h-3 w-24 max-w-full", className)} data-testid="title-skeleton" />
  <span class="sr-only">{title}</span>
</span>
