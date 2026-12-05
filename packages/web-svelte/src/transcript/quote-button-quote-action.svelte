<script lang="ts">
  import TextQuoteIcon from "@lucide/svelte/icons/text-quote";
  import { QUOTABLE, quoteText, selectedQuote } from "@web/quote.ts";
  import { MessageAction } from "@/components/ai-elements/message";
  import { QuoteContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Hover "Quote": the selection inside this message, else the whole message (cut at the cap). */
  let { text }: { text: string } = $props();
  const quote = QuoteContext.get();
</script>

{#if quote}
  <MessageAction
    title={t("session.quote.button")}
    label={t("session.quote.label")}
    class="pointer-coarse:size-11"
    onpointerdown={(e) => e.preventDefault()}
    onmousedown={(e) => e.preventDefault()}
    onclick={(e) => quote(selectedQuote(e.currentTarget.closest(QUOTABLE) ?? undefined)?.quote ?? quoteText(text))}
  >
    <TextQuoteIcon />
  </MessageAction>
{/if}
