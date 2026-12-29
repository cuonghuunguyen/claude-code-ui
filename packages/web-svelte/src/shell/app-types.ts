// The shell state, split in slices (docs: development-docs/GH-1153/shell-design.md). Every slice is built by app-<slice>.svelte.ts.
import type { ArtifactPreviewResult, Engine, EngineCapabilities, GitRepo, ListResult, ModelInfo, PermissionMode, PlanUsage, CodexAccountResult, RecentProject, SearchHit, SessionInfo, SessionListItem, SessionState, SlashCommand, UpdateCheckResult, Worktree, WorktreeStatusResult } from "@claude-ui/protocol";
import type { connect, ConnectionStatus, Request } from "@web/client.ts";
import type { createSessionFollow, Effect } from "@web/session-follow.ts";
import type { createWorkspaceLayout, WorkspaceState } from "@web/workspace-layout.ts";
import type { QuickCompactGate, SessionView, TimelineItem } from "@web/store.ts";
import type { Pending } from "@web/optimistic.ts";
import type { DraftPick, FirstMessage, StartOptions } from "@web/new-session.ts";
import type { SettingsView } from "@web/settings-projection.ts";
import type { ModelSource, createModelCatalogue } from "@web/model-catalogue.ts";
import type { MergeContext } from "@web/sessions.ts";
import type { TabGrouping } from "@web/tab-grouping.ts";
import type { AutoClose, CleanupRule, TabFacts, cleanupMenu } from "@web/tab-cleanup.ts";
import type { Seen } from "@web/unread.ts";
import type { TabCommand } from "@web/tab-menu.ts";
import type { CleanupScope } from "@web/cleanup.ts";
import type { Area, DockArea, PaneId, Layout } from "@web/layout.ts";
import type { parseRef } from "@web/pane-ref.ts";
import type { Drag, DropCtx, MainDrop } from "@web/pane-drop.ts";
import type { Split, SplitDir, SplitRefusal, DropZone } from "@web/split.ts";
import type { DropState } from "@web/split-drop.ts";
import type { OpenViewer, ViewerState } from "@web/viewer.ts";
import type { OpenExternal } from "@web/open-external-menu.ts";
import type { AsideState, PointDraft, Rect } from "@web/aside.ts";
import type { AddonApi, AddonsState, AddonCommandRun } from "@web/addons.ts";
import type { ThemePref } from "@web/theme.ts";
import type { UpdateInfo } from "@web/update.ts";
import type { RepoList } from "@web/repo-choice.ts";
import type { Readable } from "@web/open-path.ts";
import type { UploadOwner } from "@web/upload-owner.ts";
import type { EditorStore } from "@web/editor-store.ts";
import type { ChapterId, GuideHost } from "@web/guide.ts";
import type { Card } from "@web/notify.ts";
import type { Phase } from "@web/lifecycle.ts";
import type { AgentLinks } from "@web/workers.ts";
import type { sideLookup } from "@web/side-info.ts";
import type { CardItem } from "@/chrome/notifications.types.ts";
import type { DockedCommand, DockedSession, DropAt } from "@/chrome/dock-area.ts";
import type { TabInfo } from "@/chrome/tabs-bar.ts";
import type { ModelFooterProps } from "@/composer/toolbar.types.ts";
import type { PlanAccounts, PlanProject } from "@/composer/plan-meter.types.ts";
import type { CloneProgress, ProjectMode } from "@/git/open-project.types.ts";
import type { PermissionAnswer } from "@web/permission-logic.ts";
import type { Pane } from "./pane-tabs.svelte";

export type Client = ReturnType<typeof connect>;
export type Follows = ReturnType<typeof createSessionFollow>;
export type WorkspaceStore = ReturnType<typeof createWorkspaceLayout>;
export type PanelTarget = { key: string; cwd: string; sessionId?: string };
export type Owner = { id: string; cwd: string };
export type ToastAction = { label: string; onClick: () => void };
export type ToastState = { key: number; message: string; action?: ToastAction };
export type ToastInput = string | { message: string; action: ToastAction } | undefined;
export type ConfigureMsg = Extract<Request, { type: "session.setModel" | "session.setPermissionMode" | "session.setEffort" | "session.setAgent" }>;
export type DialogOf<T> = (T & { open: boolean }) | undefined;

export interface UiSlice { // S1, app-ui.svelte.ts: 527-545, 570, 576-586, 656, 1557-1563, 2987, 3036
  readonly toast: ToastState | undefined; readonly toastKey: number;
  setToast(t: ToastInput): void; closeToast(): void;
  drawer: boolean; sidebar: boolean; sidebarWidth: number;           // sidebarWidth setter persists (580-586)
  theme: ThemePref;                                                   // effect 1799 applyTheme
  readonly focused: boolean;                                          // pageFocused()
  copyText(text: string | undefined, what: string): void;
  wide(px: number): boolean;
}

