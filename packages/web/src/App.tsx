import { createPortal, flushSync } from "react-dom";
import { Activity, lazy, memo, Suspense, use, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type ComponentProps, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { BrainIcon, CheckIcon, ChevronDownIcon, ChevronUpIcon, CopyIcon, FolderPlusIcon, GitBranchIcon, GitBranchPlusIcon, LoaderCircleIcon, MenuIcon, MonitorIcon, MoonIcon, PanelLeftIcon, PanelRightIcon, RotateCcwIcon, SearchIcon, SettingsIcon, SquareIcon, SquareTerminalIcon, SunIcon, TriangleAlertIcon, UsersIcon, XIcon } from "lucide-react";
import type {
  ContextUsage,
  CreateResult,
  AgentInfo,
  AgentsResult,
  CommandsResult,
  DefaultModeResult,
  Effort,
  Event,
  FsListResult,
  FsGrepResult,
  FsReplaceResult,
  FsSearchResult,
  ListResult,
  McpListResult,
  PromptResult,
  RecentProject,
  ArtifactPreviewResult,
  Engine,
  EngineCapabilities,
  FsMediaResult,
  MediaResult,
  ModelInfo,
  ModelsResult,
  Part,
  PermissionMode,
  ProjectOpenResult,
  RewindMode,
  RewindPreview,
  RespondResult,
  SessionInfo,
  SideCheck,
  SshAddResult,
  PlanUsage,
  SessionListItem,
  SetModelResult,
  SlashCommand,
  SubscribeResult,
  PageResult,
  EditsResult,
  ArtifactsResult,
  TodoItem,
  UploadResult,
  GitRepo,
  GitStatus,
  GitStatusResult,
  TerminalListResult,
  Worktree,
  WorktreeCreateResult,
  WorktreeRemoveResult,
  WorktreeStatusResult,
} from "@claude-ui/protocol";
import { rawItems } from "./transfer.ts";
import { ALL_CAPABILITIES, capabilitiesOf, DEFAULT_ENGINE, engineCapabilities, engineOf, ENGINES, LOCAL_SIDE, isAttention, isPromptImage, MAX_UPLOAD_BYTES, ORCHESTRATION_KEEPWARM, ORCHESTRATION_NOTICE, PERMISSION_MODES, QUESTION_ANSWER, permissionModesFor, quickCompactOf, SESSION_MODES, type AsideOpenResult, type DiscussionPointResult, type QuickCompactResult, type FsOutsideResult, type FsReadResult, type SearchHit, type SettingsResult, type ShellOutputResult, type UpdateCheckResult } from "@claude-ui/protocol";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Skeleton } from "@/components/ui/skeleton";
import { SessionSkeleton, SkeletonComposer, SkeletonHeader } from "./session-skeleton.tsx";
import { showsSkeleton } from "./session-loading.ts";
import { usePhone } from "./lib/use-narrow.ts";
import { useHideOnScroll } from "./lib/hide-on-scroll.ts";
import { cancelFlight, launchFlight, useLanding } from "./flight.ts";
import { clearing, heirView } from "./clear.ts";
import { addPending, dropPending, movePending, pendingKey, promptedIds, pruneEchoed, titleLoading, unechoed, type Pending } from "./optimistic.ts";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Message, MessageAction, MessageActions, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import { QueueChips } from "./queue-chips.tsx";
import { followed } from "./follow.ts";
import { storedToken } from "./pairing.ts";
import { createSaveScheduler, createViewCache, idbFactory, tokenHash, type CacheMeta, type CachedView, type Hydrated } from "./view-cache.ts";
import { connect, type CloneProgressMessage, type ConnectionStatus, type DaemonHello, type Request, type RequestError } from "./client.ts";
import { ImageStrip, readDataUrl, readImages } from "./images.tsx";
import { PastedBlock, pastedBlockId, PasteChips } from "./pasted-text.tsx";
import { backspaceToken, cleanTitle, collapsePasted, dedupePasteTokens, deleteToken, expandPastes, healDeletion, isLargePaste, nextPasteId, normalizePaste, type Pastes, pasteRefs, pasteTagId, pasteToken, prunePastes, splitPasted, stripPasted, summarizePasted } from "./pasted-text.ts";
import { OverflowTabs } from "./overflow-tabs.tsx";
import { ArtifactConnectedContext, ArtifactOpenedContext, ArtifactPreviewContext, ArtifactTabContext, ArtifactUrlContext, type ArtifactPreviewLoader } from "./artifact-preview.tsx";
import { ArtifactTab } from "./artifact-tab.tsx";
import { forgetArtifactSelection, selectArtifact } from "./artifact-selection.ts";
import { sessionArtifacts } from "./artifacts.ts";
import { artifactTitle, inlineTaskResult, inlineTaskTool } from "./tools.ts";
import { MediaContext, restoreImages, type MediaLoader } from "./media.ts";
import { Toast, ToastRegion } from "./toast.tsx";
import { count, offer, offerAfterTurn, promptBusy, streak, seen as recSeen, setRecommendationHost } from "./recommendations.ts";
import { createModelCatalogue, type ModelSource } from "./model-catalogue.ts";
import { GHOST, MODE_LABEL, ModePicker, modesOf, nextAgent, nextMode, PromptToolbar, ROW, type ModelFooterProps, type SendState } from "./toolbar.tsx";
import { activeCommand, asideOf, choose, isQuickCompact, dialogArg, dialogOf, insertSlash, matchCommands, withDialogCommands, type DialogName } from "./commands.ts";
import { checkError, nextUpdate, undismissUpdate, UpdateToast, type UpdateInfo } from "./update.tsx";
import { StaleToast } from "./stale-toast.tsx";
import { NotificationStack, useNotifications, type CardItem } from "./notifications.tsx";
import { cardText, describeCard, IN_APP_EVENT, loadInApp, type Card } from "./notify.ts";
import { VisualizeContext, VisualizeReadContext } from "./visualize-block.tsx";
import { addonCommandOf, commandRows, AddonApiContext, AddonCommandContext, AddonStatusContext, AddonsContext, EMPTY_ADDONS, enabledAddons, logAllowed, useAddonLog, paneIdsOf, paneTitlesOf, addonViewOf, type AddonApi, type AddonsListResult, type AddonsState } from "./addons.ts";
import { AddonBands, AddonFrame, type AddonHandle } from "./addon-frame.tsx";
import { addonThemes } from "./themes.ts";
import { Backdrop } from "./backdrop.tsx";
import { AddonEffects } from "./addon-effects.tsx";
import { reopenMenu, sessionRow } from "./rec-highlight.ts";
import { QuickCompactCard, QuickCompactSourceContext } from "./quick-compact-card.tsx";
import { quickCompactOutcome } from "./quick-compact-outcome.ts";
import { SlotsProvider, useThinkingPhrase } from "./slots.tsx";
import { isPreviewHash } from "./addon-preview-route.ts";
import { OPEN_SETTINGS_EVENT, saveGroup as saveSettingsGroup } from "./settings-group.ts";
import { nextReloadFailed } from "./plugins.ts";
import { paletteOrder, statusIcon, statusLabel } from "./mcp.ts";
import { activeMention, insertAtCaret, matchAgents, insertCommand, insertMention, mentionPath, splitUploads } from "./mentions.ts";
import { SessionList } from "./sidebar.tsx";
import { copyFailText } from "./copy-text.ts";
import { prefixTitle } from "./shortcut-titles.ts";
import { t as tt, useLocale, useT } from "./i18n.ts";
import { noteRefs } from "./git-refs.ts";
import { agentLinks, NO_LINKS, sameLinks, workerState, type AgentLinks } from "./workers.ts";
import { confirmNames, daysLabel } from "./sidebar-menus.ts";
import { displayTitle, loadSidebarView, VIEW_EVENT, resumeSearchText, byRow, inProject, keepsBranch, patchSession, projectCwd, projectOf, removableWorktree, removeWorktreeText, repoOf, timeAgo, worktreeName, type MergeContext } from "./sessions.ts";
import { BLOCK_TEXT, ignoredText, summaryText, type CleanupScope } from "./cleanup.ts";
import { appendQuote, isBlockInsert } from "./quote.ts";
import { MarkdownToolbar, formatShortcut } from "./markdown-toolbar.tsx";
import { UserMarkdown } from "./user-markdown.tsx";
import { clearSaved } from "./editor-persist.ts";
import { clearDrafts, draftKeys, loadDraft, loadDraftImages, NEW_TAB_DRAFT, saveDraft, saveDraftImages } from "./drafts.ts";
import { autoCloseDue, autoCloseTargets, cleanupMenu as buildCleanupMenu, cleanupTargets, loadAutoClose, saveAutoClose, type AutoClose, type CleanupContext, type CleanupRule, type TabFacts } from "./tab-cleanup.ts";
import { loadUsed, pruneUsed, saveUsed, seedUsed, stampUsed } from "./tab-used.ts";
import { announceDraft, flushDrafts, onDraftWritten, useDraft } from "./use-draft.ts";
import { RunInTerminalContext } from "./shell-fence.tsx";
import { ClaudeLoginContext, RawPart } from "./raw-part.tsx";
import { QuoteAction, QuoteButton, QuoteContext } from "./quote-button.tsx";
import { GLOBAL_ROW, PlanMeter, type PlanProject } from "./plan-meter.tsx";
import { ContinueDock } from "./continue-dock.tsx";
import { foregroundShells, StatusBar, totals, type Totals } from "./status-bar.tsx";
import { rewindOptions } from "./rewind.ts";
import { useSmoothText } from "./smooth.ts";
import { disablePush, enablePush, pushSubscription, pushSupported, sendSubscription } from "./push.ts";
import { isUnread, loadSeen, loadShownActivity, pruneShownActivity, saveSeen, saveShownActivity, seenNow, tabTitle, tabUnread, type Seen } from "./unread.ts";
import { PermissionPanel, type PermissionAnswer } from "./permission.tsx";
import { QuestionMarker, QuestionPanel } from "./question.tsx";
import { awaitingPermission, bashRunning, quickCompactGate, emptySession, pendingPermission, pendingQuestion, hitKey, partOf, shownState, tabState, timeline, turnText, withoutResultText, lastTextOf, stepCountOf, type SessionView, type TimelineItem, type ToolCall } from "./store.ts";
import { createSessionFollow, type Effect, type FollowHost } from "./session-follow.ts";
import { FILE_LINK_PROPS, FileImageContext, FileLinkContext, resolveBareName } from "./file-links.tsx";
import { AllowDeniedContext, AlwaysAllowDeniedContext, BackgroundShellContext, InlineMoveContext, LocalSettingsFileContext, PlanTabContext, SessionEngineContext, ViewerContext, isFileTarget, latestPlan, planOfPart, useOpenViewer, type OpenViewer, type ViewerState } from "./viewer.ts";
import { BackgroundButton, ContextGroup, CwdContext, SubagentGroup, ToolBody, ToolCard, useExpanded } from "./tool-card.tsx";
import { ForkCard, openRun, StopRunContext } from "./run-card.tsx";
import { VirtualTimeline } from "./virtual-timeline.tsx";
import { useSendMode } from "./send-mode.ts";
import { loadSignalOnly, saveSignalOnly, signalItems, useSignalOnly, type SignalItem } from "./signal.ts";
import { FoldRow } from "./signal-fold.tsx";
import { FocusPage, FocusRow, useNow } from "./focus-page.tsx";
import { RetryRow } from "./retry-row.tsx";
import { AsideAsk } from "./aside-ask.tsx";
import { AsidePopup } from "./aside-popup.tsx";
import { isClearCommand } from "./clear.ts";
import { asideItem, clampRect, defaultRect, raise, setMinimized, type AsideState, type PointDraft } from "./aside.ts";
import { DiscussSelection, PointAnchor, DiscussionBanners, SwitchDiscussionDialog, DiscussionPanel, DiscussionRow, DraftPointBody, OutcomeRow, PointFooter } from "./discussion-lazy.tsx";
import { DiscussButton } from "./discuss-button.tsx";
import { getDiscussions } from "./discussions.ts";
import { bannerDiscussions, carriedOf, discussionOf, discussionsOfPart, excerptOf, foldedTag, openDiscussion, pointBySession, pointTag, questionOf, useDiscussions } from "./discussions.ts";
import { phaseOf, useJustFinished, useRootLifecycle } from "./lifecycle.ts";
import { nextWaiting, waitingCount, waitingRequests, waitingStatus } from "./focus.ts";
import { useAppIcon, useAppName } from "./app-icon.ts";
import { announcement, faviconHref, setAppleTitle, setAppleTouchIcon, setFavicon } from "./attention.ts";
import { useStableProps, useStableValue } from "@/lib/utils";
import { sameList, sameRecord, sameSet } from "./stable.ts";
import { showTodoDock, TodoDock } from "./todo-dock.tsx";
import { baseName, dirName, inDir, joinPath, relPath } from "./paths.ts";
import { ensureReadable, type Readable } from "./open-path.ts";
import { EditorSync } from "./editor-sync.ts";
import { createEditorStore, useEditorStore } from "./editor-store.ts";
import { entryMention, fileMention, isDirty } from "./files.ts";
import { isEntriesDrag, readEntriesDrag } from "./tree-drag.ts";
import { defaultRepo, useRepos } from "./repos.ts";
import { repoProjectKey, setRepoChoice, type RepoList } from "./repo-choice.ts";
import { focusCommit } from "./graph-focus.ts";
import { sessionDiffChoice } from "./diff-mode.ts";
import { sessionChanges } from "./changes.ts";
import { QuickOpen, quickOpenLabel } from "./quick-open.tsx";
import type { FindQuery, FindReplace } from "./find-in-files.tsx";
import { selectionQuery } from "./find-in-files.ts";
import { CommandPalette } from "./palette.tsx";
import { appCommands, shortcutFor } from "./app-commands.ts";
import { shownPrompt } from "./config-dialog.tsx";
import { autoChapter, decideFirstUse, finishRun, GUIDE_KEY, isVisible, loadGuide, parseGuide, restartGuide, saveGuide, settled, skipGuide, wasFreshBrowser, withStep, type ChapterId, type GuideHost, type GuideState } from "./guide.ts";
import { chaptersOf, stepById, stepsFor } from "./guide-steps.ts";
import { GuideTour } from "./guide-tour.tsx";
import { keyText, matchesKey, withKey } from "./shortcuts.ts";
import { specOf, useKeymap } from "./keymap.ts";
import { LEADER_MS, PREFIX_KEYS, leaderStep } from "./leader.ts";
import { KeyTips } from "./key-tip.tsx";
import { markKeyUsed, resetAllKeyTips } from "./key-tips.ts";
import { ShortcutsDialog } from "./shortcuts-dialog.tsx";
import { isImeKey } from "./ime.ts";
import type { CloneProgress, ProjectMode } from "./open-project.tsx";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger } from "@/components/ui/select";
import { LabelDialog } from "./label-dialog.tsx";
import { accountScopeOf, draftStart, lastUsedOf, overridesOf, overridesRequest, sideOfCwd } from "./project-settings.ts";
import { applySettingsChanged, fromSettingsGet, publishSettings, type SettingsView } from "./settings-projection.ts";
import { projectLabel, saveLabel, useLabels } from "./labels.ts";
import { ENGINE_ICON, ENGINE_NAME, EngineTag } from "./engine-tag.tsx";
import { BackButton, BackPanel, BackReminderCards, BriefRow } from "./back-panel.tsx";
import { briefTag, foldBriefTurns, markFields, markOf, staleTurns, turnReplies, useBack } from "./back-marks.ts";
import { ProjectPicker } from "./project-picker.tsx";
import { SideBadge, SideLabel, SideState, sideLookup } from "./sides.tsx";
import { applyListReply } from "./list-delta.ts";
import { FOCUS_TAB, NEW_TAB, avatarColors, keysFinal as tabKeysFinal, closeTargets, otherGroupTargets, openFromHash, projectName, runFromHash, staleTabs, tabFromHash } from "./tabs.ts";
import { type WorkspaceEffect, type WorkspaceHost, createWorkspaceLayout, canSplit, dockedHere as dockedOf, loadWorkspace, placeRefused, reopenable, stripOf } from "./workspace-layout.ts";
import { AgentLinksContext, AgentsButton, inRun, isRunning, NotPromptable, OpenRunContext, runOf, SubagentBar } from "./agents.tsx";
import { loadTabCompact, loadTabGrouping, saveTabCompact, saveTabGrouping, tabGroup, type TabGrouping } from "./tab-grouping.ts";
import { type Area, type DockArea, type DockSide, PANE_IDS, canMain, type PaneId, activePane, areaOf, flipSide, isAddonPane, loadLayout, loadPaneTabs, movePane, paneLabel, paneTabText, rememberPane, resetLayout, saveLayout, setAddonPaneTitles, useLayout, useMinWidth, withPane, withPanes } from "./layout.ts";
import { DialogFallback, OnFirstOpen, PaneFallback } from "./lazy-dialog.tsx";
import { PlanPane } from "./plan-pane.tsx";
import { PER_CWD, artifactRef, identityOf, isItem, isPaneRef, isStandalone, kindOf, ownerOf, standaloneOwner, paneTabFor, paneTabTitle, parseRef, partIdOf, pathOf, refOf } from "./pane-ref.ts";
import { type DockedCommand, type DockedSession, DOCKED_DRAG_TYPE, DockHeader, DropStrip, useAreaDrop, type DropAt, droppedPane, isPaneDrag, PANE_DRAG_TYPE, PaneSlot, usePaneHosts } from "./dock-area.tsx";
import { type Drag, type DropCtx, type MainDrop, dockDrop, mainDrop } from "./pane-drop.ts";
import type { TabCommand } from "./tab-menu.ts";
import { OpenExternalContext, canOpenSide, externalHow, isExternalId, onDaemonMachine, type OpenExternal } from "./open-external-menu.ts";
import { useSplitDrop } from "./split-drop.ts";
import { SPLIT_MIN_H, SPLIT_MIN_W, type DropZone, type Split, type SplitDir, type SplitRefusal, dropRefusal, isSession, REFUSAL_TEXT, splitContent, splitShowable, nextSplit, ratioFor } from "./split.ts";
import { AvatarColors, IconButton, ProjectAvatar, QUIET_PRESSED, TAB_DRAG_TYPE, TabsBar, draggedTab, useGroupedTabs } from "./tabs-bar.tsx";
import { ConfirmDialog, DeleteDialog, QuickCompactDialog, type SessionAction } from "./session-actions.tsx";
import { anySessionRunning, useKeepAwake } from "./keep-awake.ts";
import { KeepAwakeButton } from "./keep-awake-button.tsx";
import { askCommitBox } from "./commit-ask.ts";
import { askPanel } from "./panel-ask.ts";
import { useChangesFocus } from "./changes-focus.ts";
import { applyAddonCss, applyAddonThemes, applyTheme, loadPref, nextPref, type ThemePref } from "./theme.ts";
import { FIRST_SEND_TIMEOUT_MS, firstSendMarks, maybeTaken, type FirstSendMarks } from "./first-send.ts";
import { draftToken, rotateDraftToken, uploadOwnerFor, uploadWithRetry, type UploadOwner } from "./upload-owner.ts";

type Client = ReturnType<typeof connect>;
/** An error whose message the screen already shows elsewhere (the prompt box adds no line for it). */
type ShownError = Error & { shown?: boolean };
/** What the side and bottom panel show: the shown session, or the new-session tab's project (`key` NEW_TAB, no session). */
type PanelTarget = { key: string; cwd: string; sessionId?: string };

// The active tab lives in the URL hash, so a reload reopens it.
const hashTab = () => tabFromHash(location.hash);
const card = "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-raised";
// xterm (~300 KB) loads with the first opened terminal panel, not with the app.
// Dialogs and panels load on first use: the entry chunk stays small (GH-775).
const OpenProjectDialog = lazy(() => import("./open-project.tsx").then((x) => ({ default: x.OpenProjectDialog })));
const McpDialog = lazy(() => import("./mcp-dialog.tsx").then((x) => ({ default: x.McpDialog })));
const SkillsDialog = lazy(() => import("./skills-dialog.tsx").then((x) => ({ default: x.SkillsDialog })));
const ShellsDialog = lazy(() => import("./shells-dialog.tsx").then((x) => ({ default: x.ShellsDialog })));
const ProjectSettingsDialog = lazy(() => import("./project-settings-dialog.tsx").then((x) => ({ default: x.ProjectSettingsDialog })));
const SettingsDialog = lazy(() => import("./settings-dialog.tsx").then((x) => ({ default: x.SettingsDialog })));
const FindInFiles = lazy(() => import("./find-in-files.tsx").then((x) => ({ default: x.FindInFiles })));
const PluginsDialog = lazy(() => import("./plugins-dialog.tsx").then((x) => ({ default: x.PluginsDialog })));
const AddonPreview = lazy(() => import("./addon-preview.tsx").then((x) => ({ default: x.AddonPreview })));
const AddonsDialog = lazy(() => import("./addons-dialog.tsx").then((x) => ({ default: x.AddonsDialog })));
const CleanupDialog = lazy(() => import("./cleanup-dialog.tsx").then((x) => ({ default: x.CleanupDialog })));
const CreateWorktreeDialog = lazy(() => import("./create-worktree-dialog.tsx").then((x) => ({ default: x.CreateWorktreeDialog })));
const PairingForm = lazy(() => import("./pairing-form.tsx").then((x) => ({ default: x.PairingForm })));
const ViewerDialog = lazy(() => import("./viewer-dialog.tsx").then((x) => ({ default: x.ViewerDialog })));
const FileDialog = lazy(() => import("./file-dialog.tsx").then((x) => ({ default: x.FileDialog })));
const ArtifactsPane = lazy(() => import("./artifacts-pane.tsx").then((x) => ({ default: x.ArtifactsPane })));
const FilesPanel = lazy(() => import("./files-panel.tsx").then((x) => ({ default: x.FilesPanel })));
const MemoFilesPanel = memo(FilesPanel);
const NO_WATCH: string[] = [];
const MemoShortcutsDialog = memo(ShortcutsDialog);
const FileTab = lazy(() => import("./files-panel.tsx").then((x) => ({ default: x.FileTab })));
const StandaloneFileTab = lazy(() => import("./files-panel.tsx").then((x) => ({ default: x.StandaloneFileTab })));
const ChangesPanel = lazy(() => import("./changes-panel.tsx").then((x) => ({ default: x.ChangesPanel })));
const GraphTab = lazy(() => import("./graph-tab.tsx").then((m) => ({ default: m.GraphTab })));
const GraphPane = lazy(() => import("./git-graph-panel.tsx").then((m) => ({ default: m.GraphPane })));
const TerminalPanel = lazy(() => import("./terminal-panel.tsx").then((m) => ({ default: m.TerminalPanel })));
const TERMINAL_KEY = "claude-ui.terminalOpen";
const PANEL_HIDDEN_KEY = "claude-ui.sidePanelHidden";
const FILE_TREE_HIDDEN_KEY = "claude-ui.fileTreeHidden";
/** The marker a coordinator's daemon-sent message starts with (a worker notice or a keep-warm message), else undefined. */
const noticeMarker = (text: string) => [ORCHESTRATION_NOTICE, ORCHESTRATION_KEEPWARM, QUESTION_ANSWER].find((m) => text.startsWith(m));
const lastSegment = (p: string) => p.split(/[\\/]/).pop()!;
type RemovingWt = { project: string; path: string; branch: string; status?: WorktreeStatusResult; cached?: WorktreeStatusResult; checking: boolean; error?: string };
/** The remove dialog's text: Checking… (with the cached status and its age when there is one), the reason when blocked, the error, or the counts. */
function removeDialogText(w: RemovingWt | undefined, worktrees: Record<string, Worktree[]>) {
  if (!w) return "";
  const text = (st: WorktreeStatusResult) => removeWorktreeText(st, { keepsBranch: keepsBranch(worktrees[w.project], w.path, st) });
  if (w.error !== undefined) return w.error;
  if (w.checking) return w.cached ? (w.cached.checkedAt ? tt("app.main.checkedAgo", { text: text(w.cached), time: timeAgo(w.cached.checkedAt) }) : tt("app.main.checkingCached", { text: text(w.cached) })) : tt("app.main.checkingEllipsis"); // an older daemon sends no checkedAt
  if (w.status?.safety === "blocked") return tt("app.main.worktreeBlocked", { branch: w.status.branch, reason: BLOCK_TEXT[w.status.blocked!] });
  return w.status ? text(w.status) : "";
}
const loadFlag = (key: string) => {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};
const saveFlag = (key: string, on: boolean) => {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // Storage blocked: the state lasts until the page reloads.
  }
};
const TERMINAL_HEIGHT_KEY = "claude-ui.terminalHeight";
const SIDEBAR_WIDTH_KEY = "claude-ui.sidebarWidth";
const loadNumber = (key: string, fallback: number) => {
  try {
    return Number(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
};
/** `r` without the entry of `id`. */
const without = <T,>(r: Record<string, T>, id: string) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== id));

/** The session in the URL hash; none for the new-session tab, the Focus page and a pane tab (`plan:<session>`). */
const hashId = () => {
  const t = hashTab();
  return t && t !== NEW_TAB && t !== FOCUS_TAB && !isPaneRef(t) ? t : undefined;
};

const pageFocused = () => document.visibilityState === "visible" && document.hasFocus();

/** True while this tab is visible and has focus: the only case in which a session counts as seen. */
function usePageFocused() {
  const [focused, setFocused] = useState(pageFocused);
  useEffect(() => {
    const update = () => setFocused(pageFocused());
    const events = ["focus", "blur", "visibilitychange"] as const;
    events.forEach((e) => window.addEventListener(e, update));
    return () => events.forEach((e) => window.removeEventListener(e, update));
  }, []);
  return focused;
}


export function App() {
  const tr = useT();
  const [list, setList] = useState<SessionListItem[]>([]);
  // Account-wide plan limits; null (API key, Bedrock, Vertex) or not yet known hides the meter.
  const [plan, setPlan] = useState<PlanUsage | null>(null);
  // The usage of each Claude account in use (GH-900), by account key; the meter of a Project that overrides the account reads its own.
  const [accountUsage, setAccountUsage] = useState<Record<string, PlanUsage | null>>({});
  // The last plan status per account key (a hit limit is offered once), the key of the global account and the one of the shown Session.
  const planStatus = useRef<Record<string, string | undefined>>({});
  const globalKey = useRef("");
  const acctShownKey = useRef("");
  // Known project cwds from the daemon, newest first.
  const [projects, setProjects] = useState<string[]>([]);
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>([]);
  // Sides (WSL distros, Docker containers): every side, and the side of each listed cwd that is not local.
  const [sides, setSides] = useState<ListResult["sides"]>();
  const [docker, setDocker] = useState<ListResult["docker"]>();
  const [ssh, setSsh] = useState<ListResult["ssh"]>();
  const [cwdSides, setCwdSides] = useState<Record<string, string>>({});
  // Repository key of each project with an origin (session.list `origins`): projects of one repository merge in the sidebar.
  const [origins, setOrigins] = useState<Record<string, string>>({});
  const [worktrees, setWorktrees] = useState<Record<string, Worktree[]>>({});
  const labels = useLabels();
  const sideOf = useMemo(() => sideLookup(sides, cwdSides, labels.sides), [sides, cwdSides, labels.sides]);
  const sideOfRef = useRef(sideOf);
  sideOfRef.current = sideOf;
  // The sidebar's merge setting (GH-1051): the tab strip groups by merged project (same repository across Sides) while it is on.
  const [mergeOn, setMergeOn] = useState(() => loadSidebarView().merge);
  useEffect(() => {
    const sync = () => setMergeOn(loadSidebarView().merge);
    window.addEventListener(VIEW_EVENT, sync);
    return () => window.removeEventListener(VIEW_EVENT, sync);
  }, []);
  const cwdSidesRef = useRef(cwdSides);
  cwdSidesRef.current = cwdSides;
  /** `{side}` of a session cwd for a path-routed request; nothing when the cwd's side is unknown (the path picks it). Stable, so loaders keep their identity. */
  const sideArg = useCallback((cwd: string): { side?: string } => (Object.hasOwn(cwdSidesRef.current, cwd) ? { side: cwdSidesRef.current[cwd]! } : {}), []);
  // GH-458: the status line of a project whose side is not ready; Retry / Update start it again (the state comes back as sessions.changed).
  const sideState = useMemo(
    () => ({ of: (cwd: string) => sides?.find((x) => x.id === sideOf.sideOf(cwd)), act: (side: string, setup?: "needed" | "updateRemote") => void client.current?.request(setup === "updateRemote" ? { type: "side.updateRemote", side } : { type: "side.start", side, ...(setup && { setup }) }).catch(() => {}) }),
    [sides, sideOf],
  );
  const tabMerge = useMemo<MergeContext | undefined>(() => (mergeOn ? { origins, sideOf: (cwd) => sideState.of(cwd)?.id ?? LOCAL_SIDE, sideOrder: sides?.map((x) => x.id) ?? [], worktrees } : undefined), [mergeOn, origins, sideState, sides, worktrees]);
  // Project the new-session tab starts in.
  const [draftCwd, setDraftCwd] = useState<string>();
  // The new-session tab's model, mode and effort: here, not in the tab, so the palette can change them too.
  // `mode` is unset until picked: the project's `permissions.defaultMode` (daemon, `defaultMode`) applies.
  const [pick, setDraft] = useState<DraftPick>(NEW_DRAFT);
  const [defaultMode, setDefaultMode] = useState<PermissionMode>("default");
  // GH-722: the daemon setting New sessions > Default permission mode (the Turn on of its recommendation sets it).
  // Modes a new session may start in (session.list): bypassPermissions only when the daemon enables it.
  const [newModes, setNewModes] = useState<PermissionMode[]>(NEW_SESSION_MODES);
  // Every Engine with its flags and start modes (session.list); none on an older daemon: claude only. `lastEngine`: Settings sessions.engine, the draft's engine until one is picked.
  const [engines, setEngines] = useState<NonNullable<ListResult["engines"]>>([]);
  /** The engines of each side (its daemon may allow other modes): a folder of a side reads its entry, else `engines`. */
  const [sideEngines, setSideEngines] = useState<NonNullable<ListResult["sideEngines"]>>({});
  const [settingsView, setSettingsView] = useState<SettingsView>();
  const lastEngine = settingsView?.lastEngine ?? DEFAULT_ENGINE;
  const sessionsMode = settingsView?.sessionsMode;
  /** The Open project / New project / Clone repository dialog: which one shows. */
  const [openingProject, setOpeningProject] = useState<false | ProjectMode>(false);
  // MCP servers dialog, on the project (and session) shown when it opened; `server`: opened on that server's detail (palette row).
  // Kept after closing, so the dialog stays mounted for its close and focus return.
  const [mcp, setMcp] = useState<{ open: boolean; cwd: string; sessionId?: string; server?: string }>();
  // "Slash commands" dialog, same rules.
  const [skillsDialog, setSkillsDialog] = useState<{ open: boolean; cwd: string; sessionId?: string }>();
  const [shellsDialog, setShellsDialog] = useState<{ open: boolean; sessionId?: string }>();
  // config.changed count per project cwd: an open dialog of that project refreshes.
  // Settings dialog; `settingsChanged`: another client changed the settings (the open dialog reloads).
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Project settings dialog (GH-894): the Project it acts on, kept after closing so the dialog stays mounted for its close and focus return.
  const [projectSettings, setProjectSettings] = useState<{ open: boolean; cwd: string; side?: string }>();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shortcutsEdit, setShortcutsEdit] = useState<string>();
  // Shortcut labels and the shortcuts themselves follow the user's bindings.
  useKeymap();
  // Prefix key: shows the second keys until one is pressed or the time is up.
  const [prefixOn, setPrefixOn] = useState(false);
  // New terminal shortcut: each bump adds a terminal to the shown terminal panel.
  const [terminalTick, setTerminalTick] = useState(0);
  const [settingsChanged, setSettingsChanged] = useState(0);
  const [configChanged, setConfigChanged] = useState<Record<string, number>>({});
  // Manage Plugins dialog, like `mcp`; `reloadFailed`: sessions whose last plugin reload failed (its restart banner).
  const [plugins, setPlugins] = useState<{ open: boolean; cwd: string; sessionId?: string }>();
  const [reloadFailed, setReloadFailed] = useState<Set<string>>(new Set());
  // Addons (GH-516, Hub-wide): the list kept for the whole app (themes, panes, commands, renderers) and the Manage addons dialog; `addonsRev` bumps on config.changed kind addons.
  const [addons, setAddons] = useState<AddonsState>(EMPTY_ADDONS);
  // The addon log (GH-520): own state, not in AddonsContext, so a log line does not re-render the addon frames and renderers.
  const [addonLog, changeAddonLog] = useAddonLog();
  const logSeen = useRef(new Map<string, { sec: number; n: number }>());
  const [addonsOpen, setAddonsOpen] = useState(false);
  const [addonsRev, setAddonsRev] = useState(0);
  /** The first list answer arrived (or failed): addon pane tabs of an unknown addon close only then. */
  const [addonsReady, setAddonsReady] = useState(false);
  const [addonStatus, setAddonStatus] = useState<Record<string, Record<string, string>>>({});
  const refusedShown = useRef(new Set<string>());
  const newPrompt = useRef<HTMLTextAreaElement>(null);
  const [views, setViews] = useState<Record<string, SessionView>>({});
  // View cache (GH-771, docs/spec.md "Client state"): the views and the session list of the last page life, in IndexedDB, shown before the socket opens. Not a source of truth.
  // Absent where the browser has no IndexedDB. `cachedMeta`: the daemon the cache was written for; `cacheGate`: the last clear, so a read or save never goes ahead of it; `savedSeq`: lastSeq of the view each session was last marked for saving.
  const [cache] = useState(() => (idbFactory() ? createViewCache() : undefined));
  const cachedMeta = useRef<CacheMeta>(undefined);
  const cacheGate = useRef<Promise<unknown>>(Promise.resolve());
  const savedSeq = useRef(new Map<string, number>());
  /** Something newer than the cache was applied (a daemon hello, a real list, a subscribe reply): a cache read that finishes late is dropped. */
  const newerThanCache = useRef(false);
  const saver = useRef<ReturnType<typeof createSaveScheduler>>(undefined);
  /** The resync of this connection settled (list and shown sessions replied): what is not needed at once (repos, background views) waits for it. Mirrors `follows.synced()`. */
  const [synced, setSynced] = useState(false);
  // GH-133: prompts sent but not yet echoed by the daemon, by tab key (NEW_TAB while the first prompt creates the session).
  const [optimistic, setOptimistic] = useState<Record<string, Pending[]>>({});
  useEffect(() => setOptimistic((o) => pruneEchoed(o, views)), [views]);
  // Workspace layout (workspace-layout.ts): tabs, pins, split, Docked sessions, closed stack and the active tab with their rules. App dispatches intents and performs the effects;
  // `lay` mirrors the store state for rendering (a plain setState, so a /clear heir tab renders in the batch of its infos), `ws.get()` is always the latest (event handlers, timers, closures of earlier renders).
  const lg = useMinWidth(1024);
  const wsHostFns = useRef({} as Pick<WorkspaceHost, "splitFits" | "groupOf" | "exists" | "live" | "grouped" | "perform">);
  const [ws] = useState(() =>
    createWorkspaceLayout(
      { splitFits: (s) => wsHostFns.current.splitFits(s), groupOf: (id) => wsHostFns.current.groupOf(id), exists: (id) => wsHostFns.current.exists(id), live: (o) => wsHostFns.current.live(o), grouped: () => wsHostFns.current.grouped(), newKey: pendingKey, perform: (e) => wsHostFns.current.perform(e) },
      loadWorkspace(location.hash, lg),
    ),
  );
  const [lay, setLay] = useState(ws.get);
  useLayoutEffect(() => {
    const off = ws.onChange(() => setLay(ws.get()));
    setLay(ws.get());
    return off;
  }, []);
  // A change of the width re-runs the invariants (a narrow window widened over a docked active tab), before paint.
  useLayoutEffect(() => void ws.dispatch({ type: "wide", on: lg }), [lg]);
  useEffect(() => ws.watchDocked(), []);
  const { tabs, pinned, active: activeId, run, split, docked, dockSel, dockRun, tabKeys, heirOf, closed: closedTabs } = lay;
  // GH-395 R8: a pane tab (`plan:<session>`) makes its owner the current session: docks, per-session pane history and the sidebar follow it.
  const paneRef = parseRef(activeId);
  const currentId = paneRef ? paneRef.owner : activeId;
  const phase = phaseOf(currentId ? views[currentId] : undefined);
  const justFinished = useJustFinished(currentId, phase);
  useRootLifecycle(phase);
  // A tab switch or route change mid-flight: the ghost must not fly over another view. Not the first prompt's own hand-off (its session already holds the pending prompt).
  useEffect(() => {
    if (!optimistic[activeId ?? ""]?.length) cancelFlight();
  }, [activeId]);
  // The request the Focus page has selected (GH-159); the oldest waiting one while unset.
  const [focusSel, setFocusSel] = useState<string>();
  // When this browser first saw a request that came without the daemon's `at`.
  const firstSeen = useRef(new Map<string, number>());
  // Signal only (GH-159, one setting for the browser since GH-205), set in Settings.
  const signalOnly = useSignalOnly();
  // Keep screen awake (GH-361): "running" = a listed, unarchived session that works or waits for the user.
  const anyRunning = useMemo(() => anySessionRunning(list, views), [list, views]);
  const awake = useKeepAwake(anyRunning);
  const [grouping, setGrouping] = useState<TabGrouping>(loadTabGrouping);
  const changeGrouping = (g: TabGrouping) => {
    setGrouping(g);
    saveTabGrouping(g);
  };
  const [compact, setCompact] = useState(loadTabCompact);
  const changeCompact = (on: boolean) => {
    setCompact(on);
    saveTabCompact(on);
  };
  // Clean up tabs (GH-378): when each tab was last shown (per browser) and the auto-close setting.
  const [used, setUsed] = useState(loadUsed);
  const usedRef = useRef(used);
  usedRef.current = used;
  const [autoClose, setAutoClose] = useState(loadAutoClose);
  const changeAutoClose = (v: AutoClose) => {
    setAutoClose(v);
    saveAutoClose(v);
  };
  // A closed or replaced new-session tab starts with the defaults next time.
  const draftOpen = tabs.includes(NEW_TAB);
  useEffect(() => void (!draftOpen && setDraft(NEW_DRAFT)), [draftOpen]);
  // Open project lists the sides as of now: a container started since the last list joins.
  useEffect(() => void (openingProject && refreshList()), [openingProject]);
  const [theme, setTheme] = useState<ThemePref>(loadPref);
  // The addon preview page (`#/addon-preview`, addon-preview.tsx) replaces the workspace while the hash is its own.
  const [previewHash, setPreviewHash] = useState(() => isPreviewHash(location.hash));
  useEffect(() => {
    const on = () => setPreviewHash(isPreviewHash(location.hash));
    window.addEventListener("hashchange", on);
    window.addEventListener("popstate", on);
    return () => (window.removeEventListener("hashchange", on), window.removeEventListener("popstate", on));
  }, []);
  const [error, setError] = useState<string>();
  const [toast, setToastState] = useState<{ key: number; message: string; action?: { label: string; onClick: () => void } }>();
  const toastKey = useRef(0);
  const toastRef = useRef(toast);
  toastRef.current = toast;
  /** The Undo toast of the last cleanup close: a following close while it shows joins it (one toast, Undo restores every set). */
  const undoToast = useRef<{ key: number; parts: { entries: { id: string; at: number }[]; wasActive?: string; onUndo?: () => void }[] }>(undefined);
  // Every toast is its own element (a key): a closing one cannot clear the next, and the same text restarts the timer.
  const setToast = useCallback((t: string | { message: string; action: { label: string; onClick: () => void } } | undefined) => setToastState(t === undefined ? undefined : { key: ++toastKey.current, ...(typeof t === "string" ? { message: t } : t) }), []);
  const closeToast = useCallback(() => setToast(undefined), [setToast]);
  // Guided tour (docs/spec.md "First-use guide"): `guideState` is the per-browser state, decided once after the first session list.
  const guideState = useRef<GuideState>(undefined);
  const guideDecided = useRef(false);
  const [guideReady, setGuideReady] = useState(false);
  const guideStep = useRef<string>(undefined);
  const [guideRun, setGuideRun] = useState<{ n: number; ids: string[]; chapters: ChapterId[]; start?: string; from?: "settings" | "palette" }>();
  const [update, setUpdate] = useState<UpdateInfo>();
  // Bumped by a manual check that finds a version: remounts the notice, so one "Not yet" hid shows again.
  const [updateShown, setUpdateShown] = useState(0);
  // The daemon's "runs older code" note; a dismissed note stays hidden until the page reloads.
  const [stale, setStale] = useState<string>();
  const staleDismissed = useRef<string | undefined>(undefined);
  const [status, setStatus] = useState<ConnectionStatus>("reconnecting");
  // Unpaired: the drafts of this browser go with its token (drafts.ts).
  useEffect(() => {
    if (status !== "unauthorized") return;
    listVersion.current = listRows.current = undefined;
    // The cache goes with the token (a wrong or revoked token must not leave a session's text on this device).
    saver.current?.dispose();
    void cache?.destroy();
    clearDrafts();
    editors.forget();
    clearSaved();
  }, [status]);
  const [drawer, setDrawer] = useState(false);
  /** A `/resume` request for the sidebar search (SessionList `search`). */
  const [revealSeq, setRevealSeq] = useState(0);
  // Pinned session tabs (GH-359), per browser; a pin ends with its tab (workspace layout).
  const pinnedSet = useMemo(() => new Set(pinned), [pinned]);
  const [resumeSearch, setResumeSearch] = useState<{ text: string; seq: number }>();
  // Wide screens: the Home button shows or hides the sessions sidebar.
  const [sidebar, setSidebar] = useState(true);
  // Wide screens: the sidebar's width, dragged on its edge; kept per browser. The narrow-screen drawer is min(85vw, 360px).
  const [sidebarWidth, setSidebarWidth] = useState(() => loadNumber(SIDEBAR_WIDTH_KEY, 288));
  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth));
    } catch {
      // Storage blocked: the width lasts until the page reloads.
    }
  }, [sidebarWidth]);
  // Model lists per Engine (ADR 0012): see model-catalogue.ts. A list of a folder on a side is per side (that side's OpenCode has its own providers).
  const catalogue = useMemo(() => createModelCatalogue({ fetch: (engine, cwd) => client.current!.request<ModelsResult>({ type: "models.list", engine, ...(cwd && { cwd }) }).then((r) => r.models) }), []);
  // A state tick, not useSyncExternalStore: its sync-lane render would run effects (auto-close) ahead of the subscribe replies of the same connection.
  const [, setCatalogueTick] = useState(0);
  useEffect(() => catalogue.subscribe(() => setCatalogueTick((n) => n + 1)), [catalogue]);
  const sourceOf = (engine: Engine, cwd?: string): ModelSource => ({ engine, capabilities: engineCapabilities({ engine, capabilities: enginesOf(cwd).find((e) => e.engine === engine)?.capabilities ?? ALL_CAPABILITIES }), side: cwd ? cwdSides[cwd] : undefined, cwd });
  const modelsOf = (engine: Engine, cwd?: string) => catalogue.list(sourceOf(engine, cwd));
  /** The model picker's footer of an Engine with providers: a link to its settings, and the load error with Retry. */
  const modelFooterProps = (engine: Engine, cwd?: string) => {
    const f = modelFooterOf(engine, cwd); // flat for the memo'd session pane (functions are stabilized, objects are not)
    return { modelsError: f?.error, onModelsRetry: f?.onRetry, onModelsConnect: f?.onConnect };
  };
  const modelFooterOf = (engine: Engine, cwd?: string): ModelFooterProps | undefined => {
    const src = sourceOf(engine, cwd);
    if (!src.capabilities.providers) return undefined;
    return { error: catalogue.error(src), onRetry: () => catalogue.retry(src), onConnect: () => openSettingsGroup("engines") };
  };
  /** The engines a new session in `cwd` offers: its side's, else the hub's. */
  const enginesOf = (cwd?: string) => (cwd && sideEngines[cwdSides[cwd] ?? ""]) || engines;
  const models = modelsOf(DEFAULT_ENGINE);
  // Replies to subscribe / create / setModel: the freshest SessionInfo, incl. model.
  const [infos, setInfos] = useState<Record<string, SessionInfo>>({});
  const infosRef = useRef(infos);
  infosRef.current = infos;
  /** Open Aside popups (docs/spec.md "Aside"), the top one last; `asideFocused`: the one Esc applies to. */
  const [asides, setAsides] = useState<AsideState[]>([]);
  const [asideFocused, setAsideFocused] = useState<string>();
  /** Titles from subscribe replies: a tab of a session not (yet) in the list, e.g. the page-load hash session. */
  const [titles, setTitles] = useState<Record<string, string>>({});
  const titlesRef = useRef(titles);
  titlesRef.current = titles;
  const [seen, setSeen] = useState<Record<string, Seen>>(loadSeen);
  const seenRef = useRef(seen);
  seenRef.current = seen;
  const [shownActivity, setShownActivity] = useState(loadShownActivity);
  const shownActivityRef = useRef(shownActivity);
  shownActivityRef.current = shownActivity;
  // In-app notifications (GH-158): `notifyRef` takes every event; the choice is per browser and Settings tells this page by event.
  const notifyRef = useRef<(e: Event, live: boolean) => void>(undefined);
  const [inApp, setInApp] = useState(loadInApp);
  // Settings read on connect and from settings_changed (settings-projection.ts).
  /** GH-387: Settings › Orchestration › Notifications from workers. */
  const workerNotices = settingsView?.workerNotices ?? true;
  // Settings › Git: no "modified content" probes of submodules in Changes.
  const ignoreSubmodules = settingsView?.ignoreSubmodules ?? false;
  /** GH-523: Keep computer awake; undefined until settings.get answers or on an older daemon. */
  const computerAwake = settingsView?.computerAwake;
  /** GH-514: Claude in Chrome setting; undefined on a daemon without it. */
  const chromeOn = settingsView?.chromeOn;
  /** GH-690: Settings › Chat › Inline visualizations; a daemon without the setting counts as off. */
  const visualizeOn = settingsView?.visualizeOn ?? false;
  // The session's side reads the file: an uploads path is no project cwd, so the path alone picks a side only when one side runs.
  const visualizeRead = useCallback((path: string, cwd: string) => (client.current?.request<FsReadResult>({ type: "fs.read", path, ...sideArg(cwd) }) ?? Promise.reject(new Error("not connected"))).then((r) => r.content), [sideArg]);
  /** Claude account (GH-615): the setting, the saved token accounts (no tokens) and whether Default is a token of the daemon's environment. */
  const claudeAccount = settingsView?.claudeAccount ?? "";
  const claudeAccounts = settingsView?.claudeAccounts ?? [];
  const claudeEnvToken = settingsView?.claudeEnvToken ?? false;
  /** GH-612: the hub's editors from settings.get. */
  const appEditors = settingsView?.appEditors;
  useEffect(() => {
    const sync = (e: globalThis.Event) => setInApp((e as CustomEvent<boolean>).detail ?? loadInApp());
    window.addEventListener(IN_APP_EVENT, sync);
    return () => window.removeEventListener(IN_APP_EVENT, sync);
  }, []);
  const [pushOn, setPushOn] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string>();
  // Per session, bumped by a notification click: remounts its conversation, which starts scrolled to the bottom.
  const [scrollKeys, setScrollKeys] = useState<Record<string, number>>({});
  const focused = usePageFocused();
  // Narrow screens show one pane; wide screens show the session plus a side panel with changes or files.
  // Per session tab, so switching tabs keeps each one's pane.
  // GH-355: newest first per session tab. The narrow pane is the first entry; each dock area shows its newest pane.
  // GH-381: every selection is also remembered per browser (layout.ts PaneTabs), so a reload reopens on it.
  const [paneHist, setPaneHist] = useState<Record<string, Pane[]>>({});
  const hist = (currentId && paneHist[currentId]) || [];
  const histPane: Pane = hist[0] ?? "session";
  // The remembered tabs: read once at load, then updated by this page's own picks only (another browser tab's picks are not followed).
  const [paneTabs, setPaneTabs] = useState(loadPaneTabs);
  const setPane = (p: Pane) => {
    if (!currentId) return;
    rememberPane(p);
    setPaneTabs((t) => withPane(t, p, loadLayout()));
    setPaneHist((x) => ({ ...x, [currentId]: [p, ...(x[currentId] ?? []).filter((q) => q !== p)] }));
  };
  // GH-381: after a reload the first shown session tab reopens on the last selected pane (narrow: the pane switcher).
  const [restoreTo] = useState(() => loadPaneTabs().narrow);
  const paneRestored = useRef(false);
  useLayoutEffect(() => {
    if (paneRestored.current || !isSession(currentId)) return;
    paneRestored.current = true;
    if (restoreTo && restoreTo !== "session") setPaneHist((x) => (x[currentId] ? x : { ...x, [currentId]: [restoreTo] }));
  }, [currentId]);
  const [panelWidth, setPanelWidth] = useState(480);
  // Wide screens: the side panel can be hidden (Toggle side panel).
  const [panel, setPanel] = useState(() => !loadFlag(PANEL_HIDDEN_KEY));
  useEffect(() => saveFlag(PANEL_HIDDEN_KEY, !panel), [panel]);
  const [fileTree, setFileTree] = useState(() => !loadFlag(FILE_TREE_HIDDEN_KEY));
  useEffect(() => saveFlag(FILE_TREE_HIDDEN_KEY, !fileTree), [fileTree]);
  // Command palette, open on its first page or on a command's page (e.g. the model page).
  const [palette, setPalette] = useState<{ start?: string }>();
  // A user message whose rewind panel the palette asked for, waiting for its SessionPane.
  const [rewindTo, setRewindTo] = useState<string>();
  // A content search hit (palette Messages) the opened session scrolls to once its message is loaded.
  const [revealHit, setRevealHit] = useState<{ sessionId: string; hit: SearchHit; query: string }>();
  /** GH-622: Open of a Back mark (Focus, a reminder card, a push click): the session shows scrolled to the marked reply, its panel focused. */
  const [revealBack, setRevealBack] = useState<{ sessionId: string; partId: string }>();
  /** GH-1075: a row of the Background tasks list asks the session pane to show a run card. */
  const [revealRun, setRevealRun] = useState<{ sessionId: string; callId: string }>();
  const backMarks = useBack();
  const discussions = useDiscussions();
  /** Open of a mark from Focus or a card: a history entry first, so browser Back returns to where it was (open() replaces the entry). */
  const openBackMark = (sessionId: string, partId: string) => {
    history.pushState(null, "", location.href);
    open(sessionId);
    setRevealBack({ sessionId, partId });
  };
  /** Open of a Discussion from Focus: the session shows and its panel scrolls into view (the reply may still be loading: a few frames of retry). */
  const openDiscussionPanel = (sessionId: string, partId: string) => {
    history.pushState(null, "", location.href);
    open(sessionId);
    let n = 0;
    const find = () => {
      const el = [...document.querySelectorAll<HTMLElement>("[data-discussion-panel]")].find((e) => e.dataset.discussionPanel === partId);
      if (el) return void (el.scrollIntoView({ block: "nearest" }), el.focus({ preventScroll: true }));
      if (++n < 40) requestAnimationFrame(find);
    };
    requestAnimationFrame(find);
  };
  // A push click that opened a new window: ?back=<part id>#<session id> (sw.js).
  useEffect(() => {
    const part = new URLSearchParams(location.search).get("back");
    const id = location.hash.slice(1);
    if (!part || !id) return;
    setRevealBack({ sessionId: id, partId: part });
    history.replaceState(null, "", location.pathname + location.hash);
  }, []);
  // Wide screens: the bottom panel shown (GH-354 terminal, GH-355 any pane; the key keeps its name so saved state carries over).
  // Kept per browser across reloads; the daemon's shells outlive the page.
  const [bottomOpen, setBottomOpen] = useState(() => loadFlag(TERMINAL_KEY));
  useEffect(() => saveFlag(TERMINAL_KEY, bottomOpen), [bottomOpen]);
  // OpenCode: 280px by default, resizable when stacked below the side panel.
  const [terminalHeight, setTerminalHeight] = useState(() => loadNumber(TERMINAL_HEIGHT_KEY, 280));
  useEffect(() => {
    try {
      localStorage.setItem(TERMINAL_HEIGHT_KEY, String(terminalHeight));
    } catch {
      // Storage blocked: the height lasts until the page reloads.
    }
  }, [terminalHeight]);
  // GH-355: wide screens place each pane in the side or the bottom panel; narrow screens keep the pane switcher.
  const savedLayout = useLayout();
  // Addon panes (GH-516): the enabled addons' pane views (without `phone: false` ones on a phone) join the layout in memory, in the side panel until the user moves one.
  const phoneNow = usePhone();
  const addonPanes = useMemo(() => paneIdsOf(enabledAddons(addons.addons), phoneNow), [addons.addons, phoneNow]);
  const addonPanesAll = useMemo(() => paneIdsOf(enabledAddons(addons.addons), false), [addons.addons]);
  const layout = useMemo(() => withPanes(savedLayout, addonPanes), [savedLayout, addonPanes]);
  setAddonPaneTitles(paneTitlesOf(enabledAddons(addons.addons)));
  // GH-401: sessions shown in a dock. Their ids stay in `tabs`; every action on the tabs bar reads `strip` (wide: `tabs` without them), never `tabs`.
  const strip = stripOf(lay);
  // Split view (GH-356): two session tabs side by side or stacked; `activeId` stays the current session and the active split shows it (`split` is already followed by the workspace layout).
  // The session area's size: two splits need room for both minimum sizes, else the active one shows alone (the split returns with the space).
  const [area, setArea] = useState<{ w: number; h: number }>();
  const splitFits = !split || !area || !area.w || (split.dir === "row" ? area.w >= 2 * SPLIT_MIN_W + 8 : area.h >= 2 * SPLIT_MIN_H + 8);
  /** Wide with a split, but no room for both: the active split shows alone, with a hint. */
  const splitCramped = lg && !!split && split.ids.includes(activeId!) && !splitFits;
  /** Wide, roomy enough, a split exists and a session or a pane in it shows (the New session tab, Focus page and Git graph suspend it). Both splits are on screen: they count as shown. */
  const splitOn = lg && !!split && split.ids.includes(activeId!) && splitFits;
  // GH-401: the docked sessions that show (set by an effect below, once the docks' state is known) are on screen too: seen, with their Aside popups and notifications.
  const [dockedVisible, setDockedVisible] = useState<string[]>([]);
  const visibleIds = [...(splitOn ? split.ids : [activeId]), ...dockedVisible];
  // A mention from "Add to chat" (the selection menu, Alt+K), a quote (`>`) or a command, waiting for the prompt box to take it.
  const [insert, setInsert] = useState<string>();
  // GH-503: a quote waiting for the prompt box of a docked session.
  const [dockInsert, setDockInsert] = useState<Record<string, string>>({});
  // Quick open, and the file it asks the files panel to open (absolute path).
  const [quickOpen, setQuickOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  /** The selection Find in files opened with (GH-649). */
  const [findQuery, setFindQuery] = useState<string>();
  const [findReplace, setFindReplace] = useState(false);
  const [quickOpenQuery, setQuickOpenQuery] = useState("");
  /** A bare-name file link of a docked session: quick open searches that session's folder. */
  const [quickOpenOwner, setQuickOpenOwner] = useState<{ id: string; cwd: string }>();
  const [openFile, setOpenFile] = useState<{ path: string; line?: number; /** The editor takes the focus (an explicit "open in Files tab", #301). */ focus?: boolean }>();
  // GH-399 file tabs: the tab whose editor takes the focus (`seq` tells a repeat apart), and the Files tree's reveal request (a file, or a breadcrumb folder).
  const [fileFocus, setFileFocus] = useState<{ ref: string; seq: number }>();
  /** Artifact tab titles the daemon told (the reply of artifact.preview) for a part that is not loaded in its view (GH-400). */
  const [artTitles, setArtTitles] = useState<Record<string, string>>({});
  const [treeReveal, setTreeReveal] = useState<{ path: string; seq: number; dir?: boolean }>();
  /** File tree "Show changes": the Changes tab selects this path (`seq` tells a repeat apart). */
  const [changesReveal, setChangesReveal] = useState<{ path: string; seq: number }>();
  // Popup viewer (GH-238): what shows, for which session; `opener` takes the focus back on close.
  const [viewer, setViewer] = useState<ViewerState>();
  // File dialog: the Files tab's editor state in a modal (Pop out, Read cards, file references); it closes when another tab shows, like the viewer.
  const [editors] = useState(() => createEditorStore(() => client.current));
  // `git.repos` (GH-389): asked again after a session list or settings change (seq), and fresh after Reload from disk / Refresh.
  const [reposSeq, setReposSeq] = useState(0);
  const [reposFresh, setReposFresh] = useState(0);
  const editorTabs = useEditorStore(editors).tabs;
  const openFiles = useMemo(() => Object.keys(editorTabs), [editorTabs]);
  const [fileDialog, setFileDialog] = useState<{ opener: HTMLElement | null; owner?: { id: string; cwd: string } }>();
  useEffect(() => (setViewer(undefined), setFileDialog(undefined)), [activeId]);
  const quickOpener = useRef<Element>(null);
  const findOpener = useRef<Element>(null);
  // Title editor: in the sidebar row or in the tab the Rename action came from.
  const [renaming, setRenaming] = useState<{ id: string; in: "list" | "tab"; menu: boolean }>();
  // Session waiting for the delete confirmation.
  const [deleting, setDeleting] = useState<string>();
  // Project cwd whose Remove waits for the confirmation.
  const [removing, setRemoving] = useState<string>();
  // A merged group's Remove: every project of the repository (the confirmation names the count).
  const [removingAll, setRemovingAll] = useState<string[]>();
  const lastRemovingAll = useRef<string[]>(undefined);
  const [closingGroup, setClosingGroup] = useState<{ ids: string[]; name: string }>();
  const lastClosingGroup = useRef({ ids: [] as string[], name: "" });
  if (closingGroup) lastClosingGroup.current = closingGroup;
  // Keeps the name while the dialog fades out.
  const lastRemoving = useRef("");
  // Set on Remove confirm, read by the dialog's final focus.
  const removed = useRef<{ next?: string }>(undefined);
  // Worktree being created for the new-session tab (`project`: the repository's project cwd); `error` once it failed.
  const [worktreeJob, setWorktreeJob] = useState<{ project: string; error?: string }>();
  // Project whose Create worktree modal is open (GH-447).
  const [creatingWt, setCreatingWt] = useState<string>();
  // Worktree waiting for the Remove confirmation; kept while the dialog fades out.
  const [removingWt, setRemovingWt] = useState<RemovingWt>();
  /** Identifies the open remove dialog's status request: a reply of a closed or replaced dialog does nothing. */
  const askToken = useRef<object>(undefined);
  /** Worktrees this page removes now (the dialog's Remove and a running Clean up): their rows show Removing…. */
  const [removingPaths, setRemovingPaths] = useState<Set<string>>(new Set());
  const markRemoving = (path: string, on: boolean) =>
    setRemovingPaths((s) => {
      const n = new Set(s);
      if (on) n.add(path);
      else n.delete(path);
      return n;
    });
  const lastRemovingWt = useRef(removingWt);
  if (removingWt) lastRemovingWt.current = removingWt;
  // Remove worker dialog (GH-358): `project`/`path`: the worker's own worktree when the app may remove it; `text`: its status; `others`: other listed sessions in it.
  const [removingWorker, setRemovingWorker] = useState<{ id: string; name: string; project?: string; path?: string; branch?: string; text?: string; status?: WorktreeStatusResult; others: number; loading: boolean; error?: string }>();
  const lastRemovingWorker = useRef(removingWorker);
  if (removingWorker) lastRemovingWorker.current = removingWorker;
  const [alsoWorktree, setAlsoWorktree] = useState(false);
  // Remove closed workers and Archive idle sessions confirmations; kept while the dialogs fade out.
  const [removingWorkers, setRemovingWorkers] = useState<{ ids: string[]; names: string; title: string }>();
  const lastRemovingWorkers = useRef(removingWorkers);
  if (removingWorkers) lastRemovingWorkers.current = removingWorkers;
  const [archiving, setArchiving] = useState<{ ids: string[]; where: string; days: number }>();
  const lastArchiving = useRef(archiving);
  if (archiving) lastArchiving.current = archiving;
  // Set on Remove worktree confirm: the project whose group toggle takes the focus.
  const removedWt = useRef<string>(undefined);
  if (removing) lastRemoving.current = removing;
  const paletteOpener = useRef<Element>(null);
  const client = useRef<Client>(undefined);
  const setComputer = (on: boolean) => client.current!.request({ type: "settings.set", patch: { power: { keepAwake: on } } }).catch((e) => setError((e as Error).message));
  /** GH-523: Keep screen awake also sets Keep computer awake, when the daemon can; never the reverse. */
  const toggleScreen = () => (awake.toggle(), computerAwake?.supported && void setComputer(!awake.setting.on));
  const statusRef = useRef(status);
  statusRef.current = status;
  const splitOnRef = useRef(false);
  splitOnRef.current = splitOn;
  const listRef = useRef(list);
  listRef.current = list;
  /** Prompts sent while a session's /clear runs: they go to the session the tab follows to (or back to this one when the /clear ends without), keyed by the session they were typed in. */
  const clearQueue = useRef<Record<string, { key: string; text: string; images: string[] }[]>>({});
  /** Open Aside popups, for the closure-held reconnect resubscribe (an Aside nobody holds is deleted by the daemon's idle cleanup). */
  const asidesRef = useRef(asides);
  asidesRef.current = asides;
  const [olderLoading, setOlderLoading] = useState<Record<string, boolean>>({});
  /** The latest closures of what the follow module reports to (it is created once, with the first render's host). */
  const hostFns = useRef({} as Pick<FollowHost, "refreshList" | "readCached" | "replied" | "dropped" | "gone" | "failed" | "error">);
  /** Which sessions this page follows and how (hold, background, resync, paging); `views` mirrors its views. App performs the effects of its events. */
  const [follows] = useState(() =>
    createSessionFollow({
      client: () => client.current,
      listed: (id) => listRef.current.find((s) => s.id === id),
      isLocal: (id) => (sideOfRef.current.sideOf(listRef.current.find((x) => x.id === id)?.cwd ?? infosRef.current[id]?.cwd ?? "") ?? LOCAL_SIDE) === LOCAL_SIDE,
      shownAs: (id) => (hashId() === id ? "hash" : asidesRef.current.some((a) => a.id === id) ? "aside" : ws.get().tabs.includes(id) ? "tab" : undefined),
      hashId: () => hashId(),
      unread: (id) => unreadRef.current.has(id),
      pageVisible: () => document.visibilityState === "visible",
      onScreen: (id) => recNow.current.visibleIds.includes(id),
      refreshList: () => hostFns.current.refreshList(),
      readCached: cache ? (id) => hostFns.current.readCached!(id) : undefined,
      replied: (id, r) => hostFns.current.replied(id, r),
      dropped: (id) => hostFns.current.dropped(id),
      gone: (id) => hostFns.current.gone(id),
      failed: (ids, message) => hostFns.current.failed(ids, message),
      error: (message) => hostFns.current.error(message),
    }),
  );
  useEffect(
    () =>
      follows.onChange(() => {
        setViews(follows.views());
        setOlderLoading(follows.olderLoadingMap());
        setSynced(follows.synced());
      }),
    [],
  );
  /** Session whose prompt box gets the focus once shown (follow()). */
  const refocus = useRef<string>(undefined);
  // Tabs restored from storage, checked against the first session list: a stale one would show "Untitled".
  const restored = useRef<string[] | undefined>(tabs);
  /** True once a session list reply is in (never reset): the tab group keys are final only after it (GH-196). */
  const [listLoaded, setListLoaded] = useState(false);
  const listLoadedRef = useRef(listLoaded);
  listLoadedRef.current = listLoaded;
  /**
   * The list of the view cache is applied (GH-771): it only draws. Audit of every `listLoaded` use, which stays "a real server reply arrived":
   * - `keysFinal` (tab regrouping, never closes): `listShown`; a cached list names the sessions of the tabs, so the strip is grouped before the socket opens.
   * - `showsSkeleton`, `repoProjectKey`, the auto-close effect, the split-partner subscribe effect, `cleanupCtx` (the cleanup rules close unlisted tabs): real `listLoaded`.
   * - Closing a tab by the list (`closeTabs` of a removed project, `staleTabs` forget, guide decision, `follows.listReplied`) lives in `loadList` only; `follows.listFresh()` stays false.
   */
  const [listCached, setListCached] = useState(false);
  const listShown = listLoaded || listCached;
  /** Tabs whose subscribe failed for a reason other than unknown_session: their session never arrives, so they must not keep the group keys from becoming final (GH-201). */
  const [failedTabs, setFailedTabs] = useState<ReadonlySet<string>>(new Set());
  const failedTabsRef = useRef(failedTabs);
  failedTabsRef.current = failedTabs;

  /** The `version` and the session rows of the last applied list: the next request sends the version and gets only the changed rows (GH-767). Not cleared on a reconnect: the daemon holds versions. */
  const listVersion = useRef<string | undefined>(undefined);
  const listRows = useRef<ListResult["sessions"] | undefined>(undefined);
  /** One list request in flight, at most one more queued behind it: concurrent triggers share it (as the daemon's `list()`), so replies cannot arrive out of order. */
  const listFlight = useRef<Promise<void> | undefined>(undefined);
  const listQueued = useRef<Promise<void> | undefined>(undefined);
  function refreshList(): Promise<void> {
    if (!listFlight.current) return (listFlight.current = loadList().finally(() => (listFlight.current = undefined)));
    return (listQueued.current ??= listFlight.current.then(() => ((listQueued.current = undefined), refreshList())));
  }

  /** The last whole list (rows merged), what the view cache keeps. */
  const listFull = useRef<ListResult | undefined>(undefined);

  /**
   * Sets everything a list reply (or the cached list, `gen` undefined) shows. A real reply (`gen`) also closes the tabs of a removed project and decides the guide;
   * the cached list does none of that (and does not reach `follows.listReplied`) (it may be of before a project was removed).
   */
  function applyList(reply: ListResult, sessions: ListResult["sessions"], gen?: number) {
    const { projects, recentProjects = [], permissionModes, engines: listedEngines, sideEngines: listedSideEngines, sides, docker, ssh, cwdSides = {}, origins: listedOrigins = {}, worktrees = {} } = reply;
    if (gen !== undefined) {
      newerThanCache.current = true;
      // A project removed here or by another client: its session tabs close (they would show a session no longer listed).
      // The page-load hash session is kept on the first list (as before the cache): its own subscribe forgets it when unknown, and addProject may add its project.
      const listed = new Set(sessions.map((s) => s.id));
      const first = restored.current !== undefined;
      closeTabs(new Set(listRef.current.filter((s) => !listed.has(s.id) && !projects.includes(projectCwd(s.cwd)) && !(first && s.id === hashId())).map((s) => s.id)));
    }
    setList(sessions.map((s) => ({ ...s, title: cleanTitle(s.title) })));
    setProjects(projects);
    if (gen !== undefined && !guideDecided.current) {
      // The first list of this page decides: a fresh browser on a daemon with no projects gets the tour, anything else is only offered it.
      // A dialog open now (a pairing flow) postpones the decision to the next page load.
      guideDecided.current = true;
      let g = loadGuide();
      if (!g && !document.querySelector('[aria-modal="true"]')) saveGuide((g = decideFirstUse(wasFreshBrowser(), projects.length)));
      guideState.current = g;
      setGuideReady(!!g);
    }
    setRecentProjects(recentProjects);
    setSides(sides);
    setDocker(docker);
    setSsh(ssh);
    setCwdSides(cwdSides);
    setOrigins(listedOrigins);
    setWorktrees(worktrees);
    if (gen !== undefined) setListLoaded(true);
    else setListCached(true);
    if (permissionModes) setNewModes(permissionModes);
    if (listedEngines) setEngines(listedEngines);
    setSideEngines(listedSideEngines ?? {});
  }

  /** `whole`: ask without `since` (a delta that could not be applied). */
  async function loadList(whole = false): Promise<void> {
    const gen = follows.connection();
    try {
      const since = whole ? undefined : listVersion.current;
      const reply = await client.current!.request<ListResult>({ type: "session.list", since: since ?? "" });
      const rows = reply.delta && since !== listVersion.current ? undefined : applyListReply(listRows.current, reply);
      if (!rows) {
        listVersion.current = listRows.current = undefined;
        return loadList(true);
      }
      listRows.current = rows;
      listVersion.current = reply.version;
      const sessions = rows;
      applyList(reply, sessions, gen);
      {
        const { delta: _d, ids: _i, ...plain } = reply;
        listFull.current = { ...plain, sessions };
        saver.current?.markList();
      }
      if (restored.current) {
        // The page-load hash session is left out: its project may be removed (not listed); its own subscribe forgets it when unknown.
        for (const id of new Set(staleTabs(restored.current.filter((id) => id !== hashId()), new Set(sessions.map((s) => s.id))).map(ownerOf))) forget(id);
        restored.current = undefined;
      }
      // A side that became ready asks its failed follows again; live sessions are followed so their unread markers update (background: no hold on the CLI).
      follows.listReplied(gen, sessions, (reply.sides ?? []).filter((x) => x.state === "ready").map((x) => x.id));
    } catch (e) {
      if ((e as Error).message !== "disconnected") setError((e as Error).message);
    }
  }

  /** Puts a cached record into the views, infos and titles (the view stays marked as cached until its first subscribe); only where the session has no view yet. */
  function applyCachedView(id: string, cv: CachedView) {
    if (!follows.seed(id, cv.view)) return;
    savedSeq.current.set(id, cv.view.lastSeq);
    setInfos((i) => (i[id] ? i : { ...i, [id]: cv.info }));
    if (cv.title) setTitles((t) => (t[id] ? t : { ...t, [id]: cv.title }));
  }

  /** A follow of a session that has no view reads its cached view first (a background one is not read at page load), so the subscribe resumes from it. */
  async function readCachedView(id: string) {
    const cv = await cacheGate.current.then(() => cache!.readView(id));
    if (cv) applyCachedView(id, cv);
  }

  /** Page load: reads the cache (at most 300 ms, shown tabs first); undefined when it holds nothing usable (the page starts as without a cache). */
  async function hydrateCache(): Promise<Hydrated | undefined> {
    const sp = ws.get().split;
    const owners = [ws.get().active, ...(sp?.ids ?? []), ...ws.get().tabs, hashId()].filter((t): t is string => !!t && t !== NEW_TAB && t !== FOCUS_TAB).map(ownerOf);
    // A read over the cap is "unknown" (cachedMeta stays undefined, the hello reads the stored meta itself); its late result is drawn only while nothing newer is.
    const onLate = (late: Hydrated) => {
      if (newerThanCache.current || follows.hello()) return;
      cachedMeta.current ??= late.meta;
      flushSync(() => applyHydrated(late));
    };
    const h = await cache!.hydrate({ tokenHash: tokenHash(storedToken() ?? ""), tabIds: [...new Set(owners)], onLate });
    cachedMeta.current = h.meta;
    return h.meta ? h : undefined;
  }

  /** The stored meta for the daemon check at the hello; at most 1 s (a stuck database counts as nothing stored: no clear, the resync goes on). */
  function readMetaCapped(): Promise<CacheMeta | undefined> {
    return Promise.race([cacheGate.current.then(() => cache!.readMeta()), new Promise<undefined>((r) => setTimeout(r, 1000))]).catch(() => undefined);
  }

  /** Draws the cached list and the open tabs' views. */
  function applyHydrated(h: Hydrated) {
    if (h.list) {
      try {
        const reply = JSON.parse(h.list.json) as ListResult;
        if (Array.isArray(reply.sessions) && Array.isArray(reply.projects)) {
          applyList(reply, reply.sessions);
          // The first real request asks only for what changed since this version.
          listRows.current = reply.sessions;
          listVersion.current = String(h.list.version) || undefined;
          listFull.current = reply;
        }
      } catch {
        // A malformed record: no cached list.
      }
    }
    for (const [id, cv] of h.views) applyCachedView(id, cv);
  }

  /** A subscribe reply: what App keeps of it besides the view. */
  function followReplied(id: string, r: SubscribeResult) {
    newerThanCache.current = true;
    setInfos((i) => ({ ...i, [id]: r.session }));
    setFailedTabs((f) => (f.has(id) ? new Set([...f].filter((x) => x !== id)) : f));
    ws.dispatch({ type: "heirReplied", id });
    if (r.title) setTitles((t) => ({ ...t, [id]: cleanTitle(r.title) }));
  }
  /** One toast and one state update for a burst of failed subscribes (a stopped side fails every one of its sessions at once). */
  function followFailed(ids: string[], message: string) {
    setError(message);
    setFailedTabs((f) => (ids.every((x) => f.has(x)) ? f : new Set([...f, ...ids])));
  }
  /** The session has no view any more. */
  function followDropped(id: string) {
    setInfos((i) => without(i, id));
    setFailedTabs((f) => (f.has(id) ? new Set([...f].filter((x) => x !== id)) : f));
  }
  hostFns.current = { refreshList, readCached: cache ? readCachedView : undefined, replied: followReplied, dropped: followDropped, gone: (id) => forget(id), failed: followFailed, error: (m) => setError(m) };

  // A subagent view opened by URL or Back/Forward whose run is only known from aux: load back to its turn once.
  useEffect(() => {
    if (!run || !activeId || olderLoading[activeId]) return;
    follows.revealRun(activeId, run);
  }, [run, activeId, views, olderLoading]);

  /** The tab of session `from` shows session `to` instead, in its place; the active one opens it, its prompt box keeps the focus. */
  function follow(from: string, to: string) {
    if (ws.get().tabs.includes(from)) {
      // The event handler is a closure of the first render: the latest infos come from the updater, the list from its ref.
      setInfos((i) => {
        const old = i[from] ?? listRef.current.find((x) => x.id === from);
        if (i[to] || !old) return i;
        const { cwd, state, model, permissionMode, effort, agent, permissionModes, capabilities } = old;
        return { ...i, [to]: { id: to, cwd, state, model, permissionMode, effort, ...(agent !== undefined && { agent }), permissionModes, capabilities } };
      });
      // The daemon titles an unprompted heir "New session" (the tab shows that, not "Untitled", until the list or the reply).
      setTitles((t) => (t[to] ? t : { ...t, [to]: "New session" }));
    }
    flushClearQueue(from, to);
    const shown = hashId() === from;
    if (shown && document.activeElement && document.activeElement === shownPrompt()) refocus.current = to;
    // The layout moves the tab key, pin, place, dock and split slot to `to`; the shown tab opens it.
    if (shown) openUi(to);
    ws.dispatch({ type: "heir", from, to });
  }

  // A /clear that ended without moving the tab (it failed, or was a no-op): the queued prompts go to the session they were typed in.
  useEffect(() => {
    for (const id of Object.keys(clearQueue.current)) {
      const v = views[id];
      if (v && shownState(v) === "idle" && !clearing(v, optimistic[id])) flushClearQueue(id, id);
    }
  });

  /** Sends the prompts queued during a /clear: the bubble moves from the old session to `to`. */
  function flushClearQueue(from: string, to: string) {
    const queued = clearQueue.current[from];
    if (!queued) return;
    delete clearQueue.current[from];
    for (const q of queued) {
      setOptimistic((o) => dropPending(o, from, q.key));
      sendPrompt(to, q.text, q.images).catch((e: Error) => setError(tr("app.main.promptNotSent", { message: e.message })));
    }
  }

  /** A prompt of the user to session `id`: the bubble shows at once (GH-133); the daemon's user_text replaces it. */
  function sendPrompt(id: string, text: string, images: string[]): Promise<unknown> {
    // Offline, a request would wait for the reconnect with no feedback; the prompt box keeps the text instead.
    if (statusRef.current !== "connected") return Promise.reject(new Error(`the daemon is ${statusRef.current}`));
    const key = pendingKey();
    follows.sent(id);
    setOptimistic((o) => ({ ...o, [id]: addPending(o[id], follows.views()[id], { key, text, images }) }));
    return client.current!.request<PromptResult | undefined>({ type: "session.prompt", sessionId: id, text, images }).then(
      (r) => {
        // The Engine ran the text as its own command (OpenCode /undo): nothing echoes it, the bubble goes.
        if (r?.local) setOptimistic((o) => dropPending(o, id, key));
        return r;
      },
      (e) => {
        setOptimistic((o) => dropPending(o, id, key));
        throw e;
      },
    );
  }

  /** Queued messages (GH-77): the daemon holds them; like sendPrompt, nothing waits for a reconnect. */
  function queueRequest<T = unknown>(msg: Request): Promise<T> {
    if (statusRef.current !== "connected") return Promise.reject(new Error(`the daemon is ${statusRef.current}`));
    return client.current!.request<T>(msg);
  }

  /** `deleted`: removed on purpose (this or another tab), so no "no longer exists" error. */
  function forget(sessionId: string, deleted = false) {
    // Gone from the daemon: nothing of it stays in the view cache.
    savedSeq.current.delete(sessionId);
    if (cache) void cacheGate.current.then(() => cache.remove(sessionId));
    // An Aside deleted elsewhere (another tab closed it): its popup goes.
    setAsides((a) => (a.some((x) => x.id === sessionId) ? a.filter((x) => x.id !== sessionId) : a));
    follows.drop(sessionId, { unsubscribe: false });
    setOptimistic((o) => without(o, sessionId));
    setList((l) => l.filter((s) => s.id !== sessionId));
    forgetArtifactSelection(sessionId);
    delete clearQueue.current[sessionId];
    // Its pane tabs go with it (its file tabs go back to Files through the effect on `tabs`); the shown session's neighbour becomes active when it was deleted.
    const before = ws.get().active;
    ws.dispatch({ type: "forget", id: sessionId, deleted });
    if (deleted && ws.get().active && ws.get().active !== before) afterOpen(before);
  }

  /** /btw: the daemon forks `ownerId` into an Aside and sends the question there; the popup shows its timeline from that question. */
  async function openAside(ownerId: string, question: string) {
    if (statusRef.current !== "connected") throw new Error(`the daemon is ${statusRef.current}`);
    const r = await client.current!.request<AsideOpenResult>({ type: "aside.open", sessionId: ownerId, text: question });
    const id = r.session.id;
    setInfos((i) => ({ ...i, [id]: r.session }));
    setTitles((t) => ({ ...t, [id]: cleanTitle(r.title) }));
    setAsides((a) => [...a, { id, ownerId, title: r.title, from: r.from, minimized: false, readOnly: true }]);
    setAsideFocused(id);
    void follows.show(id, { startAt: r.from });
  }
  /** Discussion mode: Discuss on a reply (or a selection of it) opens a draft Point popup; its first question creates the Point (docs/spec.md "Discussion mode"). */
  function startPointDraft(ownerId: string, draft: PointDraft) {
    // One active Discussion per session: another reply asks to end the active one first.
    const active = getDiscussions()[ownerId]?.find((d) => d.state === "active");
    if (active && active.partId !== draft.partId) return setSwitching({ ownerId, draft, id: active.id });
    openPointDraft(ownerId, draft);
  }
  const [switching, setSwitching] = useState<{ ownerId: string; draft: PointDraft; id: string }>();
  function openPointDraft(ownerId: string, draft: PointDraft) {
    const id = `draft:${ownerId}:${Date.now()}`;
    setAsides((a) => [...a, { id, ownerId, title: draft.title, from: "", minimized: false, readOnly: true, draft }]);
    setAsideFocused(id);
  }
  /** The first question of a draft: the daemon forks and the draft popup becomes the Point's popup. */
  async function sendPointDraft(draftId: string, text: string) {
    const a = asidesRef.current.find((x) => x.id === draftId);
    if (!a?.draft) return;
    if (statusRef.current !== "connected") throw new Error(`the daemon is ${statusRef.current}`);
    const r = await client.current!.request<DiscussionPointResult>({ type: "discussion.point", sessionId: a.ownerId, partId: a.draft.partId, title: a.draft.title, text, ...(a.draft.anchor && { anchor: a.draft.anchor }), ...(a.draft.reply && { reply: a.draft.reply }) }).catch((e: RequestError) => {
      throw e.code === "discussion_active" ? new Error(tr("app.discussion.switchTitle")) : e;
    });
    const id = r.session.id;
    setInfos((i) => ({ ...i, [id]: r.session }));
    setTitles((t) => ({ ...t, [id]: cleanTitle(r.point.title) }));
    setAsides((l) => l.map((x) => (x.id === draftId ? { ...x, id, from: r.from, draft: undefined, point: { pointId: r.point.id } } : x)));
    setAsideFocused(id);
    void follows.show(id, { startAt: r.from });
  }
  /** Open discussion on a Point: its popup shows only the Point's own messages (from its first message on). */
  function openPoint(ownerId: string, point: { id: string; sessionId: string; from?: string; title: string }) {
    const known = asidesRef.current.find((x) => x.id === point.sessionId);
    if (known) {
      setAsides((l) => raise(setMinimized(l, point.sessionId, false), point.sessionId));
    } else {
      setAsides((l) => [...l, { id: point.sessionId, ownerId, title: point.title, from: point.from ?? "", minimized: false, readOnly: true, point: { pointId: point.id } }]);
      void follows.show(point.sessionId, { startAt: point.from });
    }
    setAsideFocused(point.sessionId);
  }
  /** Closing a Point popup only hides it: the Point and its session stay (Cancel, Delete point and deleting the owner remove them). */
  function closePointPopup(id: string) {
    setAsides((a) => a.filter((x) => x.id !== id));
    setAsideFocused((f) => (f === id ? undefined : f));
    if (!id.startsWith("draft:")) follows.drop(id);
  }
  const quickCompacting = useRef(new Set<string>());
  /** Sessions whose quick compact runs in place: the prompt box queues messages until it ends. */
  const [compactingIds, setCompactingIds] = useState<ReadonlySet<string>>(new Set());
  /** Quick compact gate of a session: from its live view, else its list state; the Engine decides whether a background task disables it or only asks. */
  const compactGateFor = (id: string, listState?: string) => {
    const caps = capabilitiesOf(listRef.current.find((x) => x.id === id) ?? infos[id] ?? {});
    return quickCompactGate(follows.views()[id], listState, !!caps.quickCompactInPlace, !!caps.quickCompactKeepsTasks);
  };
  const [compactConfirm, setCompactConfirm] = useState<string>();
  /** Quick compact entry (menu, slash command): refused while a turn runs; asks first when a background task would keep reporting to the source. */
  async function requestQuickCompact(sourceId: string) {
    const gate = compactGateFor(sourceId, listRef.current.find((x) => x.id === sourceId)?.state);
    if (gate === "turn") throw new Error(tr("app.quickCompact.turnRunning"));
    if (gate === "task") throw new Error(tr("app.quickCompact.taskRunning"));
    if (gate === "background") return setCompactConfirm(sourceId);
    return quickCompact(sourceId);
  }
  /** Quick compact: the daemon digests `sourceId` into a new session on the same Engine; it opens like a created one. */
  async function quickCompact(sourceId: string) {
    if (statusRef.current !== "connected") throw new Error(`the daemon is ${statusRef.current}`);
    // One at a time per source: a second click would make a second session (an over-cap run can take minutes).
    if (quickCompacting.current.has(sourceId)) return;
    quickCompacting.current.add(sourceId);
    const inPlace = !!capabilitiesOf(listRef.current.find((x) => x.id === sourceId) ?? infos[sourceId] ?? {}).quickCompactInPlace;
    if (inPlace) setCompactingIds((s) => new Set(s).add(sourceId));
    setToast(tr("app.quickCompact.opening"));
    try {
      const r = await client.current!.request<QuickCompactResult>({ type: "session.quickCompact", sessionId: sourceId }, { timeoutMs: 0 });
      const outcome = quickCompactOutcome(r, sourceId);
      const text = () => outcome.toast.map((t) => tr(t.key as never, t.params as never)).join(" ");
      // In place: the same session, its card is already in the timeline; nothing to open.
      if (outcome.layout === "inPlace") return setToast(text());
      setInfos((i) => ({ ...i, [r.session.id]: r.session }));
      await refreshList();
      if (outcome.layout === "replace" && ws.get().tabs.includes(sourceId)) follow(sourceId, r.session.id);
      else if (outcome.layout === "beside") {
        // The source still gets a background task's report: its tab goes into a split beside the new session (not shown below the split width: the tab stays in the strip).
        openUi(r.session.id);
        if (ws.dispatch({ type: "openBeside", id: r.session.id, source: sourceId }).applied) focusSplitContent(r.session.id);
      } else open(r.session.id);
      setToast(text());
    } catch (e) {
      closeToast();
      throw e;
    } finally {
      quickCompacting.current.delete(sourceId);
      if (inPlace)
        setCompactingIds((s) => {
          const n = new Set(s);
          n.delete(sourceId);
          return n;
        });
    }
  }
  function closeAside(id: string) {
    setAsides((a) => a.filter((x) => x.id !== id));
    setAsideFocused((f) => (f === id ? undefined : f));
    follows.drop(id);
    client.current?.request({ type: "aside.close", sessionId: id }).catch((e) => setError((e as Error).message));
  }
  /** Keep as session: the popup becomes a tab; the view and subscription stay, `loadOlder` brings the copied history on scroll up. */
  async function keepAside(id: string) {
    try {
      await client.current!.request({ type: "aside.keep", sessionId: id });
    } catch (e) {
      return setError((e as Error).message);
    }
    setAsides((a) => a.filter((x) => x.id !== id));
    setAsideFocused((f) => (f === id ? undefined : f));
    open(id);
    void refreshList();
  }
  /** Brings an Aside popup forward (Focus "open"): its owner tab shows, the popup is restored and on top. */
  function showAside(id: string) {
    const a = asides.find((x) => x.id === id);
    if (!a) return;
    setAsides((l) => raise(setMinimized(l, id, false), id));
    setAsideFocused(id);
    open(a.ownerId);
  }

  /** Performs an effect of the workspace layout (the store commits its state first, so this reads the new one through `ws.get()`). */
  function performLayout(e: WorkspaceEffect) {
    if (e.type === "show") void follows.show(e.id, e.explicit ? { addProject: !follows.views()[e.id] || !listRef.current.some((x) => x.id === e.id) } : undefined);
    else if (e.type === "ensure") follows.ensure(e.id);
    else if (e.type === "background") void follows.background(e.id);
    else if (e.type === "drop") follows.drop(e.id);
    else if (e.type === "url") e.push ? history.pushState(null, "", e.hash!) : history.replaceState(null, "", e.hash ?? location.pathname + location.search);
    else if (e.type === "tabOpened") requestAnimationFrame(tabOpened);
    else if (e.type === "revealDock") (e.area === "side" && setBottomMax(false), openArea(e.area));
    else setError(tr("app.main.sessionGone"));
  }

  /** The UI part of an open: the error line clears and the phone drawer closes (the Focus page starts without a selected request). */
  function openUi(id: string | undefined) {
    setError(undefined);
    setDrawer(false);
    if (id === FOCUS_TAB && ws.get().active !== FOCUS_TAB) setFocusSel(undefined);
  }
  /** After a layout step that may have opened another tab (a close, an Undo, a dock): the same UI part as an open. */
  function afterOpen(before: string | undefined) {
    if (ws.get().active !== before) {
      setError(undefined);
      setDrawer(false);
    }
  }

  /** Opens or focuses a tab; `undefined` shows no tab. Only a session tab goes into the URL hash. The layout rules (docks, split, hash, subscribe) are the workspace layout's. */
  function open(id: string | undefined, keepHash = false) {
    openUi(id);
    ws.dispatch({ type: "open", id, fromUrl: keepHash });
  }

  /** Makes the split showing `id` the active one. */
  function focusSplit(id: string) {
    const before = ws.get().active;
    ws.dispatch({ type: "focusSplit", id });
    if (ws.get().active !== before) setError(undefined);
  }

  /** Split right / Split down: `t` goes to a new split in the direction, focus moves there. */
  function splitTab(t: string, dir: SplitDir, before = false) {
    if (!ws.dispatch({ type: "split", id: t, dir, before }).applied) return;
    openUi(undefined);
    focusSplitContent(t);
  }

  /** A tab dropped on the middle of a split: it shows there (a tab shown in the other split swaps with it). */
  function showInSplit(t: string, i: number) {
    setError(undefined);
    if (!ws.dispatch({ type: "placeInSplit", id: t, at: i }).applied) return setDrawer(false);
    focusSplitContent(t);
  }

  /** Join splits: one session shows again, the active one. */
  function joinSplits() {
    ws.dispatch({ type: "joinSplits" });
  }

  /** Opens the subagent view of `id` in the active session tab, or its session view; a history entry each, so browser Back returns. */
  async function openRun(sessionId: string, id?: string) {
    // A run that is only known from the agent map (its turn is not loaded): load back to its turn first, so its children are there.
    const v = follows.views()[sessionId];
    if (id && v && !v.parts.has(id) && partOf(v, id)) await follows.loadOlder(sessionId, { until: id });
    ws.dispatch({ type: "showRun", session: sessionId, run: id });
  }

  // Browser Back / Forward between session and subagent views.
  useEffect(() => {
    const onPop = () => {
      const tab = hashTab();
      if (tab) {
        openUi(tab);
        // A link to a session: it opens at the bottom, also when its tab is open and scrolled up (like a notification click).
        setScrollKeys((k) => ({ ...k, [tab]: (k[tab] ?? 0) + 1 }));
      }
      ws.dispatch({ type: "url", tab, run: runFromHash(location.hash) });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /** Closes the tab; the session stays in the sidebar. A live session is followed in the background only (its CLI closes after the idle time), any other is unsubscribed. */
  // The layout reads its own latest state: a close can run from a timer of an earlier render (a swipe's slide-out), after another close.
  function close(id: string): boolean | void {
    dockCtls.current.delete(id);
    if (kindOf(id) === "file") {
      if (!askDirtyFiles([id]).length) return false;
      if (editors.get().tabs[pathOf(id)!]?.item) editors.discard([pathOf(id)!]);
    }
    const before = ws.get().active;
    ws.dispatch({ type: "close", id });
    afterOpen(before);
  }

  /** A close from the phone switcher (swipe or Delete on a row): the toast offers Undo for that exact tab; the New session tab has nothing to reopen. */
  function closeFromList(id: string) {
    const title = tabLabel(id);
    const wasActive = ws.get().active === id;
    if (close(id) === false) return;
    if (id === NEW_TAB) return;
    setToast({
      message: tr("app.main.closed", { title }),
      action: {
        label: tr("app.main.undo"),
        onClick: () => {
          if (!existsTab(id)) return;
          // Back in place; it becomes the shown tab only if it was the one shown when swiped away. A tab that was not shown is held again like any open tab.
          if (wasActive) openUi(id);
          ws.dispatch({ type: "restore", id, show: wasActive });
        },
      },
    });
  }

  /** Closes the tabs of a group in one step; each lands on the closed stack in strip order, so Reopen closed tab brings the last one back first. Returns what closed, with the old indexes. */
  function closeGroup(ids: string[], asked = false) {
    if (!asked) ids = askDirtyFiles(ids);
    editors.discard(ids.flatMap((id) => (kindOf(id) === "file" && editors.get().tabs[pathOf(id)!]?.item ? [pathOf(id)!] : [])));
    const before = ws.get().active;
    const { closed } = ws.dispatch({ type: "closeMany", ids });
    afterOpen(before);
    return closed!;
  }

  /** File tabs (GH-399) with unsaved edits ask once for all of `ids`; Cancel keeps those tabs. Returns the ids that may close. */
  const dirtyFiles = (ids: string[]) =>
    ids.filter((id) => {
      const t = kindOf(id) === "file" ? editors.get().tabs[pathOf(id)!] : undefined;
      return !!t && isDirty(t);
    });
  const dirtyFileCount = (ids: string[]) => dirtyFiles(ids).length;
  function askDirtyFiles(ids: string[]): string[] {
    const dirty = dirtyFiles(ids);
    if (!dirty.length) return ids;
    const text = dirty.length === 1 ? tr("app.main.discardOne", { name: baseName(pathOf(dirty[0]!)!) }) : tr("app.main.discardMany", { count: dirty.length });
    return confirm(text) ? ids : ids.filter((id) => !dirty.includes(id));
  }

  /** Close group (chip menu, middle click, Delete on the chip, the command): a group of 2 or more tabs asks first, a single tab closes at once. */
  function requestCloseGroup(key: string, ids: string[]) {
    const own = ids.filter((id) => id !== NEW_TAB && strip.includes(id) && !pinnedSet.has(id));
    if (own.length < 2) return closeGroup(own);
    const g = tabGroup(sessionOf(own[0]!)?.cwd, grouping, worktrees, tabMerge);
    setClosingGroup({ ids: own, name: `${g.label || projectName(key)}${g.sub ? ` (${g.sub})` : ""}` });
  }

  /** Close others / to the right / all / other groups (GH-359): no question (the sessions keep running), one toast with Undo for all of them. */
  function closeSeveral(ids: string[], message?: (n: number, title: string | undefined) => string, onUndo?: () => void) {
    ids = askDirtyFiles(ids).filter((id) => ws.get().tabs.includes(id));
    if (!ids.length) return;
    const wasActive = ws.get().active;
    const one = ids.length === 1 ? ids[0] : undefined;
    const title = one && (one === NEW_TAB ? tr("app.main.newSession") : tabLabel(one));
    const entries = closeGroup(ids, true);
    // A toast still showing with its Undo (an earlier cleanup close) is not replaced: one toast, Undo restores both sets.
    const prev = undoToast.current;
    const joined = prev && toastRef.current?.key === prev.key && toastRef.current.action ? prev.parts : [];
    const parts = [...joined, { entries, wasActive, onUndo }];
    const total = parts.reduce((n, p) => n + p.entries.length, 0);
    setToast({
      message: joined.length ? tr("app.main.closedTabs", { count: total }) : message ? message(entries.length, title) : one ? tr("app.main.closed", { title: title ?? "" }) : tr("app.main.closedTabs", { count: entries.length }),
      action: {
        label: tr("app.main.undo"),
        onClick: () => {
          // A cleanup during the toast's exit must not join a set that is back already.
          if (undoToast.current?.parts === parts) undoToast.current = undefined;
          // A layout change (Plan back in the main area) first, so the restored pane tabs find their home.
          for (const p of parts) p.onUndo?.();
          const before = ws.get().active;
          // Latest set first, each on the list the previous step produced; the tab that was shown comes back shown, the others are held again like any open tab.
          const { restored } = ws.dispatch({ type: "undoClose", parts: parts.map((p) => ({ entries: p.entries, wasActive: p.wasActive })) });
          // Undo counts as use: the restored tabs must not be auto-closed again at once.
          setUsed((u) => stampUsed(u, restored!, Date.now()));
          afterOpen(before);
        },
      },
    });
    undoToast.current = { key: toastKey.current, parts };
  }

  /** Clean up tabs (GH-378): what the rules know about each open tab, read at call time (refs), so a click acts on the current state. */
  function tabFacts(): TabFacts[] {
    const drafts = draftKeys();
    // Another window of this browser may have shown a tab since: the newer stamp counts.
    const stored = loadUsed();
    const usedAt = (id: string) => Math.max(usedRef.current[id] ?? 0, stored[id] ?? 0) || undefined;
    const shown = loadShownActivity();
    const shownAt = (id: string) => (shownActivityRef.current[id] ?? shown[id]) === undefined ? undefined : Math.max(shownActivityRef.current[id] ?? 0, shown[id] ?? 0);
    // GH-401: the strip only; a docked session is no target of Clean up tabs or the auto-close.
    return stripOf(ws.get()).map((id) => {
      if (id === NEW_TAB) return { id, unread: false, draft: drafts.has(NEW_TAB_DRAFT), listed: true, archived: false, worker: false, transcript: false, busy: false, lastUsed: usedAt(id) };
      // A pane tab: no state of its own, so "idle" and "finished" never close it; an archived or deleted owner and the unused rules do.
      if (isPaneRef(id)) {
        const owner = listRef.current.find((s) => s.id === ownerOf(id));
        // A file tab with unsaved edits is a draft: no rule closes it (GH-399).
        const fileTab = kindOf(id) === "file" ? editors.get().tabs[pathOf(id)!] : undefined;
        return { id, unread: false, draft: !!fileTab && isDirty(fileTab), listed: !!owner || isStandalone(id), archived: !!owner?.archived, worker: false, transcript: false, busy: false, loading: !follows.listFresh(), lastUsed: usedAt(id) };
      }
      const item = listRef.current.find((s) => s.id === id);
      const v = follows.views()[id];
      // A view not replayed yet reads idle: the list state (running, needs input) still protects the tab.
      const busyList = item?.state === "running" || item?.state === "needs_input";
      // Not loaded in this daemon run: no queue, continue, request or attention seq exists; unread comes from the list's lastActivity.
      // A restored session that is idle and not live is not followed either: no view, same facts as a closed one.
      const closed = !v && !!item && !followed(item);
      // A failed subscribe: no view, or one that may be of an earlier daemon run.
      const failed = failedTabsRef.current.has(id);
      // Disconnected or resubscribing: the view may be of an earlier daemon run, the new one is on its way.
      const stale = !!v && (statusRef.current !== "connected" || follows.resyncing(id));
      const read = item && (v || closed) ? tabUnread(v, seenRef.current[id], item.lastActivity, shownAt(id)) : undefined;
      return { id, state: busyList ? item.state : (tabState(v) ?? item?.state), loading: !follows.listFresh() || (!!item && !failed && (stale || (!v && !closed))), unknown: failed || (!!item && (!!v || closed) && read === undefined), unread: unreadRef.current.has(id) || read === true, draft: drafts.has(id), listed: !!item, archived: !!item?.archived, worker: !!item?.coordinatorId, transcript: !!item?.transcript, busy: !!v?.queue?.items.length || v?.continueAt !== undefined, lastUsed: usedAt(id) };
    });
  }
  const cleanupCtx = (): CleanupContext => ({ activeId: ws.get().active, shown: splitOnRef.current && ws.get().split ? new Set(ws.get().split!.ids) : undefined, pinned: new Set(ws.get().pinned), listLoaded: listLoadedRef.current, now: Date.now() });
  /** Runs one cleanup rule over the strip, or over `scope` (Clean up group); safety is re-checked now, not taken from the menu's counts. */
  function cleanUp(rule: CleanupRule, scope?: string[]) {
    const ids = cleanupTargets(rule, tabFacts(), cleanupCtx(), scope && new Set(scope));
    if (!ids.length) return setToast(tr("app.main.noTabsToClose"));
    closeSeveral(ids);
    offer("autoClose", { autoClose: recNow.current.autoClose, n: count("cleanups") }, () => changeAutoClose("1d"));
  }
  const cleanupInfo = (scope?: string[]) => buildCleanupMenu(tabFacts(), cleanupCtx(), scope && new Set(scope));

  /** Tab menu commands (GH-359) of tab `id`. */
  function tabCommand(id: string, c: TabCommand) {
    const kind = c === "closeOthers" ? "others" : c === "closeRight" ? "right" : c === "closeAll" ? "all" : undefined;
    if (kind) {
      const targets = closeTargets(stripOf(ws.get()), pinnedSet, id, kind);
      const activeGone = !!ws.get().active && targets.includes(ws.get().active!);
      closeSeveral(targets);
      // Close others keeps the clicked tab: it takes over (VS Code), not a pinned neighbour.
      if (kind === "others" && activeGone) open(id);
    } else if (c === "pin" || c === "unpin") togglePin(id);
    else if (c === "reopen") reopenClosed();
    else if (c === "copyId") copyText(id, "session ID");
    else if (c === "copyCwd") copyText(sessionOf(id)?.cwd, "cwd path");
    else if (c === "reveal") revealTab(id);
    else if (c === "splitRight" || c === "splitDown") splitTab(id, c === "splitRight" ? "row" : "col");
    else if (c === "moveSide" || c === "moveBottom") isPaneRef(id) ? move(kindOf(id) as PaneId, c === "moveSide" ? "side" : "bottom") : dockSession(id, c === "moveSide" ? "side" : "bottom");
    else if (c === "moveToFiles") moveToFiles(id);
    else if (c === "moveToArtifacts") moveToArtifacts(id);
    else if (c === "revealInFiles") revealInFiles(id);
    else if (c === "copyPath") (count("copyPath"), copyText(pathOf(id), "path"));
    else if (c === "copyRel") copyText(pathOf(id) && relPath(pathOf(id)!, cwdOfOwner(ownerOf(id)) ?? ""), "relative path");
    else if (isExternalId(c)) openExternal?.run(pathOf(id) ?? "", externalHow(c), cwdOfOwner(ownerOf(id)) ?? "");
    else if (c === "goToSession") (open(ownerOf(id)), focusShownPrompt(ownerOf(id)));
  }

  /** Pin or unpin a session tab: it moves to the end of its group's pinned block, or right after the block. */
  function togglePin(id: string) {
    ws.dispatch({ type: "pin", id, on: !ws.get().pinned.includes(id) });
  }

  /** GH-612, GH-1021: for every paired browser (the app starts on the daemon machine), against a daemon that lists editors (older ones lack the request). */
  const openExternal: OpenExternal | undefined = appEditors
    ? { editors: appEditors, canOpen: (cwd) => canOpenSide(sideOf.sideOf(cwd)), isLocal: (cwd) => sideOf.sideOf(cwd) === LOCAL_SIDE, run: (path, how, cwd) => void client.current?.request({ type: "fs.openExternal", path, cwd, with: how }).catch((e: RequestError) => setToast(e.code === "open_failed" && appEditors.find((x) => x.id === how) ? tr("files.menu.openFailed", { app: appEditors.find((x) => x.id === how)!.label, reason: e.message }) : e.message)) }
    : undefined;

  /** Copies to the clipboard, which the browser offers on HTTPS and localhost only. */
  function copyText(text: string | undefined, what: string) {
    const fail = () => setToast(copyFailText(text));
    if (!text || !navigator.clipboard) return fail();
    navigator.clipboard.writeText(text).then(() => setToast(tr(what === "session ID" ? "app.main.copiedSessionId" : what === "cwd path" ? "app.main.copiedCwd" : what === "path" ? "app.main.copiedPath" : "app.main.copiedRelativePath")), fail);
  }

  /** Reveal in sidebar: shows the tab's session, shows the sidebar (the drawer below md), then the sidebar runs Select active session with focus. */
  function revealTab(id: string) {
    if (id !== ws.get().active) open(id);
    if (wide(768)) setSidebar(true);
    else setDrawer(true);
    setRevealSeq((n) => n + 1);
  }

  // Saves of the view cache (GH-771): a view 2 s after its last change, the list 1 s after it was applied, everything dirty when the page goes to the background.
  useEffect(() => {
    if (!cache) return;
    const openTabsByUsed = () => {
      const stored = loadUsed();
      const at = (id: string) => Math.max(usedRef.current[id] ?? 0, stored[id] ?? 0);
      return [...new Set(ws.get().tabs.filter((t) => t !== NEW_TAB && t !== FOCUS_TAB).map(ownerOf))].sort((a, b) => at(b) - at(a));
    };
    const s = createSaveScheduler({
      saveViews: (ids) => {
        const entries = ids.flatMap((id) => {
          const view = follows.views()[id];
          const item = listRef.current.find((x) => x.id === id);
          const info = infosRef.current[id] ?? item;
          return view && info ? [{ id, view, info, title: titlesRef.current[id] ?? item?.title ?? "" }] : [];
        });
        if (entries.length) void cacheGate.current.then(() => cache.saveViews(entries, { openTabsByUsed: openTabsByUsed() }));
      },
      saveList: () => {
        const full = listFull.current;
        if (full) void cacheGate.current.then(() => cache.saveList(JSON.stringify(full), full.version ?? "", { openTabsByUsed: openTabsByUsed(), listedIds: full.sessions.map((x) => x.id) }));
      },
    });
    saver.current = s;
    const flush = () => s.flushAll();
    const onHidden = () => document.visibilityState === "hidden" && s.flushAll();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHidden);
      s.dispose();
      saver.current = undefined;
    };
  }, []);
  // A view whose lastSeq moved is dirty (identity alone is not enough: a settings-only change keeps the seq).
  useEffect(() => {
    const s = saver.current;
    if (!s) return;
    for (const [id, v] of Object.entries(views)) {
      if (savedSeq.current.get(id) === v.lastSeq) continue;
      savedSeq.current.set(id, v.lastSeq);
      if (v.lastSeq > 0 || v.order.length) s.markView(id);
    }
  }, [views]);

  // The page reads the view cache first (at most 300 ms), then connects; the cached state is committed before any socket event.
  useEffect(() => {
    let off = false;
    let stop: (() => void) | undefined;
    const go = (h?: Hydrated) => {
      if (off) return;
      stop = connectApp();
      // Committed in this same task, right after connect() (the client exists for what the cached render mounts): no socket event can run before it, so the cached view
      // is in the DOM before "connected"; a plain setState would let a fast socket open batch "connected" into the first cached render.
      if (h) flushSync(() => applyHydrated(h));
    };
    if (cache) hydrateCache().then(go, () => go());
    else go();
    return () => {
      off = true;
      stop?.();
    };
  }, []);
  /** GH-722: the usage of an account turns to a hit limit (the previous status is read from the same stream); offered while a Session of that account shows. */
  function noteStatus(key: string, u: PlanUsage | null) {
    if (u?.status === "rejected" && planStatus.current[key] !== "rejected" && key === acctShownKey.current) offer("switchAccount", { accounts: recNow.current.accounts }, () => {
      // The plan meter's popover holds the switcher; without a meter, Settings opens on the Claude account group.
      const meter = document.querySelector<HTMLElement>('[data-testid="plan-meter"]');
      if (meter) meter.click();
      else (setSettingsOpen(true), saveSettingsGroup("engines"));
    });
    planStatus.current[key] = u?.status;
  }
  /** The connection and everything hanging off it; returns the teardown. */
  function connectApp(): () => void {
    const c = connect({
      // One task applies every event received since the last one: one render for the batch, the side rules per event in arrival order.
      onEvents: (es: Event[]) => perform(follows.apply(es)),
      onSessionsChanged: (m) => {
        setReposSeq((n) => n + 1);
        if (m.deleted) forget(m.deleted, true);
        void refreshList();
      },
      onPlanUsage: (u) => (noteStatus(globalKey.current, u), setPlan(u)),
      onAccountUsage: (key, u) => (noteStatus(key, u), setAccountUsage((m) => ({ ...m, [key]: u }))),
      onProvidersChanged: catalogue.providersChanged,
      onSettingsChanged: (m) => (publishSettings(m.settings, "changed"), setSettingsView((v) => applySettingsChanged(v, m)), setSettingsChanged((n) => n + 1), setReposSeq((n) => n + 1)),
      onUpdate: (m) => setUpdate((u) => nextUpdate(u, m)),
      onStale: (note) => staleDismissed.current !== note && setStale(note),
      // Not on the page's first connection: the offer comes from a reconnect or the next time the page shows.
      onSlept: () => ((slept.current = true), follows.connection() > 1 && recNow.current.keepAwake()),
      onConfigChanged: (m) => {
        if (m.kind === "addons") return setAddonsRev((n) => n + 1);
        // The Claude login or account changed: the daemon dropped its model list.
        if (m.kind === "models") return void c.request<ModelsResult>({ type: "models.list" }).then((r) => catalogue.setDaemonList(r.models), () => {});
        setConfigChanged((c) => ({ ...c, [m.cwd]: (c[m.cwd] ?? 0) + 1 }));
        setReloadFailed((f) => nextReloadFailed(f, m.reloadFailed));
      },
      onOpen: (hello) => {
        // Clean up tabs (GH-378): every session tab is "loading" until this connection's first list reply. Per-connection resets and the cache-independent
        // requests run now, before the daemon's burst after the hello is handled.
        const gen = follows.opened(hello);
        // The daemon sends its update state right after the connect; a restarted one has none.
        setUpdate(undefined);
        setStale(undefined);
        catalogue.reconnected();
        // Models first: the subscribe replays come before later replies, and the toolbar needs the model names and effort levels.
        c.request<ModelsResult>({ type: "models.list" }).then(
          (r) => catalogue.setDaemonList(r.models),
          (e: Error) => e.message !== "disconnected" && setError(`models: ${e.message}`),
        );
        c.request<SettingsResult>({ type: "settings.get" }).then((r) => (publishSettings(r.settings, "get"), setSettingsView(fromSettingsGet(r)))).catch(() => {});
        // View cache (GH-771): meta of another daemon stored: nothing of the cache applies, the page starts as without a cache. Without a hello (older daemon) nothing is known: keep.
        // An unknown stored meta (the load read timed out or failed) is read now; none stored (a first load) or unreadable: nothing to clear, only the meta is written.
        // Only the resync (list, subscribes, follows) waits for that check.
        if (hello && cache) {
          newerThanCache.current = true;
          const meta = { daemonId: hello.daemonId, tokenHash: tokenHash(storedToken() ?? "") };
          const known = cachedMeta.current;
          const stored = known ? Promise.resolve(known) : readMetaCapped();
          void stored.then((m) => {
            if (gen !== follows.connection()) return;
            cachedMeta.current = { schema: 1, ...meta };
            if (m && m.daemonId !== hello.daemonId) {
              cacheGate.current = cache.clear().then(() => cache.writeMeta(meta));
              savedSeq.current.clear();
              follows.reset();
              setInfos({});
              setTitles({});
              // The cached list's version names a list of another daemon: ask for the whole one.
              listVersion.current = listRows.current = undefined;
            } else void cacheGate.current.then(() => cache.writeMeta(meta));
            resume();
          });
          return;
        }
        resume();
        function resume() {
        // The resync of a reconnect: the list and the shown sessions first; the background views and the repos follow once they settled (GH-760).
        void follows.resync();
        void pushSubscription().then((sub) => {
          setPushOn(!!sub);
          if (sub) sendSubscription(c, sub).catch(() => {});
        });
        }
      },
      onStatus: setStatus,
    });
    client.current = c;
    // Picks up sessions started in the terminal CLI meanwhile.
    const onFocus = () => void refreshList();
    window.addEventListener("focus", onFocus);
    // Notification click (sw.js): open the session at the bottom.
    const onWorkerMessage = (e: MessageEvent) => {
      if (e.data?.type !== "open" || typeof e.data.sessionId !== "string") return;
      const id: string = e.data.sessionId;
      open(id);
      if (typeof e.data.backPart === "string") return setRevealBack({ sessionId: id, partId: e.data.backPart });
      setScrollKeys((k) => ({ ...k, [id]: (k[id] ?? 0) + 1 }));
    };
    navigator.serviceWorker?.addEventListener("message", onWorkerMessage);
    return () => {
      window.removeEventListener("focus", onFocus);
      navigator.serviceWorker?.removeEventListener("message", onWorkerMessage);
      c.close();
    };
  }

  // Listed sessions this page covers with in-app cards: only while in-app notifications are on and the page is focused and visible.
  const coveredKey = inApp && focused ? list.filter((s) => !s.archived).map((s) => s.id).sort().slice(0, 2000).join(",") : undefined;
  // The daemon suppresses pushes for the session a focused, visible tab shows; resent after every reconnect.
  useEffect(() => {
    if (status !== "connected") return;
    const sessionId = focused && isSession(activeId) ? activeId : undefined;
    // One event, one channel: what this page shows as in-app cards needs no push (the Focus page covers every session too).
    const covered = coveredKey === undefined ? undefined : coveredKey.split(",").filter(Boolean);
    client.current!.request({ type: "push.focus", ...(sessionId && { sessionId }), ...(covered && { covered }) }).catch(() => {});
  }, [status, focused, activeId, coveredKey]);

  const activeView = activeId ? views[activeId] : undefined;
  // Every session on screen (both splits) counts as seen.
  const seenKey = visibleIds.map((id) => `${id}:${id ? views[id]?.lastSeq : ""}`).join();
  useEffect(() => {
    if (!focused) return;
    let next = seen;
    for (const id of visibleIds) {
      const v = id ? views[id] : undefined;
      if (id && v && isUnread(v, next[id])) next = { ...next, [id]: seenNow(v) };
    }
    if (next === seen) return;
    setSeen(next);
    saveSeen(next);
  }, [focused, seenKey]);
  // Clean up tabs (GH-378): the list's lastActivity each session on screen had, for its unread state once the daemon no longer holds it.
  const lastActivityOf = (id: string | undefined) => (id && views[id] ? list.find((s) => s.id === id)?.lastActivity : undefined);
  const shownKey = visibleIds.map((id) => `${id}:${lastActivityOf(id)}`).join();
  useEffect(() => {
    if (!focused) return;
    let next = shownActivity;
    for (const id of visibleIds) {
      const at = lastActivityOf(id);
      if (id && at !== undefined && (next[id] ?? -Infinity) < at) next = { ...next, [id]: at };
    }
    if (next === shownActivity) return;
    setShownActivity(next);
    saveShownActivity(next);
  }, [focused, shownKey]);

  // Clean up tabs (GH-378): stamp the tab that was shown and the one that is shown now; a tab without a stamp starts now; closed tabs keep theirs for Undo and Reopen.
  const prevActive = useRef(activeId);
  useEffect(() => {
    setUsed((u) => stampUsed(u, [prevActive.current, activeId], Date.now()));
    prevActive.current = activeId;
  }, [activeId]);
  useEffect(() => {
    const keep = new Set([...tabs, ...closedTabs.map((c) => c.id)]);
    setUsed((u) => pruneUsed(seedUsed(u, tabs, Date.now()), keep));
    setShownActivity((a) => pruneShownActivity(a, keep));
  }, [tabs, closedTabs]);
  useEffect(() => saveUsed(used), [used]);
  useEffect(() => {
    const onVis = () => document.visibilityState === "visible" && setUsed((u) => stampUsed(u, [ws.get().active], Date.now()));
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  useEffect(() => applyTheme(theme), [theme]);

  // GH-378: a view of another daemon run than the seen mark, and a tab of a session not loaded in this run (no view), also count output after the lastActivity this browser last showed.
  // Content-stable: the sidebar rows and tabs re-render when a mark changes, not when an event leaves the marks as they were.
  const unread = useStableValue(new Set(list.filter((s) => (views[s.id] || (!followed(s) && tabs.includes(s.id))) && tabUnread(views[s.id], seen[s.id], s.lastActivity, shownActivity[s.id]) === true).map((s) => s.id)), sameSet);
  const unreadRef = useRef(unread);
  unreadRef.current = unread;
  // Focus (GH-159): every unanswered request; the sidebar row, the Focus tab, the browser tab and the status text all show the same number of sessions.
  const focusList = useMemo(() => (asides.length ? [...list, ...asides.flatMap((a) => (infos[a.id] ? [asideItem(a, infos[a.id]!)] : []))] : list), [list, asides, infos]);
  const waiting = useMemo(() => {
    const w = waitingRequests(focusList, views, firstSeen.current, Date.now());
    for (const x of w) if (!firstSeen.current.has(x.part.id)) firstSeen.current.set(x.part.id, x.since);
    const ids = new Set(w.map((x) => x.part.id));
    for (const id of firstSeen.current.keys()) if (!ids.has(id)) firstSeen.current.delete(id);
    return w;
  }, [focusList, views]);
  const waitingN = waitingCount(waiting);
  /** A permission request or question of the shown session, or a file opened from search, needs the session view or side panel: restore. */
  const needKey = waiting.filter((x) => visibleIds.includes(x.sessionId)).map((x) => x.part.id).join();
  useEffect(() => void (needKey && setBottomMax(false)), [needKey]);
  useEffect(() => void (openFile && setBottomMax(false)), [openFile]);
  useEffect(() => void (activeId === FOCUS_TAB && setBottomMax(false)), [activeId]);
  const appIcon = useAppIcon();
  const appName = useAppName();
  const everWaiting = useRef(false);
  if (waitingN > 0) everWaiting.current = true;
  useEffect(() => {
    document.title = tabTitle(waitingN, appName);
    setAppleTitle(appName);
    setFavicon(faviconHref(waitingN, appIcon));
  }, [waitingN, appIcon, appName]);
  useEffect(() => setAppleTouchIcon(appIcon), [appIcon]);

  // Settings › Notifications owns the switch; its error shows under the row (not in the sidebar).
  // In-app notification cards: live events of sessions this page does not show (docs/spec.md "In-app notifications").
  const [cardNote, setCardNote] = useState<{ card: Card; hint: boolean; at?: number }>();
  const hinted = useRef(false);
  const notify = useNotifications(
    { enabled: inApp, focused, focusPage: activeId === FOCUS_TAB, shown: (id) => visibleIds.includes(id), list, views, workers: workerNotices },
    (card: Card) => {
      // Said once per page load: how to reach the cards without the mouse. The text itself is made at render, with the session's title as the card shows it.
      const hint = !hinted.current && !!specOf("notifications.focus");
      hinted.current = true;
      setCardNote({ card, hint });
    },
  );
  notifyRef.current = notify.observe;
  const noteText = (() => {
    if (!cardNote) return undefined;
    // The card as it is now: one that moved on to its session's next request says that request, not the settled one.
    const card = notify.cards.find((c) => c.sessionId === cardNote.card.sessionId && (c.kind === cardNote.card.kind || (!!c.requestId && !!cardNote.card.requestId))) ?? cardNote.card;
    const s = list.find((x) => x.id === card.sessionId);
    const d = describeCard(card, views[card.sessionId], s?.cwd ?? "");
    const keys = specOf("notifications.focus");
    return cardText({ kind: d.kind, title: s?.title || tr("app.palette.untitled"), body: d.summary }) + (cardNote.hint && keys ? ` ${tr("app.main.notificationsHint", { key: keyText(keys) })}` : "");
  })();
  // The note holds for the count it was said with; another count takes over with the plain count text.
  useEffect(() => setCardNote((n) => (n && n.at === undefined ? { ...n, at: waitingN } : n && n.at !== waitingN ? undefined : n)), [waitingN, cardNote]);
  const [cardFocus, setCardFocus] = useState(0);
  const cardItems: CardItem[] = notify.cards.map((card) => {
    const s = list.find((x) => x.id === card.sessionId);
    const cwd = s?.cwd ?? "";
    return { card, d: describeCard(card, views[card.sessionId], cwd), title: s?.title || tr("app.palette.untitled"), place: cwd ? (worktreeName(cwd, worktrees) ?? projectName(cwd)) : "", cwd: cwd || undefined };
  });
  const cardsNow = useNow(60_000);

  async function togglePush() {
    setPushError(undefined);
    setPushBusy(true);
    try {
      if (pushOn) await disablePush();
      else await enablePush(client.current!);
      setPushOn(!pushOn);
    } catch (e) {
      const m = (e as Error).message;
      setPushError(/blocked/.test(m) ? tr("app.main.pushBlocked") : m);
    } finally {
      setPushBusy(false);
    }
  }

  /**
   * Creates the session in a known project with the chosen start options and sends its first prompt or runs its first bash
   * mode command. Rejects when the session was not created.
   */
  // A session whose first prompt failed: the retry from the new-session tab sends to it instead of creating another.
  const unprompted = useRef<FirstSendState>({});
  // GH-281: the new-session tab's uploads belong to this token until session.create claims them; the next draft gets a new one.
  const draftUpload = useRef(draftToken());
  /** The session tab of a first send the daemon took: the pending bubble, the panels' state and the tab itself move to the session. */
  function finishFirstSend(session: SessionInfo) {
    setOptimistic((o) => movePending(o, session.id));
    // GH-430: the panels keep their state across the first prompt: the Changes diff mode and each area's selected pane carry over to the session.
    const choice = sessionDiffChoice.get(NEW_TAB);
    if (choice) (sessionDiffChoice.set(session.id, choice), sessionDiffChoice.delete(NEW_TAB));
    setPaneHist((x) => {
      if (!x[NEW_TAB]) return x;
      const { [NEW_TAB]: h, ...rest } = x;
      return { ...rest, [session.id]: h };
    });
    openUi(session.id);
    ws.dispatch({ type: "created", id: session.id });
  }
  async function createSession(cwd: string, opts: StartOptions, first: FirstMessage) {
    setError(undefined);
    if (status !== "connected") throw new Error(`the daemon is ${status}`);
    const key = pendingKey();
    const perfMarks = firstSendMarks();
    // A retry is a new send: only its own failure may say the daemon took the message (the auto-open below waits for that).
    unprompted.current.sent = undefined;
    // GH-133: the bubble shows in this commit; the new-session card hides (Activity keeps its prompt box for a failure).
    // A command has no user bubble: its bash card shows once the session tab does.
    if (!("command" in first)) setOptimistic((o) => ({ ...o, [NEW_TAB]: addPending(undefined, undefined, { key, text: first.text, images: first.images }) }));
    let listed = false;
    let done = false;
    try {
      // The new-session tab (and its draft) stays until the first prompt is taken.
      const session = await startSession(client.current!.request, unprompted.current, cwd, { ...opts, draft: draftUpload.current }, first, (s) => {
        follows.sent(s.id);
        setInfos((i) => ({ ...i, [s.id]: s }));
        setOptimistic((o) => (o[NEW_TAB] ? { ...o, [NEW_TAB]: o[NEW_TAB].map((p) => ({ ...p, sessionId: s.id })) } : o));
        // Listed (and so subscribed) before the prompt goes out: its echo can be in the view before the tab switches.
        if (!listed) (listed = true), void refreshList();
      }, () => void (draftUpload.current = rotateDraftToken()), perfMarks);
      finishFirstSend(session);
      done = true;
    } catch (e) {
      setOptimistic((o) => dropPending(o, NEW_TAB, key));
      // The new-session card shows again after this render; its prompt box got the text back.
      requestAnimationFrame(() => newPrompt.current?.focus());
      // Silence from the daemon: check the socket now (a dead one is redialed) and say what happened.
      if (e instanceof Error && e.message === "timed out") {
        client.current?.probe();
        throw new Error(tr("app.firstSend.noAnswer"));
      }
      throw e;
    } finally {
      void refreshList();
      // The marks are reported once per first send, with the ones reached; the tab mark waits for the frame that shows the session tab.
      const report = () => {
        if (settingsView?.perfMonitor) client.current?.request({ type: "perf.client", marks: perfMarks.marks() }).catch(() => {});
      };
      if (done) requestAnimationFrame(() => (perfMarks.mark("firstSend.tab"), report()));
      else report();
    }
  }
  // A first send the daemon took but whose reply was lost (timeout, dropped socket): the session is listed and followed already, and
  // after the reconnect its view holds the message. Then it opens like a successful first send, without sending anything again.
  useEffect(() => {
    const u = unprompted.current;
    // Only while the user is on the new-session tab: it does not pull them away from what they moved to (it opens when they come back).
    const view = u.sent && u.current && activeId === NEW_TAB ? views[u.current.id] : undefined;
    if (!u.current || !view || ![...view.parts.values()].some((p) => p.type === "user_text" || p.type === "bash")) return;
    const session = u.current;
    unprompted.current = {};
    finishFirstSend(session);
    // The new-session box unmounts and saves its restored text on the way: the draft is dropped after that.
    requestAnimationFrame(() => saveDraft(NEW_TAB_DRAFT, ""));
  }, [views, activeId]);

  /** The new-session tab, starting in `cwd`: by default the active session's project, else the newest project. */
  function newSession(cwd?: string) {
    setDraftCwd(cwd ?? (activeId && activeId !== NEW_TAB ? sessionOf(ownerOf(activeId))?.cwd : undefined) ?? draftCwd);
    // A maximized bottom panel would hide the draft.
    setBottomMax(false);
    open(NEW_TAB);
    // autoFocus works only on the first mount; the tab may be open already, hidden. After the render shows it.
    requestAnimationFrame(() => newPrompt.current?.focus());
  }

  async function openProject(path: string, side?: string) {
    const { cwd } = await client.current!.request<ProjectOpenResult>({ type: "project.open", cwd: path, ...(side && { side }) });
    setOpeningProject(false);
    await refreshList();
    newSession(cwd);
  }

  /** New project / Clone repository: the folder is a project now; the dialog closes and a new session starts in it, as after Open project. */
  async function projectAdded(cwd: string) {
    setOpeningProject(false);
    await refreshList();
    newSession(cwd);
  }
  async function createProject({ parent, name, gitInit, side }: { parent: string; name: string; gitInit: boolean; side?: string }) {
    const { cwd } = await client.current!.request<ProjectOpenResult>({ type: "project.create", path: parent, name, gitInit, ...(side && { side }) });
    await projectAdded(cwd);
  }
  async function cloneRepo({ parent, url, name, id, side }: { parent: string; url: string; name: string; id: string; side?: string }, onProgress: (p: CloneProgress) => void) {
    const { cwd } = await client.current!.stream<ProjectOpenResult, CloneProgressMessage>({ type: "project.clone", path: parent, url, name, id, ...(side && { side }) }, ({ line, phase, percent }) => onProgress({ line, phase, percent }));
    await projectAdded(cwd);
  }

  function closeTabs(gone: Set<string>) {
    if (!gone.size) return;
    if (gone.has(ownerOf(hashTab() ?? ""))) openUi(undefined);
    ws.dispatch({ type: "dropOwners", owners: [...gone] });
  }

  /** Removes the project from the list (files and transcripts stay) and closes its session tabs; with it the other added projects of its repository (one sidebar group). */
  async function removeProject(cwd: string, all?: string[]) {
    setError(undefined);
    const roots = all?.length ? all : [cwd];
    const gone = projects.filter((p) => roots.some((r) => repoOf(p, worktrees) === repoOf(r, worktrees)));
    try {
      for (const p of gone.length ? gone : roots) await client.current!.request({ type: "project.remove", cwd: p });
      // Gone at once; the list refresh below scans every transcript and can take seconds.
      setProjects((p) => p.filter((x) => !gone.includes(x) && !roots.includes(x)));
      closeTabs(new Set(list.filter((s) => roots.some((r) => inProject(r)(s))).map((s) => s.id)));
      if (draftCwd && roots.includes(draftCwd)) setDraftCwd(undefined);
      await refreshList();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** Creates a worktree of `project`'s repository and opens the new-session tab in it (prompt held until git is done). */
  async function newWorktree(project: string) {
    if (worktreeJob && !worktreeJob.error) return;
    setError(undefined);
    setWorktreeJob({ project });
    newSession(project);
    try {
      const { path } = await client.current!.request<WorktreeCreateResult>({ type: "worktree.create", cwd: project });
      await refreshList();
      setDraftCwd((d) => (d === project ? path : d));
      setWorktreeJob(undefined);
    } catch (e) {
      setWorktreeJob({ project, error: (e as Error).message });
    }
  }
  const [cleanup, setCleanup] = useState<CleanupScope>();
  // GH-515: the project whose name and icon the Label dialog edits.
  const [labeling, setLabeling] = useState<string>();
  /** A run that outlives its closed dialog reports by toast. */
  const cleanupOpen = useRef(false);
  cleanupOpen.current = cleanup !== undefined;
  const compactGateOf = (s: SessionListItem) => compactGateFor(s.id, s.state);
  const listState = (s: SessionListItem) => (s.coordinatorId ? workerState(s, views[s.id]) : (tabState(views[s.id]) ?? s.state));
  /** The last status of each worktree (warming, remove dialog), and the warm in flight: one at a time, once per 10 s per path. */
  const wtStatus = useRef(new Map<string, WorktreeStatusResult>());
  /** Stable identity: Clean up re-runs its scan (and the fetch) when `request` changes. */
  const cleanupRequest = useCallback(<T,>(m: Request) => client.current!.request<T>(m), []);
  const warmed = useRef({ project: "", path: "", at: 0, scan: "" });
  function warmWorktree(project: string, path: string) {
    const w = warmed.current;
    if (w.path === path && Date.now() - w.at < 10_000) return;
    if (w.scan) void client.current?.request({ type: "worktree.cancel", cwd: w.project, scan: w.scan }).catch(() => {});
    const scan = crypto.randomUUID();
    warmed.current = { project, path, at: Date.now(), scan };
    client.current?.request<WorktreeStatusResult>({ type: "worktree.status", cwd: project, path, scan }).then((st) => wtStatus.current.set(path, st), () => {});
  }
  async function askRemoveWorktree(project: string, path: string) {
    setError(undefined);
    // The dialog opens at once; the status (the cached one meanwhile) fills it in.
    const branch = worktrees[project]?.find((w) => w.path === path)?.branch ?? lastSegment(path);
    const tok = {};
    askToken.current = tok;
    setRemovingWt({ project, path, branch, cached: wtStatus.current.get(path), checking: true });
    try {
      const st = await client.current!.request<WorktreeStatusResult>({ type: "worktree.status", cwd: project, path });
      if (askToken.current !== tok) return;
      wtStatus.current.set(path, st);
      setRemovingWt((c) => (c?.path === path ? { ...c, branch: st.branch, status: st, checking: false } : c));
    } catch (e) {
      if (askToken.current !== tok) return;
      setRemovingWt((c) => (c?.path === path ? { ...c, checking: false, error: (e as Error).message } : c));
    }
  }
  /** Removes in the background: the row shows Removing… until the list refresh drops it; a failure restores it and says why. */
  async function removeWorktree(w: { project: string; path: string; branch?: string; status?: WorktreeStatusResult }) {
    markRemoving(w.path, true);
    try {
      // The counts the user saw: the daemon checks again and refuses (`stale`) when there is more work now.
      const st = w.status;
      const r = await client.current!.request<WorktreeRemoveResult>({ type: "worktree.remove", cwd: w.project, path: w.path, ...(st && { expectSafe: st.safety === "safe", expect: { uncommitted: st.uncommitted, ahead: st.ahead } }) });
      if (r?.ignoredDeleted) setToast(tr("app.main.removedIgnored", { name: w.branch ?? lastSegment(w.path), ignored: ignoredText(r.ignoredDeleted) }));
      if (draftCwd === w.path) setDraftCwd(w.project);
      await refreshList();
    } catch (e) {
      setError(tr("app.main.worktreeNotRemoved", { name: w.branch ?? lastSegment(w.path), message: (e as Error).message }));
    } finally {
      markRemoving(w.path, false);
    }
  }
  /** Settings opened at one group (the Create worktree modal's "Open Settings › Jira"). */
  const openSettingsGroup = (id: string) => (saveSettingsGroup(id), setSettingsOpen(true));
  // The commit box asks for Settings › Git when Generate has no OpenCode model.
  useEffect(() => {
    const open: EventListener = (e) => openSettingsGroup(String((e as unknown as { detail?: string }).detail));
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, open);
  }, []);
  // Settings > About and the palette (docs/spec.md "Updates"): a version found now shows the notice again, even one "Not yet" hid.
  const checkUpdate = async () => {
    const r = await client.current!.request<UpdateCheckResult>({ type: "update.check" });
    const latest = r.latest;
    if (latest) {
      undismissUpdate();
      setUpdate((u) => (u?.version === latest ? u : { version: latest, current: r.current }));
      setUpdateShown((n) => n + 1);
    }
    return r;
  };
  /** Create worktree modal done: a new-session tab in the new worktree. */
  async function openInWorktree(project: string, path: string) {
    setCreatingWt(undefined);
    setError(undefined);
    newSession(project);
    await refreshList();
    setDraftCwd((d) => (d === project ? path : d));
  }

  /** session.setModel, session.setPermissionMode, session.setEffort, session.setAgent: the reply carries the new SessionInfo. */
  async function configure(msg: Extract<Request, { type: "session.setModel" | "session.setPermissionMode" | "session.setEffort" | "session.setAgent" }>) {
    setError(undefined);
    try {
      const before = follows.views()[msg.sessionId]?.permissionMode ?? infos[msg.sessionId]?.permissionMode;
      const { session } = await client.current!.request<SetModelResult>(msg);
      setInfos((i) => ({ ...i, [session.id]: session }));
      // The daemon drops auto to ask when the new model has no auto support.
      if (msg.type === "session.setModel" && before === "auto" && session.permissionMode !== "auto") setToast(autoUnavailable(modelsOf(engineOf(session), session.cwd), session.model));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // The daemon's settlement event updates every tab; `settled: false` means another tab answered first.
  async function respond(requestId: string, answer: PermissionAnswer) {
    setError(undefined);
    try {
      await client.current!.request<RespondResult>({ type: "permission.respond", requestId, ...answer });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function answer(requestId: string, answers: Record<string, string>, choices?: Record<string, string[]>) {
    setError(undefined);
    try {
      await client.current!.request<RespondResult>({ type: "question.respond", requestId, answers, ...(choices && { choices }) });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** Rename, archive and delete; the daemon's `sessions.changed` then updates every tab, this one too. */
  function sessionAction(where: "list" | "tab") {
    return (sessionId: string, a: SessionAction) => {
      setError(undefined);
      if (a === "rename" || a === "rename-inline") return setRenaming({ id: sessionId, in: where, menu: a === "rename" });
      if (a === "delete") return setDeleting(sessionId);
      if (a === "quick-compact") return void requestQuickCompact(sessionId).catch((e: Error) => setError(tr("app.prompt.quickCompactFailed", { message: e.message })));
      if (a === "copy-id") return copyText(sessionId, "session ID");
      if (a === "close-tab") return close(sessionId);
      if (a === "close-worker") return void runWorkers([sessionId], "close");
      if (a === "remove-worker") return void askRemoveWorker(sessionId);
      // The sidebar resolves the bulk actions to worker ids (onWorkers).
      if (a === "close-finished" || a === "remove-closed" || a === "cleanup-workers") return;
      // Shown at once like a rename; a failed archive restores the list.
      setList((l) => patchSession(l, sessionId, { archived: a === "archive" }));
      client.current!.request({ type: "session.archive", sessionId, archived: a === "archive" }).catch((e: Error) => (setError(e.message), void refreshList()));
    };
  }

  function renamed(sessionId: string, title: string | undefined) {
    setRenaming(undefined);
    if (!title) return;
    // Shown at once; a failed rename restores the list title.
    setList((l) => patchSession(l, sessionId, { title }));
    client.current!.request({ type: "session.rename", sessionId, title }).catch((e: Error) => (setError(e.message), void refreshList()));
  }

  /** worker.close / worker.remove per worker (GH-358): a toast when all went through, else the first error and a list refresh. */
  async function runWorkers(ids: string[], a: "close" | "remove") {
    if (!ids.length) return;
    setError(undefined);
    const results = await Promise.allSettled(ids.map((sessionId) => client.current!.request({ type: a === "close" ? "worker.close" : "worker.remove", sessionId })));
    const bad = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    if (bad.length) {
      setError(tr(a === "close" ? "app.main.workersCloseFailed" : "app.main.workersRemoveFailed", { done: ids.length - bad.length, count: ids.length, message: (bad[0]!.reason as Error).message }));
      void refreshList();
    } else setToast(tr(a === "close" ? "app.main.workersClosed" : "app.main.workersRemoved", { count: ids.length }));
  }

  /** Remove worker: asks first; offers the worker's own worktree too when the app may remove it. */
  async function askRemoveWorker(id: string) {
    const w = list.find((s) => s.id === id);
    if (!w) return;
    setError(undefined);
    setAlsoWorktree(false);
    const hit = Object.entries(worktrees).flatMap(([project, rows]) => rows.filter((r) => r.path === w.cwd && rows.find((x) => x.main)?.path === project && removableWorktree(rows, r)).map((r) => ({ project, path: r.path })))[0];
    const others = hit ? list.filter((s) => s.id !== id && s.cwd === hit.path).length : 0;
    setRemovingWorker({ id, name: w.workerName ?? w.title, ...hit, others, loading: !!hit });
    if (!hit) return;
    try {
      const st = await client.current!.request<WorktreeStatusResult>({ type: "worktree.status", cwd: hit.project, path: hit.path });
      if (st.safety === "blocked") setRemovingWorker((c) => (c?.id === id ? { ...c, loading: false, error: tr("app.main.worktreeBlocked", { branch: st.branch, reason: BLOCK_TEXT[st.blocked!] }) } : c));
      else setRemovingWorker((c) => (c?.id === id ? { ...c, loading: false, branch: st.branch, status: st, text: removeWorktreeText(st, { keepsBranch: keepsBranch(worktrees[hit.project], hit.path) }) } : c));
    } catch (e) {
      setRemovingWorker((c) => (c?.id === id ? { ...c, loading: false, error: (e as Error).message } : c));
    }
  }
  async function removeWorker(w: NonNullable<typeof removingWorker>, withWorktree: boolean) {
    setError(undefined);
    try {
      await client.current!.request({ type: "worker.remove", sessionId: w.id });
    } catch (e) {
      return setError((e as Error).message);
    }
    setToast(tr("app.main.workerRemoved", { name: w.name }));
    if (withWorktree && w.project && w.path) await removeWorktree({ project: w.project, path: w.path, status: w.status });
  }

  /** Archive idle sessions older than N days: shown at once; a failed request restores the list. At most 8 requests at a time. */
  async function archiveIdle(ids: string[]) {
    setError(undefined);
    setList((l) => ids.reduce((x, id) => patchSession(x, id, { archived: true }), l));
    const failed: Error[] = [];
    for (let i = 0; i < ids.length; i += 8) {
      const rs = await Promise.allSettled(ids.slice(i, i + 8).map((sessionId) => client.current!.request({ type: "session.archive", sessionId, archived: true })));
      for (const r of rs) if (r.status === "rejected") failed.push(r.reason as Error);
    }
    if (failed.length) {
      setError(tr("app.main.archiveFailed", { done: ids.length - failed.length, count: ids.length, message: failed[0]!.message }));
      void refreshList();
    } else setToast(tr("app.main.archived", { count: ids.length }));
  }

  function deleteSession(sessionId: string) {
    setDeleting(undefined);
    client.current!.request({ type: "session.delete", sessionId }).catch((e: Error) => setError(e.message));
  }

  // A session with a worker (the list flag): its orchestration notices show as chips.
  /** Orchestration links per session, the previous object while equal: memo panes do not re-render on every event. */
  const linksCache = useRef(new Map<string, AgentLinks>());
  const linksOf = (id: string) => {
    const l = sameLinks(linksCache.current.get(id), agentLinks(list, views, id));
    linksCache.current.set(id, l);
    return l;
  };
  const openTabIds = useMemo(() => new Set(tabs), [tabs]);
  const isCoordinator = (id: string) => !!list.find((s) => s.id === id)?.coordinator;
  const sessionOf = (id: string): SessionInfo | undefined => infos[id] ?? list.find((s) => s.id === id);
  const groupOfTab = (id: string) => (id === NEW_TAB ? "" : tabGroup(sessionOf(ownerOf(id))?.cwd, grouping, worktrees, tabMerge).key);
  // The stored list stays grouped by the Tab grouping setting (also once the session cwds arrive), so close, next/previous tab and moves all use the order the strip draws.
  // Regrouped only once every tab's key is final: on partial keys the unknown tabs gather in one group and the damaged order is stored (GH-196).
  const keysFinal = tabKeysFinal(tabs, listShown, (id) => !!sessionOf(id), failedTabs);
  useGroupedTabs(tabs, (t) => void ws.dispatch({ type: "reorder", tabs: t }), groupOfTab, keysFinal, pinnedSet);
  // Every owner of an open pane tab is followed (reload, a closed owner, Undo, Reopen); `follows.ensure` keeps it to one subscribe.
  const ownersKey = [...new Set(tabs.filter((t) => isPaneRef(t) && !isStandalone(t)).map(ownerOf))].sort().join();
  useEffect(() => {
    if (status !== "connected" || !ownersKey) return;
    for (const o of ownersKey.split(",")) follows.ensure(o);
  }, [ownersKey, status === "connected"]);
  const cwdOfOwner = (o: string) => sessionOf(o)?.cwd;
  // A pane tab whose kind has no main-area home (another browser tab moved it, or an older stored value) closes silently,
  // and so does a later tab of an identity that is open already (two stored Files tabs of one folder: another browser tab, an Undo race).
  useEffect(() => {
    const seen = new Set<string>();
    const stray = tabs.filter((t) => {
      const k = kindOf(t);
      if (!k) return false;
      if (!isItem(t) && areaOf(loadLayout(), k as PaneId) !== "main") return true;
      // An addon pane tab whose addon or view is gone or off closes silently (once the list is known).
      if (addonsReady && isAddonPane(k) && !addonPanesAll.includes(k)) return true;
      const id = identityOf(t, cwdOfOwner);
      if (seen.has(id)) return true;
      seen.add(id);
      return false;
    });
    if (stray.length) closeGroup(stray);
  }, [layout, tabs, list, addonsReady, addonPanesAll]);
  const ownerTitle = (o: string) => displayTitle(list.find((s) => s.id === o)?.title || titles[o] || "Untitled");
  /** A pane tab's title: Files and Git graph name the owner's folder ("demo", "demo · feature"), Plan the owner's title. */
  const paneTitle = (ref: string) => {
    const k = kindOf(ref)!;
    if (k === "file") return baseName(pathOf(ref)!);
    if (k === "artifact") {
      const part = views[ownerOf(ref)]?.parts.get(partIdOf(ref)!);
      return (part?.type === "tool_call" && artifactTitle(part)) || artTitles[ref] || tr("app.paneKind.artifact");
    }
    const c = PER_CWD.includes(k) ? cwdOfOwner(ownerOf(ref)) : undefined;
    return paneTabTitle(k, c ? (worktreeName(c, worktrees) ?? projectName(c)) : ownerTitle(ownerOf(ref)));
  };
  /** What a tab is called in toasts. */
  const tabLabel = (id: string) => (isPaneRef(id) ? paneTitle(id) : ownerTitle(id));
  /** A closed or Undo-restored tab can come back: its session is listed, and a pane tab's kind still has the main area as its home. */
  const existsTab = (id: string) => id === NEW_TAB || isStandalone(id) || (listRef.current.some((s) => s.id === ownerOf(id)) && (!kindOf(id) || isItem(id) || areaOf(loadLayout(), kindOf(id) as PaneId) === "main"));
  wsHostFns.current = {
    splitFits: (sp) => !area || !area.w || (sp.dir === "row" ? area.w >= 2 * SPLIT_MIN_W + 8 : area.h >= 2 * SPLIT_MIN_H + 8),
    groupOf: groupOfTab,
    exists: existsTab,
    live: (o) => {
      const state = listRef.current.find((x) => x.id === o)?.state;
      return !!state && state !== "closed" && state !== "error";
    },
    grouped: () => keysFinal,
    perform: performLayout,
  };
  // Auto-close idle tabs (GH-378): only while the page shows, connected, with the list and group keys final; the 60 s tick is cheap, autoCloseDue lets one run through per 15 minutes.
  const autoRan = useRef<number>(undefined);
  // Reassigned each render: the check reads the current tabs, titles and list, the effect below only sets the timer.
  const autoRun = useRef(() => {});
  autoRun.current = () => {
    if (autoClose === "off" || document.visibilityState !== "visible" || !autoCloseDue(Date.now(), autoRan.current)) return;
    autoRan.current = Date.now();
    const ids = autoCloseTargets(tabFacts(), cleanupCtx(), autoClose);
    if (ids.length) closeSeveral(ids, (n, title) => (n === 1 ? tr("app.main.autoClosedOne", { title: title ?? "" }) : tr("app.main.autoClosedMany", { count: n })));
  };
  useEffect(() => {
    if (autoClose === "off" || status !== "connected" || !listLoaded || !keysFinal) return;
    const run = () => autoRun.current();
    run();
    const t = setInterval(run, 60_000);
    document.addEventListener("visibilitychange", run);
    return () => (clearInterval(t), document.removeEventListener("visibilitychange", run));
  }, [autoClose, status, listLoaded, keysFinal]);
  const active = currentId && currentId !== NEW_TAB ? sessionOf(currentId) : undefined;
  // GH-133: a just-created session shows (with its pending prompt) before its subscribe reply.
  // A tab that followed a /clear shows the new session at once too: an empty timeline carrying the old one's settings.
  const heirViews = useMemo(() => Object.fromEntries(Object.entries(heirOf).map(([to, from]) => [to, heirView(views[from])])), [heirOf, views]);
  const viewOf = (id: string) => views[id] ?? heirViews[id] ?? (optimistic[id]?.length ? EMPTY_VIEW : undefined);
  const view = currentId ? viewOf(currentId) : undefined;
  const shown = active && view ? active : undefined;
  /** GH-774: a session tab whose view is on its way shows the skeleton in its place. */
  const loadingTab = (id: string) => isSession(id) && showsSkeleton({ view: !!viewOf(id), listed: !!sessionOf(id), failed: failedTabs.has(id), listLoaded });
  const loadingMain = !paneRef && !!currentId && loadingTab(currentId);
  /** The shown session, or the one loading in the main area (its list item is known): the panels and the phone pane tabs hang off it. */
  const hosted = shown ?? (loadingMain ? active : undefined);
  /** Something fills the main area: a session (or its skeleton), or a pane tab (even while its owner loads). */
  const mainShown = !!shown || !!paneRef || loadingMain;
  // Drag a tab onto the session area (GH-356): an edge splits there, the middle of a split shows the tab in it.
  const splitDrop = useSplitDrop({
    enabled: () => lg && splitContent(ws.get().active),
    dragged: () => (drag ? { pane: drag } : stripDrag && "docked" in stripDrag ? stripDrag : undefined),
    refuse: (d, t) => ("tab" in d ? dropRefusal(ws.get().split, splitOnRef.current, stripOf(ws.get()), ws.get().active, d.tab, t.zone, t.over) : mainRefusal(d, t.zone, t.over)),
    onDrop: (d, t) => {
      if (!("tab" in d)) return runMain(mainDrop(d, t.zone, dropCtx, t.over));
      const id = d.tab;
      if (!stripOf(ws.get()).includes(id)) return;
      if (t.zone !== "center") return splitTab(id, t.zone === "left" || t.zone === "right" ? "row" : "col", t.zone === "left" || t.zone === "top");
      if (ws.get().split && splitOnRef.current && t.over >= 0) return showInSplit(id, t.over);
      open(id);
      focusSplitContent(id);
    },
  });
  const areaRef = useCallback((n: HTMLElement | null) => {
    const off = splitDrop.ref(n);
    if (!n || typeof ResizeObserver === "undefined") return off;
    const ro = new ResizeObserver((es) => {
      const r = es[0]?.contentRect;
      if (r) setArea((a) => (a && a.w === Math.round(r.width) && a.h === Math.round(r.height) ? a : { w: Math.round(r.width), h: Math.round(r.height) }));
    });
    ro.observe(n);
    return () => (off?.(), ro.disconnect());
  }, []);
  // The saved ratio can leave a split under its minimum when the area is small: only the drawn ratio is clamped, the user's ratio returns with the space.
  const drawnRatio = (() => {
    if (!split || !area || !area.w || !splitFits) return split?.ratio ?? 0.5;
    const row = split.dir === "row";
    const total = (row ? area.w : area.h) - 8;
    return ratioFor(split.ratio * total, total, row ? SPLIT_MIN_W : SPLIT_MIN_H);
  })();
  /** Both splits render (a loading session shows its skeleton in its split, GH-774). */
  const splitShown = splitOn && splitShowable(split.ids, { listed: (id) => !!sessionOf(id), ready: (id) => !!viewOf(id) || loadingTab(id) });
  const inSplit = (id: string) => splitShown && split!.ids.includes(id);
  // GH-774: a split partner with no view (restored by a reload, idle, not followed) is asked for, so its skeleton does not stay.
  useEffect(() => {
    if (status !== "connected" || !listLoaded || !splitOn) return;
    for (const id of split.ids) {
      if (id === activeId || !isSession(id) || follows.views()[id] || failedTabsRef.current.has(id) || !sessionOf(id)) continue;
      follows.ensure(id, { hold: true });
    }
  }, [status, listLoaded, splitOn, split?.ids.join("\n"), activeId]);
  /** On screen: in the shown split, else the active tab. */
  const onScreen = (id: string) => (splitShown ? split!.ids.includes(id) : id === activeId);
  const splitProps = (id: string) => ({
    className: `${card} ${id === activeId ? "outline outline-1 -outline-offset-1 outline-ring" : ""}`,
    style: { order: split!.ids[0] === id ? 0 : 2, flex: `${split!.ids[0] === id ? drawnRatio : 1 - drawnRatio} 1 0%` },
    id: `split-${id}`,
    role: "group",
    "aria-label": tr(id === activeId ? "app.main.splitLabelActive" : "app.main.splitLabel", { title: isPaneRef(id) ? tabLabel(id) : list.find((l) => l.id === id)?.title || titles[id] || tr("app.palette.untitled"), n: split!.ids.indexOf(id) + 1 }),
    "data-testid": "split",
    "data-active": id === activeId ? "" : undefined,
    onPointerDownCapture: () => focusSplit(id),
    onFocusCapture: () => focusSplit(id),
  });
  // A tab that followed a /clear typed in the prompt box: the box gets the focus once the session shows (after its subscribe).
  useEffect(() => {
    if (!shown || refocus.current !== shown.id) return;
    refocus.current = undefined;
    requestAnimationFrame(() => shownPrompt()?.focus());
  }, [shown?.id]);
  /** A session tab's pane: the main area's tabs and the Aside popups render it the same way; `o` overrides props (an Aside's). */
  const renderTab = (id: string, s: SessionInfo, v: SessionView, pend: Pending[] | undefined, o: Partial<ComponentProps<typeof SessionPane>> = {}) => (
                      <SessionTab
                        // Outside a split every pane is "active": a tab switch re-renders no pane (GH-51).
                        scrollKey={scrollKeys[id] ?? 0}
                        insert={id === activeId ? insert : undefined}
                        onInserted={() => setInsert(undefined)}
                        rewindTo={id === activeId ? rewindTo : undefined}
                        revealHit={id === revealHit?.sessionId ? revealHit : undefined}
                        onRevealShown={() => setRevealHit(undefined)}
                        revealBack={id === revealBack?.sessionId ? revealBack.partId : undefined}
                        onBackRevealed={() => setRevealBack(undefined)}
                        revealRun={id === revealRun?.sessionId ? revealRun.callId : undefined}
                        onRunRevealed={() => setRevealRun(undefined)}
                        onBack={(m) => client.current!.request(m as never)}
                        onDiscussion={capabilitiesOf(s).fork && !o.aside ? (m) => client.current!.request(m as never) : undefined}
                        onDiscussStart={(d) => startPointDraft(s.id, d)}
                        onOpenPoint={(p) => openPoint(s.id, p)}
                        onNotice={setToast}
                        run={id === activeId ? run : splitShown ? split!.runs?.[id] : undefined}
                        onOpenRun={(r) => openRun(s.id, r)}
                        links={linksOf(id)}
                        onOpenSession={(sid) => open(sid)}
                        onLoadOlder={(opts) => follows.loadOlder(s.id, opts)}
                        loadingOlder={!!olderLoading[s.id]}
                        onStopRun={(subagentId) => client.current!.request({ type: "session.stopSubagent", sessionId: s.id, subagentId })}
                        onBackgroundShell={(toolUseId) => client.current!.request({ type: "session.backgroundShell", sessionId: s.id, toolUseId })}
                        canMoveInline={engineOf(s) === "claude"}
                        onAllowDenied={(toolUseId) => client.current!.request({ type: "session.allowDenied", sessionId: s.id, toolUseId })}
                        onLocalSettingsFile={() => client.current!.request({ type: "session.localSettingsFile", sessionId: s.id }).then((r) => (r as { file: string }).file)}
                        onAlwaysAllowDenied={(toolUseId, scope) => client.current!.request({ type: "session.alwaysAllowDenied", sessionId: s.id, toolUseId, scope })}
                        onRewindShown={() => setRewindTo(undefined)}
                        session={s}
                        coordinator={isCoordinator(id)}
                        place={worktreeName(s.cwd, worktrees)}
                        view={v}
                        pending={pend}
                        models={modelsOf(engineOf(s), s.cwd)}
                        {...modelFooterProps(engineOf(s), s.cwd)}
                        onModel={(model) => configure({ type: "session.setModel", sessionId: s.id, model })}
                        onMode={(mode) => configure({ type: "session.setPermissionMode", sessionId: s.id, mode })}
                        onAgent={(agent) => configure({ type: "session.setAgent", sessionId: s.id, agent })}
                        onRetryAgents={() => void client.current!.request({ type: "session.agents", cwd: s.cwd, engine: engineOf(s), sessionId: s.id }).catch(() => {})}
                        onEffort={(effort) => configure({ type: "session.setEffort", sessionId: s.id, effort })}
                        onUpload={upload(() => ({ sessionId: s.id }), s.cwd)}
                        onPrompt={(text, images) => {
                          // A quick compact in place runs: the message waits in the daemon's queue and is sent when it ends.
                          if (compactingIds.has(s.id) || v.compacting) return queueRequest({ type: "session.enqueue", sessionId: s.id, text, images });
                          // While the /clear runs the message waits: its bubble shows now, it is sent once the tab follows (or the /clear ends without).
                          if (!v.externalTurn && clearing(v, pend)) {
                            if (status !== "connected") return Promise.reject(new Error(`the daemon is ${status}`));
                            const key = pendingKey();
                            setOptimistic((o) => ({ ...o, [s.id]: addPending(o[s.id], follows.views()[s.id], { key, text, images }) }));
                            (clearQueue.current[s.id] ??= []).push({ key, text, images });
                            return Promise.resolve();
                          }
                          return sendPrompt(s.id, text, images);
                        }}
                        onBash={(command) =>
                          status === "connected"
                            ? (tipCommitInChanges(command, v), client.current!.request({ type: "session.bash", sessionId: s.id, command }))
                            : Promise.reject(new Error(`the daemon is ${status}`))
                        }
                        onQueue={(text, images) => queueRequest({ type: "session.enqueue", sessionId: s.id, text, images })}
                        onDequeue={(itemId) => queueRequest<{ text: string; images: string[]; bash?: boolean }>({ type: "session.dequeue", sessionId: s.id, itemId })}
                        onSendQueued={(itemId) => queueRequest({ type: "session.sendQueued", sessionId: s.id, itemId })}
                        onCancelContinue={() => client.current!.request({ type: "session.cancelContinue", sessionId: s.id }).catch((e) => setError((e as Error).message))}
                        onInterrupt={() =>
                          client.current!.request({ type: "session.interrupt", sessionId: s.id }).catch((e) => setError((e as Error).message))
                        }
                        onRewindPreview={(userMessageId) =>
                          client.current!.request<RewindPreview>({ type: "session.rewindPreview", sessionId: s.id, userMessageId })
                        }
                        onRewind={(userMessageId, mode) =>
                          client.current!.request({ type: "session.rewind", sessionId: s.id, userMessageId, mode })
                        }
                        onMedia={(partId, index) => client.current!.request<MediaResult>({ type: "session.media", sessionId: s.id, partId, index }).then((r) => r.dataUrl)}
                        onFileImage={fileImage}
                        onArtifactPreview={(partId) => client.current!.request<ArtifactPreviewResult>({ type: "artifact.preview", sessionId: s.id, partId })}
                        onArtifactTab={(partId) => (openArtifactTab(s.id, partId), offer("artifactsPane", { artifacts: sessionArtifacts(follows.views()[s.id] ?? v).length, paneSeen: recSeen("artifactsPane") > 0 }, () => showArtifacts(s.id)))}
                        onRespond={respond}
                        onSearch={search(s.cwd)}
                        onDialog={openDialog}
                        onShells={() => openShells(s.id)}
                        onAside={capabilitiesOf(s).fork ? (q) => openAside(s.id, q) : undefined}
                        onQuickCompact={() => requestQuickCompact(s.id)}
                        quickCompacting={compactingIds.has(s.id) || !!v.compacting}
                        signalOnly={signalOnly}
                        onAnswer={answer}
                        connected={status === "connected"}
                        onGitStatus={() =>
                          status === "connected"
                            ? client.current!.request<GitStatusResult>({ type: "git.status", cwd: s.cwd }).then((r) => (noteRefs(s.cwd, r.status?.refs), r.status))
                            : Promise.reject(new Error(`the daemon is ${status}`))
                        }
                      {...o}
                      />
  );

  const draftShown = activeId === NEW_TAB && tabs.includes(NEW_TAB);
  // The project the config dialogs act on: the shown session's cwd, or the new-session tab's project chip.
  // A worktree row's New session starts in that worktree (inside the roots), not only in an added project.
  const startable = [...projects, ...Object.values(worktrees).flatMap((l) => l.filter((w) => !w.outsideRoots).map((w) => w.path))];
  const draftProject = draftCwd && startable.includes(draftCwd) ? draftCwd : projects[0];
  // GH-430: the side and bottom panel hang off a panel target: the shown session, or on wide screens the new-session tab's project
  // (cwd, DOM position and keys stay the same when its first prompt creates the session, so nothing remounts).
  const draftHost = lg && draftShown && !!draftProject;
  const target: PanelTarget | undefined = hosted ? { key: hosted.id, cwd: hosted.cwd, sessionId: hosted.id } : draftHost ? { key: NEW_TAB, cwd: draftProject! } : undefined;
  // The panels stay mounted while no tab shows (Focus), so their open files survive.
  const lastTarget = useRef<PanelTarget>(undefined);
  if (target) lastTarget.current = target;
  // GH-367: on wide screens Focus keeps the panels of the tab shown last, so the work area does not move on the switch.
  const panelHost = !!target || (lg && activeId === FOCUS_TAB && !!lastTarget.current);
  /** Who Files and Git graph tabs open for: the shown session, else (New session, Focus) the session shown last. */
  const lastSession = useRef<string>(undefined);
  if (target?.sessionId) lastSession.current = target.sessionId;
  const paneOwner = isSession(currentId) ? currentId : lastSession.current && sessionOf(lastSession.current) ? lastSession.current : undefined;
  const panelTarget = target ?? lastTarget.current;
  const panelTargetRef = useRef(panelTarget);
  panelTargetRef.current = panelTarget;
  const panelView = panelTarget?.sessionId ? views[panelTarget.sessionId] : undefined;
  // The changes panel needs the Edit/Write calls of the unloaded region: asked once per session (the cursor moves, aux keeps them).
  useEffect(() => {
    if (status !== "connected" || !panelTarget?.sessionId) return;
    follows.loadEdits(panelTarget.sessionId);
  }, [panelTarget?.sessionId, panelView?.older?.before, panelView?.auxEdits, panelView?.logEpoch, status]); // status: a request cut by a connection drop is asked again once it is back
  // The Artifacts pane needs the Artifact publishes of the unloaded region (GH-176): asked once per boundary, by the effect for the shown session and by the pane for its own.
  const requestArtifacts = useCallback((id: string) => follows.loadArtifacts(id), []);
  useEffect(() => {
    if (status === "connected" && panelTarget?.sessionId) requestArtifacts(panelTarget.sessionId);
  }, [panelTarget?.sessionId, panelView?.older?.before, panelView?.auxArtifacts, panelView?.logEpoch, requestArtifacts, status]);
  const panelHasArtifacts = useMemo(() => !!panelView && sessionArtifacts(panelView).length > 0, [panelView?.parts, panelView?.aux]);
  const artifactLoad = (owner: string) => (partId: string) => client.current!.request<ArtifactPreviewResult>({ type: "artifact.preview", sessionId: owner, partId });
  const panelPlan = useMemo(() => (panelView ? latestPlan(panelView) : undefined), [panelView?.parts, panelView?.aux]);
  // Content-stable: the parts change with every streamed event, the list of changed files rarely.
  const changedPaths = useStableValue(useMemo(() => (panelView ? sessionChanges(panelView).map((c) => c.path) : []), [panelView?.parts, panelView?.aux]), sameList);
  // The pane tab counts the files the changes panel lists (a file created and deleted again is not listed).
  const [listedChanges, setListedChanges] = useState<{ id: string; n: number }>();
  const changeCount = listedChanges && listedChanges.id === panelTarget?.key ? listedChanges.n : changedPaths.length;
  // The graph tab exists only while the side panel's cwd is a git work tree.
  const [gitProbe, setIsGit] = useState(false);
  // The cwd whose git status has been answered: the tour waits for it so "Git graph" is not dropped by a status still on its way.
  const [gitChecked, setGitChecked] = useState<string>();
  const panelCwd = panelTarget?.cwd;
  // GH-430: the terminal shows only where its folder has running shells (`hasShells`, per cwd, from terminal.list) or after an active
  // open / a deliberate move on this page (`termWanted`); it starts a shell only after an active open (`spawnFor`: the cwd to ensure one for).
  const [hasShells, setHasShells] = useState<Record<string, boolean>>({});
  const [termWanted, setTermWanted] = useState<ReadonlySet<string>>(new Set());
  const [spawnFor, setSpawnFor] = useState<string>();
  /** The Claude login terminal was asked for (RawPart's button, Settings › Claude account): the terminal panel starts it once it shows. */
  const [loginAsk, setLoginAsk] = useState(false);
  /** A shell fence's "Run in terminal": the terminal panel types the command once it shows. */
  const [runAsk, setRunAsk] = useState<{ command: string; n: number }>();
  // While a folder's shells are unknown the last known answer stays (no collapse and remount for one terminal.list round trip).
  const lastAvail = useRef(false);
  const availKnown = !!panelCwd && (hasShells[panelCwd] !== undefined || termWanted.has(panelCwd));
  if (availKnown) lastAvail.current = hasShells[panelCwd!] === true || termWanted.has(panelCwd!);
  const termAvail = availKnown ? lastAvail.current : lastAvail.current && !!panelCwd;
  const spawnRef = useRef(spawnFor);
  spawnRef.current = spawnFor;
  // An active open (the user asked for the terminal) shows it loud (focus on the shell); any other show starts quiet.
  const activeOpen = useRef(false);
  useEffect(() => {
    if (!panelCwd || status !== "connected") return;
    let live = true;
    client.current!.request<TerminalListResult>({ type: "terminal.list", cwd: panelCwd }).then(
      (r) => {
        if (!live) return;
        const any = !!r.terminals?.length;
        setHasShells((h) => (h[panelCwd] === any ? h : { ...h, [panelCwd]: any }));
        // Its shells ended elsewhere (another browser, a daemon restart): no empty terminal for this folder unless an open is pending.
        if (!any && spawnRef.current !== panelCwd) setTermWanted((w) => (w.has(panelCwd) ? new Set([...w].filter((c) => c !== panelCwd)) : w));
      },
      () => {},
    );
    return () => void (live = false);
  }, [panelCwd, status]);
  useEffect(() => (setSpawnFor(undefined), void (activeOpen.current = false)), [panelCwd]);
  const wantTerminal = (cwd: string) => setTermWanted((w) => (w.has(cwd) ? w : new Set(w).add(cwd)));
  /** An active open (Toggle terminal, New terminal, a click on the Terminal pane tab): the terminal shows and starts a shell if the folder has none. */
  const askTerminal = () => {
    if (!panelCwd) return;
    wantTerminal(panelCwd);
    setSpawnFor(panelCwd);
    activeOpen.current = true;
  };
  // A restored narrow Terminal pane without shells shows the session.
  const planListed = !!panelPlan && areaOf(layout, "plan") !== "main";
  const artifactsListed = panelHasArtifacts && areaOf(layout, "artifacts") !== "main";
  // A standalone file tab has no session and no pane strip: a remembered narrow Files/Changes pane would leave the page blank.
  const pane: Pane = (!!currentId && isStandalone(currentId)) || (!lg && histPane === "terminal" && !termAvail) || (histPane === "plan" && !planListed) || (histPane === "artifacts" && !artifactsListed) || (histPane !== "session" && canMain(histPane) && areaOf(layout, histPane) === "main") ? "session" : histPane;
  // A project or worktree listed by session.list is a git work tree: the tab shows at once, without a git.status (a working-tree diff).
  const knownGit = !!panelCwd && !!worktrees[projectOf(panelCwd, worktrees)];
  const { repos, truncated: reposTruncated } = useRepos(client.current, panelCwd, { connected: status === "connected" && synced, openFiles, seq: reposSeq, fresh: reposFresh });
  const repo = repos ? defaultRepo(repos) : undefined;
  // Changes and the Graph resolve the remembered choice themselves.
  // Panes: the pane owner session's cwd replaces panelCwd here (the choice is kept per owner project).
  const repoKey = repoProjectKey(panelCwd, worktrees, listLoaded);
  const repoList: RepoList | undefined = useMemo(() => (panelCwd && repos && repoKey ? { list: repos, truncated: reposTruncated, projectKey: repoKey } : undefined), [panelCwd, repos, reposTruncated, repoKey]);
  const isGit = repos ? !!repo : gitProbe;
  // The Files tab marks files of every listed repository, also when the folder itself is none; the setting changes the moved-submodule marks.
  const treeStamp = isGit ? `${panelView?.state}|${changedPaths.length}|${ignoreSubmodules}` : undefined;
  const reposAnswered = repos !== undefined;
  useEffect(() => void (panelCwd && reposAnswered && repos !== null && setGitChecked(panelCwd)), [panelCwd, repos]);
  const reloadRepos = () => setReposFresh((n) => n + 1);
  const fallback = repos === null;
  useEffect(() => {
    if (!panelCwd) return;
    if (knownGit) return void (setIsGit(true), setGitChecked(panelCwd));
    if (status !== "connected" || !fallback) return;
    let live = true;
    client.current!.request<GitStatusResult>({ type: "git.status", cwd: panelCwd }).then(
      (r) => live && (noteRefs(panelCwd, r.status?.refs), setIsGit(!!r.status), setGitChecked(panelCwd)),
      () => live && (setIsGit(false), setGitChecked(panelCwd)),
    );
    return () => void (live = false);
  }, [panelCwd, status, knownGit, fallback]);
  // The Graph panel stays mounted (hidden) after its first visit, so coming back shows the loaded list at once.
  const [graphCwd, setGraphCwd] = useState<string>();
  // The Plan pane lists only while the current session has a plan and its home is a dock.
  const available = (p: PaneId) => (isAddonPane(p) ? addonPanes.includes(p) : p === "plan" ? planListed : p === "artifacts" ? artifactsListed : p !== "graph" || isGit);
  /** Narrow: the side column holds every pane. */
  const areaPanes = (a: DockArea): PaneId[] => (lg ? layout.areas[a] : a === "side" ? [...PANE_IDS, ...addonPanes].filter((p) => areaOf(layout, p) !== "main") : []).filter(available);
  /** The panes of the area that can be selected: the Terminal tab stays listed, but selects only once the terminal is available. */
  const selectable = (a: DockArea) => areaPanes(a).filter((p) => p !== "terminal" || termAvail);
  const activeOf = (a: DockArea) => activePane(selectable(a), hist, paneTabs[a]);
  /** GH-401: the sessions docked in `a`, in strip order (none below lg). */
  const dockedHere = (a: DockArea) => dockedOf(lay, a);
  /** The docked session an area shows: its selected one, else the first while the area has no selectable pane. */
  const dockSelOf = (a: DockArea) => {
    const l = dockedHere(a);
    const sel = dockSel[a];
    return sel && l.includes(sel) ? sel : selectable(a).length === 0 ? l[0] : undefined;
  };
  const sideShown = lg && panel && (selectable("side").length > 0 || dockedHere("side").length > 0);
  const bottomShown = lg && bottomOpen && (selectable("bottom").length > 0 || dockedHere("bottom").length > 0);
  const dockedShownKey = [sideShown && dockSelOf("side"), bottomShown && dockSelOf("bottom")].filter(Boolean).join();
  useEffect(() => setDockedVisible(dockedShownKey ? dockedShownKey.split(",") : []), [dockedShownKey]);
  /** The pane shows: wide = its area shows it; narrow = it is the pane. */
  const shows = (p: PaneId) => (lg ? areaOf(layout, p) !== "main" && (areaOf(layout, p) === "side" ? sideShown : bottomShown) && activeOf(areaOf(layout, p) as DockArea) === p && !dockSelOf(areaOf(layout, p) as DockArea) : p === "files" ? pane === "files" || (pane === "graph" && !isGit) : pane === p && available(p));
  // Bottom panel only, this page only: it takes the whole work area.
  const [bottomMax, setBottomMax] = useState(false);
  /** Shown and in sight: a maximized bottom panel hides the side panel, so its panes are not seen. */
  const inSight = (p: PaneId) => (areaOf(layout, p) === "main" ? kindOf(activeId ?? "") === p && (lg || pane === "session") : shows(p) && !(bottomMax && lg && areaOf(layout, p) === "side"));
  const sideEmpty = lg && areaPanes("side").length === 0 && dockedHere("side").length === 0;
  // The terminal stays mounted (hidden) while another pane of its open area is selected, so switching tabs keeps it as it was.
  const termHome = areaOf(layout, "terminal");
  const termDock = termHome as DockArea; // only read where termHome is not "main"
  const termAreaOpen = lg && termHome !== "main" && (termDock === "side" ? sideShown : bottomShown);
  // `termKeep`: it has shown and its area has stayed open since; it resets when the area hides, so hiding unmounts it.
  const termShows = shows("terminal");
  const [termKeep, setTermKeep] = useState(false);
  const [termFocusReq, setTermFocusReq] = useState(0);
  useEffect(() => setTermKeep((k) => termShows || (k && termAreaOpen)), [termShows, termAreaOpen]);
  const termMounted = termShows || (termKeep && termAreaOpen);
  // Hidden again: a pending open request (spawn, loud show) is void, so a later passive show spawns and focuses nothing.
  useEffect(() => {
    if (termMounted) return;
    setSpawnFor(undefined);
    activeOpen.current = false;
  }, [termMounted]);
  // GH-397: terminal tabs (home = main). One TerminalPanel per open tab, mounted once shown. `termCarry`: the folder whose dock terminal
  // moved into a tab; that tab shows `hosts.terminal`, so the move never remounts its xterm. `termLoud`: the tab an explicit request
  // (Ctrl+`, New terminal, a click on its strip tab) is for; any other show is quiet (GH-382). `termReq`: per-tab New terminal / focus counters.
  const [termCarry, setTermCarry] = useState<string>();
  const [termSeen, setTermSeen] = useState<ReadonlySet<string>>(new Set());
  // A terminal in the other split mounts too (a restored split).
  const unseenTerms = visibleIds.filter((t): t is string => kindOf(t ?? "") === "terminal" && !termSeen.has(t!));
  if (unseenTerms.length) setTermSeen(new Set([...termSeen, ...unseenTerms]));
  const [termLoud, setTermLoud] = useState<string>();
  if (termLoud && termLoud !== activeId) setTermLoud(undefined);
  // A pending explicit request (its panel may mount late, GH-382) ends at the user's next key or pointer press: later navigation must not focus the shell.
  useEffect(() => {
    if (!termLoud) return;
    const done = () => setTermLoud(undefined);
    const kinds = ["keydown", "pointerdown"] as const;
    for (const k of kinds) window.addEventListener(k, done, true);
    return () => kinds.forEach((k) => window.removeEventListener(k, done, true));
  }, [termLoud]);
  const [termReq, setTermReq] = useState<Record<string, { add: number; focus: number }>>({});
  const [termSpawn, setTermSpawn] = useState<string>();
  const termTabs = termHome === "main" ? tabs.filter((t) => kindOf(t) === "terminal" && termSeen.has(t)) : [];
  const carryRef = termTabs.find((t) => termCarry !== undefined && cwdOfOwner(ownerOf(t)) === termCarry);
  const termHosts = useRef(new Map<string, HTMLDivElement>());
  const hostOf = (ref: string) => {
    let el = termHosts.current.get(ref);
    if (!el) (el = document.createElement("div"), (el.style.display = "contents"), (el.dataset.paneHost = ref), termHosts.current.set(ref, el));
    return el;
  };
  useEffect(() => {
    [...termHosts.current.keys()].forEach((k) => tabs.includes(k) || termHosts.current.delete(k));
    setTermSeen((s) => ([...s].every((k) => tabs.includes(k)) ? s : new Set([...s].filter((k) => tabs.includes(k)))));
  }, [tabs]);
  const termBump = (ref: string, k: "add" | "focus") =>
    ref === carryRef ? (k === "add" ? setTerminalTick : setTermFocusReq)((n) => n + 1) : setTermReq((m) => ({ ...m, [ref]: { add: m[ref]?.add ?? 0, focus: m[ref]?.focus ?? 0, [k]: (m[ref]?.[k] ?? 0) + 1 } }));
  useEffect(() => void (!bottomShown && setBottomMax(false)), [bottomShown]);
  const openArea = (a: DockArea, v = true) => (a === "side" ? setPanel(v) : setBottomOpen(v));
  /** Selects the pane and, on wide screens, opens its area. */
  const reveal = (p: Pane) => {
    setPane(p);
    if (p === "session") return;
    const a = areaOf(layout, p);
    // Main home: the tab of the current session. Plan opens on wide screens only (narrow: the switcher), Files and Git graph everywhere.
    if (a === "main") return void (p === "plan" || p === "artifacts" ? lg && currentId && isSession(currentId) && openPaneTab(refOf({ kind: p, owner: currentId })) : (p === "files" || p === "graph") && showKind(p));
    if (!lg) return;
    // A maximized bottom panel hides everything else: a pane outside it needs the restore.
    if (a === "side") setBottomMax(false);
    openArea(a);
  };
  // GH-722: a bash line that commits or stages counts; the second one with changed files suggests the Changes commit box.
  const tipCommitInChanges = (command: string, view: SessionView) => {
    if (!/^\s*git\s+(commit|add)\b/.test(command)) return;
    offer("commitInChanges", { n: count("gitCommitBash"), dirty: changeCount > 0 || sessionChanges(view).length > 0 }, () => (reveal("changes"), askCommitBox("commit")));
  };
  /** Annotate: the Graph shows one commit of `repo` (the selector set to it first). */
  const openCommit = (repo: GitRepo, hash: string) => {
    if (repoList?.projectKey) setRepoChoice(repoList.projectKey, repo.rel);
    focusCommit(repo.path, hash);
    reveal("graph");
  };
  // GH-355 drag and drop: the pane being dragged and the target it is over (Esc cancels a native drag: dragend without drop).
  const [drag, setDrag] = useState<PaneId>();
  // Recommendations (GH-518): their own toast slot; `recNow` holds what the triggers read (each render), so a trigger is one call.
  const [rec, setRec] = useState<{ key: number; message: string; action?: { label: string; onClick: () => void } }>();
  const recKey = useRef(0);
  const recNow = useRef({} as { compact: boolean; grouping: TabGrouping; autoClose: AutoClose; worktrees: Record<string, Worktree[]>; merge?: MergeContext; guideRun: boolean; drag: boolean; visibleIds: string[]; pushOn: boolean; togglePush: () => void; desktopOn: boolean; keepAwake: () => void; push: () => boolean; accounts: number; quickCompact: (id: string) => { supported: boolean; running: boolean; row: boolean } });
  recNow.current = { ...recNow.current, desktopOn: onDaemonMachine() && !!settingsView?.desktop && !settingsView.desktopForcedOff, accounts: (claudeEnvToken ? 1 : 0) + 1 + claudeAccounts.length, compact, grouping, autoClose, worktrees, merge: tabMerge, guideRun: !!guideRun, drag: !!drag, visibleIds: splitOn ? split.ids : [activeId ?? ""], pushOn, togglePush: () => void togglePush(), keepAwake: offerKeepAwake, push: offerPush, quickCompact: quickCompactFacts };
  const pushTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(pushTimer.current), []);
  /** Performs what the follow module's event rules decided for a batch. */
  function perform(effects: Effect[]) {
    for (const f of effects) {
      if (f.type === "notify") notifyRef.current?.(f.event, f.live);
      else if (f.type === "offerPush") (clearTimeout(pushTimer.current), (pushTimer.current = setTimeout(() => document.visibilityState === "visible" && recNow.current.push(), f.afterMs)));
      else if (f.type === "offerContextBreakdown") offerAfterTurn({ visible: f.visible, percent: f.percent, ...recNow.current.quickCompact(f.sessionId) }, () => showQuickCompact(f.sessionId), () => openContextMeter(f.sessionId));
      else if (f.type === "clearMoved") follow(f.from, f.to);
      else void refreshList();
    }
  }
  /** Quick compact rule (GH-1015): `running` also covers a running turn (the menu item is disabled then). The Engine reports context usage (the Engine can Quick compact) and the session has a transcript (its menu item is enabled). */
  function quickCompactFacts(id: string) {
    const item = list.find((x) => x.id === id);
    const info = item ?? infos[id];
    const row = sessionRow(id);
    return { supported: !!info && !!item?.transcript && capabilitiesOf(info).contextUsage, running: quickCompacting.current.has(id) || ["turn", "task"].includes(compactGateFor(id, item?.state) ?? ""), row: !!row };
  }
  /** The quick-compact recommendation's button: the session's menu opens with Quick compact ringed. It does not run it. */
  function showQuickCompact(sessionId: string) {
    reopenMenu(sessionRow(sessionId), '[data-testid="action-quick-compact"]');
  }
  /** The recommendation's button: the context meter of the session's area opens. */
  function openContextMeter(sessionId: string) {
    document.querySelector<HTMLElement>(`[data-testid="session-area"] [data-session-id="${CSS.escape(sessionId)}"] [data-testid="context-meter"]`)?.click();
  }
  function offerPush() {
    const needed = follows.takeHiddenNeed();
    const n = recNow.current;
    return needed && offer("push", { needed, pushOn: n.pushOn, supported: pushSupported(), secure: window.isSecureContext, permission: "Notification" in window ? Notification.permission : "denied", local: true, desktopOn: n.desktopOn }, n.togglePush);
  }
  // GH-518: the daemon's machine slept during a run (a daemon_slept message); suggests Keep computer awake.
  const slept = useRef(false);
  function offerKeepAwake() {
    offer("keepAwake", { slept: slept.current, supported: !!computerAwake?.supported, on: !!computerAwake?.on }, () => void setComputer(true));
  }
  useEffect(() => {
    setRecommendationHost({
      blocked: () => recNow.current.guideRun || recNow.current.drag || draggedTab() !== undefined || promptBusy(),
      show: (message, b) => setRec({ key: ++recKey.current, message, ...(b && { action: { label: b.label, onClick: b.run } }) }),
    });
    return () => setRecommendationHost(undefined);
  }, []);
  const tabOpened = () => {
    const n = recNow.current;
    const tabs = ws.get().tabs.filter((t) => t !== NEW_TAB);
    const el = document.querySelector<HTMLElement>('[data-testid="tab-strip"]');
    const projects = new Set(tabs.flatMap((t) => { const c = sessionOf(ownerOf(t))?.cwd; return c ? [tabGroup(c, "project", n.worktrees, n.merge).key] : []; })).size;
    offer("compactTabs", { compact: n.compact, overflow: !!el && el.scrollWidth > el.clientWidth, projects }, () => (changeCompact(true), n.grouping === "none" && changeGrouping("project")))
      || offer("cleanupTabs", { count: tabs.length }, () => ((paletteOpener.current = document.activeElement), setPalette({ start: "tab.cleanup" })));
  };
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") return void follows.pageHidden();
      recNow.current.push() || recNow.current.keepAwake();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  const [dropAt, setDropAt] = useState<DropAt>();
  // GH-402: a strip tab or a docked session tab being dragged (never set together with `drag`), and whether the tab strip is the drop target. The source can unmount mid-drag (no dragend): a drop or dragend anywhere ends the drag.
  const [stripDrag, setStripDrag] = useState<Drag>();
  const [stripOver, setStripOver] = useState(false);
  useEffect(() => {
    const end = () => (setDrag(undefined), setDropAt(undefined), setStripDrag(undefined), setStripOver(false));
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => (window.removeEventListener("dragend", end), window.removeEventListener("drop", end));
  }, []);
  const NO_MAIN_TAB = {
    files: tr("app.main.noMainTab.files"),
    graph: tr("app.main.noMainTab.graph"),
    terminal: tr("app.main.noMainTab.terminal"),
    artifacts: tr("app.main.noMainTab.artifacts"),
    plan: tr("app.main.noMainTab.plan"),
  };
  const kindToast = (p: PaneId) => (n: number) => tr("app.main.closedPaneTabs", { count: n, pane: paneLabel(p) });
  /** Back to a dock: the pane's main tabs close, one toast with Undo (the layout comes back first). */
  const leaveMain = (p: PaneId) => {
    if (areaOf(loadLayout(), p) !== "main") return;
    const prev = loadLayout();
    closeSeveral(ws.get().tabs.filter((t) => kindOf(t) === p), kindToast(p), () => saveLayout(prev));
  };
  /** Moves `p` to `to`. Into the main area it returns the tab it opened (undefined: none could open, a toast says why). `focus` false: the caller focuses the tab's content. */
  const move = (p: PaneId, to: Area, before?: PaneId, focus = true): string | undefined => {
    if (to === "main") {
      // The main area: a tab of the current session (Changes never lives there).
      if (!canMain(p)) return;
      saveLayout(movePane(layout, p, "main"));
      const ref = mainTab(p);
      if (!ref) {
        focusShownPrompt();
        setToast(isAddonPane(p) ? tr("app.main.openSessionToShow", { pane: paneLabel(p) }) : NO_MAIN_TAB[p as keyof typeof NO_MAIN_TAB]);
        return;
      }
      // Carry: the dock terminal's xterm moves into the tab (no remount) when it is mounted for the tab's own folder; the instance is quiet: no termLoud.
      if (p === "terminal") setTermCarry(termMounted && panelCwd === cwdOfOwner(paneOwner!) ? panelCwd : undefined);
      return openPaneTab(ref, focus);
    }
    leaveMain(p);
    const n = movePane(layout, p, to, before);
    if (n !== layout) saveLayout(n);
    // A Terminal pane moved on purpose shows (its empty tab bar with +) even where the folder has no shells.
    if (p === "terminal" && panelCwd) wantTerminal(panelCwd);
    // Only a move out of the bottom panel needs the session view and side panel back; a reorder inside it keeps the maximize.
    if (to !== "bottom") setBottomMax(false);
    openArea(to);
    setPane(p);
    focusTab.current = p;
    setMoving(true);
  };
  /** Docks session `id` (the strip tab menu, the palette, the other dock): the main area shows its strip neighbour, a split holding it ends. */
  function dockSession(id: string, area: DockArea) {
    if (!lg || !ws.get().tabs.includes(id)) return;
    flushDrafts();
    const before = ws.get().active;
    ws.dispatch({ type: "dock", id, area });
    afterOpen(before);
    focusDockedPrompt(id);
  }
  /** Back in the main area: a normal strip tab, shown. */
  function undockSession(id: string) {
    flushDrafts();
    setDockInsert((i) => without(i, id));
    dockCtls.current.delete(id);
    openUi(id);
    ws.dispatch({ type: "undock", id });
    focusShownPrompt(id);
  }
  const focusDockedPrompt = (id: string) => {
    const focus = (frames: number) => {
      const el = document.querySelector<HTMLElement>(`[data-docked-session="${id}"] textarea[data-prompt]`);
      if (el?.offsetParent) el.focus();
      else if (frames > 0) requestAnimationFrame(() => focus(frames - 1));
    };
    requestAnimationFrame(() => focus(60));
  };
  const dockedProps = (a: DockArea) => ({
    sessions: dockedHere(a).map((id): DockedSession => {
      const item = list.find((l) => l.id === id);
      return { id, title: displayTitle(item?.title || titles[id] || "Untitled"), cwd: sessionOf(id)?.cwd, state: tabState(views[id]) ?? sessionOf(id)?.state, unread: unread.has(id) };
    }),
    activeSession: dockSelOf(a),
    onSelectSession: (id: string) => (ws.dispatch({ type: "pickDocked", area: a, id }), focusDockedPrompt(id)),
    onSessionCommand: (id: string, c: DockedCommand) => (c === "close" ? close(id) : c === "main" ? undockSession(id) : dockSession(id, c === "moveSide" ? "side" : "bottom")),
  });
  /** The docked sessions of an area, mounted for as long as the area is: each has its own timeline, prompt box and request panels (the Aside popup's path). */
  const cwdOfRef = useRef(cwdOfOwner);
  cwdOfRef.current = cwdOfOwner;
  const dockCtls = useRef(new Map<string, { viewer: OpenViewer; plan: () => void; link: (path: string, line?: number) => void; quote: (q: string) => void }>());
  /** GH-503: the contexts of a docked session's pane, stable per id (they are context values: a new one per render re-renders every card). They act for the docked session, not the shown one. */
  const dockCtl = (id: string) => {
    let c = dockCtls.current.get(id);
    if (!c) {
      const here = () => ({ id, cwd: cwdOfRef.current(id) });
      c = {
        viewer: (target, opener) => {
          const o = here();
          const from = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
          if (!o.cwd) return;
          if (isFileTarget(target)) popFile(target.path, target.line, from, { id, cwd: o.cwd });
          else setViewer({ target, sessionId: id, cwd: o.cwd, opener: from });
        },
        plan: () => showPlanRef.current(id),
        link: (path, line) => {
          const o = here();
          if (o.cwd) openFileLinkRef.current(path, line, { id, cwd: o.cwd });
        },
        quote: (q) => setDockInsert((i) => ({ ...i, [id]: q })),
      };
      dockCtls.current.set(id, c);
    }
    return c;
  };
  const dockedBodies = (a: DockArea) =>
    dockedHere(a).map((id) => {
      const s = sessionOf(id);
      const v = viewOf(id);
      if (!s || !v) return null;
      const sel = dockSelOf(a) === id;
      const ctl = dockCtl(id);
      return (
        <Activity key={tabKeys[id] ?? id} mode={sel ? "visible" : "hidden"}>
          <div className={sel ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"} data-docked-session={id}>
            <ViewerContext value={ctl.viewer}>
              {/* Plan "Open in tab" only when Plan's tab lives in the main area: a dock Plan pane shows the main session's plan. */}
              <PlanTabContext value={areaOf(layout, "plan") === "main" ? ctl.plan : undefined}>
                <FileLinkContext value={ctl.link}>
                  <QuoteContext value={ctl.quote}>
                    {renderTab(id, s, v, optimistic[id], { active: true, docked: true, insert: dockInsert[id], onInserted: () => setDockInsert((i) => without(i, id)), rewindTo: undefined, run: dockRun[id] })}
                  </QuoteContext>
                </FileLinkContext>
              </PlanTabContext>
            </ViewerContext>
          </div>
        </Activity>
      );
    });
  /** Reset layout: Plan, Files and Git graph return to their docks, their tabs close (Undo brings the layout and the tabs back). */
  const resetPanes = () => {
    const prev = loadLayout();
    // File tabs have no kind home: Reset layout keeps them (GH-399).
    const refs = ws.get().tabs.filter((t) => isPaneRef(t) && !isItem(t));
    // GH-401: docked sessions return to the strip; Undo docks them again.
    const { prevDocked } = ws.dispatch({ type: "undockAll" });
    const hadDocked = Object.keys(prevDocked!).some((id) => ws.get().tabs.includes(id));
    resetLayout();
    setPaneTabs({});
    const kinds = new Set(refs.map((r) => kindOf(r) as PaneId));
    const undoAll = () => (saveLayout(prev), ws.dispatch({ type: "setDocked", docked: prevDocked! }));
    if (refs.length) closeSeveral(refs, kinds.size === 1 ? kindToast([...kinds][0]!) : (n) => tr("app.main.closedPaneTabsMixed", { count: n }), undoAll);
    else if (hadDocked) setToast({ message: tr("app.main.dockedBack"), action: { label: tr("app.main.undo"), onClick: () => ws.dispatch({ type: "setDocked", docked: prevDocked! }) } });
  };
  // A moved pane's DOM moves with it: focus its tab in the new area once rendered, once (the menu that moved it returns no focus).
  const focusTab = useRef<PaneId>(undefined);
  useEffect(() => {
    const p = focusTab.current;
    if (!p) return;
    focusTab.current = undefined;
    document.querySelector<HTMLElement>(`[data-pane-tab="${p}"]`)?.focus();
  });
  // From a move to the user's next key or pointer press: a terminal that shows because of the move (moved, or next in the area the
  // moved pane left) keeps off the focus. A late (Suspense) mount of a terminal shown by the move is covered by `termMoveShow`.
  // GH-381: a terminal the reload restores as the narrow pane (shown one effect after the first render) keeps off the focus until the first key or pointer press.
  // GH-430: a terminal that shows without an active open (a remembered one once terminal.list answers, a session switch) starts quiet too.
  const [moving, setMoving] = useState(() => loadPaneTabs().narrow === "terminal");
  useEffect(() => {
    if (!moving) return;
    const done = () => setMoving(false);
    const kinds = ["keydown", "pointerdown"] as const;
    for (const k of kinds) window.addEventListener(k, done, true);
    return () => kinds.forEach((k) => window.removeEventListener(k, done, true));
  }, [moving]);
  // GH-382: a terminal that shows because of a move stays quiet for that whole show, not only until the next key: its code-split
  // panel can mount (and want the shell focus) long after the user pressed Tab. An explicit request (a click on the Terminal pane
  // tab, New terminal, Ctrl+` behind a maximized panel) ends the latch, also before the panel has mounted, so it focuses the shell
  // then. A click on one of the terminal's own tabs does not need it: the panel focuses itself.
  // GH-381: a terminal that shows at page load (the default bottom terminal, a remembered tab) starts latched the same way.
  const [termMoveShow, setTermMoveShow] = useState(termShows);
  const [termShowsBefore, setTermShowsBefore] = useState(termShows);
  if (termShows !== termShowsBefore) {
    setTermShowsBefore(termShows);
    setTermMoveShow(termShows && (moving || !activeOpen.current));
  }
  const [termAsk, setTermAsk] = useState(termFocusReq + terminalTick);
  if (termFocusReq + terminalTick !== termAsk) {
    setTermAsk(termFocusReq + terminalTick);
    setTermMoveShow(false);
  }
  /** A pane tab click; on the terminal's tab, the selected one too, the shell takes the focus (docs/spec.md Terminal panel). */
  const selectPane = (p: Pane) => {
    if (p !== "session" && areaOf(layout, p) !== "main") ws.dispatch({ type: "pickDocked", area: areaOf(layout, p) as DockArea, id: undefined });
    if (p === "terminal") (askTerminal(), setTermFocusReq((n) => n + 1));
    setPane(p);
  };
  /** The narrow pane switcher: Plan with its home in the main area shows the plan tab; a plan tab is left by picking another pane. */
  const switchPane = (p: Pane) => {
    if (p !== "session" && areaOf(layout, p) === "main") return paneRef?.kind === p ? setPane("session") : isAddonPane(p) ? (mainTab(p) ? openPaneTab(mainTab(p)!) : undefined) : p === "plan" ? showPlan() : p === "artifacts" ? showArtifacts() : p === "terminal" ? showTerminal() : showKind(p as "files" | "graph");
    if (p === "session" && paneRef) return open(paneRef.owner);
    selectPane(p);
  };
  const hosts = usePaneHosts(addonPanes);
  useEffect(() => {
    if (shows("graph") && panelCwd) setGraphCwd(panelCwd);
  }, [shows("graph"), panelCwd]);
  const colors = useMemo(() => avatarColors(projects), [projects]);
  const ThemeIcon = { system: MonitorIcon, light: SunIcon, dark: MoonIcon }[theme];
  const upload = (owner: () => UploadOwner, uploadCwd?: string, rotate: () => void = () => {}) => async (file: File) => {
    const data = (await readDataUrl(file)).replace(/^data:[^,]*,/, "");
    // The session's side keeps the file: its Claude reads it there.
    return uploadWithRetry(async (o) => (await client.current!.request<UploadResult>({ type: "fs.upload", name: file.name, data, ...o, ...(uploadCwd && { cwd: uploadCwd }) })).path, owner, rotate);
  };
  // Stable: a chat image reloads when its loader changes.
  const fileImage = useCallback((path: string, cwd: string) => client.current!.request<FsMediaResult>({ type: "fs.media", path, ...sideArg(cwd) }).then((m) => m.url), [sideArg]);
  // Offline, a request would wait for the reconnect with no feedback; a reply that never comes times out.
  const search = (cwd: string) => (query: string) =>
    status === "connected"
      ? client.current!.request<FsSearchResult>({ type: "fs.search", cwd, query }, { timeoutMs: 10_000 }).then((r) => r.paths)
      : Promise.reject(new Error(`the daemon is ${status}`));
  const grep = (cwd: string) => (q: FindQuery) =>
    status === "connected"
      ? client.current!.request<FsGrepResult>({ type: "fs.grep", cwd, ...q }, { timeoutMs: 15_000 })
      : Promise.reject(new Error(`the daemon is ${status}`));
  const replaceFiles = (cwd: string) => (r: FindReplace) =>
    status === "connected"
      ? client.current!.request<FsReplaceResult>({ type: "fs.replace", cwd, ...r }, { timeoutMs: 30_000 })
      : Promise.reject(new Error(`the daemon is ${status}`));
  const undoReplace = (cwd: string) => (id: string, unsaved: string[]) =>
    status === "connected"
      ? client.current!.request<FsReplaceResult>({ type: "fs.replaceUndo", cwd, id, unsaved }, { timeoutMs: 30_000 })
      : Promise.reject(new Error(`the daemon is ${status}`));
  const canQuickOpen = !!shown && status !== "unauthorized";
  // The shortcut runs in the keydown, so focus is still on the editor or field whose selection becomes the query.
  const showFind = (withReplace = false) => {
    if (!findOpen) {
      findOpener.current = document.activeElement;
      setFindQuery(selectionQuery());
      setFindReplace(withReplace);
    }
    setFindOpen(true);
  };
  const hideFind = (restoreFocus: boolean) => {
    setFindOpen(false);
    if (restoreFocus && findOpener.current instanceof HTMLElement) findOpener.current.focus();
  };
  const showQuickOpen = () => {
    if (!quickOpen) quickOpener.current = document.activeElement;
    setQuickOpen(true);
  };
  const hideQuickOpen = (restoreFocus: boolean) => {
    setQuickOpen(false);
    setQuickOpenQuery("");
    setQuickOpenOwner(undefined);
    if (restoreFocus && quickOpener.current instanceof HTMLElement) quickOpener.current.focus();
  };
  const wide = (px: number) => window.matchMedia(`(min-width: ${px}px)`).matches;
  // Below lg the session and the side panel share one pane; from lg on the session always shows and "pane" picks the side panel tab.
  // A maximized terminal hides the session view: whatever brings the session or the side panel forward restores it.
  const showSession = () => (setBottomMax(false), !wide(1024) && setPane("session"));
  /** Opens a file of the shown session (path relative to its cwd) in the files panel. */
  const openInPanel = (p: string, line?: number) => {
    setOpenFile({ path: joinPath(shown!.cwd, p), line, focus: true });
    reveal("files");
  };
  /** `owner`: a docked session's id and folder (GH-503); the dialog then reads that folder, not the shown session's. */
  const popFile = useCallback((path?: string, line?: number, opener?: HTMLElement | null, owner?: { id: string; cwd: string }) => {
    const cwd = owner?.cwd ?? panelTargetRef.current?.cwd;
    if (path && cwd) void editors.open(path, { cwd, line, outside: !inDir(path, cwd) });
    setFileDialog({ opener: opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null), owner });
  }, []);
  const openViewer = useOpenViewer(shown, (v) => (isFileTarget(v.target) ? popFile(v.target.path, v.target.line, v.opener) : setViewer(v)));
  /** A path in assistant text (absolute, inside the session cwd): the Files tab opens it at the line. */
  const openFileLink = useCallback(
    (path: string, line?: number, owner?: { id: string; cwd: string }) => {
      const cwd = owner?.cwd ?? panelTargetRef.current?.cwd;
      if (!cwd) return popFile(path, line, undefined, owner);
      const open = (p: string) => popFile(p, line, undefined, owner);
      // A bare name is looked up in the project: one match opens it, several go to quick open, none says so.
      resolveBareName(path, cwd, (query) => client.current!.request<FsSearchResult>({ type: "fs.search", cwd, query }, { timeoutMs: 10_000 }).then((r) => r.paths)).then(
        (r) => {
          if (!r) open(path);
          else if ("open" in r) open(r.open);
          else if ("pick" in r) (setQuickOpenQuery(r.pick), setQuickOpenOwner(owner), showQuickOpen());
          else setToast(tt("files.notFound", { name: r.missing }));
        },
        () => open(path),
      );
    },
    [],
  );
  const openFileLinkRef = useRef(openFileLink);
  openFileLinkRef.current = openFileLink;
  /** Plan pane / "Open in tab": reveals the Plan pane of the current session. */
  const showPlan = (sid = currentId) => {
    if (!sid || !isSession(sid)) return;
    if (areaOf(loadLayout(), "plan") === "main") return openPaneTab(refOf({ kind: "plan", owner: sid }));
    reveal("plan");
  };
  /** Artifacts pane (GH-176): its tab in the main area, or the dock pane, of session `sid`. */
  const showArtifacts = (sid = currentId) => {
    if (!sid || !isSession(sid)) return;
    if (areaOf(loadLayout(), "artifacts") === "main") return openPaneTab(refOf({ kind: "artifacts", owner: sid }));
    reveal("artifacts");
  };
  /** Move to Artifacts: the artifact tab closes and the pane selects its row. */
  const moveToArtifacts = (ref: string) => {
    const part = partIdOf(ref);
    if (!part) return;
    const owner = ownerOf(ref);
    closeGroup([ref], true);
    selectArtifact(owner, part, true);
    // The pane shows the shown session's artifacts: the owner shows first (closing the tab may have opened another session).
    if (areaOf(loadLayout(), "artifacts") !== "main") open(owner);
    showArtifacts(owner);
  };
  // A file tab that left the strip without Move to Files (its owner was removed or deleted) hands its file back to Files with the draft.
  useEffect(() => {
    const refs = new Set(tabs.map((t) => pathOf(t)));
    for (const t of Object.values(editorTabs)) if (t.item && !refs.has(t.path)) editors.toFiles(t.path);
  }, [tabs, editorTabs]);
  /** Files in the main area: its tab (of `owner`'s folder); in a dock: the dock. */
  const showFiles = (owner = paneOwner) => (areaOf(loadLayout(), "files") === "main" ? showKind("files", owner) : reveal("files"));
  /** Open in tab (GH-399): `path` (inside the owner's folder) as a main-area tab right of the owner's tab, one tab per file. The file leaves Files with its draft, cursor and undo history. */
  const openFileTab = (path: string, owner = paneOwner) => {
    const cwd = owner ? cwdOfOwner(owner) : undefined;
    if (!owner || !cwd || !inDir(path, cwd)) return;
    const ref = paneTabFor(ws.get().tabs, "file", owner, cwdOfOwner, path);
    // A file not loaded yet is read by its tab (a reload does the same). The item flag first: the Files editor parks its cursor and undo history before the tab mounts.
    editors.toItem(path);
    setFileDialog(undefined);
    openUi(ref);
    ws.dispatch({ type: "openPane", ref });
    setFileFocus((f) => ({ ref, seq: (f?.seq ?? 0) + 1 }));
  };
  /** Open file by path (GH-1112): the path dialog, the confirm for a file outside the allowed folders, and the "add as a project?" of `claude-ui open <folder>`. */
  const [pathDialog, setPathDialog] = useState<{ value: string; error?: string }>();
  const [outsideAsk, setOutsideAsk] = useState<{ path: string; done: (ok: boolean) => void }>();
  const lastOutsideAsk = useRef(outsideAsk);
  if (outsideAsk) lastOutsideAsk.current = outsideAsk;
  const [folderAsk, setFolderAsk] = useState<string>();
  const lastFolderAsk = useRef(folderAsk);
  if (folderAsk) lastFolderAsk.current = folderAsk;
  // One dialog, one question at a time: a second tab that needs a confirm waits for the first answer.
  const outsideQueue = useRef<Promise<unknown>>(Promise.resolve());
  const confirmOutside = (path: string) => {
    const ask = outsideQueue.current.then(() => new Promise<boolean>((done) => setOutsideAsk({ path, done })));
    outsideQueue.current = ask;
    return ask;
  };
  const ensureFile = (path: string): Promise<Readable> => ensureReadable(path, (m) => client.current!.request(m), confirmOutside);
  /** A file by absolute path in a standalone tab (no session, local side), also when it lies in a project. */
  async function openByPath(path: string) {
    const r = await ensureFile(path);
    if ("cancelled" in r) return;
    if ("error" in r) return setToast(r.error);
    const ref = paneTabFor(ws.get().tabs, "file", standaloneOwner(LOCAL_SIDE), cwdOfOwner, r.path);
    editors.toItem(r.path);
    setFileDialog(undefined);
    openUi(ref);
    ws.dispatch({ type: "openPane", ref });
    setFileFocus((f) => ({ ref, seq: (f?.seq ?? 0) + 1 }));
  }
  const submitPath = () => {
    const v = pathDialog?.value.trim() ?? "";
    if (!v) return;
    if (!/^(?:[a-z]:[\\/]|[\\/])/i.test(v)) return setPathDialog({ value: pathDialog!.value, error: tr("files.openPath.absolute") });
    setPathDialog(undefined);
    void openByPath(v);
  };
  // `claude-ui open <path>` (GH-1112) opens the page at #open-file=<path> or #open-folder=<path>: handled once the list is known, the hash replaced first (no loop).
  const handleOpenHash = () => {
    const o = openFromHash(location.hash);
    if (!o) return;
    history.replaceState(null, "", location.pathname + location.search);
    if (o.kind === "file") void openByPath(o.path);
    else if (projects.includes(o.path)) newSession(o.path);
    else
      // A folder outside the allowed folders cannot be a project: say so instead of asking.
      client.current!.request<FsOutsideResult>({ type: "fs.outside", path: o.path }).then(
        (r) => (r.state === "ask" ? setToast(tr("files.openPath.folderOutside", { path: r.path })) : setFolderAsk(r.path)),
        (e: Error & { code?: string }) => setToast(e.code === "not_local" ? tr("files.openPath.folderOutside", { path: o.path }) : e.message),
      );
  };
  const openHashRef = useRef(handleOpenHash);
  openHashRef.current = handleOpenHash;
  useEffect(() => {
    if (listLoaded && status === "connected") openHashRef.current();
  }, [listLoaded, status === "connected"]);
  useEffect(() => {
    const on = () => void (openFromHash(location.hash) && openHashRef.current());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  /** A Files open of a path that is a file tab: that tab takes the focus. */
  const focusFileTab = (path: string) => {
    const ref = ws.get().tabs.find((t) => pathOf(t) === path);
    // No ref (its owner is gone): the file goes back to Files with its draft.
    if (!ref) return void editors.toFiles(path);
    setFileDialog(undefined);
    open(ref);
    setFileFocus((f) => ({ ref, seq: (f?.seq ?? 0) + 1 }));
  };
  /** Reveal in Files: the tree shows the file (or the breadcrumb folder `dir`) of a file tab, which stays a tab. */
  const revealInFiles = (ref: string, dir?: string) => {
    const path = dir ?? pathOf(ref);
    if (!path) return;
    setTreeReveal((r) => ({ path, dir: !!dir, seq: (r?.seq ?? 0) + 1 }));
    showFiles(ownerOf(ref));
  };
  /** Move to Files: the tab closes without a question or toast, the file shows in Files with its draft. */
  const moveToFiles = (ref: string) => {
    const path = pathOf(ref);
    if (!path) return;
    editors.toFiles(path);
    closeGroup([ref], true);
    revealInFiles(ref, undefined);
  };
  /** Opens or focuses the Files / Git graph tab of the folder of `sid` (default: the shown session, else the one shown last). */
  const showKind = (p: "files" | "graph", sid = paneOwner) => {
    if (!sid) return setToast(tr("app.main.openSessionToShow", { pane: paneLabel(p) }));
    openPaneTab(paneTabFor(ws.get().tabs, p, sid, cwdOfOwner));
  };
  /** The tab of a pane ref takes the focus (its strip button; on a phone its body). */
  const focusTabOf = (ref: string) => {
    const focus = (frames: number) => {
      const strip = document.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(ref)}"] [role="tab"]`);
      const el = strip && strip.getClientRects().length > 0 ? strip : document.querySelector<HTMLElement>(`[data-pane-tab-body="${CSS.escape(ref)}"]`);
      if (el && el.getClientRects().length > 0) el.focus();
      else if (frames > 0) requestAnimationFrame(() => focus(frames - 1));
    };
    requestAnimationFrame(() => focus(60));
  };
  /** Opens (or focuses) a pane tab right of its owner's tab. */
  const openPaneTab = (ref: string, focus = true) => {
    openUi(ref);
    ws.dispatch({ type: "openPane", ref });
    if (focus) focusTabOf(ref);
    return ref;
  };
  /** Open in tab of an Artifact card (GH-400): the page of `partId` as a main-area tab right of its session's tab, one tab per part. */
  const openArtifactTab = (owner: string, partId: string) => openPaneTab(artifactRef(owner, partId));
  /** The shell takes the focus (GH-382 loud open), without a spawn. */
  const focusTerminal = (ref: string) => {
    setTermLoud(ref);
    termBump(ref, "focus");
  };
  /** Explicit open of a terminal tab: the shell takes the focus; `spawn`: a shell starts if the folder has none; `add`: New terminal on the shown tab. */
  const loudTerminal = (ref: string, { spawn = true, add = false } = {}) => {
    if (add && ref === activeId && termSeen.has(ref)) termBump(ref, "add");
    else if (spawn) setTermSpawn(ref);
    focusTerminal(ref);
    if (!lg) setPane("session");
    openUi(ref);
    ws.dispatch({ type: "openPane", ref });
  };
  /** Ctrl+`, the terminal buttons, New terminal, the narrow switcher with home = main: the current session's project terminal tab. */
  const showTerminal = (add = false) => (paneOwner ? loudTerminal(paneTabFor(ws.get().tabs, "terminal", paneOwner, cwdOfOwner), { add }) : setToast(tr("app.main.openSessionToShow", { pane: paneLabel("terminal") })));
  const showPlanRef = useRef(showPlan);
  showPlanRef.current = showPlan;
  const showPlanStable = useCallback(() => showPlanRef.current(), []);
  /** The body of a pane tab by kind. Terminal: its instance portals into its own host (or the dock host when carried). Plan: Activity; Files and Git graph: CSS hidden, so a hidden tab keeps its tree, editor tabs and loaded graph without effects re-running. */
  const paneTabBody = (ref: string) => {
    const kind = kindOf(ref);
    const here = onScreen(ref);
    const box = (cls: string) => (inSplit(ref) ? { ...splitProps(ref), className: `${splitProps(ref).className} ${cls}` } : { className: here ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden" });
    if (kind === "plan")
      return (
        <Activity key={ref} mode={here ? "visible" : "hidden"}>
          <div {...box("flex flex-col")} data-pane-tab-body={ref} tabIndex={-1}>
            <PlanPane view={views[ownerOf(ref)]} failed={failedTabs.has(ownerOf(ref))} label={tabLabel(ref)} onGoToRequest={() => goToRequest(ownerOf(ref))} />
          </div>
        </Activity>
      );
    if (kind === "artifacts") {
      const owner = ownerOf(ref);
      return (
        <Activity key={ref} mode={here ? "visible" : "hidden"}>
          <div {...box("flex flex-col")} data-pane-tab-body={ref} tabIndex={-1}>
            <Suspense fallback={<PaneFallback />}><ArtifactsPane view={views[owner]} owner={owner} failed={failedTabs.has(owner)} label={tabLabel(ref)} load={artifactLoad(owner)} connected={status === "connected"} onOpenTab={(partId) => openArtifactTab(owner, partId)} requestOlder={() => requestArtifacts(owner)} hidden={!here} /></Suspense>
          </div>
        </Activity>
      );
    }
    if (kind && isAddonPane(kind)) {
      const v = addonViewOf(enabledAddons(addons.addons), kind);
      return (
        <div key={ref} {...box("flex flex-col")} data-pane-tab-body={ref} tabIndex={-1}>
          {v && <AddonFrame addon={v.addon} entry={v.view.entry} role="pane" view={v.view.id} sessionId={ownerOf(ref)} session={views[ownerOf(ref)]} />}
        </div>
      );
    }
    const on = ref === activeId;
    if (kind === "terminal")
      return (
        <div key={ref} {...box("flex flex-col")} data-pane-tab-body={ref} tabIndex={-1}>
          {termSeen.has(ref) && <PaneSlot host={ref === carryRef ? hosts.terminal : hostOf(ref)} />}
        </div>
      );
    if (kind === "file" && isStandalone(ref)) {
      const path = pathOf(ref)!;
      return (
        <div key={ref} {...box("flex flex-col")} data-pane-tab-body={ref} tabIndex={-1}>
          <Suspense fallback={<PaneFallback />}><StandaloneFileTab
            store={editors}
            path={path}
            cwd={dirName(path)}
            client={client.current!}
            focusKey={fileFocus?.ref === ref ? fileFocus.seq : undefined}
            ensure={ensureFile}
            onCancel={() => closeGroup([ref], true)}
            onLink={(p) => void openByPath(p)}
            onFocusTab={() => focusTabOf(ref)}
          /></Suspense>
        </div>
      );
    }
    if (kind === "file") {
      const cwd = cwdOfOwner(ownerOf(ref));
      return (
        <div key={ref} {...box("flex flex-col")} data-pane-tab-body={ref} tabIndex={-1}>
          {cwd ? (
            <Suspense fallback={<PaneFallback />}><FileTab
              store={editors}
              path={pathOf(ref)!}
              cwd={cwd}
              client={client.current!}
              focusKey={fileFocus?.ref === ref ? fileFocus.seq : undefined}
              onSend={(mention) => (open(ownerOf(ref)), setInsert(mention))}
              onFolder={(dir) => revealInFiles(ref, dir)}
              onLink={(p, line) => (setOpenFile({ path: p, line }), showFiles(ownerOf(ref)))}
              onMoveToFiles={() => moveToFiles(ref)}
              onFocusTab={() => focusTabOf(ref)}
            /></Suspense>
          ) : (
            <p className="m-auto text-muted-foreground text-sm">{tr("app.main.loadingFile")}</p>
          )}
        </div>
      );
    }
    if (kind === "artifact") {
      const owner = ownerOf(ref);
      return (
        <div key={ref} {...box("flex flex-col")} data-pane-tab-body={ref} tabIndex={-1}>
          {/* Mounted once the list names the owner (the connection is up by then): the first request needs the client. */}
          {cwdOfOwner(owner) ? (
            <ArtifactTab
              partId={partIdOf(ref)!}
              title={paneTitle(ref)}
              load={(partId) => client.current!.request<ArtifactPreviewResult>({ type: "artifact.preview", sessionId: owner, partId })}
              connected={status === "connected"}
              onTitle={(t) => setArtTitles((m) => (m[ref] === t ? m : { ...m, [ref]: t }))}
            />
          ) : (
            <p className="m-auto text-muted-foreground text-sm">{tr("app.main.loadingPreview")}</p>
          )}
        </div>
      );
    }
    const cwd = cwdOfOwner(ownerOf(ref));
    const loading = <p className="m-auto text-muted-foreground text-sm">{tr(kind === "files" ? "app.main.loadingFiles" : "app.main.loadingGraph")}</p>;
    return (
      <div key={ref} {...box("flex flex-col")} data-pane-tab-body={ref} tabIndex={-1}>
        {!cwd ? (
          loading
        ) : kind === "files" ? (
          <Suspense fallback={<PaneFallback />}><FilesPanelTab
            client={client.current!}
            status={status}
            cwd={cwd}
            side={sideOf.sideOf(cwd)}
            sideLabel={sideOf.label(cwd)}
            onSend={(mention) => (open(ownerOf(ref)), setInsert(mention))}
            onCopy={copyText}
            onViewer={(path) => popFile(path)}
            editors={editors}
            sync={false}
            suspended={!!fileDialog || !here}
            onPopOut={() => popFile()}
            onShowChanges={(path) => (setChangesReveal((r) => ({ path, seq: (r?.seq ?? 0) + 1 })), reveal("changes"))}
            onFindInFiles={() => showFind()}
            openPath={on ? openFile?.path : undefined}
            openLine={on ? openFile?.line : undefined}
            openFocus={on ? openFile?.focus : undefined}
            onOpenTab={(p) => openFileTab(p, ownerOf(ref))}
            onItem={focusFileTab}
            revealPath={treeReveal && inDir(treeReveal.path, cwd) ? treeReveal : undefined}
            onRevealed={() => setTreeReveal(undefined)}
            onOpened={() => setOpenFile(undefined)}
            watch={NO_WATCH}
            showTree={fileTree}
            onToggleTree={() => setFileTree((v) => !v)}
            gitStamp={treeStamp}
            repos={cwd === panelCwd ? repoList : undefined}
            onShowGraph={() => reveal("graph")}
            onOpenCommit={openCommit}
            visible={here && (lg || pane === "session")}
          /></Suspense>
        ) : (
          <Suspense fallback={loading}>
            <GraphTab client={client.current!} cwd={cwd} hidden={!here || (!lg && pane !== "session")} connected={status === "connected" && synced} openFiles={openFiles} seq={reposSeq} repoKey={repoProjectKey(cwd, worktrees, listLoaded)} />
          </Suspense>
        )}
      </div>
    );
  };
  /** "Go to request": the session of the plan, then the plan approval's popup button, else its first control (no answer by accident). */
  const goToRequest = (sid: string) => {
    open(sid);
    showSession();
    const focus = (frames: number) => {
      const root = document.getElementById(`split-${sid}`) ?? document.querySelector(`[data-docked-session="${sid}"]`) ?? document;
      const panel = [...root.querySelectorAll<HTMLElement>('[data-testid="permission-panel"]')].find((e) => e.getClientRects().length > 0);
      const target = panel?.querySelector<HTMLElement>('[data-testid="plan-open"]') ?? panel?.querySelector<HTMLElement>("button, input");
      if (target) target.focus();
      else if (frames > 0) requestAnimationFrame(() => focus(frames - 1));
    };
    requestAnimationFrame(() => focus(60));
  };
  const latest = useMemo(() => (view ? latestPlan(view) : undefined), [view?.parts, view?.aux]);
  /** Toggle file tree: hides the tree when it shows; otherwise shows it with the Files tab (and the side panel on wide screens), like openInPanel. */
  const toggleFileTree = () => {
    setBottomMax(false);
    if (fileTree && inSight("files")) return setFileTree(false);
    setFileTree(true);
    reveal("files");
  };
  // Project settings (GH-894): the draft's project may set Engine, model and effort of a new session.
  const draftOverrides = overridesOf(settingsView?.projectOverrides, cwdSides, draftProject, worktrees);
  // Under the overrides, the Project's last choice (daemon Settings projects.lastUsed), then the global last Engine.
  const start = draftStart(draftOverrides, lastEngine, pick, lastUsedOf(settingsView?.projectLastUsed, cwdSides, draftProject, worktrees));
  const draftEngine = start.engine;
  const engineEntry = enginesOf(draftProject).find((e) => e.engine === draftEngine);
  // An Engine whose modes include auto (it depends on the model): the start modes follow the model and the daemon config; another: the modes it lists.
  const modesFor = (engine: Engine, model: string) => {
    const row = enginesOf(draftProject).find((e) => e.engine === engine);
    const modes = row && engineCapabilities(row).permissionModes;
    if (row && !modes!.includes("auto")) return row.permissionModes;
    return permissionModesFor({ modes, allowBypass: newModes.includes("bypassPermissions"), supportsAuto: modelsOf(engine, draftProject).some((m) => m.value === model && m.supportsAutoMode) });
  };
  const draftModes = modesFor(draftEngine, start.model);
  // The model list of an Engine is fetched the first time a session or the draft of it shows (Claude's came with the connection).
  const shownEngine: Engine | undefined = draftShown ? draftEngine : shown ? engineOf(shown) : undefined;
  const shownCaps = (draftShown ? engineEntry?.capabilities : shown ? capabilitiesOf(shown) : undefined) ?? ALL_CAPABILITIES;
  const shownCwd = draftShown ? draftProject : shown?.cwd;
  // GH-900: the Claude account the shown Session (or the draft's Project) runs on. An older daemon sends no per-account usage: the global meter stays.
  const acctView = { overrides: settingsView?.projectOverrides, cwdSides, worktrees, account: claudeAccount, accounts: claudeAccounts };
  const acct = accountScopeOf(acctView, shownCwd);
  const projectScope = !!acct.project && Object.keys(accountUsage).length > 0;
  globalKey.current = accountScopeOf({ ...acctView, overrides: undefined }, undefined).key;
  acctShownKey.current = projectScope ? acct.key : globalKey.current;
  const accountName = (key: string) => (key === "" ? tr("app.plan.accountDefaultShort") : key === "cli" ? tr("app.plan.accountCli") : (claudeAccounts.find((a) => a.id === key)?.name ?? key));
  const setProjectAccount = (cwd: string, account: string | undefined) =>
    void client.current!.request(overridesRequest(settingsView?.projectOverrides, LOCAL_SIDE, cwd, { account }, settingsView?.projectPatch)).catch((e) => setError((e as Error).message));
  const planProject: PlanProject | undefined = projectScope
    ? { name: projectName(acct.project!), account: accountName(acct.key), globalName: accountName(globalKey.current), onGlobal: () => setProjectAccount(acct.project!, undefined), onSettings: () => setProjectSettings({ open: true, cwd: acct.project! }) }
    : undefined;
  const meterUsage = projectScope ? (accountUsage[acct.key] ?? null) : plan;
  const shownList = shownEngine ? modelsOf(shownEngine, shownCwd) : undefined;
  useEffect(() => {
    if (shownEngine && status === "connected") catalogue.load(sourceOf(shownEngine, shownCwd));
  }, [shownEngine, shownCwd, status, shownList]); // a provider change drops the list: fetched again
  // The settings default applies only where the draft's model offers it (auto needs support); else Ask.
  const draft: StartOptions = { ...pick, engine: draftEngine, model: start.model, effort: start.effort, mode: pick.mode ?? draftStartMode(draftModes, defaultMode) };
  // A model without auto support takes the draft out of auto mode, like the daemon does for a session.
  const changeDraft = (d: StartOptions) => {
    if (d.engine !== draft.engine) {
      // Another Engine has its own models, modes and effort levels.
      const offered = modesFor(d.engine!, "default");
      return setDraft({ engine: d.engine, mode: pick.mode && offered.includes(pick.mode) ? pick.mode : undefined });
    }
    const list = modelsOf(draftEngine, draftProject);
    const lost = d.mode === "auto" && !list.some((m) => m.value === d.model && m.supportsAutoMode);
    if (lost) setToast(autoUnavailable(list, d.model));
    // A field the user did not change stays as picked (absent: the Project's value or Default), so a change of mode does not pin the Project's values (GH-894).
    // A picked model or effort belongs to the Engine it was picked for: it pins that Engine, so a project switch cannot send it to another one.
    const kept = { engine: d.model !== draft.model || d.effort !== draft.effort ? draft.engine : pick.engine, model: d.model === draft.model ? pick.model : d.model, effort: d.effort === draft.effort ? pick.effort : d.effort };
    setDraft(lost ? { ...d, ...kept, mode: "default" } : { ...d, ...kept, mode: d.mode === draft.mode ? pick.mode : d.mode });
    // GH-722: the same other mode picked three times in a row in a new session suggests it as the Default permission mode.
    const mode = lost ? undefined : d.mode;
    if (mode && mode !== draft.mode && (SESSION_MODES as readonly string[]).includes(mode))
      offer("defaultMode", { mode, def: sessionsMode ?? defaultMode, streak: streak(mode, "defaultMode"), label: tr(MODE_LABEL[mode as PermissionMode].label) }, () => void client.current!.request({ type: "settings.set", patch: { sessions: { defaultMode: mode as (typeof SESSION_MODES)[number] } } }).catch((e) => setError((e as Error).message)));
  };
  // The new-session tab's mode comes from the Claude settings of its project, read again each time the tab is shown.
  useEffect(() => {
    if (!draftShown || !draftProject || status !== "connected") return;
    let stale = false;
    client.current!.request<DefaultModeResult>({ type: "session.defaultMode", cwd: draftProject }).then(
      (r) => !stale && setDefaultMode(r.mode ?? "default"),
      () => {},
    );
    return () => void (stale = true);
  }, [draftShown, draftProject, status, draftOverrides.mode]);
  const project = draftShown ? draftProject : shown?.cwd;
  const projectSession = draftShown ? undefined : shown?.id;
  const openMcp = (server?: string) => project && setMcp({ open: true, cwd: project, sessionId: projectSession, server });
  const openPlugins = () => project && setPlugins({ open: true, cwd: project, sessionId: projectSession });
  const openAddons = () => setAddonsOpen(true);
  // The host side of the addon bridge (AddonFrame gates every call first). Stable object, current closures through the ref.
  const addonImpl = useRef<AddonApi>(undefined as never);
  addonImpl.current = {
    // Never sends: the owner session's prompt box when it shows, else its saved draft.
    insert: (sid, text) => {
      if (shown?.id === sid && !paneRef) return setInsert(text);
      saveDraft(sid, loadDraft(sid) + text);
      announceDraft(sid);
    },
    status: (sid, addon, text) =>
      setAddonStatus((s) => {
        const { [addon]: _, ...rest } = s[sid] ?? {};
        return { ...s, [sid]: text === null || text === "" ? rest : { ...rest, [addon]: text } };
      }),
    toast: (addon, text) => setToast(`${addon}: ${text}`),
    refused: (addon, type, message) => {
      console.warn(`[addon ${addon}] refused ${type}: ${message}`);
      if (logAllowed(logSeen.current, addon, Date.now())) changeAddonLog({ add: addon, entry: { at: Date.now(), level: "warn", text: `refused ${type}: ${message}` } });
      if (!refusedShown.current.has(addon)) (refusedShown.current.add(addon), setToast(tr("addons.refused", { name: addon, type })));
    },
    log: (addon, level, text) => logAllowed(logSeen.current, addon, Date.now()) && changeAddonLog({ add: addon, entry: { at: Date.now(), level, text } }),
  };
  // Command handlers (`/addon:cmd`): one hidden frame per enabled addon with commands, for the shown session (a new frame, so a fresh `init`, on a session switch).
  const commandFrames = useRef(new Map<string, AddonHandle>());
  const commandSession = shown && !draftShown && !paneRef ? shown.id : undefined;
  const runAddonCommand = useCallback((sid: string, c: { addon: string; name: string; args: string }) => {
    const h = commandFrames.current.get(`${c.addon}:${sid}`);
    if (h) h.post({ type: "command.run", name: c.name, args: c.args });
    else setToast(tr("addons.commandNotReady", { name: c.addon }));
  }, []);
  const addonApi = useMemo<AddonApi>(() => ({ insert: (...a) => addonImpl.current.insert(...a), status: (...a) => addonImpl.current.status(...a), toast: (...a) => addonImpl.current.toast(...a), refused: (...a) => addonImpl.current.refused(...a), log: (...a) => addonImpl.current.log(...a) }), []);
  useEffect(() => {
    if (status !== "connected") return;
    let stale = false;
    // A daemon without addons (a Side-only setup) answers addons_unavailable: no addons, no message.
    client.current!.request<AddonsListResult>({ type: "addons.list" }).then(
      (r) => !stale && (setAddons({ addons: r.addons ?? [], picks: r.picks ?? {} }), changeAddonLog({ keep: (r.addons ?? []).map((a) => a.name) }), setAddonsReady(true)),
      () => !stale && (setAddons(EMPTY_ADDONS), setAddonsReady(true)),
    );
    return () => void (stale = true);
  }, [status === "connected", addonsRev]);
  // The addon log outlives a reload (GH-520): this browser's localStorage.
  // Themes and CSS of the enabled addons (GH-516): the rules and links exist exactly while the addon is enabled.
  useEffect(() => {
    const on = enabledAddons(addons.addons);
    applyAddonThemes(addonThemes(on));
    applyAddonCss(on);
    // A disabled or removed addon's status entries go.
    const names = new Set(on.map((a) => a.name));
    setAddonStatus((s) => (Object.values(s).every((m) => Object.keys(m).every((n) => names.has(n))) ? s : Object.fromEntries(Object.entries(s).map(([sid, m]) => [sid, Object.fromEntries(Object.entries(m).filter(([n]) => names.has(n)))]))));
  }, [addons.addons]);
  const openSkills = () => project && setSkillsDialog({ open: true, cwd: project, sessionId: projectSession });
  /** Shells list (GH-442) of session `sessionId`. */
  const openShells = (sessionId = projectSession) => sessionId && setShellsDialog({ open: true, sessionId });
  /** `/resume` (GH-100): shows the sidebar (the drawer below md) with the session search on this project's repository, then the typed text. */
  const openResume = (arg?: string) => {
    if (!project) return;
    if (wide(768)) setSidebar(true);
    else setDrawer(true);
    const name = projectName(projectOf(project, worktrees));
    setResumeSearch((s) => ({ text: resumeSearchText(name, arg), seq: (s?.seq ?? 0) + 1 }));
  };
  const openDialog = (d: DialogName, arg?: string) => (d === "mcp" ? openMcp() : d === "plugins" ? openPlugins() : d === "addons" ? openAddons() : d === "resume" ? openResume(arg) : d === "shells" ? openShells() : openSkills());
  // The dialog lists the commands of its session (none on the new-session tab), plus the ones the web app handles itself.
  const dialogSession = skillsDialog?.sessionId ? views[skillsDialog.sessionId] : undefined;
  const skillsCommands = dialogSession?.commands.length ? withDialogCommands(dialogSession.commands) : [];
  /** A command row was clicked: `/name ` goes into the prompt box, a command without arguments is sent (a dialog command opens its dialog). */
  const runCommand = (r: ReturnType<typeof choose>) => {
    if ("text" in r) return setInsert(r.text.trimEnd());
    const dialog = dialogOf(r.send, dialogSession?.commands);
    if (dialog) return openDialog(dialog, dialogArg(r.send));
    if (!skillsDialog?.sessionId) return;
    client.current!.request({ type: "session.prompt", sessionId: skillsDialog.sessionId, text: r.send, images: [] }).catch((e) => setError((e as Error).message));
  };
  const mcpRows = async () =>
    project
      ? paletteOrder((await client.current!.request<McpListResult>({ type: "mcp.list", cwd: project, ...(projectSession && { sessionId: projectSession }) })).servers).map((x) => ({
          id: `mcp:${x.name}`,
          groupId: "mcp", group: tr("app.cmd.mcp"),
          title: x.name,
          description: tr("app.main.mcpDetails"),
          meta: `${statusIcon(x.status)} ${statusLabel(x.status)}`,
          searchOnly: true,
          run: () => openMcp(x.name),
        }))
      : [];
  // Palette "New worktree…": the shown project's repository, when its main checkout is inside the roots.
  const gitProject = project ? projectOf(project, worktrees) : undefined;
  const canWorktree = !!gitProject && !!worktrees[gitProject]?.some((w) => w.main && !w.outsideRoots);
  // `id`: the tab just selected, which this render does not show yet.
  /** After a split action: a pane tab's body, else the session's prompt box. */
  const focusSplitContent = (t: string) => {
    const kind = isPaneRef(t) ? kindOf(t) : undefined;
    if (kind === "terminal") focusTerminal(t);
    else if (kind === "file") setFileFocus((f) => ({ ref: t, seq: (f?.seq ?? 0) + 1 }));
    else if (kind) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-pane-tab-body="${CSS.escape(t)}"]`)?.focus());
    else focusShownPrompt(t);
  };
  const focusShownPrompt = (id = activeId) => {
    if (id !== NEW_TAB) showSession();
    else setBottomMax(false);
    // After the render: only the shown tab's prompt box has a layout box; in a split only the active split's (never the other one's).
    // A session that just opened (Reopen closed tab, Go to tab N after a reload) has its prompt box once its view loaded: wait for it, up to 1 s.
    const focus = (frames: number) => {
      const el = id === NEW_TAB ? newPrompt.current : shownPrompt();
      if (el) el.focus();
      else if (frames > 0) requestAnimationFrame(() => focus(frames - 1));
    };
    requestAnimationFrame(() => focus(60));
  };
  // Wide: the terminal pane wherever it lives (VS Code: Ctrl+` reveals the view); it shows -> its area hides. Narrow: the terminal pane.
  /** Log in to Claude: reveals the terminal pane and starts `claude auth login` in it (the daemon of the shown project runs it). */
  const openLogin = () => {
    if (!panelCwd) return setToast(tr("app.login.noProject"));
    setLoginAsk(true);
    if (termHome === "main") return showTerminal();
    askTerminal();
    if (!wide(1024)) return setPane("terminal");
    if (shows("terminal")) setTermFocusReq((n) => n + 1);
    reveal("terminal");
  };
  /** Run a command in the shown project's terminal: reveals the pane like the login does, the panel types the command. */
  const runInTerminal = (command: string) => {
    if (!panelCwd) return setToast(tr("app.run.noProject"));
    setRunAsk((r) => ({ command, n: (r?.n ?? 0) + 1 }));
    if (termHome === "main") return showTerminal();
    askTerminal();
    if (!wide(1024)) return setPane("terminal");
    if (shows("terminal")) setTermFocusReq((n) => n + 1);
    reveal("terminal");
  };
  const toggleTerminal = () => {
    if (termHome === "main") return showTerminal();
    if (!wide(1024)) return pane === "terminal" ? setPane("session") : (askTerminal(), setPane("terminal"));
    if (!inSight("terminal")) return (askTerminal(), shows("terminal") && setTermFocusReq((n) => n + 1), reveal("terminal"));
    openArea(termDock, false);
    focusShownPrompt();
  };
  /** Reopen closed tab (palette, tab menu): the newest closed session that still exists, back in its place. */
  const reopenClosed = () => {
    const before = ws.get().active;
    const { reopened: id } = ws.dispatch({ type: "reopen" });
    if (!id) return;
    afterOpen(before);
    if (isPaneRef(id)) focusTabOf(id);
    else focusShownPrompt(id);
  };
  const reopen = reopenable(lay, existsTab);
  const movingShells = useRef(new Set<string>());
  // Session commands follow the owner of the active pane only while its session is in the split.
  // The file the Files editor shows (not a file tab), inside the owner's folder: the palette's "Open in tab".
  const filesTab = editorTabs[editors.get().activePath ?? ""];
  const activeFilesPath = inSight("files") && filesTab && !filesTab.item && paneOwner && inDir(filesTab.path, cwdOfOwner(paneOwner) ?? "\0") ? filesTab.path : undefined;
  const ownerOnScreen = !paneRef || (splitShown && split!.ids.includes(currentId!));
  // GH-722: what the Changes tab shows (its selected row, selected diff lines) and the file manager target: the Files editor's file, else the selected Changes row, else the folder.
  const changesNow = useChangesFocus();
  const changesShown = inSight("changes");
  const selectedChange = changesShown && changesNow.selected ? changesNow.selected : undefined;
  const revealCwd = panelTarget?.cwd ?? shownCwd;
  const revealPath = activeFilesPath ?? selectedChange?.path ?? revealCwd;
  // The Project's account as the radio list checks it: Default without an env token is the CLI login.
  const projectAccount = overridesOf(settingsView?.projectOverrides, cwdSides, shownCwd, worktrees).account;
  const switcherActive = projectAccount === "" && !claudeEnvToken ? "cli" : projectAccount;
  const accountChoices = [...(planProject ? [{ id: GLOBAL_ROW, title: tr("app.plan.accountGlobal", { name: planProject.globalName }) }] : []), ...(claudeEnvToken ? [{ id: "", title: tr("app.plan.accountDefault") }] : []), { id: "cli", title: tr("app.plan.accountCli") }, ...claudeAccounts.map((a) => ({ id: a.id, title: a.name }))];
  const gitAsk = (pane: "changes" | "graph", ask: Parameters<typeof askPanel>[0]) => () => (reveal(pane), askPanel(ask));
  const commands = appCommands({
    newWorktree: canWorktree ? () => setCreatingWt(gitProject) : undefined,
    askAside: shown && !paneRef && !draftShown ? () => setInsert("/btw ") : undefined,
    cleanUp: Object.values(worktrees).some((l) => l.some((w) => !w.main)) || list.some((x) => x.coordinatorId) ? () => setCleanup({ kind: "all" }) : undefined,
    tabs: strip,
    openIds: tabs,
    activeId,
    panels: panelHost,
    dockSession: lg && shown && !paneRef && !draftShown ? (a) => dockSession(shown.id, a) : undefined,
    splitRight: lg && canSplit(lay, activeId ?? "", "row") ? () => splitTab(activeId!, "row") : undefined,
    splitDown: lg && canSplit(lay, activeId ?? "", "col") ? () => splitTab(activeId!, "col") : undefined,
    splitNext: splitShown ? () => { const t = nextSplit(split!, 1); focusSplit(t); focusSplitContent(t); } : undefined,
    splitPrev: splitShown ? () => { const t = nextSplit(split!, -1); focusSplit(t); focusSplitContent(t); } : undefined,
    splitPrompt: splitShown && isPaneRef(activeId) && split!.ids.some(isSession),
    joinSplits: split ? joinSplits : undefined,
    sessions: list,
    session: draftShown
      ? { model: draft.model, effort: draft.effort, mode: draft.mode, modes: draftModes, capabilities: engineEntry?.capabilities, running: false, prompts: [], draft: true }
      : shown && ownerOnScreen ? {
      model: view?.model ?? shown.model,
      effort: view?.effort ?? shown.effort,
      mode: view?.permissionMode ?? shown.permissionMode,
      modes: modesOf(shown.permissionModes, view?.model ?? shown.model, modelsOf(engineOf(shown), shown.cwd), capabilitiesOf(shown)),
      capabilities: capabilitiesOf(shown),
      running: view?.state === "running" || view?.state === "needs_input" || (view?.state === "idle" && !!view.working && !view.externalTurn && engineOf(shown) === "opencode"),
      prompts: timeline(view!).flatMap((i) => (i.kind === "part" && i.part.type === "user_text" && !(isCoordinator(shown.id) && noticeMarker(i.part.text)) && !quickCompactOf(i.part.text) ? [{ id: i.part.id, text: summarizePasted(i.part.text) }] : [])),
    } : undefined,
    runInBackground: shown && ownerOnScreen && !draftShown && view && foregroundShells(view, engineOf(shown) === "claude").length
      ? () => {
          // A second press while a move is pending, or before the card shows the move (an inline task's call stays running until its placeholder), would only get unknown_shell: the id stays until a failure.
          for (const c of foregroundShells(view, engineOf(shown) === "claude")) {
            if (movingShells.current.has(c.toolUseId)) continue;
            movingShells.current.add(c.toolUseId);
            client.current!.request({ type: "session.backgroundShell", sessionId: shown.id, toolUseId: c.toolUseId })
              .catch((e) => (movingShells.current.delete(c.toolUseId), setError((e as Error).message)));
          }
        }
      : undefined,
    models: shownEngine ? modelsOf(shownEngine, shownCwd) : models,
    canQuickOpen,
    newSession: () => newSession(),
    selectTab: open,
    closeTab: close,
    // Only while a chip shows for the group (2 or more groups, or compact tabs), like the chip menu.
    closeGroup: grouping !== "none" && activeId && groupOfTab(activeId) && (compact || new Set(strip.map(groupOfTab).filter(Boolean)).size > 1) ? () => requestCloseGroup(groupOfTab(activeId), strip.filter((id) => groupOfTab(id) === groupOfTab(activeId))) : undefined,
    // Like the tab menu's items: only while something would close (not pinned ones).
    closeOthers: activeId && closeTargets(strip, pinnedSet, activeId, "others").length && strip.includes(activeId) ? () => tabCommand(activeId, "closeOthers") : undefined,
    closeRight: activeId && closeTargets(strip, pinnedSet, activeId, "right").length && strip.includes(activeId) ? () => tabCommand(activeId, "closeRight") : undefined,
    closeAll: closeTargets(strip, pinnedSet, activeId ?? "", "all").length ? () => tabCommand(activeId ?? strip[0]!, "closeAll") : undefined,
    tabCleanup: cleanupInfo(),
    cleanUpTabs: (rule) => cleanUp(rule),
    togglePin: activeId && activeId !== NEW_TAB && activeId !== FOCUS_TAB && strip.includes(activeId) ? () => togglePin(activeId) : undefined,
    pinned: !!activeId && pinnedSet.has(activeId),
    quickOpen: showQuickOpen,
    openPath: () => setPathDialog({ value: "" }),
    findInFiles: () => showFind(),
    replaceInFiles: () => showFind(true),
    // md: the sidebar breakpoint; below it the sidebar is a drawer.
    toggleSidebar: () => (wide(768) ? setSidebar((v) => !v) : setDrawer((v) => !v)),
    // lg: the side panel breakpoint; below it the session and the files share one pane.
    toggleFileTree,
    toggleSidePanel: () => (sideEmpty ? undefined : (setBottomMax(false), wide(1024) ? setPanel((v) => !v) : setPane(pane === "session" ? "files" : "session"))),
    toggleTerminal,
    // The pane that shows already: focus goes back to the prompt (VS Code's Explorer key does the same).
    showPane: (p) => {
      if (areaOf(layout, p) === "main") return reveal(p);
      if (inSight(p)) return focusShownPrompt();
      reveal(p);
    },
    newTerminal: () => {
      if (termHome === "main") return showTerminal(true);
      if (inSight("terminal")) return setTerminalTick((n) => n + 1);
      askTerminal();
      // It may be the shown pane already, behind a maximized bottom panel: the shell takes the focus once it is in sight.
      if (shows("terminal")) setTermFocusReq((n) => n + 1);
      reveal("terminal");
    },
    commitBox: (what) => (reveal("changes"), askCommitBox(what)),
    // GH-722: the panel that owns the action takes the ask (panel-ask.ts). They show only in a git repository with panels (appCommands).
    rollback: gitAsk("changes", { kind: "rollback" }),
    newBranch: gitAsk("graph", { kind: "branch", action: "new" }),
    checkout: gitAsk("graph", { kind: "branch", action: "checkout" }),
    smartCheckout: gitAsk("graph", { kind: "branch", action: "checkoutSmart" }),
    stash: gitAsk("graph", { kind: "stash" }),
    merge: gitAsk("graph", { kind: "branch", action: "merge" }),
    rebase: gitAsk("graph", { kind: "branch", action: "rebase" }),
    annotate: activeFilesPath ? () => askPanel({ kind: "annotate", path: activeFilesPath }) : undefined,
    revealFile: openExternal && revealCwd && revealPath && openExternal.canOpen(revealCwd) ? () => openExternal.run(revealPath, "reveal", revealCwd) : undefined,
    addToPrompt: selectedChange && !selectedChange.deleted ? () => (setInsert(fileMention(selectedChange.path, selectedChange.cwd)), setPane("session")) : undefined,
    sendSelection: changesShown && changesNow.hasDiffSelection ? () => askPanel({ kind: "sendSelection" }) : undefined,
    accounts: shownCaps.account ? (planProject ? { choices: accountChoices, active: switcherActive, project: true, switchTo: (id) => (id === GLOBAL_ROW ? planProject.onGlobal() : setProjectAccount(acct.project!, id)) } : { choices: accountChoices, active: claudeAccount === "" && !claudeEnvToken ? "cli" : claudeAccount, switchTo: (id) => void client.current!.request({ type: "settings.set", patch: { claude: { account: id } } }).catch((e) => setError((e as Error).message)) }) : undefined,
    resetLayout: resetPanes,
    flipSide: () => saveLayout(flipSide(layout)),
    side: layout.side,
    canReopen: !!reopen,
    reopenTab: reopenClosed,
    openShortcuts: () => setShortcutsOpen(true),
    isGit,
    viewChanges: shown && !draftShown ? () => openViewer({ kind: "changes" }) : undefined,
    viewPlan: shown && !draftShown && latest ? () => openViewer({ kind: "plan", plan: latest }) : undefined,
    showPlan: shown && !draftShown && latest ? () => showPlan() : undefined,
    showArtifacts: shown && !draftShown && panelHasArtifacts ? () => showArtifacts() : undefined,
    openFileTab: activeFilesPath ? () => openFileTab(activeFilesPath) : undefined,
    homes: { artifacts: panelHasArtifacts ? areaOf(layout, "artifacts") : undefined, plan: areaOf(layout, "plan"), files: areaOf(layout, "files"), graph: areaOf(layout, "graph"), terminal: termHome },
    moveKind: (p, to) => move(p, to),
    focusPrompt: (id?: string) => {
      const s = !id && splitShown && isPaneRef(activeId) ? split!.ids.find(isSession) : undefined;
      if (s) focusSplit(s);
      focusShownPrompt(id ?? s);
    },
    setModel: (model) => (draftShown ? changeDraft({ ...draft, model }) : configure({ type: "session.setModel", sessionId: shown!.id, model })),
    setEffort: (effort) => (draftShown ? setDraft((d) => ({ ...d, effort, engine: draftEngine })) : configure({ type: "session.setEffort", sessionId: shown!.id, effort })),
    setMode: (mode) => (draftShown ? setDraft((d) => ({ ...d, mode })) : configure({ type: "session.setPermissionMode", sessionId: shown!.id, mode })),
    rewind: (id) => (setRewindTo(id), showSession()),
    stop: () => client.current!.request({ type: "session.interrupt", sessionId: shown!.id }).catch((e) => setError((e as Error).message)),
    openFocus: () => open(FOCUS_TAB),
    focusNotifications: notify.cards.length ? () => setCardFocus((n) => n + 1) : undefined,
    nextWaiting: waiting.length ? () => (open(FOCUS_TAB), setFocusSel(nextWaiting(waiting, activeId === FOCUS_TAB ? focusSel ?? waiting[0]?.part.id : undefined)?.part.id)) : undefined,
    toggleSignalOnly: () => saveSignalOnly(!loadSignalOnly()),
    toggleKeepAwake: awake.supported ? toggleScreen : undefined,
    toggleComputerAwake: computerAwake?.supported ? () => void setComputer(!computerAwake.on) : undefined,
    toggleChrome: chromeOn === undefined ? undefined : () => void client.current!.request({ type: "settings.set", patch: { chrome: { enabled: !chromeOn } } }).catch((e) => setError((e as Error).message)),
    openSettings: () => setSettingsOpen(true),
    checkUpdate: () => void checkUpdate().then((r) => !r.latest && setToast(tr("app.update.upToDate", { version: r.current })), (e) => setToast(checkError(e))),
    startGuide: () => startGuide("palette"),
    resetKeyTips: () => (resetAllKeyTips(), setToast(tr("app.main.tipsReset"))),
    openMcp: project ? () => openMcp() : undefined,
    openSkills: project ? openSkills : undefined,
    openShells: shown && !draftShown ? () => openShells(shown.id) : undefined,
    openPlugins: project ? openPlugins : undefined,
    openAddons,
    newProject: () => (setDrawer(false), setOpeningProject("new")),
    cloneRepo: () => (setDrawer(false), setOpeningProject("clone")),
  });
  // Guided tour. The tour gets its key text only from here (the user's keymap, not the palette rows).
  const sessionIdle = !!shown && shownState(view) === "idle";
  const guideHost: GuideHost = {
    // The user's own bindings (a rebound or removed key shows as such); App re-renders on a keymap change.
    keyOf: (id) => specOf(id),
    openProject: () => (setDrawer(false), setOpeningProject("open")),
    openSettings: () => setSettingsOpen(true),
    openShortcuts: () => setShortcutsOpen(true),
    closeDrawer: () => setDrawer(false),
  };
  const startRun = (chapter: ChapterId, from?: "settings" | "palette") => {
    const ids = stepsFor(chapter, { session: !!shown, git: isGit, narrow: !wide(768) }).map((s) => s.id);
    const step = guideState.current?.step;
    setGuideRun((r) => ({ n: (r?.n ?? 0) + 1, ids, chapters: chaptersOf(ids), start: step && ids.includes(step) ? step : undefined, from }));
  };
  // Settings > Help & about > Restart guide and the palette's "Show guide": both chapters pending again, from the first step.
  const startGuide = (from?: "settings" | "palette") => {
    guideState.current = restartGuide(guideState.current ?? decideFirstUse(false, 0));
    saveGuide(guideState.current);
    setGuideReady(true);
    if (from === "settings") setSettingsOpen(false);
    setDrawer(false);
    startRun("basics", from);
  };
  // An automatic start waits for the shown session (a reload restores its tab a moment after the list) and its git status, so the run's step count is final (a restored tab that never shows: 3 s at most).
  const [guideWaited, setGuideWaited] = useState(false);
  useEffect(() => {
    if (!guideReady) return;
    const t = setTimeout(() => setGuideWaited(true), 3000);
    return () => clearTimeout(t);
  }, [guideReady]);
  const guideSettled = shown ? gitChecked === shown.cwd : !activeId || activeId === NEW_TAB || guideWaited;
  useEffect(() => {
    if (!guideReady || guideRun || !guideState.current || !guideSettled) return;
    const chapter = autoChapter(guideState.current, { session: sessionIdle });
    if (chapter) startRun(chapter);
  }, [guideReady, guideRun, sessionIdle, guideSettled]);
  // The shown session's tab closed (another client) while "Your session" showed: the tour is over.
  useEffect(() => {
    if (guideRun && !shown && guideStep.current && stepById(guideStep.current)?.chapter === "session") endGuide("done");
  }, [!!shown]);
  const endGuide = (outcome: "done" | "skipped") => {
    const s = guideState.current;
    if (s && guideRun) {
      guideState.current = outcome === "done" ? finishRun(s, guideRun.chapters) : skipGuide(s);
      saveGuide(guideState.current);
    }
    setGuideRun(undefined);
    guideStep.current = undefined;
    if (outcome === "skipped") setToast(tr("app.main.tourClosed"));
  };
  // Another tab of this profile finished or skipped the tour: this one ends it too.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== GUIDE_KEY) return;
      const s = parseGuide(e.newValue, false);
      if (!settled(s)) return;
      guideState.current = s;
      setGuideRun(undefined);
    };
    addEventListener("storage", onStorage);
    return () => removeEventListener("storage", onStorage);
  }, []);
  // App shortcuts. Each has Ctrl, Cmd or Alt, so it also fires in the prompt box; an open dialog (quick open, palette) owns the keyboard.
  // A shortcut whose command does not apply now is left to the browser (e.g. Ctrl+P prints without a session).
  const latestCommands = useRef(commands);
  latestCommands.current = commands;
  useEffect(() => {
    if (status === "unauthorized") return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || isImeKey(e) || document.querySelector('[aria-modal="true"]')) return;
      const isPalette = [specOf("palette.open"), specOf("palette.alt")].some((k) => k && matchesKey(k, e));
      const c = isPalette ? undefined : shortcutFor(latestCommands.current, e);
      if (!isPalette && !c) return;
      e.preventDefault();
      if (c) markKeyUsed(c.id);
      if (c && "run" in c) return c.run();
      // Focus goes back there when the palette closes, like quick open.
      paletteOpener.current = document.activeElement;
      setPalette({ start: c?.id });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status]);

  // Prefix key (tmux): runs in the capture phase, so the key after the prefix reaches no prompt box, terminal or other handler.
  useEffect(() => {
    if (status === "unauthorized") return;
    let armed: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const disarm = () => ((armed = undefined), setPrefixOn(false));
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]') || isImeKey(e)) return armed !== undefined ? disarm() : undefined;
      const spec = specOf("leader");
      const r = leaderStep(armed, e, Date.now(), !!spec && matchesKey(spec, e));
      if (r.armedAt !== armed) {
        clearTimeout(timer);
        if (r.armedAt !== undefined) timer = setTimeout(disarm, LEADER_MS);
      }
      armed = r.armedAt;
      setPrefixOn(armed !== undefined);
      if (r.swallow) (e.preventDefault(), e.stopPropagation());
      if (!r.run) return;
      if (r.run === "palette.open") {
        paletteOpener.current = document.activeElement;
        return setPalette({});
      }
      markKeyUsed(r.run);
      const c = latestCommands.current.find((i) => i.id === r.run);
      if (c && "run" in c) c.run();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      clearTimeout(timer);
    };
  }, [status]);

  const prompted = useMemo(() => promptedIds(optimistic, views), [optimistic, views]);
  // What the sidebar rows read, as content-stable values: a streamed event changes none of them, so the list does not render (GH-1131).
  const rowStates = useStableValue(Object.fromEntries(list.map((s) => [s.id, listState(s)])), sameRecord);
  const rowLoading = useStableValue(new Set(list.filter((s) => titleLoading(s.title, prompted.has(s.id))).map((s) => s.id)), sameSet);
  const rowGates = useStableValue(Object.fromEntries(list.map((s) => [s.id, compactGateOf(s)])), sameRecord);
  const rowStateOf = useCallback((s: SessionListItem) => rowStates[s.id] ?? s.state, [rowStates]);
  const rowLoadingOf = useCallback((s: SessionListItem) => rowLoading.has(s.id), [rowLoading]);
  const rowGateOf = useCallback((s: SessionListItem) => rowGates[s.id], [rowGates]);
  const sideOrder = useMemo(() => sides?.map((x) => x.id), [sides]);
  const closeShortcuts = useCallback(() => (setShortcutsOpen(false), setShortcutsEdit(undefined)), []);
  const removingPath = useCallback((path: string) => removingPaths.has(path), [removingPaths]);


  // The terminal panel: the dock's (one) and each terminal tab's, built the same way.
  type TermProps = { run?: { command: string; n: number }; onRunStarted?: () => void; login?: boolean; onLoginStarted?: () => void; shown: boolean; quiet: boolean; ensure: boolean; onEnsured: () => void; newTick: number; focusReq: number; onEmpty: () => void; onTerminals?: (n: number) => void; onSend?: (text: string) => void };
  const terminalSection = (cwd: string, p: TermProps, dock: string) => (
    <section className={p.shown || dock === "main" ? "flex min-h-0 flex-1 flex-col" : "hidden"} data-testid="terminal-panel" data-dock={dock}>
      <Suspense fallback={<p className="m-auto text-muted-foreground text-sm">{tr("app.main.loadingTerminal")}</p>}>
        <TerminalPanel client={client.current!} status={status} cwd={cwd} {...p} />
      </Suspense>
    </section>
  );
  const dockTerminal = () =>
    panelTarget &&
    terminalSection(
      panelTarget.cwd,
      {
        login: loginAsk,
        onLoginStarted: () => setLoginAsk(false),
        run: runAsk,
        onRunStarted: () => setRunAsk(undefined),
        ensure: spawnFor === panelTarget.cwd,
        onEnsured: () => setSpawnFor(undefined),
        onTerminals: (n) => setHasShells((h) => (h[panelTarget.cwd] === n > 0 ? h : { ...h, [panelTarget.cwd]: n > 0 })),
        onEmpty: () => {
          // Not wanted any more: its folder shows no terminal until the next active open.
          setTermWanted((w) => (w.has(panelTarget.cwd) ? new Set([...w].filter((c) => c !== panelTarget.cwd)) : w));
          setHasShells((h) => ({ ...h, [panelTarget.cwd]: false }));
          if (!lg) return setPane("session");
          // The last terminal closed: the area hides, or shows its other pane.
          const a = termDock;
          const rest = areaPanes(a).filter((p) => p !== "terminal");
          if (rest.length) setPane(rest[0]!);
          else openArea(a, false);
        },
        // Add to chat (GH-710): into the shown session's prompt box, like the file editor's.
        onSend: (text) => (setInsert(text), setPane("session")),
        newTick: terminalTick,
        shown: shows("terminal"),
        focusReq: termFocusReq,
        quiet: moving || termMoveShow,
      },
      lg ? areaOf(layout, "terminal") : "side",
    );
  const tabTerminal = (ref: string) => {
    const cwd = cwdOfOwner(ownerOf(ref));
    const carry = ref === carryRef;
    return (
      cwd &&
      terminalSection(
        cwd,
        {
          shown: ref === activeId && (lg || pane === "session"),
          quiet: termLoud !== ref,
          login: loginAsk && carry,
          onLoginStarted: () => setLoginAsk(false),
          run: ref === activeId ? runAsk : undefined,
          onRunStarted: () => setRunAsk(undefined),
          ensure: termSpawn === ref,
          onEnsured: () => setTermSpawn(undefined),
          newTick: carry ? terminalTick : termReq[ref]?.add ?? 0,
          focusReq: carry ? termFocusReq : termReq[ref]?.focus ?? 0,
          onEmpty: () => close(ref),
          onSend: (text) => (open(ownerOf(ref)), setInsert(text)),
        },
        "main",
      )
    );
  };
  const dragProps = { drag, dropAt, onDrag: setDrag, onDropAt: setDropAt };
  /** GH-402: the tab `p` shows as in the main area once moved there, when it can open now (an owner shows, the plan exists); the conditions of `move`. */
  const mainTab = (p: PaneId): string | undefined => {
    const owner = currentId && isSession(currentId) ? currentId : undefined;
    if (p === "files" || p === "graph" || p === "terminal") return paneOwner && (p !== "graph" || isGit) ? paneTabFor(ws.get().tabs, p, paneOwner, cwdOfOwner) : undefined;
    if (isAddonPane(p)) return paneOwner ? paneTabFor(ws.get().tabs, p, paneOwner, cwdOfOwner) : undefined;
    if (p === "artifacts") return owner && views[owner] && sessionArtifacts(views[owner]!).length ? refOf({ kind: "artifacts", owner }) : undefined;
    return owner && views[owner] && latestPlan(views[owner]!) ? refOf({ kind: "plan", owner }) : undefined;
  };
  const dropCtx: DropCtx = { layout, docked, canOpen: (p) => !!mainTab(p) };
  /** What the pointer's drag is, when it is not a strip tab (those keep the tabs' own rules). */
  const dragged: Drag | undefined = drag ? { pane: drag } : stripDrag;
  /** A strip tab or docked session tab can be dropped on dock area `a`. */
  const stripOk = (a: DockArea) => !!stripDrag && !!dockDrop(stripDrag, a, dropCtx);
  const dragging = (a: DockArea) => !!drag || stripOk(a);
  const takes = (a: DockArea) => (e: { dataTransfer: DataTransfer | null }) => stripOk(a) && !!(e.dataTransfer?.types.includes(TAB_DRAG_TYPE) || e.dataTransfer?.types.includes(DOCKED_DRAG_TYPE));
  const dropTab = (a: DockArea, before?: PaneId) => {
    const d = stripDrag;
    setStripDrag(undefined);
    setDropAt(undefined);
    const r = d && dockDrop(d, a, dropCtx, before);
    if (!r) return;
    if (r.do === "movePane") move(r.p, a, r.before);
    else if (r.do === "toFiles") moveToFiles(r.ref);
    else if (r.do === "toArtifacts") moveToArtifacts(r.ref);
    else dockSession(r.id, a);
  };
  // "before": only a pane move honours the tab it is dropped on; everything else lands in the area.
  const tabDrop = (a: DockArea) => ({ accepts: (e: { dataTransfer: DataTransfer | null }) => takes(a)(e) && (dockDrop(stripDrag!, a, dropCtx)?.do === "movePane" ? ("before" as const) : true), onDropTab: (_e: unknown, before?: PaneId) => dropTab(a, before), onDragDocked: (id?: string) => setStripDrag(id ? { docked: id } : undefined) });
  /** Executes a drop on the tab strip or the session area: only existing commands (Move to main area, Split right / down, Show in split). */
  function runMain(r: MainDrop | undefined) {
    if (!r || "refused" in r) return;
    const shownSplit = (o?: number) => o !== undefined && !!ws.get().split && splitOnRef.current;
    if (r.do === "move" || r.do === "moveSplit") {
      // The split's content takes the focus, not the strip tab `move` would focus.
      const split = r.do === "moveSplit" || shownSplit(r.over);
      const ref = move(r.p, "main", undefined, !split);
      if (!ref || !split) return;
      if (r.do === "moveSplit") splitTab(ref, r.dir, r.before);
      else showInSplit(ref, r.over!);
      return;
    }
    undockSession(r.id);
    if (r.do === "undockSplit") splitTab(r.id, r.dir, r.before);
    else if (shownSplit(r.over)) showInSplit(r.id, r.over!);
  }
  /** Why a dock or docked tab dropped on the session area does nothing (the overlay says it): Changes, Git graph at an edge, or a split left without a session. */
  function mainRefusal(d: Drag, zone: DropZone, over: number): SplitRefusal | undefined {
    const r = mainDrop(d, zone, dropCtx, over);
    if (!r) return undefined;
    if ("refused" in r) return r.refused;
    const ref = r.do === "move" || r.do === "moveSplit" ? mainTab(r.p) : undefined;
    if (!ref) return undefined;
    if (r.do === "moveSplit") return canSplit(ws.get(), ref, r.dir, r.before, true) ? undefined : "session";
    return r.do === "move" && r.over !== undefined && ws.get().split && splitOnRef.current && placeRefused(ws.get().split!, ref, r.over) ? "session" : undefined;
  }
  /** The tab strip takes dock tabs and docked session tabs that mean "main area". */
  const stripDropOf = () => (dragged && !("tab" in dragged) ? mainDrop(dragged, "strip", dropCtx) : undefined);
  /** Drop on an area (header or body): append at its end. */
  const dropHandlers = (a: DockArea) => ({
    over: (e: globalThis.DragEvent) => {
      if (!isPaneDrag(e) && !takes(a)(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "move";
      if (dropAt?.area !== a || dropAt.before) setDropAt({ area: a });
    },
    leave: (e: globalThis.DragEvent) => !(e.currentTarget as Node).contains(e.relatedTarget as Node | null) && setDropAt(undefined),
    drop: (e: globalThis.DragEvent) => {
      const p = droppedPane(e);
      if (!p) return takes(a)(e) ? (e.preventDefault(), dropTab(a)) : undefined;
      e.preventDefault();
      setDrag(undefined);
      setDropAt(undefined);
      move(p, a);
    },
  });
  /** While dragging every area is outlined; the one under the pointer is filled. */
  const dropCls = (a: DockArea) => (dragging(a) ? (dropAt?.area === a && !dropAt.before ? "outline-2 outline-primary -outline-offset-2 bg-primary/5" : "outline-1 outline-dashed outline-primary/40 -outline-offset-2") : "");
  const sideDropRef = useAreaDrop(dropHandlers("side"));
  const bottomDropRef = useAreaDrop(dropHandlers("bottom"));
  const dropPane = (a: DockArea) => (p: PaneId) => (setDrag(undefined), setDropAt(undefined), move(p, a));
  const terminalToggle = areaOf(layout, "terminal") !== "side" && (
    <IconButton className={QUIET_PRESSED} label={withKey(tr("app.main.toggleTerminal"), specOf("terminal.toggle"))} pressed={inSight("terminal")} onClick={toggleTerminal} testId="terminal-toggle" command="terminal.toggle">
      <SquareTerminalIcon />
    </IconButton>
  );
  const resizer = panelHost && sideShown && <PanelResizer width={panelWidth} onResize={setPanelWidth} side={layout.side} />;
  const sideStrip = panelTarget && lg && dragging("side") && panelHost && !sideShown && (
    <DropStrip area="side" over={dropAt?.area === "side"} onOver={() => setDropAt({ area: "side" })} onLeave={() => setDropAt(undefined)} onDrop={dropPane("side")} accepts={takes("side")} onDropTab={() => dropTab("side")} />
  );
  // The side panel (GH-355): its tabs, then the pane hosts it holds; the hosts move between areas without remounting.
  const sideCol = panelTarget && (
    <div
      className={`flex min-h-0 min-w-0 flex-1 flex-col lg:w-(--panel-w) lg:flex-none ${!panelHost ? "hidden" : pane === "session" ? "hidden lg:flex" : ""} ${sideShown ? "" : "lg:hidden"}`}
      style={{ "--panel-w": `${panelWidth}px` } as CSSProperties}
    >
      <section className={`${card} flex-1 ${dropCls("side")}`} id="side-panel" data-testid="side-panel" data-part="side-panel" aria-label={tr("app.main.sidePanel")} data-drop-target={dragging("side") && dropAt?.area === "side" ? "" : undefined} ref={sideDropRef}>
        <DockHeader
          area="side"
          panes={areaPanes("side")}
          active={activeOf("side")}
          changes={changeCount}
          side={layout.side}
          onSelect={selectPane}
          onMove={move}
          onFlipSide={() => saveLayout(flipSide(layout))}
          onReset={resetPanes}
          {...tabDrop("side")}
          extra={terminalToggle}
          {...dragProps}
          {...dockedProps("side")}
        />
        {areaPanes("side").map((p) => (
          <PaneSlot key={p} host={hosts[p]} />
        ))}
        {dockedBodies("side")}
      </section>
    </div>
  );
  return (
    <OpenExternalContext value={openExternal}>
    <RunInTerminalContext value={runInTerminal}><ClaudeLoginContext value={openLogin}>
    <AddonsContext value={addons}>
    <VisualizeContext value={visualizeOn}>
    <VisualizeReadContext value={visualizeRead}>
    <AddonApiContext value={addonApi}>
    <AddonStatusContext value={addonStatus}>
    <AddonCommandContext value={runAddonCommand}>
    <QuickCompactSourceContext value={{ open: (id) => open(id), title: (id) => list.find((s) => s.id === id)?.title }}>
    <SlotsProvider>
    <AvatarColors value={colors}>
    <SideLabel value={sideOf.badge}>
    <SideState value={sideState}>
    {previewHash && status !== "unauthorized" ? (
      <Suspense fallback={null}>
        <AddonPreview onBack={() => (history.replaceState(null, "", location.pathname + location.search), setPreviewHash(false))} />
      </Suspense>
    ) : (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <Backdrop />
      <AddonEffects />
      <header className="flex h-9 shrink-0 items-center gap-1.5 px-2 max-md:h-11 max-md:gap-2 md:pr-3 md:pl-4" data-testid="titlebar" data-part="titlebar">
        <IconButton className="md:hidden" label={tr("app.main.sessions")} onClick={() => setDrawer(true)} testId="open-drawer">
          <MenuIcon />
        </IconButton>
        {status !== "unauthorized" && (
          <TabsBar
            onDragTab={lg ? (id) => setStripDrag(id ? { tab: id } : undefined) : undefined}
            drop={
              lg
                ? {
                    active: !!stripDropOf() && !("refused" in stripDropOf()!),
                    over: stripOver,
                    accept: (e) => !!(e.dataTransfer?.types.includes(PANE_DRAG_TYPE) || e.dataTransfer?.types.includes(DOCKED_DRAG_TYPE)) && !!stripDropOf() && !("refused" in stripDropOf()!),
                    onOver: () => setStripOver(true),
                    onLeave: () => setStripOver(false),
                    onDrop: () => {
                      const r = stripDropOf();
                      setDrag(undefined);
                      setStripDrag(undefined);
                      setStripOver(false);
                      runMain(r);
                    },
                  }
                : undefined
            }
            tabs={strip}
            activeId={activeId}
            info={(id) => {
              const s = sessionOf(ownerOf(id));
              if (id === NEW_TAB) return { title: tr("app.main.newSession"), unread: false, titleLoading: !!optimistic[NEW_TAB]?.length };
              const g = tabGroup(s?.cwd, grouping, worktrees, tabMerge);
              const groupInfo = keysFinal ? { group: g.key, groupLabel: g.label || undefined, groupSub: g.sub, groupColor: g.color || undefined, groupSides: g.multiSide } : { group: "" };
              const pk = kindOf(id);
              // A pane tab: the owner's project and group, no session state of its own.
              if (pk === "file" && isStandalone(id)) {
                const t = editorTabs[pathOf(id)!];
                return { title: paneTitle(id) + (t && isDirty(t) ? " ●" : ""), kind: pk, path: pathOf(id), standalone: true, group: "", unread: false, transcript: false };
              }
              if (pk === "file") {
                const t = editorTabs[pathOf(id)!];
                return { title: paneTitle(id) + (t && isDirty(t) ? " ●" : ""), kind: pk, path: pathOf(id), cwd: s?.cwd, ...groupInfo, worktree: s?.cwd ? worktreeName(s.cwd, worktrees) : undefined, unread: false, transcript: false };
              }
              if (pk) return { title: paneTitle(id), kind: pk, cwd: s?.cwd, ...groupInfo, worktree: s?.cwd ? worktreeName(s.cwd, worktrees) : undefined, unread: false, transcript: false };
              const item = list.find((l) => l.id === id);
              const raw = item?.title || titles[id] || "Untitled";
              return { title: displayTitle(raw), titleLoading: titleLoading(raw, prompted.has(id)), cwd: s?.cwd, ...(keysFinal ? { group: g.key, groupLabel: g.label || undefined, groupSub: g.sub, groupColor: g.color || undefined, groupSides: g.multiSide } : { group: "" }), engine: engineOf(s ?? {}), worktree: s?.cwd ? worktreeName(s.cwd, worktrees) : undefined, state: tabState(views[id]) ?? s?.state, unread: unread.has(id), archived: item?.archived, transcript: item?.transcript, compactGate: compactGateFor(id, item?.state) };
            }}
            renaming={renaming?.in === "tab" ? renaming.id : undefined}
            renamingFromMenu={renaming?.menu}
            onAction={sessionAction("tab")}
            onRenamed={renamed}
            onSelect={(id, click) => (click && kindOf(id) === "terminal" ? loudTerminal(id, { spawn: false }) : open(id))}
            onClose={close}
            onSwipeClose={closeFromList}
            grouping={grouping}
            compact={compact && grouping !== "none"}
            onMove={(from, to) => void ws.dispatch({ type: "move", from, to })}
            onMoveGroup={(cwd, by) => void ws.dispatch({ type: "moveGroup", key: cwd, by })}
            onMoveGroupTo={(from, to) => void ws.dispatch({ type: "moveGroupTo", from, to })}
            onCloseGroup={requestCloseGroup}
            onCloseOtherGroups={(key) => closeSeveral(otherGroupTargets(strip, pinnedSet, groupOfTab, key))}
            onTabCommand={tabCommand}
            cleanupMenu={cleanupInfo}
            onCleanup={cleanUp}
            canReopen={!!reopen}
            pinned={pinnedSet}
            canSplit={lg ? (id: string) => canSplit(lay, id, "row") : undefined}
            splitShown={splitShown ? { id: split!.ids[1 - split!.at]!, dir: split!.dir, n: 2 - split!.at } : splitCramped ? { id: split!.ids[1 - split!.at]!, dir: split!.dir, n: 2 - split!.at, hidden: true } : undefined}
            onNew={() => newSession()}
            home={sidebar}
            onHome={() => setSidebar((v) => !v)}
            focus={{ count: waitingN }}
          />
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1.5 max-md:gap-2">
          {meterUsage && status !== "unauthorized" && shownCaps.planMeter && <PlanMeter usage={meterUsage} project={planProject} switcher={!shownCaps.account ? undefined : { accounts: claudeAccounts, active: planProject ? switcherActive! : claudeAccount, envToken: claudeEnvToken, onSwitch: (id) => (planProject ? setProjectAccount(acct.project!, id) : void client.current!.request({ type: "settings.set", patch: { claude: { account: id } } }).catch((e) => setError((e as Error).message))), onManage: () => (setSettingsOpen(true), saveSettingsGroup("engines")) }} />}
          {/* Below sm the tab switcher needs the width for the session name: search and theme live in the drawer. */}
          {canQuickOpen && (
            <IconButton className="max-sm:hidden" label={quickOpenLabel()} onClick={showQuickOpen} testId="quick-open-button" command="file.open">
              <SearchIcon />
            </IconButton>
          )}
          <KeepAwakeButton className="max-sm:hidden" status={awake.status} error={awake.error} onToggle={toggleScreen} testId="keep-awake" />
          <IconButton className="max-sm:hidden" label={tr("app.main.themeLabel", { theme: tr(`app.main.theme.${theme}`) })} onClick={() => setTheme(nextPref)} testId="theme-toggle">
            <ThemeIcon />
          </IconButton>
          {panelHost && (
            <IconButton className="max-lg:hidden aria-expanded:bg-transparent aria-expanded:text-faint aria-expanded:shadow-none aria-expanded:hover:bg-accent aria-expanded:hover:text-foreground" label={sideEmpty ? tr("app.main.noSidePanes") : withKey(tr("app.main.toggleSidePanel"), specOf("panel.toggle"))} disabled={sideEmpty} expanded={panel && !sideEmpty} controls="side-panel" onClick={() => (setBottomMax(false), setPanel((v) => !v))} testId="panel-toggle" command="panel.toggle">
              {layout.side === "left" ? <PanelLeftIcon /> : <PanelRightIcon />}
            </IconButton>
          )}
          {panelHost && (
            <IconButton className={`max-lg:hidden ${QUIET_PRESSED}`} label={withKey(tr("app.main.toggleTerminal"), specOf("terminal.toggle"))} pressed={inSight("terminal")} onClick={toggleTerminal} testId="terminal-toggle-titlebar" command="terminal.toggle">
              <SquareTerminalIcon />
            </IconButton>
          )}
        </div>
      </header>
      <QuickCompactDialog open={compactConfirm !== undefined} onCancel={() => setCompactConfirm(undefined)} onConfirm={() => (void quickCompact(compactConfirm!).catch((e: Error) => setError(tr("app.prompt.quickCompactFailed", { message: e.message }))), setCompactConfirm(undefined))} />
      <DeleteDialog title={deleting && (list.find((s) => s.id === deleting)?.title ?? tr("app.palette.untitled"))} onConfirm={() => deleteSession(deleting!)} onCancel={() => setDeleting(undefined)} />
      <OnFirstOpen open={!!cleanup} fallback={<DialogFallback size="cleanup" />}><CleanupDialog
        scope={cleanup}
        list={list}
        worktrees={worktrees}
        state={listState}
        request={cleanupRequest}
        onClose={() => setCleanup(undefined)}
        onRemoving={markRemoving}
        onDone={(r) => {
          void refreshList();
          if (!cleanupOpen.current) setToast(r.skipped[0] ? tr("app.main.cleanupSkipped", { summary: summaryText(r), label: r.skipped[0].label, reason: r.skipped[0].reason }) : summaryText(r));
        }}
      /></OnFirstOpen>
      {projectSettings && (
        <OnFirstOpen open={projectSettings.open} fallback={<DialogFallback size="settings" />}><ProjectSettingsDialog
          open={projectSettings.open}
          cwd={projectSettings.cwd}
          name={projectSettings.side ? `${projectName(projectSettings.cwd)} · ${projectSettings.side}` : projectName(projectSettings.cwd)}
          side={sideOfCwd(cwdSides, projectSettings.cwd)}
          engines={projectEngines(enginesOf(projectSettings.cwd))}
          modelsOf={(engine) => modelsOf(engine, projectSettings.cwd)}
          loadModels={(engine) => catalogue.load(sourceOf(engine, projectSettings.cwd))}
          request={(m) => client.current!.request(m)}
          changed={settingsChanged}
          onClose={() => setProjectSettings({ ...projectSettings, open: false })}
        /></OnFirstOpen>
      )}
      <LabelDialog
        open={labeling !== undefined}
        title={tr("label.projectTitle", { name: labeling ? projectName(labeling) : "" })}
        fallbackName={labeling ? baseName(labeling) : ""}
        label={labeling ? projectLabel(labeling) : undefined}
        onSave={(l) => saveLabel(cleanupRequest, "projects", labeling!, l)}
        onClose={() => setLabeling(undefined)}
      />
      <ConfirmDialog
        open={closingGroup !== undefined}
        title={tr("app.main.closeGroupTitle", { count: lastClosingGroup.current.ids.length, name: lastClosingGroup.current.name })}
        description={`${tr("app.main.closeGroupBody")}${dirtyFileCount(lastClosingGroup.current.ids) ? ` ${tr("app.main.closeGroupDirty", { count: dirtyFileCount(lastClosingGroup.current.ids) })}` : ""}`}
        confirm={tr("app.main.closeGroup")}
        onConfirm={() => {
          const g = closingGroup!;
          setClosingGroup(undefined);
          // The group question names the unsaved file tabs: no second question.
          closeGroup(g.ids, true);
        }}
        onCancel={() => setClosingGroup(undefined)}
        // Cancel: back to the chip; closed: the tab that took over (it is in the Tab order), else New session.
        finalFocus={() =>
          document.querySelector<HTMLElement>(`[data-group-chip="${CSS.escape(lastClosingGroup.current.ids[0] ? groupOfTab(lastClosingGroup.current.ids[0]) : "")}"]`) ??
          document.querySelector<HTMLElement>('[data-testid="tab-strip"] [role="tab"][tabindex="0"]') ??
          document.querySelector<HTMLElement>('[data-testid="tab-new"]')
        }
        testId="close-group"
      />
      <ConfirmDialog
        open={removing !== undefined}
        title={(lastRemovingAll.current?.length ?? 0) > 1 ? tr("app.main.removeRepoTitle", { name: projectName(lastRemoving.current), count: lastRemovingAll.current!.length }) : tr("app.main.removeProject")}
        description={(lastRemovingAll.current?.length ?? 0) > 1 ? tr("app.main.removeRepoBody", { name: projectName(lastRemoving.current), count: lastRemovingAll.current!.length }) : tr("app.main.removeProjectBody", { name: projectName(lastRemoving.current) })}
        confirm={tr("app.main.remove")}
        onConfirm={() => {
          // The row below (else above) is taken now: once project.remove answers, the removed row may be gone.
          const cwds = [...document.querySelectorAll<HTMLElement>('[data-testid="session-group"]')].map((r) => r.dataset.cwd);
          const at = cwds.indexOf(removing);
          removed.current = { next: cwds[at + 1] ?? cwds[at - 1] };
          const all = removingAll;
          setRemoving(undefined);
          setRemovingAll(undefined);
          void removeProject(removing!, all);
        }}
        onCancel={() => (setRemoving(undefined), setRemovingAll(undefined))}
        // The removed row's button is gone: the next project row, else the previous one, else the prompt box or Open project.
        finalFocus={() => {
          const target = removed.current;
          removed.current = undefined;
          if (target === undefined) return true;
          const row = [...document.querySelectorAll<HTMLElement>('[data-testid="session-group"]')].find((r) => target.next !== undefined && r.dataset.cwd === target.next);
          const prompt = shownPrompt();
          return row?.querySelector<HTMLElement>('[data-testid="group-toggle"]') ?? prompt ?? document.querySelector<HTMLElement>('[data-testid="open-project"]');
        }}
        testId="remove-project"
      />
      <OnFirstOpen open={!!creatingWt} fallback={<DialogFallback size="worktree" />}><CreateWorktreeDialog
        project={creatingWt}
        side={creatingWt === undefined ? undefined : sideOfCwd(cwdSides, creatingWt)}
        sideLabel={creatingWt === undefined ? undefined : sideOf.badge(creatingWt)?.label}
        request={(m) => client.current!.request(m)}
        onClose={() => setCreatingWt(undefined)}
        onCreated={(project, r) => void openInWorktree(project, r.path)}
        onJiraSettings={(own) => (setCreatingWt(undefined), own && creatingWt ? setProjectSettings({ open: true, cwd: creatingWt }) : openSettingsGroup("jira"))}
      /></OnFirstOpen>
      <ConfirmDialog
        open={removingWorker !== undefined}
        title={tr("app.main.removeWorkerTitle", { name: lastRemovingWorker.current?.name ?? "" })}
        description={tr("app.main.removeWorkerBody")}
        confirm={tr("app.main.remove")}
        destructive
        confirmDisabled={!!removingWorker?.loading && alsoWorktree}
        onConfirm={() => {
          const w = removingWorker!;
          setRemovingWorker(undefined);
          void removeWorker(w, alsoWorktree && !w.loading && !w.error);
        }}
        onCancel={() => setRemovingWorker(undefined)}
        testId="remove-worker"
      >
        {lastRemovingWorker.current?.path && (
          <div className="flex flex-col gap-1 text-sm">
            {!lastRemovingWorker.current.error && (
              <label className="flex min-h-8 cursor-pointer items-center gap-2 max-md:min-h-11">
                <input type="checkbox" className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-ring" checked={alsoWorktree} disabled={lastRemovingWorker.current.loading} onChange={(e) => setAlsoWorktree(e.target.checked)} data-testid="remove-worker-worktree" />
                <span>{tr("app.main.alsoRemoveWorktree", { branch: lastRemovingWorker.current.branch ?? "" })}</span>
              </label>
            )}
            <p className="text-muted-foreground" data-testid="remove-worker-worktree-text">
              {lastRemovingWorker.current.error ?? (lastRemovingWorker.current.loading ? tr("app.main.checkingWorktree") : lastRemovingWorker.current.text)}
              {!lastRemovingWorker.current.error && lastRemovingWorker.current.others > 0 && ` ${tr("app.main.otherSessions", { count: lastRemovingWorker.current.others })}`}
            </p>
          </div>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={removingWorkers !== undefined}
        title={tr("app.main.removeWorkersTitle", { count: lastRemovingWorkers.current?.ids.length ?? 0 })}
        description={tr("app.main.removeWorkersBody", { title: lastRemovingWorkers.current?.title ?? "", names: lastRemovingWorkers.current?.names ?? "" })}
        confirm={tr("app.main.remove")}
        destructive
        onConfirm={() => {
          const ids = removingWorkers!.ids;
          setRemovingWorkers(undefined);
          void runWorkers(ids, "remove");
        }}
        onCancel={() => setRemovingWorkers(undefined)}
        testId="remove-workers"
      />
      <ConfirmDialog
        open={archiving !== undefined}
        title={tr("app.main.archiveTitle", { count: lastArchiving.current?.ids.length ?? 0 })}
        description={tr("app.main.archiveBody", { where: lastArchiving.current?.where ?? "", days: daysLabel(lastArchiving.current?.days ?? 1) })}
        confirm={tr("app.main.archive")}
        onConfirm={() => {
          const ids = archiving!.ids;
          setArchiving(undefined);
          void archiveIdle(ids);
        }}
        onCancel={() => setArchiving(undefined)}
        testId="archive-idle"
      />
      <ConfirmDialog
        open={removingWt !== undefined}
        title={tr("app.main.removeWorktreeTitle", { branch: lastRemovingWt.current?.branch ?? "" })}
        description={removeDialogText(lastRemovingWt.current, worktrees)}
        confirm={tr("app.main.removeWorktree")}
        destructive
        confirmDisabled={lastRemovingWt.current?.checking}
        hideConfirm={!!lastRemovingWt.current && (lastRemovingWt.current.error !== undefined || lastRemovingWt.current.status?.safety === "blocked")}
        onConfirm={() => {
          const w = removingWt!;
          removedWt.current = w.project;
          askToken.current = undefined;
          setRemovingWt(undefined);
          void removeWorktree(w);
        }}
        onCancel={() => {
          askToken.current = undefined;
          setRemovingWt(undefined);
        }}
        // Cancel / Esc: back to the trash button (default). Confirmed: its row is gone; the project's group toggle.
        finalFocus={() => {
          const p = removedWt.current;
          removedWt.current = undefined;
          if (p === undefined) return true;
          return [...document.querySelectorAll<HTMLElement>('[data-testid="session-group"]')].find((g) => g.dataset.cwd === p)?.querySelector<HTMLElement>('[data-testid="group-toggle"]') ?? true;
        }}
        testId="remove-worktree"
      />
      <div className="flex min-h-0 flex-1 gap-2 px-2 pb-2">
        {drawer && <div className="fixed inset-0 z-30 bg-overlay md:hidden" onClick={() => setDrawer(false)} aria-hidden />}
        <aside
          data-testid="sidebar" data-part="sidebar"
          style={{ "--sidebar-w": `${sidebarWidth}px` } as CSSProperties}
          className={`fixed inset-y-0 left-0 z-40 flex w-[min(85vw,360px)] shrink-0 md:w-(--sidebar-w) flex-col gap-3 bg-card p-3 shadow-floating ring-[0.5px] ring-foreground/15 md:ring-0 transition-transform md:static md:translate-x-0 md:bg-transparent md:p-1 md:shadow-none ${sidebar ? "" : "md:hidden"} ${drawer ? "translate-x-0" : "-translate-x-full"}`}
        >
          <ConnectionBadge status={status} />
          <div className="flex items-center gap-2 sm:hidden" data-testid="drawer-tools">
            {canQuickOpen && (
              <IconButton label={quickOpenLabel()} onClick={() => (setDrawer(false), showQuickOpen())} testId="drawer-quick-open">
                <SearchIcon />
              </IconButton>
            )}
            <KeepAwakeButton status={awake.status} error={awake.error} onToggle={toggleScreen} testId="drawer-keep-awake" />
            <IconButton label={tr("app.main.themeLabel", { theme: tr(`app.main.theme.${theme}`) })} onClick={() => setTheme(nextPref)} testId="drawer-theme">
              <ThemeIcon />
            </IconButton>
          </div>
          {error && <p className="text-destructive">{error}</p>}
          {status !== "unauthorized" && <FocusRow count={waitingN} active={activeId === FOCUS_TAB} onOpen={() => open(FOCUS_TAB)} />}
          {status !== "unauthorized" && (
            <SidebarList
              onCopy={copyText}
              list={list}
              projects={projects}
              worktrees={worktrees}
              origins={origins}
              sideOrder={sideOrder}
              state={rowStateOf}
              compactGate={rowGateOf}
              titleLoading={rowLoadingOf}
              unread={unread}
              activeId={currentId}
              onOpen={open}
              onNew={newSession}
              onRemove={(cwd, all) => ((lastRemovingAll.current = all), setRemoving(cwd), setRemovingAll(all))}
              onNewWorktree={(cwd, quick) => (setDrawer(false), quick ? void newWorktree(cwd) : setCreatingWt(cwd))}
              onRemoveWorktree={askRemoveWorktree}
              onWarmWorktree={warmWorktree}
              removing={removingPath}
              onCleanUp={(scope) => (setDrawer(false), setCleanup(scope))}
              onEditProject={(cwd) => (setDrawer(false), setLabeling(cwd))}
              onProjectSettings={(cwd, side) => (setDrawer(false), setProjectSettings({ open: true, cwd, side }))}
              onOpenProject={() => (setDrawer(false), setOpeningProject("open"))}
              renaming={renaming?.in === "list" ? renaming.id : undefined}
              renamingFromMenu={renaming?.menu}
              onAction={sessionAction("list")}
              onRenamed={renamed}
              search={resumeSearch}
              reveal={revealSeq}
              openTabs={openTabIds}
              onWorkers={(ids, a, c) => {
                if (!ids.length) return;
                if (a === "close") return void runWorkers(ids, "close");
                setRemovingWorkers({ ids, title: c.title, names: confirmNames(ids.map((id) => list.find((s) => s.id === id)?.workerName ?? id)) });
              }}
              onArchiveIdle={(ids, where, days) => ids.length && setArchiving({ ids, where, days })}
            />
          )}
          <button
            type="button"
            onClick={() => (setDrawer(false), setSettingsOpen(true))}
            className="mt-auto flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11"
            data-testid="open-settings"
            data-command="settings.open"
          >
            <SettingsIcon className="size-4" />
            {tr("app.main.settings")}
          </button>
        </aside>
        {sidebar && <SidebarResizer width={sidebarWidth} onResize={setSidebarWidth} />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={{ "--terminal-h": `${terminalHeight}px` } as CSSProperties} data-testid="work-area" data-part="work-area">
        <main className={`flex min-h-0 min-w-0 flex-1 flex-col gap-2 lg:flex-row lg:gap-0 ${bottomMax && panelHost ? "hidden" : ""}`}>
          {status === "unauthorized" ? (
            // Also over an open session: nothing works until the browser is paired again (e.g. the token was rotated).
            <div className={`${card} flex-1`}>
              <Suspense fallback={<PaneFallback />}><PairingForm /></Suspense>
            </div>
          ) : (
            <>
              {hosted ? (
                <div className="flex min-w-0 items-center gap-1 lg:hidden">
                  <PaneTabs panes={["session", "changes", "files", ...(isGit ? (["graph"] as const) : []), "terminal", ...(panelPlan ? (["plan"] as const) : []), ...(panelHasArtifacts ? (["artifacts"] as const) : []), ...addonPanes]} value={paneRef && pane === "session" ? (paneRef.kind === "file" || paneRef.kind === "artifact" ? "session" : paneRef.kind) : pane === "graph" && !isGit ? "files" : pane} onChange={switchPane} changes={changeCount} />
                </div>
              ) : (
                loadingMain && <div className="h-7 shrink-0 lg:hidden" aria-hidden />
              )}
              {layout.side === "left" && lg && (
                <>
                  {sideStrip}
                  {sideCol}
                  {resizer}
                </>
              )}
              {/* Every visited session tab stays mounted (hidden), so it keeps its scroll position and draft prompt. */}
              <div
                ref={areaRef}
                className={`relative ${splitShown ? `flex min-h-0 min-w-0 flex-1 ${split!.dir === "row" ? "flex-row" : "flex-col"}` : `${card} flex-1`} ${mainShown && pane === "session" ? "" : mainShown ? "hidden lg:flex" : "hidden"}`}
                data-testid="session-area" data-part="session-area" data-phase={phase} data-just-finished={justFinished ? "" : undefined}
                data-split={splitShown ? split!.dir : undefined}
              >
                <ViewerContext value={openViewer}>
                <PlanTabContext value={showPlanStable}>
                <FileLinkContext value={openFileLink}>
                <QuoteContext value={setInsert}>
                {strip.map((id) => {
                  const s = id === NEW_TAB ? undefined : sessionOf(id);
                  const pend = optimistic[id];
                  // Just created: shown before its subscribe reply, so the card is never blank.
                  const v = viewOf(id);
                  if (!v && !(onScreen(id) && loadingTab(id))) return null;
                  if (v && !s) return null;
                  return (
                    <Activity key={tabKeys[id] ?? id} mode={onScreen(id) ? "visible" : "hidden"}>
                      <div data-session-id={id} {...(inSplit(id) ? splitProps(id) : { className: "flex min-h-0 min-w-0 flex-1 flex-col" })}>
                      {v && s ? renderTab(id, s, v, pend, { active: splitShown ? id === activeId : true }) : <SessionSkeleton session={s} place={s && worktreeName(s.cwd, worktrees)} />}
                      </div>
                    </Activity>
                  );
                })}
                </QuoteContext>
                </FileLinkContext>
                </PlanTabContext>
                </ViewerContext>
                {tabs.filter(isPaneRef).map(paneTabBody)}
                {splitCramped && (
                  <div className="order-first flex shrink-0 items-center gap-2 border-b px-3 py-1 text-muted-foreground text-xs" data-testid="split-hint" role="status">
                    <span className="min-w-0 truncate">{tr("app.main.splitHidden")}</span>
                    <button type="button" className="shrink-0 cursor-pointer rounded-sm px-1.5 py-0.5 text-foreground underline underline-offset-2 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring" onClick={joinSplits}>
                      {tr("app.main.closeSplit")}
                    </button>
                  </div>
                )}
                {splitDrop.state && (
                  <div
                    aria-hidden
                    data-testid="split-drop"
                    data-zone={splitDrop.state.zone}
                    data-refused={splitDrop.state.refused}
                    className={`pointer-events-none absolute z-10 rounded-xl outline-2 -outline-offset-2 ${splitDrop.state.refused ? "flex items-center justify-center bg-muted/80 px-3 text-center text-muted-foreground text-sm outline-border" : "bg-ring/15 outline-ring"}`}
                    style={splitDrop.state.box}
                  >
                    {splitDrop.state.refused && REFUSAL_TEXT[splitDrop.state.refused]}
                  </div>
                )}
                {splitShown && <SplitResizer split={{ ...split!, ratio: drawnRatio }} onResize={(ratio) => void ws.dispatch({ type: "resizeSplit", ratio })} />}
              </div>
              {/* Aside popups (docs/spec.md "Aside"): hidden with their owner's tab, still running and subscribed. */}
              {asides.map((a, i) => {
                if (!visibleIds.includes(a.ownerId)) return null;
                const s = sessionOf(a.id);
                const v = views[a.id];
                const rect = a.rect ?? defaultRect(i, { w: window.innerWidth, h: window.innerHeight });
                const notHere = () => Promise.reject(new Error("Not available inside an aside"));
                const pointInfo = a.point ? pointBySession(discussions, a.id) : undefined;
                const draft = a.draft;
                const excerpt = pointInfo ? excerptOf(pointInfo.point) : draft?.anchor ? excerptOf({ anchor: draft.anchor } as never) : undefined;
                const pointMode = pointInfo || draft ? { heading: excerpt ? tr("session.point.title", { excerpt }) : tr("session.point.wholeTitle"), quote: pointInfo?.point.anchor?.quote ?? draft?.anchor?.quote, footer: pointInfo ? <PointFooter discussion={pointInfo.discussion} point={pointInfo.point} request={(m) => client.current!.request({ ...m, sessionId: pointInfo.ownerId } as never)} /> : undefined } : undefined;
                return (
                  <AsidePopup
                    key={a.id}
                    id={a.id}
                    point={pointMode}
                    index={asides.filter((x, j) => j < i && x.minimized).length}
                    title={a.title}
                    readOnly={a.readOnly}
                    minimized={a.minimized}
                    rect={rect}
                    onRect={(r) => setAsides((l) => l.map((x) => (x.id === a.id ? { ...x, rect: clampRect(r, { w: window.innerWidth, h: window.innerHeight }) } : x)))}
                    onMinimize={() => (setAsides((l) => setMinimized(l, a.id, true)), setAsideFocused((f) => (f === a.id ? undefined : f)))}
                    onRestore={() => (setAsides((l) => raise(setMinimized(l, a.id, false), a.id)), setAsideFocused(a.id))}
                    onClose={() => (a.point || a.draft ? closePointPopup(a.id) : closeAside(a.id))}
                    onKeep={() => void keepAside(a.id)}
                    onFocus={() => (setAsideFocused(a.id), setAsides((l) => raise(l, a.id)))}
                  >
                    {draft ? (
                      <DraftPointBody initial={draft.text} onText={(text) => setAsides((l) => l.map((x) => (x.id === a.id && x.draft ? { ...x, draft: { ...x.draft, text } } : x)))} onSend={(text) => sendPointDraft(a.id, text)} />
                    ) : s && v ? (
                      renderTab(a.id, s, v, optimistic[a.id], {
                        active: asideFocused === a.id,
                        aside: true,
                        scrollKey: 0,
                        insert: undefined,
                        rewindTo: undefined,
                        revealHit: undefined,
                        run: undefined,
                        place: undefined,
                        links: NO_LINKS,
                        onLoadOlder: () => Promise.resolve(),
                        onAside: notHere,
                        onQuickCompact: undefined,
                        onMode: (mode) => (setAsides((l) => l.map((x) => (x.id === a.id ? { ...x, readOnly: false } : x))), configure({ type: "session.setPermissionMode", sessionId: a.id, mode })),
                        onPrompt: (text, images) => (isClearCommand(text) ? notHere() : sendPrompt(a.id, text, images)),
                      })
                    ) : (
                      failedTabs.has(a.id) ? <p className="m-auto text-muted-foreground text-sm">{tr("app.main.loading")}</p> : <SessionSkeleton session={s} />
                    )}
                  </AsidePopup>
                );
              })}
              {/* Mounted while the tab is open: hidden, it keeps its draft; replaced by the created session, it starts empty next time. */}
              {tabs.includes(NEW_TAB) && (
                <NewSessionTab
                  active={activeId === NEW_TAB && !optimistic[NEW_TAB]?.length}
                  projects={projects}
                  worktrees={worktrees}
                  cwd={draftProject}
                  onCwd={(c) => (setDraftCwd(c), setWorktreeJob((j) => (j?.error ? undefined : j)))}
                  onNewWorktree={(p) => void newWorktree(p)}
                  worktreeJob={worktreeJob?.project === projectOf(draftProject ?? "", worktrees) ? worktreeJob : undefined}
                  models={modelsOf(draftEngine, draftProject)}
                  modelFooter={modelFooterOf(draftEngine, draftProject)}
                  draft={draft}
                  onDraft={changeDraft}
                  modes={draftModes}
                  caps={engineEntry?.capabilities}
                  onOpenOpenCodeSettings={openSettingsGroup}
                  onOpenProject={() => setOpeningProject("open")}
                  onNewProject={() => setOpeningProject("new")}
                  onCloneRepo={() => setOpeningProject("clone")}
                  onOpenPath={() => setPathDialog({ value: "" })}
                  onUpload={upload(() => uploadOwnerFor(unprompted.current.current, draftProject, draftUpload.current), draftProject, () => void (draftUpload.current = rotateDraftToken()))}
                  onSearch={search}
                  commandsRev={Object.values(configChanged).reduce((a, b) => a + b, 0)}
                  onCommands={(cwd, engine) => client.current!.request<CommandsResult>({ type: "session.commands", cwd, engine }).then((r) => r.commands)}
                  onAgents={(cwd, engine) => client.current!.request<AgentsResult>({ type: "session.agents", cwd, engine })}
                  onStart={createSession}
                  onDialog={openDialog}
                  inputRef={newPrompt}
                  connected={status === "connected"}
                  insert={activeId === NEW_TAB ? insert : undefined}
                  onInserted={() => setInsert(undefined)}
                />
              )}
              {activeId === NEW_TAB && !!optimistic[NEW_TAB]?.length && draftProject && (
                <>
                  {/* The height of the pane tabs row the session card has below lg (28px + the main gap): the prompt does not move when the session shows. */}
                  <div className="h-7 shrink-0 lg:hidden" aria-hidden />
                  <StartingSession cwd={draftProject} place={worktreeName(draftProject, worktrees)} pending={optimistic[NEW_TAB]} />
                </>
              )}
              {/* GH-367: before the side panel, so it keeps its place right of the work area on Focus. */}
              {activeId === FOCUS_TAB && (
                <FocusPage
                  list={focusList}
                  views={views}
                  worktrees={worktrees}
                  waiting={waiting}
                  selected={focusSel}
                  onSelect={setFocusSel}
                  onRespond={respond}
                  onAnswer={answer}
                  onOpenSession={(id) => (asides.some((a) => a.id === id) ? showAside(id) : open(id))}
                  unread={unread}
                  activity={(id) => Math.max(follows.lastLive(id), list.find((s) => s.id === id)?.lastActivity ?? 0)}
                  onCancelContinue={(id) => client.current!.request({ type: "session.cancelContinue", sessionId: id }).catch((e) => setError((e as Error).message))}
                  marks={backMarks}
                  onOpenBack={(sessionId, partId) => openBackMark(sessionId, partId)}
                  onBack={(m) => client.current!.request(m as never)}
                  discussions={discussions}
                  onOpenDiscussion={(sessionId, partId) => openDiscussionPanel(sessionId, partId)}
                  onDiscussion={(m) => client.current!.request(m as never).catch((e: Error) => setToast(e.message))}
                />
              )}
              {!(layout.side === "left" && lg) && (
                <>
                  {resizer}
                  {sideCol}
                  {sideStrip}
                </>
              )}
              {activeId !== NEW_TAB && activeId !== FOCUS_TAB && !mainShown && (
                <div className={`${card} flex-1`}>
                  <div className="m-auto text-muted-foreground">{tr("app.main.openOrCreate")}</div>
                </div>
              )}
              {panelTarget && (
                <>
                  <EditorSync store={editors} client={client.current!} status={status} watch={changedPaths} />
                  {/* The pane contents render here once; each host sits in the slot of the area that holds the pane. */}
                  {createPortal(
                    areaOf(layout, "files") !== "main" && (
                    <div className={shows("files") ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                      <Suspense fallback={<PaneFallback />}><FilesPanelTab
                        client={client.current!}
                        status={status}
                        cwd={panelTarget.cwd}
                        side={sideOf.sideOf(panelTarget.cwd)}
                        sideLabel={sideOf.label(panelTarget.cwd)}
                        onSend={(mention) => (setInsert(mention), setPane("session"))}
                        onCopy={copyText}
                        onViewer={(path) => popFile(path)}
                        editors={editors}
                        suspended={!!fileDialog}
                        onPopOut={() => popFile()}
                        onShowChanges={(path) => (setChangesReveal((r) => ({ path, seq: (r?.seq ?? 0) + 1 })), reveal("changes"))}
            onFindInFiles={() => showFind()}
                        openPath={openFile?.path}
                        openLine={openFile?.line}
                        openFocus={openFile?.focus}
                        onOpenTab={openFileTab}
                        onItem={focusFileTab}
                        revealPath={treeReveal && inDir(treeReveal.path, panelTarget.cwd) ? treeReveal : undefined}
                        onRevealed={() => setTreeReveal(undefined)}
                        onOpened={() => setOpenFile(undefined)}
                        watch={changedPaths}
                        showTree={fileTree}
                        onToggleTree={() => setFileTree((v) => !v)}
                        gitStamp={treeStamp}
                        repos={repoList}
                        onShowGraph={() => reveal("graph")}
                        onOpenCommit={openCommit}
                        visible={inSight("files")}
                        sync={false}
                      /></Suspense>
                    </div>
                    ),
                    hosts.files,
                  )}
                  {createPortal(
                    panelTarget.sessionId ? (
                      views[panelTarget.sessionId] && (
                        <Suspense fallback={<PaneFallback />}><ChangesPanel
                          key={panelTarget.sessionId}
                          hidden={!shows("changes")}
                          onCopy={copyText}
                          onCount={(n) => setListedChanges({ id: panelTarget.key, n })}
                          client={client.current!}
                          view={views[panelTarget.sessionId]!}
                          cwd={panelTarget.cwd}
                          onOpen={(path) => (setOpenFile({ path }), reveal("files"))}
                          sessionId={panelTarget.sessionId}
                          onPopOut={() => openViewer({ kind: "changes" })}
                          reveal={changesReveal}
                          repos={repoList}
                          ignoreSubmodules={ignoreSubmodules}
                          onReload={reloadRepos}
                          onGitWrite={editors.nudge}
                          onResolve={(prompt) => (addonImpl.current.insert(panelTarget.sessionId!, prompt), setPane("session"))}
                          onSend={(m) => (setInsert(m), setPane("session"))}
                          project={projectOf(panelTarget.cwd, worktrees)}
                        /></Suspense>
                      )
                    ) : (
                      // The new-session tab: no session yet, so nothing was edited; git modes work for the draft's project.
                      <Suspense fallback={<PaneFallback />}><ChangesPanel
                        onCopy={copyText}
                        key={NEW_TAB}
                        hidden={!shows("changes")}
                        onCount={(n) => setListedChanges({ id: NEW_TAB, n })}
                        client={client.current!}
                        view={EMPTY_VIEW}
                        cwd={panelTarget.cwd}
                        onOpen={(path) => (setOpenFile({ path }), reveal("files"))}
                        sessionId={NEW_TAB}
                        reveal={changesReveal}
                        onSend={(m) => (setInsert(m), setPane("session"))}
                        repos={repoList}
                        ignoreSubmodules={ignoreSubmodules}
                        onReload={reloadRepos}
                        onGitWrite={editors.nudge}
                        onResolve={(prompt) => (newSession(panelTarget.cwd), setInsert(prompt))}
                        project={projectOf(panelTarget.cwd, worktrees)}
                        emptyText={tr("app.changes.empty")}
                      /></Suspense>
                    ),
                    hosts.changes,
                  )}
                  {createPortal(
                    isGit && areaOf(layout, "graph") !== "main" && (shows("graph") || graphCwd === panelTarget.cwd) && (
                      <Suspense fallback={<p className="m-auto text-muted-foreground text-sm">{tr("app.main.loadingGraph")}</p>}>
                        <GraphPane hidden={!shows("graph")} client={client.current!} cwd={panelTarget.cwd} repos={repos === null ? null : repoList} onRefresh={reloadRepos} />
                      </Suspense>
                    ),
                    hosts.graph,
                  )}
                  {createPortal(
                    areaOf(layout, "plan") !== "main" && panelTarget.sessionId && (
                      <div className={shows("plan") ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                        <PlanPane view={panelView} label={paneLabel("plan")} onGoToRequest={() => goToRequest(panelTarget.sessionId!)} />
                      </div>
                    ),
                    hosts.plan,
                  )}
                  {createPortal(
                    areaOf(layout, "artifacts") !== "main" && panelTarget.sessionId && (
                      <div className={shows("artifacts") ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                        <Suspense fallback={<PaneFallback />}><ArtifactsPane view={panelView} owner={panelTarget.sessionId} label={paneLabel("artifacts")} load={artifactLoad(panelTarget.sessionId)} connected={status === "connected"} onOpenTab={(partId) => openArtifactTab(panelTarget.sessionId!, partId)} requestOlder={() => requestArtifacts(panelTarget.sessionId!)} hidden={!shows("artifacts")} /></Suspense>
                      </div>
                    ),
                    hosts.artifacts,
                  )}
                  {addonPanes.map((id) => {
                    const v = addonViewOf(enabledAddons(addons.addons), id);
                    return (
                      v &&
                      panelTarget.sessionId &&
                      areaOf(layout, id) !== "main" &&
                      createPortal(
                        <div className={shows(id) ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                          <AddonFrame key={`${id}:${panelTarget.sessionId}`} addon={v.addon} entry={v.view.entry} role="pane" view={v.view.id} sessionId={panelTarget.sessionId} session={panelView} />
                        </div>,
                        hosts[id],
                        id,
                      )
                    );
                  })}
                </>
              )}
              {/* GH-397: one position for the dock terminal and the tab it moved into, so a move never remounts it. */}
              {createPortal(termHome === "main" ? carryRef && tabTerminal(carryRef) : termMounted && dockTerminal(), hosts.terminal)}
              {termTabs.filter((r) => r !== carryRef).map((r) => createPortal(tabTerminal(r), hostOf(r), r))}
            </>
          )}
        </main>
        {status !== "unauthorized" && panelTarget && bottomShown && (
          <>
            {panelHost && !bottomMax && <TerminalResizer height={terminalHeight} onResize={setTerminalHeight} />}
            <section
              id="bottom-panel"
              aria-label={tr("app.main.bottomPanel")}
              className={`${card} ${!panelHost ? "hidden" : bottomMax ? "flex-1" : "h-(--terminal-h) max-h-[60vh] min-h-25 flex-none"} ${dropCls("bottom")}`}
              data-testid="bottom-panel"
              data-dock="bottom"
              data-drop-target={dragging("bottom") && dropAt?.area === "bottom" ? "" : undefined}
              ref={bottomDropRef}
            >
              <DockHeader
                area="bottom"
                panes={areaPanes("bottom")}
                active={activeOf("bottom")}
                changes={changeCount}
                onSelect={selectPane}
                onMove={move}
                onReset={resetPanes}
                {...dragProps}
                {...tabDrop("bottom")}
                {...dockedProps("bottom")}
                extra={
                  <>
                    <IconButton label={bottomMax ? tr("app.main.restorePanel") : tr("app.main.maximizePanel")} pressed={bottomMax} onClick={() => setBottomMax((m) => !m)} testId="dock-maximize">
                      {bottomMax ? <ChevronDownIcon /> : <ChevronUpIcon />}
                    </IconButton>
                    <IconButton label={tr("app.main.hideBottomPanel")} onClick={() => (setBottomOpen(false), focusShownPrompt())} testId="dock-hide">
                      <XIcon />
                    </IconButton>
                  </>
                }
              />
              {areaPanes("bottom").map((p) => (
                <PaneSlot key={p} host={hosts[p]} />
              ))}
              {dockedBodies("bottom")}
            </section>
          </>
        )}
        {status !== "unauthorized" && panelTarget && lg && dragging("bottom") && panelHost && !bottomShown && (
          <DropStrip area="bottom" over={dropAt?.area === "bottom"} onOver={() => setDropAt({ area: "bottom" })} onLeave={() => setDropAt(undefined)} onDrop={dropPane("bottom")} accepts={takes("bottom")} onDropTab={() => dropTab("bottom")} />
        )}
        </div>
      </div>
      <div role="status" aria-live="polite" className="sr-only" data-testid="attention-status">
        {noteText !== undefined ? noteText + (waitingN ? ` ${waitingStatus(waitingN)}.` : "") : announcement(waitingN, everWaiting.current)}
      </div>
      <QuoteButton
        onQuote={(q) => {
          // GH-503: a selection inside a docked timeline quotes into that session's prompt box.
          const node = window.getSelection()?.anchorNode;
          const dockedId = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>("[data-docked-session]")?.dataset.dockedSession;
          if (dockedId) dockCtl(dockedId).quote(q);
          else (setInsert(q), setPane("session"));
        }}
      />
      {switching && (
        <SwitchDiscussionDialog
          onCancel={() => setSwitching(undefined)}
          onConfirm={() => {
            const s = switching;
            setSwitching(undefined);
            // The question typed in a draft popup of this session so far goes into the new one.
            const typed = [...asidesRef.current].reverse().find((a) => a.draft && a.ownerId === s.ownerId)?.draft?.text;
            void client.current!.request({ type: "discussion.end", sessionId: s.ownerId, id: s.id }).then(() => openPointDraft(s.ownerId, { ...s.draft, ...(typed && { text: typed }) }), (e: Error) => setToast(e.message));
          }}
        />
      )}
      <DiscussSelection
        onDiscuss={(ownerId, draft) => startPointDraft(ownerId, draft)}
      />
      {guideRun && (
        <GuideTour
          key={guideRun.n}
          ids={guideRun.ids}
          start={guideRun.start}
          host={guideHost}
          onStep={(id) => ((guideStep.current = id), guideState.current && saveGuide((guideState.current = withStep(guideState.current, id))))}
          onEnd={endGuide}
          // Started from Settings: the focus goes back to its button (a closed drawer has none on a phone: the prompt box).
          // Started from the palette: back to where it was opened from, else the prompt box, else the New session button.
          returnFocus={
            guideRun.from === "settings"
              ? () => [...document.querySelectorAll<HTMLElement>('[data-testid="open-settings"]')].find((b) => isVisible(b)) ?? shownPrompt()
              : guideRun.from === "palette"
                ? () => {
                    const o = paletteOpener.current;
                    // Opened with nothing focused and no session shown: the New session button, so the focus is never lost to the page.
                    return o instanceof HTMLElement && o !== document.body && o.isConnected && isVisible(o) ? o : shownPrompt() ?? [...document.querySelectorAll<HTMLElement>('[data-testid="tab-new"]')].find((b) => isVisible(b));
                  }
                : undefined
          }
        />
      )}
      {quickOpen && shown && (
        <QuickOpen
          connected={status === "connected"}
          onSearch={search(quickOpenOwner?.cwd ?? shown.cwd)}
          initialQuery={quickOpenQuery}
          onOpen={(p) => (hideQuickOpen(false), quickOpenOwner ? popFile(joinPath(quickOpenOwner.cwd, p), undefined, undefined, quickOpenOwner) : openInPanel(p))}
          onOpenTab={(p) => (hideQuickOpen(false), openFileTab(joinPath(quickOpenOwner?.cwd ?? shown.cwd, p)))}
          onMention={(p) => {
            hideQuickOpen(false);
            setInsert(mentionPath(p));
            showSession();
          }}
          onClose={() => hideQuickOpen(true)}
        />
      )}
      {findOpen && shown && (
        <Suspense fallback={null}><FindInFiles
          connected={status === "connected"}
          initialQuery={findQuery}
          initialReplace={findReplace || undefined}
          onSearch={grep(shown.cwd)}
          onReplace={replaceFiles(shown.cwd)}
          onUndo={undoReplace(shown.cwd)}
          isUnsaved={(rel) => {
            const tab = editors.get().tabs[joinPath(shown.cwd, rel)];
            return !!tab && isDirty(tab);
          }}
          onOpen={(p, line) => (hideFind(false), openInPanel(p, line))}
          onClose={() => hideFind(true)}
        /></Suspense>
      )}
      {palette && (
        <CommandPalette
          items={commands}
          start={palette.start}
          files={shown && { search: search(shown.cwd), open: openInPanel }}
          messages={{
            cwd: project,
            search: (query, cwd, onResult) =>
              status === "connected" ? client.current!.search({ type: "sessions.search", query, ...(cwd && { cwd }) }, onResult) : Promise.reject(new Error(`the daemon is ${status}`)),
            open: (sessionId, hit, query) => (open(sessionId), setRevealHit({ sessionId, hit, query }), showSession()),
          }}
          more={project ? mcpRows : undefined}
          onClose={() => {
            setPalette(undefined);
            // Before the chosen command runs, so a dialog it opens (quick open) returns focus here too.
            if (paletteOpener.current instanceof HTMLElement) paletteOpener.current.focus();
          }}
        />
      )}
      <ConfirmDialog
        open={pathDialog !== undefined}
        title={tr("files.openPath.title")}
        description=""
        confirm={tr("files.openPath.open")}
        confirmDisabled={!pathDialog?.value.trim()}
        onConfirm={submitPath}
        onCancel={() => setPathDialog(undefined)}
        testId="open-path-dialog"
      >
        <label className="flex flex-col gap-1 text-sm">
          <span>{tr("files.openPath.label")}</span>
          <input
            autoFocus
            className="h-9 rounded-md border bg-transparent px-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
            value={pathDialog?.value ?? ""}
            onChange={(e) => setPathDialog({ value: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), submitPath())}
            data-testid="open-path-input"
          />
          {pathDialog?.error && (
            <span role="alert" className="text-destructive text-xs" data-testid="open-path-error">
              {pathDialog.error}
            </span>
          )}
        </label>
      </ConfirmDialog>
      <ConfirmDialog
        open={outsideAsk !== undefined}
        title={tr("files.openPath.outsideTitle")}
        description={tr("files.openPath.outsideBody", { path: lastOutsideAsk.current?.path ?? "" })}
        confirm={tr("files.openPath.openReadOnly")}
        onConfirm={() => (outsideAsk!.done(true), setOutsideAsk(undefined))}
        onCancel={() => (outsideAsk?.done(false), setOutsideAsk(undefined))}
        testId="open-outside-confirm"
      />
      <ConfirmDialog
        open={folderAsk !== undefined}
        title={tr("files.openPath.addProjectTitle", { folder: baseName(lastFolderAsk.current ?? "") })}
        description={tr("files.openPath.addProjectBody", { path: lastFolderAsk.current ?? "" })}
        confirm={tr("app.main.openProject")}
        onConfirm={() => {
          const p = folderAsk!;
          setFolderAsk(undefined);
          openProject(p).catch((e: Error) => setToast(e.message));
        }}
        onCancel={() => setFolderAsk(undefined)}
        testId="open-folder-confirm"
      />
      <OnFirstOpen open={!!openingProject}><OpenProjectDialog
        open={!!openingProject}
        mode={openingProject || "open"}
        onOpenChange={(o) => o || setOpeningProject(false)}
        onCreate={createProject}
        onClone={cloneRepo}
        onCancelClone={({ parent, id, side }) => client.current!.request({ type: "project.cloneCancel", path: parent, id, ...(side && { side }) })}
        list={async (path, side) => (await client.current!.request<FsListResult>({ type: "fs.list", ...(path && { path }), ...(side && { side }) })).entries}
        onPick={openProject}
        recent={recentProjects}
        sides={sides}
        docker={docker}
        ssh={!!ssh}
        onAddSshHost={async (command) => {
          const r = await client.current!.request<SshAddResult>({ type: "ssh.add", command });
          await refreshList();
          return r.side;
        }}
        onStartSide={(side, setup) => client.current!.request({ type: "side.start", side, ...(setup && { setup }) })}
        onCheckSide={(side) => client.current!.request<SideCheck>({ type: "side.check", side })}
        onUpdateRemote={(side) => client.current!.request({ type: "side.updateRemote", side })}
        sideOf={sideOf.sideOf}
        // Focus goes to the new-session prompt, not back to the button that opened the dialog.
        finalFocus={newPrompt}
      /></OnFirstOpen>
      {mcp && (
        <OnFirstOpen open={mcp.open}><McpDialog
          open={mcp.open}
          cwd={mcp.cwd}
          sessionId={mcp.sessionId}
          server={mcp.server}
          changed={configChanged[mcp.cwd]}
          engine={shownEngine}
          config={shownCaps.config}
          request={(m) => client.current!.request(m)}
          onClose={() => setMcp({ ...mcp, open: false })}
        /></OnFirstOpen>
      )}
      {skillsDialog && (
        <OnFirstOpen open={skillsDialog.open}><SkillsDialog
          open={skillsDialog.open}
          cwd={skillsDialog.cwd}
          sessionId={skillsDialog.sessionId}
          commands={skillsCommands}
          changed={configChanged[skillsDialog.cwd]}
          engine={shownEngine}
          config={shownCaps.config}
          request={(m) => client.current!.request(m)}
          onRun={runCommand}
          onClose={() => setSkillsDialog({ ...skillsDialog, open: false })}
        /></OnFirstOpen>
      )}
      {shellsDialog && (
        <OnFirstOpen open={shellsDialog.open}><ShellsDialog
          open={shellsDialog.open}
          view={shellsDialog.sessionId ? views[shellsDialog.sessionId] : undefined}
          engine={list.find((s) => s.id === shellsDialog.sessionId)?.engine}
          output={(toolUseId) => client.current!.request<ShellOutputResult>({ type: "session.shellOutput", sessionId: shellsDialog.sessionId!, toolUseId })}
          kill={(toolUseId) => client.current!.request({ type: "session.stopShell", sessionId: shellsDialog.sessionId!, toolUseId })}
          stopRun={(subagentId) => client.current!.request({ type: "session.stopSubagent", sessionId: shellsDialog.sessionId!, subagentId })}
          showRun={(toolUseId) => (setShellsDialog({ ...shellsDialog, open: false }), setRevealRun({ sessionId: shellsDialog.sessionId!, callId: toolUseId }))}
          onClose={() => setShellsDialog({ ...shellsDialog, open: false })}
        /></OnFirstOpen>
      )}
      {commandSession &&
        enabledAddons(addons.addons)
          .filter((a) => a.manifest!.commands.length > 0)
          .map((a) => {
            const entry = a.manifest!.commandsEntry ?? a.manifest!.views[0]?.entry;
            const key = `${a.name}:${commandSession}`;
            return entry && <AddonFrame key={key} handle={(h) => (h ? commandFrames.current.set(key, h) : commandFrames.current.delete(key), undefined)} addon={a} entry={entry} role="command" view="" sessionId={commandSession} hidden />;
          })}
      <OnFirstOpen open={addonsOpen}><AddonsDialog open={addonsOpen} changed={addonsRev} log={addonLog} onClearLog={(name) => changeAddonLog({ drop: name })} request={(m) => client.current!.request(m)} onClose={() => setAddonsOpen(false)} /></OnFirstOpen>
      {plugins && (
        <OnFirstOpen open={plugins.open}><PluginsDialog
          open={plugins.open}
          cwd={plugins.cwd}
          engine={shownEngine}
          config={shownCaps.config}
          sessionId={plugins.sessionId}
          changed={configChanged[plugins.cwd]}
          reloadFailed={!!plugins.sessionId && reloadFailed.has(plugins.sessionId)}
          request={(m) => client.current!.request(m)}
          onRestarted={(ids) => setReloadFailed((f) => new Set([...f].filter((x) => !ids.includes(x))))}
          onClose={() => setPlugins({ ...plugins, open: false })}
        /></OnFirstOpen>
      )}
      <OnFirstOpen open={settingsOpen} fallback={<DialogFallback size="settings" />}><SettingsDialog onLogin={() => (setSettingsOpen(false), openLogin())} onProjectSettings={project ? () => (setSettingsOpen(false), setProjectSettings({ open: true, cwd: projectOf(project, worktrees) })) : undefined} project={project ? { cwd: projectOf(project, worktrees), name: projectName(projectOf(project, worktrees)), side: sideOfCwd(cwdSides, projectOf(project, worktrees)) } : undefined} update={update} onCheckUpdate={checkUpdate} sides={sides} docker={docker} push={{ on: pushOn, supported: pushSupported(), busy: pushBusy, error: pushError, toggle: () => void togglePush() }} open={settingsOpen} changed={settingsChanged} request={(m) => client.current!.request(m)} onClose={() => setSettingsOpen(false)} tabGrouping={grouping} onTabGrouping={changeGrouping} onRestartGuide={() => startGuide("settings")} tabCompact={compact} onTabCompact={changeCompact} tabAutoClose={autoClose} onTabAutoClose={changeAutoClose} onShortcuts={() => (setSettingsOpen(false), setShortcutsOpen(true))} onAddons={() => (setSettingsOpen(false), setAddonsOpen(true))} onProvidersChanged={catalogue.providersChanged} /></OnFirstOpen>
      {(viewer || shown) && client.current && (
        <OnFirstOpen open={!!viewer} fallback={<DialogFallback size="large" />}><ViewerDialog
          target={viewer && !isFileTarget(viewer.target) ? viewer.target : undefined}
          opener={viewer?.opener}
          client={client.current}
          cwd={viewer?.cwd ?? shown!.cwd}
          view={viewer ? views[viewer.sessionId] : undefined}
          sessionId={viewer?.sessionId}
          repos={(viewer?.cwd ?? shown!.cwd) === panelCwd ? repoList : undefined}
          ignoreSubmodules={ignoreSubmodules}
          project={projectOf(viewer?.cwd ?? shown!.cwd, worktrees)}
          onClose={() => setViewer(undefined)}
          onOpenInEditor={(p, line) => (setViewer(undefined), setOpenFile({ path: p, line, focus: true }), reveal("files"))}
          onOpenInTab={(p) => (setViewer(undefined), openFileTab(p, viewer?.sessionId))}
        /></OnFirstOpen>
      )}
      {(fileDialog?.owner || panelTarget) && client.current && (
        <OnFirstOpen open={!!fileDialog} fallback={<DialogFallback size="large" />}><FileDialog
          open={!!fileDialog}
          opener={fileDialog?.opener}
          client={client.current}
          status={status}
          cwd={fileDialog?.owner?.cwd ?? panelTarget!.cwd}
          side={sideOf.sideOf(fileDialog?.owner?.cwd ?? panelTarget!.cwd)}
          sideLabel={sideOf.label(fileDialog?.owner?.cwd ?? panelTarget!.cwd)}
          store={editors}
          // GH-503: opened from a docked session, the panels (Files, Changes, graph) are the shown session's: those actions are hidden, and Send goes to the docked prompt box.
          gitStamp={fileDialog?.owner ? undefined : treeStamp}
          repos={fileDialog?.owner && fileDialog.owner.cwd !== panelCwd ? undefined : repoList}
          onShowGraph={fileDialog?.owner ? undefined : () => (setFileDialog(undefined), reveal("graph"))}
          onOpenCommit={fileDialog?.owner ? undefined : (repo, hash) => (setFileDialog(undefined), openCommit(repo, hash))}
          onClose={() => setFileDialog(undefined)}
          onSend={(m) => (setFileDialog(undefined), fileDialog?.owner ? dockCtl(fileDialog.owner.id).quote(m) : (setInsert(m), setPane("session")))}
          onCopy={copyText}
          onShowChanges={fileDialog?.owner ? undefined : (path) => (setFileDialog(undefined), setChangesReveal((r) => ({ path, seq: (r?.seq ?? 0) + 1 })), reveal("changes"))}
          onOpenInFiles={fileDialog?.owner ? undefined : () => (setFileDialog(undefined), reveal("files"))}
          onOpenTab={(p) => openFileTab(p, fileDialog?.owner?.id)}
          onItem={focusFileTab}
        /></OnFirstOpen>
      )}
      <MemoShortcutsDialog open={shortcutsOpen} edit={shortcutsEdit} onClose={closeShortcuts} />
      {/* Always mounted so a screen reader announces the hint when it fills in. */}
      <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-3 left-1/2 z-50 w-max max-w-[calc(100vw-24px)] -translate-x-1/2" data-testid="prefix-hint">
        {prefixOn && (
          <p className="flex flex-wrap justify-center gap-x-3 gap-y-1 rounded-lg bg-card px-3 py-2 text-xs shadow-floating ring-[0.5px] ring-foreground/15">
            <span className="font-medium">{tr("app.main.prefixThen", { key: keyText(specOf("leader")) })}</span>
            {PREFIX_KEYS.map((p) => (
              <span key={p.key} className="text-muted-foreground">
                <kbd className="font-sans font-medium text-foreground">{p.key}</kbd> {prefixTitle(p.id)}
              </span>
            ))}
            <span className="text-muted-foreground">
              <kbd className="font-sans font-medium text-foreground">Esc</kbd> {tr("app.main.cancel")}
            </span>
          </p>
        )}
      </div>
      <ToastRegion>
        {update && <UpdateToast key={updateShown} update={update} request={(m) => client.current!.request(m)} />}
        {stale && !update && (
          <StaleToast
            note={stale}
            onDismiss={() => {
              staleDismissed.current = stale;
              setStale(undefined);
            }}
          />
        )}
        {toast && <Toast key={toast.key} message={toast.message} action={toast.action} onClose={closeToast} />}
        {rec && <Toast key={`rec-${rec.key}`} message={rec.message} action={rec.action} onClose={() => setRec(undefined)} />}
        <KeyTips
          hidden={drawer || settingsOpen || shortcutsOpen || !!palette || quickOpen || findOpen || !!openingProject || !!guideRun}
          onAssign={(id) => (setShortcutsEdit(id), setShortcutsOpen(true))}
          onTurnedOff={() => setToast(tr("app.main.tipsOff"))}
        />
        <BackReminderCards
          enabled={inApp}
          skip={(id) => !!list.find((x) => x.id === id)?.archived}
          marks={backMarks}
          title={(id) => displayTitle(list.find((x) => x.id === id)?.title || "") || tr("app.focusPage.untitled")}
          onOpen={(sessionId, partId) => openBackMark(sessionId, partId)}
          request={(m) => client.current!.request(m as never)}
        />
        <NotificationStack
          items={cardItems}
          now={cardsNow}
          focusTick={cardFocus}
          hidden={drawer || settingsOpen || shortcutsOpen || !!palette || quickOpen || findOpen || !!openingProject}
          onRespond={(card, decision) => client.current!.request({ type: "permission.respond", requestId: card.requestId!, decision })}
          onOpenFocus={(card) => (open(FOCUS_TAB), setFocusSel(card.requestId))}
          onOpenSession={(card) => (open(card.sessionId), setScrollKeys((k) => ({ ...k, [card.sessionId]: (k[card.sessionId] ?? 0) + 1 })))}
          onDismiss={notify.dismiss}
          onOpenAll={() => open(FOCUS_TAB)}
          restoreFocus={() => (activeId === FOCUS_TAB ? document.querySelector<HTMLElement>("main")?.focus() : focusShownPrompt())}
        />
      </ToastRegion>
    </div>
    )}
    </SideState>
    </SideLabel>
    </AvatarColors>
    </SlotsProvider>
    </QuickCompactSourceContext>
    </AddonCommandContext>
    </AddonStatusContext>
    </AddonApiContext>
    </VisualizeReadContext>
    </VisualizeContext>
    </AddonsContext>
    </ClaudeLoginContext></RunInTerminalContext>
    </OpenExternalContext>
  );
}

type Pane = "session" | PaneId;

/** `changes`: the changed file count, shown on the changes tab like OpenCode's "Files Changed N". */
export function PaneTabs({ panes, value, onChange, changes = 0 }: { panes: Pane[]; value: Pane; onChange: (p: Pane) => void; changes?: number }) {
  const tr = useT();
  const command = (p: Pane) => (p === "files" || p === "changes" || p === "graph" ? `pane.${p}` : undefined);
  const count = (p: Pane) => p === "changes" && changes > 0 && <span className="text-muted-foreground tabular-nums">{changes}</span>;
  return (
    <OverflowTabs
      keys={panes}
      selected={value}
      label={tr("app.main.panes")}
      className="pointer-coarse:gap-2"
      renderTab={(k) => {
        const p = k as Pane;
        return (
          <Button key={p} size="sm" variant={p === value ? "secondary" : "ghost"} className="pointer-coarse:h-11" role="tab" aria-selected={p === value} onClick={() => onChange(p)} data-testid={`pane-${p}`} data-overflow-key={p} data-command={command(p)}>
            {p === "session" ? tr("app.dock.tab.session") : paneTabText(p)}
            {count(p)}
          </Button>
        );
      }}
      menuItem={(k) => ({ label: <>{k === "session" ? tr("app.dock.tab.session") : paneTabText(k as PaneId)}{count(k as Pane)}</>, onSelect: () => onChange(k as Pane), testId: `pane-${k}`, command: command(k as Pane) })}
    />
  );
}

/** Drag handle (or arrow keys) between the session and the side panel on wide screens. */
function PanelResizer({ width, onResize, side }: { width: number; onResize: (w: number) => void; side: DockSide }) {
  const tr = useT();
  const clamp = (w: number) => Math.round(Math.max(280, Math.min(w, window.innerWidth - 480)));
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={tr("app.main.resizeSidePanel")}
      aria-valuenow={width}
      tabIndex={0}
      className={`hidden w-1.5 shrink-0 cursor-col-resize touch-none ${side === "left" ? "border-r" : "border-l"} bg-border/40 hover:bg-primary/30 focus-visible:bg-primary/30 lg:block`}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      // Right: the panel ends at the window edge; left: it starts at its own left edge (the element before the resizer).
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && onResize(clamp(side === "left" ? e.clientX - e.currentTarget.previousElementSibling!.getBoundingClientRect().left : window.innerWidth - e.clientX))}
      onKeyDown={(e) => {
        const d = (side === "left" ? { ArrowLeft: -32, ArrowRight: 32 } : { ArrowLeft: 32, ArrowRight: -32 })[e.key];
        if (d) onResize(clamp(width + d));
      }}
    />
  );
}

/** Drag handle (or arrow keys) between the two splits; it takes the gap between them. */
function SplitResizer({ split, onResize }: { split: Split; onResize: (ratio: number) => void }) {
  const tr = useT();
  const row = split.dir === "row";
  const min = row ? SPLIT_MIN_W : SPLIT_MIN_H;
  const GAP = 8;
  const at = (e: { clientX: number; clientY: number }, el: HTMLElement) => {
    const r = el.parentElement!.getBoundingClientRect();
    return row ? ratioFor(e.clientX - r.left - GAP / 2, r.width - GAP, min) : ratioFor(e.clientY - r.top - GAP / 2, r.height - GAP, min);
  };
  const total = (el: HTMLElement) => {
    const r = el.parentElement!.getBoundingClientRect();
    return (row ? r.width : r.height) - GAP;
  };
  const step = (el: HTMLElement, px: number) => onResize(ratioFor(split.ratio * total(el) + px, total(el), min));
  return (
    <div
      role="separator"
      aria-orientation={row ? "vertical" : "horizontal"}
      aria-label={tr("app.main.resizeSplit")}
      aria-valuenow={Math.round(split.ratio * 100)}
      aria-valuemin={15}
      aria-valuemax={85}
      aria-controls={`split-${split.ids[0]}`}
      tabIndex={0}
      className={`shrink-0 touch-none rounded-full hover:bg-primary/30 focus-visible:bg-primary/30 focus-visible:outline-2 focus-visible:outline-ring ${row ? "w-2 cursor-col-resize" : "h-2 cursor-row-resize"}`}
      style={{ order: 1 }}
      data-testid="split-resizer"
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && onResize(at(e, e.currentTarget))}
      onDoubleClick={() => onResize(0.5)}
      onKeyDown={(e) => {
        const d = (row ? { ArrowLeft: -32, ArrowRight: 32 } : { ArrowUp: -32, ArrowDown: 32 })[e.key as "ArrowLeft"];
        if (d) return (e.preventDefault(), step(e.currentTarget, d));
        if (e.key === "Home") (e.preventDefault(), onResize(ratioFor(0, total(e.currentTarget), min)));
        else if (e.key === "End") (e.preventDefault(), onResize(ratioFor(total(e.currentTarget), total(e.currentTarget), min)));
        else if (e.key === "Enter") (e.preventDefault(), onResize(0.5));
      }}
    />
  );
}

/** Drag handle (or arrow keys) on the sessions sidebar's right edge on md and up; it sits in the gap beside the sidebar. */
function SidebarResizer({ width, onResize }: { width: number; onResize: (w: number) => void }) {
  const tr = useT();
  const clamp = (w: number) => Math.round(Math.max(200, Math.min(w, 560, window.innerWidth / 2)));
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={tr("app.main.resizeSidebar")}
      aria-valuenow={width}
      tabIndex={0}
      className="-mx-2 hidden w-2 shrink-0 cursor-col-resize touch-none rounded-full hover:bg-primary/30 focus-visible:bg-primary/30 md:block"
      data-testid="sidebar-resizer"
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) =>
        e.currentTarget.hasPointerCapture(e.pointerId) && onResize(clamp(e.clientX - e.currentTarget.previousElementSibling!.getBoundingClientRect().left))
      }
      onDoubleClick={() => onResize(288)}
      onKeyDown={(e) => {
        const d = { ArrowLeft: -32, ArrowRight: 32 }[e.key];
        if (d) (e.preventDefault(), onResize(clamp(width + d)));
      }}
    />
  );
}

/** Drag handle (or arrow keys) between the work area and the bottom panel on wide screens (OpenCode: 100px to 60% of the window). */
function TerminalResizer({ height, onResize }: { height: number; onResize: (h: number) => void }) {
  const tr = useT();
  const clamp = (h: number) => Math.round(Math.max(100, Math.min(h, window.innerHeight * 0.6)));
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={tr("app.main.resizeTerminal")}
      aria-valuenow={height}
      tabIndex={0}
      className="hidden h-2 shrink-0 cursor-row-resize touch-none rounded-full hover:bg-primary/30 focus-visible:bg-primary/30 lg:block"
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) =>
        e.currentTarget.hasPointerCapture(e.pointerId) && onResize(clamp(e.currentTarget.parentElement!.getBoundingClientRect().bottom - e.clientY - 4))
      }
      onKeyDown={(e) => {
        const d = { ArrowUp: 32, ArrowDown: -32 }[e.key];
        if (d) (e.preventDefault(), onResize(clamp(height + d)));
      }}
    />
  );
}

const STATUS_STYLE: Record<ConnectionStatus, string> = {
  connected: "bg-success",
  reconnecting: "bg-warning animate-pulse motion-reduce:animate-none",
  offline: "bg-destructive",
  unauthorized: "bg-destructive",
};

function ConnectionBadge({ status }: { status: ConnectionStatus }) {
  const tr = useT();
  return (
    <div className="flex items-center gap-2 text-muted-foreground text-xs" data-testid="connection-status" data-status={status} role="status">
      <span className={`size-2 rounded-full ${STATUS_STYLE[status]}`} aria-hidden />
      {tr(`app.main.conn.${status}`)}
    </div>
  );
}

/** The first send in progress or failed: the session made (reused by the retry), its `once` key and whether the daemon may have taken the message. */
export type FirstSendState = { current?: SessionInfo; once?: string; sent?: boolean };

/**
 * Creates the session (or reuses `created`: one in `cwd` whose first prompt failed), applies mode and effort, sends the first prompt
 * or runs the first bash mode command. Rejects when it was not taken; `created` then keeps the session for the retry.
 * Every request has the first-send timeout. The prompt or command carries one `once` key per session: a retry after a lost reply is not run twice.
 */
export async function startSession(
  request: Client["request"],
  created: FirstSendState,
  cwd: string,
  { model, mode, effort, draft, engine, agent }: StartOptions,
  first: FirstMessage,
  onInfo: (s: SessionInfo) => void = () => {},
  /** The draft token is spent by session.create: the caller makes a new one at once (later attachments go by session id). */
  onDraftClaimed: () => void = () => {},
  marks?: FirstSendMarks,
): Promise<SessionInfo> {
  const reused = created.current?.cwd === cwd;
  const timeoutMs = FIRST_SEND_TIMEOUT_MS;
  let session = reused
    ? created.current!
    : (await request<CreateResult>({ type: "session.create", cwd, model, ...(engine && { engine }), ...(effort !== undefined && { effort }), ...(draft && { draft }) }, { timeoutMs, onSent: () => marks?.mark("firstSend.sent") })).session;
  if (!reused && draft) onDraftClaimed();
  created.current = session;
  onInfo(session);
  marks?.mark("firstSend.info");
  // Before the first prompt, mode and effort become the query's start options; on failure the prompt is not sent.
  // The model is compared after any create: a repeated create (lost reply) returns the session as it was made.
  for (const msg of [
    model !== undefined && model !== session.model && { type: "session.setModel" as const, sessionId: session.id, model },
    agent && agent !== session.agent && { type: "session.setAgent" as const, sessionId: session.id, agent },
    mode !== session.permissionMode && { type: "session.setPermissionMode" as const, sessionId: session.id, mode },
    effort !== session.effort && { type: "session.setEffort" as const, sessionId: session.id, effort },
  ])
    if (msg) {
      session = created.current = (await request<SetModelResult>(msg, { timeoutMs })).session;
      onInfo(session);
    }
  // A command starts the query too (Session.bash), so mode and effort are set before it as well.
  const once = (created.once ??= draftToken());
  try {
    await request(
      "command" in first
        ? { type: "session.bash", sessionId: session.id, command: first.command, once }
        : { type: "session.prompt", sessionId: session.id, text: first.text, images: first.images, once },
      { timeoutMs },
    );
  } catch (e) {
    if (maybeTaken(e)) created.sent = true;
    throw e;
  }
  marks?.mark("firstSend.taken");
  created.current = created.once = created.sent = undefined;
  return session;
}

/** Stable empty view for a session tab shown before its subscribe reply (the memoized pane must not re-render for a fresh object). */
const EMPTY_VIEW = emptySession();

/** The new-session tab while its first prompt creates the session (GH-133): SessionPane's layout with the prompt, Thinking and skeletons. */
function StartingSession({ cwd, place, pending }: { cwd: string; place?: string; pending: Pending[] }) {
  const phone = usePhone();
  return (
    <div className={`${card} flex-1`} data-testid="starting-session" aria-busy="true">
      {!phone && <SkeletonHeader cwd={cwd} place={place} />}
      <VirtualTimeline
        items={[] as TimelineItem[]}
        itemKey={timelineKey}
        renderItem={() => null}
        footer={
          <>
            {pending.map((p, i) => (
              <PendingMessage key={p.key} p={p} view={EMPTY_VIEW} index={i} />
            ))}
            <ThinkingRow className="mt-3" turn={pending[pending.length - 1]?.key} />
          </>
        }
      />
      <SkeletonComposer />
    </div>
  );
}

/** A control the session's Engine lacks: muted and aria-disabled (still focusable), the reason in a tooltip on hover, focus and tap. */
function UnsupportedAction({ label, reason, children }: { label: string; reason: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <TooltipProvider>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger render={<MessageAction className="cursor-default pointer-coarse:size-11 opacity-50" label={label} aria-disabled onClick={() => setOpen(true)} />}>{children}</TooltipTrigger>
        <TooltipContent data-testid="engine-unsupported">{reason}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** The new-session tab's card. Hidden, not unmounted, while another tab is active: it keeps its draft, images, model, mode and effort. */
export function NewSessionTab({ active, ...props }: { active: boolean } & ComponentProps<typeof NewSession>) {
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <div className={`${card} flex-1 items-center justify-center p-4`} data-testid="new-session-tab">
        <NewSession {...props} />
      </div>
    </Activity>
  );
}

/** New-session tab (OpenCode empty state): prompt box, model, and the project chip; the first prompt creates the session. */
export function NewSession({
  projects,
  worktrees = {},
  cwd,
  onCwd,
  onNewWorktree,
  worktreeJob,
  models,
  draft,
  onDraft,
  modes,
  caps,
  onOpenOpenCodeSettings,
  modelFooter,
  onOpenProject,
  onNewProject,
  onCloneRepo,
  onOpenPath,
  onUpload,
  onSearch,
  onCommands,
  onAgents,
  commandsRev,
  onStart,
  onDialog,
  inputRef,
  connected = true,
  insert,
  onInserted,
}: {
  projects: string[];
  /** session.list worktrees: the chosen project's ones fill the Run session in chip. */
  worktrees?: Record<string, Worktree[]>;
  cwd?: string;
  onCwd: (cwd: string) => void;
  /** Run session in → New worktree: creates one in this project's repository. */
  onNewWorktree?: (project: string) => void;
  /** Worktree being created for this project: the prompt is held; `error`: shown under the chips. */
  worktreeJob?: { error?: string };
  models: ModelInfo[];
  draft: StartOptions;
  onDraft: (d: StartOptions) => void;
  modes: PermissionMode[];
  /** Flags of the draft's Engine; none = all. */
  caps?: EngineCapabilities;
  /** The inline OpenCode error's button. */
  onOpenOpenCodeSettings?: (engine: Engine) => void;
  /** The model picker's footer (OpenCode): link to its providers, and a failed list with Retry. */
  modelFooter?: ModelFooterProps;
  onOpenProject: () => void;
  onNewProject: () => void;
  onCloneRepo: () => void;
  onOpenPath?: () => void;
  onUpload: (file: File) => Promise<string>;
  onSearch: (cwd: string) => (query: string) => Promise<string[]>;
  /** Commands and skills of a project for the `/` menu (no session exists yet). */
  onCommands: (cwd: string, engine: Engine) => Promise<SlashCommand[]>;
  /** The primary agents of a project's folder (Engines with `agents`) for the agent chooser. */
  onAgents?: (cwd: string, engine: Engine) => Promise<AgentsResult>;
  /** Changes on any config.changed (a user-wide change shows in every project): the commands are asked again. */
  commandsRev?: number;
  /** Rejects when the session was not created; the prompt box keeps the draft. */
  onStart: (cwd: string, opts: StartOptions, first: FirstMessage) => Promise<void>;
  /** `/mcp`, `/skills`, `/plugins` typed alone, `/resume` with or without text: opens that dialog of `cwd` instead of creating a session. */
  onDialog?: (dialog: DialogName, arg?: string) => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  connected?: boolean;
  /** Text the panels send to the prompt (a file mention, a quote): GH-430, the panels show on this tab too. */
  insert?: string;
  onInserted?: () => void;
}) {
  const tr = useT();
  const { model, mode, effort } = draft;
  const engine = draft.engine ?? DEFAULT_ENGINE;
  // A failed start of the OpenCode engine (missing, too old, failed to start, OpenCode 2 not supported yet) shows under the chips with the way to fix it.
  // `engine`: the Engine of the failed start (the draft may be switched meanwhile); the settings button opens its group.
  const [engineError, setEngineError] = useState<{ message: string; engine: Engine }>();
  const start = (c: string, first: FirstMessage) => {
    setEngineError(undefined);
    return onStart(c, { model, mode, effort, engine: draft.engine, ...(agent && { agent }) }, first).catch((e: RequestError) => {
      // Shown under the chips with the settings button: the prompt box keeps the draft and adds no "Prompt not sent" line.
      if (e.code === "opencode_missing" || e.code === "opencode_old" || e.code === "opencode_failed" || e.code === "opencode_v2_unsupported") (setEngineError({ message: e.message, engine }), (e as ShownError).shown = true);
      throw e;
    });
  };
  const project = cwd ? projectOf(cwd, worktrees) : "";
  const runIn = ((project && worktrees[project]) || []).filter((w) => !w.outsideRoots).sort(byRow);
  const here = runIn.find((w) => w.path === cwd);
  const NEW_WT = "\0worktree";
  const creating = worktreeJob && !worktreeJob.error;
  // The project's commands, asked when the tab shows or the project changes; until they arrive only the dialog commands are listed.
  // The agents of the folder (OpenCode), asked when the tab shows an Engine with agents; the draft starts as build (else the first).
  const [agentList, setAgentList] = useState<AgentInfo[]>([]);
  const [subagentList, setSubagentList] = useState<AgentInfo[]>([]);
  const [agentsFailed, setAgentsFailed] = useState(false);
  const [agentsTry, setAgentsTry] = useState(0);
  useEffect(() => {
    setAgentsFailed(false);
    if (!cwd || !connected || !caps?.agents) return (setAgentList([]), setSubagentList([]));
    let stale = false;
    onAgents?.(cwd, engine).then((r) => !stale && (setAgentList(r.agents), setSubagentList(r.subagents ?? [])), () => !stale && (setAgentList([]), setSubagentList([]), setAgentsFailed(true)));
    return () => void (stale = true);
  }, [cwd, connected, engine, caps?.agents, agentsTry]);
  // Until the list arrives (or when it failed) the chooser shows the pick, else the first agent of the list (OpenCode's default agent), else build.
  const agent = caps?.agents ? (draft.agent && (!agentList.length || agentList.some((a) => a.name === draft.agent)) ? draft.agent : agentList[0]?.name ?? "build") : undefined;
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  useEffect(() => {
    if (!cwd || !connected) return setCommands([]);
    let stale = false;
    onCommands(cwd, engine).then((c) => !stale && setCommands(c), () => {});
    return () => void (stale = true);
  }, [cwd, connected, commandsRev, engine]);
  useEffect(() => setCommands([]), [cwd, engine]);

  return (
    <div className="flex w-full max-w-[720px] flex-col items-center gap-4">
      <div className="w-full">
        <PromptBox
          draftKey={NEW_TAB_DRAFT}
          cwd={cwd}
          commands={commands}
          onDialog={cwd ? onDialog : undefined}
          models={models}
          modelFooter={modelFooter}
          model={model}
          onModel={(m) => onDraft({ ...draft, model: m })}
          effort={effort}
          onEffort={(e) => onDraft({ ...draft, effort: e })}
          caps={caps}
          mode={mode}
          modes={modes}
          onMode={(m) => onDraft({ ...draft, mode: m })}
          agent={agent}
          agentList={agentList}
          subagents={subagentList}
          onAgent={(a) => onDraft({ ...draft, agent: a })}
          agentsFailed={agentsFailed}
          onRetryAgents={() => setAgentsTry((n) => n + 1)}
          onUpload={onUpload}
          onSearch={cwd ? onSearch(cwd) : async () => []}
          onPrompt={(text, images) => (cwd ? start(cwd, { text, images }) : Promise.reject(new Error("no project")))}
          onBash={cwd && caps?.shell !== false ? (command) => start(cwd, { command }) : undefined}
          state={connected ? "idle" : "disconnected"}
          blocked={creating ? tr("app.main.creatingWorktree") : undefined}
          blockedIcon={creating ? <LoaderCircleIcon aria-hidden className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" /> : undefined}
          label={tr("app.main.firstPrompt")}
          placeholder={cwd ? tr("app.main.askClaudeIn", { engine: ENGINE_NAME[engine], place: worktreeName(cwd, worktrees) ?? projectName(cwd) }) : tr("app.main.openProjectToStart")}
          autoFocus
          disabled={!cwd}
          inputRef={inputRef}
          insert={insert}
          onInserted={onInserted}
        />
      </div>
      {cwd ? (
        // Project chip: searchable Base UI Combobox (ProjectPicker); "Open project…" is pinned below the list.
        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-center gap-1">
        <Select value={engine} onValueChange={(v) => v && onDraft({ ...draft, engine: v as Engine })}>
          <SelectTrigger aria-label={tr("app.main.engineNamed", { name: ENGINE_NAME[engine] })} data-testid="engine-chip" className={`${GHOST} max-md:h-11! text-foreground hover:bg-secondary`}>
            <span className="text-muted-foreground">{tr("app.main.engine")}</span>
            <EngineIcon engine={engine} />
            <span className="font-medium">{ENGINE_NAME[engine]}</span>
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} side="bottom" align="start" className="w-auto min-w-40 p-0.5">
            {ENGINES.map((e) => (
              <SelectItem key={e} value={e} className={ROW} data-testid={`engine-${e}`}>
                <EngineIcon engine={e} />
                {ENGINE_NAME[e]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <ProjectPicker
          projects={projects}
          value={project}
          onChange={onCwd}
          onOpenProject={onOpenProject}
          onNewProject={onNewProject}
          onCloneRepo={onCloneRepo}
          trigger={
            <>
              <ProjectAvatar cwd={project} />
              <span className="min-w-0 truncate font-medium" data-testid="new-project">
                {projectName(project)}
              </span>
              <SideBadge cwd={project} />
            </>
          }
        />
        {(runIn.length > 1 || (onNewWorktree && runIn.length > 0)) && (
          <span className="inline-flex min-w-0 max-w-full items-center gap-1">
            <span aria-hidden className="select-none text-faint">
              /
            </span>
            {/* OpenCode PromptWorkspaceSelector: "Run session in", Run session in, Primary worktree (OpenCode: Local repository), the worktrees, New worktree. */}
            <Select value={cwd} onValueChange={(v) => (v === NEW_WT ? onNewWorktree?.(project) : v && onCwd(v))}>
              <SelectTrigger aria-label={tr("app.main.runSessionInLabel", { name: here?.main ? tr("app.main.primaryWorktree") : (here?.branch ?? projectName(cwd)) })} title={cwd} data-testid="worktree-chip" className={`${GHOST} min-w-0 max-w-full max-md:h-11! text-foreground hover:bg-secondary`}>
                {here?.main ? <MonitorIcon /> : <GitBranchIcon />}
                <span className="min-w-0 max-w-50 truncate">{here?.main ? tr("app.main.primaryWorktree") : (here?.branch ?? projectName(cwd))}</span>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false} side="bottom" align="start" className="w-auto min-w-48 max-w-[calc(100vw-2rem)] p-0.5">
                <SelectGroup>
                  <SelectLabel>{tr("app.main.runSessionIn")}</SelectLabel>
                  {runIn.map((w) => (
                    <SelectItem key={w.path} value={w.path} title={w.path} className={ROW}>
                      {w.main ? <MonitorIcon /> : <GitBranchIcon />}
                      <span className="truncate">{w.main ? tr("app.main.primaryWorktree") : (w.branch ?? projectName(w.path))}</span>
                    </SelectItem>
                  ))}
                </SelectGroup>
                {onNewWorktree && (
                  <>
                    <SelectSeparator />
                    <SelectItem value={NEW_WT} className={ROW} data-testid="new-worktree-item">
                      <GitBranchPlusIcon />
                      <span className="truncate">{tr("app.main.newWorktree")}</span>
                    </SelectItem>
                  </>
                )}
              </SelectContent>
            </Select>
          </span>
        )}
        {worktreeJob?.error && (
          <p role="alert" className="w-full text-center text-destructive text-sm" data-testid="worktree-error">
            {tr("app.main.worktreeNotCreated", { message: worktreeJob.error })}
          </p>
        )}
        {engineError && (
          <div role="alert" className="flex w-full flex-col items-center gap-1 text-center text-destructive text-sm" data-testid="engine-error">
            <p>{engineError.message}</p>
            {onOpenOpenCodeSettings && (
              <Button variant="secondary" size="sm" onClick={() => onOpenOpenCodeSettings(engineError.engine)} className="max-md:h-11" data-testid="engine-error-settings">
                {tr("app.main.openOpenCodeSettings")}
              </Button>
            )}
          </div>
        )}
        </div>
      ) : (
        <Button variant="secondary" size="sm" onClick={onOpenProject} data-testid="new-open-project" className="max-md:h-11">
          <FolderPlusIcon />
          {tr("app.main.openProject")}
        </Button>
      )}
      {onOpenPath && (
        <Button variant="ghost" size="sm" onClick={onOpenPath} data-testid="new-open-path" className="max-md:h-11">
          {tr("app.main.openPath")}
        </Button>
      )}
    </div>
  );
}

function EngineIcon({ engine }: { engine: Engine }) {
  const Icon = ENGINE_ICON[engine];
  return <Icon aria-hidden />;
}

const projectEngines = (list: { engine: Engine }[]): Engine[] => (list.length ? list.map((e) => e.engine) : [DEFAULT_ENGINE]);
const autoUnavailable = (models: ModelInfo[], model: string) => tt("app.main.autoUnavailable", { model: models.find((m) => m.value === model)?.displayName ?? model });

/** `draft`: the new-session tab's upload token (upload-owner.ts), claimed by session.create. */
export type StartOptions = { model: string; mode: PermissionMode; effort: Effort; draft?: string; engine?: Engine; /** OpenCode: the agent the session starts as. */ agent?: string };
/** What starts a session: a first prompt, or a bash mode command (`!` in the first prompt box). */
export type FirstMessage = { text: string; images: string[] } | { command: string };
/** The mode a new-session draft starts in: config when the Engine offers it (OpenCode, GH-705), else the settings default when offered, else Ask. */
export const draftStartMode = (modes: PermissionMode[], defaultMode: PermissionMode): PermissionMode => (modes.includes("config") ? "config" : modes.includes(defaultMode) ? defaultMode : modes.includes("default") ? "default" : modes[0]!);
const NEW_SESSION_MODES = PERMISSION_MODES.filter((m) => m !== "bypassPermissions");
/** `model` and `effort` absent: not picked in the tab, the Project's settings or Default apply (draftStart). */
type DraftPick = Omit<StartOptions, "mode" | "model" | "effort"> & { mode?: PermissionMode; model?: string; effort?: Effort };
const NEW_DRAFT: DraftPick = {};

const timelineKey = (item: SignalItem) => (item.kind === "part" ? item.part.id : item.id);

const MemoSessionPane = memo(SessionPane);

/**
 * A mounted session tab: its pane re-renders only when a value prop changes (its view, session, connection), not for the new callbacks of
 * every App render (a tab switch, another session's event). The callbacks it gets are stable and call the latest App closure.
 */
/** The Files panel behind a memo boundary (GH-1131): it stays mounted behind other tabs, so a session event must not render its tree. */
function FilesPanelTab(props: ComponentProps<typeof FilesPanel>) {
  return <MemoFilesPanel {...useStableProps(props)} />;
}

const MemoSessionList = memo(SessionList);
/**
 * The sidebar behind a memo boundary (GH-1131): App renders per session event, the list only when a value it shows changes.
 * `state`, `compactGate`, `titleLoading` and `removing` change identity with their content (App builds them from content-stable maps), so they pass as they are;
 * every other function becomes a stable forwarder to the latest closure.
 */
function SidebarList({ state, compactGate, titleLoading: loading, removing, ...rest }: ComponentProps<typeof SessionList>) {
  // Keyed by the language: the compiled list caches texts from helpers that read the module language, so a language change remounts it.
  const { locale } = useLocale();
  return <MemoSessionList key={locale} {...useStableProps(rest)} state={state} compactGate={compactGate} titleLoading={loading} removing={removing} />;
}

function SessionTab(props: ComponentProps<typeof SessionPane>) {
  return <MemoSessionPane {...useStableProps(props)} />;
}

const ZONE = "[data-aside-popup],[data-docked-session],[data-docked-tab]";
let pointerZone: Element | null = null;
if (typeof window !== "undefined") window.addEventListener("pointerdown", (e) => (pointerZone = (e.target as Element | null)?.closest?.(ZONE) ?? null), true);

export function SessionPane({
  active = true,
  place,
  coordinator,
  scrollKey,
  run,
  onOpenRun = () => {},
  links = NO_LINKS,
  onOpenSession = () => {},
  onStopRun = async () => {},
  onBackgroundShell,
  canMoveInline,
  onAllowDenied,
  onAlwaysAllowDenied,
  onLocalSettingsFile,
  insert,
  onInserted,
  rewindTo,
  onRewindShown,
  revealHit,
  onRevealShown,
  revealBack,
  onBackRevealed,
  revealRun,
  onRunRevealed,
  onBack,
  onDiscussion,
  onDiscussStart,
  onOpenPoint,
  onNotice,
  onLoadOlder,
  loadingOlder,
  session,
  view,
  pending,
  models,
  modelsError,
  onModelsRetry,
  onModelsConnect,
  onModel,
  onMode,
  onAgent,
  onRetryAgents,
  onEffort,
  onUpload,
  onPrompt,
  onQueue,
  onDequeue,
  onSendQueued,
  onBash,
  onSearch,
  onInterrupt,
  onCancelContinue,
  onRewindPreview,
  onRewind,
  onMedia,
  onFileImage,
  onArtifactPreview,
  onArtifactTab,
  onRespond,
  onAnswer,
  connected,
  onGitStatus,
  onDialog,
  onShells,
  onAside,
  onQuickCompact,
  quickCompacting = false,
  aside = false,
  docked = false,
  signalOnly = false,
}: {
  /** Split view: only the active split stops its turn on Esc. */
  active?: boolean;
  scrollKey: number;
  /** Signal only: runs of tool cards fold into one line (GH-159). The browser-wide setting. */
  signalOnly?: boolean;
  /** Subagent run whose subagent view shows; an unknown one shows the session view. */
  run?: string;
  /** Opens a run's subagent view; undefined: the session view. */
  onOpenRun?: (id?: string) => void;
  /** Orchestration links for the agent map: the coordinator and the workers (workers.ts); `onOpenSession` opens or focuses a session's tab. */
  links?: AgentLinks;
  onOpenSession?: (id: string) => void;
  /** Stop agent: stops that subagent run only; rejects with the daemon's error. */
  onStopRun?: (id: string) => Promise<unknown>;
  /** Run in background of a Bash card (GH-440); rejects with the daemon's error. Undefined: no button. */
  onBackgroundShell?: (toolUseId: string) => Promise<unknown>;
  /** The engine can move a running inline task to the background (Claude): its card shows Run in background (GH-1075). */
  canMoveInline?: boolean;
  /** Allow and retry (GH-711) of an auto-mode-denied tool card; absent = no button. */
  onAllowDenied?: (toolUseId: string) => Promise<unknown>;
  onAlwaysAllowDenied?: (toolUseId: string, scope: "session" | "local") => Promise<unknown>;
  onLocalSettingsFile?: () => Promise<string>;
  insert?: string;
  onInserted: () => void;
  /** Opens the rewind panel of this user message (palette Rewind). */
  rewindTo?: string;
  onRewindShown?: () => void;
  /** A content search hit to scroll to once its message is loaded (palette Messages). */
  revealHit?: { hit: SearchHit; query: string };
  onRevealShown?: () => void;
  /** GH-622: a Back mark's part id to scroll to and focus its panel (Open). */
  revealBack?: string;
  onBackRevealed?: () => void;
  /** Background tasks list (GH-1075): the call id of a run whose card the timeline scrolls to (loading older pages if needed) and opens. */
  revealRun?: string;
  onRunRevealed?: () => void;
  /** back.set / back.done / back.brief of this session's marks. */
  onBack?: (m: { type: "back.set" | "back.done" | "back.brief"; sessionId: string; partId: string } & Record<string, unknown>) => Promise<unknown>;
  /** Discussion mode (docs/spec.md "Discussion mode"): undefined where the session cannot fork. `request` sends a discussion.* message for this session. */
  onDiscussion?: (m: Record<string, unknown>) => Promise<unknown>;
  onDiscussStart?: (draft: PointDraft) => void;
  onOpenPoint?: (p: { id: string; sessionId: string; from?: string; title: string }) => void;
  /** A short message in the toast corner. */
  onNotice?: (message: string) => void;
  /** Loads the page before the view's cursor; `until`: back to the turn holding that part or message id. */
  onLoadOlder?: (opts?: { until?: string; user?: boolean }) => void;
  loadingOlder?: boolean;
  session: SessionInfo;
  /** "<project> · <branch>" of a linked worktree session. */
  place?: string;
  coordinator?: boolean;
  view: SessionView;
  /** Optimistic prompts not yet echoed (GH-133). */
  pending?: Pending[];
  models: ModelInfo[];
  /** OpenCode's model list failed to load: the picker footer shows it with Retry; Connect opens Settings › OpenCode. Flat: the pane is memo'd. */
  modelsError?: string;
  onModelsRetry?: () => void;
  onModelsConnect?: () => void;
  onModel: (model: string) => void;
  onMode: (mode: PermissionMode) => void;
  onAgent?: (agent: string) => void;
  onRetryAgents?: () => void;
  onEffort: (effort: Effort) => void;
  /** Stores a non-image attachment in the daemon; resolves to its absolute path. */
  onUpload: (file: File) => Promise<string>;
  /** Rejects when the prompt was not taken; the prompt box then gets the text back. */
  onPrompt: (text: string, images: string[]) => Promise<unknown>;
  /** Queues a message for when the session is idle (Alt+Enter, send menu); rejects when it was not queued. */
  onQueue?: (text: string, images: string[]) => Promise<unknown>;
  /** Removes a queued message and resolves to its text and images (Edit, Delete); rejects with code unknown_item when it was already sent. */
  onDequeue?: (itemId: string) => Promise<{ text: string; images: string[]; bash?: boolean }>;
  /** Send now: steers the queued message into the running turn, or starts a turn when idle. */
  onSendQueued?: (itemId: string) => Promise<unknown>;
  /** Bash mode (`!`): runs a shell command in the session cwd; rejects when it was not run. */
  onBash?: (command: string) => Promise<unknown>;
  onSearch: (query: string) => Promise<string[]>;
  onInterrupt: () => void;
  /** Drops the scheduled continue after a usage limit. */
  onCancelContinue?: () => void;
  onRewindPreview: (userMessageId: string) => Promise<RewindPreview>;
  /** Loads a payload a snapshot or page left out (session.media). */
  onMedia?: MediaLoader;
  /** Loads a file a reply's markdown image names (fs.media; the path picks the side). */
  onFileImage?: (path: string, cwd: string) => Promise<string>;
  /** Asks for the preview URL of an Artifact publish part (artifact.preview). */
  onArtifactPreview?: ArtifactPreviewLoader;
  /** Open in tab of an Artifact card: opens the artifact tab of the part (GH-400). */
  onArtifactTab?: (partId: string) => void;
  onRewind: (userMessageId: string, mode: RewindMode) => Promise<unknown>;
  onRespond: (requestId: string, answer: PermissionAnswer) => void;
  onAnswer: (requestId: string, answers: Record<string, string>, choices?: Record<string, string[]>) => void;
  /** The daemon is reachable; otherwise the send button is disabled. */
  connected: boolean;
  onGitStatus?: () => Promise<GitStatus | null>;
  /** `/mcp`, `/skills`, `/plugins` typed alone, `/resume` with or without text: opens that dialog instead of sending. */
  onDialog?: (dialog: DialogName, arg?: string) => void;
  /** The status bar's shells field: opens the list of this pane's own session (split view: not the active one's). */
  onShells?: () => void;
  /** /btw typed in the prompt box (docs/spec.md "Aside"): opens the Aside; rejects with the reason it did not. */
  onAside?: (question: string) => Promise<unknown>;
  /** /quick-compact typed in the prompt box (docs/spec.md "Quick compact"): opens the new session; rejects with the reason it did not. */
  onQuickCompact?: () => Promise<unknown>;
  /** A quick compact of this session runs in place: the prompt box waits and queues what is sent. */
  quickCompacting?: boolean;
  /** This pane is an Aside popup's: Esc stops its turn only from inside the popup; an owner pane's only from outside. */
  aside?: boolean;
  /** GH-401: shown in a dock (side or bottom panel): Esc answers only from inside that dock. */
  docked?: boolean;
}) {
  const tr = useT();
  const phone = usePhone();
  const current = runOf(view, run);
  const pendingPart = pendingPermission(view);
  const pendingAsk = pendingQuestion(view);
  // In a subagent view only a request from inside that run replaces the notice; the session view shows every one.
  const permission = pendingPart && (!current || inRun(view, pendingPart.toolUseId, current.id)) ? pendingPart : undefined;
  const question = pendingAsk && (!current || inRun(view, pendingAsk.toolUseId, current.id)) ? pendingAsk : undefined;
  const modePicker = <ModePicker mode={view.permissionMode ?? session.permissionMode} modes={modesOf(session.permissionModes, view.model ?? session.model, models, capabilitiesOf(session))} onMode={onMode} shortcut={false} />;
  // Waiting for a permission answer is part of the running turn.
  const turnRunning = view.state === "running" || view.state === "needs_input";
  // Idle while a background subagent of an OpenCode session runs (GH-1014; Claude's idle Stop does not end background work): Stop, Esc and the Stop button end it; the box still takes prompts.
  const backgroundOnly = view.state === "idle" && !!view.working && !view.externalTurn && engineOf(session) === "opencode";
  const sendModeSetting = useSendMode();
  const isClearing = clearing(view, pending) || quickCompacting;
  // A bash mode command runs: Stop and Esc kill it.
  const shellRunning = bashRunning(view);
  // Stop agent of the shown run: pending until the run ends, or the request's error next to the button.
  const [stop, setStop] = useState<{ run: string; error?: string }>();
  const stopRun = (id: string) => {
    setStop({ run: id });
    onStopRun(id).catch((e: Error) => setStop({ run: id, error: e.message }));
  };
  const stopOf = current && stop?.run === current.id ? stop : undefined;
  // Stable for the cards: they do not re-render on every App render.
  const backgroundShellRef = useRef(onBackgroundShell);
  backgroundShellRef.current = onBackgroundShell;
  const backgroundShellStable = useCallback((id: string) => backgroundShellRef.current!(id), []);
  const allowDeniedRef = useRef(onAllowDenied);
  allowDeniedRef.current = onAllowDenied;
  const allowDeniedStable = useCallback((id: string) => allowDeniedRef.current!(id), []);
  const alwaysAllowRef = useRef(onAlwaysAllowDenied);
  alwaysAllowRef.current = onAlwaysAllowDenied;
  const localFileRef = useRef(onLocalSettingsFile);
  localFileRef.current = onLocalSettingsFile;
  const localFileStable = useCallback(() => localFileRef.current!(), []);
  const alwaysAllowStable = useCallback((id: string, scope: "session" | "local") => alwaysAllowRef.current!(id, scope), []);
  // Esc stops the turn, like Claude Code; in a subagent view it stops only that run, like Stop agent. The command picker handles
  // its own Esc first (preventDefault), and an open modal dialog owns Esc.
  const escStops = current ? isRunning(current) && !(stopOf && !stopOf.error) : turnRunning || shellRunning || backgroundOnly;
  const onEscape = useEffectEvent(() => (current ? stopRun(current.id) : onInterrupt()));
  useEffect(() => {
    if (!escStops || !active) return;
    // An Aside popup's pane answers Esc from inside the popup, a docked pane from inside its dock, an owner pane from outside both: one Esc stops one turn.
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || isImeKey(e) || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      // A dock tab button counts as inside its docked session.
      // Focus on the body (a click on timeline text): the last pointer press says where the user is.
      const zone = (e.target === document.body ? pointerZone : (e.target as Element | null)?.closest?.(ZONE))?.closest?.(ZONE);
      if (aside ? zone?.hasAttribute("data-aside-popup") : docked ? (zone?.getAttribute("data-docked-session") ?? zone?.getAttribute("data-docked-tab")) === session.id : !zone) onEscape();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [escStops, active]);
  const [rewinding, setRewinding] = useState<string>();
  /** A rewind request is in flight (the daemon takes no shell command meanwhile). */
  const [rewindRunning, setRewindRunning] = useState(false);
  // Palette Rewind: the timeline scrolls to the message first (it can be outside the rendered window), then its panel opens.
  const [reveal, setReveal] = useState<{ key: string }>();
  useEffect(() => {
    if (!rewindTo) return;
    setReveal({ key: rewindTo });
    setRewinding(rewindTo);
    onRewindShown?.();
  }, [rewindTo]);
  const items = useMemo(() => timeline(view), [view]);
  const baseItems = useMemo<SignalItem[]>(() => (signalOnly ? signalItems(items, (c) => awaitingPermission(view).has(c.toolUseId)) : items), [items, signalOnly, view]);
  // GH-622: a brief turn (tagged prompt) shows as one collapsed row; its own text and tools are folded into it.
  const folded = useMemo(() => foldBriefTurns(baseItems), [baseItems]);
  const shownItems = folded.items;
  // Turn-end replies (Discussion mode): the reply row is wrapped for highlights and the selection button, whatever follows it (the turn's result footer).
  const replies = useMemo(() => turnReplies(shownItems, view.state === "running" || view.state === "needs_input" || !!view.externalTurn), [shownItems, view.state, view.externalTurn]);
  const backMarks = useBack();
  const discussionsAll = useDiscussions();
  const discussion = onDiscussion && onDiscussStart && onOpenPoint ? { request: onDiscussion, onStart: onDiscussStart, onOpenPoint } : undefined;
  // A mark whose reply is gone (rewind, /clear) shows at the end of the timeline once every page is loaded.
  const orphans = view.older ? [] : (backMarks[session.id] ?? []).filter((m) => !view.parts.has(m.partId));
  const triedBack = useRef<string>(undefined);
  const focusPanel = (partId: string, tries = 30) => {
    const el = [...document.querySelectorAll<HTMLElement>("[data-back-panel]")].find((e) => e.dataset.backPanel === partId);
    if (el) {
      // The reply is revealed at the top; on a phone it is taller than the view, so the panel itself is brought to the top (scroll-mt clears the sticky prompt bar).
      el.focus({ preventScroll: true });
      return el.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "auto" });
    }
    if (tries > 0) requestAnimationFrame(() => focusPanel(partId, tries - 1));
  };
  useEffect(() => {
    if (!revealBack) return;
    if (!view.parts.has(revealBack)) {
      // Not loaded: it may be in an older page; load back to it once. Still missing: the panel shows at the end with "no longer in the session".
      if (loadingOlder) return;
      if (view.older && triedBack.current !== revealBack) return (triedBack.current = revealBack), onLoadOlder?.({ until: revealBack.split(":")[0] });
    } else setReveal({ key: revealBack });
    onBackRevealed?.();
    focusPanel(revealBack);
  }, [revealBack, view.parts, loadingOlder]);
  // A run card the Background tasks list asked for: the virtualized timeline scrolls to its item (older pages load first), then the card opens.
  const triedRun = useRef<string>(undefined);
  useEffect(() => {
    if (!revealRun) return;
    if (!view.parts.has(revealRun)) {
      if (loadingOlder) return;
      if (view.older && triedRun.current !== revealRun) return (triedRun.current = revealRun), onLoadOlder?.({ until: revealRun.split(":")[0] });
    } else (setReveal({ key: revealRun }), openRun(revealRun));
    onRunRevealed?.();
  }, [revealRun, view.parts, loadingOlder]);
  // Palette Messages: the session may still be loading; the hit is revealed once its message is in the timeline.
  const triedUntil = useRef<unknown>(undefined);
  useEffect(() => {
    if (!revealHit) return;
    const key = hitKey(items, revealHit.hit, revealHit.query);
    if (!key) {
      // Not loaded: it may be in an older page. Load back to it once; if it is still not there afterwards, give up.
      if (loadingOlder || !view.older) return;
      if (triedUntil.current === revealHit) return onRevealShown?.();
      triedUntil.current = revealHit;
      return onLoadOlder?.({ until: revealHit.hit.messageId });
    }
    setReveal({ key });
    onRevealShown?.();
  }, [revealHit, items, loadingOlder]);
  // Reasoning text stays hidden (OpenCode default); this row shows the turn (or the shown run) is working.
  // GH-133: a sent prompt shows its bubble and the Thinking row before the daemon's own state arrives.
  const shownPending = current ? [] : unechoed(pending, view);
  // GH-683: while OpenCode waits to retry a failed model call, the retry line (why, and when) stands in for Thinking.
  const thinking = ((view.state === "running" && (!current || current.status === "running")) || shownPending.length > 0) &&
    (view.retry && view.state === "running" && !current ? <RetryRow retry={view.retry} className="mt-3" /> : <ThinkingRow className={shownPending.length ? "mt-3" : ""} turn={shownPending.length ? shownPending[shownPending.length - 1]!.key : [...view.order].reverse().find((pid) => view.parts.get(pid)?.type === "user_text")} />);
  const [draft, setDraft] = useState<{ text: string; images: string[] }>();
  // A queued message taken back (Edit) or an error of a chip action: the prompt box shows it once per key.
  const [takeBack, setTakeBack] = useState<{ key: string; text: string; images: string[]; bash?: boolean; error?: string }>();
  const chipAction = (id: string, how: "edit" | "delete" | "send") => {
    const fail = (e: Error) => {
      // Delete and Send now of an item that is gone: nothing to report, nothing to change in the box.
      const gone = (e as RequestError).code === "unknown_item";
      if (gone && how !== "edit") return;
      setTakeBack({ key: pendingKey(), text: "", images: [], error: gone ? tr("app.prompt.alreadySent") : tr(how === "send" ? "app.prompt.sendNowFailed" : how === "edit" ? "app.prompt.editFailed" : "app.prompt.deleteFailed", { message: e.message }) });
    };
    if (how === "send") return void onSendQueued?.(id).catch(fail);
    void onDequeue?.(id).then((r) => how === "edit" && setTakeBack({ key: pendingKey(), text: r.text, images: r.images, bash: r.bash }), fail);
  };
  /** Discussion mode: while one is active on this session a normal message (not a slash command) ends it and is carried in the announce turn. */
  const openD = discussion ? openDiscussion(discussionsAll, session.id) : undefined;
  const endsDiscussion = (text: string) => !!discussion && openD?.state === "active" && !text.trimStart().startsWith("/");
  const carryToDiscussion = (text: string, images: string[]) => discussion!.request({ type: "discussion.end", sessionId: session.id, id: openD!.id, carry: { text, images } }) as Promise<PromptResult | undefined>;
  const prompt = useRef<HTMLTextAreaElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  // Phone: scrolling up through an idle transcript hides the prompt dock for reading space; scrolling down or the end brings it back (GH-166).
  // Never while a turn or shell runs (Stop), a panel waits for an answer, or the dock has focus (typing).
  const card = useRef<HTMLElement | null>(null);
  useEffect(() => void (card.current = dock.current?.parentElement ?? null), []);
  const [dockFocused, setDockFocused] = useState(false);
  const agentCtx = useMemo(() => ({ links, onOpenSession }), [links, onOpenSession]);
  const [artifactOpened] = useState(() => new Set<string>()); // the card previews this session shows (ArtifactOpenedContext)
  const artifactUrls = useMemo(() => new Map(sessionArtifacts(view).flatMap((r) => (r.url && r.previewable ? [[r.url, r.partId] as const] : []))), [view.parts, view.aux]);
  const dockHidden = useHideOnScroll(card, phone, turnRunning || shellRunning || !!permission || !!question || !!current || dockFocused);
  // GH-707: rows dragged from the Files tab onto the timeline or anywhere in the pane go to this pane's prompt box (none: not a drop target).
  const promptable = !permission && !question && !current;
  const [treeDrop, setTreeDrop] = useState<string>();
  const [treeRing, setTreeRing] = useState(false);
  const paneDrag = {
    onDragOver: (e: DragEvent) => {
      if (!promptable || !isEntriesDrag(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setTreeRing(true);
    },
    onDragLeave: (e: DragEvent) => !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) && setTreeRing(false),
    onDrop: (e: DragEvent) => {
      setTreeRing(false);
      if (!promptable || e.defaultPrevented || !isEntriesDrag(e.dataTransfer)) return;
      e.preventDefault();
      const entries = readEntriesDrag(e.dataTransfer);
      if (entries) setTreeDrop(entryMention(entries, session.cwd));
    },
  };

  return (
    <MediaContext value={onMedia}>
    <FileImageContext value={onFileImage}>
    <ArtifactPreviewContext value={onArtifactPreview}>
    <ArtifactConnectedContext value={connected}>
    <ArtifactOpenedContext value={artifactOpened}>
    <ArtifactTabContext value={onArtifactTab}>
    <ArtifactUrlContext value={artifactUrls}>
    <CwdContext value={session.cwd}>
    <OpenRunContext value={onOpenRun}>
    <StopRunContext value={onStopRun}>
    <BackgroundShellContext value={onBackgroundShell && backgroundShellStable}>
    <InlineMoveContext value={!!canMoveInline}>
    <SessionEngineContext value={engineOf(session)}>
    <AllowDeniedContext value={onAllowDenied && allowDeniedStable}>
    <AlwaysAllowDeniedContext value={onAlwaysAllowDenied && alwaysAllowStable}>
    <LocalSettingsFileContext value={onLocalSettingsFile && localFileStable}>
    <AgentLinksContext value={agentCtx}>
      <div className="contents" {...paneDrag}>
      {current ? (
        <SubagentBar view={view} run={current} onOpen={onOpenRun} />
      ) : (
      phone ? null : (
      // From sm up: where the session is (project, side, cwd). Below sm the tab switcher says it, so the reading space starts at the top (GH-165).
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4" data-testid="session-header" data-part="session-header">
        <ProjectAvatar cwd={session.cwd} />
        <span className="min-w-0 truncate font-medium" title={session.cwd} data-testid="session-project">
          {place ?? projectName(session.cwd)}
        </span>
        <SideBadge cwd={session.cwd} />
        <EngineTag engine={session.engine} />
        <span className="min-w-0 truncate text-muted-foreground" title={session.cwd}>
          {session.cwd}
        </span>
        {/* Idle, running and needs input show in the tab and the send button. Only error and closed have no other place. */}
        {(shownState(view) === "error" || shownState(view) === "closed") && (
          <span className="rounded bg-muted px-2 py-0.5 text-xs" data-testid="session-state">
            {shownState(view)}
          </span>
        )}
      </header>
      )
      )}
      {current ? (
        <Conversation key={`${scrollKey}:${current.id}`} className="flex-1">
          <ConversationContent className="timeline mx-auto w-full max-w-[800px] 2xl:max-w-[1000px]">
            <Timeline view={view} parentId={current.id} />
            {thinking}
          </ConversationContent>
          <ConversationScrollButton />
        </Conversation>
      ) : (
        <VirtualTimeline
          key={scrollKey}
          items={shownItems}
          itemKey={timelineKey}
          reveal={reveal}
          sticky={(item) => {
            if (item.kind !== "part" || item.part.type !== "user_text" || foldedTag(item.part.text) || (coordinator && noticeMarker(item.part.text))) return;
            const { text } = splitUploads(summarizePasted(item.part.text));
            const n = item.part.images.length;
            const label = text || `${n} image${n === 1 ? "" : "s"}`;
            return { label, content: n && text ? `${text} (${n} image${n === 1 ? "" : "s"})` : label };
          }}
          onJump={() => {
            if (window.matchMedia?.("(pointer: coarse)").matches) return;
            // A permission or question panel replaces the prompt box: its first option or action is the target (a question's Dismiss stops the turn, so it is never first).
            (prompt.current ?? dock.current?.querySelector<HTMLElement>("form input[type=radio], form input[type=checkbox], form button"))?.focus();
          }}
          footer={
            (shownPending.length > 0 || thinking || orphans.length > 0) && (
              <>
                {orphans.map((m) => (
                  <BackPanel key={m.partId} sessionId={session.id} mark={m} gone stale={0} held={view.queue?.held} request={(m2) => onBack!(m2)} onNotice={onNotice} />
                ))}
                {shownPending.map((p, i) => (
                  <PendingMessage key={p.key} p={p} view={view} index={shownItems.length + i} />
                ))}
                {thinking}
              </>
            )
          }
          onReachTop={view.older && onLoadOlder ? (user) => onLoadOlder({ user }) : undefined}
          loadingOlder={loadingOlder}
          renderItem={(item, index) => {
            // A finished turn (not running; the next top-level item is a prompt, or it is the last) ends with Copy response, with or without a usage footer: a restored transcript has none.
            const next = shownItems[index + 1];
            const copyText = (next ? next.kind === "part" && (next.part.type === "user_text" || next.part.type === "bash") : !turnRunning && !view.externalTurn) ? turnText(shownItems, index) : "";
            const row = (
            item.kind === "fold" ? (
              <FoldRow id={item.id} calls={item.calls}>
                <Timeline view={view} items={item.items} />
              </FoldRow>
            ) : item.kind === "context" ? (
              <ContextGroup calls={item.calls} result={(c) => resultOf(view, c)} awaiting={(c) => awaitingPermission(view).has(c.toolUseId)} />
            ) : item.part.type === "user_text" && coordinator && noticeMarker(item.part.text) ? (
              <div className={`flex ${index ? "mt-3" : ""}`} data-testid="orchestration-notice">
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-secondary px-2 py-0.5 text-muted-foreground text-xs">
                  <UsersIcon className="size-3.5 shrink-0" aria-hidden />
                  <span className="sr-only">{tr("app.prompt.orchestration")} </span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{item.part.text.slice(noticeMarker(item.part.text)!.length).trim()}</span>
                </span>
              </div>
            ) : item.part.type === "user_text" && quickCompactOf(item.part.text) ? (
              <QuickCompactCard text={item.part.text} />
            ) : item.part.type === "user_text" && foldedTag(item.part.text) ? (
              foldedTag(item.part.text) === "outcome" ? (
                <OutcomeRow answer={folded.answers.get(item.part.id)} />
              ) : foldedTag(item.part.text) === "discussion" ? (
                <>
                  <DiscussionRow text={item.part.text} />
                  {/* The message the user typed with it is a normal bubble; the agent's reply below stays in the timeline. */}
                  {carriedOf(item.part.text) && <UserMessage part={{ ...item.part, id: `${item.part.id}:carry`, text: carriedOf(item.part.text)!, images: [] }} view={view} index={index + 1} actions={null} />}
                </>
              ) : (
                <BriefRow answer={folded.answers.get(item.part.id)} />
              )
            ) : item.part.type === "user_text" ? (
              <UserMessage
                part={pointTag(item.part.text) ? { ...item.part, text: questionOf(item.part.text) } : item.part}
                view={view}
                index={index}
                actions={
                  <>
                    <CopyAction text={stripPasted(item.part.text)} />
                    <QuoteAction text={splitUploads(stripPasted(item.part.text)).text} />
                    {/* No tooltip prop: its trigger renders a button around this button. */}
                    {capabilitiesOf(session).rewind ? (
                      <MessageAction
                        className="pointer-coarse:size-11"
                        title={tr("app.prompt.rewind")}
                        label={tr("app.prompt.rewindLabel")}
                        disabled={turnRunning}
                        onClick={() => setRewinding(rewinding === item.part.id ? undefined : item.part.id)}
                      >
                        <RotateCcwIcon />
                      </MessageAction>
                    ) : (
                      <UnsupportedAction label={tr("app.prompt.rewindLabel")} reason={tr("engine.unsupported")}>
                        <RotateCcwIcon />
                      </UnsupportedAction>
                    )}
                  </>
                }
              >
                {/* Closed while a turn runs: the daemon rejects a rewind until the session is idle. */}
                {rewinding === item.part.id && !turnRunning && (
                  <RewindPanel
                    cwd={session.cwd}
                    preview={() => onRewindPreview(item.part.id)}
                    rewind={async (mode) => {
                      const prompt = item.part as Extract<Part, { type: "user_text" }>;
                      // Images a snapshot or page left out load before the rewind (it drops the prompt from the daemon). One that fails to load
                      // stops the rewind with a notice in the panel: the image would be lost for good.
                      const images = mode === "code" ? [] : await restoreImages(prompt.images, prompt.id, onMedia);
                      setRewindRunning(true);
                      try {
                        await onRewind(prompt.id, mode);
                      } finally {
                        setRewindRunning(false);
                      }
                      setRewinding(undefined);
                      // Conversation modes: the original prompt goes back into the prompt box.
                      if (mode !== "code") setDraft({ text: prompt.text, images });
                    }}
                    onCancel={() => setRewinding(undefined)}
                  />
                )}
              </UserMessage>
            ) : (
              <PartView part={item.part} view={view} />
            )
            );
            const part = item.kind === "part" ? item.part : undefined;
            const mark = part?.type === "assistant_text" ? markOf(backMarks, session.id, part.id) : undefined;
            const discussed = part?.type === "assistant_text" && discussion ? discussionsOfPart(discussionsAll, session.id, part.id) : [];
            // A turn-end reply of a session that can fork carries its Points' highlights and takes a selection as a Point (`data-discuss-part`).
            const replyD = part?.type === "assistant_text" && discussion ? replies.get(part.id) : undefined;
            const anchored =
              replyD && discussion ? (
                <PointAnchor ownerId={session.id} partId={replyD.partId} title={replyD.title} discussions={discussed} request={(m) => discussion.request({ ...m, sessionId: session.id })} onOpenPoint={(p) => discussion.onOpenPoint(p)} onNotice={onNotice}>
                  {row}
                </PointAnchor>
              ) : (
                row
              );
            const withBack = mark ? (
              <>
                {anchored}
                <BackPanel
                  sessionId={session.id}
                  mark={mark}
                  stale={staleTurns(view.order.map((id) => view.parts.get(id)!), mark.partId)}
                  held={view.queue?.held}
                  request={(m) => onBack!(m)}
                  onNotice={onNotice}
                  onRemoved={() => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-back-button="${CSS.escape(mark.partId)}"]`)?.focus())}
                />
              </>
            ) : (
              anchored
            );
            const shownRow = discussed.length ? (
              <>
                {withBack}
                {discussed.map((d) => (
                  <DiscussionPanel
                    key={d.id}
                    discussion={d}
                    request={(m) => discussion!.request({ ...m, sessionId: session.id })}
                    onOpenPoint={(p) => discussion!.onOpenPoint(p)}
                    onNotice={onNotice}
                  />
                ))}
              </>
            ) : (
              withBack
            );
            const reply = copyText && onBack ? markFields(shownItems, index) : undefined;
            return copyText ? (
              <>
                {shownRow}
                <MessageActions className="mt-1">
                  <CopyAction text={copyText} label={tr("app.prompt.copyResponse")} className="max-md:size-11" />
                  {reply && (
                    <BackButton
                      partId={reply.partId}
                      marked={!!markOf(backMarks, session.id, reply.partId)}
                      onMark={() => void onBack!({ type: "back.set", sessionId: session.id, ...reply }).catch((e: Error) => onNotice?.(tr("app.back.markFailed", { reason: e.message })))}
                      onGo={() => {
                        const el = [...document.querySelectorAll<HTMLElement>("[data-back-panel]")].find((e) => e.dataset.backPanel === reply.partId);
                        el?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
                        el?.focus({ preventScroll: true });
                      }}
                    />
                  )}
                  {reply && discussion && (
                    <DiscussButton
                      partId={reply.partId}
                      points={openDiscussion(discussionsAll, session.id)?.partId === reply.partId ? openDiscussion(discussionsAll, session.id)!.points.length : 0}
                      onStart={() => discussion.onStart({ partId: reply.partId, title: reply.title, reply: copyText.slice(0, 4000) })}
                      onGo={() => {
                        const el = [...document.querySelectorAll<HTMLElement>("[data-discussion-panel]")].find((e) => e.dataset.discussionPanel === reply.partId);
                        el?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
                        el?.focus({ preventScroll: true });
                      }}
                    />
                  )}
                </MessageActions>
              </>
            ) : (
              shownRow
            );
          }}
        />
      )}
      <div
        ref={dock}
        className={`relative mx-auto flex w-full max-w-3xl flex-col gap-2 p-4 max-sm:px-2 max-sm:py-2 ${dockHidden ? "hidden" : ""}`}
        data-hidden={dockHidden || undefined}
        onFocus={() => setDockFocused(true)}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setDockFocused(false)}
      >
        {!current && (
          <QueueChips
            items={view.queue?.items ?? []}
            held={view.queue?.held}
            bashWait={
              view.externalTurn || view.working
                ? tr("app.prompt.bashWaitCli")
                : rewindRunning
                  ? tr("app.prompt.bashWaitRewind")
                  : shellRunning
                    ? tr("app.prompt.bashWaitShell")
                  : turnRunning || isClearing
                    ? tr("app.prompt.bashWaitTurn")
                    : undefined
            }
            onSendNow={(id) => chipAction(id, "send")}
            onEdit={(id) => chipAction(id, "edit")}
            onDelete={(id) => chipAction(id, "delete")}
            onEmpty={() => prompt.current?.focus()}
          />
        )}
        {/* Discussion mode: every Discussion that is active, waiting for its send or holding a typed message; above the panels so a pending permission card does not hide End and Cancel. */}
        {discussion && (
          <DiscussionBanners
            discussions={bannerDiscussions(discussionsAll, session.id)}
            queue={view.queue?.items}
            request={(m) => discussion.request({ ...m, sessionId: session.id })}
            onNotice={onNotice}
            onCancelQueued={(id) => chipAction(id, "edit")}
            onTakeBack={(text) => setTakeBack({ key: pendingKey(), text, images: [] })}
          />
        )}
        {(permission || (question && !question.detached)) && onAside && !aside && <AsideAsk onAside={onAside} insert={insert} onInserted={onInserted} />}
        {/* A coordinator's detached question (GH-851) holds no turn: the prompt box stays under its card, so /clear and other prompts still go (GH-1077). */}
        {!permission && question?.detached && (
          <QuestionPanel key={question.id} part={question} onAnswer={(a, c) => onAnswer(question.requestId, a, c)} onDismiss={() => onAnswer(question.requestId, {}, {})} mode={modePicker} />
        )}
        {permission ? (
          <PermissionPanel key={permission.id} part={permission} onRespond={(a) => onRespond(permission.requestId, a)} mode={modePicker} onStop={onInterrupt} />
        ) : question && !question.detached ? (
          <QuestionPanel key={question.id} part={question} onAnswer={(a, c) => onAnswer(question.requestId, a, c)} onDismiss={onInterrupt} mode={modePicker} />
        ) : current ? (
          <NotPromptable view={view} run={current} onOpen={onOpenRun} onStop={stopRun} stopping={!!stopOf && !stopOf.error} error={stopOf?.error} />
        ) : (
          <>
            {view.continueAt !== undefined && <ContinueDock at={view.continueAt} onCancel={() => onCancelContinue?.()} />}
            <AddonBands sessionId={session.id} session={view} />
            <PromptBox
              draftKey={session.id}
              pasteTag={pasteTagId(session.id)}
              cwd={session.cwd}
              commands={view.commands}
              onDialog={onDialog}
              onAside={onAside}
              onQuickCompact={onQuickCompact}
              models={models}
              modelFooter={modelsError !== undefined || onModelsConnect ? { error: modelsError, onRetry: () => onModelsRetry?.(), onConnect: () => onModelsConnect?.() } : undefined}
              model={view.model ?? session.model}
              onModel={onModel}
              effort={view.effort ?? session.effort}
              onEffort={onEffort}
              mode={view.permissionMode ?? session.permissionMode}
              modes={modesOf(session.permissionModes, view.model ?? session.model, models, capabilitiesOf(session))}
              caps={capabilitiesOf(session)}
              onMode={onMode}
              agent={view.agent ?? session.agent}
              agentList={view.agents}
              subagents={view.subagents}
              onAgent={onAgent}
              agentsFailed={view.agentsFailed}
              onRetryAgents={onRetryAgents}
              onUpload={onUpload}
              // /undo (OpenCode): the reply carries the undone prompt; it goes back into the box as the rewind panel's does.
              onPrompt={(text, images) =>
                (endsDiscussion(text) ? carryToDiscussion(text, images) : onPrompt(text, images)).then((r) => {
                  const draft = (r as PromptResult | undefined)?.draft;
                  if (draft) setDraft(draft);
                  return r;
                })
              }
              onQueue={onQueue && ((text, images) => (endsDiscussion(text) ? carryToDiscussion(text, images).then(() => undefined) : onQueue(text, images)))}
              takeBack={takeBack}
              onTaken={() => (setTakeBack(undefined), setDraft(undefined))}
              onBash={capabilitiesOf(session).shell ? onBash : undefined}
              onSearch={onSearch}
              insert={treeDrop ?? insert}
              onInserted={() => (treeDrop !== undefined ? setTreeDrop(undefined) : onInserted())}
              treeRing={treeRing}
              draft={draft}
              state={connected ? (turnRunning ? (view.state as "running" | "needs_input") : shellRunning || backgroundOnly ? "running" : "idle") : "disconnected"}
              onInterrupt={onInterrupt}
              usage={view.contextUsage}
              stats={totals(view)}
              todos={showTodoDock(view.state, view.todos, false) ? view.todos : undefined}
              blocked={view.externalTurn ? tr("app.prompt.blockedCli") : quickCompacting ? tr("app.prompt.blockedCompacting") : isClearing ? tr("app.prompt.blockedClearing") : undefined}
              queueing={!view.externalTurn && isClearing}
              blockedIcon={!view.externalTurn && isClearing ? <LoaderCircleIcon aria-hidden className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" /> : undefined}
              agents={<AgentsButton view={view} onOpen={onOpenRun} />}
              label={tr("app.prompt.label")}
              inputRef={prompt}
              placeholder={phone ? (turnRunning ? tr("app.prompt.working", { engine: ENGINE_NAME[engineOf(session)] }) : tr("app.prompt.ask", { engine: ENGINE_NAME[engineOf(session)] })) : turnRunning ? (onQueue ? tr(sendModeSetting === "queue" || capabilitiesOf(session).steering === false ? "app.prompt.workingQueue" : "app.prompt.workingSteerQueue", { engine: ENGINE_NAME[engineOf(session)] }) : tr("app.prompt.workingSteer", { engine: ENGINE_NAME[engineOf(session)] })) : tr("app.prompt.askFull", { engine: ENGINE_NAME[engineOf(session)] })}
            />
          </>
        )}
        <StatusBar view={view} git={onGitStatus} onShells={onShells} sessionId={session.id} />
      </div>
      </div>
    </AgentLinksContext>
    </LocalSettingsFileContext>
    </AlwaysAllowDeniedContext>
    </AllowDeniedContext>
    </SessionEngineContext>
    </InlineMoveContext>
    </BackgroundShellContext>
    </StopRunContext>
    </OpenRunContext>
    </CwdContext>
    </ArtifactUrlContext>
    </ArtifactTabContext>
    </ArtifactOpenedContext>
    </ArtifactConnectedContext>
    </ArtifactPreviewContext>
    </FileImageContext>
    </MediaContext>
  );
}

function fitHeight(el: HTMLTextAreaElement) {
  const parent = el.parentElement!;
  parent.style.minHeight = `${parent.offsetHeight}px`;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
  parent.style.minHeight = "";
}

/** The prompt box: text with / commands and @ mentions, images, attach and the toolbar. Session view and new-session tab. */
function PromptBox({
  cwd,
  commands,
  models,
  modelFooter,
  model,
  onModel,
  effort,
  onEffort,
  mode,
  modes,
  caps,
  onMode,
  agent,
  agentList,
  subagents,
  onAgent,
  agentsFailed,
  onRetryAgents,
  onUpload,
  onPrompt,
  onQueue,
  takeBack,
  onTaken,
  onBash,
  onSearch,
  insert,
  onInserted,
  treeRing,
  draft,
  draftKey,
  pasteTag,
  state = "idle",
  onInterrupt,
  usage,
  stats,
  todos,
  agents,
  label,
  placeholder,
  autoFocus,
  disabled,
  blocked,
  blockedIcon,
  queueing,
  inputRef,
  onDialog,
  onAside,
  onQuickCompact,
}: {
  /** Changing it clears the send error. */
  cwd?: string;
  commands: SlashCommand[];
  /** Given: the dialog commands (`/mcp`, `/skills`, `/plugins`, `/resume`) are in the picker and open their dialog instead of being sent. */
  onDialog?: (dialog: DialogName, arg?: string) => void;
  /** /btw typed in the prompt box (docs/spec.md "Aside"): opens the Aside; rejects with the reason it did not. */
  onAside?: (question: string) => Promise<unknown>;
  onQuickCompact?: () => Promise<unknown>;
  models: ModelInfo[];
  model: string;
  onModel: (model: string) => void;
  effort: Effort;
  onEffort: (effort: Effort) => void;
  mode: PermissionMode;
  modes: PermissionMode[];
  /** The session's Engine flags; none (new-session draft) = all. */
  caps?: EngineCapabilities;
  /** The model picker's footer (OpenCode). */
  modelFooter?: ModelFooterProps;
  onMode: (mode: PermissionMode) => void;
  /** Engines with agents (OpenCode): the agent, the primary agents, the choice; Shift+Tab cycles them instead of the permission mode. */
  agent?: string;
  agentList?: AgentInfo[];
  /** OpenCode subagents the `@` picker lists above files. */
  subagents?: AgentInfo[];
  onAgent?: (agent: string) => void;
  agentsFailed?: boolean;
  onRetryAgents?: () => void;
  /** Stores a non-image attachment in the daemon; resolves to its absolute path. */
  onUpload: (file: File) => Promise<string>;
  /** Rejects when the prompt was not taken; the prompt box then gets the text back. */
  onPrompt: (text: string, images: string[]) => Promise<unknown>;
  /** Given (session view): Alt+Enter and the send menu queue the message instead of steering; rejects when it was not queued. */
  onQueue?: (text: string, images: string[]) => Promise<unknown>;
  /** A queued message taken back: its text goes before the typed text, its images in front; `error` only shows. Handled once per `key`. */
  takeBack?: { key: string; text: string; images: string[]; bash?: boolean; error?: string };
  /** `takeBack` or `draft` was applied: the owner drops it, so a hidden tab shown again (its effects re-run) or a remount does not apply it again. */
  onTaken?: () => void;
  /** Given: `!` at the start of the box enters bash mode, Enter runs the command; rejects when it was not run. Not on the new-session tab. */
  onBash?: (command: string) => Promise<unknown>;
  onSearch: (query: string) => Promise<string[]>;
  insert?: string;
  onInserted?: () => void;
  /** GH-707: rows of the Files tab are being dragged over the pane around this box. */
  treeRing?: boolean;
  /** Replaces the text and images (rewind puts the original prompt back). */
  draft?: { text: string; images: string[] };
  /** Keeps the unsent text across a reload (drafts.ts); a `draft` above wins. */
  draftKey?: string;
  /** Id of the pasted_content blocks sent from this box (4 hex of sha256(session id), like the CLI); none = random per send. */
  pasteTag?: string;
  /** What the send button shows; default idle. */
  state?: SendState;
  onInterrupt?: () => void;
  /** Context window meter; none = hidden. */
  usage?: ContextUsage;
  stats?: Totals;
  /** Todo dock above the box; none = hidden. */
  todos?: TodoItem[];
  /** Agents button in the toolbar (session view). */
  agents?: ReactNode;
  label: string;
  placeholder: string;
  autoFocus?: boolean;
  disabled?: boolean;
  /** Why nothing is sent now (a terminal CLI turn runs): shown above the box; the text stays and Send is off. */
  blocked?: string;
  /** Icon of the blocked dock; default the terminal icon. */
  blockedIcon?: React.ReactNode;
  /** The block is a wait the app queues sends through (a /clear running): Enter sends the prompt, the app holds it. */
  queueing?: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const tr = useT();
  const phone = usePhone();
  // The stored draft holds each pasted text as a pasted_content block (GH-441); the box shows it as a token with a chip.
  const [initialText] = useState(() => (draftKey ? loadDraft(draftKey) : ""));
  const [initialPaste] = useState(() => collapsePasted(initialText));
  const [text, setText] = useState(initialPaste.text);
  const [pastes, setPastes] = useState<Pastes>(initialPaste.pastes);
  const latest = useRef({ text, pastes });
  latest.current = { text, pastes };
  const [images, setImages] = useState<string[]>(() => (draftKey ? loadDraftImages(draftKey) : []));
  // GH-503: kept in memory per draft key, so docking (a remount) keeps the attachments.
  // A new key (the /clear handover) moves the images: the old key is dropped, like useDraft does for the text.
  const imagesKey = useRef(draftKey);
  useEffect(() => {
    if (imagesKey.current && imagesKey.current !== draftKey) saveDraftImages(imagesKey.current, []);
    imagesKey.current = draftKey;
    if (draftKey) saveDraftImages(draftKey, images);
  }, [draftKey, images]);
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [caret, setCaret] = useState(0);
  const [found, setFound] = useState<{ query: string; paths: string[] }>();
  const [sendError, setSendError] = useState<string>();
  // The text of the last attach error: only that one is stale when the next attach starts.
  const attachError = useRef<string | undefined>(undefined);
  // Bash mode: the text is a shell command, the box looks like OpenCode's shell mode.
  const [bash, setBash] = useState(false);
  const stored = useMemo(() => expandPastes(text, prunePastes(text, pastes), "0000"), [text, pastes]);
  const dropDraft = useDraft(draftKey, stored, bash, initialText);
  // GH-505: the Focus chip saves a draft for a box that exists already; the chip flushed the typed text first, so the stored draft contains it.
  // A box in a hidden Activity has no listener (its effects are off), so it also reads the draft when its effects come back.
  const storedNow = useRef(stored);
  storedNow.current = stored;
  const seenDraft = useRef<string | undefined>(undefined);
  const syncedKey = useRef<string | undefined>(undefined); // set by the first effect run: a mounting box already has its text (initialText), and sending cleared the stored draft
  useEffect(() => {
    if (!draftKey) return;
    const sync = () => {
      const d = loadDraft(draftKey);
      if (d === storedNow.current) return;
      const p = collapsePasted(d);
      setText(p.text);
      setPastes(p.pastes);
    };
    // A key change is the /clear handover (the box text moves with the key): never reload then. Same key as the last run = the pane shown again.
    // Only a draft written while the effects were off counts: a box shown again keeps its own text when the stored draft is as it was left (a send clears it).
    if (syncedKey.current === draftKey && loadDraft(draftKey) !== seenDraft.current) sync();
    syncedKey.current = draftKey;
    const off = onDraftWritten(draftKey, sync);
    return () => {
      off();
      seenDraft.current = loadDraft(draftKey);
    };
  }, [draftKey]);
  // Pastes stay while the box lives: a token that is cut, pasted back or undone must still find its text. Only a draft save and a send leave out the ones without a token; a send clears all.
  // The prompt box covers the dock's bottom 36px (OpenCode prompt lift), only when it directly follows the dock.
  const lift = !!todos && !blocked && !sendError && !images.length;
  const input = useRef<HTMLTextAreaElement>(null);
  // An input method is composing (Telex, Gboard...): its keys and its text are not ours to act on until compositionend.
  const composing = useRef(false);
  const token = dismissed || bash ? undefined : activeCommand(text, caret);
  // Addon commands (GH-516): rows `<addon>:<cmd>` after the session's commands; run by the web app, never sent. Not in the new-session box (no session to run them in).
  const addonsList = use(AddonsContext).addons;
  const runAddon = use(AddonCommandContext);
  const sessionKey = draftKey && draftKey !== NEW_TAB_DRAFT ? draftKey : undefined;
  const addonRows = useMemo(() => (sessionKey ? commandRows(enabledAddons(addonsList), commands) : []), [addonsList, commands, sessionKey]);
  const listed = addonRows.length ? [...commands, ...addonRows] : commands;
  // Dialog commands are actions, not text: only when the slash is the whole prompt.
  const matches = token && matchCommands((onDialog || onAside || onQuickCompact) && token.lead ? withDialogCommands(listed) : listed, text, caret);
  const mention = dismissed || bash || matches ? undefined : activeMention(text, caret);
  // Only results for the query being typed, so Enter never picks a stale path.
  const paths = mention && found?.query === mention.query ? found.paths : [];
  const agentRows = useMemo(() => (mention && subagents?.length ? matchAgents(subagents, mention.query) : []), [mention?.query, subagents]);
  const pickerOpen = !!matches?.length || agentRows.length > 0 || paths.length > 0;
  const rows = matches?.length ? matches.length : agentRows.length + paths.length;
  useEffect(() => {
    if (mention === undefined) return;
    let current = true;
    onSearch(mention.query)
      .then((p) => current && setFound({ query: mention.query, paths: p }))
      .catch(() => current && setFound({ query: mention.query, paths: [] }));
    return () => void (current = false);
    // Again on reconnect: a search while offline rejects at once.
  }, [mention?.query, state === "disconnected"]);
  // Where the caret goes after the app itself replaced the text (an inserted mention, a restored prompt): a controlled textarea
  // moves it to the end. Only then: after the user's own typing or selecting the browser's selection is right, and collapsing
  // it breaks Ctrl+A and input methods that select a letter to replace it (EVKey, Unikey).
  const placeCaret = useRef<number>(undefined);
  // Never while an IME composes: moving the selection then makes it commit or restart (Gboard); it is placed after compositionend.
  useLayoutEffect(() => {
    const el = input.current;
    const c = placeCaret.current;
    if (!el || c === undefined || composing.current) return;
    placeCaret.current = undefined;
    if (el.selectionStart !== c || el.selectionEnd !== c) el.setSelectionRange(c, c);
  }, [text, caret]);
  // Fallback where CSS field-sizing is missing: measure with the parent's height held, so the timeline above is not
  // resized (and its scroll position clamped) by the temporary collapse; again when the width changes (re-wrap).
  const native = globalThis.CSS?.supports?.("field-sizing", "content");
  useLayoutEffect(() => void (!native && input.current && fitHeight(input.current)), [text, bash]);
  useEffect(() => {
    const el = input.current;
    if (!el || native) return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => el.clientWidth !== width && ((width = el.clientWidth), fitHeight(el)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  /** The user's own edit: the browser already put the caret where it belongs. */
  const typed = (t: string, c: number) => {
    setText(t);
    setCaret(c);
    setSelected(0);
    setDismissed(false);
  };
  /** The app's edit: the caret is moved to `c` once the text renders. */
  const edit = (t: string, c = t.length) => {
    placeCaret.current = c;
    typed(t, c);
  };
  /** A prompt that was not sent goes back in front of anything typed since, the caret after it. */
  const restore = (given: string) => {
    // A prompt with pasted_content blocks comes back as tokens and chips, numbered after those already in the box.
    const back = collapsePasted(given, nextPasteId(latest.current.text, latest.current.pastes));
    const t = back.text;
    if (Object.keys(back.pastes).length) setPastes((p) => ({ ...p, ...back.pastes }));
    setText((cur) => (cur ? `${t}\n${cur}` : t));
    placeCaret.current = t.length;
    setCaret(t.length);
  };
  /** Text from outside the box (Add to prompt, a tree drag): at the caret; a command first, a block as a paragraph. */
  const [treeOver, setTreeOver] = useState(false);
  const applyInsert = (s: string) => {
    // A quote (GH-56) is prompt text, never part of a shell command.
    // A diff block from the Changes tab (GH-611) or terminal output (GH-710) is a paragraph too.
    const block = isBlockInsert(s);
    if (block) setBash(false);
    const r = block ? appendQuote(text, s) : s.startsWith("/") ? insertCommand(text, s) : insertAtCaret(text, caret, s);
    edit(r.text, r.caret);
    input.current?.focus();
  };
  useEffect(() => {
    if (!insert) return;
    applyInsert(insert);
    onInserted?.();
  }, [insert]);
  useEffect(() => {
    if (!takeBack) return;
    if (takeBack.error) return setSendError(takeBack.error);
    // Only an item that was really returned (text or images) goes back into the box.
    if (!takeBack.text && !takeBack.images.length) return;
    if (takeBack.bash) {
      // A bash item: an empty box becomes bash mode; typed prose never runs as a shell command.
      if (!text && !images.length) {
        setBash(true);
        restore(takeBack.text);
      } else restore(bash ? takeBack.text : `!${takeBack.text}`);
      input.current?.focus();
      return;
    }
    restore(takeBack.text);
    setImages((cur) => [...takeBack.images, ...cur]);
    input.current?.focus();
  }, [takeBack?.key]);
  useEffect(() => void (takeBack && onTaken?.()), [takeBack?.key]);
  useEffect(() => {
    if (!draft) return;
    const back = collapsePasted(draft.text);
    setPastes(back.pastes);
    edit(back.text);
    setImages(draft.images);
    onTaken?.();
  }, [draft]);
  // Another project: an error about the last one does not apply.
  // Only on a change: a hidden Activity (the new-session card during its first send, GH-133) re-runs its effects when it shows again, and that would clear the error of the failed send.
  const errorCwd = useRef(cwd);
  useEffect(() => {
    if (errorCwd.current === cwd) return;
    errorCwd.current = cwd;
    setSendError(undefined);
  }, [cwd]);
  // While a turn runs and queueing is available, Enter and the send button follow the Sending setting and Alt+Enter does the other one.
  // An Engine without steering: a message sent while a turn runs can only queue.
  const noSteer = caps?.steering === false;
  const sendSetting = useSendMode();
  const sendMode = noSteer ? "queue" : sendSetting;
  const running = state === "running" || state === "needs_input";
  const enterHow: "send" | "queue" = running && onQueue && sendMode === "queue" ? "queue" : "send";
  const altHow: "send" | "queue" = running && onQueue && sendMode === "queue" && !noSteer ? "send" : "queue";
  const send = (given = text, how: "send" | "queue" = enterHow) => {
    // Each pasted text goes as the CLI's pasted_content block at its token (GH-441); the bash and dialog paths never hold one.
    const t = bash ? given : expandPastes(given, pastes, pasteTag ?? pasteTagId());
    if (bash) {
      const command = t.trim();
      if (!command || (blocked && !onQueue)) return;
      setSendError(undefined);
      onBash!(command).catch((e: Error) => {
        restore(t);
        setBash(true);
        if (!(e as ShownError).shown) setSendError(tr("app.prompt.commandNotRun", { message: e.message }));
      });
      edit("");
      setBash(false);
      return;
    }
    if (!t.trim() && !images.length) return;
    // /btw works while the turn runs: before `blocked` and the queue. Images stay in the box (the Aside takes text only).
    // shortcut: /btw sends text only; pass images if asked.
    const aside = onAside && asideOf(t);
    if (aside !== undefined && onAside) {
      if (!aside) return setSendError(tr("app.prompt.asideNeedsQuestion"));
      setSendError(undefined);
      onAside(aside).catch((e: Error) => setSendError(tr("app.prompt.asideNotOpened", { message: e.message })));
      return setPastes({}), edit("");
    }
    if (onQuickCompact && isQuickCompact(t)) {
      setSendError(undefined);
      onQuickCompact().catch((e: Error) => setSendError(tr("app.prompt.quickCompactFailed", { message: e.message })));
      return setPastes({}), edit("");
    }
    const dialog = onDialog && dialogOf(t, commands);
    if (dialog && (!images.length || dialog === "resume")) {
      const arg = dialogArg(t);
      return arg ? onDialog(dialog, arg) : onDialog(dialog), setPastes({}), edit("");
    }
    const addonCmd = sessionKey && addonCommandOf(t, addonRows);
    if (addonCmd && sessionKey) return runAddon(sessionKey, addonCmd), setPastes({}), edit("");
    if (how === "queue" && onQueue) {
      // The queue waits for the idle session, also behind a terminal CLI turn or a running /clear.
      const sent = images;
      setSendError(undefined);
      onQueue(t, sent).catch((e: Error) => {
        restore(t);
        setImages((cur) => [...sent, ...cur]);
        setSendError(tr("app.prompt.notQueued", { message: e.message }));
      });
      dropDraft();
      edit("");
      setPastes({});
      setImages([]);
      return;
    }
    if (blocked && !queueing) return;
    const sent = images;
    setSendError(undefined);
    launchFlight(t, input.current?.getBoundingClientRect());
    onPrompt(t, sent).catch((e: Error) => {
      cancelFlight(t);
      // Back into the prompt box, before anything typed since.
      restore(t);
      setImages((cur) => [...sent, ...cur]);
      if (!(e as ShownError).shown) setSendError(tr("app.main.promptNotSent", { message: e.message }));
    });
    dropDraft();
    edit("");
    setPastes({});
    setImages([]);
  };
  const pick = (i: number) => {
    if (!matches?.length) {
      const r = insertMention(text, mention!, i < agentRows.length ? agentRows[i]!.name : paths[i - agentRows.length]!);
      return edit(r.text, r.caret);
    }
    if (!token!.lead) {
      const r = insertSlash(text, token!, matches[i]!.name);
      return edit(r.text, r.caret);
    }
    const r = choose(matches[i]!, text);
    "send" in r ? send(r.send) : edit(r.text);
  };
  /** Images go with the prompt; other files are uploaded and become `@path` mentions. */
  const attach = async (files: Iterable<File>) => {
    const all = [...files];
    // Checked before reading: a big file would be held in memory as base64 and could exceed the daemon's frame limit.
    const big = all.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (big) return setSendError((attachError.current = tr("app.prompt.attachTooBig", { name: big.name, mb: MAX_UPLOAD_BYTES / 1024 / 1024 })));
    // Only an earlier attach error is stale now; a send error stays until the next send.
    setSendError((e) => (e !== undefined && e === attachError.current ? undefined : e));
    const others = all.filter((f) => !isPromptImage(f.type));
    const added = await readImages(all);
    setImages((i) => [...i, ...added]);
    try {
      const paths = await Promise.all(others.map(onUpload));
      if (!paths.length) return;
      setText((t) => {
        const r = insertAtCaret(t, Math.min(caret, t.length), paths.map(mentionPath).join(" "));
        placeCaret.current = r.caret;
        setCaret(r.caret);
        return r.text;
      });
    } catch (e) {
      setSendError((attachError.current = tr("app.prompt.attachFailed", { message: (e as Error).message })));
    }
  };
  /** Attaches the files of a paste or drop; a folder cannot be uploaded, so it is skipped with an error. */
  const attachFrom = (dt: DataTransfer) => {
    const raw = rawItems(dt);
    const files = raw.flatMap((r) => (r.entry?.isDirectory || !r.file ? [] : [r.file]));
    void attach(files);
    if (files.length < raw.length) setSendError((attachError.current = tr("app.prompt.attachFolder")));
  };
  const onPaste = (e: ClipboardEvent) => {
    if (!e.clipboardData.files.length) {
      // Claude Code: a large text paste is one numbered chip, not text in the box. A shell command stays literal.
      const content = bash ? "" : normalizePaste(e.clipboardData.getData("text/plain") ?? "");
      if (!isLargePaste(content)) return;
      e.preventDefault();
      const id = nextPasteId(text, pastes);
      setPastes((p) => ({ ...p, [id]: content }));
      offer("expandChip", { n: count("pasteChip") });
      const el = e.currentTarget as HTMLTextAreaElement;
      const token = pasteToken(id, content);
      // One native edit keeps the textarea's undo stack; setRangeText is the fallback (jsdom, a browser that refuses).
      if (!(typeof document.execCommand === "function" && document.execCommand("insertText", false, token))) {
        el.setRangeText(token, el.selectionStart, el.selectionEnd, "end");
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }
    e.preventDefault();
    attachFrom(e.clipboardData);
  };
  const onDrop = (e: DragEvent) => {
    setTreeOver(false);
    // GH-707: rows dragged from the Files tab become @mentions; the pane around the box sees the drop as handled (defaultPrevented) and only clears its ring.
    if (isEntriesDrag(e.dataTransfer)) {
      e.preventDefault();
      const entries = readEntriesDrag(e.dataTransfer);
      if (entries) applyInsert(entryMention(entries, cwd ?? ""));
      return;
    }
    e.preventDefault();
    attachFrom(e.dataTransfer);
  };
  const onDragOverBox = (e: DragEvent) => {
    e.preventDefault();
    if (!isEntriesDrag(e.dataTransfer)) return;
    e.dataTransfer.dropEffect = "copy";
    setTreeOver(true);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter commits the composition, Esc cancels it, arrows pick IME candidates: never send, pick, dismiss or switch modes then.
    if (composing.current || isImeKey(e.nativeEvent)) return;
    // Ctrl/Cmd+B, I, E format the selection; defaultPrevented keeps Ctrl+B from toggling the sidebar here. Not in bash mode.
    if (!bash && formatShortcut(e)) return;
    // OpenCode shell mode: `!` typed at the start of an empty caret switches modes and is not inserted.
    if (onBash && !bash && !pasteRefs(text).length && e.key === "!" && !e.ctrlKey && !e.metaKey && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0) {
      e.preventDefault();
      return setBash(true);
    }
    if (bash && ((e.key === "Escape" && state === "idle") || (e.key === "Backspace" && !text && caret === 0))) {
      e.preventDefault();
      return setBash(false);
    }
    // Claude Code: Shift+Tab cycles the permission mode; an Engine with agents (OpenCode) cycles its agents.
    if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      // Never the permission cycle here, also while the list is unknown or failed: then the agents known so far (the current one, build and plan).
      if (caps?.agents && onAgent) {
        const names = agentList?.length ? agentList.map((a) => a.name) : [...new Set([agent ?? "build", "build", "plan"])];
        const nextA = nextAgent(names, agent ?? "build");
        return nextA !== agent && onAgent(nextA);
      }
      const next = nextMode(modes, mode);
      return next !== mode && onMode(next);
    }
    // Alt+Enter queues the message (while a turn runs: the mode Enter does not do), also with the picker open (the picker keeps plain Enter). Without a queue (new-session tab) it is Enter.
    if (e.key === "Enter" && e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      return send(text, altHow);
    }
    // Backspace right after a pasted-text token, Delete right before it: the whole token goes.
    if (!bash && (e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
      const { selectionStart: a, selectionEnd: b } = e.currentTarget;
      const gone = (e.key === "Backspace" ? backspaceToken : deleteToken)(text, a, b);
      if (gone) {
        e.preventDefault();
        return edit(gone.text, gone.caret);
      }
    }
    if (pickerOpen) {
      const n = rows;
      const keys: Record<string, () => void> = {
        ArrowDown: () => setSelected((i) => (i + 1) % n),
        ArrowUp: () => setSelected((i) => (i - 1 + n) % n),
        Enter: () => pick(selected),
        Tab: () => {
          if (!matches?.length) return pick(selected);
          const r = insertSlash(text, token!, matches[selected]!.name);
          edit(r.text, r.caret);
        },
        Escape: () => setDismissed(true),
      };
      // Shift+Enter still inserts a newline.
      if (keys[e.key] && !(e.key === "Enter" && e.shiftKey)) {
        e.preventDefault();
        return keys[e.key]!();
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div className="relative flex flex-col gap-2" onDragOver={onDragOverBox} onDragLeave={(e) => !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) && setTreeOver(false)} onDrop={onDrop}>
    {todos && <TodoDock items={todos} className={lift ? "pb-9" : undefined} />}
    {blocked && (
      // OpenCode composer dock anatomy (followup dock): rounded-xl, hairline border, layer-01 background.
      <p role="status" data-testid="external-turn" className="flex min-h-[42px] w-full items-center gap-2 rounded-xl border-[0.5px] bg-muted py-2 pr-3 pl-4 text-sm">
        {blockedIcon ?? <SquareTerminalIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
        {blocked}
      </p>
    )}
    {sendError && (
      <p className="text-destructive text-sm" role="alert" data-testid="prompt-error">
        {sendError}
      </p>
    )}
    <ImageStrip images={images} onRemove={(i) => setImages((all) => all.filter((_, j) => j !== i))} />
    <PasteChips
      text={text}
      pastes={pastes}
      onRemove={(id) => {
        const r = pasteRefs(text).find((x) => x.id === id);
        if (r) edit(text.slice(0, r.index) + text.slice(r.index + r.match.length), r.index);
        input.current?.focus();
      }}
      onExpand={(id) => {
        const r = pasteRefs(text).find((x) => x.id === id);
        const el = input.current;
        if (!r || !el) return;
        // The entry stays in pastes: Undo brings the token back and the chip with it. One native edit = one undo step.
        el.focus();
        el.setSelectionRange(r.index, r.index + r.match.length);
        if (!(typeof document.execCommand === "function" && document.execCommand("insertText", false, pastes[id]))) {
          el.setRangeText(pastes[id], r.index, r.index + r.match.length, "end");
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }}
    />
    {pickerOpen && !matches?.length && (
      <ul
        id="command-picker"
        role="listbox"
        aria-label={tr(agentRows.length ? "app.prompt.agentsAndFiles" : "app.palette.groupFiles")}
        data-testid="mention-picker"
        className="absolute inset-x-0 bottom-full max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 font-mono text-sm shadow-md"
      >
        {agentRows.map((a, i) => (
          <li
            key={`agent:${a.name}`}
            id={`command-${i}`}
            role="option"
            aria-selected={i === selected}
            aria-label={`@${a.name}, ${tr("app.prompt.subagent")}${a.description ? `: ${a.description}` : ""}`}
            data-testid="mention-agent"
            ref={(el) => void (i === selected && el?.scrollIntoView({ block: "nearest" }))}
            className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 max-md:min-h-11 pointer-coarse:min-h-11 ${i === selected ? "bg-muted" : ""}`}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setSelected(i)}
            onClick={() => pick(i)}
          >
            <BrainIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="shrink-0">@{a.name}</span>
            {a.description && <span className="truncate font-sans text-muted-foreground">{a.description}</span>}
          </li>
        ))}
        {paths.map((p, k) => {
          const i = agentRows.length + k;
          return (
            <li
              key={p}
              id={`command-${i}`}
              role="option"
              aria-selected={i === selected}
              ref={(el) => void (i === selected && el?.scrollIntoView({ block: "nearest" }))}
              className={`cursor-pointer truncate rounded-md px-2 py-1.5 max-md:flex max-md:min-h-11 max-md:items-center pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center ${i === selected ? "bg-muted" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setSelected(i)}
              onClick={() => pick(i)}
            >
              <span className="truncate">@{p}</span>
            </li>
          );
        })}
      </ul>
    )}
    {!!matches?.length && (
      <ul
        id="command-picker"
        role="listbox"
        aria-label={tr("app.prompt.commandsAndSkills")}
        className="absolute inset-x-0 bottom-full max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-sm shadow-md"
      >
        {matches.map((c, i) => (
          <li
            key={c.name}
            id={`command-${i}`}
            role="option"
            aria-selected={i === selected}
            ref={(el) => void (i === selected && el?.scrollIntoView({ block: "nearest" }))}
            className={`flex cursor-pointer gap-2 rounded-md px-2 py-1.5 ${i === selected ? "bg-muted" : ""}`}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setSelected(i)}
            onClick={() => pick(i)}
          >
            <span className="shrink-0 font-mono">
              /{c.name}
              {c.argumentHint && <span className="ml-1 text-muted-foreground">{c.argumentHint}</span>}
            </span>
            <span className="truncate text-muted-foreground">{c.description}</span>
          </li>
        ))}
      </ul>
    )}
    <div
      className={`relative flex flex-col rounded-xl border bg-card shadow-sm focus-within:ring-2 focus-within:ring-ring/50 ${treeOver || treeRing ? "ring-2 ring-ring" : ""} ${lift ? "-mt-11" : ""}`}
      data-testid="prompt-box" data-part="prompt-box"
    >
      {!bash && <MarkdownToolbar input={input} disabled={disabled} />}
      {bash && (
        <span data-testid="bash-mode" aria-hidden className="pointer-events-none absolute top-4 left-4 font-mono text-sm text-muted-foreground pointer-coarse:text-base">
          !
        </span>
      )}
      <textarea
        role="combobox"
        aria-expanded={pickerOpen}
        aria-controls="command-picker"
        aria-activedescendant={pickerOpen ? `command-${selected}` : undefined}
        aria-label={bash ? tr("app.prompt.shellCommand") : label}
        data-prompt
        className={`field-sizing-content max-h-[min(240px,40dvh)] min-h-[calc(2lh+1.5rem)] max-sm:min-h-[calc(1lh+1.5rem)] w-full resize-none bg-transparent pt-4 pb-2 text-sm outline-none pointer-coarse:text-base ${bash ? "pr-4 pl-8 font-mono" : "px-4"}`}
        rows={phone ? 1 : 2}
        placeholder={bash ? (running || blocked ? tr("app.prompt.bashQueue") : tr("app.prompt.bashRun")) : placeholder}
        autoFocus={autoFocus}
        disabled={disabled}
        value={text}
        ref={(el) => void ((input.current = el), inputRef && (inputRef.current = el))}
        onChange={(e) => {
          const v = e.target.value;
          // Soft keyboards send no key for "!": the box was empty-caret-at-0 before, and now starts with it.
          if (!composing.current && onBash && !bash && !pasteRefs(text).length && v.startsWith("!") && v.length === text.length + 1 && e.target.selectionStart === 1 && !text.startsWith("!")) {
            setBash(true);
            return edit(v.slice(1), 0);
          }
          // A soft keyboard deletes one character (no usable Backspace key): a token it cut into goes whole.
          const healed = bash || composing.current ? undefined : healDeletion(text, v, e.target.selectionStart);
          if (healed) return edit(healed.text, healed.caret);
          // A copied token pasted back: the copy is plain text, the first one stays the token.
          const deduped = bash || composing.current ? undefined : dedupePasteTokens(v, pastes, e.target.selectionStart);
          if (deduped) return edit(deduped.text, deduped.caret);
          typed(v, e.target.selectionStart);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onCompositionStart={() => void (composing.current = true)}
        onCompositionEnd={() => void (composing.current = false)}
        onBlur={() => void (composing.current = false)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      />
      <PromptToolbar
        models={models}
        modelFooter={modelFooter}
        caps={caps}
        model={model}
        onModel={onModel}
        effort={effort}
        onEffort={onEffort}
        mode={mode}
        modes={modes}
        onMode={onMode}
        agent={agent}
        agentList={agentList}
        onAgent={onAgent}
        agentsFailed={agentsFailed}
        onRetryAgents={onRetryAgents}
        onAttach={(f) => void attach(f)}
        agents={agents}
        usage={usage}
        stats={stats}
        state={state}
        hasInput={!disabled && !blocked && (!!text.trim() || images.length > 0)}
        onSend={() => send()}
        onQueue={onQueue && (() => send(text, "queue"))}
        sendMode={bash && running ? "queue" : sendMode}
        shell={bash}
        onStop={() => onInterrupt?.()}
        // Not on touch screens: focusing the prompt box there opens the soft keyboard (OpenCode leaves focus on the page).
        onFocusLost={() => !window.matchMedia?.("(pointer: coarse)").matches && input.current?.focus()}
      />
    </div>
    </div>
  );
}

/** Top-level parts, or with `parentId` the child parts of that subagent. */
function Timeline({ view, parentId, items = timeline(view, parentId) }: { view: SessionView; parentId?: string; items?: TimelineItem[] }) {
  return items.map((item) =>
    item.kind === "context" ? (
      <ContextGroup key={item.id} calls={item.calls} result={(c) => resultOf(view, c)} awaiting={(c) => awaitingPermission(view).has(c.toolUseId)} />
    ) : (
      <PartView key={item.part.id} part={item.part} view={view} />
    ),
  );
}

function CopyAction({ text, label, className = "" }: { text: string; label?: string; className?: string }) {
  const tr = useT();
  const [copied, setCopied] = useState(false);
  // navigator.clipboard is undefined on a non-secure origin (http://<LAN IP>), so Copy does nothing there.
  const copy = () =>
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      },
      () => {},
    );
  return (
    <MessageAction title={tr("app.prompt.copy")} label={label ?? tr("app.prompt.copyMessage")} className={`pointer-coarse:size-11 ${className}`} onClick={copy}>
      {copied ? <CheckIcon /> : <CopyIcon />}
    </MessageAction>
  );
}

const resultOf = (view: SessionView, call: { toolUseId: string }) => {
  const p = view.parts.get(`${call.toolUseId}:result`);
  return p?.type === "tool_result" ? p : undefined;
};

function RewindPanel(props: {
  cwd: string;
  preview: () => Promise<RewindPreview>;
  rewind: (mode: RewindMode) => Promise<void>;
  onCancel: () => void;
}) {
  const tr = useT();
  const [preview, setPreview] = useState<RewindPreview>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => void props.preview().then(setPreview, (e: Error) => setError(e.message)), []);
  const run = async (mode: RewindMode) => {
    setBusy(true);
    setError(undefined);
    try {
      await props.rewind(mode);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const options = preview ? rewindOptions(preview) : [];

  return (
    <div
      className="ml-auto flex w-full max-w-md flex-col gap-2 rounded-lg border p-3 text-sm"
      data-testid="rewind-panel"
    >
      {!preview && !error && <p className="text-muted-foreground">{tr("app.rewindPanel.checking")}</p>}
      {preview && preview.filesChanged.length > 0 && (
        <div>
          <p className="text-muted-foreground text-xs">
            {tr("app.rewindPanel.restore", { count: preview.filesChanged.length, insertions: preview.insertions, deletions: preview.deletions })}
          </p>
          <ul className="font-mono text-xs" data-testid="rewind-files">
            {preview.filesChanged.map((f) => (
              <li key={f} className="truncate" title={f}>
                {relPath(f, props.cwd)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {preview && !options.length && <p className="text-muted-foreground">{tr("app.rewindPanel.nothing")}</p>}
      {error && <p className="text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Button key={o.mode} size="sm" variant={o.mode === "both" ? "default" : "outline"} disabled={busy} onClick={() => run(o.mode)}>
            {o.label}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={props.onCancel}>
          {tr("app.rewindPanel.cancel")}
        </Button>
      </div>
    </div>
  );
}

type UserTextPart = Extract<Part, { type: "user_text" }>;

/** A user prompt row: bubble, hover actions, extras (rewind panel). A pending one keeps the actions' space, invisible and inert. */
function UserMessage({ part, view, index, pending, actions, children }: { part: UserTextPart; view: SessionView; index: number; pending?: boolean; actions: ReactNode; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLanding(ref, part.text);
  return (
    // 12px item gap + 12px = OpenCode 24px turn gap.
    <div ref={ref} className={`group flex flex-col gap-1 ${index ? "mt-3" : ""}`} data-testid="user-message" data-part="user-message" data-pending={pending ? "" : undefined}>
      <PartView part={part} view={view} />
      {/* Shown on hover or keyboard focus (OpenCode user bubble). */}
      <MessageActions
        className={pending ? "invisible ml-auto" : "ml-auto opacity-0 transition-opacity motion-reduce:transition-none group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"}
        inert={pending || undefined}
        aria-hidden={pending || undefined}
      >
        {actions}
      </MessageActions>
      {children}
    </div>
  );
}

/** Optimistic prompt (GH-133): the bubble of a sent prompt until its user_text arrives; same box as the real one. */
function PendingMessage({ p, view, index }: { p: Pending; view: SessionView; index: number }) {
  const tr = useT();
  const part: UserTextPart = { type: "user_text", id: p.key, text: p.text, images: p.images };
  return (
    <UserMessage
      part={part}
      view={view}
      index={index}
      pending
      actions={
        <>
          <CopyAction text={stripPasted(p.text)} />
          <QuoteAction text={splitUploads(stripPasted(p.text)).text} />
          <MessageAction className="pointer-coarse:size-11" title={tr("app.prompt.rewind")} label={tr("app.prompt.rewindLabel")} disabled>
            <RotateCcwIcon />
          </MessageAction>
        </>
      }
    />
  );
}

/** The working row: shown while a turn runs, and at once for a just-sent prompt. */
function ThinkingRow({ className, turn }: { className?: string; turn?: string }) {
  const tr = useT();
  // The theme's phrase for this turn (slots.tsx), else the built-in label.
  const phrase = useThinkingPhrase(turn);
  return (
    <div data-testid="thinking" data-part="thinking" className={className}>
      <Shimmer as="span" className="font-medium text-sm">
        {phrase ?? tr("app.timeline.thinking")}
      </Shimmer>
    </div>
  );
}

function PartView({ part, view }: { part: Part; view: SessionView }) {
  const tr = useT();
  const openRun = use(OpenRunContext);
  switch (part.type) {
    case "user_text": {
      // A pasted_content block (GH-441) is a collapsed block in place; attached files come from the typed text around it.
      const segments = splitPasted(part.text).map((seg) => (seg.kind === "text" ? { ...seg, ...splitUploads(seg.text) } : seg));
      const files = segments.flatMap((seg) => (seg.kind === "text" ? seg.files : []));
      const shown = segments.filter((seg) => seg.kind === "paste" || seg.text);
      return (
        <>
          {(shown.length > 0 || part.images.length > 0) && (
            <Message from="user">
              <MessageContent className="[overflow-wrap:anywhere]">
                <ImageStrip images={part.images} partId={part.id} />
                {shown.map((seg, i) => (seg.kind === "paste" ? <PastedBlock key={i} body={seg.body} id={pastedBlockId(part.text, i)} /> : <UserMarkdown key={i} text={seg.text} />))}
              </MessageContent>
            </Message>
          )}
          {/* OpenCode AttachmentCardV2: 160px two-line card (name, type) below the bubble, right-aligned. */}
          {files.length > 0 && (
            <div className="ml-auto flex max-w-[min(82%,64ch)] flex-wrap justify-end gap-2">
              {files.map((f) => (
                <div key={f.path} title={f.name} data-testid="attachment" className="flex w-40 flex-col gap-1.5 rounded-md bg-accent p-2 text-[11px] leading-3 tracking-[0.05px] shadow-[inset_0_0_0_0.5px_var(--border)]">
                  <span className="truncate font-medium">{f.name}</span>
                  <span className="text-muted-foreground">{/\.([^.]+)$/.exec(f.name)?.[1]!.toUpperCase() ?? tr("app.timeline.file")}</span>
                </div>
              ))}
            </div>
          )}
        </>
      );
    }
    case "assistant_text":
      return <AssistantText text={part.text} streaming={part.streaming} />;
    case "tool_call":
      if (inlineTaskTool(part.tool)) {
        // GH-734: the inline task's steps are the child parts of its call.
        const items = timeline(view, part.toolUseId);
        // The card shows the result text once: not also as the last assistant text step.
        const res = resultOf(view, part);
        const out = res && inlineTaskResult(res.output);
        const shown = out?.text ? withoutResultText(items, out.text, out.truncated) : items;
        const stepCount = stepCountOf(items);
        return <ToolCard call={part} result={resultOf(view, part)} awaiting={awaitingPermission(view).has(part.toolUseId)} run={{ steps: <Timeline view={view} items={shown} />, stepCount, hasParts: items.length > 0 }} />;
      }
      return <ToolCard call={part} result={resultOf(view, part)} awaiting={awaitingPermission(view).has(part.toolUseId)} plan={planOfPart(view, part)} />;
    case "subagent": {
      if (part.agentType === "fork") {
        // GH-718: a Fork run's steps are the child parts of its call; its result is its last text step, shown once in the card.
        const items = timeline(view, part.id);
        const text = part.status === "running" || part.status === "pending" ? "" : lastTextOf(items);
        const shown = text ? withoutResultText(items, text) : items;
        return <ForkCard part={part} text={text} awaiting={awaitingPermission(view).has(part.id)} run={{ steps: <Timeline view={view} items={shown} />, stepCount: stepCountOf(shown), hasParts: items.length > 0 }} onOpen={openRun && (() => openRun(part.id))} />;
      }
      return (
        <SubagentGroup part={part} result={resultOf(view, part)} awaiting={awaitingPermission(view).has(part.id)} onOpen={openRun && (() => openRun(part.id))}>
          <Timeline view={view} parentId={part.id} />
        </SubagentGroup>
      );
    }
    case "question":
      return <QuestionMarker part={part} />;
    case "turn_result":
      return <TurnFooter part={part} />;
    case "compaction":
      // A quick compact in place: the digest is the compaction's summary.
      if (part.summary && quickCompactOf(part.summary)) return <QuickCompactCard text={part.summary} inPlace />;
      return <CompactionDivider id={part.id} summary={part.summary} />;
    case "turn_interrupted":
      return (
        <div className="text-muted-foreground text-xs" data-testid="turn-interrupted">
          {tr("app.timeline.interrupted")}
        </div>
      );
    case "notice":
      // Claude Code's banner levels: notice in inactive gray, warning prominent. A run of blank lines shows as one.
      return (
        <div data-testid="notice" className={`flex items-start gap-1.5 text-xs ${part.level === "warning" ? "text-warning" : "text-muted-foreground"}`}>
          {part.level === "warning" && <TriangleAlertIcon role="img" aria-label={tr("app.timeline.warning")} className="mt-px size-3.5 shrink-0" />}
          <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{part.text.replace(/\n{3,}/g, "\n\n")}</span>
        </div>
      );
    case "raw":
      return <RawPart message={part.message} />;
    case "bash":
      return <BashCard part={part} />;
    default:
      return null;
  }
}

/** Bash mode: what the user ran (`!command`) and its output, always open; a status line while running, stopped or failed. */
function BashCard({ part }: { part: Extract<Part, { type: "bash" }> }) {
  const tr = useT();
  const output = [part.stdout, part.stderr].filter(Boolean).join("\n");
  const call: ToolCall = { type: "tool_call", id: part.id, toolUseId: part.id, tool: "Bash", input: { command: part.command }, status: part.status === "running" ? "running" : "done" };
  const result = output ? { type: "tool_result" as const, id: `${part.id}:result`, toolUseId: part.id, output, isError: part.status === "error" } : undefined;
  const status = part.status === "running" ? (part.shell ? tr("app.timeline.bashBackground") : tr("app.timeline.bashRunning")) : part.status === "stopped" ? tr("app.timeline.bashStopped") : part.exitCode ? tr("app.timeline.bashExit", { code: part.exitCode }) : undefined;
  // Run in background (GH-485): at once while the command runs, the daemon keeps the process.
  const toBackground = use(BackgroundShellContext);
  const [moving, setMoving] = useState<{ error?: string }>();
  const canBackground = !!toBackground && part.status === "running" && !part.shell;
  return (
    <div data-testid="bash-card" data-status={part.status} data-shell={part.shell} className="space-y-1">
      <ToolBody call={call} result={result} />
      <div className="flex items-center gap-2">
        {status && <p className="text-muted-foreground text-xs">{status}</p>}
        {canBackground && (
          <BackgroundButton pending={!!moving && !moving.error} onClick={() => (setMoving({}), toBackground!(part.id).catch((e: Error) => setMoving({ error: e.message })))} />
        )}
      </div>
      {canBackground && moving?.error && (
        <p role="alert" data-testid="run-in-background-error" className="text-destructive text-xs">
          {tr("app.timeline.backgroundFailed", { message: moving.error })}
        </p>
      )}
    </div>
  );
}

/** OpenCode compaction divider (line, label, line, 10px block padding); the summary Claude continues from, collapsed below it. */
function CompactionDivider({ id, summary }: { id: string; summary?: string }) {
  const tr = useT();
  // Outside the item: an item leaving the rendered window keeps its open summary.
  const { open, onOpenChange } = useExpanded(`compaction:${id}`);
  return (
    <div data-testid="compaction" className="flex flex-col">
      <div className="flex items-center gap-3 py-2.5 text-muted-foreground text-xs">
        <span className="h-px flex-1 bg-border" aria-hidden />
        <span className="whitespace-nowrap">{tr("app.timeline.compacted")}</span>
        <span className="h-px flex-1 bg-border" aria-hidden />
      </div>
      {summary && (
        <details className="group text-sm" data-testid="compaction-summary" open={open} onToggle={(e) => onOpenChange(e.currentTarget.open)}>
          <summary className="mx-auto flex min-h-6 w-fit cursor-pointer items-center rounded px-2 text-muted-foreground text-xs hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
            {tr("app.timeline.summary")}
          </summary>
          <div className="mt-2 rounded-lg bg-muted p-3">
            <MessageResponse mode="static">{summary}</MessageResponse>
          </div>
        </details>
      )}
    </div>
  );
}

function AssistantText({ text, streaming }: { text: string; streaming: boolean }) {
  const shown = useSmoothText(text, streaming);
  const revealing = streaming || shown.length < text.length;
  // A text with a `<details>` that streamed stays in streaming mode: Streamdown renders another tree in static mode, which would remount the cards and close the ones the user opened (GH-1052). The repair of incomplete Markdown stops with the reveal.
  const streamed = useRef(false);
  if (revealing && text.includes("<details")) streamed.current = true;
  return (
    // OpenCode text part margin-top 24px, on top of the 12px timeline gap.
    <Message from="assistant" className="relative mt-6" data-testid="assistant-text" data-part="assistant-text">
      <MessageContent>
        <MessageResponse mode={revealing || streamed.current ? "streaming" : "static"} isAnimating={revealing} parseIncompleteMarkdown={revealing} {...FILE_LINK_PROPS}>
          {shown}
        </MessageResponse>
      </MessageContent>
      {/* Overlay in the 24px gap above the text: no height added; touch uses the floating Quote button. */}
      {!revealing && (
        <MessageActions className="absolute -top-7 right-0 opacity-0 transition-opacity motion-reduce:transition-none group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:hidden">
          <QuoteAction text={text} />
        </MessageActions>
      )}
    </Message>
  );
}

function TurnFooter({ part }: { part: Extract<Part, { type: "turn_result" }> }) {
  const tr = useT();
  const { usage } = part;
  const input = usage.inputTokens + usage.cacheReadTokens + usage.cacheCreationTokens;
  const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
  return (
    <div className="text-muted-foreground text-xs" data-testid="turn-result">
      {part.isError && <span className="mr-2 text-destructive">{tr("app.timeline.error")}</span>}
      {tr("app.timeline.turnStats", { seconds: (part.durationMs / 1000).toFixed(1), input: fmt(input), output: fmt(usage.outputTokens) })}
      {part.costUsd !== undefined && ` · $${part.costUsd.toFixed(4)}`}
    </div>
  );
}
