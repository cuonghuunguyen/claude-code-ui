<script lang="ts">
  // A reply with excerpt Points (docs/spec.md "Discussion mode"): paints them, opens the outcome popover on hover (fine pointer) or tap, and offers Discuss on a selection.
  // React shows the reply at once and loads the highlights with the chunk (Suspense fallback = children): lazy-load this file with `{#await import()}` and render the children as the pending branch.
  import { untrack, type Snippet } from "svelte";
  import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
  import { clear, highlightsSupported, paint, pointAt, setMissing, type Painted } from "@web/point-highlights.ts";
  import { resolve } from "@web/text-anchor.ts";
  import OutcomePopover from "./outcome-popover.svelte";

  interface Props {
    ownerId: string;
    partId: string;
    title: string;
    discussions?: Discussion[];
    request: (m: Record<string, unknown>) => Promise<unknown>;
    onOpenPoint: (p: DiscussionPoint) => void;
    onNotice?: (m: string) => void;
    children: Snippet;
  }

  const TEXT = '[data-testid="assistant-text"]';
  const HOVER_OPEN_MS = 300;
  const HOVER_CLOSE_MS = 150;
  const finePointer = () => !!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;

  /** Wraps one turn-end reply: `data-discuss-part` lets the selection button find it. */
  let { ownerId, partId, title, discussions, request, onOpenPoint, onNotice, children }: Props = $props();
  let root = $state<HTMLDivElement>();
  let painted: Painted[] = [];
  let open = $state.raw<{ pointId: string; rect: DOMRect }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** How the card was opened: a card opened by hover closes when the pointer leaves, one opened by a click or tap stays. */
  let by = $state<"hover" | "click">("click");
  /** A card closed with Escape does not come back until the pointer has left that highlight. */
  let dismissed: string | undefined;
  const points = $derived(discussions?.flatMap((d) => d.points));
  const sig = $derived(JSON.stringify(points?.map((p) => [p.id, p.status, p.anchor])));

  // Resolve and paint on a change of the Points and after every DOM change of the reply (a markdown re-render).
  $effect(() => {
    void sig;
    void partId;
    const el = root?.querySelector(TEXT);
    const list = untrack(() => points);
    const all = (list ?? []).map((p) => p.id);
    if (!el || !highlightsSupported() || !list?.some((p) => p.anchor)) {
      if (el) clear(el);
      painted = [];
      setMissing([], all);
      return;
    }
    let frame = 0;
    const run = () => {
      const out: Painted[] = [];
      const gone: string[] = [];
      for (const p of list) {
        if (!p.anchor) continue;
        const range = resolve(p.anchor, el);
        if (range) out.push({ pointId: p.id, status: p.status, range });
        else gone.push(p.id);
      }
      painted = out;
      paint(el, out);
      setMissing(gone, all);
    };
    run();
    const mo = new MutationObserver(() => (cancelAnimationFrame(frame), (frame = requestAnimationFrame(run))));
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => (mo.disconnect(), cancelAnimationFrame(frame), clear(el));
  });
  $effect(() => () => clearTimeout(timer));

  const hit = (x: number, y: number) => {
    const p = pointAt(painted, x, y);
    return p && { pointId: p.pointId, rect: p.range.getBoundingClientRect() };
  };
  const owner = $derived(open && discussions?.find((d) => d.points.some((p) => p.id === open!.pointId)));
  const point = $derived(owner ? owner.points.find((p) => p.id === open?.pointId) : undefined);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  bind:this={root}
  data-discuss-part={partId}
  data-discuss-owner={ownerId}
  data-discuss-title={title}
  onclick={(e) => {
    const h = hit(e.clientX, e.clientY);
    if (h && !window.getSelection()?.toString()) {
      by = "click";
      open = h;
    }
  }}
  onpointerleave={() => {
    clearTimeout(timer);
    dismissed = undefined;
    if (open && by === "hover") timer = setTimeout(() => (open = undefined), HOVER_CLOSE_MS);
  }}
  onpointermove={(e) => {
    if (!finePointer() || e.pointerType === "touch") return;
    const h = hit(e.clientX, e.clientY);
    clearTimeout(timer);
    if (!h || h.pointId !== dismissed) dismissed = undefined;
    if (h && h.pointId === dismissed) return;
    if (h && h.pointId !== open?.pointId)
      timer = setTimeout(() => {
        by = "hover";
        open = h;
      }, HOVER_OPEN_MS);
    else if (!h && open && by === "hover") timer = setTimeout(() => (open = undefined), HOVER_CLOSE_MS);
  }}
>
  {@render children()}
  {#if open && point && owner}
    <OutcomePopover
      host={root}
      {point}
      rect={open.rect}
      discussion={owner}
      {request}
      onOpen={() => {
        open = undefined;
        onOpenPoint(point);
      }}
      onClose={(escape) => {
        if (escape) dismissed = open?.pointId;
        open = undefined;
      }}
      {onNotice}
      keep={() => clearTimeout(timer)}
      onLeave={() => by === "hover" && (timer = setTimeout(() => (open = undefined), HOVER_CLOSE_MS))}
      focusOnOpen={by === "click"}
    />
  {/if}
</div>
