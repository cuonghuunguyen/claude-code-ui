<script lang="ts">
  import type { Snippet } from "svelte";
  import { cn } from "@web/lib/utils";

  // title: a long name is cut at max-w-40; hover shows it whole. `dataRef`: the `data-ref` the context menu reads.
  let { children, class: className, title, dataRef }: { children: Snippet; class?: string; title?: string; dataRef?: string } = $props();
</script>

<span class={cn("inline-flex min-w-0 max-w-40 shrink-0 items-center gap-0.5 overflow-hidden rounded border px-1 text-xs", className)} {title} data-testid="commit-ref" data-ref={dataRef}>
  {@render children()}
</span>
