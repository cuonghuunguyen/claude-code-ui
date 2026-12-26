<script lang="ts">
  // Shell skeleton of the app (packages/web/src/App.tsx, the root JSX of App()): the same outer element tree, classes, ids and test ids.
  // The state of App() (sessions, follows, effects) is not here: the shell integration passes it as props and fills the snippets.
  // Every prop and snippet is optional: a missing snippet renders nothing.
  import type { Snippet } from "svelte";
  import type { ConnectionStatus } from "@web/client.ts";
  import type { Split } from "@web/split.ts";
  import { CARD, SIDEBAR_DEFAULT_WIDTH } from "@web/app-layout.ts";
  import Menu from "@lucide/svelte/icons/menu";
  import IconButton from "@/chrome/tabs-bar-icon-button.svelte";
  import { layout, minWidth } from "@/lib/runes/layout.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import ConnectionBadge from "./shell/connection-badge.svelte";
  import PanelResizer from "./shell/panel-resizer.svelte";
  import PaneTabs, { type Pane } from "./shell/pane-tabs.svelte";
  import SidebarResizer from "./shell/sidebar-resizer.svelte";
  import SplitResizer from "./shell/split-resizer.svelte";
  import TerminalResizer from "./shell/terminal-resizer.svelte";
  import ToastRegion from "./components/app/toast-region.svelte";

  interface Props {
    /** GH-1265: a session Popup window: only the work area, under the popup's own header; no titlebar, sidebar, dialogs, overlays, status or toasts. */
    frameless?: boolean;
    /** Daemon connection; "unauthorized" swaps the main area for `pairing` and hides the tabs. */
    connection?: ConnectionStatus;
    /** An error line at the top of the sidebar. */
    error?: string;
    /** The phone drawer (the sidebar below md) is open. */
    drawer?: boolean;
    onDrawer?: (open: boolean) => void;
    /** The sidebar shows on md and up (React `sidebar`: the Home toggle of the tabs bar). */
    sidebarShown?: boolean;
    sidebarWidth?: number;
    onSidebarWidth?: (w: number) => void;
    /** Pane hosts are mounted (a session or folder is open): the side column, the bottom panel and the narrow pane tabs exist. */
    panelHost?: boolean;
    /** There is a project the panels show (React `panelTarget`). */
    panelTarget?: boolean;
    panelWidth?: number;
    onPanelWidth?: (w: number) => void;
    sideShown?: boolean;
    bottomShown?: boolean;
    /** The bottom panel takes the whole work area. */
    bottomMax?: boolean;
    terminalHeight?: number;
    onTerminalHeight?: (h: number) => void;
    /** Narrow pane tabs (below lg): the panes offered, the shown one, the changed file count. `hosted` shows them; `loadingMain` a placeholder row instead. */
    hosted?: boolean;
    loadingMain?: boolean;
    panes?: Pane[];
    pane?: Pane;
    onPane?: (p: Pane) => void;
    changes?: number;
    /** The session area is shown (a session, the new-session tab or Focus); false hides it. */
    mainShown?: boolean;
    /** No tab is open: the "open or create a session" card. */
    empty?: boolean;
    /** The text of that card for a session that cannot be shown now. */
    emptyText?: string;
    /** Split view: `split` carries the drawn ratio. */
    split?: Split;
    splitShown?: boolean;
    onResizeSplit?: (ratio: number) => void;
    /** `data-phase` and `data-just-finished` of the session area. */
    phase?: string;
    justFinished?: boolean;
    /** Drag and drop outlines of the two docks (React `dropCls`, `data-drop-target`). */
    sideDropClass?: string;
    sideDropTarget?: boolean;
    bottomDropClass?: string;
    bottomDropTarget?: boolean;
    /** Bindable elements: the session area (width for split fit), the two docks (drop targets). */
    areaEl?: HTMLElement | null;
    sideEl?: HTMLElement | null;
    bottomEl?: HTMLElement | null;
    // Slots
    /** Replaces the whole shell (the addon preview page). */
    preview?: Snippet;
    /** Background and effects layers (Backdrop, AddonEffects), first in the root. */
    backdrop?: Snippet;
    /** The sessions sidebar: everything below the connection badge in the aside (drawer tools, focus row, list, settings button). */
    sidebar?: Snippet;
    /** The tabs bar in the titlebar (not shown while unauthorized). */
    tabs?: Snippet;
    /** Titlebar right side: plan meter, search, keep awake, theme, dock toggles. */
    headerActions?: Snippet;
    /** The panes inside the session area: session tabs, pane tab bodies, split hint and drop overlay, aside overlays follow `main`. */
    main?: Snippet;
    /** Siblings of the session area in <main>: asides, new-session tab, Focus page, pane hosts portals. */
    mainExtra?: Snippet;
    /** The pairing form shown while unauthorized. */
    pairing?: Snippet;
    /** The inside of <section id="side-panel">: dock header, pane slots. */
    sidePanel?: Snippet;
    /** The inside of <section id="bottom-panel">: dock header, pane slots. */
    terminal?: Snippet;
    /** Drop strips shown while a pane tab is dragged over an empty dock. */
    sideDropStrip?: Snippet;
    bottomDropStrip?: Snippet;
    /** Dialogs, between the titlebar and the work area. */
    dialogs?: Snippet;
    /** After the work area: selection buttons, guide tour, key prefix hint. */
    overlays?: Snippet;
    /** The attention live region text (screen readers). */
    status?: Snippet;
    /** The toasts, stacked in the corner region. */
    toasts?: Snippet;
  }

  let {
    frameless = false,
    connection = "reconnecting",
    error,
    drawer = false,
    onDrawer = () => {},
    sidebarShown = true,
    sidebarWidth = SIDEBAR_DEFAULT_WIDTH,
    onSidebarWidth = () => {},
    panelHost = true,
    panelTarget = true,
    panelWidth = 480,
    onPanelWidth = () => {},
    sideShown = true,
    bottomShown = false,
    bottomMax = false,
    terminalHeight = 280,
    onTerminalHeight = () => {},
    hosted = false,
    loadingMain = false,
    panes = ["session", "changes", "files"],
    pane = "session",
    onPane = () => {},
    changes = 0,
    mainShown = true,
    empty = false,
    emptyText,
    split,
    splitShown = false,
    onResizeSplit = () => {},
    phase,
    justFinished = false,
    sideDropClass = "",
    sideDropTarget = false,
    bottomDropClass = "",
    bottomDropTarget = false,
    areaEl = $bindable(null),
    sideEl = $bindable(null),
    bottomEl = $bindable(null),
    preview,
    backdrop,
    sidebar,
    tabs,
    headerActions,
    main,
    mainExtra,
    pairing,
    sidePanel,
    terminal,
    sideDropStrip,
    bottomDropStrip,
    dialogs,
    overlays,
    status,
    toasts,
  }: Props = $props();

  const lay = layout();
  const lg = minWidth(() => 1024);
  const side = $derived(lay.current.side);
  const left = $derived(side === "left" && lg.current);
