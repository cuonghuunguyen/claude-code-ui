<script lang="ts">
  // A session a Scheduled task started: a 12px icon in a sidebar row, or a chip in the session header that opens the task.
  import CalendarClock from "@lucide/svelte/icons/calendar-clock";
  import { t } from "@/lib/runes/i18n.svelte";

  let { variant = "icon", onOpen }: { variant?: "icon" | "chip"; onOpen?: () => void } = $props();
  const CHIP = "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xs border-[0.5px] bg-muted px-1 text-[11px] text-muted-foreground";
</script>

{#snippet chip()}
  <CalendarClock class="size-3" aria-hidden="true" />
  <span>{t("schedule.marker.chip")}</span>
{/snippet}

{#if variant === "chip" && onOpen}
  <button type="button" class="{CHIP} cursor-pointer outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 pointer-coarse:min-h-11" title={t("schedule.marker.open")} aria-label={t("schedule.marker.open")} onclick={onOpen} data-testid="scheduled-badge">
    {@render chip()}
  </button>
{:else if variant === "chip"}
  <span class={CHIP} title={t("schedule.marker.badge")} data-testid="scheduled-badge">{@render chip()}</span>
{:else}
  <span class="inline-flex shrink-0 text-muted-foreground" title={t("schedule.marker.badge")} data-testid="scheduled-icon">
    <CalendarClock class="size-3" aria-hidden="true" />
    <span class="sr-only">{t("schedule.marker.badge")}</span>
  </span>
{/if}
