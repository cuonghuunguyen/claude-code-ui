// Pane tab slice: Files / Git graph / Plan / Artifacts / file / artifact / terminal / addon tabs in the main area, open by path, `claude-ui open` hashes
// (App.tsx 776-779, 2202-2223, 3085-3175, 3176-3236, 3588 (goToRequest 3387-3398), 3976-3982).
import type { FsOutsideResult } from "@claude-ui/protocol";
import { sessionArtifacts } from "@web/artifacts.ts";
import { selectArtifact } from "@web/artifact-selection.ts";
import { enabledAddons, paneIdsOf } from "@web/addons.ts";
import { areaOf, isAddonPane, loadLayout, paneLabel, type PaneId } from "@web/layout.ts";
import { ensureReadable, type Readable } from "@web/open-path.ts";
import { inDir } from "@web/paths.ts";
import { artifactRef, identityOf, isItem, isPaneRef, isStandalone, kindOf, ownerOf, paneTabFor, partIdOf, pathOf, refOf, standaloneOwner } from "@web/pane-ref.ts";
import { isSession } from "@web/split.ts";
import { hasDocks } from "@web/popup-window.ts";
import { openFromHash } from "@web/tabs.ts";
import { latestPlan } from "@web/viewer.ts";
import { LOCAL_SIDE } from "@claude-ui/protocol";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, PaneTabSlice } from "./app-types.ts";
import { raf, sticky, watch } from "./runes.svelte.ts";

