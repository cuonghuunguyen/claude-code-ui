<script lang="ts">
  import { untrack } from "svelte";
  import AlarmClockIcon from "@lucide/svelte/icons/alarm-clock";
  import XIcon from "@lucide/svelte/icons/x";
  import type { BackMark } from "@claude-ui/protocol";
  import { aboutOf, onFired, type Fired } from "@web/back-marks.ts";
  import { Button } from "@/components/ui/button";
  import { TOAST_CARD } from "@/components/app/toast.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import Snooze from "./back-panel-snooze.svelte";
  import { BTN, clock } from "./panel-shared.ts";

  interface Props {
    enabled: boolean;
    /** A session that gets no card (archived: the daemon sends no push for it either). */
    skip?: (sessionId: string) => boolean;
    /** The session's title for the card. */
    title: (sessionId: string) => string;
    /** The marks now (a card follows its mark: Done or a new reminder removes it). */
    marks: Record<string, BackMark[]>;
    onOpen: (sessionId: string, partId: string) => void;
    request: (m: Record<string, unknown>) => Promise<unknown>;
  }

  /** In-app reminder cards: one per fired reminder of a live settings change, until Open, Snooze, Dismiss or close. Not focused, announced politely by the region. */
  let { enabled, skip, title, marks, onOpen, request }: Props = $props();
  let cards = $state.raw<Fired[]>([]);
  let snoozed = $state.raw<{ key: string; text: string }>();

  $effect(() =>
    onFired((f) => {
      if (!enabled) return;
      cards = [...cards.filter((x) => !f.some((y) => y.sessionId === x.sessionId && y.mark.partId === x.mark.partId)), ...f];
    }),
  );
  const key = (c: Fired) => `${c.sessionId}\0${c.mark.partId}`;
  const drop = (c: Fired) => (cards = cards.filter((x) => key(x) !== key(c)));
  // A card follows its mark: gone (Done, session deleted) or re-armed (Snooze elsewhere) removes it.
  const live = $derived(cards.filter((c) => !skip?.(c.sessionId) && (key(c) === snoozed?.key || marks[c.sessionId]?.find((m) => m.partId === c.mark.partId)?.remindedAt === c.mark.remindedAt)));
  // A card whose mark is missing is only hidden: a Side's marks leave the list while it is away and are not reported again.
  $effect(() => {
    const shownNow = live;
    const all = untrack(() => cards);
    const keep = all.filter((c) => shownNow.includes(c) || (!skip?.(c.sessionId) && !marks[c.sessionId]?.some((m) => m.partId === c.mark.partId)));
    if (keep.length !== all.length) cards = keep;
  });
  $effect(() => {
    if (!snoozed) return;
    const id = setTimeout(() => (snoozed = undefined), 3000);
    return () => clearTimeout(id);
  });
  const shown = $derived(live.slice(-3));
  const newest = $derived(shown.at(-1));
</script>

<!-- The region exists before its text, so a screen reader announces each new card (the cards take no focus). -->
<div role="status" class="sr-only">
  {newest ? t("app.back.announce", { title: title(newest.sessionId) }) : ""}
</div>
{#each shown as c (key(c))}
  {@const mark = marks[c.sessionId]?.find((m) => m.partId === c.mark.partId) ?? c.mark}
  {@const sessionTitle = title(c.sessionId)}
  {@const missed = mark.remindAt !== undefined && mark.remindedAt !== undefined && mark.remindedAt - mark.remindAt > 60_000}
  {@const snoozedNow = snoozed?.key === key(c)}
  <div class="{TOAST_CARD} flex flex-col gap-1" data-testid="back-reminder-card">
    <div class="flex items-start gap-2">
      <AlarmClockIcon aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
      <p class="min-w-0 flex-1 truncate font-[530] text-[13px]" title={sessionTitle}>
        {t("app.back.cardTitle", { title: sessionTitle })}
      </p>
      <button type="button" aria-label={t("app.toast.dismiss")} class="rounded p-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring max-md:size-11" onclick={() => drop(c)}>
        <XIcon aria-hidden="true" class="size-4" />
      </button>
    </div>
    {#if snoozedNow}
      <p role="status" class="text-[13px] text-muted-foreground">
        {snoozed!.text}
      </p>
    {:else}
      <p class="line-clamp-2 text-[13px] [overflow-wrap:anywhere]">{mark.note || aboutOf(mark) || mark.title}</p>
      <p class="text-[11px] text-muted-foreground">{t(missed ? "app.back.wasDue" : "app.back.due", { time: clock(mark.remindAt ?? mark.remindedAt!) })}</p>
      <div class="flex flex-wrap gap-2">
        <Button
          size="sm"
          class={BTN}
          onclick={() => {
            onOpen(c.sessionId, mark.partId);
            drop(c);
          }}
        >
          {t("app.back.open")}
        </Button>
        <Snooze
          {mark}
          apply={(ms) => {
            // Before the request: the daemon's settings_changed (mark re-armed) arrives before its reply and would drop the card.
            snoozed = { key: key(c), text: t("app.back.snoozed", { time: clock(Date.now() + ms) }) };
            void request({ type: "back.set", sessionId: c.sessionId, partId: mark.partId, title: mark.title, remindMs: ms }).then(
              () => void setTimeout(() => drop(c), 3000),
              () => (snoozed = undefined),
            );
          }}
        />
        <Button variant="ghost" size="sm" class={BTN} aria-label={t("app.back.dismissLabel")} onclick={() => void request({ type: "back.set", sessionId: c.sessionId, partId: mark.partId, title: mark.title, remindMs: null }).then(() => drop(c), () => {})}>
          {t("app.back.dismiss")}
        </Button>
      </div>
    {/if}
  </div>
{/each}
