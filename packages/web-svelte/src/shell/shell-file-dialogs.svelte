<script lang="ts">
  // The `overlays` part 4 (App.tsx 5067-5106): the popup viewer and the file dialog, mounted from their first open.
  import type { GitRepo } from "@claude-ui/protocol";
  import { projectOf } from "@web/sessions.ts";
  import { NEW_TAB } from "@web/tabs.ts";
  import { EMPTY_VIEW } from "@web/app-shell.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import OnFirstOpen from "@/components/app/lazy-dialog.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const pn = app.panels;
  const client = $derived(app.conn.client);
  const viewer = $derived(pn.viewer);
  const dlg = $derived(pn.fileDialog);
  const shown = $derived(app.ws.shown);
  const vcwd = $derived(viewer?.cwd ?? shown?.cwd);
  const dcwd = $derived(dlg?.owner?.cwd ?? pn.panelTarget?.cwd);
</script>

{#if (viewer || shown) && client && vcwd}
  <OnFirstOpen
    open={!!viewer}
    load={() => import("@/files/viewer-dialog.svelte")}
    props={{
      target: viewer && viewer.target.kind !== "file" ? viewer.target : undefined,
      opener: viewer?.opener,
      client,
      cwd: vcwd,
      view: viewer ? (app.conn.views[viewer.sessionId] ?? (viewer.sessionId === NEW_TAB ? EMPTY_VIEW : undefined)) : undefined,
      emptyText: viewer?.sessionId === NEW_TAB ? t("app.changes.empty") : undefined,
      sessionId: viewer?.sessionId,
      repos: vcwd === pn.panelCwd ? pn.repoList : undefined,
      ignoreSubmodules: app.conn.ignoreSubmodules,
      project: projectOf(vcwd, app.conn.worktrees),
      onClose: () => (pn.viewer = undefined),
      onOpenInEditor: (p: string, line?: number) => ((pn.viewer = undefined), (pn.openFile = { path: p, line, focus: true }), pn.reveal("files")),
      onOpenInTab: (p: string) => {
        const sid = viewer?.sessionId;
        pn.viewer = undefined;
        app.paneTab.openFileTab(p, sid);
      },
    }}
  />
{/if}
{#if (dlg?.owner || pn.panelTarget) && client && dcwd}
  <OnFirstOpen
    open={!!dlg}
    load={() => import("@/files/file-dialog.svelte")}
    props={{
      open: !!dlg,
      opener: dlg?.opener,
      client,
      status: app.conn.status,
      cwd: dcwd,
      side: app.conn.sideOf.sideOf(dcwd),
      sideLabel: app.conn.sideOf.label(dcwd),
      store: pn.editors,
      // GH-503: opened from a docked session, the panels (Files, Changes, graph) are the shown session's: those actions are hidden, and Send goes to the docked prompt box.
      gitStamp: dlg?.owner ? undefined : pn.treeStamp,
      repos: dlg?.owner && dlg.owner.cwd !== pn.panelCwd ? undefined : pn.repoList,
      onShowGraph: dlg?.owner ? undefined : () => ((pn.fileDialog = undefined), pn.reveal("graph")),
      onOpenCommit: dlg?.owner ? undefined : (repo: GitRepo, hash: string) => ((pn.fileDialog = undefined), pn.openCommit(repo, hash)),
      onClose: () => (pn.fileDialog = undefined),
      onSend: (m: string) => {
        const o = dlg?.owner;
        pn.fileDialog = undefined;
        if (o) app.docks.dockCtl(o.id).quote(m);
        else ((app.send.insert = m), pn.setPane("session"));
      },
      onCopy: (text: string, what: string) => app.ui.copyText(text, what),
      onShowChanges: dlg?.owner ? undefined : (path: string) => ((pn.fileDialog = undefined), (pn.changesReveal = { path, seq: (pn.changesReveal?.seq ?? 0) + 1 }), pn.reveal("changes")),
      onOpenInFiles: dlg?.owner ? undefined : () => ((pn.fileDialog = undefined), pn.reveal("files")),
      onOpenTab: dlg?.owner || pn.paneOwner ? (p: string) => app.paneTab.openFileTab(p, dlg?.owner?.id) : undefined,
      onItem: (path: string) => app.paneTab.focusFileTab(path),
    }}
  />
{/if}
