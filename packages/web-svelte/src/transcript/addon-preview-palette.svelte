<script lang="ts">
  import type { PaletteItem } from "@web/palette-types.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import CommandPalette from "../composer/palette.svelte";

  let { onClose }: { onClose: () => void } = $props();

  const items: PaletteItem[] = $derived([
    { id: "preview.a", title: t("addonPreview.paletteA"), group: t("addonPreview.paletteGroup"), groupId: "addonPreview.paletteGroup", run: onClose },
    { id: "preview.b", title: t("addonPreview.paletteB"), group: t("addonPreview.paletteGroup"), groupId: "addonPreview.paletteGroup", run: onClose },
  ]);
</script>

<CommandPalette {items} {onClose} />
