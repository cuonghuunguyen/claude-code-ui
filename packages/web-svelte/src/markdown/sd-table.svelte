<!-- Port of React streamdown 2.7 (Apache-2.0, Copyright Vercel, Inc.). Modified: Svelte instead of React. See THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  // React Streamdown `MarkdownTable`: the wrapper with copy (Markdown/CSV/TSV), download (CSV/Markdown) and fullscreen, the scrolling table.
  import type { Element } from "hast";
  import type { Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { portal } from "./portal";
  import SdIcon from "./sd-icon.svelte";
  import { classOf } from "./hast";
  import { buttonOn, downloadName, kindOn, lockScroll, MarkdownRenderContext, saveFile, SD_TEXT } from "./context";
  import { ACTION_BTN, MENU, MENU_ITEM } from "./elements";
  import { csvSeparator, tableData, toCsv, toMarkdown, toTsv } from "./table-export";

  let { node, attrs, children }: { node: Element; attrs: Record<string, string | boolean>; children: Snippet } = $props();
  const r = MarkdownRenderContext.get();
  const on = $derived(kindOn(r.controls, "table"));
  const showCopy = $derived(on && buttonOn(r.controls, "table", "copy"));
  const showDownload = $derived(on && buttonOn(r.controls, "table", "download"));
  const showFull = $derived(on && buttonOn(r.controls, "table", "fullscreen"));
  const maxHeight = $derived(r.tableMaxHeight > 0 && Number.isFinite(r.tableMaxHeight) ? `${r.tableMaxHeight}px` : undefined);

  let menu = $state<"" | "copy" | "download">("");
  let copied = $state(false);
  let full = $state(false);
  const tableOf = (el: EventTarget | null) => (el as HTMLElement | null)?.closest('[data-streamdown="table-wrapper"]')?.querySelector("table") ?? undefined;
  $effect(() => {
    const close = (e: MouseEvent) => !e.composedPath().some((n) => n instanceof HTMLElement && n.dataset.sdMenu !== undefined) && (menu = "");
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  });
  async function copy(e: MouseEvent, format: "md" | "csv" | "tsv") {
    const table = tableOf(e.currentTarget);
    if (!table || !navigator?.clipboard?.write) return;
    const data = tableData(table);
    const text = format === "csv" ? toCsv(data, csvSeparator(r.controls)) : format === "tsv" ? toTsv(data) : toMarkdown(data);
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([table.outerHTML], { type: "text/html" }) })]);
      copied = true;
      menu = "";
      setTimeout(() => (copied = false), 2000);
    } catch {
      // As React Streamdown without onError: nothing.
    }
  }
  function download(e: MouseEvent, format: "csv" | "markdown") {
    const table = tableOf(e.currentTarget);
    if (!table) return;
    const data = tableData(table);
    const name = `${downloadName(r.controls, "table", "table")}.${format === "csv" ? "csv" : "md"}`;
    saveFile(name, format === "csv" ? toCsv(data, csvSeparator(r.controls)) : toMarkdown(data), format === "csv" ? "text/csv" : "text/markdown");
    menu = "";
  }
  $effect(() => {
    if (!full) return;
    const unlock = lockScroll();
    const key = (e: KeyboardEvent) => e.key === "Escape" && (full = false);
    document.addEventListener("keydown", key);
    return () => (document.removeEventListener("keydown", key), unlock());
  });
</script>

{#snippet copyButton()}
  <div class="relative" data-sd-menu>
    <button class={ACTION_BTN} disabled={r.isAnimating} onclick={() => (menu = menu === "copy" ? "" : "copy")} title={SD_TEXT.copyTable} type="button"><SdIcon name={copied ? "check" : "copy"} height={14} width={14} /></button>
    {#if menu === "copy"}
      <div class={MENU}>
        <button class={MENU_ITEM} onclick={(e) => copy(e, "md")} title={SD_TEXT.copyTableAsMarkdown} type="button">{SD_TEXT.tableFormatMarkdown}</button>
        <button class={MENU_ITEM} onclick={(e) => copy(e, "csv")} title={SD_TEXT.copyTableAsCsv} type="button">{SD_TEXT.tableFormatCsv}</button>
        <button class={MENU_ITEM} onclick={(e) => copy(e, "tsv")} title={SD_TEXT.copyTableAsTsv} type="button">{SD_TEXT.tableFormatTsv}</button>
      </div>
    {/if}
  </div>
{/snippet}
{#snippet downloadButton()}
  <div class="relative" data-sd-menu>
    <button class={ACTION_BTN} disabled={r.isAnimating} onclick={() => (menu = menu === "download" ? "" : "download")} title={SD_TEXT.downloadTable} type="button"><SdIcon name="download" size={14} /></button>
    {#if menu === "download"}
      <div class={MENU}>
        <button class={MENU_ITEM} onclick={(e) => download(e, "csv")} title={SD_TEXT.downloadTableAsCsv} type="button">{SD_TEXT.tableFormatCsv}</button>
        <button class={MENU_ITEM} onclick={(e) => download(e, "markdown")} title={SD_TEXT.downloadTableAsMarkdown} type="button">{SD_TEXT.tableFormatMarkdown}</button>
      </div>
    {/if}
  </div>
{/snippet}

<div class="my-4 flex flex-col gap-2 rounded-lg border border-border bg-sidebar p-2" data-streamdown="table-wrapper">
  {#if showCopy || showDownload || showFull}
    <div class="flex items-center justify-end gap-1">
      {#if showCopy}{@render copyButton()}{/if}
      {#if showDownload}{@render downloadButton()}{/if}
      {#if showFull}<button class={ACTION_BTN} disabled={r.isAnimating} onclick={() => (full = true)} title={SD_TEXT.viewFullscreen} type="button"><SdIcon name="maximize" size={14} /></button>{/if}
    </div>
  {/if}
  <div class="border-collapse overflow-x-auto overflow-y-auto rounded-md border border-border bg-background" style:max-height={maxHeight}>
    <table {...attrs} class={cn("w-full divide-y divide-border", classOf(node))} data-streamdown="table">{@render children()}</table>
  </div>
</div>

{#if full}
  <div use:portal aria-label={SD_TEXT.viewFullscreen} aria-modal="true" class="fixed inset-0 z-50 flex flex-col bg-background" data-streamdown="table-fullscreen" onclick={() => (full = false)} onkeydown={(e) => e.key === "Escape" && (full = false)} role="dialog" tabindex="-1">
    <div class="flex h-full flex-col" data-streamdown="table-wrapper" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()} role="presentation">
      <div class="flex items-center justify-end gap-1 p-4">
        {#if showCopy}{@render copyButton()}{/if}
        {#if showDownload}{@render downloadButton()}{/if}
        <button class="rounded-md p-1 text-muted-foreground transition-all hover:bg-muted hover:text-foreground" onclick={() => (full = false)} title={SD_TEXT.exitFullscreen} type="button"><SdIcon name="x" size={20} /></button>
      </div>
      <div class="flex-1 overflow-auto p-4 pt-0 [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10">
        <table class="w-full border-collapse border border-border" data-streamdown="table">{@render children()}</table>
      </div>
    </div>
  </div>
{/if}
