<!-- // Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";
  import type { StickToBottom } from "@/lib/stick-to-bottom.svelte";
  import { StickToBottomContext } from "./context";

  type Props = Omit<HTMLAttributes<HTMLDivElement>, "children"> & { scrollClass?: string; children?: Snippet<[StickToBottom]> };
  let { class: className, scrollClass, children, ...rest }: Props = $props();
  const stb = StickToBottomContext.get();
  if (!stb) throw new Error("ConversationContent must be used within Conversation");
</script>

<div {@attach stb.scrollRef} style="height:100%;width:100%;scrollbar-gutter:stable both-edges" class={scrollClass}>
  <div {@attach stb.contentRef} class={cn("flex flex-col gap-3 p-4", className)} {...rest}>
    {@render children?.(stb)}
  </div>
</div>
