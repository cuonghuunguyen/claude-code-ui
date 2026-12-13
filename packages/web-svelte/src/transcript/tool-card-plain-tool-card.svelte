<script lang="ts">
  import type { ToolCall } from "@web/store.ts";
  import { t as tr } from "@web/i18n.ts";
  import { cardTarget } from "@web/viewer.ts";
  import { ARTIFACT_TOOLS, artifactSummary, diffStats, readRange, terminalSummary, terminalTool, todoItems, todoSummary, toolSummary } from "@web/tools.ts";
  import { field, label, openLabel, STATE } from "@web/tool-card-logic.ts";
  import { Tool, ToolContent, ToolHeader } from "@/components/ai-elements/tool";
  import { AllowDeniedContext, AlwaysAllowDeniedContext, BackgroundShellContext, CwdContext, InlineStepContext, PlanTabContext, ViewerContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import AllowAndRetryButton from "./tool-card-allow-and-retry-button.svelte";
  import AlwaysAllowButton from "./tool-card-always-allow-button.svelte";
  import AlwaysAllowPanel from "./tool-card-always-allow-panel.svelte";
  import AlwaysAllowedLabel from "./tool-card-always-allowed-label.svelte";
  import BackgroundButton from "./tool-card-background-button.svelte";
  import FileSummary from "./tool-card-file-summary.svelte";
  import OpenButton from "./tool-card-open-button.svelte";
  import PlanTabButton from "./tool-card-plan-tab-button.svelte";
  import ToolBody from "./tool-card-tool-body.svelte";
  import { useExpanded } from "./tool-card.svelte.ts";
  import type { ToolResult } from "./tool-card.types.ts";

  let { call, result, awaiting, plan }: { call: ToolCall; result?: ToolResult; awaiting?: boolean; plan?: string } = $props();
  const range = $derived(call.tool === "Read" ? readRange(call.input, result?.output) : "");
  const stats = $derived(diffStats(call.tool, call.input));
  const artifact = $derived(ARTIFACT_TOOLS.has(call.tool));
  const terminal = $derived(terminalTool(call.tool));
  // An Artifact publish names the long scratchpad file_path: the row shows the title instead.
  const todos = $derived(call.tool === "TodoWrite" ? todoItems(call.input) : []);
  const path = $derived(artifact ? "" : field(call.input, "file_path") || field(call.input, "notebook_path"));
  const openViewer = ViewerContext.get();
  const cwd = CwdContext.get();
  const target = $derived(openViewer && cardTarget(call, plan));
  const showPlan = PlanTabContext.get();
  const toBackground = BackgroundShellContext.get();
  const canBackground = $derived(!!toBackground && call.tool === "Bash" && call.status === "running" && call.shell === "foreground");
  let moving = $state<{ error?: string }>();
  const allowDenied = AllowDeniedContext.get();
  const autoDenied = $derived(call.status === "denied" && call.denial?.by === "classifier" ? call.denial : undefined);
  // A step inside an inline task (GH-791): its call is not in the main session and the run takes no follow-up message, so no retry.
  const inlineStep = InlineStepContext.get();
  const canAllow = $derived(!!allowDenied && !!autoDenied && !inlineStep.current);
  let allowing = $state<{ error?: string }>();
  // Always allow (GH-756): the inline panel, its pending scope and last error.
  const alwaysAllow = AlwaysAllowDeniedContext.get();
  const canAlways = $derived(canAllow && !!alwaysAllow && !autoDenied?.allowed);
  let always = $state<{ open: boolean; pending?: "session" | "local"; error?: string }>({ open: false });
  const busy = $derived((!!allowing && !allowing.error) || !!always.pending);
  const exp = useExpanded(() => call.id, () => !!awaiting && !stats);
  const summaryText = $derived(todos.length ? todoSummary(todos) : artifact ? artifactSummary(call.tool, call.input) : terminal ? terminalSummary(terminal, call.input, result?.output) : toolSummary(call.input));
  const withActions = $derived(!!target || canBackground || canAllow);

  const allow = () => {
    allowing = {};
    // Success: the daemon re-emits the part with denial.allowed, which swaps the label.
    allowDenied!(call.toolUseId).then(
      () => (allowing = undefined),
      (e: Error) => (allowing = { error: e.message }),
    );
  };
  const toBg = () => {
    moving = {};
    toBackground!(call.toolUseId).catch((e: Error) => (moving = { error: e.message }));
  };
  const pick = (scope: "session" | "local") => {
    always = { open: true, pending: scope };
    // Success: the daemon re-emits the part with denial.always, which swaps the header and closes the panel.
    alwaysAllow!(call.toolUseId, scope).then(
      () => (always = { open: false }),
      (e: Error & { code?: string }) =>
        (always = {
          open: true,
          error:
            e.code === "ignored_in_auto"
              ? tr("session.toolCard.alwaysAllowIgnored", { rule: autoDenied!.rule ?? "", why: e.message })
              : e.code === "rule_saved"
                ? tr("session.toolCard.alwaysAllowSavedNotRetried", { rule: autoDenied!.rule ?? "", error: e.message })
                : tr("session.toolCard.alwaysAllowFailed", { error: e.message }),
        }),
    );
  };
</script>

{#snippet fileSummary()}<FileSummary {path} {range} />{/snippet}
{#snippet diffMeta()}
  <!-- No whitespace between the spans: JSX drops it in React, Svelte would render a space. -->
  <span data-testid="diff-stats" class="font-mono text-xs"><span class="text-success">+{stats!.added}</span><span class="ml-1 text-destructive">-{stats!.removed}</span></span>
{/snippet}
{#snippet header()}
  <ToolHeader
    class={withActions ? "min-w-0 flex-1" : undefined}
    type="dynamic-tool"
    toolName={call.tool}
    state={awaiting ? "approval-requested" : STATE[call.status]}
    statusLabel={awaiting ? undefined : label(call.status)}
    title={call.editedByUser ? t("session.toolCard.editedByYou", { tool: call.tool }) : undefined}
    summary={path ? fileSummary : summaryText}
    tooltip={path || undefined}
    meta={stats ? diffMeta : undefined}
  />
{/snippet}

<Tool data-testid="tool-card" data-part="tool-card" data-status={call.status} open={exp.open} onOpenChange={exp.onOpenChange}>
  {#if withActions}
    <div class="group/head flex items-center gap-1">
      {@render header()}
      {#if canAllow && autoDenied}
        {#if autoDenied.always}
          <AlwaysAllowedLabel scope={autoDenied.always} />
        {:else}
          <AllowAndRetryButton allowed={!!autoDenied.allowed} pending={busy} onClick={allow} />
        {/if}
      {/if}
      {#if canAlways && autoDenied && !autoDenied.always}
        <AlwaysAllowButton open={always.open} disabled={busy} onClick={() => (always = { open: !always.open, error: undefined, pending: always.pending })} />
      {/if}
      {#if canBackground}
        <BackgroundButton pending={!!moving && !moving.error} onClick={toBg} />
      {/if}
      {#if call.tool === "ExitPlanMode" && target && target.kind === "plan" && showPlan}<PlanTabButton onOpen={showPlan} />{/if}
      {#if target && openViewer}<OpenButton {target} onOpen={openViewer} label={openLabel(target, stats, cwd.current)} />{/if}
    </div>
  {:else}
    {@render header()}
  {/if}
  {#if canBackground && moving?.error}
    <p role="alert" data-testid="run-in-background-error" class="px-3 pb-2 text-xs text-destructive">
      {t("session.toolCard.backgroundFailed", { error: moving.error })}
    </p>
  {/if}
  {#if autoDenied}
    <!-- Outside the collapsible body: the reason is what the user weighs before Allow and retry. -->
    <p data-testid="auto-mode-denial" class="break-words px-3 pb-2 text-xs text-muted-foreground">
      {autoDenied.reason ? t("session.toolCard.deniedByAutoModeReason", { reason: autoDenied.reason }) : t("session.toolCard.deniedByAutoMode")}
    </p>
  {/if}
  {#if call.approval?.by === "classifier" && call.status !== "denied"}
    <p data-testid="auto-mode-approval" class="break-words px-3 pb-2 text-xs text-muted-foreground">
      {call.approval.reason ? t("session.toolCard.allowedByAutoModeReason", { reason: call.approval.reason }) : t("session.toolCard.allowedByAutoMode")}
    </p>
  {/if}
  {#if canAlways && always.open}
    <AlwaysAllowPanel {call} rule={autoDenied!.rule} pending={always.pending} error={always.error} onCancel={() => (always = { open: false })} onPick={pick} />
  {/if}
  {#if canAllow && allowing?.error}
    <p role="alert" data-testid="allow-and-retry-error" class="px-3 pb-2 text-xs text-destructive">
      {t("session.toolCard.allowAndRetryFailed", { error: allowing.error })}
    </p>
  {/if}
  <ToolContent>
    <ToolBody {call} {result} {plan} />
  </ToolContent>
</Tool>
