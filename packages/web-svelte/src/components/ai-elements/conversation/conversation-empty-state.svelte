<!-- // Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";

  type Props = Omit<HTMLAttributes<HTMLDivElement>, "title"> & { title?: string; description?: string; icon?: Snippet; children?: Snippet };
  let { class: className, title = "No messages yet", description = "Start a conversation to see messages here", icon, children, ...rest }: Props = $props();
</script>

<div class={cn("flex size-full flex-col items-center justify-center gap-3 p-8 text-center", className)} {...rest}>
  {#if children}
    {@render children()}
  {:else}
    {#if icon}<div class="text-muted-foreground">{@render icon()}</div>{/if}
    <div class="space-y-1">
      <h3 class="font-medium text-sm">{title}</h3>
      {#if description}<p class="text-muted-foreground text-sm">{description}</p>{/if}
    </div>
  {/if}
</div>
