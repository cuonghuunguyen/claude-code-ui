<script lang="ts">
  import type { ScheduledTaskRow } from "@claude-ui/protocol";
  import { outcomeText, scheduleText, timeText, type TaskStateName } from "@web/schedule-form.ts";
  import { projectName } from "@web/tabs.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import ScheduledStateBadge from "./scheduled-state-badge.svelte";

  let { row, state, now, selected, onOpen }: { row: ScheduledTaskRow; state: TaskStateName; now: number; selected: boolean; onOpen: () => void } = $props();
</script>

<button
  type="button"
  aria-current={selected || undefined}
  class="flex min-h-11 w-full cursor-pointer flex-col rounded-lg px-2.5 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring {selected ? 'bg-secondary' : ''}"
  onclick={onOpen}
  data-testid="scheduled-row"
  data-state={state}
  data-task-id={row.id}
>
  <span class="flex w-full items-center gap-2">
    <span class="min-w-0 flex-1 truncate font-medium" title={row.name}>{row.name}</span>
    <ScheduledStateBadge {state} />
  </span>
  <span class="w-full truncate text-muted-foreground text-xs">{projectName(row.cwd)} · {scheduleText(row.schedule)}</span>
  {#if row.nextRuns[0] !== undefined}
    <span class="w-full truncate text-muted-foreground text-xs" data-testid="scheduled-row-next">{t("schedule.row.next", { time: timeText(row.nextRuns[0], row.timeZone, now) })}</span>
  {/if}
  {#if row.last}
    <span class="w-full truncate text-muted-foreground text-xs">{t("schedule.row.last", { outcome: outcomeText(row.last), time: timeText(row.last.at, row.timeZone, now) })}</span>
  {/if}
</button>