export interface ConnSlice { // S1, app-connection.svelte.ts
  readonly client: Client | undefined;                                // $state.raw, set by start()
  readonly status: ConnectionStatus; readonly connected: boolean;
  error: string | undefined;
  readonly follows: Follows;
  readonly views: Record<string, SessionView>; readonly olderLoading: Record<string, boolean>; readonly synced: boolean; readonly syncing: Record<string, boolean>;
  infos: Record<string, SessionInfo>; titles: Record<string, string>; failedTabs: ReadonlySet<string>;
  list: SessionListItem[]; readonly listLoaded: boolean; readonly listCached: boolean; readonly listShown: boolean;
  projects: string[]; readonly recentProjects: RecentProject[]; readonly assistantCwd: string | undefined;
  readonly sides: ListResult["sides"]; readonly docker: ListResult["docker"]; readonly ssh: ListResult["ssh"];
  readonly cwdSides: Record<string, string>; readonly origins: Record<string, string>; readonly worktrees: Record<string, Worktree[]>;
  readonly engines: NonNullable<ListResult["engines"]>; readonly sideEngines: NonNullable<ListResult["sideEngines"]>; readonly newModes: PermissionMode[];
  settingsView: SettingsView | undefined;
  readonly lastEngine: Engine; readonly sessionsMode: PermissionMode | undefined; readonly workerNotices: boolean; readonly ignoreSubmodules: boolean;
  readonly computerAwake: SettingsView["computerAwake"]; readonly chromeOn: boolean | undefined; readonly visualizeOn: boolean;
  readonly claudeAccount: string; readonly claudeAccounts: NonNullable<SettingsView["claudeAccounts"]>; readonly claudeEnvToken: boolean; readonly appEditors: SettingsView["appEditors"];
  readonly settingsChanged: number; readonly configChanged: Record<string, number>; reloadFailed: Set<string>; reposSeq: number;
  readonly plan: PlanUsage | null; readonly accountUsage: Record<string, PlanUsage | null>; /** By `<Side id>|<Engine>`. */ readonly engineUsage: Record<string, PlanUsage | null>; /** By Side id. */ readonly codexAccounts: Record<string, CodexAccountResult>;
  update: UpdateInfo | undefined; readonly updateShown: number; stale: string | undefined; dismissStale(): void;
  readonly sideOf: ReturnType<typeof sideLookup>; readonly sideState: { of: (cwd: string) => NonNullable<ListResult["sides"]>[number] | undefined; act: (side: string, setup?: "needed" | "updateRemote") => void };
  sideArg(cwd: string): { side?: string };
  readonly catalogue: ReturnType<typeof createModelCatalogue>;
  sourceOf(engine: Engine, cwd?: string): ModelSource; modelsOf(engine: Engine, cwd?: string): ModelInfo[];
  modelFooterOf(engine: Engine, cwd?: string): ModelFooterProps | undefined;
  modelFooterProps(engine: Engine, cwd?: string): { modelsError?: string; onModelsRetry?: () => void; onModelsConnect?: () => void };
  enginesOf(cwd?: string): NonNullable<ListResult["engines"]>; engineOff(id: string): boolean; readonly models: ModelInfo[];
  request<T = unknown>(m: Request, o?: { timeoutMs?: number }): Promise<T>; // client!.request
  refreshList(): Promise<void>;
  applyList(reply: ListResult, sessions: ListResult["sessions"], gen?: number): void;            // used by cache (S10)
  setListCursor(rows: ListResult["sessions"] | undefined, version: string | undefined, full?: ListResult): void; // cache
  readonly listFull: ListResult | undefined;
  forget(sessionId: string, deleted?: boolean): void;
  perform(effects: Effect[]): void;            // 2723-2731: clearMoved and refresh here, notify/offerPush/offerContextBreakdown → app.alerts.effect
  checkUpdate(): Promise<UpdateCheckResult>;   // 2092-2101
  visualizeRead(path: string, cwd: string): Promise<string>; fileImage(path: string, cwd: string, sessionId?: string): Promise<string>;
  linksOf(id: string): AgentLinks;             // 2234-2239
  globalKey(): string;                         // accountScopeOf of the global account (3429)
  start(): () => void;                         // 1620-1636 + connectApp 1648-1740; called in app-root $effect
}

