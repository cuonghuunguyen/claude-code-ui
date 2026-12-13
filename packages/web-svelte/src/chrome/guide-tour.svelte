<script lang="ts">
  import { untrack } from "svelte";
  import X from "@lucide/svelte/icons/x";
  import { trapTab } from "@web/focus-trap.ts";
  import { GUTTER, isVisible, placePopover, resolveAnchor, type Rect, type Side } from "@web/guide.ts";
  import type { GuideHost } from "@web/guide.ts";
  import { adapt, stepById } from "@web/guide-steps.ts";
  import { keyLabels } from "@web/shortcuts.ts";
  import { shownPrompt } from "@/components/app/config-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  const PAD = 4;
  const PHONE = 639;

  const mq = (q: string) => typeof matchMedia === "function" && matchMedia(q).matches;
  const reducedMotion = () => mq("(prefers-reduced-motion: reduce)");
  /** `**bold**` spans of a step's text. */
  const bold = (text: string) => text.split(/\*\*(.+?)\*\*/).map((s, i) => ({ s, strong: i % 2 === 1 }));
  const plain = (text: string) => text.replace(/\*\*(.+?)\*\*/g, "$1");
  const same = (a?: Rect, b?: Rect) => a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);

  type Target = { el?: HTMLElement; alt: boolean; rect?: Rect };

  interface Props {
    /** The steps of this run, fixed when it started: "Step i of N" counts them. */
    ids: string[];
    /** Step to open on (a reload resumes there). */
    start?: string;
    host: GuideHost;
    /** Below md (768px) the sidebar is a closed drawer and steps use their narrow variant. Default: follows the window. */
    narrow?: boolean;
    onStep?: (id: string) => void;
    /** "done": Next on the last step, Done, or the end card's action. "skipped": Skip tour, Esc, Close. */
    onEnd: (outcome: "done" | "skipped") => void;
    /** Where the focus goes at the end instead of where it was (Settings closed first). */
    returnFocus?: () => HTMLElement | null | undefined;
    /** Tests: jsdom has no layout. */
    visible?: (el: Element) => boolean;
  }

  let { ids, start, host, narrow: forced, onStep, onEnd, returnFocus, visible = isVisible }: Props = $props();

  // Whether the media query matches now, kept current.
  let media = $state(mq("(max-width: 767px)"));
  $effect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia("(max-width: 767px)");
    const update = () => (media = m.matches);
    update();
    m.addEventListener?.("change", update);
    return () => m.removeEventListener?.("change", update);
  });
  const narrow = $derived(forced ?? media);
  const steps = $derived(ids.flatMap((id) => stepById(id) ?? []));
  const n = $derived(steps.length);
  let index = $state(Math.max(0, untrack(() => steps).findIndex((s) => s.id === untrack(() => start))));
  const step = $derived(adapt(steps[Math.min(index, n - 1)]!, narrow));
  const last = $derived(index >= n - 1);
  let target = $state.raw<Target>({ alt: false });
  let size = $state({ width: 320, height: 200 });
  let view = $state({ width: innerWidth, height: innerHeight });
  let pop = $state<HTMLDivElement | null>(null);
  let nextBtn = $state<HTMLButtonElement | null>(null);
  const reduced = reducedMotion();

  const next = () => (last ? onEnd("done") : void index++);
  const back = () => void (index = Math.max(0, index - 1));
  const skip = () => onEnd("skipped");

  // Portals the tour into <body>. The app behind is inert (neither focus nor a virtual cursor leaves the tour); the focus goes to Next and comes back at the end.
  const portal = (node: HTMLElement) => {
    document.body.appendChild(node);
    // Nothing focused (document.body, e.g. an automatic start): the end goes to the prompt box instead.
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    const inerted = [...document.body.children].filter((c) => !c.hasAttribute("data-guide-tour") && !c.hasAttribute("inert"));
    for (const c of inerted) c.setAttribute("inert", "");
    return () => {
      for (const c of inerted) c.removeAttribute("inert");
      const shows = (el?: HTMLElement | null) => !!el && el.isConnected && !el.closest("[hidden]") && el.getClientRects().length > 0;
      const to = returnFocus?.() ?? (shows(opener) ? opener : null) ?? shownPrompt();
      (to ?? document.body).focus();
      node.remove();
    };
  };

  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "Escape") (e.preventDefault(), skip());
      else if (e.key === "ArrowRight") (e.preventDefault(), next());
      else if (e.key === "ArrowLeft") (e.preventDefault(), back());
      else if (e.key === "Tab" && !pop?.contains(document.activeElement)) (e.preventDefault(), nextBtn?.focus());
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  $effect(() => {
    const id = step.id;
    untrack(() => onStep?.(id));
  });
  $effect(() => {
    void index;
    nextBtn?.focus();
  });

  // Anchor: the first visible candidate, else the step's alternative, else none (centered). Re-measured on layout changes.
  const measure = () =>
    untrack(() => {
      const main = resolveAnchor(step.anchors, visible);
      const alt = main ? undefined : step.alt && resolveAnchor(step.alt.anchors, visible);
      const el = main ?? alt;
      const r = el?.getBoundingClientRect();
      const rect = r && { left: r.left, top: r.top, width: r.width, height: r.height };
      if (!(target.el === el && target.alt === !!alt && same(target.rect, rect))) target = { el, alt: !!alt, rect };
      if (!(view.width === innerWidth && view.height === innerHeight)) view = { width: innerWidth, height: innerHeight };
    });

  $effect(() => {
    void step.id;
    void narrow;
    void visible;
    measure();
    untrack(() => resolveAnchor(step.anchors, visible)?.scrollIntoView?.({ block: "nearest", behavior: reduced ? "auto" : "smooth" }));
    let frame = 0;
    const again = () => (cancelAnimationFrame(frame), (frame = requestAnimationFrame(measure)));
    addEventListener("resize", again);
    addEventListener("scroll", again, true);
    const poll = setInterval(measure, 500);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("resize", again);
      removeEventListener("scroll", again, true);
      clearInterval(poll);
    };
  });
  $effect(() => {
    const el = target.el;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  });

  // The popover's own size, after every change of what it shows.
  $effect(() => {
    void step.id;
    void target;
    void view;
    void index;
    const el = pop;
    untrack(() => {
      if (el && (el.offsetWidth !== size.width || el.offsetHeight !== size.height) && el.offsetWidth) size = { width: el.offsetWidth, height: el.offsetHeight };
    });
  });

  const rect = $derived(target.rect);
  const sheet = $derived(view.width <= PHONE);
  // The alternative counts only if this step has one: `target` can still hold the previous step's for an update.
  const alt = $derived(target.alt ? step.alt : undefined);
  const body = $derived(alt ? alt.body : step.body);
  const keys = $derived(
    (alt?.keys ?? step.keys).flatMap((id) => {
      const spec = host.keyOf(id);
      return spec ? [{ id, spec }] : [];
    }),
  );
  const coarseOnly = $derived(!mq("(any-pointer: fine)") && typeof matchMedia === "function" && matchMedia("(any-pointer: coarse)").matches);
  const placed = $derived(rect && !sheet ? placePopover({ left: rect.left - PAD, top: rect.top - PAD, width: rect.width + 2 * PAD, height: rect.height + 2 * PAD }, size, view, step.side ?? "bottom") : undefined);
  const dock = $derived(sheet ? (rect && rect.top + rect.height / 2 > view.height / 2 ? "top" : "bottom") : undefined);
  const style = $derived(
    sheet
      ? `left:${GUTTER}px;right:${GUTTER}px;${dock === "top" ? `top:${GUTTER}px` : "bottom:calc(16px + env(safe-area-inset-bottom))"};max-height:50dvh`
      : placed
        ? `left:${placed.left}px;top:${placed.top}px;width:320px`
        : "left:50%;top:50%;transform:translate(-50%, -50%);width:320px",
  );
  const move = reduced ? "" : "transition-[left,top,width,height] duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none";
  const arrow = $derived(placed && rect && arrowStyle(placed, rect, size));
  const btn = "max-md:h-11 pointer-coarse:h-11";

  /** The 8px arrow on the popover edge that faces the anchor, level with the anchor's centre. */
  function arrowStyle(p: { left: number; top: number; side: Side }, a: Rect, sz: { width: number; height: number }): string {
    const clamp = (v: number, max: number) => Math.max(12, Math.min(v, max - 12));
    if (p.side === "left" || p.side === "right") {
      const top = clamp(a.top + a.height / 2 - p.top, sz.height) - 4;
      return p.side === "right" ? `left:-4px;top:${top}px` : `right:-4px;top:${top}px`;
    }
    const left = clamp(a.left + a.width / 2 - p.left, sz.width) - 4;
    return p.side === "bottom" ? `top:-4px;left:${left}px` : `bottom:-4px;left:${left}px`;
  }
