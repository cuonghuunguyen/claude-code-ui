<script lang="ts">
  import type { Settings } from "@claude-ui/protocol";
  import { IN_APP_EVENT, loadInApp, saveInApp } from "@web/notify.ts";
  import Switch from "@/components/app/switch.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Daemon, PushUi, Save } from "./settings-dialog.ts";

  /** In-app (per browser; the page hears it through IN_APP_EVENT), Push (this browser's subscription) and Desktop (daemon-side) rows. */
  let { push, settings, daemon, saving, save }: { push?: PushUi; settings?: Settings; daemon?: Daemon; saving: boolean; save: Save } = $props();
  let inApp = $state(loadInApp());
  $effect(() => {
    const sync = (e: Event) => (inApp = (e as CustomEvent<boolean>).detail ?? loadInApp());
    window.addEventListener(IN_APP_EVENT, sync);
    return () => window.removeEventListener(IN_APP_EVENT, sync);
  });
</script>

<section aria-labelledby="settings-notifications-title" class="flex flex-col" data-testid="settings-notifications">
  <h3 id="settings-notifications-title" class="pb-1 font-medium text-[13px] text-muted-foreground">
    {t("settings.notifications.title")}
  </h3>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span class="block text-sm">{t("settings.inApp.label")}</span>
      <span id="settings-in-app-hint" class="block text-muted-foreground text-xs">
        {t("settings.inApp.hint")}
      </span>
    </div>
    <Switch on={inApp} label={t("settings.inApp.label")} held={false} onToggle={(on) => ((inApp = on), saveInApp(on))} title={t("settings.inApp.label")} describedBy="settings-in-app-hint" testId="settings-in-app" />
  </div>
  {#if push}
    <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
      <div class="min-w-0 flex-1">
        <span class="block text-sm">{t("settings.push.label")}</span>
        <span id="settings-push-hint" class="block text-muted-foreground text-xs">
          {push.supported ? t("settings.push.hint") : t("settings.push.unsupported")}
        </span>
        {#if push.error}
          <span role="alert" class="mt-1 block text-destructive text-xs">
            {push.error}
          </span>
        {/if}
      </div>
      <Switch on={push.on} label={t("settings.push.label")} held={!push.supported || push.busy} onToggle={push.toggle} title={t("settings.push.label")} describedBy="settings-push-hint" testId="settings-push" />
    </div>
  {/if}
  <!-- An older daemon sends no `notifications`: no row. -->
  {#if settings?.notifications}
    <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
      <div class="min-w-0 flex-1">
        <span class="block text-sm">{daemon?.host ? t("settings.desktop.labelHost", { host: daemon.host }) : t("settings.desktop.label")}</span>
        <span id="settings-notifications-desktop-hint" class="block text-muted-foreground text-xs">
          {daemon?.desktopForcedOff ? t("settings.desktop.forcedOff") : t("settings.desktop.hint")}
        </span>
      </div>
      <Switch
        on={settings.notifications.desktop && !daemon?.desktopForcedOff}
        label={t("settings.desktop.short")}
        held={saving || !!daemon?.desktopForcedOff}
        onToggle={(on) => void save({ notifications: { desktop: on } })}
        title={t("settings.desktop.short")}
        describedBy="settings-notifications-desktop-hint"
        testId="settings-notifications-desktop"
      />
    </div>
  {/if}
</section>
