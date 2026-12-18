<script lang="ts">
  // GH-1265: the side panel and terminal toggles of the titlebar, also in the header of a session Popup window.
  import PanelLeftIcon from "@lucide/svelte/icons/panel-left";
  import PanelRightIcon from "@lucide/svelte/icons/panel-right";
  import SquareTerminalIcon from "@lucide/svelte/icons/square-terminal";
  import { withKey } from "@web/shortcuts.ts";
  import IconButton from "@/chrome/tabs-bar-icon-button.svelte";
  import { QUIET_PRESSED } from "@/chrome/tabs-bar";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const specOf = keymap();
  const pn = app.panels;
</script>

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
