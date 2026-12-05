<script lang="ts">
  import type { Snippet } from "svelte";
  import type { SlashCommand, ModelInfo, Effort, PermissionMode, EngineCapabilities, AgentInfo, ContextUsage, TodoItem } from "@claude-ui/protocol";
  import type { DialogName } from "@web/commands.ts";
  import type { Totals } from "@web/status-totals.ts";
  import type { ModelFooterProps, SendState } from "./toolbar.types.ts";

  interface Props {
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
    agents?: Snippet;
    label: string;
    placeholder: string;
    autoFocus?: boolean;
    disabled?: boolean;
    /** Why nothing is sent now (a terminal CLI turn runs): shown above the box; the text stays and Send is off. */
    blocked?: string;
    /** Icon of the blocked dock; default the terminal icon. */
    blockedIcon?: Snippet;
    /** The block is a wait the app queues sends through (a /clear running): Enter sends the prompt, the app holds it. */
    queueing?: boolean;
    inputRef?: HTMLTextAreaElement | null /* bindable: ref -> $bindable element */;
  }

  let { cwd, commands, models, modelFooter, model, onModel, effort, onEffort, mode, modes, caps, onMode, agent, agentList, subagents, onAgent, agentsFailed, onRetryAgents, onUpload, onPrompt, onQueue, takeBack, onTaken, onBash, onSearch, insert, onInserted, treeRing, draft, draftKey, pasteTag, state, onInterrupt, usage, stats, todos, agents, label, placeholder, autoFocus, disabled, blocked, blockedIcon, queueing, inputRef = $bindable(), onDialog, onAside, onQuickCompact }: Props = $props();
  void [cwd, commands, models, modelFooter, model, onModel, effort, onEffort, mode, modes, caps, onMode, agent, agentList, subagents, onAgent, agentsFailed, onRetryAgents, onUpload, onPrompt, onQueue, takeBack, onTaken, onBash, onSearch, insert, onInserted, treeRing, draft, draftKey, pasteTag, state, onInterrupt, usage, stats, todos, agents, label, placeholder, autoFocus, disabled, blocked, blockedIcon, queueing, inputRef, onDialog, onAside, onQuickCompact];
</script>

<div data-stub="prompt-box"></div>
