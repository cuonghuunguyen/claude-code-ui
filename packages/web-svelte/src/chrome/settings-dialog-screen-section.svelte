<script lang="ts">
  import { saveKeepAwake, wakeLockReason, wakeLockSupported } from "@web/keep-awake.ts";
  import Switch from "@/components/app/switch.svelte";
  import { keepAwakeSetting } from "@/lib/runes/keep-awake.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import Section from "./settings-dialog-section.svelte";
  import type { Daemon, Save } from "./settings-dialog.ts";
  import type { Settings } from "@claude-ui/protocol";

  /** The Keep screen awake rows: this browser only; the titlebar button and the palette command change the same setting. */
  let { settings, daemon, saving, save }: { settings?: Settings; daemon?: Daemon; saving: boolean; save: Save } = $props();
  const ka = $derived(daemon?.keepAwake);
  // Keep screen awake also sets Keep computer awake, when this daemon can.
  const linked = $derived(!!settings?.power && !!ka?.supported);
  const s = keepAwakeSetting();
  const supported = wakeLockSupported();
</script>

<Section id="screen" title={t("settings.screen.title")}>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span class="block text-sm">{t("settings.screen.awake")}</span>
      <span id="settings-awake-hint" class="block text-muted-foreground text-xs">
        {supported ? t("settings.screen.awakeHint") : t("settings.screen.unavailable", { reason: wakeLockReason() })}
      </span>
    </div>
    <Switch on={s.current.on} label={t("settings.screen.awake")} held={!supported} onToggle={(on) => (saveKeepAwake({ ...s.current, on }), linked && void save({ power: { keepAwake: on } }))} title={t("settings.screen.awake")} describedBy="settings-awake-hint" testId="settings-keep-awake" />
  </div>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span class="block text-sm">{t("settings.screen.onlyRunning")}</span>
      <span id="settings-awake-running-hint" class="block text-muted-foreground text-xs">
        {t("settings.screen.onlyRunningHint")}
      </span>
    </div>
    <Switch on={s.current.onlyRunning} label={t("settings.screen.onlyRunning")} held={!s.current.on || !supported} onToggle={(onlyRunning) => saveKeepAwake({ ...s.current, onlyRunning })} title={t("settings.screen.onlyRunning")} describedBy="settings-awake-running-hint" testId="settings-keep-awake-running" />
  </div>
  {#if settings?.power}
    <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
      <div class="min-w-0 flex-1">
        <span class="block text-sm">{t("settings.screen.computer")}</span>
        <span id="settings-computer-awake-hint" class="block text-muted-foreground text-xs">
          {ka && !ka.supported ? t("settings.screen.computerUnsupported") : t("settings.screen.computerHint")}
        </span>
        {#if ka?.error && settings.power.keepAwake}
          <span id="settings-computer-awake-error" class="block text-destructive text-xs" data-testid="settings-computer-awake-error">
            {t("settings.screen.computerError", { error: ka.error })}
          </span>
        {/if}
      </div>
      <Switch on={settings.power.keepAwake} label={t("settings.screen.computer")} held={saving || ka?.supported === false} onToggle={(on) => void save({ power: { keepAwake: on } })} title={t("settings.screen.computer")} describedBy="settings-computer-awake-hint settings-computer-awake-error" testId="settings-computer-awake" />
    </div>
  {/if}
</Section>
