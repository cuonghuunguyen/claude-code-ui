<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { CollapsibleContent } from "../../ui/collapsible";

  type Props = Omit<ComponentProps<typeof CollapsibleContent>, "children"> & { children?: Snippet };
  let { children, class: className, ...rest }: Props = $props();
</script>

<CollapsibleContent
  class={cn("data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top-2 data-[state=open]:slide-in-from-top-2 text-popover-foreground outline-none data-[state=closed]:animate-out data-[state=open]:animate-in", className)}
  {...rest}
>
  <div class="mt-4 space-y-2 border-muted border-l-2 pl-4">{@render children?.()}</div>
</CollapsibleContent>
