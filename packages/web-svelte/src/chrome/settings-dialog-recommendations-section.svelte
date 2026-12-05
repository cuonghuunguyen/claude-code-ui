<script lang="ts">
  import { setRecommendationsOn } from "@web/recommendations.ts";
  import Switch from "@/components/app/switch.svelte";
  import { recommendationsOn } from "@/lib/runes/recommendations.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import Section from "./settings-dialog-section.svelte";

  /** The master switch of recommendations (per browser). */
  const on = recommendationsOn();
</script>

<Section id="recs" title={t("settings.rec.title")}>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span class="block text-sm">{t("settings.rec.label")}</span>
      <span id="settings-rec-hint" class="block text-muted-foreground text-xs">
        {t("settings.rec.hint")}
      </span>
    </div>
    <Switch on={on.current} label={t("settings.rec.label")} held={false} onToggle={setRecommendationsOn} title={t("settings.rec.label")} describedBy="settings-rec-hint" testId="settings-recommendations" />
  </div>
</Section>
