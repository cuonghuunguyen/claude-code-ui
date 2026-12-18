<script lang="ts">
  // Portals into `panels.hosts` (App.tsx 4672-4804): the pane contents render here once; each host sits in the slot of the area that holds the pane.
  // The top element of each content moves into its host (`portal`); Changes and Graph have no wrapper of their own, so they get a `contents` one (DOM deviation, design 4).
  import { addonViewOf, enabledAddons } from "@web/addons.ts";
  import { paneLabel, type PaneId } from "@web/layout.ts";
  import { inDir } from "@web/paths.ts";
  import { projectOf } from "@web/sessions.ts";
  import { NEW_TAB, isAssistantCwd } from "@web/tabs.ts";
  import { EMPTY_VIEW } from "@web/app-shell.ts";
  import AddonFrame from "@/markdown/addon-frame.svelte";
  import PaneFallback from "@/components/app/lazy-dialog-pane-fallback.svelte";
  import PlanPane from "@/transcript/plan-pane.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";
  import { portal } from "./runes.svelte.ts";

  const app = useApp();
  const pn = app.panels;
  const tgt = $derived(pn.panelTarget);
  const client = $derived(app.conn.client);
  const sid = $derived(tgt?.sessionId);
  const sess = $derived(sid ? app.conn.views[sid] : undefined);
  const paneLabelOf = (p: PaneId) => paneLabel(p);
  const onSend = (m: string) => ((app.send.insert = m), pn.setPane("session"));
  const changesOpen = (path: string) => ((pn.openFile = { path }), pn.reveal("files"));
</script>

