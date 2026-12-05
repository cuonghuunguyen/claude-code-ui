<script lang="ts">
  // The `headerActions` snippet (App.tsx 4189-4211): the theme toggle. Plan meter, quick open, keep awake and the dock toggles come with their slices.
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import MoonIcon from "@lucide/svelte/icons/moon";
  import SunIcon from "@lucide/svelte/icons/sun";
  import { nextPref } from "@web/theme.ts";
  import IconButton from "@/chrome/tabs-bar-icon-button.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const ThemeIcon = $derived({ system: MonitorIcon, light: SunIcon, dark: MoonIcon }[app.ui.theme]);
</script>

<!-- Below sm the tab switcher needs the width for the session name: search and theme live in the drawer. -->
<IconButton class="max-sm:hidden" label={t("app.main.themeLabel", { theme: t(`app.main.theme.${app.ui.theme}`) })} onClick={() => (app.ui.theme = nextPref(app.ui.theme))} testId="theme-toggle">
  <ThemeIcon />
</IconButton>
