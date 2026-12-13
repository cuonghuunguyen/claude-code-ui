<script lang="ts" module>
  import type { PointDraft } from "@web/aside.ts";
  import { anchorOf } from "@web/text-anchor.ts";

  const TEXT = '[data-testid="assistant-text"]';
  type Target = { ownerId: string; draft: PointDraft; rect: DOMRect };

  /** The selection inside one turn-end reply, as a draft Point; undefined elsewhere (a selection across two replies, in a user message, a tool card). */
  export function selectionDraft(): Target | undefined {
    const sel = document.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    const from = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest(TEXT);
    const to = (range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement)?.closest(TEXT);
    const wrap = from?.closest<HTMLElement>("[data-discuss-part]");
    if (!from || from !== to || !wrap) return;
    const anchor = anchorOf(range, from);
    if (!anchor) return;
    return { ownerId: wrap.dataset.discussOwner!, draft: { partId: wrap.dataset.discussPart!, title: wrap.dataset.discussTitle ?? "", anchor }, rect: range.getBoundingClientRect() };
  }
</script>

<script lang="ts">
  import MessagesSquareIcon from "@lucide/svelte/icons/messages-square";
  import { menuPosition } from "@web/selection-menu.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Floating "Discuss" next to a selection inside a turn-end reply (beside the Quote button). `onDiscuss` gets the draft. */
  let { onDiscuss }: { onDiscuss: (ownerId: string, draft: PointDraft) => void } = $props();
  let shown = $state.raw<Target>();

  $effect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const change = () => {
      clearTimeout(timer);
      timer = setTimeout(() => (shown = selectionDraft()), 150);
    };
    document.addEventListener("selectionchange", change);
    return () => (document.removeEventListener("selectionchange", change), clearTimeout(timer));
  });
  $effect(() => {
    if (!shown) return;
    const hide = () => (shown = undefined);
    const down = (e: Event) => !(e.target as Element | null)?.closest?.('[data-testid="discuss-selection"]') && hide();
    document.addEventListener("scroll", hide, { capture: true, passive: true });
    window.addEventListener("pointerdown", down, true);
    return () => (document.removeEventListener("scroll", hide, true), window.removeEventListener("pointerdown", down, true));
  });

  const coarse = $derived(shown ? !!window.matchMedia?.("(pointer: coarse)").matches : false);
  const place = $derived(shown ? menuPosition(shown.rect, { width: window.innerWidth, height: window.innerHeight }, coarse) : undefined);
</script>

{#if shown && place}
  <!-- Beside the Quote button, which sits centered on the selection. -->
  <Button
    size="sm"
    variant="secondary"
    data-testid="discuss-selection"
    class="fixed z-50 shadow-md pointer-coarse:min-h-11 {coarse ? 'min-h-11 px-4' : ''}"
    style="left: {place.left + (coarse ? 112 : 92)}px; top: {place.top}px; transform: {place.transform};"
    onpointerdown={(e) => e.preventDefault()}
    onmousedown={(e) => e.preventDefault()}
    onclick={() => {
      onDiscuss(shown!.ownerId, shown!.draft);
      shown = undefined;
    }}
  >
    <MessagesSquareIcon />
    {t("app.discussion.selectionButton")}
  </Button>
{/if}
