<script lang="ts">
  import type { ToolStatus } from "@claude-ui/protocol";
  import type { Part } from "@claude-ui/protocol";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import type { ToolCall } from "@web/store.ts";
  import { inlineTaskResult, inlineTaskSummary } from "@web/tools.ts";
  import { BackgroundShellContext, InlineMoveContext, SessionEngineContext, StopRunContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import RunCardInlineStep from "./run-card-inline-step.svelte";
  import RunCard from "./run-card.svelte";
  import type { RunSteps } from "./run-card.types.ts";

  /** The `inline_task` tool call (GH-734) as a run card. Live state comes from the call, the rest from its result JSON. */
  interface Props {
    call: ToolCall;
    result?: Extract<Part, { type: "tool_result" }>;
    awaiting?: boolean;
    run?: RunSteps;
  }

  let { call, result, awaiting, run }: Props = $props();
  const LIMIT_NOTE = { turns: "session.run.limitTurns", tokens: "session.run.limitTokens", time: "session.run.limitTime" } as const;
  const stop = StopRunContext.get();
  const toBackground = BackgroundShellContext.get();
  const canMove = InlineMoveContext.get();
  const engineRef = SessionEngineContext.get();
  const out = $derived(result && inlineTaskResult(result.output));
  const input = $derived((call.input ?? {}) as { model?: unknown; maxTurns?: unknown; run_in_background?: unknown });
  // A background run (GH-1075): the call ended with its placeholder result; the run goes on until the final result replaces it.
  const active = $derived(call.status === "running" || call.status === "pending" || out?.status === "running");
  let told = $state(false);
  const engine = $derived(ENGINE_NAME[engineRef.current]);
  const status = $derived<ToolStatus>(out?.status === "running" ? "running" : active ? call.status : out?.status === "stopped" ? "stopped" : out?.status === "error" ? "error" : out?.status === "denied" ? "denied" : call.status);
  const note = $derived(
    out &&
      (out.status === "limit"
        ? t(LIMIT_NOTE[out.limit ?? "turns"])
        : out.status === "stopped"
          ? t(out.orphan ? (out.reason === "closed" ? "session.run.closedStopped" : out.reason === "cleared" ? "session.run.clearedStopped" : "session.run.daemonStopped") : "session.run.stoppedPartial")
          : out.status === "error"
            ? t("session.run.error", { error: out.error ?? "" })
            : undefined),
  );
  const denied = $derived(out?.denied?.length ? t("session.run.denied", { steps: out.denied.join("; ") }) : undefined);
</script>

{#snippet stepsSnippet()}
  {#if run}<RunCardInlineStep>{@render run.steps()}</RunCardInlineStep>{/if}
{/snippet}

{#snippet resultSnippet()}
  {#if told && status === "stopped"}
    <p data-testid="run-told" class="text-muted-foreground text-xs">
      {t("files.inline.told", { engine })}
    </p>
  {/if}
  {#if note}
    <p data-testid="run-note" class="text-muted-foreground text-xs [overflow-wrap:anywhere]">
      {note}
    </p>
  {/if}
  {#if denied}
    <p data-testid="run-denied" class="text-muted-foreground text-xs [overflow-wrap:anywhere]">
      {denied}
    </p>
  {/if}
  {#if out?.text}
    <div data-testid="run-result" class="min-w-0 text-sm [overflow-wrap:anywhere]">
      <MessageResponse children={out.text} />
    </div>
  {/if}
  {#if out?.truncated}<p class="text-muted-foreground text-xs">{t("session.run.truncated")}</p>{/if}
  {#if result && !out}
    <p role="alert" data-testid="run-error" class="whitespace-pre-wrap text-destructive text-xs [overflow-wrap:anywhere]">
      {typeof result.output === "string" ? result.output : JSON.stringify(result.output)}
    </p>
  {/if}
{/snippet}

<RunCard
  id={call.id}
  label={t("session.run.inlineTask")}
  summary={inlineTaskSummary(call.input)}
  {status}
  model={out?.model ?? (typeof input.model === "string" ? input.model : undefined)}
  usage={out?.tokens}
  turns={out?.turns !== undefined ? { used: out.turns, max: typeof input.maxTurns === "number" ? input.maxTurns : undefined } : undefined}
  filesChanged={out?.filesChanged}
  stepCount={run?.stepCount ?? 0}
  steps={stepsSnippet}
  stepsKept={(run?.hasParts ?? true) || active}
  {awaiting}
  background={out?.background}
  onBackground={toBackground && canMove.current && !out && !result && call.status === "running" && !input.run_in_background ? () => toBackground(call.toolUseId) : undefined}
  onCancel={stop && (() => Promise.resolve(stop(call.toolUseId)).then(() => out?.background && (told = true)))}
  result={resultSnippet}
/>
