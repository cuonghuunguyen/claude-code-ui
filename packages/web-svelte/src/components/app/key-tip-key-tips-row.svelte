<script lang="ts">
  import { setKeyTipsOn } from "@web/key-tips.ts";
  import { keyTipsOn } from "@/lib/runes/key-tips.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import Switch from "./switch.svelte";

  /** Settings › Keyboard row (KeyTipsRow). */
  const on = keyTipsOn();
</script>

<div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
  <div class="min-w-0 flex-1">
    <span class="block text-sm">{t("keyTip.label")}</span>
    <span id="settings-key-tips-hint" class="block text-muted-foreground text-xs">{t("keyTip.hint")}</span>
  </div>
  <Switch on={on.current} label={t("keyTip.label")} held={false} onToggle={setKeyTipsOn} title={t("keyTip.label")} describedBy="settings-key-tips-hint" testId="settings-key-tips" />
</div>
