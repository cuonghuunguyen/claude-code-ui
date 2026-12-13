<script lang="ts">
  // Test host of run-card.svelte.test.ts: snippets for the steps and the result.
  import type { ComponentProps } from "svelte";
  import RunCard from "./run-card.svelte";

  type Props = Omit<ComponentProps<typeof RunCard>, "steps" | "result"> & { withSteps?: boolean; withResult?: boolean };
  let { withSteps = true, withResult = false, ...rest }: Props = $props();
</script>

{#snippet steps()}{#if withSteps}<div data-testid="step">a step</div>{/if}{/snippet}
{#snippet result()}<p data-testid="result">foo is called by bar</p>{/snippet}

<RunCard {...rest} {steps} result={withResult ? result : undefined} />
