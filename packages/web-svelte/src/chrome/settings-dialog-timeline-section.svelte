<script lang="ts">
  import { saveSignalOnly } from "@web/signal.ts";
  import { saveThinking } from "@web/thinking.ts";
  import { saveTimestamps } from "@web/timestamps.ts";
  import { keyText } from "@web/shortcuts.ts";
  import Switch from "@/components/app/switch.svelte";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import { signalOnly } from "@/lib/runes/signal.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { thinkingShown } from "@/lib/runes/thinking.svelte";
  import { timestampsShown } from "@/lib/runes/timestamps.svelte";
  import Section from "./settings-dialog-section.svelte";

  /** The Signal only row: one browser-wide preference, also toggled by the palette command and its shortcut. */
  const on = signalOnly();
  const specOf = keymap();
  const keys = $derived(keyText(specOf("signal.toggle")));
</script>

<Section id="timeline" title={t("settings.timeline.title")}>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-timeline-signal-label" class="block text-sm">
        {t("settings.timeline.signal")} {#if keys}<kbd class="ml-1 rounded border px-1 font-mono text-[10px] text-muted-foreground" data-testid="settings-signal-keys">{keys}</kbd>{/if}
      </span>
      <span id="settings-timeline-signal-hint" class="block text-muted-foreground text-xs">
        {t("settings.timeline.hint")}
      </span>
    </div>
    <Switch on={on.current} label={t("settings.timeline.signal")} held={false} onToggle={saveSignalOnly} title={on.current ? t("settings.timeline.showAll") : t("settings.timeline.fold")} describedBy="settings-timeline-signal-hint" testId="settings-signal-only" />
  </div>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-timeline-thinking-label" class="block text-sm">{t("settings.timeline.thinking")}</span>
      <span id="settings-timeline-thinking-hint" class="block text-muted-foreground text-xs">
        {t("settings.timeline.thinkingHint")}
      </span>
    </div>
    <Switch on={thinkingShown.current} label={t("settings.timeline.thinking")} held={false} onToggle={(v) => saveThinking(v ? "show" : "hide")} title={thinkingShown.current ? t("settings.timeline.thinkingOn") : t("settings.timeline.thinkingOff")} describedBy="settings-timeline-thinking-hint" testId="settings-show-thinking" />
  </div>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-timeline-timestamps-label" class="block text-sm">{t("settings.timeline.timestamps")}</span>
      <span id="settings-timeline-timestamps-hint" class="block text-muted-foreground text-xs">
        {t("settings.timeline.timestampsHint")}
      </span>
    </div>
    <Switch on={timestampsShown.current} label={t("settings.timeline.timestamps")} held={false} onToggle={saveTimestamps} title={timestampsShown.current ? t("settings.timeline.timestampsOn") : t("settings.timeline.timestampsOff")} describedBy="settings-timeline-timestamps-hint" testId="settings-show-timestamps" />
  </div>
</Section>