</script>

{#snippet resizer()}
  {#if panelHost && sideShown}
    <PanelResizer width={panelWidth} onResize={onPanelWidth} {side} />
  {/if}
{/snippet}

<!-- The side panel: its tabs, then the pane hosts it holds; the hosts move between areas without remounting. -->
{#snippet sideCol()}
  {#if panelTarget}
    <div
      class={`flex min-h-0 min-w-0 flex-1 flex-col lg:w-(--panel-w) lg:flex-none ${!panelHost ? "hidden" : pane === "session" ? "hidden lg:flex" : ""} ${sideShown ? "" : "lg:hidden"}`}
      style={`--panel-w: ${panelWidth}px`}
    >
      <section
        class={`${CARD} flex-1 ${sideDropClass}`}
        id="side-panel"
        data-testid="side-panel"
        data-part="side-panel"
        aria-label={t("app.main.sidePanel")}
        data-drop-target={sideDropTarget ? "" : undefined}
        bind:this={sideEl}
      >
        {@render sidePanel?.()}
      </section>
    </div>
  {/if}
{/snippet}

{#if preview && connection !== "unauthorized"}
  {@render preview()}
{:else}
  <div class={frameless ? "flex min-h-0 flex-1 flex-col bg-background text-foreground" : "flex h-dvh flex-col bg-background text-foreground"}>
    {#if !frameless}
    {@render backdrop?.()}
    <header class="flex h-9 shrink-0 items-center gap-1.5 px-2 max-md:h-11 max-md:gap-2 md:pr-3 md:pl-4" data-testid="titlebar" data-part="titlebar">
      <IconButton class="md:hidden" label={t("app.main.sessions")} onClick={() => onDrawer(true)} testId="open-drawer">
        <Menu />
      </IconButton>
      {#if connection !== "unauthorized"}
        {@render tabs?.()}
      {/if}
      <div class="ml-auto flex shrink-0 items-center gap-1.5 max-md:gap-2">
        {@render headerActions?.()}
      </div>
    </header>
    {@render dialogs?.()}
    {/if}
    <div class={`flex min-h-0 flex-1 gap-2 px-2 pb-2 ${frameless ? "pt-2" : ""}`}>
      {#if !frameless}
      {#if drawer}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="fixed inset-0 z-30 bg-overlay md:hidden" onclick={() => onDrawer(false)} aria-hidden="true"></div>
      {/if}
      <aside
        data-testid="sidebar"
        data-part="sidebar"
        style={`--sidebar-w: ${sidebarWidth}px`}
        class={`fixed inset-y-0 left-0 z-40 flex w-[min(85vw,360px)] shrink-0 md:w-(--sidebar-w) flex-col gap-3 bg-card p-3 shadow-floating ring-[0.5px] ring-foreground/15 md:ring-0 transition-transform md:static md:translate-x-0 md:bg-transparent md:p-1 md:shadow-none ${sidebarShown ? "" : "md:hidden"} ${drawer ? "translate-x-0" : "-translate-x-full"}`}
      >
        <ConnectionBadge status={connection} />
        {#if error}<p class="text-destructive">{error}</p>{/if}
        {@render sidebar?.()}
      </aside>
      {#if sidebarShown}
        <SidebarResizer width={sidebarWidth} onResize={onSidebarWidth} />
      {/if}
      {/if}
      <div class="flex min-h-0 min-w-0 flex-1 flex-col" style={`--terminal-h: ${terminalHeight}px`} data-testid="work-area" data-part="work-area">
        <main class={`flex min-h-0 min-w-0 flex-1 flex-col gap-2 lg:flex-row lg:gap-0 ${bottomMax && panelHost ? "hidden" : ""}`}>
          {#if connection === "unauthorized"}
            <!-- Also over an open session: nothing works until the browser is paired again (e.g. the token was rotated). -->
            <div class={`${CARD} flex-1`}>
              {@render pairing?.()}
            </div>
          {:else}
            {#if hosted}
              <div class="flex min-w-0 items-center gap-1 lg:hidden">
                <PaneTabs {panes} value={pane} onChange={onPane} {changes} />
              </div>
            {:else if loadingMain}
              <div class="h-7 shrink-0 lg:hidden" aria-hidden="true"></div>
            {/if}
            {#if left}
              {@render sideDropStrip?.()}
              {@render sideCol()}
              {@render resizer()}
            {/if}
            <!-- Every visited session tab stays mounted (hidden), so it keeps its scroll position and draft prompt. -->
            <div
              bind:this={areaEl}
              class={`relative ${splitShown ? `flex min-h-0 min-w-0 flex-1 ${split?.dir === "row" ? "flex-row" : "flex-col"}` : `${CARD} flex-1`} ${mainShown && pane === "session" ? "" : mainShown ? "hidden lg:flex" : "hidden"}`}
              data-testid="session-area"
              data-part="session-area"
              data-phase={phase}
              data-just-finished={justFinished ? "" : undefined}
              data-split={splitShown ? split?.dir : undefined}
            >
              {@render main?.()}
              {#if splitShown && split}
                <SplitResizer {split} onResize={onResizeSplit} />
              {/if}
            </div>
            {@render mainExtra?.()}
            {#if !left}
              {@render resizer()}
              {@render sideCol()}
              {@render sideDropStrip?.()}
            {/if}
            {#if empty}
              <div class={`${CARD} flex-1`}>
                <div class="m-auto px-4 text-center text-muted-foreground" data-testid="main-empty">{emptyText ?? t("app.main.openOrCreate")}</div>
              </div>
            {/if}
          {/if}
        </main>
        {#if connection !== "unauthorized" && panelTarget && bottomShown}
          {#if panelHost && !bottomMax}
            <TerminalResizer height={terminalHeight} onResize={onTerminalHeight} />
          {/if}
          <section
            id="bottom-panel"
            aria-label={t("app.main.bottomPanel")}
            class={`${CARD} ${!panelHost ? "hidden" : bottomMax ? "flex-1" : "h-(--terminal-h) max-h-[60vh] min-h-25 flex-none"} ${bottomDropClass}`}
            data-testid="bottom-panel"
            data-dock="bottom"
            data-drop-target={bottomDropTarget ? "" : undefined}
            bind:this={bottomEl}
          >
            {@render terminal?.()}
          </section>
        {:else if connection !== "unauthorized" && panelTarget && panelHost}
          {@render bottomDropStrip?.()}
        {/if}
      </div>
    </div>
    {#if !frameless}
    <div role="status" aria-live="polite" class="sr-only" data-testid="attention-status">
      {@render status?.()}
    </div>
    {@render overlays?.()}
    <ToastRegion>
      {@render toasts?.()}
    </ToastRegion>
    {/if}
  </div>
{/if}
