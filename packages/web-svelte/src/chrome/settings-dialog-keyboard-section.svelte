<script lang="ts">
  import KeyTipsRow from "@/components/app/key-tip-key-tips-row.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import Section from "./settings-dialog-section.svelte";

  /** Opens the Keyboard shortcuts dialog; the shortcut tips switch below it. */
  let { onShortcuts }: { onShortcuts: () => void } = $props();
</script>

<Section id="keyboard" title={t("settings.keyboard.title")}>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-keyboard-label" class="block text-sm">{t("settings.keyboard.shortcuts")}</span>
      <span id="settings-keyboard-hint" class="block text-muted-foreground text-xs">{t("settings.keyboard.hint")}</span>
    </div>
    <button type="button" onclick={onShortcuts} aria-describedby="settings-keyboard-hint" class="h-8 rounded-md border px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-shortcuts">
      {t("settings.keyboard.customize")}
    </button>
  </div>
  <KeyTipsRow />
</Section>
