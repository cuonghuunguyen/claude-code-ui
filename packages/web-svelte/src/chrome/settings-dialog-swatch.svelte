<script lang="ts">
  import { swatchOf, type Theme, type ThemeId } from "@web/themes.ts";

  /** Light half = the theme's light card, dark half = its dark card. */
  let { id, list }: { id: ThemeId; list: readonly Theme[] } = $props();
  const sw = $derived(swatchOf(id, list));
</script>

<span class="inline-flex h-4 w-7 shrink-0 overflow-hidden rounded-[4px] ring-1 ring-border" aria-hidden="true" data-testid="settings-theme-swatch">
  <span class="flex-1" style:background={sw[0]}></span>
  <span class="flex-1" style:background={sw[1]}></span>
</span>
