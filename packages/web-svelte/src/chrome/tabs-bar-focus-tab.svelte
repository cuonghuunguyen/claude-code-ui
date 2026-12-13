<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import CrosshairIcon from "@lucide/svelte/icons/crosshair";
  import { cn } from "@web/lib/utils";
  import { FOCUS_TAB } from "@web/tabs.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The pinned Focus tab: first in the strip, a count of the sessions waiting for the user (a shape and a number, not only a color). */
  let { active, count, focusable, onSelect }: { active: boolean; count: number; focusable: boolean; onSelect: () => void } = $props();
</script>

<div class={cn("relative flex h-7 shrink-0 items-center rounded-md transition-colors", active ? "bg-secondary" : "hover:bg-secondary/70")} data-active={active || undefined} data-testid="focus-tab" data-part="focus-tab" data-tab-id={FOCUS_TAB}>
  <button
    role="tab"
    data-command="focus.open"
    aria-selected={active}
    tabindex={focusable ? 0 : -1}
    aria-label={count ? t("app.tabs.focusNeeds", { count }) : t("app.tabs.focus")}
    class={cn("flex h-full cursor-pointer items-center gap-1.5 rounded-md px-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", active ? "text-foreground" : "text-muted-foreground")}
    onclick={onSelect}
  >
    <CrosshairIcon class="size-4 shrink-0" aria-hidden="true" />
    <span class="leading-4">{t("app.tabs.focus")}</span>
    {#if count > 0}
      <span class="flex items-center gap-1 rounded-full bg-warning px-1.5 text-background text-xs tabular-nums leading-4" data-testid="focus-badge" aria-hidden="true">
        <CircleAlertIcon class="size-3" aria-hidden="true" />
        {count}
      </span>
    {/if}
  </button>
</div>
