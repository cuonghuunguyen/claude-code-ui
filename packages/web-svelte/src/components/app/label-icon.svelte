<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { iconSrc } from "@web/labels.ts";

  /** A label's icon (GH-515): an image from a raster data URL, else the emoji text. `class` sizes both. */
  let { icon, class: className }: { icon: string; class?: string } = $props();
  const src = $derived(iconSrc(icon));
</script>

{#if src}
  <img alt="" {src} class={cn("shrink-0 rounded-sm object-cover", className)} data-testid="label-glyph-img" />
{:else}
  <span aria-hidden="true" class={cn("grid shrink-0 place-items-center overflow-hidden leading-none", className)} data-testid="label-glyph-emoji">{icon}</span>
{/if}