export interface WsSlice { // S1, app-workspace.svelte.ts
  readonly store: WorkspaceStore; readonly lay: WorkspaceState; readonly lg: boolean;
  readonly tabs: string[]; readonly pinned: string[]; readonly pinnedSet: ReadonlySet<string>; readonly activeId: string | undefined;
  readonly run: WorkspaceState["run"]; readonly split: Split | undefined; readonly docked: WorkspaceState["docked"]; readonly dockSel: WorkspaceState["dockSel"];
  readonly dockRun: WorkspaceState["dockRun"]; readonly tabKeys: Record<string, string>; readonly heirOf: Record<string, string>; readonly closedTabs: WorkspaceState["closed"];
  readonly strip: string[]; readonly openTabIds: ReadonlySet<string>;
  readonly paneRef: ReturnType<typeof parseRef>; readonly currentId: string | undefined; readonly phase: Phase; readonly justFinished: boolean;
  readonly active: SessionInfo | undefined; readonly view: SessionView | undefined; readonly shown: SessionInfo | undefined;
  readonly hosted: SessionInfo | undefined; readonly loadingMain: boolean; readonly mainShown: boolean; readonly heirViews: Record<string, SessionView | undefined>;
  scrollKeys: Record<string, number>; bumpScroll(id: string): void;
  refocus: string | undefined;
  open(id: string | undefined, keepHash?: boolean): void; openUi(id: string | undefined): void; afterOpen(before: string | undefined): void;
  close(id: string): boolean | void; closeTabs(gone: Set<string>): void;
  /** Tabs of left workspaces whose panes stay mounted. */
  readonly kept: string[]; keep(ids: string[]): void; unkeep(gone: (id: string) => boolean): void; follow(from: string, to: string): void; openRun(sessionId: string, id?: string): Promise<void>;
  sessionOf(id: string): SessionInfo | undefined; cwdOfOwner(o: string): string | undefined; ownerTitle(o: string): string; isCoordinator(id: string): boolean;
  viewOf(id: string): SessionView | undefined; loadingTab(id: string): boolean; existsTab(id: string): boolean;
  focusShownPrompt(id?: string): void;
}

export interface SendSlice { // S1, app-send.svelte.ts
  optimistic: Record<string, Pending[]>; readonly prompted: ReadonlySet<string>;
  /** Prompts sent while a session's /clear runs (1.5 note: 857), by the session they were typed in. */
  readonly clearQueue: Record<string, { key: string; text: string; images: string[] }[]>;
  sendPrompt(id: string, text: string, images: string[], cold?: "check" | "compact" | "send"): Promise<unknown>; queueRequest<T = unknown>(m: Request): Promise<T>;
  promptOf(s: SessionInfo, v: SessionView, pend: Pending[] | undefined): (text: string, images: string[], cold?: "compact" | "send") => Promise<unknown>; // 2438-2450
  flushClearQueue(from: string, to: string): void;
  /** false: refused. */ configure(msg: ConfigureMsg): Promise<boolean>; respond(requestId: string, answer: PermissionAnswer): Promise<void>;
  answer(requestId: string, answers: Record<string, string>, choices?: Record<string, string[]>): Promise<void>;
  createSession(cwd: string, opts: StartOptions, first: FirstMessage): Promise<void>; newSession(cwd?: string, added?: boolean): void;
  newPrompt: HTMLTextAreaElement | null;
  draftCwd: string | undefined; readonly sendCwd: string | undefined; pick: DraftPick; defaultMode: PermissionMode;
  readonly draftShown: boolean; readonly startable: string[]; readonly draftProject: string | undefined;
  /** The engines the new-session tab offers for its folder; empty until the first list. */
  readonly offeredEngines: Engine[];
  readonly draftEngine: Engine; readonly engineEntry: NonNullable<ListResult["engines"]>[number] | undefined; readonly draftModes: PermissionMode[];
  readonly draft: StartOptions; changeDraft(d: StartOptions): void; modesFor(engine: Engine, model: string, cwd?: string): PermissionMode[];
  readonly shownEngine: Engine | undefined; readonly shownCaps: EngineCapabilities; readonly shownCwd: string | undefined;
  readonly project: string | undefined; readonly projectSession: string | undefined;
  insert: string | undefined; dockInsert: Record<string, string>; rewindTo: string | undefined;
  revealHit: { sessionId: string; hit: SearchHit; query: string } | undefined; revealRun: { sessionId: string; callId: string } | undefined;
  upload(owner: () => UploadOwner, cwd?: string, rotate?: () => void): (file: File) => Promise<string>;
  readonly uploadDraft: (file: File) => Promise<string>;  // 4617
  search(cwd: string): (query: string) => Promise<string[]>;
  readonly signalOnly: boolean;
}

export interface TabsSlice { // S2, app-tabs.svelte.ts
  grouping: TabGrouping; compact: boolean; autoClose: AutoClose;   // setters persist (504-521)
  readonly mergeOn: boolean; readonly tabMerge: MergeContext | undefined; readonly keysFinal: boolean;
  readonly seen: Record<string, Seen>; readonly unread: ReadonlySet<string>; readonly used: Record<string, number>;
  revealSeq: number;
  groupOfTab(id: string): string; tabInfo(id: string): TabInfo; paneTitle(ref: string): string; tabLabel(id: string): string;
  closeFromList(id: string): void; closeUndo(): void; closeGroup(ids: string[], asked?: boolean): { id: string; at: number }[];
  closeSeveral(ids: string[], message?: (n: number, title: string | undefined) => string, onUndo?: () => void): void;
  requestCloseGroup(key: string, ids: string[]): void;
  closingGroup: { ids: string[]; name: string } | undefined; readonly lastClosingGroup: { ids: string[]; name: string };
  dirtyFileCount(ids: string[]): number; askDirtyFiles(ids: string[]): string[];
  tabFacts(): TabFacts[]; cleanUp(rule: CleanupRule, scope?: string[]): void; cleanupInfo(scope?: string[]): ReturnType<typeof cleanupMenu>;
  tabCommand(id: string, c: TabCommand): void; togglePin(id: string): void; revealTab(id: string): void;
  reopenClosed(): void; readonly reopen: ReturnType<typeof import("@web/workspace-layout.ts").reopenable>;
}

