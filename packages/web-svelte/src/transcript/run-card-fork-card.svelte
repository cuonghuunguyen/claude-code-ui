<script lang="ts">
  import { duration } from "@web/agents-runs.ts";
  import { StopRunContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import RunCard from "./run-card.svelte";
  import type { RunSteps, Subagent } from "./run-card.types.ts";

  /**
   * A Fork run (a `subagent` part with `agentType: "fork"`, docs/spec.md "Fork runs (GH-718)") as a run card: the task, the status, the steps
   * collapsed behind a count and the final result. `text`: the run's result text (the last text step, already left out of `run.steps`);
   * shown once the run has ended.
   */
  interface Props {
    part: Subagent;
    awaiting?: boolean;
    run: RunSteps;
    text?: string;
    onOpen?: () => void;
  }

  let { part, awaiting, run, text, onOpen }: Props = $props();
  const stop = StopRunContext.get();
  const active = $derived(part.status === "running" || part.status === "pending");
</script>

{#snippet resultSnippet()}
  <div data-testid="run-result" class="min-w-0 text-sm [overflow-wrap:anywhere]">
    <MessageResponse children={text} />
  </div>
{/snippet}

<RunCard
  id={part.id}
  label={t("session.run.fork")}
  summary={part.description}
  status={part.status}
  stepCount={run.stepCount}
  steps={run.steps}
  stepsKept={run.hasParts || active}
  {awaiting}
  onCancel={stop && (() => stop(part.id))}
  {onOpen}
  elapsed={part.endedAt !== undefined ? duration(part.endedAt - part.startedAt) : undefined}
  result={!active && text ? resultSnippet : undefined}
/>
