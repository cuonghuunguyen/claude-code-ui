// Panels slice: the side and bottom panel, pane selection per session, Files/Changes/Graph/Plan/Artifacts state, the popup viewer and the file dialog
// (App.tsx 657-685, 728-748, 775-793, 1552-1556, 1819-1820, 2497-2536, 2579-2636, 2688-2712, 2970-2986, 3037-3084, 3399-3406). Docks (S6) and terminal (S5) members are read lazily from their slices.
import { pre } from "./app-pre.svelte.ts";
import { untrack } from "svelte";
import type { ArtifactPreviewResult, GitRepo, GitStatusResult, FsSearchResult } from "@claude-ui/protocol";
import { LOCAL_SIDE } from "@claude-ui/protocol";
import { t as tt } from "@web/i18n.ts";
import { sessionArtifacts } from "@web/artifacts.ts";
import { sessionChanges } from "@web/changes.ts";
import { paneIdsOf, enabledAddons, paneTitlesOf } from "@web/addons.ts";
import { scopedKey } from "@web/popup-scope.ts";
import { FILE_TREE_HIDDEN_KEY, PANEL_HIDDEN_KEY, TERMINAL_HEIGHT_KEY, TERMINAL_KEY, loadFlag, loadNumber, saveFlag } from "@web/app-shell.ts";
import { resolveBareName } from "@web/file-refs.ts";
import { focusCommit } from "@web/graph-focus.ts";
import { noteRefs } from "@web/git-refs.ts";
import { PANE_IDS, activePane, areaOf, canMain, isAddonPane, loadLayout, loadPaneTabs, paneLabel, rememberPane, setAddonPaneTitles, withPane, withPanes, type DockArea, type PaneId } from "@web/layout.ts";
import { canOpenSide, type OpenExternal } from "@web/open-external-menu.ts";
import { inDir, joinPath } from "@web/paths.ts";
import { PER_CWD, isStandalone, kindOf, refOf } from "@web/pane-ref.ts";
import { defaultRepo } from "@web/repos.ts";
import { repoProjectKey, setRepoChoice, type RepoList } from "@web/repo-choice.ts";
import { sameList } from "@web/stable.ts";
import { projectOf } from "@web/sessions.ts";
import { isSession } from "@web/split.ts";
import { FOCUS_TAB, NEW_TAB, isAssistantCwd } from "@web/tabs.ts";
import { createEditorStore, type EditorStore } from "@web/editor-store.ts";
import { isFileTarget, latestPlan, type ViewerState } from "@web/viewer.ts";
import { paneHosts } from "@/chrome/dock-area.ts";
import { external } from "@/lib/external.svelte.ts";
import { layout } from "@/lib/runes/layout.svelte";
import { phone } from "@/lib/runes/narrow.svelte";
import { repos as reposOf } from "@/lib/runes/repos.svelte";
import { openViewer as openViewerRune } from "@/lib/runes/viewer.svelte";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, Owner, PanelsSlice, PanelTarget } from "./app-types.ts";
import type { Pane } from "./pane-tabs.svelte";
import { sticky, stable, watch } from "./runes.svelte.ts";

const sameTarget = (a: PanelTarget | undefined, b: PanelTarget | undefined) => a === b || (!!a && !!b && a.key === b.key && a.cwd === b.cwd && a.sessionId === b.sessionId);

