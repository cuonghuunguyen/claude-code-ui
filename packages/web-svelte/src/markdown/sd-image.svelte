<!-- Port of React streamdown 2.7 (Apache-2.0, Copyright Vercel, Inc.). Modified: Svelte instead of React. See THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  // React Streamdown `MarkdownImg`: a wrapper with the image, a hover overlay and a download button; a pulse box while the URL streams.
  import type { Element } from "hast";
  import { INCOMPLETE_IMAGE_PLACEHOLDER } from "remend";
  import { cn } from "@web/lib/utils";
  import SdIcon from "./sd-icon.svelte";
  import { classOf } from "./hast";
  import { buttonOn, kindOn, MarkdownRenderContext, saveFile, SD_TEXT } from "./context";

  let { node, attrs }: { node: Element; attrs: Record<string, string | boolean> } = $props();
  const r = MarkdownRenderContext.get();
  const src = $derived(typeof node.properties?.src === "string" ? node.properties.src : undefined);
  const alt = $derived(typeof node.properties?.alt === "string" ? node.properties.alt : undefined);
  const controls = $derived(kindOn(r.controls, "image"));
  const sized = $derived(attrs.width != null || attrs.height != null);
  let loaded = $state(false);
  let failed = $state(false);
  let img = $state<HTMLImageElement>();
  $effect(() => {
    if (img?.complete) ((loaded = img.naturalWidth > 0), (failed = !loaded));
  });
  const showDownload = $derived((loaded || sized) && !failed && controls && buttonOn(r.controls, "image", "download"));
  const hidden = $derived(failed && !sized);
  const rest = $derived(Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== "src" && k !== "alt" && k !== "class")));
  async function download() {
    if (!src) return;
    try {
      const blob = await (await fetch(src)).blob();
      const file = new URL(src, window.location.origin).pathname.split("/").pop() || "";
      const ext = file.split(".").pop();
      let name = file;
      if (!(file.includes(".") && ext !== undefined && ext.length <= 4)) {
        const t = blob.type;
        const e = t.includes("jpeg") || t.includes("jpg") ? "jpg" : t.includes("png") ? "png" : t.includes("svg") ? "svg" : t.includes("gif") ? "gif" : t.includes("webp") ? "webp" : "png";
        name = `${(alt || file || "image").replace(/\.[^/.]+$/, "")}.${e}`;
      }
      saveFile(name, blob, blob.type);
    } catch {
      window.open(src, "_blank");
    }
  }
</script>

{#if src === INCOMPLETE_IMAGE_PLACEHOLDER}
  <div class="group relative my-4 inline-block" data-incomplete="true" data-streamdown="image-wrapper"><div class="h-24 w-48 animate-pulse rounded-lg bg-muted" data-streamdown="image-placeholder"></div></div>
{:else if src}
  <div class="group relative my-4 inline-block" data-streamdown="image-wrapper">
    <img bind:this={img} {alt} class={cn("max-w-full rounded-lg", hidden && "hidden", classOf(node))} data-streamdown="image" onerror={() => ((loaded = false), (failed = true))} onload={() => ((loaded = true), (failed = false))} {src} {...rest} />
    {#if hidden}<span class="text-muted-foreground text-xs italic" data-streamdown="image-fallback">{SD_TEXT.imageNotAvailable}</span>{/if}
    {#if controls}<div class="pointer-events-none absolute inset-0 hidden rounded-lg bg-black/10 group-hover:block" data-streamdown="image-overlay"></div>{/if}
    {#if showDownload}<button class="absolute right-2 bottom-2 flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border bg-background/90 shadow-sm backdrop-blur-sm transition-all duration-200 hover:bg-background opacity-0 group-hover:opacity-100" onclick={download} title={SD_TEXT.downloadImage} type="button"><SdIcon name="download" size={14} /></button>{/if}
  </div>
{/if}
