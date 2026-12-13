<script lang="ts">
  // The image of a tool result (Read, MCP screenshots): inline, or loaded with session.media when the snapshot left it out; PDFs and other types show only the caption.
  import { isPromptImage } from "@claude-ui/protocol";
  import { MediaContext } from "@/lib/context";
  import { mediaSrc } from "@/lib/runes/media.svelte";
  import MediaPlaceholder from "./media-notice.svelte";

  let { partId, index, m, alt }: { partId: string; index: number; m: { media: string; src?: string; omitted: boolean }; alt: string } = $props();
  const loader = MediaContext.get();
  const loads = $derived(m.omitted && isPromptImage(m.media));
  const media = mediaSrc(
    () => loader,
    () => partId,
    () => index,
    () => loads,
    () => m.src,
  );
</script>

{#if media.src}
  <img src={media.src} {alt} class="max-h-80 max-w-full rounded-md border object-contain" />
{:else if loads}
  <!-- The size of the image is not known (only its bytes): a fixed box about as tall as a typical screenshot. -->
  <MediaPlaceholder failed={media.failed} retry={media.retry} label={alt} class="h-52 w-full max-w-sm" />
{/if}