export function createPanels(app: App): PanelsSlice {
  const lgOf = () => app.ws.lg;
  const savedLayout = layout();
  const phoneRune = phone();

  // Narrow screens show one pane; wide screens the session plus a side panel. Newest first per session tab (GH-355); every pick is also remembered per browser (GH-381).
  let paneHist = $state.raw<Record<string, Pane[]>>({});
  const hist = $derived((app.ws.currentId && paneHist[app.ws.currentId]) || []);
  const histPane = $derived<Pane>(hist[0] ?? "session");
  // The remembered tabs: read once at load, then updated by this page's own picks only.
  let paneTabs = $state.raw(loadPaneTabs());
  function setPane(p: Pane) {
    const id = app.ws.currentId;
    if (!id) return;
    rememberPane(p);
    paneTabs = withPane(paneTabs, p, loadLayout());
    paneHist = { ...paneHist, [id]: [p, ...(paneHist[id] ?? []).filter((q) => q !== p)] };
  }
  // GH-381: after a reload the first shown session tab reopens on the last selected pane (narrow: the pane switcher).
  const restoreTo = loadPaneTabs().narrow;
  let paneRestored = false;
  pre(() => {
    const id = app.ws.currentId;
    untrack(() => {
      if (paneRestored || !id || !isSession(id)) return;
      paneRestored = true;
      if (restoreTo && restoreTo !== "session") paneHist = paneHist[id] ? paneHist : { ...paneHist, [id]: [restoreTo] };
    });
  });

  let panelWidth = $state(480);
  // GH-1265: a session Popup window keeps these under its own keys (the scope is fixed per page).
  const panelKey = scopedKey(PANEL_HIDDEN_KEY);
  const fileTreeKey = scopedKey(FILE_TREE_HIDDEN_KEY);
  const terminalKey = scopedKey(TERMINAL_KEY);
  const terminalHeightKey = scopedKey(TERMINAL_HEIGHT_KEY);
  let panel = $state(!loadFlag(panelKey));
  watch(() => panel, () => saveFlag(panelKey, !panel));
  let fileTree = $state(!loadFlag(fileTreeKey));
  watch(() => fileTree, () => saveFlag(fileTreeKey, !fileTree));
  // Wide screens: the bottom panel shown (the key keeps its name so saved state carries over); kept per browser across reloads.
  let bottomOpen = $state(loadFlag(terminalKey));
  watch(() => bottomOpen, () => saveFlag(terminalKey, bottomOpen));
  let terminalHeight = $state(loadNumber(terminalHeightKey, 280));
  watch(
    () => terminalHeight,
    () => {
      try {
        localStorage.setItem(terminalHeightKey, String(terminalHeight));
      } catch {
        // Storage blocked: the height lasts until the page reloads.
      }
    },
  );
  let bottomMax = $state(false);

  // Addon panes (GH-516): the enabled addons' pane views (without `phone: false` ones on a phone) join the layout in memory.
  const addonPanes = $derived(paneIdsOf(enabledAddons(app.addons.addons.addons), phoneRune.current) as PaneId[]);
  const layoutNow = $derived(withPanes(savedLayout.current, addonPanes as never));
  // Render-phase write of the React app (titles of addon panes): before the DOM updates.
  pre(() => setAddonPaneTitles(paneTitlesOf(enabledAddons(app.addons.addons.addons))));
  const hostsOfAddons = paneHosts();
  const hosts = $derived(hostsOfAddons(addonPanes));

  let openFile = $state.raw<PanelsSlice["openFile"]>();
  let treeReveal = $state.raw<PanelsSlice["treeReveal"]>();
  let changesReveal = $state.raw<PanelsSlice["changesReveal"]>();
  let viewer = $state.raw<ViewerState>();
  let fileDialog = $state.raw<PanelsSlice["fileDialog"]>();
  let reposFresh = $state(0);
  // The shared editor state: Files tab and file dialog show the same. `get` reads a rune, so a derived that reads it follows the tabs.
  const store = createEditorStore(() => app.conn.client);
  const snap = external(store.subscribe, store.get);
  const editors: EditorStore = { ...store, get: () => snap.current };
  const editorTabs = $derived(snap.current.tabs);
  const openFiles = $derived(Object.keys(editorTabs));
  watch(
    () => app.ws.activeId,
    () => {
      viewer = undefined;
      fileDialog = undefined;
    },
  );

  // GH-430: the side and bottom panel hang off a panel target: the shown session, or on wide screens the new-session tab's project.
  const draftHost = $derived(lgOf() && app.send.draftShown && !!app.send.draftProject);
  const target = stable<PanelTarget | undefined>(() => {
    const h = app.ws.hosted;
    return h ? { key: h.id, cwd: h.cwd, sessionId: h.id } : draftHost ? { key: NEW_TAB, cwd: app.send.draftProject! } : undefined;
  }, sameTarget);
  // The panels stay mounted while no tab shows (Focus), so their open files survive.
  const lastTarget = sticky(() => target.current);
  const panelTarget = $derived.by(() => {
    const last = lastTarget.current;
    return target.current ?? last;
  });
  // GH-367: on wide screens Focus keeps the panels of the tab shown last.
  const panelHost = $derived.by(() => {
    const last = lastTarget.current;
    return !!target.current || (lgOf() && app.ws.activeId === FOCUS_TAB && !!last);
  });
  /** Who Files, Git graph and Terminal tabs and popups open for: the shown session; on the New session tab a session of its project, never another project's (GH-1278); else (Focus) the owner of the panels shown last. */
  const lastSession = sticky(() => target.current?.sessionId);
  /** A listed session in folder `cwd`: `prefer` when it is there, else the latest active. None for the Assistant's folder (not a project). */
  const ownerIn = (cwd: string | undefined, prefer: string | undefined) => {
    if (!cwd || isAssistantCwd(cwd)) return undefined;
    if (prefer && app.ws.cwdOfOwner(prefer) === cwd) return prefer;
    let best: { id: string; lastActivity: number } | undefined;
    for (const s of app.conn.list) if (s.cwd === cwd && !s.archived && (!best || s.lastActivity > best.lastActivity)) best = s;
    return best?.id;
  };
  const paneOwner = $derived.by(() => {
    const last = lastSession.current;
    const id = app.ws.currentId;
    if (isSession(id)) return id;
    if (app.send.draftShown) return ownerIn(app.send.draftProject, last);
    const t = lastTarget.current;
    if (t && !t.sessionId) return ownerIn(t.cwd, last);
    return last && app.ws.sessionOf(last) ? last : undefined;
  });
  /** The owner a pane `p` opens for (pop-out, its placeholder): on a New session target only the per-folder kinds (Files, Graph, Terminal). */
  const paneOwnerOf = (p: PaneId) => (panelTarget && !panelTarget.sessionId && !(PER_CWD as readonly string[]).includes(p) ? undefined : paneOwner);
  const panelView = $derived(panelTarget?.sessionId ? app.conn.views[panelTarget.sessionId] : undefined);
  const panelCwd = $derived(panelTarget?.cwd);
  // The changes panel needs the Edit/Write calls of the unloaded region: asked once per session (the cursor moves, aux keeps them).
  watch(
    () => [panelTarget?.sessionId, panelView?.older?.before, panelView?.auxEdits, panelView?.logEpoch, app.conn.status],
    () => {
      if (app.conn.status !== "connected" || !panelTarget?.sessionId) return;
      app.conn.follows.loadEdits(panelTarget.sessionId);
    },
  );
  const requestArtifacts = (id: string) => app.conn.follows.loadArtifacts(id);
  watch(
    () => [panelTarget?.sessionId, panelView?.older?.before, panelView?.auxArtifacts, panelView?.logEpoch, app.conn.status],
    () => {
      if (app.conn.status === "connected" && panelTarget?.sessionId) requestArtifacts(panelTarget.sessionId);
    },
  );
  const panelHasArtifacts = $derived(!!panelView && sessionArtifacts(panelView).length > 0);
  const artifactLoad = (owner: string) => (partId: string) => app.conn.client!.request<ArtifactPreviewResult>({ type: "artifact.preview", sessionId: owner, partId });
  const panelPlan = $derived(panelView ? latestPlan(panelView) : undefined);
  // Content-stable: the parts change with every streamed event, the list of changed files rarely.
  const changedPaths = stable(() => (panelView ? sessionChanges(panelView).map((c) => c.path) : []), sameList);
  // The pane tab counts the files the changes panel lists (a file created and deleted again is not listed).
  let listedChanges = $state.raw<PanelsSlice["listedChanges"]>();
  const changeCount = $derived(listedChanges && listedChanges.id === panelTarget?.key ? listedChanges.n : changedPaths.current.length);

  // The graph tab exists only while the side panel's cwd is a git work tree.
  let gitProbe = $state(false);
  // The cwd whose git status has been answered: the tour waits for it so "Git graph" is not dropped by a status still on its way.
  let gitChecked = $state<string>();

  /** A pane's home as this page sees it: below lg a Popup window home reads as the kind's default dock (phones have no popup windows). */
  const homeOf = (p: PaneId) => areaOf(layoutNow, p, !lgOf());
  /** The pane lives in a dock area (not the main area, not a Popup window). */
  const inDock = (p: PaneId) => {
    const a = homeOf(p);
    return a === "side" || a === "bottom";
  };
  const planListed = $derived(!!panelPlan && inDock("plan"));
  const artifactsListed = $derived(panelHasArtifacts && inDock("artifacts"));
  // A standalone file tab has no session and no pane strip: a remembered narrow Files/Changes pane would leave the page blank.
  const pane = $derived<Pane>(
    (!!app.ws.activeId && isStandalone(app.ws.activeId)) ||
      (!lgOf() && histPane === "terminal" && !app.term.termAvail) ||
      (histPane === "plan" && !planListed) ||
      (histPane === "artifacts" && !artifactsListed) ||
      (histPane !== "session" && (homeOf(histPane) === "popup" || (canMain(histPane) && homeOf(histPane) === "main")))
      ? "session"
      : histPane,
  );
  // A project or worktree listed by session.list is a git work tree: the tab shows at once, without a git.status (a working-tree diff).
  const knownGit = $derived(!!panelCwd && !!app.conn.worktrees[projectOf(panelCwd, app.conn.worktrees)]);
  const reposRune = reposOf(
    () => app.conn.client,
    () => panelCwd,
    () => ({ connected: app.conn.status === "connected" && app.conn.synced, openFiles, seq: app.conn.reposSeq, fresh: reposFresh }),
  );
  const reposNow = $derived(reposRune.repos);
  const repo = $derived(reposNow ? defaultRepo(reposNow) : undefined);
  // Changes and the Graph resolve the remembered choice themselves. Panes: the pane owner session's cwd replaces panelCwd (the choice is kept per owner project).
  const repoKey = $derived(repoProjectKey(panelCwd, app.conn.worktrees, app.conn.listLoaded));
  const repoList = $derived<RepoList | undefined>(panelCwd && reposNow && repoKey ? { list: reposNow, truncated: reposRune.truncated, projectKey: repoKey } : undefined);
  const isGit = $derived(reposNow ? !!repo : gitProbe);
  // The Files tab marks files of every listed repository, also when the folder itself is none; the setting changes the moved-submodule marks.
  const treeStamp = $derived(isGit ? `${panelView?.state}|${changedPaths.current.length}|${app.conn.ignoreSubmodules}` : undefined);
  watch(
    () => [panelCwd, reposNow],
    () => void (panelCwd && reposNow !== undefined && reposNow !== null && (gitChecked = panelCwd)),
  );
  const reloadRepos = () => void reposFresh++;
  const fallback = $derived(reposNow === null);
  watch(
    () => [panelCwd, app.conn.status, knownGit, fallback],
    () => {
      const cwd = panelCwd;
      if (!cwd) return;
      if (knownGit) return void ((gitProbe = true), (gitChecked = cwd));
      if (app.conn.status !== "connected" || !fallback) return;
      let live = true;
      app.conn.client!.request<GitStatusResult>({ type: "git.status", cwd }).then(
        (r) => live && (noteRefs(cwd, r.status?.refs), (gitProbe = !!r.status), (gitChecked = cwd)),
        () => live && ((gitProbe = false), (gitChecked = cwd)),
      );
      return () => void (live = false);
    },
  );
  // The Graph panel stays mounted (hidden) after its first visit, so coming back shows the loaded list at once.
  let graphCwd = $state<string>();

  const available = (p: PaneId) => (isAddonPane(p) ? addonPanes.includes(p) : p === "plan" ? planListed : p === "artifacts" ? artifactsListed : p !== "graph" || isGit);
  /** Narrow: the side column holds every pane. */
  const areaPanes = (a: DockArea): PaneId[] => (lgOf() ? layoutNow.areas[a] : a === "side" ? [...PANE_IDS, ...addonPanes].filter(inDock) : []).filter(available);
  /** The panes of the area that can be selected: the Terminal tab stays listed, but selects only once the terminal is available. */
  const selectable = (a: DockArea) => areaPanes(a).filter((p) => p !== "terminal" || app.term.termAvail);
  const activeOf = (a: DockArea) => activePane(selectable(a), hist, paneTabs[a]);
  const sideShown = $derived(lgOf() && panel && (selectable("side").length > 0 || app.docks.dockedHere("side").length > 0));
  const bottomShown = $derived(lgOf() && bottomOpen && (selectable("bottom").length > 0 || app.docks.dockedHere("bottom").length > 0));
  /** The pane shows: wide = its area shows it; narrow = it is the pane. */
  const shows = (p: PaneId) => {
    if (!lgOf()) return p === "files" ? pane === "files" || (pane === "graph" && !isGit) : pane === p && available(p);
    const a = homeOf(p);
    return (a === "side" || a === "bottom") && (a === "side" ? sideShown : bottomShown) && activeOf(a) === p && !app.docks.dockSelOf(a) && !app.popups.poppedPane(p);
  };
  /** Shown and in sight: a maximized bottom panel hides the side panel, so its panes are not seen. */
  const inSight = (p: PaneId) => (homeOf(p) === "popup" ? false : homeOf(p) === "main" ? kindOf(app.ws.activeId ?? "") === p && (lgOf() || pane === "session") : shows(p) && !(bottomMax && lgOf() && homeOf(p) === "side"));
  const sideEmpty = $derived(lgOf() && areaPanes("side").length === 0 && app.docks.dockedHere("side").length === 0);
  watch(() => bottomShown, () => void (!bottomShown && (bottomMax = false)));
  // An open file or the Focus page restores a maximized bottom panel (1819-1820).
  watch(() => openFile, () => void (openFile && (bottomMax = false)));
  watch(() => app.ws.activeId, () => void (app.ws.activeId === FOCUS_TAB && (bottomMax = false)));
  watch(
    () => [shows("graph"), panelCwd],
    () => void (shows("graph") && panelCwd && (graphCwd = panelCwd)),
  );

  const openArea = (a: DockArea, v = true) => (a === "side" ? (panel = v) : (bottomOpen = v));
  /** Selects the pane and, on wide screens, opens its area. */
  function reveal(p: Pane) {
    setPane(p);
    if (p === "session") return;
    const a = homeOf(p);
    // Main home: the tab of the current session. Plan opens on wide screens only (narrow: the switcher), Files and Git graph everywhere.
    if (a === "main") {
      const id = app.ws.currentId;
      if (p === "plan" || p === "artifacts") return void (lgOf() && id && isSession(id) && app.paneTab.openPaneTab(refOf({ kind: p, owner: id })));
      return void ((p === "files" || p === "graph") && app.paneTab.showKind(p));
    }
    // A Popup window home, or the pane is popped out now: its window opens or comes forward (inside the user's click).
    if (lgOf() && (a === "popup" || app.popups.poppedPane(p))) return void app.popups.openKind(p);
    if (!lgOf() || (a !== "side" && a !== "bottom")) return;
    // A maximized bottom panel hides everything else: a pane outside it needs the restore.
    if (a === "side") bottomMax = false;
    openArea(a);
  }
  /** Annotate: the Graph shows one commit of `repo` (the selector set to it first). */
  function openCommit(r: GitRepo, hash: string) {
    if (repoList?.projectKey) setRepoChoice(repoList.projectKey, r.rel);
    focusCommit(r.path, hash);
    reveal("graph");
  }
  /** A pane tab click; on the terminal's tab, the selected one too, the shell takes the focus (docs/spec.md Terminal panel). */
  function selectPane(p: Pane) {
    const a = p === "session" ? undefined : homeOf(p);
    if (a === "side" || a === "bottom") app.ws.store.dispatch({ type: "pickDocked", area: a, id: undefined });
    if (p === "terminal") (app.term.askTerminal(), (app.term.termFocusReq = app.term.termFocusReq + 1));
    setPane(p);
  }
  /** The narrow pane switcher: Plan with its home in the main area shows the plan tab; a plan tab is left by picking another pane. */
  function switchPane(p: Pane) {
    const ref = app.ws.paneRef;
    if (p !== "session" && homeOf(p) === "main") {
      if (ref?.kind === p) return setPane("session");
      if (isAddonPane(p)) {
        const m = app.paneTab.mainTab(p);
        return void (m && app.paneTab.openPaneTab(m));
      }
      return p === "plan" ? showPlan() : p === "artifacts" ? showArtifacts() : p === "terminal" ? app.term.showTerminal() : app.paneTab.showKind(p as "files" | "graph");
    }
    if (p === "session" && ref) return app.ws.open(ref.owner);
    selectPane(p);
  }
  const narrowPanes = $derived<Pane[]>(["session", "changes", "files", ...(isGit ? (["graph"] as const) : []), "terminal", ...(panelPlan ? (["plan"] as const) : []), ...(panelHasArtifacts ? (["artifacts"] as const) : []), ...addonPanes]);
  const narrowValue = $derived.by<Pane>(() => {
    const ref = app.ws.paneRef;
    return ref && pane === "session" ? (ref.kind === "file" || ref.kind === "artifact" ? "session" : (ref.kind as Pane)) : pane === "graph" && !isGit ? "files" : pane;
  });

  // Below lg the session and the side panel share one pane; from lg on the session always shows. A maximized terminal hides the session view.
  const showSession = () => ((bottomMax = false), !app.ui.wide(1024) && setPane("session"));
  /** Opens a file of the shown session (path relative to its cwd) in the files panel. */
  function openInPanel(p: string, line?: number) {
    openFile = { path: joinPath(app.ws.shown!.cwd, p), line, focus: true };
    reveal("files");
  }
  /** `owner`: a docked session's id and folder (GH-503); the dialog then reads that folder, not the shown session's. */
  function expandFile(path?: string, line?: number, opener?: HTMLElement | null, owner?: Owner) {
    const cwd = owner?.cwd ?? panelTarget?.cwd;
    if (path && cwd) void editors.open(path, { cwd, line, outside: !inDir(path, cwd) });
    fileDialog = { opener: opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null), owner };
  }
  const openViewer = openViewerRune(
    () => app.ws.shown,
    (v) => (isFileTarget(v.target) ? expandFile(v.target.path, v.target.line, v.opener) : (viewer = v)),
  );
  /** A path in assistant text (absolute, inside the session cwd): the Files tab opens it at the line. */
  function openFileLink(path: string, line?: number, owner?: Owner) {
    const cwd = owner?.cwd ?? panelTarget?.cwd;
    if (!cwd) return expandFile(path, line, undefined, owner);
    const open = (p: string) => expandFile(p, line, undefined, owner);
    // A bare name is looked up in the project: one match opens it, several go to quick open, none says so.
    resolveBareName(path, cwd, (query) => app.conn.client!.request<FsSearchResult>({ type: "fs.search", cwd, query }, { timeoutMs: 10_000 }).then((r) => r.paths)).then(
      (r) => {
        if (!r) open(path);
        else if ("open" in r) open(r.open);
        else if ("pick" in r) ((app.cmds.quickOpenQuery = r.pick), (app.cmds.quickOpenOwner = owner), app.cmds.showQuickOpen());
        else app.ui.setToast(tt("files.notFound", { name: r.missing }));
      },
      () => open(path),
    );
  }
  /** Plan pane / "Open in tab": reveals the Plan pane of the current session. */
  function showPlan(sid = app.ws.currentId) {
    if (!sid || !isSession(sid)) return;
    if (homeOf("plan") === "main") return void app.paneTab.openPaneTab(refOf({ kind: "plan", owner: sid }));
    if (lgOf() && (homeOf("plan") === "popup" || app.popups.isPopped(refOf({ kind: "plan", owner: sid })))) return void app.popups.open(refOf({ kind: "plan", owner: sid }), "side");
    reveal("plan");
  }
  /** Artifacts pane (GH-176): its tab in the main area, or the dock pane, of session `sid`. */
  function showArtifacts(sid = app.ws.currentId) {
    if (!sid || !isSession(sid)) return;
    if (homeOf("artifacts") === "main") return void app.paneTab.openPaneTab(refOf({ kind: "artifacts", owner: sid }));
    if (lgOf() && (homeOf("artifacts") === "popup" || app.popups.isPopped(refOf({ kind: "artifacts", owner: sid })))) return void app.popups.open(refOf({ kind: "artifacts", owner: sid }), "side");
    reveal("artifacts");
  }
  const latest = $derived(app.ws.view ? latestPlan(app.ws.view) : undefined);
  /** Toggle file tree: hides the tree when it shows; otherwise shows it with the Files tab (and the side panel on wide screens), like openInPanel. */
  function toggleFileTree() {
    bottomMax = false;
    if (fileTree && inSight("files")) return void (fileTree = false);
    fileTree = true;
    reveal("files");
  }

  /** GH-612, GH-1021: for every paired browser (the app starts on the daemon machine), against a daemon that lists editors (older ones lack the request). */
  const openExternal = $derived.by<OpenExternal | undefined>(() => {
    const appEditors = app.conn.appEditors;
    if (!appEditors) return undefined;
    return {
      editors: appEditors,
      canOpen: (cwd) => canOpenSide(app.conn.sideOf.sideOf(cwd)),
      isLocal: (cwd) => app.conn.sideOf.sideOf(cwd) === LOCAL_SIDE,
      run: (path, how, cwd) =>
        void app.conn.client?.request({ type: "fs.openExternal", path, cwd, with: how }).catch((e: { code?: string; message: string }) => {
          const ed = appEditors.find((x) => x.id === how);
          app.ui.setToast(e.code === "open_failed" && ed ? t("files.menu.openFailed", { app: ed.label, reason: e.message }) : e.message);
        }),
    };
  });

  return {
    resetPaneTabs() {
      paneTabs = {};
    },
    get layout() {
      return layoutNow;
    },
    get addonPanes() {
      return addonPanes;
    },
    get hosts() {
      return hosts;
    },
    get paneHist() {
      return paneHist;
    },
    set paneHist(v) {
      paneHist = v;
    },
    get pane() {
      return pane;
    },
    setPane,
    reveal,
    selectPane,
    switchPane,
    get narrowPanes() {
      return narrowPanes;
    },
    get narrowValue() {
      return narrowValue;
    },
    get panel() {
      return panel;
    },
    set panel(v) {
      panel = v;
    },
    get fileTree() {
      return fileTree;
    },
    set fileTree(v) {
      fileTree = v;
    },
    get bottomOpen() {
      return bottomOpen;
    },
    set bottomOpen(v) {
      bottomOpen = v;
    },
    get bottomMax() {
      return bottomMax;
    },
    set bottomMax(v) {
      bottomMax = v;
    },
    get panelWidth() {
      return panelWidth;
    },
    set panelWidth(v) {
      panelWidth = v;
    },
    get terminalHeight() {
      return terminalHeight;
    },
    set terminalHeight(v) {
      terminalHeight = v;
    },
    get panelTarget() {
      return panelTarget;
    },
    get panelHost() {
      return panelHost;
    },
    get paneOwner() {
      return paneOwner;
    },
    paneOwnerOf,
    get panelView() {
      return panelView;
    },
    get panelCwd() {
      return panelCwd;
    },
    get panelPlan() {
      return panelPlan;
    },
    get panelHasArtifacts() {
      return panelHasArtifacts;
    },
    get changedPaths() {
      return changedPaths.current;
    },
    get changeCount() {
      return changeCount;
    },
    get listedChanges() {
      return listedChanges;
    },
    set listedChanges(v) {
      listedChanges = v;
    },
    get repos() {
      return reposNow;
    },
    get repoList() {
      return repoList;
    },
    get isGit() {
      return isGit;
    },
    get treeStamp() {
      return treeStamp;
    },
    get gitChecked() {
      return gitChecked;
    },
    reloadRepos,
    get graphCwd() {
      return graphCwd;
    },
    areaPanes,
    selectable,
    activeOf,
    get sideShown() {
      return sideShown;
    },
    get bottomShown() {
      return bottomShown;
    },
    get sideEmpty() {
      return sideEmpty;
    },
    shows,
    inSight,
    openArea,
    showSession,
    editors,
    get editorTabs() {
      return editorTabs;
    },
    get openFiles() {
      return openFiles;
    },
    get openFile() {
      return openFile;
    },
    set openFile(v) {
      openFile = v;
    },
    get treeReveal() {
      return treeReveal;
    },
    set treeReveal(v) {
      treeReveal = v;
    },
    get changesReveal() {
      return changesReveal;
    },
    set changesReveal(v) {
      changesReveal = v;
    },
    get viewer() {
      return viewer;
    },
    set viewer(v) {
      viewer = v;
    },
    get fileDialog() {
      return fileDialog;
    },
    set fileDialog(v) {
      fileDialog = v;
    },
    homeOf,
    inDock,
    expandFile,
    openFileLink,
    openViewer,
    openInPanel,
    openCommit,
    requestArtifacts,
    artifactLoad,
    toggleFileTree,
    showPlan,
    showArtifacts,
    get latest() {
      return latest;
    },
    get openExternal() {
      return openExternal;
    },
  };
}
