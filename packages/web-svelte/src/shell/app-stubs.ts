// Slices of the shell not built yet (docs: development-docs/GH-1153/shell-design.md 1.1): neutral values, so the slices that exist read them at once.
// Each later slice replaces its `stubX` with the real factory and deletes it from here; S10 deletes this file.
// A member the stubs of earlier slices do not read is left out (undefined at run time); the slice that builds it adds the whole member list.
import { EMPTY_ADDONS } from "@web/addons.ts";
import { loadLayout } from "@web/layout.ts";
import { loadAutoClose } from "@web/tab-cleanup.ts";
import { loadTabCompact, loadTabGrouping } from "@web/tab-grouping.ts";
import { displayTitle } from "@web/sessions.ts";
import { engineOf, type SessionListItem } from "@claude-ui/protocol";
import { quickCompactGate, tabState } from "@web/store.ts";
import { titleLoading } from "@web/optimistic.ts";
import { workerState } from "@web/workers.ts";
import { NEW_TAB } from "@web/tabs.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, ActionsSlice, AddonsSlice, AlertsSlice, AsidesSlice, CacheSlice, CmdsSlice, DocksSlice, GuideSlice, PaneTabSlice, PanelsSlice, SplitSlice, TabsSlice, TermSlice } from "./app-types.ts";

const noop = () => {};
/** A slice with the members the earlier slices read; the rest is undefined until its slice is built. */
const neutral = <T>(o: Partial<T>) => o as T;

/** Tabs (S2): the strip shows the title, project and state of each tab; no groups, no unread marks, no close variants. */
export function stubTabs(app: App): TabsSlice {
  const tabLabel = (id: string) => app.ws.ownerTitle(id);
  return neutral<TabsSlice>({
    grouping: loadTabGrouping(),
    compact: loadTabCompact(),
    autoClose: loadAutoClose(),
    mergeOn: false,
    tabMerge: undefined,
    keysFinal: false,
    seen: {},
    unread: new Set<string>(),
    revealSeq: 0,
    groupOfTab: () => "",
    tabLabel,
    tabInfo(id) {
      if (id === NEW_TAB) return { title: t("app.main.newSession"), unread: false, titleLoading: !!app.send.optimistic[NEW_TAB]?.length };
      const s = app.ws.sessionOf(id);
      const item = app.conn.list.find((l) => l.id === id);
      const raw = item?.title || app.conn.titles[id] || "Untitled";
      return { title: displayTitle(raw), titleLoading: titleLoading(raw, app.send.prompted.has(id)), cwd: s?.cwd, group: "", engine: engineOf(s ?? {}), state: tabState(app.conn.views[id]) ?? s?.state, unread: false, archived: item?.archived, transcript: item?.transcript };
    },
    askDirtyFiles: (ids) => ids,
    closeFromList: (id) => void app.ws.close(id),
    reopen: undefined,
    togglePin: noop,
    revealTab: noop,
  });
}

/** Session actions, projects, worktrees, workers (S3): the sidebar rows read the live state; no dialogs. */
export function stubActions(app: App): ActionsSlice {
  const gateFor = (s: SessionListItem) => {
    const caps = app.conn.engines.find((e) => e.engine === engineOf(s))?.capabilities;
    return quickCompactGate(app.conn.views[s.id], s.state, !!caps?.quickCompactInPlace, !!caps?.quickCompactKeepsTasks);
  };
  const listState = (s: SessionListItem) => (s.coordinatorId ? workerState(s, app.conn.views[s.id]) : (tabState(app.conn.views[s.id]) ?? s.state));
  return neutral<ActionsSlice>({
    renaming: undefined,
    deleting: undefined,
    removing: undefined,
    removingAll: undefined,
    openingProject: false,
    worktreeJob: undefined,
    creatingWt: undefined,
    cleanup: undefined,
    projectSettings: undefined,
    sessionAction: () => noop,
    renamed: noop,
    removingPath: () => false,
    markRemoving: noop,
    openProject: async () => {},
    newWorktree: async () => {},
    askRemoveWorktree: async () => {},
    warmWorktree: noop,
    runWorkers: async () => {},
    archiveIdle: async () => {},
    removeProject: async () => {},
    listState,
    rowStateOf: listState,
    rowLoadingOf: (s) => titleLoading(s.title, app.send.prompted.has(s.id)),
    rowGateOf: gateFor,
  });
}