export interface ActionsSlice { // S3, app-actions.svelte.ts
  renaming: { id: string; in: "list" | "tab"; menu: boolean } | undefined; deleting: string | undefined;
  removing: string | undefined; removingAll: string[] | undefined;
  /** Continue on Side: the session whose dialog is open. */
  continuing: string | undefined;
  sessionAction(where: "list" | "tab"): (sessionId: string, a: string) => void; unwatch(assistantId: string, ids?: string[]): Promise<unknown>; renamed(sessionId: string, title: string | undefined): void;
  deleteSession(sessionId: string): void; removeProject(cwd: string, all?: string[]): Promise<void>;
  openingProject: false | ProjectMode; openProject(path: string, side?: string): Promise<void>;
  createProject(a: { parent: string; name: string; gitInit: boolean; side?: string }): Promise<void>;
  cloneRepo(a: { parent: string; url: string; name: string; id: string; side?: string }, onProgress: (p: CloneProgress) => void): Promise<void>;
  worktreeJob: { project: string; error?: string } | undefined; newWorktree(project: string): Promise<void>;
  creatingWt: string | undefined; openInWorktree(project: string, path: string): Promise<void>;
  removingWt: import("@web/app-shell.ts").RemovingWt | undefined; askRemoveWorktree(project: string, path: string): Promise<void>;
  removeWorktree(w: { project: string; path: string; branch?: string; status?: WorktreeStatusResult }): Promise<void>; warmWorktree(project: string, path: string): void;
  removingPath(path: string): boolean; markRemoving(path: string, on: boolean): void;
  removingWorker: { id: string; name: string; project?: string; path?: string; branch?: string; text?: string; status?: WorktreeStatusResult; others: number; loading: boolean; error?: string } | undefined;
  alsoWorktree: boolean; askRemoveWorker(id: string): Promise<void>; runWorkers(ids: string[], a: "close" | "remove"): Promise<void>;
  removingWorkers: { ids: string[]; names: string; title: string } | undefined; archiving: { ids: string[]; where: string; days: number } | undefined; archiveIdle(ids: string[]): Promise<void>;
  cleanup: CleanupScope | undefined; cleanupRequest<T>(m: Request): Promise<T>; labeling: string | undefined;
  projectSettings: { open: boolean; cwd: string; side?: string } | undefined;
  /** The dialogs keep their text while they close (the React `last*` refs). */
  readonly last: { readonly removing: string | undefined; readonly removingAll: string[] | undefined; readonly removingWt: import("@web/app-shell.ts").RemovingWt | undefined; readonly removingWorker: ActionsSlice["removingWorker"]; readonly removingWorkers: ActionsSlice["removingWorkers"]; readonly archiving: ActionsSlice["archiving"] };
  confirmRemoveProject(): void; takeRemovedRow(): { next?: string } | undefined;
  confirmRemoveWorktree(): void; cancelRemoveWorktree(): void; takeRemovedWt(): string | undefined; confirmRemoveWorker(): void;
  rowStateOf(s: SessionListItem): SessionState; rowLoadingOf(s: SessionListItem): boolean; rowGateOf(s: SessionListItem): QuickCompactGate | undefined; listState(s: SessionListItem): SessionState;
}

