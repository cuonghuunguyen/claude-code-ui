<script lang="ts">
  import CalendarClockIcon from "@lucide/svelte/icons/calendar-clock";
  import { SCHEDULED_TAB } from "@web/tabs.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The tab of the Scheduled page, right of Focus while the page is shown: no close button. */
  let { onSelect }: { onSelect: () => void } = $props();
</script>

<div class="relative flex h-7 shrink-0 items-center rounded-md bg-secondary" data-active data-testid="scheduled-tab" data-tab-id={SCHEDULED_TAB}>
  <button role="tab" data-command="scheduled.open" aria-selected="true" tabindex="0" class="flex h-full cursor-pointer items-center gap-1.5 rounded-md px-2 font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" onclick={onSelect}>
    <CalendarClockIcon class="size-4 shrink-0" aria-hidden="true" />
    <span class="leading-4">{t("schedule.title")}</span>
  </button>
</div>
