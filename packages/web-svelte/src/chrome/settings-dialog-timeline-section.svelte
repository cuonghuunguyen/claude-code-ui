<script lang="ts">
  import { saveSignalOnly } from "@web/signal.ts";
  import { keyText } from "@web/shortcuts.ts";
  import Switch from "@/components/app/switch.svelte";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import { signalOnly } from "@/lib/runes/signal.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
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
</Section>