export interface PanelsSlice { // S4, app-panels.svelte.ts
  readonly layout: Layout; readonly addonPanes: PaneId[]; readonly hosts: Record<PaneId, HTMLDivElement>;
  paneHist: Record<string, Pane[]>; readonly pane: Pane; setPane(p: Pane): void; reveal(p: Pane): void; selectPane(p: Pane): void; switchPane(p: Pane): void;
  readonly narrowPanes: Pane[]; readonly narrowValue: Pane;            // 4474
  panel: boolean; fileTree: boolean; bottomOpen: boolean; bottomMax: boolean; panelWidth: number; terminalHeight: number;
  readonly panelTarget: PanelTarget | undefined; readonly panelHost: boolean; readonly paneOwner: string | undefined; paneOwnerOf(p: PaneId): string | undefined;
  readonly panelView: SessionView | undefined; readonly panelCwd: string | undefined; readonly panelPlan: ReturnType<typeof import("@web/viewer.ts").latestPlan>;
  readonly panelHasArtifacts: boolean; readonly changedPaths: string[]; readonly changeCount: number; listedChanges: { id: string; n: number } | undefined;
  readonly repos: GitRepo[] | null | undefined; readonly repoList: RepoList | undefined; readonly isGit: boolean; readonly treeStamp: string | undefined; readonly gitChecked: string | undefined;
  reloadRepos(): void; readonly graphCwd: string | undefined; resetPaneTabs(): void;
  areaPanes(a: DockArea): PaneId[]; selectable(a: DockArea): PaneId[]; activeOf(a: DockArea): PaneId | undefined;
  readonly sideShown: boolean; readonly bottomShown: boolean; readonly sideEmpty: boolean;
  /** The pane's home on this page (a Popup window home reads as the default dock below lg) and whether it is a dock area. */
  homeOf(p: PaneId): Area; inDock(p: PaneId): boolean;
  shows(p: PaneId): boolean; inSight(p: PaneId): boolean; openArea(a: DockArea, v?: boolean): void; showSession(): void;
  readonly editors: EditorStore; readonly editorTabs: ReturnType<EditorStore["get"]>["tabs"]; readonly openFiles: string[];
  openFile: { path: string; line?: number; focus?: boolean } | undefined;
  treeReveal: { path: string; seq: number; dir?: boolean } | undefined; changesReveal: { path: string; seq: number } | undefined;
  viewer: ViewerState | undefined; fileDialog: { opener: HTMLElement | null; owner?: Owner } | undefined;
  expandFile(path?: string, line?: number, opener?: HTMLElement | null, owner?: Owner): void;
  openFileLink(path: string, line?: number, owner?: Owner): void; readonly openViewer: OpenViewer; openInPanel(p: string, line?: number): void;
  openCommit(repo: GitRepo, hash: string): void; requestArtifacts(id: string): void; artifactLoad(owner: string): (partId: string) => Promise<ArtifactPreviewResult>;
  toggleFileTree(): void; showPlan(sid?: string): void; showArtifacts(sid?: string): void; readonly latest: ReturnType<typeof import("@web/viewer.ts").latestPlan>;
  readonly openExternal: OpenExternal | undefined;
}

export interface PaneTabSlice { // S5, app-pane-tab.svelte.ts
  fileFocus: { ref: string; seq: number } | undefined; artTitles: Record<string, string>;
  showFiles(owner?: string): void; openFileTab(path: string, owner?: string): void; openByPath(path: string): Promise<void>;
  focusFileTab(path: string): void; revealInFiles(ref: string, dir?: string): void; moveToFiles(ref: string): void; moveToArtifacts(ref: string): void;
  showKind(p: "files" | "graph", sid?: string): void; focusTabOf(ref: string): void; openPaneTab(ref: string, focus?: boolean): string; openArtifactTab(owner: string, partId: string): string;
  mainTab(p: PaneId): string | undefined; goToRequest(sid: string): void;
  pathDialog: { value: string; error?: string } | undefined; outsideAsk: { path: string; done: (ok: boolean) => void } | undefined; readonly lastOutsideAsk: { path: string } | undefined;
  folderAsk: string | undefined; readonly lastFolderAsk: string | undefined; submitPath(): void; ensureFile(path: string): Promise<Readable>;
}

export interface TermSlice { // S5, app-terminal.svelte.ts
  terminalTick: number; termFocusReq: number; loginAsk: boolean; runAsk: { command: string; n: number } | undefined;
  hasShells: Record<string, boolean>; termWanted: ReadonlySet<string>; spawnFor: string | undefined; readonly termAvail: boolean;
  readonly termHome: Area; readonly termDock: DockArea; readonly termMounted: boolean; readonly termTabs: string[]; readonly carryRef: string | undefined;
  termCarry: string | undefined; termSpawn: string | undefined; readonly termSeen: ReadonlySet<string>; readonly termLoud: string | undefined;
  readonly termReq: Record<string, { add: number; focus: number }>; moving: boolean; readonly termMoveShow: boolean;
  hostOf(ref: string): HTMLDivElement; wantTerminal(cwd: string): void; askTerminal(): void;
  focusTerminal(ref: string): void; loudTerminal(ref: string, o?: { spawn?: boolean; add?: boolean }): void; showTerminal(add?: boolean): void;
  openLogin(): void; runInTerminal(command: string): void; toggleTerminal(): void; newTerminal(): void;
}

