<script lang="ts">
  import type { AgentLinks } from "@web/workers.ts";
  import type { SearchHit, SessionInfo, ModelInfo, PermissionMode, Effort, RewindPreview, RewindMode, GitStatus } from "@claude-ui/protocol";
  import type { PointDraft } from "@web/aside.ts";
  import type { SessionView } from "@web/store.ts";
  import type { Pending } from "@web/optimistic.ts";
  import type { MediaLoader } from "@web/media.ts";
  import type { DialogName } from "@web/commands.ts";
  import type { ArtifactPreviewLoader } from "./artifact-tab.types.ts";
  import type { PermissionAnswer } from "../composer/permission.types.ts";

  interface Props {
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
  }

  let { active, place, coordinator, scrollKey, run, onOpenRun, links, onOpenSession, onStopRun, onBackgroundShell, canMoveInline, onAllowDenied, onAlwaysAllowDenied, onLocalSettingsFile, insert, onInserted, rewindTo, onRewindShown, revealHit, onRevealShown, revealBack, onBackRevealed, revealRun, onRunRevealed, onBack, onDiscussion, onDiscussStart, onOpenPoint, onNotice, onLoadOlder, loadingOlder, session, view, pending, models, modelsError, onModelsRetry, onModelsConnect, onModel, onMode, onAgent, onRetryAgents, onEffort, onUpload, onPrompt, onQueue, onDequeue, onSendQueued, onBash, onSearch, onInterrupt, onCancelContinue, onRewindPreview, onRewind, onMedia, onFileImage, onArtifactPreview, onArtifactTab, onRespond, onAnswer, connected, onGitStatus, onDialog, onShells, onAside, onQuickCompact, quickCompacting, aside, docked, signalOnly }: Props = $props();
  void [active, place, coordinator, scrollKey, run, onOpenRun, links, onOpenSession, onStopRun, onBackgroundShell, canMoveInline, onAllowDenied, onAlwaysAllowDenied, onLocalSettingsFile, insert, onInserted, rewindTo, onRewindShown, revealHit, onRevealShown, revealBack, onBackRevealed, revealRun, onRunRevealed, onBack, onDiscussion, onDiscussStart, onOpenPoint, onNotice, onLoadOlder, loadingOlder, session, view, pending, models, modelsError, onModelsRetry, onModelsConnect, onModel, onMode, onAgent, onRetryAgents, onEffort, onUpload, onPrompt, onQueue, onDequeue, onSendQueued, onBash, onSearch, onInterrupt, onCancelContinue, onRewindPreview, onRewind, onMedia, onFileImage, onArtifactPreview, onArtifactTab, onRespond, onAnswer, connected, onGitStatus, onDialog, onShells, onAside, onQuickCompact, quickCompacting, aside, docked, signalOnly];
</script>

<div data-stub="session-pane"></div>
