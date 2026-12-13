<script lang="ts">
  import { APP_ICON_MAX, APP_ICON_PX, APP_NAME_DEFAULT } from "@claude-ui/protocol";
  import { saveApp } from "@web/app-icon.ts";
  import type { Request } from "@web/client.ts";
  import LabelIcon from "@/components/app/label-icon.svelte";
  import { appIcon, appName } from "@/lib/runes/app-icon.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import LabelDialog from "./label-dialog.svelte";

  /** The app icon (daemon setting, every browser): the browser tab at once, an installed app via its manifest. */
  let { request }: { request: <T>(msg: Request) => Promise<T> } = $props();
  const iconRune = appIcon();
  const nameRune = appName();
  const icon = $derived(iconRune.current);
  const name = $derived(nameRune.current);
  // The default name is no custom name: the dialog shows it as the placeholder.
  const custom = $derived(name === APP_NAME_DEFAULT ? "" : name);
  let editing = $state(false);
</script>

<div class="flex items-center gap-3 border-t py-2 max-md:min-h-11" data-testid="settings-app-icon">
  {#if icon}<LabelIcon {icon} class="size-8 text-2xl" />{:else}<img alt="" src="/icon.svg" class="size-8 shrink-0 rounded-sm" />{/if}
  <div class="min-w-0 flex-1">
    <span id="settings-app-icon-label" class="block text-sm">{t("settings.appIcon.label")}</span>
    <span class="block truncate font-medium text-sm" data-testid="settings-app-name">{name}</span>
    <span id="settings-app-icon-hint" class="block text-muted-foreground text-xs">{t("settings.appIcon.hint")}</span>
  </div>
  <button type="button" onclick={() => (editing = true)} aria-describedby="settings-app-icon-hint" class="h-8 shrink-0 rounded-md border px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-app-icon-change">
    {t("settings.appIcon.change")}
  </button>
  <LabelDialog
    open={editing}
    iconPx={APP_ICON_PX}
    iconMax={APP_ICON_MAX}
    title={t("settings.appIcon.label")}
    fallbackName={APP_NAME_DEFAULT}
    label={icon || custom ? { ...(custom && { name: custom }), ...(icon && { icon }) } : undefined}
    onSave={(l) => saveApp(request, { icon: l?.icon ?? "", name: l?.name?.trim() ?? "" })}
    onClose={() => (editing = false)}
  />
</div>
