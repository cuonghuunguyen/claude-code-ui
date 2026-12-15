// Docks slice: moving panes between areas, sessions docked in the side or bottom panel, drag and drop of panes and tabs, Reset layout
// (App.tsx 2573-2583 (dockedHere, dockSelOf, dockedShownKey), 2733-2945, 3567-3575 (focusTab), 3926-4010).
import { tick } from "svelte";
import { without } from "@web/app-shell.ts";
import { DOCKED_DRAG_TYPE } from "@web/dock-drag.ts";
import { type Area, type DockArea, type PaneId, areaOf, canMain, defaultArea, isAddonPane, loadLayout, movePane, paneLabel, resetLayout, saveLayout } from "@web/layout.ts";
import { type Drag, type DropCtx, type MainDrop, dockDrop, mainDrop } from "@web/pane-drop.ts";
import { isItem, isPaneRef, kindOf } from "@web/pane-ref.ts";
import { displayTitle } from "@web/sessions.ts";
import type { DropZone, SplitRefusal } from "@web/split.ts";
import { tabState } from "@web/store.ts";
import { TAB_DRAG_TYPE } from "@web/tab-status.ts";
import { flushDrafts } from "@web/use-draft.ts";
import { canSplit, dockedHere as dockedOf, placeRefused } from "@web/workspace-layout.ts";
import { type DockedCommand, type DockedSession, type DropAt, areaDrop, droppedPane, isPaneDrag } from "@/chrome/dock-area.ts";
import { isFileTarget, type OpenViewer } from "@web/viewer.ts";
import { t } from "@/lib/runes/i18n.svelte";
import { raf, watch } from "./runes.svelte.ts";
import type { App, DocksSlice } from "./app-types.ts";

