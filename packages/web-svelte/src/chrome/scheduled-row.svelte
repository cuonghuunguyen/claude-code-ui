<script lang="ts">
  import CalendarClock from "@lucide/svelte/icons/calendar-clock";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The sidebar's Scheduled entry under Focus. */
  let { active, onOpen }: { active: boolean; onOpen: () => void } = $props();
</script>

<button
  type="button"
  aria-current={active || undefined}
  class="flex items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 pointer-coarse:min-h-11 {active ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'}"
  onclick={onOpen}
  data-testid="scheduled-row-sidebar"
  data-command="scheduled.open"
>
  <CalendarClock class="size-4 shrink-0" aria-hidden="true" />
  <span class="min-w-0 flex-1 truncate font-medium">{t("schedule.title")}</span>
</button>
