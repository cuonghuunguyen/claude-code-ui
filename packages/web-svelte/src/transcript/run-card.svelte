<script lang="ts">
  // Run card (docs/spec.md "Inline tasks (GH-734)"): one collapsible card for a nested agent run, shared by inline tasks and later Fork runs (GH-718).
  // Header: status, label, summary, `model · turns · tokens`, Stop while running. Body: a collapsed "N steps" disclosure (the run's child parts), the result, the changed files.
  // `openRun`, `runMeta`: @web/run-meta.ts. `duration`: @web/agents-runs.ts.
  import type { Snippet } from "svelte";
  import type { ToolStatus } from "@claude-ui/protocol";
  import Layers from "@lucide/svelte/icons/layers";
  import SquareArrowOutUpRight from "@lucide/svelte/icons/square-arrow-out-up-right";
  import Square from "@lucide/svelte/icons/square";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { cn } from "@web/lib/utils";
  import { runMeta } from "@web/run-meta.ts";
  import type { InlineTokens } from "@web/tools.ts";
  import { ToolChevron, ToolContent, ToolHeader, type ToolState } from "@/components/ai-elements/tool";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
  import { SessionEngineContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import ToolCardBackgroundButton from "./tool-card-background-button.svelte";
  import { useExpanded } from "./tool-card.svelte.ts";

  interface Props {
    /** Expand-state key; the tool call id. */
    id: string;
    /** Card title: "Inline task", later "Fork". */
    label: string;
    /** One line after the label (truncated). */
    summary: string;
    status: ToolStatus;
    model?: string;
    usage?: InlineTokens;
    /** Run time, last in the meta (`3m 05s`). */
    elapsed?: string;
    turns?: { used: number; max?: number };
    filesChanged?: string[];
    /** Shown in the body below the steps (the result text, notes). */
    result?: Snippet;
    /** The run's child timeline. */
    steps: Snippet;
    stepCount: number;
    /** False: the run has no child parts although it ended (daemon restart): the steps section says so. Default true. */
    stepsKept?: boolean;
    /** Stop button while the run is pending or running; a rejection shows as an alert. */
    onCancel?: () => void | Promise<unknown>;
    /** A step waits for a permission answer: card and steps are held open. */
    awaiting?: boolean;
    /** Started with run_in_background (GH-1075): a Background badge in the header while it runs, and Stop asks first. */
    background?: boolean;
    /** Move to background (GH-1075): the Run in background button while the run is a foreground run; a rejection shows as an alert. */
    onBackground?: () => Promise<unknown>;
    /** Opens the run's subagent view (Open button right of the header, as on a subagent group). */
    onOpen?: () => void;
  }

  let { id, label, summary, status, model, usage, elapsed, turns, filesChanged = [], result, steps, stepCount, stepsKept = true, onCancel, awaiting, onOpen, background, onBackground }: Props = $props();

  const STATE: Record<ToolStatus, ToolState> = {
    pending: "input-streaming",
    running: "input-available",
    done: "output-available",
    error: "output-error",
    denied: "output-denied",
    stopped: "output-denied",
  };
  const FOCUS = "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info";

  const engineRef = SessionEngineContext.get();
  const engine = $derived(ENGINE_NAME[engineRef.current]);
  const meta = $derived(runMeta({ model, turns, usage, elapsed }));
  const active = $derived(status === "running" || status === "pending");
  let stop = $state<{ pending: boolean; error?: string }>();
  let confirm = $state(false);
  let moving = $state<{ error?: string }>();
  const card = useExpanded(
    () => id,
    () => !!awaiting,
  );
  const stepsOpen = useExpanded(
    () => `${id}:steps`,
    () => !!awaiting,
  );
  const lost = $derived(stepCount === 0 && !stepsKept);
  const doStop = () => {
    stop = { pending: true };
    Promise.resolve(onCancel!()).then(
      () => (stop = undefined),
      (e: Error) => (stop = { pending: false, error: e.message }),
    );
  };
</script>

{#snippet metaText()}
  <span data-testid="run-meta" class="text-muted-foreground text-xs tabular-nums max-md:hidden">{meta}</span>
{/snippet}

<Collapsible
  data-testid="run-card"
  data-run-id={id}
  data-status={status}
  class={cn("group not-prose w-full", "min-w-0")}
  bind:open={() => card.open, (next) => card.onOpenChange(next)}
>
  <div class="flex items-center gap-1">
    <ToolHeader
      type="dynamic-tool"
      toolName={label}
      state={awaiting ? "approval-requested" : STATE[status]}
      statusLabel={awaiting ? undefined : status === "stopped" ? t("session.toolCard.stopped") : undefined}
      {summary}
      meta={meta ? metaText : undefined}
      class="min-w-0 flex-1"
    />
    {#if background}
      <span data-testid="run-background" class="flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-muted-foreground text-xs">
        <Layers aria-hidden="true" class="size-3" />
        {t("session.run.background")}
      </span>
    {/if}
    {#if active && onBackground}
      <ToolCardBackgroundButton
        pending={!!moving && !moving.error}
        onClick={() => {
          moving = {};
          onBackground().catch((e: Error) => (moving = { error: e.message }));
        }}
      />
    {/if}
    {#if active && onCancel}
      <button
        type="button"
        data-testid="run-stop"
        aria-label={t("session.run.stop", { label, summary })}
        title={t("session.run.stop", { label, summary })}
        disabled={stop?.pending}
        class={cn("flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:cursor-default disabled:opacity-50 max-md:size-11 pointer-coarse:size-11", FOCUS)}
        onclick={background ? () => (confirm = true) : doStop}
      >
        <Square aria-hidden="true" class="size-3.5" />
      </button>
    {/if}
    {#if onOpen}
      <button
        type="button"
        data-testid="run-open"
        aria-label={t("session.toolCard.openSubagentLabel", { description: summary })}
        title={t("session.toolCard.openSubagent")}
        class={cn("flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground max-md:size-11 pointer-coarse:size-11", FOCUS)}
        onclick={onOpen}
      >
        <SquareArrowOutUpRight aria-hidden="true" class="size-4" />
      </button>
    {/if}
  </div>
  <!-- Narrow screens: the header has no room for the meta, so it wraps on its own row. -->
  {#if meta}
    <p data-testid="run-meta-compact" class="flex flex-wrap gap-x-2 px-3 pb-1 text-muted-foreground text-xs tabular-nums [overflow-wrap:anywhere] md:hidden">
      {meta}
    </p>
  {/if}
  {#if background && onCancel}
    <ConfirmDialog
      open={confirm}
      title={t("session.run.stopTitle")}
      description={t("session.run.stopBody", { summary, engine })}
      confirm={t("session.run.stopConfirm")}
      destructive
      testId="run-stop"
      onCancel={() => (confirm = false)}
      onConfirm={() => {
        confirm = false;
        doStop();
      }}
    />
  {/if}
  {#if onBackground && moving?.error}
    <p role="alert" data-testid="run-in-background-error" class="px-3 pb-1 text-destructive text-xs [overflow-wrap:anywhere]">
      {t("session.toolCard.backgroundFailed", { error: moving.error })}
    </p>
  {/if}
  {#if stop?.error}
    <p role="alert" data-testid="run-stop-error" class="px-3 pb-1 text-destructive text-xs [overflow-wrap:anywhere]">
      {t("session.run.stopFailed", { error: stop.error })}
    </p>
  {/if}
  <ToolContent class="min-w-0 space-y-2 border-l-2 pl-3">
    {#if lost}
      <p data-testid="run-steps-note" class="text-muted-foreground text-xs">
        {t("session.run.stepsNotKept")}
      </p>
    {:else if stepCount > 0 || awaiting}
      <Collapsible data-testid="run-steps" bind:open={() => stepsOpen.open, (next) => stepsOpen.onOpenChange(next)}>
        <CollapsibleTrigger
          data-testid="run-steps-toggle"
          class={cn("group/steps flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md text-left text-muted-foreground text-xs hover:bg-muted/50 pointer-coarse:min-h-11", FOCUS)}
        >
          <span>{t("session.run.steps", { count: stepCount })}</span>
          <ToolChevron />
        </CollapsibleTrigger>
        <CollapsibleContent class="min-w-0 space-y-1 pt-1">{@render steps()}</CollapsibleContent>
      </Collapsible>
    {/if}
    {@render result?.()}
    {#if filesChanged.length > 0}
      <div data-testid="run-files" class="min-w-0 text-xs [overflow-wrap:anywhere]">
        <p class="text-muted-foreground">{t("session.run.filesChanged", { count: filesChanged.length })}</p>
        <ul class="font-mono">
          {#each filesChanged as f (f)}
            <li>{f}</li>
          {/each}
        </ul>
      </div>
    {/if}
  </ToolContent>
</Collapsible>
