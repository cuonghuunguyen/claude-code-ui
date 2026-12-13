<script lang="ts">
  // Inline visualizations (GH-690, docs/spec.md "Inline visualizations"): the HTML drawn in a sandboxed frame of the daemon's /visualize shell page.
  // The frame mounts only while the block is near the viewport (its last height stays as the placeholder); "Show code" returns the source.
  import { untrack } from "svelte";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import Maximize2Icon from "@lucide/svelte/icons/maximize-2";
  import XIcon from "@lucide/svelte/icons/x";
  import { CodeBlock } from "@/components/ai-elements/code-block";
  import { VisualizeAnswerContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { near as nearRune } from "@/lib/runes/near.svelte";
  import { colorTheme, dark } from "@/lib/runes/theme.svelte";
  import { clampHeight } from "@web/addons.ts";
  import { downloadText } from "@web/download.ts";
  import { portal } from "./portal";
  import { ANSWER_MAX, lastHeight, standaloneHtml, themeVars } from "./visualize";

  let { code, name = "visualization.html" }: { code: string; name?: string } = $props();
  let box = $state<HTMLDivElement>();
  let frame = $state<HTMLIFrameElement>();
  /** The expanded frame: a second frame of the same code, filling the window. */
  let big = $state<HTMLIFrameElement>();
  const near = nearRune(() => box);
  let showCode = $state(false);
  let expanded = $state(false);
  let height = $state(untrack(() => lastHeight.get(code)) ?? 48);
  const live = $derived((near.current && !showCode) || expanded);
  const isDark = dark();
  const theme = colorTheme();
  const onAnswer = VisualizeAnswerContext.get();
  /** The icon buttons of a streamdown table's toolbar. */
  const ICON_BTN = "cursor-pointer rounded p-1 text-muted-foreground transition-all hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:min-w-11";

  // The frame has an opaque origin, so every message to it uses target "*"; its own messages are accepted only from this frame's window.
  $effect.pre(() => {
    if (!live) return;
    const on = (e: MessageEvent) => {
      const inline = frame?.contentWindow;
      const w = [inline, big?.contentWindow].find((x) => x && e.source === x);
      const d = e.data as { v?: unknown; type?: unknown; height?: unknown; text?: unknown } | null;
      if (!w || d?.v !== 1) return;
      if (d.type === "ready") w.postMessage({ v: 1, type: "render", html: code, vars: themeVars() }, "*");
      // The expanded frame fills the window and scrolls inside: only the inline frame sizes the block.
      else if (d.type === "height" && w === inline && typeof d.height === "number" && Number.isFinite(d.height)) lastHeight.set(code, (height = clampHeight(d.height, 800)));
      else if (d.type === "answer" && typeof d.text === "string" && d.text.length <= ANSWER_MAX) onAnswer?.(d.text);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  });
  $effect.pre(() => {
    void isDark.current;
    void theme.current;
    for (const f of [frame, big]) f?.contentWindow?.postMessage({ v: 1, type: "theme", vars: themeVars() }, "*");
  });
  $effect(() => {
    if (!expanded) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && (expanded = false);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  // The kit is a lazy chunk (about 20 KB). A failed chunk load (offline, stale build) must not lose the download: the page is saved without the kit.
  async function download() {
    const k = await import("@claude-ui/protocol/visualize-kit").catch((e: unknown) => (console.error("visualize: component kit not loaded, saving the page without it", e), undefined));
    downloadText(name, standaloneHtml(code, name.replace(/\.html?$/i, ""), k && { css: k.VISUALIZE_KIT_CSS, js: k.VISUALIZE_KIT_JS }), "text/html");
  }
</script>

{#snippet downloadBtn()}
  <button type="button" onclick={download} title={t("visualize.download")} aria-label={t("visualize.download")} class={ICON_BTN} data-testid="visualize-download"><DownloadIcon aria-hidden="true" size={14} /></button>
{/snippet}

<div bind:this={box} data-testid="visualize-block" class="flex flex-col gap-1">
  <!-- In a question card the toolbar is noise; the card's answer is what matters. -->
  {#if !onAnswer}
    <div class="flex items-center justify-end gap-1">
      <button type="button" onclick={() => (showCode = !showCode)} aria-pressed={showCode} class="rounded px-1.5 text-muted-foreground text-xs hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11" data-testid="visualize-show-code">
        {showCode ? t("visualize.showVisual") : t("visualize.showCode")}
      </button>
      {@render downloadBtn()}
      <button type="button" onclick={() => (expanded = true)} title={t("visualize.expand")} aria-label={t("visualize.expand")} class={ICON_BTN} data-testid="visualize-expand"><Maximize2Icon aria-hidden="true" size={14} /></button>
    </div>
  {/if}
  {#if expanded}
    <div use:portal role="dialog" aria-modal="true" aria-label={t("visualize.frameTitle")} data-testid="visualize-fullscreen" class="fixed inset-0 z-50 flex flex-col bg-background">
      <div class="flex items-center justify-end gap-1 p-4">
        {@render downloadBtn()}
        <button type="button" onclick={() => (expanded = false)} title={t("visualize.collapse")} aria-label={t("visualize.collapse")} class={ICON_BTN} data-testid="visualize-collapse"><XIcon aria-hidden="true" size={20} /></button>
      </div>
      <div class="min-h-0 flex-1 px-4 pb-4">
        <iframe bind:this={big} src="/visualize" sandbox="allow-scripts" referrerpolicy="no-referrer" title={t("visualize.frameTitle")} data-testid="visualize-frame-expanded" class="size-full rounded-md border"></iframe>
      </div>
    </div>
  {/if}
  {#if showCode}
    <CodeBlock {code} language={"html" as never} />
  {:else if near.current}
    <iframe bind:this={frame} src="/visualize" sandbox="allow-scripts" referrerpolicy="no-referrer" title={t("visualize.frameTitle")} data-testid="visualize-frame" class="w-full rounded-md border" style:height={`${height}px`}></iframe>
  {:else}
    <div style:height={`${height}px`} aria-hidden="true"></div>
  {/if}
</div>
