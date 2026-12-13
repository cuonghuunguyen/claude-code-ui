<script lang="ts">
  // `<InlineStepContext value>` of run-card.tsx: what renders inside is a step of an inline task.
  import type { Snippet } from "svelte";
  import { constant, InlineStepContext } from "@/lib/context";

  let { children }: { children?: Snippet } = $props();
  InlineStepContext.set(constant(true));
</script>

{@render children?.()}
