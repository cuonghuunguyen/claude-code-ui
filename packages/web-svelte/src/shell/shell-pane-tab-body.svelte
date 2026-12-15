<script lang="ts">
  // The body of one pane tab by kind (App.tsx 3236-3385, `paneTabBody`). Terminal: its instance portals into its own host (or the dock host when carried).
  // Plan, Files, Git graph and the rest: kept mounted, CSS hidden while another tab shows (React `Activity` hidden).
  import { addonViewOf, enabledAddons } from "@web/addons.ts";
  import { dirName, inDir } from "@web/paths.ts";
  import { projectOf } from "@web/sessions.ts";
  import { isAddonPane } from "@web/layout.ts";
  import { isStandalone, kindOf, ownerOf, partIdOf, pathOf } from "@web/pane-ref.ts";
  import { repoProjectKey } from "@web/repo-choice.ts";
  import PaneSlot from "@/chrome/dock-area-pane-slot.svelte";
  import PaneFallback from "@/components/app/lazy-dialog-pane-fallback.svelte";
  import AddonFrame from "@/markdown/addon-frame.svelte";
  import ArtifactTab from "@/transcript/artifact-tab.svelte";
  import PlanPane from "@/transcript/plan-pane.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  let { ref }: { ref: string } = $props();
  const app = useApp();
  const pn = app.panels;
  const kind = $derived(kindOf(ref));
  const owner = $derived(ownerOf(ref));
  const here = $derived(app.split.onScreen(ref));
  const client = $derived(app.conn.client);
  const connected = $derived(app.conn.status === "connected");
  const cwd = $derived(app.ws.cwdOfOwner(owner));
  const on = $derived(ref === app.ws.activeId);
  const NO_WATCH: string[] = [];
  const split = $derived(app.split.inSplit(ref) ? app.split.splitProps(ref) : undefined);
  const boxClass = $derived(split ? `${split.class} flex flex-col` : here ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden");
  const boxAttrs = $derived(split ? { ...split, class: undefined } : {});
  const addonView = $derived(kind && isAddonPane(kind) ? addonViewOf(enabledAddons(app.addons.addons.addons), kind) : undefined);
</script>

<div {...boxAttrs} class={boxClass} data-pane-tab-body={ref} tabindex="-1">
  {#if kind === "plan"}
    <PlanPane view={app.conn.views[owner]} failed={app.conn.failedTabs.has(owner)} label={app.tabs.tabLabel(ref)} onGoToRequest={() => app.paneTab.goToRequest(owner)} />
  {:else if kind === "artifacts"}
    {#await import("@/transcript/artifacts-pane.svelte")}
      <PaneFallback />
    {:then m}
      {@const ArtifactsPane = m.default}
      <ArtifactsPane
        view={app.conn.views[owner]}
        {owner}
        failed={app.conn.failedTabs.has(owner)}
        label={app.tabs.tabLabel(ref)}
        load={pn.artifactLoad(owner)}
        {connected}
        onOpenTab={(partId: string) => app.paneTab.openArtifactTab(owner, partId)}
        requestOlder={() => pn.requestArtifacts(owner)}
        hidden={!here}
      />
    {/await}
  {:else if kind && isAddonPane(kind)}
    {#if addonView}
      <AddonFrame addon={addonView.addon} entry={addonView.view.entry} role="pane" view={addonView.view.id} sessionId={owner} session={app.conn.views[owner]} />
    {/if}
  {:else if kind === "terminal"}
    {#if app.term.termSeen.has(ref)}
      <PaneSlot host={ref === app.term.carryRef ? pn.hosts.terminal : app.term.hostOf(ref)} />
    {/if}
  {:else if kind === "file" && isStandalone(ref)}
    {#if client}
      {@const path = pathOf(ref)!}
      {#await import("@/files/files-panel-standalone-file-tab.svelte")}
        <PaneFallback />
      {:then m}
        {@const StandaloneFileTab = m.default}
        <StandaloneFileTab
          store={pn.editors}
          {path}
          cwd={dirName(path)}
          {client}
          focusKey={app.paneTab.fileFocus?.ref === ref ? app.paneTab.fileFocus.seq : undefined}
          ensure={app.paneTab.ensureFile}
          onCancel={() => app.tabs.closeGroup([ref], true)}
          onLink={(p: string) => void app.paneTab.openByPath(p)}
          onFocusTab={() => app.paneTab.focusTabOf(ref)}
        />
      {/await}
    {/if}
  {:else if kind === "file"}
    {#if cwd && client}
      {#await import("@/files/files-panel-file-tab.svelte")}
        <PaneFallback />
      {:then m}
        {@const FileTab = m.default}
        <FileTab
          store={pn.editors}
          path={pathOf(ref)!}
          {cwd}
          {client}
          focusKey={app.paneTab.fileFocus?.ref === ref ? app.paneTab.fileFocus.seq : undefined}
          onSend={(mention: string) => (app.ws.open(owner), (app.send.insert = mention))}
          onFolder={(dir: string) => app.paneTab.revealInFiles(ref, dir)}
          onLink={(p: string, line?: number) => ((pn.openFile = { path: p, line }), app.paneTab.showFiles(owner))}
          onMoveToFiles={() => app.paneTab.moveToFiles(ref)}
          onFocusTab={() => app.paneTab.focusTabOf(ref)}
        />
      {/await}
    {:else}
      <p class="m-auto text-muted-foreground text-sm">{t("app.main.loadingFile")}</p>
    {/if}
  {:else if kind === "artifact"}
    <!-- Mounted once the list names the owner (the connection is up by then): the first request needs the client. -->
    {#if cwd && client}
      <ArtifactTab
        partId={partIdOf(ref)!}
        title={app.tabs.paneTitle(ref)}
        load={(partId: string) => pn.artifactLoad(owner)(partId)}
        {connected}
        onTitle={(title: string) => {
          if (app.paneTab.artTitles[ref] !== title) app.paneTab.artTitles = { ...app.paneTab.artTitles, [ref]: title };
        }}
      />
    {:else}
      <p class="m-auto text-muted-foreground text-sm">{t("app.main.loadingPreview")}</p>
    {/if}
  {:else if !cwd || !client}
    <p class="m-auto text-muted-foreground text-sm">{t(kind === "files" ? "app.main.loadingFiles" : "app.main.loadingGraph")}</p>
  {:else if kind === "changes"}
    <!-- Popup window only (GH-1243): the Changes panel of the owner's folder; no prompt box here, so no Add to chat. -->
    {#if app.conn.views[owner]}
      {#await import("@/git/changes-panel.svelte")}
        <PaneFallback />
      {:then m}
        {@const ChangesPanel = m.default}
        <ChangesPanel
          hidden={!here}
          onCopy={(text: string, what: string) => app.ui.copyText(text, what)}
          {client}
          view={app.conn.views[owner]!}
          {cwd}
          onOpen={(path: string) => pn.expandFile(path, undefined, undefined, { id: owner, cwd })}
          sessionId={owner}
          onExpand={() => pn.openViewer({ kind: "changes" })}
          repos={cwd === pn.panelCwd ? pn.repoList : undefined}
          ignoreSubmodules={app.conn.ignoreSubmodules}
          onReload={pn.reloadRepos}
          onGitWrite={pn.editors.nudge}
          project={projectOf(cwd, app.conn.worktrees)}
        />
      {/await}
    {:else}
      <p class="m-auto text-muted-foreground text-sm">{t("app.popup.loading")}</p>
    {/if}
  {:else if kind === "files"}
    {#await import("@/files/files-panel.svelte")}
      <PaneFallback />
    {:then m}
      {@const FilesPanel = m.default}
      <FilesPanel
        {client}
        status={app.conn.status}
        {cwd}
        side={app.conn.sideOf.sideOf(cwd)}
        sideLabel={app.conn.sideOf.label(cwd)}
        onSend={(mention: string) => (app.ws.open(owner), (app.send.insert = mention))}
        onCopy={(text: string, what: string) => app.ui.copyText(text, what)}
        onViewer={(path: string) => pn.expandFile(path)}
        editors={pn.editors}
        sync={false}
        suspended={!!pn.fileDialog || !here}
        onExpand={() => pn.expandFile()}
        onShowChanges={(path: string) => ((pn.changesReveal = { path, seq: (pn.changesReveal?.seq ?? 0) + 1 }), pn.reveal("changes"))}
        onFindInFiles={() => app.cmds.showFind()}
        openPath={on ? pn.openFile?.path : undefined}
        openLine={on ? pn.openFile?.line : undefined}
        openFocus={on ? pn.openFile?.focus : undefined}
        onOpenTab={(p: string) => app.paneTab.openFileTab(p, owner)}
        onItem={(path: string) => app.paneTab.focusFileTab(path)}
        revealPath={pn.treeReveal && inDir(pn.treeReveal.path, cwd) ? pn.treeReveal : undefined}
        onRevealed={() => (pn.treeReveal = undefined)}
        onOpened={() => (pn.openFile = undefined)}
        watch={NO_WATCH}
        showTree={pn.fileTree}
        onToggleTree={() => (pn.fileTree = !pn.fileTree)}
        gitStamp={pn.treeStamp}
        repos={cwd === pn.panelCwd ? pn.repoList : undefined}
        onShowGraph={() => pn.reveal("graph")}
        onOpenCommit={pn.openCommit}
        visible={here && (!!app.popup || app.ws.lg || pn.pane === "session")}
      />
    {/await}
  {:else}
    {#await import("@/git/graph-tab.svelte")}
      <p class="m-auto text-muted-foreground text-sm">{t("app.main.loadingGraph")}</p>
    {:then m}
      {@const GraphTab = m.default}
      <GraphTab {client} {cwd} hidden={!here || (!app.popup && !app.ws.lg && pn.pane !== "session")} connected={connected && app.conn.synced} openFiles={pn.openFiles} seq={app.conn.reposSeq} repoKey={repoProjectKey(cwd, app.conn.worktrees, app.conn.listLoaded)} />
    {/await}
  {/if}
</div>
