<script lang="ts">
  import type { PlanWindow } from "@claude-ui/protocol";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { FILL, TEXT, resetText, windowLevel } from "@web/plan-meter-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** One window of the plan popup: label, percent, bar and reset time. */
  interface Props {
    w: PlanWindow;
    now: number;
  }

  let { w, now }: Props = $props();
  const l = $derived(windowLevel(w));
</script>

<li data-testid="plan-window" data-part="plan-window" data-level={l} class="flex flex-col gap-1 text-xs">
  <div class="flex items-center gap-2">
    <span class="min-w-0 flex-1 truncate">{w.label}</span>
    <!-- The server can grade a low percent as warning: not color only. -->
    {#if l !== "ok"}
      <TriangleAlertIcon role="img" aria-label={l === "limit" ? t("app.plan.limitIcon") : t("app.plan.warningIcon")} class="size-3 shrink-0 {TEXT[l]}" />
    {/if}
    <span class="tabular-nums {TEXT[l]}">{`${w.percent}%`}</span>
  </div>
  <div class="h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
    <div class="h-full rounded-full {FILL[l]}" style:width="{Math.min(w.percent, 100)}%"></div>
  </div>
  {#if w.resetsAt}<span class="text-muted-foreground tabular-nums">{resetText(w.resetsAt, now)}</span>{/if}
</li>
