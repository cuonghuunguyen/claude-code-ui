<script lang="ts">
  // The app: the shell state of `createApp()` rendered through the frame `App.svelte` (App.tsx App(), 4093-5178).
  // Root contexts hold stable values (a getter object, a forwarder): a context set at init never changes later.
  import { untrack } from "svelte";
  import { avatarColors, isHidden, NEW_TAB, FOCUS_TAB } from "@web/tabs.ts";
  import App from "../App.svelte";
  import PaneFallback from "@/components/app/lazy-dialog-pane-fallback.svelte";
  import Backdrop from "@/components/app/backdrop.svelte";
  import { TooltipProvider } from "@/components/ui/tooltip";
  import Slots from "@/components/app/slots.svelte";
  import OnFirstOpen from "@/components/app/lazy-dialog.svelte";
  import { AddonApiContext, AddonCommandContext, AddonStatusContext, AddonsContext, AvatarColors, ClaudeLoginContext, OpenExternalContext, RunInTerminalContext, QuickCompactSourceContext, SideLabel, SideState, VisualizeContext, VisualizeReadContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { AppContext } from "./app-context.ts";
  import { parsePopupUrl } from "@web/popup-window.ts";
  import { enabledAddons } from "@web/addons.ts";
  import { createApp } from "./app.svelte.ts";
  import PopupShell from "./popup-shell.svelte";
  import ShellFileDialogs from "./shell-file-dialogs.svelte";
  import ShellConfigDialogs from "./shell-config-dialogs.svelte";
  import ShellDock from "./shell-dock.svelte";
  import ShellDropStrip from "./shell-drop-strip.svelte";
  import ShellDialogs from "./shell-dialogs.svelte";
  import ShellHeaderActions from "./shell-header-actions.svelte";
  import ShellOverlays from "./shell-overlays.svelte";
  import ShellAssistantBubble from "./shell-assistant-bubble-loader.svelte";
  import ShellPickers from "./shell-pickers.svelte";
  import ShellPrefixHint from "./shell-prefix-hint.svelte";
  import ShellMain from "./shell-main.svelte";
  import ShellMainExtra from "./shell-main-extra.svelte";
  import ShellSidebar from "./shell-sidebar.svelte";
  import ShellTabs from "./shell-tabs.svelte";
  import ShellStatus from "./shell-status.svelte";
  import ShellToasts from "./shell-toasts.svelte";

  // A Popup window page (GH-1243): `/popup?t=<target>`; the same app state, the popup shell instead of the frame.
  const popup = parsePopupUrl(location);
  const app = createApp({ popup });
  AppContext.set(app);
  OpenExternalContext.set({
    get current() {
      return app.panels.openExternal;
    },
  });
  VisualizeContext.set({
    get current() {
      return app.conn.visualizeOn;
    },
  });
  VisualizeReadContext.set((path, cwd) => app.conn.visualizeRead(path, cwd));
  QuickCompactSourceContext.set({ open: (id) => app.ws.open(id), title: (id) => app.conn.list.find((s) => s.id === id)?.title, link: (id, handoff) => app.conn.list.find((s) => s.id === id)?.continuedTo?.[handoff] });
  AddonsContext.set({
    get current() {
      return app.addons.addons;
    },
  });
  AddonStatusContext.set({
    get current() {
      return app.addons.addonStatus;
    },
  });
  AddonApiContext.set(app.addons.addonApi);
  AddonCommandContext.set((sid, c) => app.addons.runAddonCommand(sid, c));
  const colors = $derived(avatarColors(app.conn.projects));
  AvatarColors.set({
    get current() {
      return colors;
    },
  });
  RunInTerminalContext.set((command) => app.term.runInTerminal(command));
  ClaudeLoginContext.set(() => app.term.openLogin());
  SideLabel.set((cwd) => app.conn.sideOf.badge(cwd));
  SideState.set({ of: (cwd) => app.conn.sideState.of(cwd), act: (side, setup) => app.conn.sideState.act(side, setup) });

  const hasEffects = $derived(enabledAddons(app.addons.addons.addons).some((a) => a.approved.includes("ui.effect") && a.manifest!.effects?.length));

  // The connection and everything hanging off it; the teardown closes it.
  $effect(() => untrack(() => app.conn.start()));
</script>

{#snippet preview()}
  {#await import("@/transcript/addon-preview.svelte")}
    <PaneFallback />
  {:then m}
    {@const AddonPreview = m.default}
    <AddonPreview onBack={() => app.addons.leavePreview()} />
  {/await}
{/snippet}
<!-- The effect host loads with the first addon that has an effect, and stays: it remembers the effects its watchdog stopped. -->
{#snippet backdrop()}<Backdrop /><OnFirstOpen open={hasEffects} load={() => import("@/transcript/addon-effects.svelte")}>{#snippet fallback()}{/snippet}</OnFirstOpen>{/snippet}
{#snippet tabs()}<ShellTabs />{/snippet}
{#snippet headerActions()}<ShellHeaderActions />{/snippet}
{#snippet sidebar()}<ShellSidebar />{/snippet}
{#snippet dialogs()}<ShellDialogs />{/snippet}
{#snippet overlays()}<ShellOverlays /><ShellAssistantBubble /><ShellPickers /><ShellConfigDialogs /><ShellFileDialogs /><ShellPrefixHint />{/snippet}
{#snippet sidePanel()}<ShellDock area="side" />{/snippet}
{#snippet terminal()}<ShellDock area="bottom" />{/snippet}
{#snippet sideDropStrip()}<ShellDropStrip area="side" />{/snippet}
{#snippet bottomDropStrip()}<ShellDropStrip area="bottom" />{/snippet}
{#snippet main()}<ShellMain />{/snippet}
{#snippet mainExtra()}<ShellMainExtra />{/snippet}
{#snippet toasts()}<ShellToasts />{/snippet}
{#snippet status()}<ShellStatus />{/snippet}
{#snippet pairing()}
  {#await import("@/chrome/pairing-form.svelte")}
    <PaneFallback />
  {:then m}
    {@const PairingForm = m.default}
    <PairingForm />
  {/await}
{/snippet}

<TooltipProvider>
<Slots>
  {#if popup}
    <PopupShell />
  {:else}
  <App
    connection={app.conn.status}
    error={app.conn.error}
    drawer={app.ui.drawer}
    onDrawer={(open) => (app.ui.drawer = open)}
    sidebarShown={app.ui.sidebar}
    sidebarWidth={app.ui.sidebarWidth}
    onSidebarWidth={(w) => (app.ui.sidebarWidth = w)}
    panelHost={app.panels.panelHost}
    panelTarget={!!app.panels.panelTarget}
    panelWidth={app.panels.panelWidth}
    onPanelWidth={(w) => (app.panels.panelWidth = w)}
    sideShown={app.panels.sideShown}
    bottomShown={app.panels.bottomShown}
    bottomMax={app.panels.bottomMax}
    terminalHeight={app.panels.terminalHeight}
    onTerminalHeight={(h) => (app.panels.terminalHeight = h)}
    hosted={!!app.ws.hosted}
    panes={app.panels.narrowPanes}
    pane={app.panels.narrowValue}
    onPane={app.panels.switchPane}
    changes={app.panels.changeCount}
    loadingMain={app.ws.loadingMain}
    mainShown={app.ws.mainShown}
    empty={app.ws.activeId !== NEW_TAB && app.ws.activeId !== FOCUS_TAB && !app.ws.mainShown}
    emptyText={app.ws.activeId && isHidden(app.ws.activeId, app.conn.enginesOf()) ? t("app.main.codexOff") : undefined}
    phase={app.ws.phase}
    justFinished={app.ws.justFinished}
    split={app.ws.split ? { ...app.ws.split, ratio: app.split.drawnRatio } : undefined}
    splitShown={app.split.splitShown}
    onResizeSplit={(ratio) => void app.ws.store.dispatch({ type: "resizeSplit", ratio })}
    sideDropClass={app.docks.dropCls("side")}
    sideDropTarget={app.docks.dragging("side") && app.docks.dropAt?.area === "side"}
    bottomDropClass={app.docks.dropCls("bottom")}
    bottomDropTarget={app.docks.dragging("bottom") && app.docks.dropAt?.area === "bottom"}
    bind:areaEl={app.split.areaEl}
    bind:sideEl={app.docks.sideEl}
    bind:bottomEl={app.docks.bottomEl}
    preview={app.addons.previewHash ? preview : undefined}
    {backdrop}
    {tabs}
    {headerActions}
    {sidebar}
    {main}
    {dialogs}
    {overlays}
    {mainExtra}
    {sidePanel}
    {terminal}
    {sideDropStrip}
    {bottomDropStrip}
    {pairing}
    {toasts}
    {status}
  />
  {/if}
</Slots>
</TooltipProvider>
