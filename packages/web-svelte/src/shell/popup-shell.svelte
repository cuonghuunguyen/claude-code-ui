<script lang="ts">
  // A Popup window's page (GH-1243, docs/spec.md "Popup window", ADR 0018): a slim header and one body, a session, an Aside or a pane. No tabs bar or sidebar; a session window also has the side and bottom panel (GH-1265).
  import { untrack } from "svelte";
  import ArrowDownLeftIcon from "@lucide/svelte/icons/arrow-down-left";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import FolderTreeIcon from "@lucide/svelte/icons/folder-tree";
  import GitCompareIcon from "@lucide/svelte/icons/git-compare";
  import GitGraphIcon from "@lucide/svelte/icons/git-graph";
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import PackageIcon from "@lucide/svelte/icons/package";
  import PuzzleIcon from "@lucide/svelte/icons/puzzle";
  import SquareTerminalIcon from "@lucide/svelte/icons/square-terminal";
  import XIcon from "@lucide/svelte/icons/x";
  import { isClearCommand } from "@web/clear.ts";
  import { without } from "@web/app-shell.ts";
  import { isAddonPane } from "@web/layout.ts";
  import { kindOf } from "@web/pane-ref.ts";
  import { POPUP_DRAG_TYPE, hasDocks, popupDragData } from "@web/popup-window.ts";
  import { worktreeName } from "@web/sessions.ts";
  import type { OpenViewer } from "@web/viewer.ts";
  import { NO_LINKS } from "@web/workers.ts";
  import Toast from "@/components/app/toast.svelte";
  import ToastRegion from "@/components/app/toast-region.svelte";
  import { Badge } from "@/components/ui/badge";
  import { Button } from "@/components/ui/button";
  import SessionSkeleton from "@/transcript/session-skeleton.svelte";
  import { FileLinkContext, PlanTabContext, QuoteContext, ViewerContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";
  import App from "../App.svelte";
  import { createPopupPage } from "./popup-page.svelte.ts";
  import EditorSyncHost from "./editor-sync-host.svelte";
  import SessionTab from "./session-tab.svelte";
  import ShellDock from "./shell-dock.svelte";
  import ShellDockToggles from "./shell-dock-toggles.svelte";
  import ShellDropStrip from "./shell-drop-strip.svelte";
  import ShellPaneHosts from "./shell-pane-hosts.svelte";
  import ShellTerminals from "./shell-terminals.svelte";
  import ShellFileDialogs from "./shell-file-dialogs.svelte";
  import ShellPaneTabBody from "./shell-pane-tab-body.svelte";
  import { watch } from "./runes.svelte.ts";

  const app = useApp();
  const page = createPopupPage(app);
  const popup = app.popup!;
  /** GH-1265: a session window has the side and bottom panel (fixed at page load). */
  const docks = hasDocks(popup);
  // The same contexts as the main area's session tabs.
  ViewerContext.set(((t, opener) => app.panels.openViewer(t, opener)) as OpenViewer);
  PlanTabContext.set(() => app.panels.showPlan());
  FileLinkContext.set((p, l) => app.panels.openFileLink(p, l));
  QuoteContext.set((q) => (page.aside ? (app.send.dockInsert = { ...app.send.dockInsert, [page.aside.id]: q }) : (app.send.insert = q)));

  $effect(() => untrack(() => page.start()));

  const kind = $derived(page.isPane ? kindOf(popup.target) : undefined);
  const ref = $derived(page.isPane ? popup.target : undefined);
  const sessionId = $derived(page.isPane || page.aside ? undefined : popup.target);
  // An Aside follows from its question; the first connect has no view to resubscribe (the main window did that request).
  let asideShown = false;
  watch(
    () => [app.conn.status, page.aside?.id],
    () => {
      const a = page.aside;
      if (!a || asideShown || app.conn.status !== "connected") return;
      asideShown = true;
      void app.conn.follows.show(a.id, { startAt: a.from });
    },
  );

  // "Plan · <owner title>" for a pane, "Aside: <title>" for an Aside, the session's title otherwise.
  const header = $derived(ref ? app.tabs.tabLabel(ref) : page.aside ? t("session.asideOverlay.title", { title: popup.aside?.title || page.aside.title }) : app.ws.ownerTitle(popup.target));
  $effect(() => void (document.title = header));
  const Icon = $derived(page.aside || sessionId ? MessageSquareIcon : kind === "terminal" ? SquareTerminalIcon : kind === "files" ? FolderTreeIcon : kind === "graph" ? GitGraphIcon : kind === "changes" ? GitCompareIcon : kind === "artifacts" || kind === "artifact" ? PackageIcon : kind && isAddonPane(kind) ? PuzzleIcon : FileTextIcon);

  const owner = $derived(page.owner);
  const ownerCwd = $derived(app.ws.cwdOfOwner(owner));
  const aside = $derived(page.aside);
  const sid = $derived(sessionId ?? aside?.id);
  const s = $derived(sid ? app.ws.sessionOf(sid) : undefined);
  const v = $derived(sid ? app.ws.viewOf(sid) : undefined);
  const notHere = () => Promise.reject(new Error("Not available inside an aside"));
  const btn = "max-md:size-11";

  /** The header is the drag handle that carries the window's target back to a main window's tab strip or dock. */
  function dragStart(e: DragEvent) {
    if (!e.dataTransfer) return;
    e.dataTransfer.setData(POPUP_DRAG_TYPE, popupDragData({ target: popup.target, from: page.from, ...(page.aside && popup.aside && { aside: { ...popup.aside, title: page.aside.title } }) }));
    e.dataTransfer.setData("text/plain", popup.target);
    e.dataTransfer.effectAllowed = "move";
  }
  const dragEnd = (e: DragEvent) => void (e.dataTransfer?.dropEffect === "move" && page.dropped());
</script>

{#snippet sessionBody()}
    {#if s && v && sid}
      {#if aside}
        <SessionTab
          id={sid}
          {s}
          {v}
          pend={app.send.optimistic[sid]}
          o={{
            active: true,
            aside: true,
            scrollKey: 0,
            insert: app.send.dockInsert[sid],
            onInserted: () => (app.send.dockInsert = without(app.send.dockInsert, sid)),
            rewindTo: undefined,
            revealHit: undefined,
            run: undefined,
            place: undefined,
            links: NO_LINKS,
            onLoadOlder: () => Promise.resolve(),
            onAside: notHere,
            onQuickCompact: undefined,
            onMode: (mode) => app.send.configure({ type: "session.setPermissionMode", sessionId: sid, mode }).then((ok) => (ok && app.asides.unlock(sid), ok)),
            onPrompt: (text, images) => (isClearCommand(text) ? notHere() : app.send.sendPrompt(sid, text, images)),
          }}
        />
      {:else}
        <SessionTab id={sid} {s} {v} pend={app.send.optimistic[sid]} o={{ active: true }} />
      {/if}
    {:else if popup.aside && !aside && !page.kept}
      <p class="m-auto text-muted-foreground text-sm">{t("app.main.sessionGone")}</p>
    {:else if sid && app.conn.engineOff(sid)}
      <p class="m-auto px-4 text-center text-muted-foreground text-sm">{t("app.main.codexOff")}</p>
    {:else}
      <SessionSkeleton session={s} place={s && worktreeName(s.cwd, app.conn.worktrees)} />
    {/if}
{/snippet}
{#snippet sidePanel()}<ShellDock area="side" />{/snippet}
{#snippet terminal()}<ShellDock area="bottom" />{/snippet}
{#snippet sideDropStrip()}<ShellDropStrip area="side" />{/snippet}
{#snippet bottomDropStrip()}<ShellDropStrip area="bottom" />{/snippet}
{#snippet dockExtra()}
  {#if app.panels.panelTarget && app.conn.client}
    {#key app.conn.client}
      <EditorSyncHost client={app.conn.client} />
    {/key}
  {/if}
  <ShellPaneHosts />
  <ShellTerminals />
{/snippet}

<div class="flex h-dvh min-h-0 flex-col bg-background text-foreground" data-testid="popup-window" data-popup-kind={page.kind}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header class="flex h-10 shrink-0 items-center gap-2 border-b px-3 max-md:h-11" data-testid="popup-header" draggable="true" ondragstart={dragStart} ondragend={dragEnd}>
    <Icon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <h1 class="min-w-0 flex-1 truncate font-medium text-sm" data-testid="popup-title">{header}</h1>
    {#if aside}
      {#if aside.readOnly}<Badge variant="secondary">{t("session.asideOverlay.readOnly")}</Badge>{/if}
      <Button type="button" variant="secondary" size="sm" class="max-md:h-11" onclick={() => void page.keep()}>{t("session.asideOverlay.keep")}</Button>
    {/if}
    {#if docks}<ShellDockToggles />{/if}
    <Button type="button" variant="ghost" size="icon-sm" class={btn} aria-label={t("app.popup.return")} title={t("app.popup.return")} data-testid="popup-return" onclick={page.giveBack}>
      <ArrowDownLeftIcon />
    </Button>
    <Button type="button" variant="ghost" size="icon-sm" class={btn} aria-label={t("app.popup.close")} title={t("app.popup.close")} data-testid="popup-close" onclick={page.close}>
      <XIcon />
    </Button>
  </header>
  {#if docks}
    <App
      frameless
      connection={app.conn.status}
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
      mainShown={true}
      sideDropClass={app.docks.dropCls("side")}
      sideDropTarget={app.docks.dragging("side") && app.docks.dropAt?.area === "side"}
      bottomDropClass={app.docks.dropCls("bottom")}
      bottomDropTarget={app.docks.dragging("bottom") && app.docks.dropAt?.area === "bottom"}
      bind:sideEl={app.docks.sideEl}
      bind:bottomEl={app.docks.bottomEl}
      main={sessionBody}
      mainExtra={dockExtra}
      {sidePanel}
      {terminal}
      {sideDropStrip}
      {bottomDropStrip}
    />
  {:else}
  <main class="flex min-h-0 min-w-0 flex-1 flex-col">
    {#if kind === "terminal" && ref}
      {#if ownerCwd && app.conn.client}
        {#await import("@/files/terminal-panel.svelte")}
          <p class="m-auto text-muted-foreground text-sm">{t("app.main.loadingTerminal")}</p>
        {:then m}
          {@const TerminalPanel = m.default}
          <section class="flex min-h-0 flex-1 flex-col" data-testid="terminal-panel" data-dock="popup">
            <TerminalPanel
              client={app.conn.client}
              status={app.conn.status}
              cwd={ownerCwd}
              shown={true}
              quiet={false}
              ensure={true}
              onEnsured={() => {}}
              newTick={0}
              focusReq={0}
              onEmpty={() => window.close()}
              onSend={(text: string) => (app.send.insert = text)}
            />
          </section>
        {/await}
      {:else}
        <p class="m-auto text-muted-foreground text-sm">{t("app.popup.loading")}</p>
      {/if}
    {:else if ref}
      <ShellPaneTabBody {ref} />
    {:else}
      {@render sessionBody()}
    {/if}
  </main>
  {/if}
</div>
<ShellFileDialogs />
<ToastRegion>
  {#if app.ui.toast}
    {#key app.ui.toast.key}
      <Toast message={app.ui.toast.message} action={app.ui.toast.action} onClose={() => app.ui.closeToast()} />
    {/key}
  {/if}
</ToastRegion>
