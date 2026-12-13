<script lang="ts">
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import { retryCountdown, retryTime } from "@web/retry-countdown.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { second } from "./retry-row.svelte.ts";

  // The retry line (GH-683): while OpenCode waits to retry a failed model call it takes the place of the Thinking row: why it failed, and a countdown to the next try.
  interface Props {
    retry: { attempt: number; message: string; next?: number; action?: { label: string; link: string; title?: string } };
    class?: string;
  }

  let { retry, class: className }: Props = $props();
  const now = second(() => retry.next !== undefined);
  const left = $derived(retryCountdown(retry.next, now.current));
  const countdown = $derived(left === "now" ? t("app.timeline.retryNow", { attempt: retry.attempt }) : t("app.timeline.retryIn", { time: retryTime(left.seconds), attempt: retry.attempt }));
  const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
</script>

<!-- A screen reader hears each attempt once (the sr-only text); the ticking line is for the eyes. -->
<div role="status" data-testid="retry-status" class={`space-y-0.5 ${className ?? ""}`}>
  <span class="sr-only">{t("app.timeline.retrySr", { attempt: retry.attempt, message: retry.message })}</span>
  <div aria-hidden="true" class="flex items-start gap-1.5 text-warning text-xs">
    <TriangleAlert class="mt-px size-3.5 shrink-0" />
    <span data-testid="retry-reason" title={retry.message} class="line-clamp-3 min-w-0 [overflow-wrap:anywhere]">
      {retry.message}
    </span>
  </div>
  <div aria-hidden="true" data-testid="retry-countdown" class="pl-5 text-muted-foreground text-xs tabular-nums">
    {countdown}
  </div>
  {#if retry.action}
    <div class="pl-5">
      <a
        href={retry.action.link}
        target="_blank"
        rel="noopener noreferrer"
        title={retry.action.title}
        aria-label={t("app.timeline.retryAction", { label: upperFirst(retry.action.label) })}
        data-testid="retry-action"
        class="inline-flex min-h-11 items-center gap-1 text-info text-xs underline underline-offset-2 hover:no-underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
      >
        {upperFirst(retry.action.label)}
        <ExternalLink aria-hidden="true" class="size-3" />
      </a>
    </div>
  {/if}
</div>