export interface DocksSlice { // S6, app-docks.svelte.ts
  drag: PaneId | undefined; dropAt: DropAt | undefined; stripDrag: Drag | undefined; stripOver: boolean;
  sideEl: HTMLElement | null; bottomEl: HTMLElement | null;           // bound from App.svelte; areaDrop attached by an effect
  move(p: PaneId, to: Area, before?: PaneId, focus?: boolean): string | undefined; leaveMain(p: PaneId): void; resetPanes(): void;
  dockSession(id: string, area: DockArea): void; undockSession(id: string): void;
  dockedHere(a: DockArea): string[]; dockSelOf(a: DockArea): string | undefined; readonly dockedVisible: string[];
  dockedProps(a: DockArea): { sessions: DockedSession[]; activeSession: string | undefined; onSelectSession: (id: string) => void; onSessionCommand: (id: string, c: DockedCommand) => void };
  dockCtl(id: string): { viewer: OpenViewer; plan: () => void; link: (path: string, line?: number) => void; quote: (q: string) => void }; forgetCtl(id: string): void;
  readonly dropCtx: DropCtx; readonly dragged: Drag | undefined; dragging(a: DockArea): boolean; takes(a: DockArea): (e: { dataTransfer: DataTransfer | null }) => boolean;
  dropTab(a: DockArea, before?: PaneId): void; tabDrop(a: DockArea): { accepts: (e: { dataTransfer: DataTransfer | null }) => boolean | "before"; onDropTab: (e: unknown, before?: PaneId) => void; onDragDocked: (id?: string) => void };
  runMain(r: MainDrop | undefined): void; mainRefusal(d: Drag, zone: DropZone, over: number): SplitRefusal | undefined; stripDropOf(): MainDrop | undefined;
  dropCls(a: DockArea): string; dropPane(a: DockArea): (p: PaneId) => void;
}

/** GH-1264: an Aside's Popup window opened before the Aside exists. `land`: moves it to the Aside's popup page (false: the user closed it). */
export type PendingPopup = { readonly closed: boolean; land(target: string, aside: import("@web/popup-window.ts").AsideInfo): boolean; cancel(): void };

export interface PopupsSlice { // app-popups.svelte.ts (GH-1243)
  readonly live: Record<string, import("@web/popup-window.ts").PopupEntry>; readonly supported: boolean;
  isPopped(target: string): boolean; poppedPane(p: PaneId): boolean; focus(target: string): void;
  open(target: string, from?: import("@web/popup-window.ts").PopupFrom, o?: { at?: { x: number; y: number }; aside?: import("@web/popup-window.ts").AsideInfo }): boolean;
  openKind(p: PaneId, from?: import("@web/popup-window.ts").PopupFrom, at?: { x: number; y: number }): boolean; closeWindow(target: string): void;
  openPending(title: string): PendingPopup | undefined;
  fromOf(target: string): import("@web/popup-window.ts").PopupFrom; takeBack(m: Extract<import("@web/popup-window.ts").PopupMsg, { type: "return" }>): void; refresh(): void;
}

export interface SplitSlice { // S6, app-split.svelte.ts
  areaEl: HTMLElement | null;                                          // bound from App.svelte; ResizeObserver + splitDrop ref by an effect
  fits(split: Split): boolean;                                        // workspace host `splitFits`: the measured area has room for both splits of `split`
  readonly splitFits: boolean; readonly splitCramped: boolean; readonly splitOn: boolean; readonly splitShown: boolean; readonly drawnRatio: number;
  readonly visibleIds: string[];                                       // 761
  onScreen(id: string): boolean; inSplit(id: string): boolean;
  splitProps(id: string): { class: string; style: string; id: string; role: "group"; "aria-label": string; "data-testid": "split"; "data-active"?: ""; onpointerdowncapture: () => void; onfocuscapture: () => void };
  readonly drop: { readonly state: DropState | undefined };           // splitDrop rune state
  focusSplit(id: string): void; splitTab(t: string, dir: SplitDir, before?: boolean): void; showInSplit(t: string, i: number): void; joinSplits(): void; focusSplitContent(t: string): void;
}

export interface AsidesSlice { // S7, app-asides.svelte.ts
  asides: AsideState[]; asideFocused: string | undefined; switching: { ownerId: string; draft: PointDraft; id: string } | undefined;
  openAside(ownerId: string, question: string): Promise<void>; closeAside(id: string): void; keepAside(id: string): Promise<boolean>; showAside(id: string): void;
  startPointDraft(ownerId: string, draft: PointDraft): void; openPointDraft(ownerId: string, draft: PointDraft): void; sendPointDraft(draftId: string, text: string): Promise<void>;
  openPoint(ownerId: string, point: { id: string; sessionId: string; from?: string; title: string }): void; closePointPopup(id: string): void; adoptAside(a: AsideState): void; handOff(id: string): void;
  readonly compactingIds: ReadonlySet<string>; compactConfirm: string | undefined; isQuickCompacting(id: string): boolean;
  compactGateFor(id: string, listState?: string): ReturnType<typeof import("@web/store.ts").quickCompactGate>;
  requestQuickCompact(sourceId: string): Promise<void>; quickCompact(sourceId: string): Promise<void>;
  revealBack: { sessionId: string; partId: string } | undefined; openBackMark(sessionId: string, partId: string): void; openDiscussionPanel(sessionId: string, partId: string): void;
  readonly backMarks: ReturnType<typeof import("@web/back-marks.ts").getBack>; readonly discussions: ReturnType<typeof import("@web/discussions.ts").getDiscussions>;
  readonly focusList: SessionListItem[];                              // 1807
  quoteSelection(q: string): void;                                    // QuoteButton 4861-4871
  // Popup state changes of the render (App.tsx 4513-4521, 4539) and the switch dialog's confirm (4829-4836).
  setRect(id: string, r: Rect): void; minimize(id: string): void; restore(id: string): void; focus(id: string): void;
  setDraftText(id: string, text: string): void; unlock(id: string): void; confirmSwitch(): void;
}

