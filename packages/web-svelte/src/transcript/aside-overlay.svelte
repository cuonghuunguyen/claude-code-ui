<script lang="ts">
  // Floating Aside overlay (docs/spec.md "Aside"): non-modal window over the owner session; full screen on a phone.
  import type { Snippet } from "svelte";
  import MinusIcon from "@lucide/svelte/icons/minus";
  import SquareArrowOutUpRightIcon from "@lucide/svelte/icons/square-arrow-out-up-right";
  import XIcon from "@lucide/svelte/icons/x";
  import { clampRect, resizeRect, type Rect, type ResizeEdge } from "@web/aside.ts";
  import { Badge } from "@/components/ui/badge";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { phone as phoneRune } from "@/lib/runes/narrow.svelte";

  interface Props {
    title: string;
    readOnly?: boolean;
    minimized: boolean;
    rect: Rect;
    /** Stacking index: chips of minimized popups stack by it. */
    index: number;
    id: string;
    onRect: (r: Rect) => void;
    /** Absent (the Assistant bubble's overlay): no minimize button. */
    onMinimize?: () => void;
    onRestore?: () => void;
    onClose: () => void;
    /** Absent: no Keep button. */
    onKeep?: () => void;
    /** GH-1243: moves the Aside into its own Popup window (wide screens; absent: no button). */
    onPopOut?: () => void;
    /** Pointer or focus entered the popup: raise it and make it the one Esc applies to. */
    onFocus: () => void;
    /** Discussion Point mode (docs/spec.md "Discussion mode"): the header says "Point: <excerpt>", the quote sits under it, no Keep as session, the footer holds Done and the outcome. */
    point?: { heading: string; quote?: string; footer?: Snippet };
    /** The Assistant bubble's overlay (docs/spec.md "Assistant: bubble"): own heading, test id and key handler, buttons before Close. */
    kind?: "aside" | "assistant";
    heading?: string;
    actions?: Snippet;
    onKeydown?: (e: KeyboardEvent) => void;
    children: Snippet;
  }

  let { title, readOnly, minimized, rect, index, id, onRect, onMinimize, onRestore, onClose, onKeep, onPopOut, onFocus, point, kind = "aside", heading: headingOverride, actions, onKeydown, children }: Props = $props();

  /** Resize handles: 6 px strips on the edges, 12 px squares on the corners (corners last: on top). */
  const EDGES: [ResizeEdge, string][] = [
    ["n", "inset-x-0 top-0 h-1.5 cursor-ns-resize"],
    ["s", "inset-x-0 bottom-0 h-1.5 cursor-ns-resize"],
    ["e", "inset-y-0 right-0 w-1.5 cursor-ew-resize"],
    ["w", "inset-y-0 left-0 w-1.5 cursor-ew-resize"],
    ["nw", "top-0 left-0 size-3 cursor-nwse-resize"],
    ["se", "right-0 bottom-0 size-3 cursor-nwse-resize"],
    ["ne", "top-0 right-0 size-3 cursor-nesw-resize"],
    ["sw", "bottom-0 left-0 size-3 cursor-nesw-resize"],
  ];

  const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });
  const phoneState = phoneRune();
  const phone = $derived(phoneState.current);
  let quoteOpen = $state(false);
  const heading = $derived(headingOverride ?? (point ? point.heading : t("session.asideOverlay.title", { title })));
  let drag: { x: number; y: number; from: Rect } | undefined;
  let resize: { x: number; y: number; from: Rect; edge: ResizeEdge } | undefined;
  const btn = "max-md:size-11";
</script>

