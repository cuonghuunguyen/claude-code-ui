<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";
  import Brain from "@lucide/svelte/icons/brain";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";
  import { CollapsibleTrigger } from "../../ui/collapsible";
  import { Shimmer } from "../shimmer";
  import { useReasoning } from "./context";

  type Props = Omit<ComponentProps<typeof CollapsibleTrigger>, "children"> & {
    children?: Snippet;
    /** Replaces the default message (React `getThinkingMessage`). */
    thinkingMessage?: Snippet<[{ isStreaming: boolean; duration?: number }]>;
  };
  let { class: className, children, thinkingMessage, ...rest }: Props = $props();
  const r = useReasoning();
</script>

<CollapsibleTrigger class={cn("flex w-full items-center gap-2 text-muted-foreground text-sm transition-colors hover:text-foreground", className)} {...rest}>
  {#if children}
    {@render children()}
  {:else}
    <Brain class="size-4" />
    {#if thinkingMessage}
      {@render thinkingMessage({ isStreaming: r.isStreaming, duration: r.duration })}
    {:else if r.isStreaming || r.duration === 0}
      <Shimmer duration={1} text={t("session.ai.thinking")} />
    {:else if r.duration === undefined}
      <p>{t("session.ai.thoughtFewSeconds")}</p>
    {:else}
      <p>{t("session.ai.thoughtSeconds", { count: r.duration })}</p>
    {/if}
    <ChevronDown class={cn("size-4 transition-transform", r.isOpen ? "rotate-180" : "rotate-0")} />
  {/if}
</CollapsibleTrigger>
