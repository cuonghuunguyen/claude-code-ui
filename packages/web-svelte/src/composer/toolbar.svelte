<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ModelInfo, EngineCapabilities, Effort, PermissionMode, AgentInfo, ContextUsage } from "@claude-ui/protocol";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import type { Totals } from "@web/status-totals.ts";
  import type { SendMode } from "@web/send-mode.ts";
  import { count, offer } from "@web/recommendations.ts";
  import { DEFAULT_AGENT, GHOST, shortModel } from "@web/toolbar-logic.ts";
  import { effortOptions } from "@web/toolbar-options.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { phone as phoneRune } from "@/lib/runes/narrow.svelte";
  import type { ChooserItem, ModelFooterProps, PickerRequest, SendState } from "./toolbar.types.ts";
  import AgentPicker from "./toolbar-agent-picker.svelte";
  import ContextMeter from "./context-meter.svelte";
  import EffortPicker from "./toolbar-effort-picker.svelte";
  import ModelChooser from "./toolbar-model-chooser.svelte";
  import ModelFooter from "./toolbar-model-footer.svelte";
  import ModePicker from "./toolbar-mode-picker.svelte";
  import SendButton from "./toolbar-send-button.svelte";
  import SettingsChip from "./toolbar-settings-chip.svelte";

  /** Prompt box toolbar (OpenCode prompt input v2): attach, model, effort, permission mode; context meter, send / stop on the right. */
  interface Props {
    /** The settings of the session (model, effort, mode, agent) cannot be changed now. */
    settingsDisabled?: boolean;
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
    onMode: (mode: PermissionMode) => unknown;
    /** OpenCode agents (Engine flag `agents`): the agent the session runs as, the primary agents to choose from, the choice. The chooser shows when the list is not empty. */
    agent?: string;
    agentList?: AgentInfo[];
    onAgent?: (agent: string) => void;
    /** The agent list failed to load: the chooser offers a retry. */
    agentsFailed?: boolean;
    onRetryAgents?: () => void;
    onAttach: (files: File[]) => void;
    /** Microphone button, left of Send (prototype). */
    voice?: Snippet;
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
    /** A slash command asks a chooser or the context meter to open (GH-1310). */
    openPicker?: PickerRequest;
    /** Where the focus goes when what a slash command opened closes. */
    returnFocus?: () => HTMLElement | null;
  }

  let { settingsDisabled, models: modelList, modelFooter, caps, model, onModel, effort: effortProp, onEffort, mode, modes, onMode, agent, agentList, onAgent, agentsFailed, onRetryAgents, onAttach, voice, agents, usage, stats, state: sendState, hasInput, onSend, onQueue, sendMode, shell, onStop, onFocusLost, openPicker, returnFocus }: Props = $props();

  let file: HTMLInputElement | null = $state(null);
  const phone = phoneRune();
  // Keep the current value selectable while the list loads or if it is not in the list.
  const models = $derived<ModelInfo[]>(modelList.some((m) => m.value === model) ? modelList : [{ value: model, displayName: model, description: "" }, ...modelList]);
  const efforts = $derived(effortOptions(modelList, model, caps));
  const showAgents = $derived(!!onAgent && !!caps?.agents);
  const effort = $derived(efforts.includes(effortProp) ? effortProp : "default");
  const modelItems = $derived<ChooserItem<string>[]>(
    models.map((m) => ({
      value: m.value,
      label: m.displayName,
      description: m.description,
      group: m.group,
      trigger: shortModel(m.displayName) === m.displayName ? undefined : { short: shortModel(m.displayName), shortClass: "sm:hidden", long: m.displayName, longClass: "max-sm:hidden" },
    })),
  );
</script>

{#snippet footer(close: () => void)}
  {#if modelFooter}<ModelFooter error={modelFooter.error} onRetry={modelFooter.onRetry} onConnect={modelFooter.onConnect} {close} />{/if}
{/snippet}

<!-- Phone (below sm): one row, attach, settings chip, agents, then the context ring and send on the right (GH-166). -->
<div class="@container flex items-end gap-1 px-2 py-2 pointer-coarse:gap-2 pointer-coarse:py-1" data-testid="prompt-toolbar" data-part="prompt-toolbar">
  <!-- flex-wrap: on a narrow screen a chooser moves to the next row at its full width; nothing shrinks away the model name. -->
  <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1 pointer-coarse:gap-2 max-sm:flex-nowrap">
    <button
      type="button"
      aria-label={t("app.toolbar.attach")}
      title={t("app.toolbar.attach")}
      data-testid="attach"
      class="{GHOST} flex w-7 shrink-0 items-center justify-center px-0! pointer-coarse:w-11"
      onclick={() => (offer("filePaste", { n: count("attach") }), file?.click())}
    >
      <PlusIcon class="size-4" />
    </button>
    <!-- No `accept`: any file; on a phone this opens the native picker (camera, photos, files). -->
    <input
      bind:this={file}
      type="file"
      multiple
      hidden
      data-testid="attach-input"
      onchange={(e) => {
        const input = e.currentTarget;
        const files = [...(input.files ?? [])];
        input.value = "";
        if (files.length) onAttach(files);
      }}
    />
    {#if phone.current}
      <SettingsChip
        {models}
        {model}
        {mode}
        {modes}
        {onMode}
        {onModel}
        {onEffort}
        {efforts}
        {effort}
        {modelItems}
        {showAgents}
        {agent}
        {agentList}
        {onAgent}
        {agentsFailed}
        {onRetryAgents}
        modelFooter={modelFooter ? footer : undefined}
        openSeq={openPicker && openPicker.which !== "context" ? openPicker.seq : undefined}
        {returnFocus}
        disabled={settingsDisabled}
      />
    {:else}
      {#if showAgents}<AgentPicker disabled={settingsDisabled} agent={agent ?? DEFAULT_AGENT} agents={agentList ?? []} onAgent={onAgent!} onRetry={agentsFailed ? onRetryAgents : undefined} openSeq={openPicker?.which === "agents" ? openPicker.seq : undefined} {returnFocus} />{/if}
      <ModePicker disabled={settingsDisabled} {mode} {modes} {onMode} cycles={!showAgents} openSeq={openPicker?.which === "permissions" ? openPicker.seq : undefined} {returnFocus} />
      <ModelChooser disabled={settingsDisabled} label={t("app.toolbar.model")} testId="session-model" value={model} onChange={onModel} items={modelItems} class="max-w-55" footer={modelFooter ? footer : undefined} openSeq={openPicker?.which === "models" ? openPicker.seq : undefined} {returnFocus} />
      {#if efforts.length > 0}<EffortPicker disabled={settingsDisabled} {efforts} {effort} {onEffort} openSeq={openPicker?.which === "variants" ? openPicker.seq : undefined} {returnFocus} />{/if}
    {/if}
    {@render agents?.()}
  </div>
  <div class="flex items-end gap-1 pointer-coarse:gap-2">
    {#if usage}<ContextMeter {usage} {stats} openSeq={openPicker?.which === "context" ? openPicker.seq : undefined} {returnFocus} />{/if}
    {@render voice?.()}
    <SendButton steering={caps?.steering !== false} state={sendState} {hasInput} {onSend} {onQueue} {sendMode} {shell} {onStop} {onFocusLost} />
  </div>
</div>
