<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { CollapsibleContent } from "../../ui/collapsible";

  type Props = Omit<ComponentProps<typeof CollapsibleContent>, "children"> & { children?: Snippet };
  let { class: className, children, ...rest }: Props = $props();
</script>

<CollapsibleContent
  class={cn(
    "data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top-2 data-[state=open]:slide-in-from-top-2 space-y-2 pt-1 text-popover-foreground outline-none data-[state=closed]:animate-out data-[state=open]:animate-in motion-reduce:animate-none",
    className,
  )}
  {...rest}
>{@render children?.()}</CollapsibleContent>
