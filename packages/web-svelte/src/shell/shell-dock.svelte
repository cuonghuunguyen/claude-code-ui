<script lang="ts">
  // The inside of the side panel (`sidePanel` snippet) and the bottom panel (`terminal` snippet): the dock header and the slots of the panes the area holds (App.tsx 4070-4090, 4823-4848).
  // The pane contents render once in `shell-pane-hosts.svelte`; each host sits in the slot of the area that holds the pane. Docked session bodies follow the panes.
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import ChevronUpIcon from "@lucide/svelte/icons/chevron-up";
  import SquareArrowOutUpRightIcon from "@lucide/svelte/icons/square-arrow-out-up-right";
  import SquareTerminalIcon from "@lucide/svelte/icons/square-terminal";
  import XIcon from "@lucide/svelte/icons/x";
  import { areaOf, flipSide, saveLayout, type DockArea } from "@web/layout.ts";
  import { withKey } from "@web/shortcuts.ts";
  import DockHeader from "@/chrome/dock-area.svelte";
  import PaneSlot from "@/chrome/dock-area-pane-slot.svelte";
  import { QUIET_PRESSED } from "@/chrome/tabs-bar";
  import IconButton from "@/chrome/tabs-bar-icon-button.svelte";
  import { Button } from "@/components/ui/button";
  import { refOf } from "@web/pane-ref.ts";
  import { droppedOutside } from "@web/popup-window.ts";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";
  import ShellDockedBody from "./shell-docked-body.svelte";

  let { area }: { area: DockArea } = $props();
  const app = useApp();
  const pn = app.panels;
  const specOf = keymap();
  const panes = $derived(pn.areaPanes(area));
  // The docked sessions, and the hidden ones of left workspaces.
  const docked = $derived([...app.docks.dockedHere(area), ...app.ws.kept.filter((id) => !app.ws.tabs.includes(id) && app.ws.docked[id] === area)]);
  // The pane tabs of the side panel carry the terminal toggle unless the terminal lives there; React `extra={terminalToggle}` (false: none).
  const terminalToggle = $derived(areaOf(pn.layout, "terminal") !== "side");
  /** GH-1243: the pane this area shows, opened in its own Popup window (wide screens only). */
  const shown = $derived(pn.activeOf(area));
  const popped = $derived(!!shown && app.popups.poppedPane(shown));
  const popRef = $derived.by(() => {
    const owner = shown ? pn.paneOwnerOf(shown) : undefined;
    return shown && owner ? refOf({ kind: shown as never, owner }) : undefined;
  });
</script>

{#snippet popOut()}
  {#if app.popups.supported && shown && !popped && popRef}
    <IconButton label={t("app.popup.open")} onClick={() => app.popups.openKind(shown, area)} testId="popup-open">
      <SquareArrowOutUpRightIcon />
    </IconButton>
  {/if}
{/snippet}

{#snippet sideExtra()}
  {@render popOut()}
  {#if terminalToggle}
    <IconButton class={QUIET_PRESSED} label={withKey(t("app.main.toggleTerminal"), specOf("terminal.toggle"))} pressed={pn.inSight("terminal")} onClick={() => app.term.toggleTerminal()} testId="terminal-toggle" command="terminal.toggle">
      <SquareTerminalIcon />
    </IconButton>
  {/if}
{/snippet}

{#snippet bottomExtra()}
  {@render popOut()}
  <IconButton label={pn.bottomMax ? t("app.main.restorePanel") : t("app.main.maximizePanel")} pressed={pn.bottomMax} onClick={() => (pn.bottomMax = !pn.bottomMax)} testId="dock-maximize">
    {#if pn.bottomMax}<ChevronDownIcon />{:else}<ChevronUpIcon />{/if}
  </IconButton>
  <IconButton label={t("app.main.hideBottomPanel")} onClick={() => ((pn.bottomOpen = false), app.ws.focusShownPrompt())} testId="dock-hide">
    <XIcon />
  </IconButton>
{/snippet}

<DockHeader
  noMain={!!app.popup}
  {area}
  {panes}
  active={pn.activeOf(area)}
  changes={pn.changeCount}
  side={area === "side" ? pn.layout.side : undefined}
  onSelect={pn.selectPane}
  onMove={(p, to, before) => app.docks.move(p, to, before)}
  onFlipSide={area === "side" ? () => saveLayout(flipSide(pn.layout)) : undefined}
  onReset={() => app.docks.resetPanes()}
  onDragOut={(what, e) => {
    if (!droppedOutside(e, window)) return;
    const at = { x: e.screenX, y: e.screenY };
    if ("docked" in what) app.popups.open(what.docked, area, { at });
    else app.popups.openKind(what.pane, area, at);
  }}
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
{#if popped && popRef}
  <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4 text-center text-muted-foreground text-sm" data-testid="popup-placeholder">
    <p>{t("app.popup.shown")}</p>
    <div class="flex flex-wrap justify-center gap-2">
      <Button type="button" variant="secondary" size="sm" class="max-md:h-11" onclick={() => app.popups.focus(popRef)}>{t("app.popup.focus")}</Button>
      <Button type="button" variant="ghost" size="sm" class="max-md:h-11" onclick={() => app.popups.closeWindow(popRef)}>{t("app.popup.returnHere")}</Button>
    </div>
  </div>
{/if}
{#each docked as id (app.ws.tabKeys[id] ?? id)}
  <ShellDockedBody {id} {area} />
{/each}
