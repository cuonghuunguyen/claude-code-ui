<script lang="ts">
  // The inside of the side panel (`sidePanel` snippet) and the bottom panel (`terminal` snippet): the dock header and the slots of the panes the area holds (App.tsx 4070-4090, 4823-4848).
  // The pane contents render once in `shell-pane-hosts.svelte`; each host sits in the slot of the area that holds the pane. Docked session bodies follow the panes.
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import ChevronUpIcon from "@lucide/svelte/icons/chevron-up";
  import SquareTerminalIcon from "@lucide/svelte/icons/square-terminal";
  import XIcon from "@lucide/svelte/icons/x";
  import { areaOf, flipSide, saveLayout, type DockArea } from "@web/layout.ts";
  import { withKey } from "@web/shortcuts.ts";
  import DockHeader from "@/chrome/dock-area.svelte";
  import PaneSlot from "@/chrome/dock-area-pane-slot.svelte";
  import { QUIET_PRESSED } from "@/chrome/tabs-bar";
  import IconButton from "@/chrome/tabs-bar-icon-button.svelte";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";
  import ShellDockedBody from "./shell-docked-body.svelte";

  let { area }: { area: DockArea } = $props();
  const app = useApp();
  const pn = app.panels;
  const specOf = keymap();
  const panes = $derived(pn.areaPanes(area));
  // The pane tabs of the side panel carry the terminal toggle unless the terminal lives there; React `extra={terminalToggle}` (false: none).
  const terminalToggle = $derived(areaOf(pn.layout, "terminal") !== "side");
</script>

{#snippet sideExtra()}
  {#if terminalToggle}
    <IconButton class={QUIET_PRESSED} label={withKey(t("app.main.toggleTerminal"), specOf("terminal.toggle"))} pressed={pn.inSight("terminal")} onClick={() => app.term.toggleTerminal()} testId="terminal-toggle" command="terminal.toggle">
      <SquareTerminalIcon />
    </IconButton>
  {/if}
{/snippet}

{#snippet bottomExtra()}
  <IconButton label={pn.bottomMax ? t("app.main.restorePanel") : t("app.main.maximizePanel")} pressed={pn.bottomMax} onClick={() => (pn.bottomMax = !pn.bottomMax)} testId="dock-maximize">
    {#if pn.bottomMax}<ChevronDownIcon />{:else}<ChevronUpIcon />{/if}
  </IconButton>
  <IconButton label={t("app.main.hideBottomPanel")} onClick={() => ((pn.bottomOpen = false), app.ws.focusShownPrompt())} testId="dock-hide">
    <XIcon />
  </IconButton>
{/snippet}

<DockHeader
  {area}
  {panes}
  active={pn.activeOf(area)}
  changes={pn.changeCount}
  side={area === "side" ? pn.layout.side : undefined}
  onSelect={pn.selectPane}
  onMove={(p, to, before) => app.docks.move(p, to, before)}
  onFlipSide={area === "side" ? () => saveLayout(flipSide(pn.layout)) : undefined}
  onReset={() => app.docks.resetPanes()}
  extra={area === "side" ? sideExtra : bottomExtra}
  drag={app.docks.drag}
  dropAt={app.docks.dropAt}
  onDrag={(p) => (app.docks.drag = p)}
  onDropAt={(d) => (app.docks.dropAt = d)}
  {...app.docks.tabDrop(area)}
  {...app.docks.dockedProps(area)}
/>
{#each panes as p (p)}
  <PaneSlot host={pn.hosts[p]} />
{/each}
{#each app.docks.dockedHere(area) as id (app.ws.tabKeys[id] ?? id)}
  <ShellDockedBody {id} {area} />
{/each}