export function createPaneTab(app: App): PaneTabSlice {
  // GH-399 file tabs: the tab whose editor takes the focus (`seq` tells a repeat apart).
  let fileFocus = $state.raw<{ ref: string; seq: number }>();
  /** Artifact tab titles the daemon told (the reply of artifact.preview) for a part that is not loaded in its view (GH-400). */
  let artTitles = $state.raw<Record<string, string>>({});
  const bumpFocus = (ref: string) => (fileFocus = { ref, seq: (fileFocus?.seq ?? 0) + 1 });

  // Every owner of an open pane tab is followed (reload, a closed owner, Undo, Reopen); `follows.ensure` keeps it to one subscribe.
  const ownersKey = $derived([...new Set(app.ws.tabs.filter((tab) => isPaneRef(tab) && !isStandalone(tab)).map(ownerOf))].sort().join());
  watch(
    () => [ownersKey, app.conn.status === "connected"],
    () => {
      if (app.conn.status !== "connected" || !ownersKey) return;
      for (const o of ownersKey.split(",")) app.conn.follows.ensure(o);
    },
  );
  // A pane tab whose kind has no main-area home (another browser tab moved it, or an older stored value) closes silently,
  // and so does a later tab of an identity that is open already (two stored Files tabs of one folder: another browser tab, an Undo race).
  const addonPanesAll = $derived(paneIdsOf(enabledAddons(app.addons.addons.addons), false));
  watch(
    () => [app.panels.layout, app.ws.tabs, app.conn.list, app.addons.addonsReady, addonPanesAll],
    () => {
      // A Popup window's one tab is its target, whatever the kind's home is (GH-1243).
      if (app.popup) return;
      const seen = new Set<string>();
      const stray = app.ws.tabs.filter((tab) => {
        const k = kindOf(tab);
        if (!k) return false;
        if (!isItem(tab) && areaOf(loadLayout(), k as PaneId) !== "main") return true;
        // An addon pane tab whose addon or view is gone or off closes silently (once the list is known).
        if (app.addons.addonsReady && isAddonPane(k) && !(addonPanesAll as string[]).includes(k)) return true;
        const id = identityOf(tab, app.ws.cwdOfOwner);
        if (seen.has(id)) return true;
        seen.add(id);
        return false;
      });
      if (stray.length) app.tabs.closeGroup(stray);
    },
  );
  // A file tab that left the strip without Move to Files (its owner was removed or deleted) hands its file back to Files with the draft.
  watch(
    () => [app.ws.tabs, app.panels.editorTabs, app.workspaces.edits],
    () => {
      const refs = new Set(app.ws.tabs.map((tab) => pathOf(tab)));
      const left = Object.values(app.panels.editorTabs).filter((tab) => tab.item && !refs.has(tab.path));
      if (!left.length) return;
      // A file tab of another workspace stays a tab there.
      const elsewhere = new Set(app.workspaces.saved().flatMap((s) => s.tabs.map((tab) => pathOf(tab))));
      for (const tab of left) if (!elsewhere.has(tab.path)) app.panels.editors.toFiles(tab.path);
    },
  );

  /** Move to Artifacts: the artifact tab closes and the pane selects its row. */
  const moveToArtifacts = (ref: string) => {
    const part = partIdOf(ref);
    if (!part) return;
    const owner = ownerOf(ref);
    app.tabs.closeGroup([ref], true);
    selectArtifact(owner, part, true);
    // The pane shows the shown session's artifacts: the owner shows first (closing the tab may have opened another session).
    if (areaOf(loadLayout(), "artifacts") !== "main") app.ws.open(owner);
    app.panels.showArtifacts(owner);
  };
  /** Files in the main area: its tab (of `owner`'s folder); in a dock: the dock. */
  const showFiles = (owner = app.panels.paneOwner) => (areaOf(loadLayout(), "files") === "main" ? showKind("files", owner) : app.panels.reveal("files"));
  /** Open in tab (GH-399): `path` (inside the owner's folder) as a main-area tab right of the owner's tab, one tab per file. The file leaves Files with its draft, cursor and undo history. */
  const openFileTab = (path: string, owner = app.panels.paneOwner) => {
    const cwd = owner ? app.ws.cwdOfOwner(owner) : undefined;
    if (!owner || !cwd || !inDir(path, cwd)) return;
    const ref = paneTabFor(app.ws.store.get().tabs, "file", owner, app.ws.cwdOfOwner, path);
    // GH-1265: a session Popup window has no main area: the file leaves its Files (asking before it drops unsaved changes: the file window loads from disk) and opens in its own Popup window.
    if (hasDocks(app.popup)) {
      if (!app.popups.supported) return void app.ui.setToast(t("app.popup.tooNarrow"));
      const path0 = app.panels.editors.get().tabs[path];
      if (path0) {
        app.panels.editors.close(path);
        if (app.panels.editors.get().tabs[path]) return;
      }
      app.panels.fileDialog = undefined;
      return void app.popups.open(ref, "main");
    }
    // A file not loaded yet is read by its tab (a reload does the same). The item flag first: the Files editor parks its cursor and undo history before the tab mounts.
    app.panels.editors.toItem(path);
    app.panels.fileDialog = undefined;
    app.ws.openUi(ref);
    app.ws.store.dispatch({ type: "openPane", ref });
    bumpFocus(ref);
  };

  /** Open file by path (GH-1112): the path dialog, the confirm for a file outside the allowed folders, and the "add as a project?" of `claude-ui open <folder>`. */
  let pathDialog = $state.raw<{ value: string; error?: string }>();
  let outsideAsk = $state.raw<{ path: string; done: (ok: boolean) => void }>();
  const lastOutside = sticky(() => outsideAsk);
  let folderAsk = $state<string>();
  const lastFolder = sticky(() => folderAsk);
  // One dialog, one question at a time: a second tab that needs a confirm waits for the first answer.
  let outsideQueue: Promise<unknown> = Promise.resolve();
  const confirmOutside = (path: string) => {
    const ask = outsideQueue.then(() => new Promise<boolean>((done) => (outsideAsk = { path, done })));
    outsideQueue = ask;
    return ask;
  };
  const ensureFile = (path: string): Promise<Readable> => ensureReadable(path, (m) => app.conn.client!.request(m), confirmOutside);
  /** A file by absolute path in a standalone tab (no session, local side), also when it lies in a project. */
  async function openByPath(path: string) {
    const r = await ensureFile(path);
    if ("cancelled" in r) return;
    if ("error" in r) return app.ui.setToast(r.error);
    const ref = paneTabFor(app.ws.store.get().tabs, "file", standaloneOwner(LOCAL_SIDE), app.ws.cwdOfOwner, r.path);
    app.panels.editors.toItem(r.path);
    app.panels.fileDialog = undefined;
    app.ws.openUi(ref);
    app.ws.store.dispatch({ type: "openPane", ref });
    bumpFocus(ref);
  }
  const submitPath = () => {
    const v = pathDialog?.value.trim() ?? "";
    if (!v) return;
    if (!/^(?:[a-z]:[\\/]|[\\/])/i.test(v)) return void (pathDialog = { value: pathDialog!.value, error: t("files.openPath.absolute") });
    pathDialog = undefined;
    void openByPath(v);
  };
  // `claude-ui open <path>` (GH-1112) opens the page at #open-file=<path> or #open-folder=<path>: handled once the list is known, the hash replaced first (no loop).
  const handleOpenHash = () => {
    const o = openFromHash(location.hash);
    if (!o) return;
    history.replaceState(null, "", location.pathname + location.search);
    if (o.kind === "file") void openByPath(o.path);
    else if (app.conn.projects.includes(o.path)) app.send.newSession(o.path);
    else
      // A folder outside the allowed folders cannot be a project: say so instead of asking.
      app.conn.client!.request<FsOutsideResult>({ type: "fs.outside", path: o.path }).then(
        (r) => (r.state === "ask" ? app.ui.setToast(t("files.openPath.folderOutside", { path: r.path })) : (folderAsk = r.path)),
        (e: Error & { code?: string }) => app.ui.setToast(e.code === "not_local" ? t("files.openPath.folderOutside", { path: o.path }) : e.message),
      );
  };
  watch(
    () => [app.conn.listLoaded, app.conn.status === "connected"],
    () => {
      if (app.conn.listLoaded && app.conn.status === "connected") handleOpenHash();
    },
  );
  $effect(() => {
    const on = () => void (openFromHash(location.hash) && handleOpenHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  });

  /** A Files open of a path that is a file tab: that tab takes the focus. */
  const focusFileTab = (path: string) => {
    const ref = app.ws.store.get().tabs.find((tab) => pathOf(tab) === path);
    // No ref (its owner is gone): the file goes back to Files with its draft.
    if (!ref) return void app.panels.editors.toFiles(path);
    app.panels.fileDialog = undefined;
    app.ws.open(ref);
    bumpFocus(ref);
  };
  /** Reveal in Files: the tree shows the file (or the breadcrumb folder `dir`) of a file tab, which stays a tab. */
  const revealInFiles = (ref: string, dir?: string) => {
    const path = dir ?? pathOf(ref);
    if (!path) return;
    app.panels.treeReveal = { path, dir: !!dir, seq: (app.panels.treeReveal?.seq ?? 0) + 1 };
    showFiles(ownerOf(ref));
  };
  /** Move to Files: the tab closes without a question or toast, the file shows in Files with its draft. */
  const moveToFiles = (ref: string) => {
    const path = pathOf(ref);
    if (!path) return;
    app.panels.editors.toFiles(path);
    app.tabs.closeGroup([ref], true);
    revealInFiles(ref, undefined);
  };
  /** Opens or focuses the Files / Git graph tab of the folder of `sid` (default: the shown session, else the one shown last). */
  const showKind = (p: "files" | "graph", sid = app.panels.paneOwner) => {
    if (!sid) return app.ui.setToast(t("app.main.openSessionToShow", { pane: paneLabel(p) }));
    openPaneTab(paneTabFor(app.ws.store.get().tabs, p, sid, app.ws.cwdOfOwner));
  };
  /** The tab of a pane ref takes the focus (its strip button; on a phone its body). */
  const focusTabOf = (ref: string) =>
    raf(() => {
      const strip = document.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(ref)}"] [role="tab"]`);
      const el = strip && strip.getClientRects().length > 0 ? strip : document.querySelector<HTMLElement>(`[data-pane-tab-body="${CSS.escape(ref)}"]`);
      if (el && el.getClientRects().length > 0) return void el.focus();
      return false;
    }, 60);
  /** Opens (or focuses) a pane tab right of its owner's tab. */
  const openPaneTab = (ref: string, focus = true) => {
    // The pane shows in a Popup window already: that window comes forward, never a second copy (GH-1243).
    if (app.popups.isPopped(ref)) return (app.popups.focus(ref), ref);
    if (hasDocks(app.popup)) return (app.popups.supported ? app.popups.open(ref, "main") : app.ui.setToast(t("app.popup.tooNarrow")), ref);
    app.ws.openUi(ref);
    app.ws.store.dispatch({ type: "openPane", ref });
    if (focus) focusTabOf(ref);
    return ref;
  };
  /** Open in tab of an Artifact card (GH-400): the page of `partId` as a main-area tab right of its session's tab, one tab per part. */
  const openArtifactTab = (owner: string, partId: string) => openPaneTab(artifactRef(owner, partId));
  /** "Go to request": the session of the plan, then the plan approval's popup button, else its first control (no answer by accident). */
  const goToRequest = (sid: string) => {
    app.ws.open(sid);
    app.panels.showSession();
    raf(() => {
      const root = document.getElementById(`split-${sid}`) ?? document.querySelector(`[data-docked-session="${sid}"]`) ?? document;
      const panel = [...root.querySelectorAll<HTMLElement>('[data-testid="permission-panel"]')].find((e) => e.getClientRects().length > 0);
      const target = panel?.querySelector<HTMLElement>('[data-testid="plan-open"]') ?? panel?.querySelector<HTMLElement>("button, input");
      if (target) return void target.focus();
      return false;
    }, 60);
  };
  /** GH-402: the tab `p` shows as in the main area once moved there, when it can open now (an owner shows, the plan exists); the conditions of `move`. */
  const mainTab = (p: PaneId): string | undefined => {
    const id = app.ws.currentId;
    const owner = id && isSession(id) ? id : undefined;
    const owned = app.panels.paneOwner;
    if (p === "files" || p === "graph" || p === "terminal") return owned && (p !== "graph" || app.panels.isGit) ? paneTabFor(app.ws.store.get().tabs, p, owned, app.ws.cwdOfOwner) : undefined;
    if (isAddonPane(p)) return owned ? paneTabFor(app.ws.store.get().tabs, p, owned, app.ws.cwdOfOwner) : undefined;
    const view = owner ? app.conn.views[owner] : undefined;
    if (p === "artifacts") return owner && view && sessionArtifacts(view).length ? refOf({ kind: "artifacts", owner }) : undefined;
    return owner && view && latestPlan(view) ? refOf({ kind: "plan", owner }) : undefined;
  };

  return {
    get fileFocus() {
      return fileFocus;
    },
    set fileFocus(v) {
      fileFocus = v;
    },
    get artTitles() {
      return artTitles;
    },
    set artTitles(v) {
      artTitles = v;
    },
    showFiles,
    openFileTab,
    openByPath,
    focusFileTab,
    revealInFiles,
    moveToFiles,
    moveToArtifacts,
    showKind,
    focusTabOf,
    openPaneTab,
    openArtifactTab,
    mainTab,
    goToRequest,
    get pathDialog() {
      return pathDialog;
    },
    set pathDialog(v) {
      pathDialog = v;
    },
    get outsideAsk() {
      return outsideAsk;
    },
    set outsideAsk(v) {
      outsideAsk = v;
    },
    get lastOutsideAsk() {
      return lastOutside.current;
    },
    get folderAsk() {
      return folderAsk;
    },
    set folderAsk(v) {
      folderAsk = v;
    },
    get lastFolderAsk() {
      return lastFolder.current;
    },
    submitPath,
    ensureFile,
  };
}