{#if tgt && client}
  <!-- Files -->
  {#if pn.inDock("files")}
    <div class={pn.shows("files") ? "flex min-h-0 flex-1 flex-col" : "hidden"} {@attach portal(() => pn.hosts.files)}>
      {#await import("@/files/files-panel.svelte")}
        <PaneFallback />
      {:then m}
        {@const FilesPanel = m.default}
        <FilesPanel
          {client}
          status={app.conn.status}
          cwd={tgt.cwd}
          side={app.conn.sideOf.sideOf(tgt.cwd)}
          sideLabel={app.conn.sideOf.label(tgt.cwd)}
          {onSend}
          onCopy={(text: string, what: string) => app.ui.copyText(text, what)}
          onViewer={(path: string) => pn.expandFile(path)}
          editors={pn.editors}
          suspended={!!pn.fileDialog}
          onExpand={() => pn.expandFile()}
          onShowChanges={(path: string) => ((pn.changesReveal = { path, seq: (pn.changesReveal?.seq ?? 0) + 1 }), pn.reveal("changes"))}
          onFindInFiles={() => app.cmds.showFind()}
          openPath={pn.openFile?.path}
          openLine={pn.openFile?.line}
          openFocus={pn.openFile?.focus}
          onOpenTab={pn.paneOwner ? (path: string) => app.paneTab.openFileTab(path) : undefined}
          onItem={(path: string) => app.paneTab.focusFileTab(path)}
          revealPath={pn.treeReveal && inDir(pn.treeReveal.path, tgt.cwd) ? pn.treeReveal : undefined}
          onRevealed={() => (pn.treeReveal = undefined)}
          onOpened={() => (pn.openFile = undefined)}
          watch={pn.changedPaths}
          showTree={pn.fileTree}
          onToggleTree={() => (pn.fileTree = !pn.fileTree)}
          gitStamp={pn.treeStamp}
          repos={pn.repoList}
          onShowGraph={() => pn.reveal("graph")}
          onOpenCommit={pn.openCommit}
          visible={pn.inSight("files")}
          sync={false}
        />
      {/await}
    </div>
  {/if}

  <!-- Changes: keyed by the session (React `key`); the new-session tab has its own panel. -->
  <div class="contents" {@attach portal(() => pn.hosts.changes)}>
    {#key sid ?? NEW_TAB}
      {#if sid}
        {#if sess}
          {#await import("@/git/changes-panel.svelte")}
            <PaneFallback />
          {:then m}
            {@const ChangesPanel = m.default}
            <ChangesPanel
              hidden={!pn.shows("changes")}
              onCopy={(text: string, what: string) => app.ui.copyText(text, what)}
              onCount={(n: number) => (pn.listedChanges = { id: tgt.key, n })}
              {client}
              view={sess}
              cwd={tgt.cwd}
              onOpen={changesOpen}
              sessionId={sid}
              onExpand={() => pn.openViewer({ kind: "changes" })}
              reveal={pn.changesReveal}
              repos={pn.repoList}
              ignoreSubmodules={app.conn.ignoreSubmodules}
              onReload={pn.reloadRepos}
              onGitWrite={pn.editors.nudge}
              onResolve={(prompt: string) => (app.addons.addonApi.insert(sid, prompt), pn.setPane("session"))}
              {onSend}
              project={projectOf(tgt.cwd, app.conn.worktrees)}
            />
          {/await}
        {/if}
      {:else}
        <!-- The new-session tab: no session yet, so nothing was edited; git modes work for the draft's project. -->
        {#await import("@/git/changes-panel.svelte")}
          <PaneFallback />
        {:then m}
          {@const ChangesPanel = m.default}
          <ChangesPanel
            onCopy={(text: string, what: string) => app.ui.copyText(text, what)}
            hidden={!pn.shows("changes")}
            onCount={(n: number) => (pn.listedChanges = { id: NEW_TAB, n })}
            {client}
            view={EMPTY_VIEW}
            cwd={tgt.cwd}
            onOpen={changesOpen}
            sessionId={NEW_TAB}
            onExpand={isAssistantCwd(tgt.cwd) ? undefined : () => (pn.viewer = { target: { kind: "changes" }, sessionId: NEW_TAB, cwd: tgt.cwd, opener: document.activeElement instanceof HTMLElement ? document.activeElement : null })}
            reveal={pn.changesReveal}
            {onSend}
            repos={pn.repoList}
            ignoreSubmodules={app.conn.ignoreSubmodules}
            onReload={pn.reloadRepos}
            onGitWrite={pn.editors.nudge}
            onResolve={(prompt: string) => (app.send.newSession(tgt.cwd), (app.send.insert = prompt))}
            project={projectOf(tgt.cwd, app.conn.worktrees)}
            emptyText={t("app.changes.empty")}
          />
        {/await}
      {/if}
    {/key}
  </div>

  <!-- Graph -->
  <div class="contents" {@attach portal(() => pn.hosts.graph)}>
    {#if pn.isGit && pn.inDock("graph") && (pn.shows("graph") || pn.graphCwd === tgt.cwd)}
      {#await import("@/git/git-graph-panel-graph-pane.svelte")}
        <p class="m-auto text-muted-foreground text-sm">{t("app.main.loadingGraph")}</p>
      {:then m}
        {@const GraphPane = m.default}
        <GraphPane hidden={!pn.shows("graph")} {client} cwd={tgt.cwd} repos={pn.repos === null ? null : pn.repoList} onRefresh={pn.reloadRepos} />
      {/await}
    {/if}
  </div>

  <!-- Plan -->
  {#if pn.inDock("plan") && sid}
    <div class={pn.shows("plan") ? "flex min-h-0 flex-1 flex-col" : "hidden"} {@attach portal(() => pn.hosts.plan)}>
      <PlanPane view={pn.panelView} label={paneLabelOf("plan")} onGoToRequest={() => app.paneTab.goToRequest(sid)} />
    </div>
  {/if}

  <!-- Artifacts -->
  {#if pn.inDock("artifacts") && sid}
    <div class={pn.shows("artifacts") ? "flex min-h-0 flex-1 flex-col" : "hidden"} {@attach portal(() => pn.hosts.artifacts)}>
      {#await import("@/transcript/artifacts-pane.svelte")}
        <PaneFallback />
      {:then m}
        {@const ArtifactsPane = m.default}
        <ArtifactsPane
          view={pn.panelView}
          owner={sid}
          label={paneLabelOf("artifacts")}
          load={pn.artifactLoad(sid)}
          connected={app.conn.status === "connected"}
          onOpenTab={(partId: string) => app.paneTab.openArtifactTab(sid, partId)}
          requestOlder={() => pn.requestArtifacts(sid)}
          hidden={!pn.shows("artifacts")}
        />
      {/await}
    </div>
  {/if}

  <!-- Addon panes -->
  {#each pn.addonPanes as id (id)}
    {@const v = addonViewOf(enabledAddons(app.addons.addons.addons), id)}
    {#if v && sid && pn.inDock(id)}
      <div class={pn.shows(id) ? "flex min-h-0 flex-1 flex-col" : "hidden"} {@attach portal(() => pn.hosts[id])}>
        {#key `${id}:${sid}`}
          <AddonFrame addon={v.addon} entry={v.view.entry} role="pane" view={v.view.id} sessionId={sid} session={pn.panelView} />
        {/key}
      </div>
    {/if}
  {/each}
{/if}
