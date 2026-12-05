<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";
  import type { ChildSnippet } from "../_attrs";

  type Props = HTMLAttributes<HTMLDivElement> & { child?: ChildSnippet; children?: Snippet };
  let { class: className, child, children, ...rest }: Props = $props();
  const attrs = $derived({
    ...rest,
    "data-slot": "button-group-text",
    class: cn("flex items-center gap-2 rounded-lg border bg-muted px-2.5 text-sm font-medium [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4", className),
  });
</script>

{#if child}
  {@render child({ props: attrs })}
{:else}
  <div {...attrs}>{@render children?.()}</div>
{/if}
