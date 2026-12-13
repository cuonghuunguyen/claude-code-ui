<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { t } from "@/lib/runes/i18n.svelte";
  import ImageThumb from "./images-image-thumb.svelte";

  // Prompt images: read pasted/dropped files as data URLs (readImages, readDataUrl: @web/image-files.ts), show them as thumbnails.
  /** `partId`: the user_text part the images belong to, to load the ones a snapshot or page left out. */
  interface Props {
    images: string[];
    onRemove?: (index: number) => void;
    partId?: string;
  }

  let { images, onRemove, partId }: Props = $props();
</script>

{#if images.length}
  <div class="flex flex-wrap items-start gap-2" data-testid="image-strip">
    {#each images as src, i (i)}
      <div class="relative max-w-full">
        <ImageThumb {src} index={i} compact={!!onRemove} {partId} />
        {#if onRemove}
          <button type="button" aria-label={t("files.image.remove", { n: i + 1 })} class="absolute -top-1.5 -right-1.5 rounded-full border bg-background p-0.5 hover:bg-muted" onclick={() => onRemove(i)}>
            <X class="size-3" />
          </button>
        {/if}
      </div>
    {/each}
  </div>
{/if}
