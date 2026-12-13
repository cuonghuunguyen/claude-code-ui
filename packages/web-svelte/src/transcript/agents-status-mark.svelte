<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import CircleX from "@lucide/svelte/icons/circle-x";
  import { isRunning } from "@web/agents-runs.ts";
  import type { Run } from "./agents.types.ts";

  interface Props {
    run: Run;
  }

  let { run }: Props = $props();
  const cls = "size-4 shrink-0";
</script>

{#if isRunning(run)}
  <LoaderCircle aria-hidden="true" class={`${cls} animate-spin text-muted-foreground motion-reduce:animate-none`} />
{:else if run.status === "done"}
  <Check aria-hidden="true" class={`${cls} text-success`} />
{:else}
  <CircleX aria-hidden="true" class={`${cls} ${run.status === "error" ? "text-destructive" : "text-warning"}`} />
{/if}
