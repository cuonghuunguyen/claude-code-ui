<!-- Port of React streamdown 2.7 (Apache-2.0, Copyright Vercel, Inc.). Modified: Svelte instead of React. See THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  // React Streamdown `Mermaid` + `PanZoom`: renders when near the viewport, fits the width (height capped at min(70vh, 40rem)), pinch/wheel/drag/buttons zoom and pan.
  // Modified: touch. Inline, one finger scrolls the page and two fingers pinch-zoom and pan; fullscreen, one finger pans, two pinch, double tap zooms.
  import { cn } from "@web/lib/utils";
  import SdIcon from "./sd-icon.svelte";
  import { MarkdownRenderContext, SD_TEXT } from "./context";
  import type { DiagramPlugin } from "@streamdown/mermaid";
  import type { MermaidConfig } from "mermaid";
  import { renderMermaid, type svgSize } from "./mermaid-svg";

  let { chart, fullscreen = false, showControls = true, class: className }: { chart: string; fullscreen?: boolean; showControls?: boolean; class?: string } = $props();
  const r = MarkdownRenderContext.get();

  let box = $state<HTMLDivElement>();
  let near = $state(false);
  let svg = $state("");
  let size = $state<ReturnType<typeof svgSize>>(null);
  let error = $state<string | null>(null);
  let loading = $state(false);

  $effect(() => {
    if (fullscreen) return void (near = true);
    if (!box || near || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && ((near = true), io.disconnect()), { rootMargin: "300px" });
    io.observe(box);
    return () => io.disconnect();
  });

  let busy = false;
  let wanted: { chart: string; plugin: DiagramPlugin; config: MermaidConfig | undefined } | undefined;
  $effect(() => {
    const plugin = r.plugins.mermaid;
    const config = r.mermaid?.config;
    if (!near) return;
    if (!plugin) return void (error = "Mermaid plugin not available. Please add the mermaid plugin to enable diagram rendering.");
    wanted = { chart, plugin, config };
    if (busy) return;
    void (async () => {
      busy = true;
      loading = true;
      error = null;
      try {
        while (wanted !== undefined) {
          const job = wanted;
          wanted = undefined;
          const res = await renderMermaid(job.plugin, job.chart, job.config, fullscreen);
          if (res.ok) ((svg = res.svg), (size = res.size));
          else if (wanted === undefined) error = res.error;
        }
      } finally {
        busy = false;
        loading = false;
      }
    })();
  });

  // Pan and zoom.
  const MAX = 3;
  const STEP = 0.1;
  let fit = $state(1);
  let minZoom = $state(0.1);
  let zoom = $state(1);
  let pan = $state({ x: 0, y: 0 });
  let viewport = $state<number | null>(null);
  let touched = false;
  let drag: { x: number; y: number; from: { x: number; y: number } } | null = $state(null);

  function capOf(el: HTMLElement | null): number | null {
    for (; el; el = el.parentElement) {
      const m = getComputedStyle(el).maxHeight.trim().toLowerCase();
      if (m && m !== "none" && m.endsWith("px")) return Number.parseFloat(m) || null;
    }
    return null;
  }
  let frame = $state<HTMLDivElement>();
  $effect(() => {
    const el = frame;
    const s = size;
    if (!el || !s) return;
    const measure = () => {
      const w = el.clientWidth;
      if (!(w > 0)) return;
      let f: number;
      if (fullscreen) {
        const h = el.clientHeight;
        if (!(h > 0)) return;
        f = Math.min(w / s.width, h / s.height, 1);
        viewport = null;
      } else {
        const byWidth = Math.min(w / s.width, 1);
        const cap = capOf(el);
        const vh = cap != null ? Math.min(s.height * byWidth, cap) : s.height * byWidth;
        f = Math.min(byWidth, vh / s.height, 1);
        viewport = vh;
      }
      if (!(f > 0)) return;
      fit = f;
      minZoom = Math.min(0.1, f);
      if (!touched) ((zoom = f), (pan = { x: 0, y: 0 }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });
  const by = (d: number) => ((zoom = Math.max(minZoom, Math.min(MAX, zoom + d))), (touched = true));
  const reset = () => ((zoom = fit), (pan = { x: 0, y: 0 }), (touched = false));
  // Touch: pinch about the fingers' midpoint. `local` is the diagram point under the midpoint at gesture start; it stays under the fingers.
  let gesture = $state(false);
  let hint = $state(false);
  let hintY = $state(8);
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  let lastTap = { t: 0, x: 0, y: 0 };
  const clampZoom = (z: number) => Math.max(minZoom, Math.min(MAX, z));
  function zoomAt(z: number, mx: number, my: number, local: { x: number; y: number }) {
    const b = frame!.getBoundingClientRect();
    zoom = z;
    pan = { x: mx - (b.left + b.width / 2) - z * local.x, y: my - (b.top + b.height / 2) - z * local.y };
    touched = true;
  }
  const localAt = (mx: number, my: number) => {
    const b = frame!.getBoundingClientRect();
    return { x: (mx - (b.left + b.width / 2) - pan.x) / zoom, y: (my - (b.top + b.height / 2) - pan.y) / zoom };
  };
  // Wheel and Safari gestures, like map and canvas apps. Pinch (ctrl+wheel, Safari gesture) zooms about the pointer, proportional to the pinch.
  // Inline: a plain scroll or wheel is left to the page. Fullscreen: a mouse wheel zooms about the pointer, a trackpad two-finger scroll pans.
  let wheeling = $state(false);
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;
  const PINCH_K = 0.01;
  const WHEEL_K = 0.0015;
  function wheelBusy() {
    wheeling = true;
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => (wheeling = false), 150);
  }
  function zoomPointer(factor: number, mx: number, my: number) {
    zoomAt(clampZoom(zoom * factor), mx, my, localAt(mx, my));
  }
  // A mouse wheel sends line deltas or large whole-pixel steps on one axis; a trackpad sends small, often fractional pixel deltas on both.
  // The device is decided once per wheel gesture (events less than GESTURE_GAP ms apart): the first event decides, so a fast flick never turns a pan into a zoom.
  const GESTURE_GAP = 150;
  let wheelKind: "mouse" | "trackpad" = "trackpad";
  let wheelLast = -Infinity;
  function wheelDevice(e: WheelEvent) {
    const now = performance.now();
    if (now - wheelLast > GESTURE_GAP) wheelKind = e.deltaMode === 0 && !(e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 100) ? "trackpad" : "mouse";
    else if (e.deltaMode !== 0) wheelKind = "mouse";
    wheelLast = now;
    return wheelKind;
  }
  $effect(() => {
    const el = frame;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
      if (e.ctrlKey) {
        e.preventDefault();
        wheelBusy();
        zoomPointer(Math.exp(-e.deltaY * unit * PINCH_K), e.clientX, e.clientY);
      } else if (!fullscreen) return;
      else if (wheelDevice(e) === "mouse") {
        e.preventDefault();
        wheelBusy();
        zoomPointer(Math.exp(-e.deltaY * unit * WHEEL_K), e.clientX, e.clientY);
      } else {
        e.preventDefault();
        wheelBusy();
        pan = { x: pan.x - e.deltaX, y: pan.y - e.deltaY };
        touched = true;
      }
    };
    // Safari: a trackpad pinch is a gesture; without this it zooms the page.
    let g0: number | null = null;
    const gStart = (e: Event) => (e.preventDefault(), (g0 = zoom));
    const gChange = (e: Event) => {
      e.preventDefault();
      if (g0 === null) return;
      const { scale, clientX, clientY } = e as Event & { scale: number; clientX: number; clientY: number };
      wheelBusy();
      zoomAt(clampZoom(g0 * scale), clientX, clientY, localAt(clientX, clientY));
    };
    const gEnd = (e: Event) => (e.preventDefault(), (g0 = null));
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", gStart);
    el.addEventListener("gesturechange", gChange);
    el.addEventListener("gestureend", gEnd);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", gStart);
      el.removeEventListener("gesturechange", gChange);
      el.removeEventListener("gestureend", gEnd);
      clearTimeout(wheelTimer);
    };
  });
  $effect(() => {
    const el = frame;
    if (!el) return;
    let start: { d: number; z: number; local: { x: number; y: number } } | null = null;
    let one: { x: number; y: number; from: { x: number; y: number }; moved: boolean; pinched?: boolean } | null = null;
    const mid = (t: TouchList) => ({ x: (t[0]!.clientX + t[1]!.clientX) / 2, y: (t[0]!.clientY + t[1]!.clientY) / 2 });
    const dist = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY) || 1;
    const begin = (e: TouchEvent) => {
      if ((e.target as Element).closest?.("button")) return;
      if (e.touches.length >= 2) {
        e.preventDefault();
        const m = mid(e.touches);
        start = { d: dist(e.touches), z: zoom, local: localAt(m.x, m.y) };
        one = null;
        gesture = true;
        hint = false;
      } else if (e.touches.length === 1) {
        const t = e.touches[0]!;
        one = { x: t.clientX, y: t.clientY, from: pan, moved: false };
        if (fullscreen) gesture = true;
      }
    };
    const step = (e: TouchEvent) => {
      if (start && e.touches.length >= 2) {
        e.preventDefault();
        const m = mid(e.touches);
        zoomAt(clampZoom(start.z * (dist(e.touches) / start.d)), m.x, m.y, start.local);
      } else if (one && e.touches.length === 1) {
        const t = e.touches[0]!;
        const dx = t.clientX - one.x;
        const dy = t.clientY - one.y;
        if (Math.hypot(dx, dy) > 8) one.moved = true;
        if (fullscreen) {
          e.preventDefault();
          pan = { x: one.from.x + dx, y: one.from.y + dy };
          touched = true;
        } else if (one.moved && !one.pinched) {
          // One finger scrolls the page; say once per touch how to move the diagram instead. The page scrolls under the finger,
          // so the hint follows the finger inside the visible part of the frame (the frame top may be above the screen).
          const b = el.getBoundingClientRect();
          const lo = Math.max(0, -b.top) + 8;
          const hi = Math.min(b.height, innerHeight - b.top) - 48;
          hintY = Math.max(lo, Math.min(hi, t.clientY - b.top - 64));
          hint = true;
          clearTimeout(hintTimer);
          hintTimer = setTimeout(() => (hint = false), 1200);
        }
      }
    };
    const end = (e: TouchEvent) => {
      if (e.touches.length >= 2) return;
      if (start && e.touches.length === 1) {
        // Pinch ended with one finger left: go on panning from here (fullscreen) instead of jumping.
        const t = e.touches[0]!;
        one = { x: t.clientX, y: t.clientY, from: pan, moved: true, pinched: true };
        start = null;
        if (!fullscreen) gesture = false;
        return;
      }
      const tap = one && !one.moved && e.touches.length === 0 && e.changedTouches[0];
      start = null;
      one = null;
      gesture = false;
      if (!fullscreen || !tap) return;
      const now = performance.now();
      if (now - lastTap.t < 300 && Math.hypot(tap.clientX - lastTap.x, tap.clientY - lastTap.y) < 30) {
        lastTap.t = 0;
        if (zoom > fit * 1.05) reset();
        else zoomAt(clampZoom(fit * 2), tap.clientX, tap.clientY, localAt(tap.clientX, tap.clientY));
      } else lastTap = { t: now, x: tap.clientX, y: tap.clientY };
    };
    // A cancelled touch (the browser took it over) is never a tap.
    const cancel = () => {
      start = null;
      one = null;
      gesture = false;
    };
    el.addEventListener("touchstart", begin, { passive: false });
    el.addEventListener("touchmove", step, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", cancel);
    return () => {
      el.removeEventListener("touchstart", begin);
      el.removeEventListener("touchmove", step);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", cancel);
      clearTimeout(hintTimer);
    };
  });
  function down(e: PointerEvent) {
    // Touch goes through the touch handlers above, so one finger can still scroll the page.
    if (e.pointerType === "touch" || e.button !== 0 || e.isPrimary === false) return;
    touched = true;
    drag = { x: e.clientX, y: e.clientY, from: pan };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  const move = (e: PointerEvent) => drag && (e.preventDefault(), (pan = { x: drag.from.x + e.clientX - drag.x, y: drag.from.y + e.clientY - drag.y }));
  const up = (e: PointerEvent) => drag && ((drag = null), (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId));
  const ZBTN = "flex items-center justify-center rounded p-1.5 pointer-coarse:p-2.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50";
</script>

{#if !(near || svg)}
  <div bind:this={box} class={cn("my-4 min-h-[200px]", className)}></div>
{:else if loading && !svg}
  <div bind:this={box} class={cn("my-4 flex justify-center p-4", className)}>
    <div class="flex items-center space-x-2 text-muted-foreground"><div class="h-4 w-4 animate-spin rounded-full border-current border-b-2"></div><span class="text-sm">Loading diagram...</span></div>
  </div>
{:else if error && !svg}
  <div bind:this={box} class={cn("rounded-md bg-red-50 p-4", className)}>
    <p class="font-mono text-red-700 text-sm">Mermaid Error: {error}</p>
    <details class="mt-2"><summary class="cursor-pointer text-red-600 text-xs">Show Code</summary><pre class="mt-2 overflow-x-auto rounded bg-red-100 p-2 text-red-800 text-xs">{chart}</pre></details>
  </div>
{:else}
  <div bind:this={box} class={cn(fullscreen ? "size-full" : "max-h-[min(70vh,40rem)] w-full", className)} data-streamdown="mermaid">
    <div bind:this={frame} class={cn("relative flex flex-col", fullscreen ? "h-full w-full" : "min-h-28 w-full", fullscreen ? "size-full overflow-hidden" : "max-h-[min(70vh,40rem)] overflow-hidden", className)} style:cursor={drag ? "grabbing" : "grab"} style:touch-action={fullscreen ? "none" : "pan-x pan-y"} style:height={!fullscreen && viewport != null ? `${viewport}px` : undefined}>
      {#if hint}
        <div style:top="{hintY}px" class="pointer-events-none absolute inset-x-2 z-20 rounded-md bg-foreground/80 px-3 py-1.5 text-center text-background text-xs" role="status">{SD_TEXT.pinchHint}</div>
      {/if}
      {#if showControls}
        <div class={cn("absolute z-10 flex flex-col gap-1 rounded-md border border-border bg-background/80 p-1 supports-[backdrop-filter]:bg-background/70 supports-[backdrop-filter]:backdrop-blur-sm", fullscreen ? "bottom-4 left-4" : "bottom-2 left-2")}>
          <button aria-label="Zoom in" class={ZBTN} disabled={zoom >= MAX} onclick={() => by(STEP)} title="Zoom in" type="button"><SdIcon name="zoomIn" size={16} /></button>
          <button aria-label="Zoom out" class={ZBTN} disabled={zoom <= minZoom} onclick={() => by(-STEP)} title="Zoom out" type="button"><SdIcon name="zoomOut" size={16} /></button>
          <button aria-label="Reset zoom and pan" class="flex items-center justify-center rounded p-1.5 pointer-coarse:p-2.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" onclick={reset} title="Reset zoom and pan" type="button"><SdIcon name="reset" size={16} /></button>
        </div>
      {/if}
      <div class={cn("flex h-full w-full flex-1 origin-center items-center justify-center", !(drag || gesture || wheeling) && "transition-transform duration-150 ease-out")} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} role="application" style="transform:translate({pan.x}px, {pan.y}px) scale({zoom});transform-origin:center center;touch-action:{fullscreen ? 'none' : 'pan-x pan-y'};will-change:transform">
        <div aria-label="Mermaid chart" class={cn("flex justify-center", fullscreen ? "size-full items-center" : null)} role="img">{@html svg}</div>
      </div>
    </div>
  </div>
{/if}
