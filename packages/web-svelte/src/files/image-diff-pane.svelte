<script lang="ts">
  import { fileSize } from "@web/files.ts";
  import { baseName } from "@web/paths.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { ImagePane } from "./image-diff.types.ts";

  /** One side: its media, or the notice why it cannot be shown. */
  let { id, label, path, pane }: { id: string; label: string; path: string; pane: ImagePane } = $props();
  let failed = $state<string>();
  let dims = $state<[number, number]>();
  const url = $derived(pane.media?.url);
</script>

<figure class="flex min-w-0 flex-col gap-1" data-testid={`image-${id}`}>
  <figcaption class="flex gap-2 text-muted-foreground text-xs">
    <span class="font-medium">{label}</span>
    {#if pane.media}
      <span data-testid="image-info">{dims ? `${dims[0]}×${dims[1]} · ` : ""}{fileSize(pane.media.size)}</span>
    {/if}
  </figcaption>
  <div class="flex min-h-40 items-center justify-center rounded bg-muted/40 px-6 py-4">
    {#if pane.error}
      <p role={pane.notice ? "status" : "alert"} class={pane.notice ? "text-muted-foreground" : "text-destructive"}>{pane.error}</p>
    {:else if failed === url}
      <p role="status" class="text-muted-foreground">{t("files.imageDiff.unable")}</p>
    {:else if url}
      {#key url}
        <img
          src={url}
          alt={t("files.imageDiff.alt", { name: baseName(path), label: label.toLowerCase() })}
          onload={(e) => { const i = e.currentTarget as HTMLImageElement; dims = [i.naturalWidth, i.naturalHeight]; }}
          onerror={() => (failed = url)}
          class="max-h-[60vh] max-w-full rounded border bg-background object-contain"
        />
      {/key}
    {/if}
  </div>
</figure>
