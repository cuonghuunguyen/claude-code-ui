<script lang="ts">
  // The `headerActions` snippet (App.tsx 4189-4211): the theme toggle and the side panel and terminal toggles (S4). The plan meter and quick open come first.
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import MoonIcon from "@lucide/svelte/icons/moon";
  import PanelLeftIcon from "@lucide/svelte/icons/panel-left";
  import PanelRightIcon from "@lucide/svelte/icons/panel-right";
  import SearchIcon from "@lucide/svelte/icons/search";
  import SquareArrowOutUpRightIcon from "@lucide/svelte/icons/square-arrow-out-up-right";
  import SquareTerminalIcon from "@lucide/svelte/icons/square-terminal";
  import SunIcon from "@lucide/svelte/icons/sun";
  import { isPaneRef } from "@web/pane-ref.ts";
  import { withKey } from "@web/shortcuts.ts";
  import { isSession } from "@web/split.ts";
  import { nextPref } from "@web/theme.ts";
  import { quickOpenLabel } from "@web/quick-open-key.ts";
  import PlanMeter from "@/composer/plan-meter.svelte";
  import KeepAwakeButton from "@/composer/keep-awake-button.svelte";
  import IconButton from "@/chrome/tabs-bar-icon-button.svelte";
  import { QUIET_PRESSED } from "@/chrome/tabs-bar";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const specOf = keymap();
  const pn = app.panels;
  /** GH-1243: the active session or pane tab in its own Popup window (wide screens only). */
  const popTarget = $derived(app.popups.supported && app.ws.activeId && (isSession(app.ws.activeId) || isPaneRef(app.ws.activeId)) ? app.ws.activeId : undefined);
  const ThemeIcon = $derived({ system: MonitorIcon, light: SunIcon, dark: MoonIcon }[app.ui.theme]);
</script>

{#if app.cmds.meterUsage && app.conn.status !== "unauthorized" && app.send.shownCaps.planMeter}
  <PlanMeter usage={app.cmds.meterUsage} project={app.cmds.planProject} switcher={app.cmds.meterSwitcher} />
{/if}
<!-- Below sm the tab switcher needs the width for the session name: search and theme live in the drawer. -->
{#if app.cmds.canQuickOpen}
  <IconButton class="max-sm:hidden" label={quickOpenLabel()} onClick={() => app.cmds.showQuickOpen()} testId="quick-open-button" command="file.open">
    <SearchIcon />
  </IconButton>
{/if}
{#if popTarget}
  <IconButton label={t("app.popup.open")} onClick={() => app.popups.open(popTarget)} testId="popup-open-main">
    <SquareArrowOutUpRightIcon />
  </IconButton>
{/if}
<KeepAwakeButton class="max-sm:hidden" status={app.alerts.awake.status} error={app.alerts.awake.error} onToggle={app.alerts.toggleScreen} testId="keep-awake" />
<IconButton class="max-sm:hidden" label={t("app.main.themeLabel", { theme: t(`app.main.theme.${app.ui.theme}`) })} onClick={() => (app.ui.theme = nextPref(app.ui.theme))} testId="theme-toggle">
  <ThemeIcon />
</IconButton>
{#if pn.panelHost}
  <IconButton
    class="max-lg:hidden aria-expanded:bg-transparent aria-expanded:text-faint aria-expanded:shadow-none aria-expanded:hover:bg-accent aria-expanded:hover:text-foreground"
    label={pn.sideEmpty ? t("app.main.noSidePanes") : withKey(t("app.main.toggleSidePanel"), specOf("panel.toggle"))}
    disabled={pn.sideEmpty}
    expanded={pn.panel && !pn.sideEmpty}
    controls="side-panel"
    onClick={() => ((pn.bottomMax = false), (pn.panel = !pn.panel))}
    testId="panel-toggle"
    command="panel.toggle"
  >
    {#if pn.layout.side === "left"}<PanelLeftIcon />{:else}<PanelRightIcon />{/if}
  </IconButton>
  <IconButton class={`max-lg:hidden ${QUIET_PRESSED}`} label={withKey(t("app.main.toggleTerminal"), specOf("terminal.toggle"))} pressed={pn.inSight("terminal")} onClick={() => app.term.toggleTerminal()} testId="terminal-toggle-titlebar" command="terminal.toggle">
    <SquareTerminalIcon />
  </IconButton>
{/if}
