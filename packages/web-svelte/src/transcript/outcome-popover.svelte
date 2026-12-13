<script lang="ts">
  // The outcome of a Point in a card over its highlight or its Whole-reply chip (docs/spec.md "Discussion mode").
  import { untrack } from "svelte";
  import SquareArrowOutUpRightIcon from "@lucide/svelte/icons/square-arrow-out-up-right";
  import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
  import { menuPosition } from "@web/selection-menu.ts";
  import { RING } from "@web/ring.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { portal } from "@/markdown/portal";
  import MessageResponse from "@/markdown/message-response.svelte";
  import StatusIcon from "./outcome-popover-status-icon.svelte";

  interface Props {
    point: DiscussionPoint;
    rect: DOMRect;
    discussion: Discussion;
    request: (m: Record<string, unknown>) => Promise<unknown>;
    onOpen: () => void;
    onClose: (escape?: boolean) => void;
    onNotice?: (m: string) => void;
    keep: () => void;
    /** The pointer left the card (a card opened by hover closes). */
    onLeave?: () => void;
    /** Move focus into the card (a click or tap); a hover does not take the focus. */
    focusOnOpen?: boolean;
    /** An element of the card's tab (the card itself is portaled to body): tells whether that tab is on screen. */
    host?: Element;
  }

  /** The outcome of a Point over its highlight: status, outcome, Open discussion, Skip or Include. Esc closes. */
  let { point: p, rect, discussion: d, request, onOpen, onClose, onNotice, keep, onLeave, focusOnOpen = true, host }: Props = $props();
  let ref = $state<HTMLDivElement>();
  const coarse = !!window.matchMedia?.("(pointer: coarse)").matches;

  $effect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose(true));
    const down = (e: Event) => !ref?.contains(e.target as Node) && onClose();
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down, true);
    if (untrack(() => focusOnOpen)) ref?.focus();
    return () => (window.removeEventListener("keydown", key, true), window.removeEventListener("pointerdown", down, true));
  });

  // The card is portaled to body: when its tab is hidden (display: none, the tab stays mounted) the card would stay drawn over the shown tab, so it closes.
  $effect(() => {
    if (!host || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => host.checkVisibility?.() === false && onClose());
    ro.observe(host);
    return () => ro.disconnect();
  });

  const place = $derived(menuPosition(rect, { width: window.innerWidth, height: window.innerHeight }, true, 360));
  const style = $derived(coarse && window.innerWidth < 640 ? "left: 16px; right: 16px; bottom: 16px;" : `left: ${place.left}px; top: ${place.top}px; transform: ${place.transform};`);
  const run = (type: string, extra: Record<string, unknown> = {}) => request({ type, id: d.id, pointId: p.id, ...extra }).then(() => onClose(), (e: Error) => void onNotice?.(e.message));
</script>

<div
  bind:this={ref}
  use:portal
  role="dialog"
  aria-label={t(`app.discussion.status.${p.status}`)}
  tabindex={-1}
  data-testid="outcome-popover"
  onpointerenter={keep}
  onpointerleave={onLeave}
  class="fixed z-50 flex w-[min(360px,calc(100vw-32px))] flex-col gap-2 rounded-lg bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-border outline-none {coarse ? 'max-sm:inset-x-4 max-sm:bottom-4 max-sm:top-auto max-sm:w-auto max-sm:translate-x-0' : ''}"
  {style}
>
  <p class="flex items-center gap-2 text-[13px] font-[530]">
    <StatusIcon status={p.status} />
    {t(`app.discussion.status.${p.status}`)}
  </p>
  {#if p.status === "done" && p.outcome}
    <MessageResponse class="text-sm leading-[1.6] [overflow-wrap:anywhere]" children={p.outcome} />
  {:else if p.status === "failed"}
    <p class="text-[13px] text-destructive">{t("app.discussion.failed", { reason: p.error ?? "" })}</p>
  {:else if p.status === "open"}
    <p class="text-[13px] text-muted-foreground">{t("app.discussion.noOutcome")}</p>
  {/if}
  <div class="flex flex-wrap gap-2">
    <Button size="sm" variant="secondary" class="max-md:h-11 {RING}" onclick={onOpen}>
      <SquareArrowOutUpRightIcon aria-hidden="true" />
      {t("app.discussion.openPoint")}
    </Button>
    {#if p.status !== "summarizing"}
      <Button size="sm" variant="ghost" class="max-md:h-11 {RING}" onclick={() => void run("discussion.skip", { skipped: p.status !== "skipped" })}>
        {t(p.status === "skipped" ? "app.discussion.include" : "app.discussion.skip")}
      </Button>
    {/if}
  </div>
</div>
