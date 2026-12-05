<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ModelInfo, EngineCapabilities, Effort, PermissionMode, AgentInfo, ContextUsage } from "@claude-ui/protocol";
  import type { Totals } from "@web/status-totals.ts";
  import type { SendMode } from "@web/send-mode.ts";
  import type { ModelFooterProps, SendState } from "./toolbar.types.ts";

  interface Props {
    models: ModelInfo[];
    /** OpenCode's model list: a footer in the model picker with the link to its providers and, after a failed load, the error with Retry (GH-679). */
    modelFooter?: ModelFooterProps;
    /** The session's Engine flags; none (new-session draft) = all. */
    caps?: EngineCapabilities;
    model: string;
    onModel: (model: string) => void;
    effort: Effort;
    onEffort: (effort: Effort) => void;
    mode: PermissionMode;
    modes: PermissionMode[];
    onMode: (mode: PermissionMode) => void;
    /** OpenCode agents (Engine flag `agents`): the agent the session runs as, the primary agents to choose from, the choice. The chooser shows when the list is not empty. */
    agent?: string;
    agentList?: AgentInfo[];
    onAgent?: (agent: string) => void;
    /** The agent list failed to load: the chooser offers a retry. */
    agentsFailed?: boolean;
    onRetryAgents?: () => void;
    onAttach: (files: File[]) => void;
    /** Agents button (session view), after the choosers. */
    agents?: Snippet;
    /** Context window meter left of send; hidden until the session reports its usage. */
    usage?: ContextUsage;
    /** Session token totals for the context breakdown. */
    stats?: Totals;
    /** What the send button shows: the session state, or `disconnected` while the daemon is unreachable. */
    state: SendState;
    /** Text or images are in the prompt box: idle it sends, during a turn it steers (or queues, see `sendMode`). */
    hasInput: boolean;
    onSend: () => void;
    /** Given (session view): while a turn runs and the box has input, queues the message (GH-77); the send button does it when `sendMode` is queue. */
    onQueue?: () => void;
    /** What Enter and the send button do while a turn runs and `onQueue` is given: the Sending setting. */
    sendMode?: SendMode;
    /** Bash mode: the send button queues a shell command (no steer). */
    shell?: boolean;
    onStop: () => void;
    /** The focused send button became disabled (stopped or sent from the keyboard, disconnected): focus goes back to the prompt box. */
    onFocusLost: () => void;
  }

  let { models, modelFooter, caps, model, onModel, effort, onEffort, mode, modes, onMode, agent, agentList, onAgent, agentsFailed, onRetryAgents, onAttach, agents, usage, stats, state, hasInput, onSend, onQueue, sendMode, shell, onStop, onFocusLost }: Props = $props();
  void [models, modelFooter, caps, model, onModel, effort, onEffort, mode, modes, onMode, agent, agentList, onAgent, agentsFailed, onRetryAgents, onAttach, agents, usage, stats, state, hasInput, onSend, onQueue, sendMode, shell, onStop, onFocusLost];
</script>

<div data-stub="toolbar"></div>