{#if minimized}
  <Button type="button" variant="secondary" size="sm" data-aside-chip="true" data-aside-id={id} class="fixed right-3 z-40 max-w-64 max-md:h-11" style="bottom: calc({12 + index * 40}px + var(--assistant-bubble-top, 0px))" onclick={onRestore ?? (() => {})}>
    <span class="truncate">{heading}</span>
  </Button>
{:else}
  <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
  <section
    role="dialog"
    aria-modal="false"
    aria-label={heading}
    data-aside-overlay="true"
    data-point-popup={point ? "" : undefined}
    data-aside-id={id}
    data-assistant-overlay={kind === "assistant" ? "" : undefined}
    onkeydown={onKeydown}
    onpointerdowncapture={onFocus}
    onfocuscapture={onFocus}
    class={phone ? "fixed inset-0 z-40 flex flex-col overflow-hidden bg-background" : "fixed z-40 flex min-h-60 min-w-80 flex-col overflow-hidden rounded-lg border bg-background shadow-lg"}
    style={phone ? undefined : `left: ${rect.x}px; top: ${rect.y}px; width: ${rect.w}px; height: ${rect.h}px`}
  >
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <header
      class="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 max-md:flex-wrap {phone ? '' : 'cursor-move touch-none select-none'}"
      data-aside-handle="true"
      onpointerdown={(e) => {
        if (phone || (e.target as Element).closest("button")) return;
        drag = { x: e.clientX, y: e.clientY, from: rect };
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      }}
      onpointermove={(e) => {
        const d = drag;
        if (d) onRect(clampRect({ ...d.from, x: d.from.x + e.clientX - d.x, y: d.from.y + e.clientY - d.y }, viewport()));
      }}
      onpointerup={() => (drag = undefined)}
      onpointercancel={() => (drag = undefined)}
    >
      <span class="min-w-0 flex-1 truncate font-medium text-sm {point ? '' : 'max-md:basis-full'}">{heading}</span>
      {#if readOnly && !point && kind === "aside"}
        <Badge variant="secondary">{t("session.asideOverlay.readOnly")}</Badge>
      {/if}
      {#if !point && onKeep}
        <Button type="button" variant="secondary" size="sm" class="max-md:ml-auto max-md:h-11" onclick={onKeep}>
          {t("session.asideOverlay.keep")}
        </Button>
      {/if}
      {#if onPopOut && !point}
        <Button type="button" variant="ghost" size="icon-sm" class={btn} aria-label={t("app.popup.open")} title={t("app.popup.open")} data-testid="aside-popup-open" onclick={onPopOut}>
          <SquareArrowOutUpRightIcon />
        </Button>
      {/if}
      {@render actions?.()}
      {#if onMinimize}
        <Button type="button" variant="ghost" size="icon-sm" class={btn} aria-label={t("session.asideOverlay.minimizeLabel")} title={t("session.asideOverlay.minimize")} onclick={onMinimize}>
          <MinusIcon />
        </Button>
      {/if}
      <Button type="button" variant="ghost" size="icon-sm" class={btn} aria-label={kind === "assistant" ? t("assistant.bubble.close") : point ? t("session.point.closeLabel") : t("session.asideOverlay.closeLabel")} title={kind === "assistant" ? t("assistant.bubble.close") : point ? t("session.point.close") : t("session.asideOverlay.close")} data-testid={kind === "assistant" ? "assistant-bubble-close" : undefined} onclick={onClose}>
        <XIcon />
      </Button>
    </header>
    {#if point?.quote}
      <div class="flex shrink-0 flex-col gap-1 border-b bg-muted px-3 py-2" data-point-quote="true">
        <blockquote class="border-border border-l-2 pl-2 text-[13px] text-muted-foreground [overflow-wrap:anywhere] {quoteOpen ? '' : 'line-clamp-2'}">{point.quote}</blockquote>
        <button type="button" class="self-start rounded-sm text-[12px] text-foreground underline max-md:h-11 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring" aria-expanded={quoteOpen} onclick={() => (quoteOpen = !quoteOpen)}>
          {t(quoteOpen ? "session.point.quoteLess" : "session.point.quoteMore")}
        </button>
      </div>
    {/if}
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">{@render children()}</div>
    {@render point?.footer?.()}
    {#if !phone}
      {#each EDGES as [edge, cls] (edge)}
        <div
          aria-hidden="true"
          data-aside-resize={edge}
          class="absolute z-10 touch-none {cls}"
          onpointerdown={(e) => {
            e.preventDefault();
            resize = { x: e.clientX, y: e.clientY, from: rect, edge };
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          }}
          onpointermove={(e) => {
            const r = resize;
            if (r) onRect(resizeRect(r.from, r.edge, e.clientX - r.x, e.clientY - r.y));
          }}
          onpointerup={() => (resize = undefined)}
          onpointercancel={() => (resize = undefined)}
        ></div>
      {/each}
    {/if}
  </section>
{/if}
