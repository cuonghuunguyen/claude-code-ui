<script lang="ts">
  import { untrack } from "svelte";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import PowerOffIcon from "@lucide/svelte/icons/power-off";
  import { capabilitiesOf, engineOf, type Effort, type GitStatus, type SessionListItem, type ModelInfo, type Part, type PermissionMode, type PromptResult, type RewindMode, type RewindPreview, type SearchHit, type SessionInfo, type SessionState } from "@claude-ui/protocol";
  import type { PointDraft } from "@web/aside.ts";
  import { promptPreview } from "@web/assistant-requests.ts";
  import type { Waiting } from "@web/focus.ts";
  import { markOf, turnReplies, foldBriefTurns } from "@web/back-marks.ts";
  import { clearing } from "@web/clear.ts";
  import type { RequestError } from "@web/client.ts";
  import { openCodeCommands, type DialogName } from "@web/commands.ts";
  import { effortOptions } from "@web/toolbar-options.ts";
  import { bannerDiscussions, foldedTag, openDiscussion } from "@web/discussions.ts";
  import { engineName } from "@web/engine-name.ts";
  import { entryMention } from "@web/files.ts";
  import type { MediaLoader } from "@web/media.ts";
  import { restoreImages } from "@web/media.ts";
  import { splitUploads } from "@web/mentions.ts";
  import { pendingKey, unechoed, type Pending } from "@web/optimistic.ts";
  import { pasteTagId } from "@web/pasted-text.ts";
  import { sessionArtifacts } from "@web/artifacts.ts";
  import { signalItems, type SignalItem } from "@web/signal.ts";
  import { awaitingPermission, bashRunning, pendingPermission, pendingQuestion, timeline, type SessionView } from "@web/store.ts";
  import { totals } from "@web/status-totals.ts";
  import { endsInLiveThinking } from "@web/thinking.ts";
  import { isEntriesDrag, readEntriesDrag } from "@web/tree-drag.ts";
  import { inRun, isRunning, runOf } from "@web/agents-runs.ts";
  import { showTodoDock } from "@web/todo-dock-logic.ts";
  import { NO_LINKS, type AgentLinks } from "@web/workers.ts";
  import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
  import { AgentLinksContext, AllowDeniedContext, AlwaysAllowDeniedContext, AssistantAccessContext, ArtifactConnectedContext, ArtifactOpenedContext, ArtifactPreviewContext, ArtifactTabContext, ArtifactUrlContext, BackgroundShellContext, CwdContext, FileImageContext, InlineMoveContext, LocalSettingsFileContext, MediaContext, OpenRunContext, SessionEngineContext, StopRunContext } from "@/lib/context";
  import { back } from "@/lib/runes/back-marks.svelte";
  import { discussions } from "@/lib/runes/discussions.svelte";
  import { hideOnScroll } from "@/lib/runes/hide-on-scroll.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { phone } from "@/lib/runes/narrow.svelte";
  import { thinkingShown } from "@/lib/runes/thinking.svelte";
  import { timestampsShown } from "@/lib/runes/timestamps.svelte";
  import { sendMode } from "@/lib/runes/send-mode.svelte";
  import AddonBands from "@/markdown/addon-bands.svelte";
  import AsideAsk from "./aside-ask.svelte";
  import AgentsButton from "./agents.svelte";
  import NotPromptable from "./agents-not-promptable.svelte";
  import SubagentBar from "./agents-subagent-bar.svelte";
  import BackPanel from "./back-panel.svelte";
  import { discussionParts } from "./discussion-parts.svelte";
  import RetryRow from "./retry-row.svelte";
  import AssistantWatchedSessions from "@/components/app/assistant-watched-sessions.svelte";
  import AssistantWatchedRequests from "./assistant-watched-requests.svelte";
  import SessionPaneHeader from "./session-pane-header.svelte";
  import SessionSyncing from "./session-syncing.svelte";
  import SessionPaneRow from "./session-pane-row.svelte";
  import { escapeStops, openRun, revealEffects } from "./session-pane.svelte.ts";
  import { modesOf, noticeMarker } from "./session-pane.ts";
  import type { BackRequest } from "./session-pane.types.ts";
  import Timeline from "./timeline.svelte";
  import PendingMessage from "./timeline-pending-message.svelte";
  import ThinkingRow from "./timeline-thinking-row.svelte";
  import { timelineKey } from "./timeline.ts";
  import VirtualTimeline from "./virtual-timeline.svelte";
  import type { ArtifactPreviewLoader } from "./artifact-tab.types.ts";
  import ContinueDock from "../composer/continue-dock.svelte";
  import InterruptedDock from "../composer/interrupted-dock.svelte";
  import ModePicker from "../composer/toolbar-mode-picker.svelte";
  import type { PermissionAnswer } from "../composer/permission.types.ts";
  import PermissionPanel from "../composer/permission.svelte";
  import PromptBox from "../composer/prompt-box.svelte";
  import QuestionPanel from "../composer/question.svelte";
  import QueueChips from "../composer/queue-chips.svelte";
  import StatusBar from "../composer/status-bar.svelte";

  interface Props {
    /** The shown tab (split view: the active split): only it stops its turn on Esc; a hidden tab stays mounted. */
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
    /** The answer to an Assistant `access_request` card (Approve or Deny); absent = no buttons. */
    onAssistantAccess?: (requestId: string, approve: boolean, items?: string[]) => Promise<unknown>;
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
    onBack?: BackRequest;
    /** Discussion mode (docs/spec.md "Discussion mode"): undefined where the session cannot fork. `request` sends a discussion.* message for this session. */
    onDiscussion?: (m: Record<string, unknown>) => Promise<unknown>;
    onDiscussStart?: (draft: PointDraft) => void;
    onOpenPoint?: (p: { id: string; sessionId: string; from?: string; title: string }) => void;
    /** A short message in the toast corner. */
    onNotice?: (message: string) => void;
    /** Loads the page before the view's cursor; `until`: back to the turn holding that part or message id. */
    onLoadOlder?: (opts?: { until?: string; user?: boolean }) => void;
    loadingOlder?: boolean;
    /** A reconnect's catch-up of this session is still on its way: the "Syncing" indicator (GH-1192). */
    syncing?: boolean;
    session: SessionInfo;
    /** "<project> · <branch>" of a linked worktree session. */
    place?: string;
    coordinator?: boolean;
    /** The session was started or driven by an Assistant session: its header shows the chip. */
    assistantOrigin?: boolean;
    /** A Scheduled task started the session: its header shows the chip. */
    scheduled?: { onOpen?: () => void };
    /** Assistant session: the unsettled requests of the sessions it watches (answered here by the user), and the list they are named from. */
    watched?: { waiting: Waiting[]; list: SessionListItem[]; onOpenSession: (id: string) => void; sessions: SessionListItem[]; stateOf: (s: SessionListItem) => SessionState; onUnwatch: (ids?: string[]) => Promise<unknown> };
    /** An Assistant watches this session: its header chip offers Unwatch. */
    watchedBy?: { assistantTitle: string; onOpenAssistant: () => void; onUnwatch: () => Promise<unknown> };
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
    onPrompt: (text: string, images: string[], cold?: "compact" | "send") => Promise<unknown>;
    /** "Don't ask again" of the cold-cache dock. */
    onColdSetting?: (mode: "always" | "never") => void;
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
    /** GH-1287: when the session's turn ended with its daemon (ms); the dock offers Resume and Dismiss. */
    interrupted?: number;
    onResume?: () => void;
    onClearInterrupted?: () => void;
    onRewindPreview: (userMessageId: string) => Promise<RewindPreview>;
    /** Loads a payload a snapshot or page left out (session.media). */
    onMedia?: MediaLoader;
    /** Loads a file a reply's markdown image names (fs.media; the path picks the side). */
    onFileImage?: (path: string, cwd: string) => Promise<string>;
    /** Asks for the preview URL of an Artifact publish part (artifact.preview). */
    onArtifactPreview?: ArtifactPreviewLoader;
    /** Open in tab of an Artifact card: opens the artifact tab of the part (GH-400). */
    onArtifactTab?: (partId: string) => void;
    onRewind: (userMessageId: string, mode: RewindMode, lastTurn?: string) => Promise<unknown>;
    onRespond: (requestId: string, answer: PermissionAnswer) => void;
    onAnswer: (requestId: string, answers: Record<string, string>, choices?: Record<string, string[]>) => void;
    /** The daemon is reachable; otherwise the send button is disabled. */
    connected: boolean;
    /** Why nothing can be sent although the transcript shows: the session's Engine is off. */
    off?: string;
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
    /** This pane is an Aside overlay's: Esc stops its turn only from inside the popup; an owner pane's only from outside. */
    aside?: boolean;
    /** GH-401: shown in a dock (side or bottom panel): Esc answers only from inside that dock. */
    docked?: boolean;
  }


  /**
   * A mounted session tab (React SessionPane in App.tsx). Svelte props are reactive, so React's memo boundary and `useStableProps` forwarders are not needed.
   * The contexts of the cards are set once; a callback that is absent at mount (no Run in background button, no Allow and retry) stays absent (React re-renders the providers).
   */
  let {
    active = true,
    place,
    coordinator,
    assistantOrigin,
    scheduled,
    watched,
    watchedBy,
    scrollKey,
    run,
    onOpenRun = () => {},
    links = NO_LINKS,
    onOpenSession = () => {},
    onStopRun = async () => {},
    onBackgroundShell,
    onAssistantAccess,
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
    syncing = false,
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
    onColdSetting,
    onQueue,
    onDequeue,
    onSendQueued,
    onBash,
    onSearch,
    onInterrupt,
    onCancelContinue,
    interrupted,
    onResume,
    onClearInterrupted,
    onRewindPreview,
    onRewind,
    onMedia,
    onFileImage,
    onArtifactPreview,
    onArtifactTab,
    onRespond,
    onAnswer,
    connected,
    off,
    onGitStatus,
    onDialog,
    onShells,
    onAside,
    onQuickCompact,
    quickCompacting = false,
    aside = false,
    docked = false,
    signalOnly = false,
  }: Props = $props();
  const watching = $derived(watched?.sessions.length ? { sessions: watched.sessions, stateOf: watched.stateOf, onOpen: watched.onOpenSession, onUnwatch: watched.onUnwatch } : undefined);

  type UserTextPart = Extract<Part, { type: "user_text" }>;
  const isPhone = phone();
  const sendModeSetting = sendMode();
  const backMarks = back();
  const discussionsAll = discussions();

  // Forwarders to the latest prop: the contexts are set once, the props change.
  const forward = <F extends (...a: never[]) => unknown>(get: () => F | undefined) => ((...a: Parameters<F>) => get()!(...a)) as F;
  const given = <F,>(get: () => F | undefined, make: () => F) => (untrack(get) ? make() : undefined);

  const current = $derived(runOf(view, run));
  const pendingPart = $derived(pendingPermission(view));
  const pendingAsk = $derived(pendingQuestion(view));
  // In a subagent view only a request from inside that run replaces the notice; the session view shows every one.
  const permission = $derived(pendingPart && (!current || inRun(view, pendingPart.toolUseId, current.id)) ? pendingPart : undefined);
  const question = $derived(pendingAsk && (!current || inRun(view, pendingAsk.toolUseId, current.id)) ? pendingAsk : undefined);
  const caps = $derived(capabilitiesOf(session));
  const engine = $derived(engineOf(session));
  const modeNow = $derived(view.permissionMode ?? session.permissionMode);
  const modesNow = $derived(modesOf(session.permissionModes, view.model ?? session.model, models, caps));
  // Waiting for a permission answer is part of the running turn.
  const turnRunning = $derived(view.state === "running" || view.state === "needs_input");
  // Idle while background work runs that a Stop ends (GH-1014; Claude's idle Stop does not): Stop, Esc and the Stop button end it; the box still takes prompts.
  const backgroundOnly = $derived(view.state === "idle" && !!view.working && !view.externalTurn && !!caps.idleStop);
  const isClearing = $derived(clearing(view, pending) || quickCompacting);
  // A bash mode command runs: Stop and Esc kill it.
  const shellRunning = $derived(bashRunning(view));
  // Stop agent of the shown run: pending until the run ends, or the request's error next to the button.
  let stop = $state.raw<{ run: string; error?: string }>();
  const stopRun = (id: string) => {
    stop = { run: id };
    onStopRun(id).catch((e: Error) => (stop = { run: id, error: e.message }));
  };
  const stopOf = $derived(current && stop?.run === current.id ? stop : undefined);

  // Esc stops the turn, like Claude Code; in a subagent view it stops only that run, like Stop agent.
  const escStops = $derived(current ? isRunning(current) && !(stopOf && !stopOf.error) : turnRunning || shellRunning || backgroundOnly);
  escapeStops({ stops: () => escStops, active: () => active, aside: () => aside, docked: () => docked, sessionId: () => session.id, onEscape: () => (current ? stopRun(current.id) : onInterrupt()) });

  let rewinding = $state<string>();
  // The preview the user reads and confirms. A turn closes the panel for its time: with `lastTurn` the panel comes back with the same one, so a rewind over that turn is refused.
  let asked: { id: string; preview: Promise<RewindPreview> } | undefined;
  const openRewind = (id?: string) => {
    if (id !== rewinding) asked = undefined;
    rewinding = id;
  };
  const rewindPreview = (id: string): Promise<RewindPreview> => {
    if (asked?.id === id) return asked.preview;
    const mine = (asked = { id, preview: onRewindPreview(id) });
    const drop = () => void (asked === mine && (asked = undefined));
    mine.preview.then((p) => p.lastTurn || drop(), drop);
    return mine.preview;
  };
  /** A rewind request is in flight (the daemon takes no shell command meanwhile). */
  let rewindRunning = $state(false);
  // Palette Rewind: the timeline scrolls to the message first (it can be outside the rendered window), then its panel opens.
  let reveal = $state.raw<{ key: string }>();
  $effect(() => {
    const id = rewindTo;
    if (!id) return;
    untrack(() => {
      reveal = { key: id };
      openRewind(id);
      onRewindShown?.();
    });
  });
  const items = $derived(timeline(view, undefined, { thinking: thinkingShown.current }));
  // OpenCode session commands (GH-1310): slash rows the web app runs itself. Another Engine that forks from a prompt gets `/fork` only.
  const extraCommands = $derived(
    (engine === "opencode" || caps.forkAt) && onDialog
      ? openCodeCommands({
          variants: effortOptions(models, view.model ?? session.model, caps).length > 0,
          agents: !!caps.agents,
          share: !!caps.share,
          prompts: items.filter((i) => i.kind === "part" && i.part.type === "user_text").length,
          empty: view.order.length === 0 && !view.older,
          thinking: thinkingShown.current,
          timestamps: timestampsShown.current,
        }).filter((c) => engine === "opencode" || c.dialog === "fork")
      : undefined,
  );
  const baseItems = $derived<SignalItem[]>(signalOnly ? signalItems(items, (c) => awaitingPermission(view).has(c.toolUseId)) : items);
  // GH-622: a brief turn (tagged prompt) shows as one collapsed row; its own text and tools are folded into it.
  const folded = $derived(foldBriefTurns(baseItems));
  const shownItems = $derived(folded.items);
  // Turn-end replies (Discussion mode): the reply row is wrapped for highlights and the selection button, whatever follows it (the turn's result footer).
  const replies = $derived(turnReplies(shownItems, view.state === "running" || view.state === "needs_input" || !!view.externalTurn));
  const discussion = $derived(onDiscussion && onDiscussStart && onOpenPoint ? { request: onDiscussion, onStart: onDiscussStart, onOpenPoint } : undefined);
  // A mark whose reply is gone (rewind, /clear) shows at the end of the timeline once every page is loaded.
  const orphans = $derived(view.older ? [] : (backMarks.current[session.id] ?? []).filter((m) => !view.parts.has(m.partId)));
  revealEffects({
    view: () => view,
    items: () => items,
    loadingOlder: () => loadingOlder,
    onLoadOlder: () => onLoadOlder,
    revealBack: () => revealBack,
    onBackRevealed: () => onBackRevealed,
    revealRun: () => revealRun,
    onRunRevealed: () => onRunRevealed,
    revealHit: () => revealHit,
    onRevealShown: () => onRevealShown,
    reveal: (key) => (reveal = { key }),
    openRun,
  });
  // Reasoning shows as Thinking blocks (Settings > Timeline > Show thinking); this row shows the turn (or the shown run) is working, except while the last block is a streaming one.
  // GH-133: a sent prompt shows its bubble and the Thinking row before the daemon's own state arrives.
  const shownPending = $derived(current ? [] : unechoed(pending, view));
  // GH-683: while OpenCode waits to retry a failed model call, the retry line (why, and when) stands in for Thinking.
  const thinking = $derived(((view.state === "running" && (!current || current.status === "running")) || shownPending.length > 0) && !(shownPending.length === 0 && !current && endsInLiveThinking(shownItems)));
  const showsRetry = $derived(!!view.retry && view.state === "running" && !current);
  const thinkingTurn = $derived(shownPending.length ? shownPending[shownPending.length - 1]!.key : [...view.order].reverse().find((pid) => view.parts.get(pid)?.type === "user_text"));
  let draft = $state.raw<{ text: string; images: string[] }>();
  // A queued message taken back (Edit) or an error of a chip action: the prompt box shows it once per key.
  let takeBack = $state.raw<{ key: string; text: string; images: string[]; bash?: boolean; error?: string }>();
  const chipAction = (id: string, how: "edit" | "delete" | "send") => {
    const fail = (e: Error) => {
      // Delete and Send now of an item that is gone: nothing to report, nothing to change in the box.
      const gone = (e as RequestError).code === "unknown_item";
      if (gone && how !== "edit") return;
      takeBack = { key: pendingKey(), text: "", images: [], error: gone ? t("app.prompt.alreadySent") : t(how === "send" ? "app.prompt.sendNowFailed" : how === "edit" ? "app.prompt.editFailed" : "app.prompt.deleteFailed", { message: e.message }) };
    };
    if (how === "send") return void onSendQueued?.(id).catch(fail);
    void onDequeue?.(id).then((r) => how === "edit" && (takeBack = { key: pendingKey(), text: r.text, images: r.images, bash: r.bash }), fail);
  };
  /** Discussion mode: while one is active on this session a normal message (not a slash command) ends it and is carried in the announce turn. */
  const openD = $derived(discussion ? openDiscussion(discussionsAll.current, session.id) : undefined);
  const endsDiscussion = (text: string) => !!discussion && openD?.state === "active" && !text.trimStart().startsWith("/");
  const carryToDiscussion = (text: string, images: string[]) => discussion!.request({ type: "discussion.end", sessionId: session.id, id: openD!.id, carry: { text, images } }) as Promise<PromptResult | undefined>;
  let prompt = $state<HTMLTextAreaElement | null>(null);
  let dock = $state<HTMLDivElement>();
  // Phone: scrolling up through an idle transcript hides the prompt dock for reading space; scrolling down or the end brings it back (GH-166).
  // Never while a turn or shell runs (Stop), a panel waits for an answer, or the dock has focus (typing).
  let card = $state<HTMLElement | null>(null);
  $effect(() => void (card = dock?.parentElement ?? null));
  let dockFocused = $state(false);
  const artifactOpened = new Set<string>(); // the card previews this session shows (ArtifactOpenedContext)
  const parts = $derived(view.parts);
  const aux = $derived(view.aux);
  const artifactUrls = $derived.by(() => {
    void [parts, aux];
    return new Map(untrack(() => sessionArtifacts(view)).flatMap((r) => (r.url && r.previewable ? [[r.url, r.partId] as const] : [])));
  });
  const dockHidden = hideOnScroll(
    () => card,
    () => isPhone.current,
    () => turnRunning || shellRunning || !!permission || !!question || !!current || dockFocused,
  );
  // GH-707: rows dragged from the Files tab onto the timeline or anywhere in the pane go to this pane's prompt box (none: not a drop target).
  const promptable = $derived(!permission && !question && !current);
  let treeDrop = $state<string>();
  let treeRing = $state(false);
  const paneDrag = {
    ondragover: (e: DragEvent) => {
      if (!promptable || !e.dataTransfer || !isEntriesDrag(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      treeRing = true;
    },
    ondragleave: (e: DragEvent) => !(e.relatedTarget instanceof Node && (e.currentTarget as Node).contains(e.relatedTarget)) && (treeRing = false),
    ondrop: (e: DragEvent) => {
      treeRing = false;
      if (!promptable || e.defaultPrevented || !e.dataTransfer || !isEntriesDrag(e.dataTransfer)) return;
      e.preventDefault();
      const entries = readEntriesDrag(e.dataTransfer);
      if (entries) treeDrop = entryMention(entries, session.cwd);
    },
  };

  const rewindRun = async (prompt: UserTextPart, mode: RewindMode) => {
    // Images a snapshot or page left out load before the rewind (it drops the prompt from the daemon). One that fails to load
    // stops the rewind with a notice in the panel: the image would be lost for good.
    const images = mode === "code" ? [] : await restoreImages(prompt.images, prompt.id, onMedia);
    rewindRunning = true;
    // The next confirm is one for a new preview.
    const confirmed = asked;
    asked = undefined;
    try {
      await onRewind(prompt.id, mode, (await confirmed?.preview)?.lastTurn);
    } finally {
      rewindRunning = false;
    }
    rewinding = undefined;
    // Conversation modes: the original prompt goes back into the prompt box.
    if (mode !== "code") draft = { text: prompt.text, images };
  };

  // Contexts of the cards of this session.
  MediaContext.set(given(() => onMedia, () => forward(() => onMedia)));
  FileImageContext.set(given(() => onFileImage, () => forward(() => onFileImage)));
  ArtifactPreviewContext.set(given(() => onArtifactPreview, () => forward(() => onArtifactPreview)));
  ArtifactConnectedContext.set({ get current() { return connected; } });
  ArtifactOpenedContext.set(artifactOpened);
  ArtifactTabContext.set(given(() => onArtifactTab, () => forward(() => onArtifactTab)));
  ArtifactUrlContext.set({ get current() { return artifactUrls; } });
  CwdContext.set({ get current() { return session.cwd; } });
  OpenRunContext.set((id) => onOpenRun(id));
  StopRunContext.set((id) => onStopRun(id));
  BackgroundShellContext.set(given(() => onBackgroundShell, () => forward(() => onBackgroundShell)));
  AssistantAccessContext.set(given(() => onAssistantAccess, () => forward(() => onAssistantAccess)));
  InlineMoveContext.set({ get current() { return !!canMoveInline; } });
  SessionEngineContext.set({ get current() { return engine; } });
  AllowDeniedContext.set(given(() => onAllowDenied, () => forward(() => onAllowDenied)));
  AlwaysAllowDeniedContext.set(given(() => onAlwaysAllowDenied, () => forward(() => onAlwaysAllowDenied)));
  LocalSettingsFileContext.set(given(() => onLocalSettingsFile, () => forward(() => onLocalSettingsFile)));
  AgentLinksContext.set({ get current() { return { links, onOpenSession }; } });
</script>

{#snippet modePicker()}
  <ModePicker mode={modeNow} modes={modesNow} {onMode} shortcut={false} />
{/snippet}

{#snippet thinkingRow()}
  {#if showsRetry}
    <RetryRow retry={view.retry!} class="mt-3" />
  {:else}
    <ThinkingRow class={shownPending.length ? "mt-3" : ""} turn={thinkingTurn} />
  {/if}
{/snippet}

{#snippet footer()}
  {#each orphans as m (m.partId)}
    <BackPanel sessionId={session.id} mark={m} gone stale={0} held={view.queue?.held} request={(m2) => onBack!(m2)} {onNotice} />
  {/each}
  {#each shownPending as p, i (p.key)}
    <PendingMessage {p} {view} index={shownItems.length + i} />
  {/each}
  {#if thinking}{@render thinkingRow()}{/if}
{/snippet}

{#snippet renderRow(item: SignalItem, index: number)}
  <SessionPaneRow
    {item}
    {index}
    items={shownItems}
    {session}
    {view}
    {coordinator}
    {turnRunning}
    answers={folded.answers}
    {replies}
    {discussion}
    discussionsAll={discussionsAll.current}
    backMarks={backMarks.current}
    {onBack}
    {onNotice}
    {rewinding}
    onRewinding={openRewind}
    onRewindPreview={rewindPreview}
    onRewindRun={rewindRun}
  />
{/snippet}

<div class="contents" role="presentation" {...paneDrag}>
  {#if current}
    <SubagentBar {view} run={current} onOpen={onOpenRun} />
  {:else if !isPhone.current}
    <SessionPaneHeader {session} {view} {place} {syncing} fromAssistant={assistantOrigin} {scheduled} watching={watching} {watchedBy} />
  {/if}
  <!-- Phone: the header is hidden, the indicator is a row of its own above the conversation (an empty flex row has no height while not syncing). -->
  {#if isPhone.current && !current}
    <SessionSyncing {syncing} class="flex shrink-0 justify-center" />
    {#if watching}
      <div class="flex shrink-0 justify-end border-b px-3 py-1"><AssistantWatchedSessions {...watching} /></div>
    {/if}
  {/if}
  {#if current}
    {#key `${scrollKey}:${current.id}`}
      <Conversation class="flex-1">
        <ConversationContent class="timeline mx-auto w-full max-w-[800px] 2xl:max-w-[1000px]">
          <Timeline {view} parentId={current.id} />
          {#if thinking}{@render thinkingRow()}{/if}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
    {/key}
  {:else}
    {#key scrollKey}
      <VirtualTimeline
        items={shownItems}
        itemKey={timelineKey}
        {reveal}
        sticky={(item) => {
          if (item.kind !== "part" || item.part.type !== "user_text" || foldedTag(item.part.text) || (coordinator && noticeMarker(item.part.text))) return;
          const { text } = splitUploads(promptPreview(item.part.text));
          const n = item.part.images.length;
          const label = text || `${n} image${n === 1 ? "" : "s"}`;
          return { label, content: n && text ? `${text} (${n} image${n === 1 ? "" : "s"})` : label };
        }}
        onJump={() => {
          if (window.matchMedia?.("(pointer: coarse)").matches) return;
          // A permission or question panel replaces the prompt box: its first option or action is the target (a question's Dismiss stops the turn, so it is never first).
          (prompt ?? dock?.querySelector<HTMLElement>("form input[type=radio], form input[type=checkbox], form button"))?.focus();
        }}
        footer={shownPending.length > 0 || thinking || orphans.length > 0 ? footer : undefined}
        onReachTop={view.older && onLoadOlder ? (user) => onLoadOlder({ user }) : undefined}
        {loadingOlder}
        renderItem={renderRow}
      />
    {/key}
  {/if}
  <div
    bind:this={dock}
    class="relative mx-auto flex w-full max-w-3xl flex-col gap-2 p-4 max-sm:px-2 max-sm:py-2 {dockHidden.current ? 'hidden' : ''}"
    data-hidden={dockHidden.current || undefined}
    onfocusin={() => (dockFocused = true)}
    onfocusout={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && (dockFocused = false)}
  >
    {#if !current}
      <QueueChips
        items={view.queue?.items ?? []}
        held={view.queue?.held}
        bashWait={view.externalTurn || view.working
          ? t("app.prompt.bashWaitCli")
          : rewindRunning
            ? t("app.prompt.bashWaitRewind")
            : shellRunning
              ? t("app.prompt.bashWaitShell")
              : turnRunning || isClearing
                ? t("app.prompt.bashWaitTurn")
                : undefined}
        onSendNow={(id) => chipAction(id, "send")}
        onEdit={(id) => chipAction(id, "edit")}
        onDelete={(id) => chipAction(id, "delete")}
        onEmpty={() => prompt?.focus()}
      />
    {/if}
    <!-- Discussion mode: every Discussion that is active, waiting for its send or holding a typed message; above the panels so a pending permission card does not hide End and Cancel. -->
    <!-- The Discussion chunk loads with the first banner (an empty list renders nothing). -->
    {#if discussion}
      {@const banners = bannerDiscussions(discussionsAll.current, session.id)}
      {@const DiscussionBanners = banners.length ? discussionParts.current?.DiscussionBanners : undefined}
      {#if DiscussionBanners}
      <DiscussionBanners
        discussions={banners}
        queue={view.queue?.items}
        request={(m) => discussion.request({ ...m, sessionId: session.id })}
        {onNotice}
        onCancelQueued={(id) => chipAction(id, "edit")}
        onTakeBack={(text) => (takeBack = { key: pendingKey(), text, images: [] })}
      />
      {/if}
    {/if}
    {#if watched?.waiting.length}
      <AssistantWatchedRequests waiting={watched.waiting} list={watched.list} {onRespond} onAnswer={(id, a, c) => onAnswer(id, a, c)} onOpenSession={watched.onOpenSession} />
    {/if}
    {#if (permission || (question && !question.detached)) && onAside && !aside}<AsideAsk {onAside} {insert} {onInserted} />{/if}
    <!-- A coordinator's detached question (GH-851) holds no turn: the prompt box stays under its card, so /clear and other prompts still go (GH-1077). -->
    {#if !permission && question?.detached}
      {#key question.id}
        <QuestionPanel part={question} onAnswer={(a, c) => onAnswer(question.requestId, a, c)} onDismiss={() => onAnswer(question.requestId, {}, {})} mode={modePicker} />
      {/key}
    {/if}
    {#if permission}
      {#key permission.id}
        <PermissionPanel part={permission} onRespond={(a) => onRespond(permission.requestId, a)} mode={modePicker} onStop={onInterrupt} />
      {/key}
    {:else if question && !question.detached}
      {#key question.id}
        <QuestionPanel part={question} onAnswer={(a, c) => onAnswer(question.requestId, a, c)} onDismiss={onInterrupt} mode={modePicker} />
      {/key}
    {:else if current}
      <NotPromptable {view} run={current} onOpen={onOpenRun} onStop={stopRun} stopping={!!stopOf && !stopOf.error} error={stopOf?.error} />
    {:else}
      {#if interrupted !== undefined && view.state !== "running"}<InterruptedDock onResume={() => onResume?.()} onDismiss={() => onClearInterrupted?.()} />{/if}
      {#if view.continueAt !== undefined}<ContinueDock at={view.continueAt} onCancel={() => onCancelContinue?.()} />{/if}
      <AddonBands sessionId={session.id} session={view} />
      <PromptBox
        draftKey={session.id}
        pasteTag={pasteTagId(session.id)}
        cwd={session.cwd}
        commands={view.commands}
        {onDialog}
        {extraCommands}
        onAside={off ? undefined : onAside}
        onQuickCompact={off ? undefined : onQuickCompact}
        {models}
        modelFooter={modelsError !== undefined || onModelsConnect ? { error: modelsError, onRetry: () => onModelsRetry?.(), onConnect: onModelsConnect } : undefined}
        model={view.model ?? session.model}
        {onModel}
        effort={view.effort ?? session.effort}
        {onEffort}
        mode={modeNow}
        modes={modesNow}
        {caps}
        {onMode}
        settingsDisabled={!!off}
        agent={view.agent ?? session.agent}
        agentList={view.agents}
        subagents={view.subagents}
        {onAgent}
        agentsFailed={view.agentsFailed}
        {onRetryAgents}
        {onUpload}
        {onColdSetting}
        onPrompt={(text, images, cold) =>
          (endsDiscussion(text) ? carryToDiscussion(text, images) : cold ? onPrompt(text, images, cold) : onPrompt(text, images)).then((r) => {
            // /undo (OpenCode): the reply carries the undone prompt; it goes back into the box as the rewind panel's does.
            const d = (r as PromptResult | undefined)?.draft;
            if (d) draft = d;
            return r;
          })}
        onQueue={off || !onQueue ? undefined : ((text, images) => (endsDiscussion(text) ? carryToDiscussion(text, images).then(() => undefined) : onQueue(text, images)))}
        {takeBack}
        onTaken={() => ((takeBack = undefined), (draft = undefined))}
        onBash={caps.shell ? onBash : undefined}
        {onSearch}
        insert={treeDrop ?? insert}
        onInserted={() => (treeDrop !== undefined ? (treeDrop = undefined) : onInserted())}
        {treeRing}
        {draft}
        state={connected ? (turnRunning ? (view.state as "running" | "needs_input") : shellRunning || backgroundOnly ? "running" : "idle") : "disconnected"}
        {onInterrupt}
        usage={view.contextUsage}
        stats={totals(view)}
        todos={showTodoDock(view.state, view.todos, false) ? view.todos : undefined}
        blocked={off ?? (view.externalTurn ? t("app.prompt.blockedCli") : quickCompacting ? t("app.prompt.blockedCompacting") : isClearing ? t("app.prompt.blockedClearing") : undefined)}
        queueing={!off && !view.externalTurn && isClearing}
        blockedIcon={off ? offIcon : !view.externalTurn && isClearing ? blockedIcon : undefined}
        agents={agentsButton}
        label={t("app.prompt.label")}
        bind:inputRef={prompt}
        placeholder={isPhone.current
          ? turnRunning
            ? t("app.prompt.working", { engine: engineName(engine) })
            : t("app.prompt.ask", { engine: engineName(engine) })
          : turnRunning
            ? onQueue
              ? t(sendModeSetting.current === "queue" || caps.steering === false ? "app.prompt.workingQueue" : "app.prompt.workingSteerQueue", { engine: engineName(engine) })
              : t("app.prompt.workingSteer", { engine: engineName(engine) })
            : t("app.prompt.askFull", { engine: engineName(engine) })}
      />
    {/if}
    <StatusBar {view} git={onGitStatus} {onShells} sessionId={session.id} />
  </div>
</div>

{#snippet blockedIcon()}
  <LoaderCircleIcon aria-hidden="true" class="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" />
{/snippet}

{#snippet offIcon()}
  <PowerOffIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
{/snippet}

{#snippet agentsButton()}
  <AgentsButton {view} onOpen={onOpenRun} />
{/snippet}