export function createDocks(app: App): DocksSlice {
  let drag = $state.raw<PaneId>();
  let dropAt = $state.raw<DropAt>();
  // GH-402: a strip tab or a docked session tab being dragged (never set together with `drag`), and whether the tab strip is the drop target.
  // The source can unmount mid-drag (no dragend): a drop or dragend anywhere ends the drag.
  let stripDrag = $state.raw<Drag>();
  let stripOver = $state(false);
  let sideEl = $state<HTMLElement | null>(null);
  let bottomEl = $state<HTMLElement | null>(null);
  let dockedVisible = $state.raw<string[]>([]);
  const pn = () => app.panels;

  $effect(() => {
    const end = () => ((drag = undefined), (dropAt = undefined), (stripDrag = undefined), (stripOver = false));
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => (window.removeEventListener("dragend", end), window.removeEventListener("drop", end));
  });

  /** GH-401: the sessions docked in `a`, in strip order (none below lg). */
  const dockedHere = (a: DockArea) => dockedOf(app.ws.lay, a);
  /** The docked session an area shows: its selected one, else the first while the area has no selectable pane. */
  const dockSelOf = (a: DockArea) => {
    const l = dockedHere(a);
    const sel = app.ws.dockSel[a];
    return sel && l.includes(sel) ? sel : pn().selectable(a).length === 0 ? l[0] : undefined;
  };
  // GH-401: the docked sessions that show are on screen too: seen, with their Aside overlays and notifications.
  const dockedShownKey = $derived([pn().sideShown && dockSelOf("side"), pn().bottomShown && dockSelOf("bottom")].filter(Boolean).join());
  watch(
    () => dockedShownKey,
    () => void (dockedVisible = dockedShownKey ? dockedShownKey.split(",") : []),
  );

  const NO_MAIN_TAB = (p: PaneId) => t(`app.main.noMainTab.${p}` as "app.main.noMainTab.files");
  const kindToast = (p: PaneId) => (n: number) => t("app.main.closedPaneTabs", { count: n, pane: paneLabel(p) });

  /** Back to a dock: the pane's main tabs close, one toast with Undo (the layout comes back first). */
  const leaveMain = (p: PaneId) => {
    if (areaOf(loadLayout(), p) !== "main") return;
    const prev = loadLayout();
    app.tabs.closeSeveral(
      app.ws.store.get().tabs.filter((tab) => kindOf(tab) === p),
      kindToast(p),
      () => saveLayout(prev),
    );
  };

  // A moved pane's DOM moves with it: focus its tab in the new area once rendered, once (the menu that moved it returns no focus).
  let focusTab: PaneId | undefined;
  const focusMoved = () =>
    void tick().then(() => {
      const p = focusTab;
      if (!p) return;
      focusTab = undefined;
      document.querySelector<HTMLElement>(`[data-pane-tab="${p}"]`)?.focus();
    });

  /** Moves `p` to `to`. Into the main area it returns the tab it opened (undefined: none could open, a toast says why). `focus` false: the caller focuses the tab's content. */
  const move = (p: PaneId, to: Area, before?: PaneId, focus = true): string | undefined => {
    const layout = pn().layout;
    if (to === "main") {
      // The main area: a tab of the current session (Changes never lives there).
      if (!canMain(p)) return;
      // Read before the layout changes (React read its render's values): the move itself unmounts the dock terminal.
      const carry = p === "terminal" && app.term.termMounted && pn().panelCwd === app.ws.cwdOfOwner(pn().paneOwner!) ? pn().panelCwd : undefined;
      saveLayout(movePane(layout, p, "main"));
      const ref = app.paneTab.mainTab(p);
      if (!ref) {
        app.ws.focusShownPrompt();
        app.ui.setToast(isAddonPane(p) ? t("app.main.openSessionToShow", { pane: paneLabel(p) }) : NO_MAIN_TAB(p));
        return;
      }
      // Carry: the dock terminal's xterm moves into the tab (no remount) when it is mounted for the tab's own folder; the instance is quiet: no termLoud.
      if (p === "terminal") app.term.termCarry = carry;
      return app.paneTab.openPaneTab(ref, focus);
    }
    if (to === "popup") {
      // The kind's home becomes the Popup window: the window opens at once, inside the user's click (a later open is the same call). Back in a dock: Return.
      const was = pn().homeOf(p);
      const back = was === "side" || was === "bottom" ? was : defaultArea(p);
      leaveMain(p);
      saveLayout(movePane(loadLayout(), p, "popup"));
      app.popups.openKind(p, back);
      return;
    }
    leaveMain(p);
    const n = movePane(layout, p, to, before);
    if (n !== layout) saveLayout(n);
    // A Terminal pane moved on purpose shows (its empty tab bar with +) even where the folder has no shells.
    if (p === "terminal" && pn().panelCwd) app.term.wantTerminal(pn().panelCwd!);
    // Only a move out of the bottom panel needs the session view and side panel back; a reorder inside it keeps the maximize.
    if (to !== "bottom") pn().bottomMax = false;
    pn().openArea(to);
    pn().setPane(p);
    focusTab = p;
    app.term.moving = true;
    focusMoved();
  };

  const focusDockedPrompt = (id: string) =>
    raf(() => {
      const el = document.querySelector<HTMLElement>(`[data-docked-session="${id}"] textarea[data-prompt]`);
      if (el?.offsetParent) return void el.focus();
      return false;
    }, 60);

  /** Docks session `id` (the strip tab menu, the palette, the other dock): the main area shows its strip neighbour, a split holding it ends. */
  function dockSession(id: string, area: DockArea) {
    if (!app.ws.lg || !app.ws.store.get().tabs.includes(id)) return;
    flushDrafts();
    const before = app.ws.store.get().active;
    app.ws.store.dispatch({ type: "dock", id, area });
    app.ws.afterOpen(before);
    focusDockedPrompt(id);
  }
  /** Back in the main area: a normal strip tab, shown. */
  function undockSession(id: string) {
    flushDrafts();
    app.send.dockInsert = without(app.send.dockInsert, id);
    ctls.delete(id);
    app.ws.openUi(id);
    app.ws.store.dispatch({ type: "undock", id });
    app.ws.focusShownPrompt(id);
  }
  const dockedProps = (a: DockArea) => ({
    sessions: dockedHere(a).map((id): DockedSession => {
      const item = app.conn.list.find((l) => l.id === id);
      return { id, title: displayTitle(item?.title || app.conn.titles[id] || "Untitled"), cwd: app.ws.sessionOf(id)?.cwd, state: tabState(app.conn.views[id]) ?? app.ws.sessionOf(id)?.state, unread: app.tabs.unread.has(id) } as DockedSession;
    }),
    activeSession: dockSelOf(a),
    onSelectSession: (id: string) => (app.ws.store.dispatch({ type: "pickDocked", area: a, id }), focusDockedPrompt(id)),
    onSessionCommand: (id: string, c: DockedCommand) => void (c === "close" ? app.ws.close(id) : c === "main" ? undockSession(id) : c === "popup" ? app.popups.open(id, a) : dockSession(id, c === "moveSide" ? "side" : "bottom")),
  });

  /** GH-503: the contexts of a docked session's pane, stable per id. They act for the docked session, not the shown one. */
  const ctls = new Map<string, { viewer: OpenViewer; plan: () => void; link: (path: string, line?: number) => void; quote: (q: string) => void }>();
  const dockCtl = (id: string) => {
    let c = ctls.get(id);
    if (!c) {
      const here = () => ({ id, cwd: app.ws.cwdOfOwner(id) });
      c = {
        viewer: (target, opener) => {
          const o = here();
          const from = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
          if (!o.cwd) return;
          if (isFileTarget(target)) pn().expandFile(target.path, target.line, from, { id, cwd: o.cwd });
          else pn().viewer = { target, sessionId: id, cwd: o.cwd, opener: from };
        },
        plan: () => pn().showPlan(id),
        link: (path, line) => {
          const o = here();
          if (o.cwd) pn().openFileLink(path, line, { id, cwd: o.cwd });
        },
        quote: (q) => (app.send.dockInsert = { ...app.send.dockInsert, [id]: q }),
      };
      ctls.set(id, c);
    }
    return c;
  };

  /** Reset layout: Plan, Files and Git graph return to their docks, their tabs close (Undo brings the layout and the tabs back). */
  const resetPanes = () => {
    const prev = loadLayout();
    // File tabs have no kind home: Reset layout keeps them (GH-399).
    const refs = app.ws.store.get().tabs.filter((tab) => isPaneRef(tab) && !isItem(tab));
    // GH-401: docked sessions return to the strip; Undo docks them again.
    const { prevDocked } = app.ws.store.dispatch({ type: "undockAll" });
    const hadDocked = Object.keys(prevDocked!).some((id) => app.ws.store.get().tabs.includes(id));
    resetLayout();
    pn().resetPaneTabs();
    const kinds = new Set(refs.map((r) => kindOf(r) as PaneId));
    const undoAll = () => (saveLayout(prev), app.ws.store.dispatch({ type: "setDocked", docked: prevDocked! }));
    if (refs.length) app.tabs.closeSeveral(refs, kinds.size === 1 ? kindToast([...kinds][0]!) : (n) => t("app.main.closedPaneTabsMixed", { count: n }), undoAll);
    else if (hadDocked) app.ui.setToast({ message: t("app.main.dockedBack"), action: { label: t("app.main.undo"), onClick: () => app.ws.store.dispatch({ type: "setDocked", docked: prevDocked! }) } });
  };

  const dropCtx = (): DropCtx => ({ layout: pn().layout, docked: app.ws.docked, canOpen: (p) => !!app.paneTab.mainTab(p) });
  /** What the pointer's drag is, when it is not a strip tab (those keep the tabs' own rules). */
  const dragged = $derived<Drag | undefined>(drag ? { pane: drag } : stripDrag);
  /** A strip tab or docked session tab can be dropped on dock area `a`. */
  const stripOk = (a: DockArea) => !!stripDrag && !!dockDrop(stripDrag, a, dropCtx());
  const dragging = (a: DockArea) => !!drag || stripOk(a);
  const takes = (a: DockArea) => (e: { dataTransfer: DataTransfer | null }) => stripOk(a) && !!(e.dataTransfer?.types.includes(TAB_DRAG_TYPE) || e.dataTransfer?.types.includes(DOCKED_DRAG_TYPE));
  const dropTab = (a: DockArea, before?: PaneId) => {
    const d = stripDrag;
    stripDrag = undefined;
    dropAt = undefined;
    const r = d && dockDrop(d, a, dropCtx(), before);
    if (!r) return;
    if (r.do === "movePane") move(r.p, a, r.before);
    else if (r.do === "toFiles") app.paneTab.moveToFiles(r.ref);
    else if (r.do === "toArtifacts") app.paneTab.moveToArtifacts(r.ref);
    else dockSession(r.id, a);
  };
  // "before": only a pane move honours the tab it is dropped on; everything else lands in the area.
  const tabDrop = (a: DockArea) => ({
    accepts: (e: { dataTransfer: DataTransfer | null }) => takes(a)(e) && (dockDrop(stripDrag!, a, dropCtx())?.do === "movePane" ? ("before" as const) : true),
    onDropTab: (_e: unknown, before?: PaneId) => dropTab(a, before),
    onDragDocked: (id?: string) => void (stripDrag = id ? { docked: id } : undefined),
  });

  /** Executes a drop on the tab strip or the session area: only existing commands (Move to main area, Split right / down, Show in split). */
  function runMain(r: MainDrop | undefined) {
    if (!r || "refused" in r) return;
    const shownSplit = (o?: number) => o !== undefined && !!app.ws.store.get().split && app.split.splitOn;
    if (r.do === "move" || r.do === "moveSplit") {
      // The split's content takes the focus, not the strip tab `move` would focus.
      const inSplit = r.do === "moveSplit" || shownSplit(r.over);
      const ref = move(r.p, "main", undefined, !inSplit);
      if (!ref || !inSplit) return;
      if (r.do === "moveSplit") app.split.splitTab(ref, r.dir, r.before);
      else app.split.showInSplit(ref, r.over!);
      return;
    }
    undockSession(r.id);
    if (r.do === "undockSplit") app.split.splitTab(r.id, r.dir, r.before);
    else if (shownSplit(r.over)) app.split.showInSplit(r.id, r.over!);
  }
  /** Why a dock or docked tab dropped on the session area does nothing (the overlay says it): Changes, Git graph at an edge, or a split left without a session. */
  function mainRefusal(d: Drag, zone: DropZone, over: number): SplitRefusal | undefined {
    const r = mainDrop(d, zone, dropCtx(), over);
    if (!r) return undefined;
    if ("refused" in r) return r.refused;
    const ref = r.do === "move" || r.do === "moveSplit" ? app.paneTab.mainTab(r.p) : undefined;
    if (!ref) return undefined;
    const ws = app.ws.store.get();
    if (r.do === "moveSplit") return canSplit(ws, ref, r.dir, r.before, true) ? undefined : "session";
    return r.do === "move" && r.over !== undefined && ws.split && app.split.splitOn && placeRefused(ws.split, ref, r.over) ? "session" : undefined;
  }
  /** The tab strip takes dock tabs and docked session tabs that mean "main area". */
  const stripDropOf = () => (dragged && !("tab" in dragged) ? mainDrop(dragged, "strip", dropCtx()) : undefined);

  /** Drop on an area (header or body): append at its end. */
  const dropHandlers = (a: DockArea) => ({
    over: (e: globalThis.DragEvent) => {
      if (!isPaneDrag(e) && !takes(a)(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "move";
      if (dropAt?.area !== a || dropAt.before) dropAt = { area: a };
    },
    leave: (e: globalThis.DragEvent) => void (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null) && (dropAt = undefined)),
    drop: (e: globalThis.DragEvent) => {
      const p = droppedPane(e);
      if (!p) return void (takes(a)(e) ? (e.preventDefault(), dropTab(a)) : undefined);
      e.preventDefault();
      drag = undefined;
      dropAt = undefined;
      move(p, a);
    },
  });
  /** While dragging every area is outlined; the one under the pointer is filled. */
  const dropCls = (a: DockArea) => (dragging(a) ? (dropAt?.area === a && !dropAt.before ? "outline-2 outline-primary -outline-offset-2 bg-primary/5" : "outline-1 outline-dashed outline-primary/40 -outline-offset-2") : "");
  const dropPane = (a: DockArea) => (p: PaneId) => ((drag = undefined), (dropAt = undefined), void move(p, a));
  // The two docks take drops of panes and tabs (React `useAreaDrop`): native listeners on the section, read at each event.
  $effect(() => {
    const el = sideEl;
    if (el) return areaDrop(() => dropHandlers("side"))(el);
  });
  $effect(() => {
    const el = bottomEl;
    if (el) return areaDrop(() => dropHandlers("bottom"))(el);
  });

  return {
    get drag() {
      return drag;
    },
    set drag(v) {
      drag = v;
    },
    get dropAt() {
      return dropAt;
    },
    set dropAt(v) {
      dropAt = v;
    },
    get stripDrag() {
      return stripDrag;
    },
    set stripDrag(v) {
      stripDrag = v;
    },
    get stripOver() {
      return stripOver;
    },
    set stripOver(v) {
      stripOver = v;
    },
    get sideEl() {
      return sideEl;
    },
    set sideEl(v) {
      sideEl = v;
    },
    get bottomEl() {
      return bottomEl;
    },
    set bottomEl(v) {
      bottomEl = v;
    },
    move,
    leaveMain,
    resetPanes,
    dockSession,
    undockSession,
    dockedHere,
    dockSelOf,
    get dockedVisible() {
      return dockedVisible;
    },
    dockedProps,
    dockCtl,
    forgetCtl: (id) => void ctls.delete(id),
    get dropCtx() {
      return dropCtx();
    },
    get dragged() {
      return dragged;
    },
    dragging,
    takes,
    dropTab,
    tabDrop,
    runMain,
    mainRefusal,
    stripDropOf,
    dropCls,
    dropPane,
  };
}
