<script lang="ts">
  import type { Settings } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { enabledAddons } from "@web/addons.ts";
  import { BUBBLE_EVENT, loadBubblePrefs, saveBubblePrefs } from "@web/assistant-bubble.ts";
  import { getThemeOptions, setColorTheme, setThemeOption } from "@web/theme.ts";
  import { addonThemes, THEMES, type ThemeId } from "@web/themes.ts";
  import Switch from "@/components/app/switch.svelte";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { AddonsContext } from "@/lib/context";
  import { colorTheme, dark as darkRune } from "@/lib/runes/theme.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import AppIconRow from "./settings-dialog-app-icon-row.svelte";
  import LanguageRow from "./settings-dialog-language-row.svelte";
  import OptionRow from "./settings-dialog-option-row.svelte";
  import Swatch from "./settings-dialog-swatch.svelte";

  /** The colour theme (per browser; the titlebar button still cycles light / dark / system inside it). */
  let { app, request }: { app?: Settings["app"]; request: <T>(msg: Request) => Promise<T> } = $props();
  const stored = colorTheme();
  const dark = darkRune();
  // Built-in themes, then those of the enabled addons. A stored addon theme whose addon is off shows Default (its look is the default tokens).
  const addons = AddonsContext.get();
  const list = $derived([...THEMES, ...addonThemes(enabledAddons(addons.current.addons))]);
  const id = $derived(list.some((th) => th.id === stored.current) ? stored.current : "default");
  let optionsRev = $state(0);
  const options = $derived.by(() => {
    void optionsRev;
    return getThemeOptions(list.find((th) => th.id === id));
  });
  // The Assistant bubble (per browser): the overlay stays reachable by Ctrl+Alt+A while it is hidden.
  let bubble = $state(loadBubblePrefs());
  $effect(() => {
    const sync = () => (bubble = loadBubblePrefs());
    window.addEventListener(BUBBLE_EVENT, sync);
    return () => window.removeEventListener(BUBBLE_EVENT, sync);
  });
  const items = $derived(list.map((th) => ({ value: th.id, label: th.name })));
</script>

<section aria-labelledby="settings-appearance-title" class="flex flex-col" data-testid="settings-appearance">
  <h3 id="settings-appearance-title" class="pb-1 font-medium text-[13px] text-muted-foreground">
    {t("settings.appearance.title")}
  </h3>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-theme-label" class="block text-sm">{t("settings.theme.label")}</span>
      <span id="settings-theme-hint" class="block text-muted-foreground text-xs">{t("settings.theme.hint")}</span>
    </div>
    <Select value={id} {items} onValueChange={(v) => v && setColorTheme(v as ThemeId)}>
      <SelectTrigger aria-labelledby="settings-theme-label" aria-describedby="settings-theme-hint" data-testid="settings-theme" class="w-44 max-md:data-[size=default]:h-11">
        <SelectValue>
          {#snippet children(v)}
            <Swatch id={(v ?? "default") as ThemeId} {list} />
            {list.find((th) => th.id === v)?.name ?? v}
          {/snippet}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {#each list as th (th.id)}
          <SelectItem value={th.id} label={th.name} data-testid="settings-theme-{th.id}">
            <Swatch id={th.id} {list} />
            {th.name}
            {#if !th.light && th.dark}<span class="text-muted-foreground text-xs">{t("settings.theme.darkOnly")}</span>{/if}
          </SelectItem>
        {/each}
      </SelectContent>
    </Select>
  </div>
  {#each options as o (o.id)}
    <OptionRow {o} onSet={(v) => (setThemeOption(id, o.id, v), optionsRev++)} />
  {/each}
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-assistant-bubble-label" class="block text-sm">{t("settings.appearance.assistantBubble")}</span>
      <span id="settings-assistant-bubble-hint" class="block text-muted-foreground text-xs">{t("settings.appearance.assistantBubbleHint")}</span>
    </div>
    <Switch on={!bubble.hidden} label={t("settings.appearance.assistantBubble")} held={false} onToggle={(on) => saveBubblePrefs({ ...loadBubblePrefs(), hidden: on ? undefined : true })} title={t("settings.appearance.assistantBubble")} describedBy="settings-assistant-bubble-hint" testId="settings-assistant-bubble" />
  </div>
  <LanguageRow />
  {#if app}<AppIconRow {request} />{/if}
  {#if id === "dracula" && !dark.current}
    <div data-testid="settings-theme-dracula-warning" class="flex flex-col pb-2">
      <Banner kind="warning">{t("settings.theme.draculaWarning")}</Banner>
    </div>
  {/if}
</section>
