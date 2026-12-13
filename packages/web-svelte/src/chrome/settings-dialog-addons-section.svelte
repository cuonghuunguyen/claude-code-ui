<script lang="ts">
  import { t } from "@/lib/runes/i18n.svelte";
  import Section from "./settings-dialog-section.svelte";

  /** A way to the Addons dialog from Settings (it installs, approves and updates; Settings only links to it). */
  let { onAddons }: { onAddons: () => void } = $props();
</script>

<Section id="addons" title={t("settings.addons.title")}>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-addons-label" class="block text-sm">{t("settings.addons.label")}</span>
      <span id="settings-addons-hint" class="block text-muted-foreground text-xs">{t("settings.addons.hint")}</span>
    </div>
    <button type="button" onclick={onAddons} aria-describedby="settings-addons-hint" class="h-8 rounded-md border px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-manage-addons">
      {t("settings.addons.manage")}
    </button>
  </div>
</Section>
