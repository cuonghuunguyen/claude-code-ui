<!-- // Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import ArrowDown from "@lucide/svelte/icons/arrow-down";
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";
  import { Button } from "../../ui/button";
  import { StickToBottomContext } from "./context";

  let { class: className, ...rest }: ComponentProps<typeof Button> = $props();
  const stb = StickToBottomContext.get();
  if (!stb) throw new Error("ConversationScrollButton must be used within Conversation");
</script>

{#if !stb.isAtBottom}
  <Button
    class={cn("absolute bottom-4 left-[50%] translate-x-[-50%] rounded-full dark:bg-background dark:hover:bg-muted pointer-coarse:size-11", className)}
    aria-label={t("session.ai.scrollBottom")}
    onclick={() => stb.scrollToBottom()}
    size="icon"
    type="button"
    variant="outline"
    {...rest}
  >
    <ArrowDown class="size-4" />
  </Button>
{/if}