/** Panels (S4): no side or bottom panel. */
export function stubPanels(_app: App): PanelsSlice {
  const editors = neutral<PanelsSlice["editors"]>({ forget: noop, discard: noop, get: () => ({ tabs: {} }) as ReturnType<PanelsSlice["editors"]["get"]> });
  return neutral<PanelsSlice>({
    layout: loadLayout(),
    paneHist: {},
    panel: false,
    fileTree: false,
    bottomOpen: false,
    bottomMax: false,
    panelWidth: 480,
    terminalHeight: 280,
    panelTarget: undefined,
    panelHost: false,
    sideShown: false,
    bottomShown: false,
    sideEmpty: true,
    changeCount: 0,
    openFiles: [],
    editors,
    viewer: undefined,
    fileDialog: undefined,
    openExternal: undefined,
    reveal: noop,
    showSession: noop,
    openArea: noop,
    showPlan: noop,
    showArtifacts: noop,
    openFileLink: noop,
    openViewer: noop,
    inSight: () => false,
    shows: () => false,
    setPane: noop,
    selectPane: noop,
    switchPane: noop,
  });
}

/** Pane tabs in the main area (S5). */
export function stubPaneTab(_app: App): PaneTabSlice {
  return neutral<PaneTabSlice>({ artTitles: {}, fileFocus: undefined, openArtifactTab: () => "", openByPath: async () => {} });
}

/** Terminal (S5). */
export function stubTerm(_app: App): TermSlice {
  return neutral<TermSlice>({ terminalTick: 0, runInTerminal: noop, openLogin: noop, toggleTerminal: noop, newTerminal: noop, loudTerminal: noop });
}

/** Docks and drag and drop (S6). */
export function stubDocks(_app: App): DocksSlice {
  return neutral<DocksSlice>({ drag: undefined, dropAt: undefined, stripDrag: undefined, stripOver: false, sideEl: null, bottomEl: null, dockedVisible: [], dockedHere: () => [], dockCtl: () => ({ viewer: noop, plan: noop, link: noop, quote: noop }) });
}

/** Split view (S6): the active tab shows alone. */
export function stubSplit(app: App): SplitSlice {
  return neutral<SplitSlice>({
    areaEl: null,
    fits: () => true,
    splitFits: true,
    splitCramped: false,
    splitOn: false,
    splitShown: false,
    drawnRatio: 0.5,
    get visibleIds() {
      return app.ws.activeId ? [app.ws.activeId] : [];
    },
    onScreen: (id) => id === app.ws.activeId,
    inSplit: () => false,
    focusSplit: noop,
    splitTab: noop,
    showInSplit: noop,
    joinSplits: noop,
  });
}

/** Asides, discussions, quick compact, back marks (S7). */
export function stubAsides(_app: App): AsidesSlice {
  return neutral<AsidesSlice>({
    asides: [],
    asideFocused: undefined,
    switching: undefined,
    compactingIds: new Set<string>(),
    compactConfirm: undefined,
    revealBack: undefined,
    focusList: [],
    isQuickCompacting: () => false,
    compactGateFor: () => undefined,
    requestQuickCompact: async () => {},
    openAside: async () => {},
    startPointDraft: noop,
    openPoint: noop,
    showAside: noop,
  });
}

/** Notifications, Focus page, attention, push, keep awake, recommendations (S8). */
export function stubAlerts(_app: App): AlertsSlice {
  return neutral<AlertsSlice>({ focusSel: undefined, waitingN: 0, everWaiting: false, inApp: false, cards: [], cardItems: [], pushOn: false, rec: undefined, effect: noop, tabOpened: noop, offerKeepAwake: noop, offerPush: () => false, noteSlept: noop });
}

/** Commands, palette, shortcuts, quick open, find, config dialogs, plan meter (S9). */
export function stubCmds(_app: App): CmdsSlice {
  return neutral<CmdsSlice>({ palette: undefined, quickOpen: false, findOpen: false, shortcutsOpen: false, settingsOpen: false, canQuickOpen: false, noteStatus: noop, openDialog: noop, openShells: noop, openSettingsGroup: noop, showQuickOpen: noop, hideQuickOpen: noop });
}

/** Addons (S10). */
export function stubAddons(_app: App): AddonsSlice {
  return neutral<AddonsSlice>({ addons: EMPTY_ADDONS, addonsReady: false, addonsRev: 0, addonStatus: {}, previewHash: false, leavePreview: noop });
}

/** Guided tour (S10). */
export function stubGuide(_app: App): GuideSlice {
  return neutral<GuideSlice>({ guideRun: undefined, decide: noop });
}

/** View cache (S10): no cache, the page starts as without one. */
export function stubCache(_app: App): CacheSlice {
  return neutral<CacheSlice>({ enabled: false, hydrate: async () => undefined, applyHydrated: noop, readCached: undefined, onHello: () => false, remove: noop, markList: noop, destroy: noop });
}
