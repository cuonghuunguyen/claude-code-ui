<!-- Port of React streamdown 2.7 (Apache-2.0, Copyright Vercel, Inc.). Modified: Svelte instead of React. See THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  // React Streamdown's mermaid block: header, actions (download SVG/PNG/MMD, copy, fullscreen), the chart.
  import { portal } from "./portal";
  import SdCopyButton from "./sd-copy-button.svelte";
  import SdIcon from "./sd-icon.svelte";
  import SdMermaidChart from "./sd-mermaid-chart.svelte";
  import { buttonOn, downloadName, kindOn, lockScroll, MarkdownRenderContext, saveFile, SD_TEXT } from "./context";
  import { ACTION_BTN, ACTIONS, ACTIONS_POS, BLOCK, BLOCK_HEADER, BLOCK_LANG, MENU_ITEM } from "./elements";
  import { cleanSvg, renderMermaid, svgToPng } from "./mermaid-svg";

  let { chart }: { chart: string } = $props();
  const r = MarkdownRenderContext.get();
  const on = $derived(kindOn(r.controls, "mermaid"));
  const dl = $derived(buttonOn(r.controls, "mermaid", "download"));
  const cp = $derived(buttonOn(r.controls, "mermaid", "copy"));
  const fs = $derived(buttonOn(r.controls, "mermaid", "fullscreen"));
  const pz = $derived(buttonOn(r.controls, "mermaid", "panZoom"));

  let menu = $state(false);
  let menuBox = $state<HTMLDivElement>();
  $effect(() => {
    const close = (e: MouseEvent) => menuBox && !e.composedPath().includes(menuBox) && (menu = false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  });
  async function download(format: "svg" | "png" | "mmd") {
    menu = false;
    const name = downloadName(r.controls, "mermaid", "diagram");
    if (format === "mmd") return saveFile(`${name}.mmd`, chart, "text/plain");
    const plugin = r.plugins.mermaid;
    if (!plugin) return;
    try {
      const res = await renderMermaid(plugin, chart, r.mermaid?.config, true);
      if (!res.ok) return;
      const svg = cleanSvg(res.svg);
      if (format === "svg") saveFile(`${name}.svg`, svg, "image/svg+xml");
      else saveFile(`${name}.png`, await svgToPng(svg), "image/png");
    } catch {
      // React Streamdown reports a failed download through onError and shows nothing.
    }
  }

  let full = $state(false);
  $effect(() => {
    if (!full) return;
    const unlock = lockScroll();
    const key = (e: KeyboardEvent) => e.key === "Escape" && (full = false);
    document.addEventListener("keydown", key);
    return () => (document.removeEventListener("keydown", key), unlock());
  });
</script>

{#snippet downloadButton()}
  <div class="relative" bind:this={menuBox}>
    <button aria-label={SD_TEXT.downloadDiagram} class={ACTION_BTN} disabled={r.isAnimating} onclick={() => (menu = !menu)} title={SD_TEXT.downloadDiagram} type="button"><SdIcon name="download" size={14} /></button>
    {#if menu}
      <div class="absolute top-full right-0 z-10 mt-1 min-w-[120px] overflow-hidden rounded-md border border-border bg-background shadow-lg">
        <button aria-label="Download diagram as SVG" class={MENU_ITEM} onclick={() => download("svg")} title="Download diagram as SVG" type="button">SVG</button>
        <button aria-label="Download diagram as PNG" class={MENU_ITEM} onclick={() => download("png")} title="Download diagram as PNG" type="button">PNG</button>
        <button aria-label="Download diagram as MMD" class={MENU_ITEM} onclick={() => download("mmd")} title="Download diagram as MMD" type="button">MMD</button>
      </div>
    {/if}
  </div>
{/snippet}

<div class="group {BLOCK}" data-streamdown="mermaid-block">
  <div class={BLOCK_HEADER}><span class={BLOCK_LANG}>mermaid</span></div>
  {#if on && (dl || cp || fs)}
    <div class={ACTIONS_POS}>
      <div class={ACTIONS} data-streamdown="mermaid-block-actions">
        {#if dl}{@render downloadButton()}{/if}
        {#if cp}<SdCopyButton code={chart} />{/if}
        {#if fs}<button class={ACTION_BTN} disabled={r.isAnimating} onclick={() => (full = true)} title={SD_TEXT.viewFullscreen} type="button" aria-label={SD_TEXT.viewFullscreen}><SdIcon name="maximize" size={14} /></button>{/if}
      </div>
    </div>
  {/if}
  <div class="overflow-hidden rounded-md border border-border bg-background"><SdMermaidChart {chart} showControls={pz} /></div>
</div>

{#if full}
  <div use:portal aria-label={SD_TEXT.viewFullscreen} aria-modal="true" class="fixed inset-0 z-50 flex items-center justify-center bg-background/95 backdrop-blur-sm" data-streamdown="mermaid-fullscreen" onclick={() => (full = false)} onkeydown={(e) => e.key === "Escape" && (full = false)} role="dialog" tabindex="-1">
    <div class="absolute top-4 right-4 z-10 flex items-center gap-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()} role="presentation">
      {#if dl}{@render downloadButton()}{/if}
      {#if cp}<SdCopyButton code={chart} />{/if}
      <button aria-label={SD_TEXT.exitFullscreen} class="rounded-md p-2 text-muted-foreground transition-all hover:bg-muted hover:text-foreground" onclick={() => (full = false)} title={SD_TEXT.exitFullscreen} type="button"><SdIcon name="x" size={20} /></button>
    </div>
    <div class="flex size-full items-center justify-center p-4" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()} role="presentation">
      <SdMermaidChart {chart} class="size-full [&_svg]:h-auto [&_svg]:w-auto" fullscreen showControls={pz} />
    </div>
  </div>
{/if}
