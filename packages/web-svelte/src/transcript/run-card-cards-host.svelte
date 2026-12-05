<script lang="ts">
  // Test host of run-card-cards.svelte.test.ts: the run contexts around an InlineTaskCard or a ForkCard.
  import type { ComponentProps } from "svelte";
  import { StopRunContext } from "@/lib/context";
  import ForkCard from "./run-card-fork-card.svelte";
  import InlineTaskCard from "./run-card-inline-task-card.svelte";

  type Props = { kind: "inline" | "fork"; inline?: Omit<ComponentProps<typeof InlineTaskCard>, "run">; fork?: Omit<ComponentProps<typeof ForkCard>, "run">; steps?: number; onStop?: (id: string) => void };
  let { kind, inline, fork, steps = 0, onStop }: Props = $props();
  // svelte-ignore state_referenced_locally
  if (onStop) StopRunContext.set((id) => onStop(id));
</script>

{#snippet stepsSnippet()}<div data-testid="step">a step</div>{/snippet}

{#if kind === "inline" && inline}
  <InlineTaskCard {...inline} run={{ steps: stepsSnippet, stepCount: steps, hasParts: steps > 0 }} />
{:else if fork}
  <ForkCard {...fork} run={{ steps: stepsSnippet, stepCount: steps, hasParts: steps > 0 }} />
{/if}
