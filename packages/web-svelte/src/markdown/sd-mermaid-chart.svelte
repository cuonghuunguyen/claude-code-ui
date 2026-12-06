<!-- Port of React streamdown 2.7 (Apache-2.0, Copyright Vercel, Inc.). Modified: Svelte instead of React. See THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  // React Streamdown `Mermaid` + `PanZoom`: renders when near the viewport, fits the width (height capped at min(70vh, 40rem)), wheel/drag/buttons zoom and pan.
  import { cn } from "@web/lib/utils";
  import SdIcon from "./sd-icon.svelte";
  import { MarkdownRenderContext } from "./context";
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
  $effect(() => {
    const el = frame;
    if (!el) return;
    const wheel = (e: WheelEvent) => (e.preventDefault(), by(e.deltaY > 0 ? -STEP : STEP));
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  });
  function down(e: PointerEvent) {
    if (e.button !== 0 || e.isPrimary === false) return;
    touched = true;
    drag = { x: e.clientX, y: e.clientY, from: pan };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  const move = (e: PointerEvent) => drag && (e.preventDefault(), (pan = { x: drag.from.x + e.clientX - drag.x, y: drag.from.y + e.clientY - drag.y }));
  const up = (e: PointerEvent) => ((drag = null), (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId));
  const ZBTN = "flex items-center justify-center rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50";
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
    <div bind:this={frame} class={cn("relative flex flex-col", fullscreen ? "h-full w-full" : "min-h-28 w-full", fullscreen ? "size-full overflow-hidden" : "max-h-[min(70vh,40rem)] overflow-hidden", className)} style:cursor={drag ? "grabbing" : "grab"} style:height={!fullscreen && viewport != null ? `${viewport}px` : undefined}>
      {#if showControls}
        <div class={cn("absolute z-10 flex flex-col gap-1 rounded-md border border-border bg-background/80 p-1 supports-[backdrop-filter]:bg-background/70 supports-[backdrop-filter]:backdrop-blur-sm", fullscreen ? "bottom-4 left-4" : "bottom-2 left-2")}>
          <button aria-label="Zoom in" class={ZBTN} disabled={zoom >= MAX} onclick={() => by(STEP)} title="Zoom in" type="button"><SdIcon name="zoomIn" size={16} /></button>
          <button aria-label="Zoom out" class={ZBTN} disabled={zoom <= minZoom} onclick={() => by(-STEP)} title="Zoom out" type="button"><SdIcon name="zoomOut" size={16} /></button>
          <button aria-label="Reset zoom and pan" class="flex items-center justify-center rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" onclick={reset} title="Reset zoom and pan" type="button"><SdIcon name="reset" size={16} /></button>
        </div>
      {/if}
      <div class="flex h-full w-full flex-1 origin-center items-center justify-center transition-transform duration-150 ease-out" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} role="application" style="transform:translate({pan.x}px, {pan.y}px) scale({zoom});transform-origin:center center;touch-action:none;will-change:transform">
        <div aria-label="Mermaid chart" class={cn("flex justify-center", fullscreen ? "size-full items-center" : null)} role="img">{@html svg}</div>
      </div>
    </div>
  </div>
{/if}
