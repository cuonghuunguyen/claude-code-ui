<script lang="ts">
  import TextQuoteIcon from "@lucide/svelte/icons/text-quote";
  import { selectedQuote, selectionTarget } from "@web/quote.ts";
  import { menuPosition } from "@web/selection-menu.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Floating "Quote" next to a selection inside one timeline message (VS Code plan-review "Add Comment" pattern). */
  let { onQuote }: { onQuote: (quote: string) => void } = $props();
  let shown = $state.raw<{ quote: string; rect: DOMRect }>();

  $effect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      clearTimeout(timer);
      if (!selectionTarget()) return void (shown = undefined);
      timer = setTimeout(() => (shown = selectedQuote()), 150);
    };
    document.addEventListener("selectionchange", onChange);
    return () => (document.removeEventListener("selectionchange", onChange), clearTimeout(timer));
  });

  $effect(() => {
    if (!shown) return;
    const hide = () => (shown = undefined);
    // Esc stops the turn only from the timeline or the body; elsewhere (dialog, prompt box) it keeps its own meaning.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const f = document.activeElement;
      if (!f || f === document.body || f.closest(".timeline")) e.preventDefault();
      hide();
    };
    const down = (e: Event) => !(e.target as Element | null)?.closest?.('[data-testid="quote-button"]') && hide();
    const focus = (e: Event) => !(e.target as Element | null)?.closest?.('.timeline, [data-testid="quote-button"]') && hide();
    // ponytail: hides on any scroll, also the follow-output scroll of a streaming turn; reposition instead if users select text while pinned to the bottom.
    document.addEventListener("scroll", hide, { capture: true, passive: true });
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("focusin", focus);
    return () => {
      window.removeEventListener("focusin", focus);
      document.removeEventListener("scroll", hide, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", down, true);
    };
  });

  const coarse = $derived(shown ? !!window.matchMedia?.("(pointer: coarse)").matches : false);
  const place = $derived(shown ? menuPosition(shown.rect, { width: window.innerWidth, height: window.innerHeight }, coarse) : undefined);
</script>

{#if shown && place}
  <Button
    size="sm"
    variant="secondary"
    data-testid="quote-button"
    class="fixed z-50 shadow-md pointer-coarse:min-h-11 {coarse ? 'min-h-11 px-4' : ''}"
    style="left: {place.left}px; top: {place.top}px; transform: {place.transform};"
    onpointerdown={(e) => e.preventDefault()}
    onmousedown={(e) => e.preventDefault()}
    onclick={() => {
      onQuote(shown!.quote);
      shown = undefined;
    }}
  >
    <TextQuoteIcon />
    {t("session.quote.button")}
  </Button>
{/if}
