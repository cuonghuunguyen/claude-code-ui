// Slices of the shell not built yet (docs: development-docs/GH-1153/shell-design.md 1.1): neutral values, so the slices that exist read them at once.
// Each later slice replaces its `stubX` with the real factory and deletes it from here; S10 deletes this file.
// A member the stubs of earlier slices do not read is left out (undefined at run time); the slice that builds it adds the whole member list.
import { EMPTY_ADDONS, type AddonApi } from "@web/addons.ts";
import { loadDraft, saveDraft } from "@web/drafts.ts";
import { announceDraft } from "@web/use-draft.ts";
import type { App, AddonsSlice, AlertsSlice, AsidesSlice, CacheSlice, CmdsSlice, DocksSlice, GuideSlice, PaneTabSlice, SplitSlice, TermSlice } from "./app-types.ts";

const noop = () => {};
/** A slice with the members the earlier slices read; the rest is undefined until its slice is built. */
const neutral = <T>(o: Partial<T>) => o as T;

/** Pane tabs in the main area (S5). */
export function stubPaneTab(_app: App): PaneTabSlice {
  return neutral<PaneTabSlice>({ artTitles: {}, fileFocus: undefined, openArtifactTab: () => "", openPaneTab: () => "", openFileTab: noop, focusFileTab: noop, goToRequest: noop, showKind: noop, mainTab: () => undefined, openByPath: async () => {}, focusTabOf: noop, moveToFiles: noop, moveToArtifacts: noop, revealInFiles: noop });
}

/** Terminal (S5). */
export function stubTerm(_app: App): TermSlice {
  return neutral<TermSlice>({ terminalTick: 0, termFocusReq: 0, askTerminal: noop, showTerminal: noop, runInTerminal: noop, openLogin: noop, toggleTerminal: noop, newTerminal: noop, loudTerminal: noop });
}

/** Docks and drag and drop (S6). */
export function stubDocks(_app: App): DocksSlice {
  return neutral<DocksSlice>({ drag: undefined, dropAt: undefined, stripDrag: undefined, stripOver: false, sideEl: null, bottomEl: null, dockedVisible: [], dockedHere: () => [], dockSelOf: () => undefined, resetPanes: noop, dropCls: () => "", dragging: () => false, takes: () => () => false, dropTab: noop, dropPane: () => noop, dockedProps: () => ({ sessions: [], activeSession: undefined, onSelectSession: noop, onSessionCommand: noop }), tabDrop: () => ({ accepts: () => false, onDropTab: noop, onDragDocked: noop }), move: () => undefined, dockSession: noop, dockCtl: () => ({ viewer: noop, plan: noop, link: noop, quote: noop }) });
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
  return neutral<CmdsSlice>({ palette: undefined, quickOpen: false, quickOpenQuery: "", quickOpenOwner: undefined, showFind: noop, findOpen: false, shortcutsOpen: false, settingsOpen: false, canQuickOpen: false, noteStatus: noop, openDialog: noop, openShells: noop, openSettingsGroup: noop, showQuickOpen: noop, hideQuickOpen: noop });
}

/** Addons (S10). */
export function stubAddons(app: App): AddonsSlice {
  // Only `insert` (the Changes panel's "Resolve with Claude") is real until S10: the owner session's prompt box when it shows, else its saved draft.
  const addonApi: AddonApi = {
    insert: (sid, text) => {
      if (app.ws.shown?.id === sid && !app.ws.paneRef) return void (app.send.insert = text);
      saveDraft(sid, loadDraft(sid) + text);
      announceDraft(sid);
    },
    status: noop,
    toast: noop,
    refused: noop,
    log: noop,
  };
  return neutral<AddonsSlice>({ addons: EMPTY_ADDONS, addonsReady: false, addonsRev: 0, addonStatus: {}, addonApi, previewHash: false, leavePreview: noop });
}

/** Guided tour (S10). */
export function stubGuide(_app: App): GuideSlice {
  return neutral<GuideSlice>({ guideRun: undefined, decide: noop });
}

/** View cache (S10): no cache, the page starts as without one. */
export function stubCache(_app: App): CacheSlice {
  return neutral<CacheSlice>({ enabled: false, hydrate: async () => undefined, applyHydrated: noop, readCached: undefined, onHello: () => false, remove: noop, markList: noop, destroy: noop });
}
