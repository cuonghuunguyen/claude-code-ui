<script lang="ts">
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import type { BackRow } from "@web/focus.ts";
  import { RING } from "@web/ring.ts";
  import { timeAgo } from "@web/sessions.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import Snooze from "../transcript/back-panel-snooze.svelte";

  interface Props {
    row: BackRow;
    title: string;
    now: number;
    onOpen: () => void;
    onSet: (extra: Record<string, unknown>) => void;
  }

  /** A Back mark: three lines (kind, session and age; reason; reminder or brief state) and the actions beside it, not inside. */
  let { row, title, now, onOpen, onSet }: Props = $props();

  const mark = $derived(row.mark);
  const time = (at: number) => new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(at);
  const pending = $derived(mark.briefState === "queued" || mark.briefState === "running");
  const third = $derived(row.fired ? t("app.back.reminded", { time: time(mark.remindedAt!) }) : mark.remindAt !== undefined ? t("app.back.remindsShort", { time: time(mark.remindAt) }) : undefined);
</script>

<li class="flex flex-wrap items-start gap-1 rounded-lg px-1 py-1" data-testid="focus-back-row" data-fired={row.fired || undefined}>
  <div class="flex min-w-0 flex-1 basis-48 flex-col px-1.5 py-1 text-sm">
    <span class="flex items-baseline gap-1.5">
      <span class="shrink-0 font-[530] text-[11px] text-muted-foreground">{t(row.fired ? "app.back.kindReminder" : "app.back.kindBack")}</span>
      <span class="min-w-0 flex-1 truncate font-medium">{title}</span>
      <span class="shrink-0 text-muted-foreground text-xs tabular-nums">{timeAgo(mark.at, now)}</span>
    </span>
    <span class="truncate text-muted-foreground text-xs" title={row.reason}>{row.reason}</span>
    {#if pending}
      <span class="flex items-center gap-1.5 text-muted-foreground text-xs"><LoaderCircle aria-hidden="true" class="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" />{t("app.back.briefWaiting")}</span>
    {:else if mark.briefState === "failed"}
      <span class="flex items-center gap-1.5 text-destructive text-xs"><TriangleAlert aria-hidden="true" class="size-3.5 shrink-0" />{t("app.back.briefFailedShort")}</span>
    {:else if third}
      <span class="truncate text-muted-foreground text-xs">{third}</span>
    {/if}
  </div>
  <div class="flex shrink-0 flex-wrap gap-2 max-sm:basis-full max-sm:px-1.5">
    <Button type="button" variant="outline" size="sm" class="max-md:h-11 {RING}" onclick={onOpen}>{t("app.back.open")}</Button>
    {#if row.fired}
      <Snooze {mark} apply={(ms) => onSet({ remindMs: ms })} />
      <Button type="button" variant="ghost" size="sm" class="max-md:h-11 max-md:px-3 {RING}" aria-label={t("app.back.dismissLabel")} onclick={() => onSet({ remindMs: null })}>{t("app.back.dismiss")}</Button>
    {/if}
  </div>
</li>