</script>

<div data-guide-tour="" {@attach portal}>
  <!-- Click shield: swallows pointer events; a click outside the popover does nothing. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="fixed inset-0 z-[1100] {rect ? '' : 'bg-overlay'}" data-testid="guide-shield" onmousedown={(e) => e.preventDefault()}></div>
  {#if rect}
    <div
      aria-hidden="true"
      data-testid="guide-spotlight"
      class="pointer-events-none fixed z-[1100] {rect.width < 32 || rect.height < 32 ? 'rounded-md' : 'rounded-lg'} outline-2 outline-offset-2 outline-ring outline-solid {move}"
      style="left:{rect.left - PAD}px;top:{rect.top - PAD}px;width:{rect.width + 2 * PAD}px;height:{rect.height + 2 * PAD}px;box-shadow:0 0 0 9999px var(--overlay)"
    ></div>
  {/if}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_interactive_supports_focus -->
  <div
    bind:this={pop}
    role="dialog"
    aria-modal="true"
    aria-labelledby="guide-title"
    aria-describedby="guide-body"
    data-testid="guide-popover"
    data-step={step.id}
    data-placement={sheet ? `sheet-${dock}` : (placed?.side ?? "center")}
    onkeydown={trapTab}
    class="fixed z-[1101] flex max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-lg bg-popover p-4 text-popover-foreground shadow-floating ring-[0.5px] ring-foreground/15 {reduced ? '' : 'animate-[guide-in_160ms_ease-out] motion-reduce:animate-none'} {move}"
    {style}
  >
    {#if arrow}<span aria-hidden="true" data-testid="guide-arrow" class="absolute size-2 rotate-45 bg-popover" style={arrow}></span>{/if}
    <div class="flex items-center justify-between gap-2">
      <span class="text-muted-foreground text-xs tabular-nums" data-testid="guide-progress">
        {t("app.guideTour.step", { index: index + 1, total: n })}
      </span>
      <button
        type="button"
        aria-label={t("app.guideTour.close")}
        onclick={skip}
        class="flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-m-3 pointer-coarse:size-11"
      >
        <X class="size-4" />
      </button>
    </div>
    <h2 id="guide-title" class="font-medium text-[15px] tracking-[-0.13px]">
      {step.title}
    </h2>
    <div class="min-h-0 overflow-y-auto">
      <p id="guide-body" class="text-[13px] text-muted-foreground leading-5">
        {#each bold(body) as p, i (i)}{#if p.strong}<strong class="font-medium text-foreground">{p.s}</strong>{:else}{p.s}{/if}{/each}
      </p>
    </div>
    {#if keys.length > 0}
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs" data-testid="guide-keys">
        <span>{coarseOnly ? t("app.guideTour.withKeyboard") : t("app.guideTour.shortcut")}</span>
        {#each keys as k, i (k.id)}
          <kbd class="flex shrink-0 gap-0.5 font-sans">
            {#each keyLabels(k.spec) as l (l)}
              <span class="grid h-5 min-w-5 place-items-center rounded-xs bg-kbd px-1 font-medium text-[11px] text-muted-foreground uppercase leading-none">
                {l}
              </span>
            {/each}
          </kbd>
          {#if keys.length > 1 && step.keyNames?.[step.keys.indexOf(k.id)]}<span>{step.keyNames[step.keys.indexOf(k.id)]}{i < keys.length - 1 ? "," : ""}</span>{/if}
        {/each}
      </div>
    {/if}
    <div aria-hidden="true" class="flex gap-1.5" data-testid="guide-dots">
      {#each steps as s, i (s.id)}
        <span class="size-1.5 rounded-full {i === index ? 'bg-foreground' : 'bg-faint'}"></span>
      {/each}
    </div>
    <div class="flex items-center gap-2 pt-1">
      {#if !last}
        <Button variant="ghost" size="sm" class="-ml-2.5 text-muted-foreground {btn}" onclick={skip}>
          {t("app.guideTour.skip")}
        </Button>
      {/if}
      <div class="ml-auto flex items-center gap-2">
        {#if index > 0}
          <Button variant="ghost" size="sm" class="text-muted-foreground {btn}" onclick={back}>
            {t("app.guideTour.back")}
          </Button>
        {/if}
        {#if step.action}
          {@const action = step.action}
          <Button variant="secondary" size="sm" class={btn} onclick={() => (host[action.run](), onEnd("done"))}>
            {action.label}
          </Button>
        {/if}
        <Button bind:ref={nextBtn} size="sm" class={btn} onclick={next}>
          {step.id === "welcome" ? t("app.guideTour.start") : last ? t("app.guideTour.done") : t("app.guideTour.next")}
        </Button>
      </div>
    </div>
    <div class="sr-only" role="status" aria-live="polite" data-testid="guide-live">
      {t("app.guideTour.live", { index: index + 1, total: n, title: step.title, body: plain(body) })}
    </div>
  </div>
</div>
