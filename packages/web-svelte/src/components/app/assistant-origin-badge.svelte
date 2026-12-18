<script lang="ts">
  // "Started or driven by Assistant" (docs/spec.md "Assistant: origin"): a 12px icon after a sidebar row's Engine tag, or a chip in the session header.
  import BotIcon from "@lucide/svelte/icons/bot";
  import { t } from "@/lib/runes/i18n.svelte";

  let { variant = "icon" }: { variant?: "icon" | "chip" } = $props();
</script>

{#if variant === "chip"}
  <span class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xs border-[0.5px] bg-muted px-1 text-[11px] text-muted-foreground" title={t("assistant.origin.badge")} data-testid="assistant-origin-badge">
    <BotIcon class="size-3" aria-hidden="true" />
    <span class="sr-only">{t("assistant.origin.badge")}</span>
    <span aria-hidden="true">{t("assistant.origin.chip")}</span>
  </span>
{:else}
  <span class="inline-flex shrink-0 text-muted-foreground" title={t("assistant.origin.badge")} data-testid="assistant-origin-icon">
    <BotIcon class="size-3" aria-hidden="true" />
    <span class="sr-only">{t("assistant.origin.badge")}</span>
  </span>
{/if}
