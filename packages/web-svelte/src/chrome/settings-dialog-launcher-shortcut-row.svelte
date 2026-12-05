<script lang="ts">
  import type { Request } from "@web/client.ts";
  import Switch from "@/components/app/switch.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The Launcher shortcut switch: creates or removes the OS entry on the Hub's machine; the state comes from settings.get. */
  let { installed, request, onInstalled, onError }: { installed: boolean; request: <T>(msg: Request) => Promise<T>; onInstalled: (on: boolean) => void; onError: (m: string) => void } = $props();
  let busy = $state(false);
  const toggle = (on: boolean) => {
    busy = true;
    request<{ installed: boolean }>({ type: "launcher.shortcut", on })
      .then(
        (r) => (onInstalled(r.installed), onError("")),
        (e: Error) => onError(e.message),
      )
      .finally(() => (busy = false));
  };
</script>

<div class="flex shrink-0 items-center gap-3 border-t py-2 max-md:min-h-11">
  <div class="min-w-0 flex-1">
    <span class="block text-sm">{t("settings.launcher.shortcut.label")}</span>
    <span id="settings-launcher-shortcut-hint" class="block text-muted-foreground text-xs">{t("settings.launcher.shortcut.hint")}</span>
  </div>
  <Switch on={installed} label={t("settings.launcher.shortcut.label")} held={busy} onToggle={toggle} title={t("settings.launcher.shortcut.label")} describedBy="settings-launcher-shortcut-hint" testId="settings-launcher-shortcut" />
</div>