export interface BubbleSlice { // app-bubble.svelte.ts (GH-1308)
  /** The Assistant session the overlay shows (docs/spec.md "Assistant: bubble"). */
  readonly target: string | undefined; readonly open: boolean; readonly shownId: string | undefined; focused: boolean; readonly hidden: boolean; readonly badge: number;
  rect: Rect | undefined;
  toggle(): void; show(): void; close(): void; openAsTab(): void; newConversation(): Promise<void>;
  /** The session the overlay's /clear handed over to, until its view arrives; and the count of new conversations (the overlay focuses its prompt box on each). */
  followClear(from: string, to: string): void; readonly heir: { from: string; to: string } | undefined; readonly focusSeq: number;
}

/** A session asked for its task (`id`), or for a new one in it (`session`); neither: a new task. `n` tells two asks apart. */
export type ScheduledAsk = { n: number; id?: string; session?: { id: string; cwd: string } };
export interface ScheduledSlice { // app-scheduled.svelte.ts
  readonly rev: number; bump(): void; readonly asked: ScheduledAsk | undefined; show(taskId: string): void;
  /** The page opens an empty form ("New task"). */
  create(): void;
  /** The page opens its form for a task in this session. */
  scheduleIn(sessionId: string): void;
}
export interface AlertsSlice { // S8, app-alerts.svelte.ts
  focusSel: string | undefined; readonly waiting: ReturnType<typeof import("@web/focus.ts").waitingRequests>; readonly waitingN: number; readonly everWaiting: boolean;
  readonly inApp: boolean; readonly cards: Card[]; readonly cardItems: CardItem[]; readonly cardsNow: number; cardFocus: number; dismissCard(sessionId: string): void;
  readonly statusText: string;                                         // 4858
  pushOn: boolean; readonly pushBusy: boolean; readonly pushError: string | undefined; togglePush(): Promise<void>;
  readonly awake: ReturnType<typeof import("@/lib/runes/keep-awake.svelte").keepAwake>; toggleScreen(): void; setComputer(on: boolean): Promise<unknown>;
  rec: ToastState | undefined;
  effect(f: Effect): void;                                             // notify / offerPush / offerContextBreakdown of perform()
  tabOpened(): void; /** GH-1477: the daemon took a prompt; a permission request was answered. */ prompted(s: { id: string; cwd: string }, text: string, images: string[]): void; approved(sessionId: string, tool: string, decision: string): void; offerKeepAwake(): void; offerPush(): boolean; noteSlept(): void;
  contextMeter(sessionId: string): HTMLElement | null; openContextMeter(sessionId: string): boolean; quickCompactFacts(id: string): { supported: boolean; running: boolean; row: boolean }; showQuickCompact(sessionId: string): void;
  nextWaitingId(): string | undefined;                                  // the "next waiting" command (3713)
  openFocus(requestId?: string): void;                                  // opens the Focus tab with the request selected
}

export interface CmdsSlice { // S9, app-commands.svelte.ts
  readonly commands: ReturnType<typeof import("@web/app-commands.ts").appCommands>;
  palette: { start?: string } | undefined; paletteOpener: Element | null; readonly prefixOn: boolean;
  quickOpen: boolean; quickOpenQuery: string; quickOpenOwner: Owner | undefined; readonly canQuickOpen: boolean; showQuickOpen(): void; hideQuickOpen(restoreFocus: boolean): void;
  findOpen: boolean; readonly findQuery: string | undefined; readonly findReplace: boolean; showFind(withReplace?: boolean): void; hideFind(restoreFocus: boolean): void;
  grep(cwd: string): (q: import("@/files/find-in-files.types.ts").FindQuery) => Promise<import("@claude-ui/protocol").FsGrepResult>; replaceFiles(cwd: string): (r: import("@/files/find-in-files.types.ts").FindReplace) => Promise<import("@claude-ui/protocol").FsReplaceResult>; undoReplace(cwd: string): (id: string, unsaved: string[]) => Promise<import("@claude-ui/protocol").FsReplaceResult>;
  shortcutsOpen: boolean; shortcutsEdit: string | undefined; closeShortcuts(): void;
  mcp: DialogOf<{ cwd: string; sessionId?: string; server?: string }>; skillsDialog: DialogOf<{ cwd: string; sessionId?: string }>;
  shellsDialog: DialogOf<{ sessionId?: string }>; statusDialog: DialogOf<{ cwd: string; sessionId: string }>; plugins: DialogOf<{ cwd: string; sessionId?: string }>;
  settingsOpen: boolean; addonsOpen: boolean; openSettingsGroup(id: string, engine?: import("@claude-ui/protocol").Engine): void;
  /** The Engine `/config` opened Settings for. */ settingsEngine: import("@claude-ui/protocol").Engine | undefined;
  memoryDialog: DialogOf<{ cwd: string; sessionId?: string; engine?: import("@claude-ui/protocol").Engine }>; /** Bumped by `/usage`: the plan meter opens. */ readonly usageSeq: number;
  openDialog(d: import("@web/commands.ts").DialogName, arg?: string, sessionId?: string): void; openMcp(server?: string): void; openPlugins(): void; openSkills(): void; openShells(sessionId?: string): void; openResume(arg?: string): void;
  readonly skillsCommands: SlashCommand[]; runCommand(r: ReturnType<typeof import("@web/commands.ts").choose>): void; mcpRows(): Promise<import("@web/palette-types.ts").PaletteItem[]>;
  resumeSearch: { text: string; seq: number } | undefined;
  readonly planProject: PlanProject | undefined; readonly meterSwitcher: PlanAccounts | undefined; readonly meterUsage: PlanUsage | null; readonly switcherActive: string | undefined;
  setProjectAccount(cwd: string, account: string | undefined): void; noteStatus(key: string, u: PlanUsage | null): void;
  readonly gitProject: string | undefined; readonly canWorktree: boolean;
}

