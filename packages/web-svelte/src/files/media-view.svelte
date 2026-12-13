<script lang="ts">
  // Viewer tab for image, SVG, video and audio files (docs/spec.md "Editor"): the bytes come from the daemon's /media URL.
  // Keyed by the media URL by the parent: a new URL (file changed) resets the failure and the size.
  import type { FsMediaResult } from "@claude-ui/protocol";
  import { fileSize, mediaKind } from "@web/files.ts";
  import { baseName } from "@web/paths.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  const touch = "max-md:h-11 pointer-coarse:h-11";

  let { path, media, onShowSource }: { path: string; media: FsMediaResult; onShowSource?: () => void } = $props();
  const kind = $derived(mediaKind(path)!);
  let failed = $state(false);
  let fit = $state(true);
  let dims = $state<[number, number]>();
  const isImage = $derived(kind === "image" || kind === "svg");
  const onError = () => (failed = true);
</script>

<div class="flex min-h-0 flex-1 flex-col" data-testid="media-view">
  <div class="flex items-center gap-2 border-b px-2 py-1 text-xs">
    <span class="min-w-0 flex-1 truncate font-mono text-muted-foreground" title={path}>{baseName(path)}</span>
    <span class="shrink-0 text-muted-foreground" data-testid="media-info">{isImage && dims ? `${dims[0]}×${dims[1]} · ` : ""}{fileSize(media.size)}</span>
    {#if isImage && !failed}
      <Button size="xs" variant="outline" aria-pressed={!fit} onclick={() => (fit = !fit)} class={touch} data-testid="media-fit">100%</Button>
    {/if}
    {#if onShowSource}
      <Button size="xs" variant="outline" onclick={onShowSource} class={touch}>{t("files.media.showSource")}</Button>
    {/if}
  </div>
  <div class="grid min-h-0 flex-1 place-items-center overflow-auto bg-muted/40 p-4">
    {#if failed}
      <p role="status" class="text-muted-foreground text-sm" data-testid="file-notice">
        {t("files.media.unable", { kind: t(kind === "video" ? "files.media.video" : kind === "audio" ? "files.media.audio" : "files.media.image") })}
      </p>
    {:else if isImage}
      <img
        src={media.url}
        alt={baseName(path)}
        data-testid="media-image"
        onload={(e) => { const i = e.currentTarget as HTMLImageElement; dims = [i.naturalWidth, i.naturalHeight]; }}
        onerror={onError}
        class={fit ? "max-h-full max-w-full object-contain" : "max-w-none"}
      />
    {:else if kind === "video"}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video src={media.url} controls preload="metadata" playsinline data-testid="media-video" onerror={onError} class="max-h-full max-w-full"></video>
    {:else}
      <audio src={media.url} controls preload="metadata" data-testid="media-audio" onerror={onError} class="w-full max-w-xl"></audio>
    {/if}
  </div>
</div>
