<script lang="ts">
  import Square from "@lucide/svelte/icons/square";
  import type { SessionView } from "@web/store.ts";
  import { isRunning, runOf } from "@web/agents-runs.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { GHOST, type Run } from "./agents.types.ts";

  /**
   * Replaces the prompt box in the subagent view (OpenCode "Subagent sessions cannot be prompted."): Back and, while it runs, Stop agent.
   * `stopping`: a stop request of this run is in flight or done and the run did not end yet; `error`: the failed stop request's message.
   */
  interface Props {
    view: SessionView;
    run: Run;
    onOpen: (id?: string) => void;
    onStop: (id: string) => void;
    stopping?: boolean;
    error?: string;
  }

  let { view, run, onOpen, onStop, stopping = false, error }: Props = $props();
  const parent = $derived(runOf(view, run.parentId));
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-muted p-3 text-sm text-muted-foreground" data-testid="not-promptable">
  <p class="min-w-0 flex-1">
    {t("sidebar.agents.cannotPrompt")}{" "}
    <button type="button" class="cursor-pointer text-foreground hover:underline pointer-coarse:min-h-11" data-testid="not-promptable-back" onclick={() => onOpen(parent?.id)}>
      {t(parent ? "sidebar.agents.backToParent" : "sidebar.agents.backToMain")}
    </button>
  </p>
  {#if isRunning(run)}
    <button type="button" data-testid="stop-agent" disabled={stopping} class={`${GHOST} flex shrink-0 items-center text-foreground! disabled:opacity-50`} onclick={() => onStop(run.id)}>
      <Square aria-hidden="true" class="size-3 fill-current" />
      {t(stopping ? "sidebar.agents.stopping" : "sidebar.agents.stop")}
    </button>
  {/if}
  {#if error && isRunning(run)}
    <p role="alert" class="basis-full text-right text-destructive text-xs">{error}</p>
  {/if}
</div>
