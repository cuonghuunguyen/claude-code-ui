<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import Search from "@lucide/svelte/icons/search";
  import { cn } from "@web/lib/utils";
  import { CollapsibleTrigger } from "../../ui/collapsible";

  type Props = Omit<ComponentProps<typeof CollapsibleTrigger>, "children"> & { title: string; children?: Snippet };
  let { children, class: className, title, ...rest }: Props = $props();
</script>

<CollapsibleTrigger class={cn("group", className)} {...rest}>
  {#if children}
    {@render children()}
  {:else}
    <div class="flex w-full cursor-pointer items-center gap-2 text-muted-foreground text-sm transition-colors hover:text-foreground">
      <Search class="size-4" />
      <p class="text-sm">{title}</p>
      <ChevronDown class="size-4 transition-transform group-data-[state=open]:rotate-180" />
    </div>
  {/if}
</CollapsibleTrigger>
