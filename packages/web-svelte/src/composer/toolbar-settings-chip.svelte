<script lang="ts">
  import type { AgentInfo, Effort, ModelInfo, PermissionMode } from "@claude-ui/protocol";
  import { untrack, type Snippet } from "svelte";
  import { DEFAULT_AGENT, GHOST, agentLabel, shortModel } from "@web/toolbar-logic.ts";
  import { EFFORT_LABEL } from "@web/toolbar-options.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
  import AgentPicker from "./toolbar-agent-picker.svelte";
  import EffortPicker from "./toolbar-effort-picker.svelte";
  import ModelChooser from "./toolbar-model-chooser.svelte";
  import ModePicker from "./toolbar-mode-picker.svelte";
  import { MODE_LABEL } from "./toolbar-mode-label.ts";
  import type { ChooserItem } from "./toolbar.types.ts";

  /** Phone toolbar (GH-166): mode, model and effort behind one chip, so the toolbar is one row. The chip always shows the permission mode (Plan and Bypass matter for safety); the popover stacks the three choosers. */
  interface Props {
    modelFooter?: Snippet<[() => void]>;
    models: ModelInfo[];
    model: string;
    mode: PermissionMode;
    modes: PermissionMode[];
    onMode: (m: PermissionMode) => unknown;
    onModel: (m: string) => void;
    onEffort: (e: Effort) => void;
    efforts: Effort[];
    effort: Effort;
    modelItems: ChooserItem<string>[];
    showAgents: boolean;
    agent?: string;
    agentList?: AgentInfo[];
    onAgent?: (a: string) => void;
    agentsFailed?: boolean;
    onRetryAgents?: () => void;
    /** `/model`, `/effort`, `/permissions`, `/agents`: each new number opens the popup that stacks the choosers. */
    openSeq?: number;
    /** Where the focus goes when a popup a slash command opened closes (default: its trigger). */
    returnFocus?: () => HTMLElement | null;
    disabled?: boolean;
  }

  let { modelFooter, models, model, mode, modes, onMode, onModel, onEffort, efforts, effort, modelItems, showAgents, agent = DEFAULT_AGENT, agentList = [], onAgent, agentsFailed, onRetryAgents, openSeq, disabled, returnFocus }: Props = $props();
  const Mode = $derived(MODE_LABEL[mode].Icon);
  const name = $derived(models.find((m) => m.value === model)?.displayName ?? model);
  const visible = $derived(`${showAgents ? `${agentLabel(agent)} · ` : ""}${t(MODE_LABEL[mode].short)} · ${shortModel(name)}`);
  // The name starts with the visible text (WCAG 2.5.3), then lists every setting the chip opens.
  const label = $derived(
    `${t("app.toolbar.sessionSettingsLabel", { visible, mode: t(MODE_LABEL[mode].label), model: name })}${efforts.length ? t("app.toolbar.sessionSettingsEffort", { effort: t(EFFORT_LABEL[effort]) }) : ""}${showAgents ? t("app.toolbar.sessionSettingsAgent", { agent: agentLabel(agent) }) : ""}`,
  );
  let open = $state(false);
  // Only a request that arrives after this mounted opens it: a chooser that mounts again (model change, layout switch) must not open by itself.
  let seen = untrack(() => openSeq);
  let byCommand = $state(false);
  $effect(() => {
    if (openSeq !== undefined && openSeq !== seen) untrack(() => ((seen = openSeq), (byCommand = true), (open = true)));
  });
  const wide = "w-full max-w-none justify-start max-sm:h-11!";
</script>

<Popover bind:open>
  <PopoverTrigger aria-label={label} title={label} data-testid="session-settings" onpointerdown={() => (byCommand = false)} class="{GHOST} flex min-w-0 shrink items-center">
    <Mode aria-hidden="true" class="size-4 shrink-0" />
    <span class="truncate">{visible}</span>
  </PopoverTrigger>
  <PopoverContent
    side="top"
    align="start"
    sideOffset={6}
    positionerClass="z-50"
    finalFocus={byCommand ? () => returnFocus?.() : undefined}
    data-testid="session-settings-popup"
    aria-label={t("app.toolbar.sessionSettings")}
    class="flex w-64 max-w-[calc(100vw-16px)] origin-(--transform-origin) flex-col gap-1 rounded-2xl border bg-popover p-1 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
  >
    {#if showAgents}<AgentPicker {agent} agents={agentList} onAgent={onAgent!} onRetry={agentsFailed ? onRetryAgents : undefined} shortcut={false} class={wide} {disabled} />{/if}
    <ModePicker {mode} {modes} {onMode} shortcut={false} class={wide} {disabled} />
    <ModelChooser label={t("app.toolbar.model")} testId="session-model" value={model} onChange={onModel} items={modelItems} class={wide} {disabled} footer={modelFooter} />
    {#if efforts.length > 0}<EffortPicker {efforts} {effort} {onEffort} class={wide} {disabled} />{/if}
  </PopoverContent>
</Popover>
