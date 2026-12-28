<script lang="ts">
  import type { ScheduledRun } from "@claude-ui/protocol";
  import ArrowRight from "@lucide/svelte/icons/arrow-right";
  import Check from "@lucide/svelte/icons/check";
  import CircleHelp from "@lucide/svelte/icons/circle-help";
  import CircleX from "@lucide/svelte/icons/circle-x";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import Minus from "@lucide/svelte/icons/minus";
  import SkipForward from "@lucide/svelte/icons/skip-forward";
  import Square from "@lucide/svelte/icons/square";
  import { duration } from "@web/duration.ts";
  import { outcomeOf, outcomeText, reasonText, timeText, type OutcomeIcon, type Tone } from "@web/schedule-form.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  let { runs, timeZone, now, onOpenSession }: { runs: ScheduledRun[]; timeZone: string; now: number; onOpenSession: (id: string) => void } = $props();

  const ICONS: Record<OutcomeIcon, typeof Check> = { starting: LoaderCircle, check: Check, failed: CircleX, skipped: SkipForward, stopped: Square, nothing: Minus, unknown: CircleHelp };
  const TONES: Record<Tone, string> = { success: "text-success", warning: "text-warning", destructive: "text-destructive", info: "text-info", muted: "text-muted-foreground" };
</script>

{#snippet record(run: ScheduledRun, openable: boolean)}
  {@const look = outcomeOf(run.outcome)}
  {@const Icon = ICONS[look?.icon ?? "unknown"]}
  {@const reason = reasonText(run)}
  {@const outcome = outcomeText(run)}
  <span class="flex w-full items-start gap-2">
    <Icon class="mt-0.5 size-4 shrink-0 {TONES[look?.tone ?? 'muted']}" aria-hidden="true" />
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="[overflow-wrap:anywhere]">{outcome}</span>
      <span class="text-muted-foreground text-xs">
        {[timeText(run.trigger === "manual" ? run.at : run.due, timeZone, now), t(`schedule.trigger.${run.trigger}`), run.startedAt && run.endedAt ? duration(run.endedAt - run.startedAt) : ""].filter(Boolean).join(" · ")}
      </span>
      {#if reason && reason !== outcome}
        <span class="text-muted-foreground text-xs [overflow-wrap:anywhere]" data-testid="scheduled-reason">{reason}</span>
      {/if}
    </span>
    {#if openable}
      <span class="flex shrink-0 items-center gap-1 text-muted-foreground text-xs">
        {t("schedule.history.open")}
        <ArrowRight class="size-3.5" aria-hidden="true" />
      </span>
    {/if}
  </span>
{/snippet}

{#if runs.length}
  <ol class="flex flex-col gap-1" data-testid="scheduled-history">
    {#each runs as run (run.id)}
      <li data-testid="scheduled-run-record" data-outcome={run.outcome}>
        {#if run.sessionId}
          <button type="button" class="flex min-h-11 w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring" onclick={() => onOpenSession(run.sessionId!)} data-testid="scheduled-history-open">
            {@render record(run, true)}
          </button>
        {:else}
          <div class="flex min-h-11 px-2.5 py-1.5 text-sm">{@render record(run, false)}</div>
        {/if}
      </li>
    {/each}
  </ol>
{:else}
  <p class="text-muted-foreground text-sm">{t("schedule.history.empty")}</p>
{/if}