export interface AddonsSlice { // S10, app-addons.svelte.ts
  readonly addons: AddonsState; readonly addonsReady: boolean; addonsRev: number; readonly addonStatus: Record<string, Record<string, string>>;
  readonly addonLog: ReturnType<typeof import("@/lib/runes/addons.svelte").addonLog>; readonly addonApi: AddonApi;
  runAddonCommand(sid: string, c: AddonCommandRun): void; readonly commandSession: string | undefined;
  registerCommandFrame(key: string, h: unknown | undefined): void;
  previewHash: boolean; leavePreview(): void;
}

export interface GuideSlice { // S10, app-guide.svelte.ts
  readonly guideRun: { n: number; ids: string[]; chapters: ChapterId[]; start?: string; from?: "settings" | "palette" } | undefined;
  readonly guideHost: GuideHost; decide(projects: number): void;       // 945-953 (called by conn.applyList)
  startGuide(from?: "settings" | "palette"): void; endGuide(outcome: "done" | "skipped"): void; onStep(id: string): void; returnFocus(): (() => HTMLElement | null | undefined) | undefined;
}

export interface CacheSlice { // S10, app-cache.svelte.ts
  readonly enabled: boolean; hydrate(): Promise<import("@web/view-cache.ts").Hydrated | undefined>; applyHydrated(h: import("@web/view-cache.ts").Hydrated): void;
  newer(): void;                                                       // something newer than the cache was applied (a real list, a subscribe reply, a hello)
  readCached: ((id: string) => Promise<void>) | undefined; onHello(hello: import("@web/client.ts").DaemonHello, gen: number, resume: () => void): boolean; // true: it called resume later
  remove(id: string): void; markList(): void; destroy(): void;
}

export interface WorkspacesSlice { // app-workspaces.svelte.ts (GH-157): which projects show
  readonly supported: boolean; readonly list: import("@claude-ui/protocol").Workspace[]; readonly id: string; readonly current: import("@claude-ui/protocol").Workspace | undefined; readonly projects: string[];
  readonly ready: boolean;
  has(cwd: string): boolean; switchTo(id: string, open?: string): void;
  /** The workspace whose tabs `app.ws` holds. */
  readonly stored: string;
  /** A tab or folder outside the open workspace opens: true when the window switched. */
  reach(tab: string): boolean; reachCwd(cwd: string): void;
  /** The stored tabs of every workspace; `edit` changes those that are not shown. */
  saved(): import("@web/workspace-tabs.ts").SavedTabs[]; edit(f: (m: typeof import("@web/workspace-edit.ts")) => void): void; /** Counts the edits done: storage changed. */ readonly edits: number; /** Saves the whole list; the slice has it when this resolves. */
  set(list: import("@claude-ui/protocol").Workspace[]): Promise<void>; join(cwd: string): Promise<void>;
  /** The dialog is open; no id = a new workspace. */
  editing: { id?: string } | undefined; deleting: string | undefined;
}

export interface App {
  /** Set on a Popup window's page (GH-1243): its one target; the page never writes the main window's workspace keys. */
  popup: import("@web/popup-window.ts").PopupTarget | undefined;
  ui: UiSlice; conn: ConnSlice; workspaces: WorkspacesSlice; ws: WsSlice; send: SendSlice; tabs: TabsSlice; actions: ActionsSlice; panels: PanelsSlice; paneTab: PaneTabSlice; term: TermSlice;
  docks: DocksSlice; popups: PopupsSlice; split: SplitSlice; asides: AsidesSlice; bubble: BubbleSlice; alerts: AlertsSlice; scheduled: ScheduledSlice; cmds: CmdsSlice; addons: AddonsSlice; guide: GuideSlice; cache: CacheSlice;
}
