<script lang="ts">
  // The Discussion panel under the Discussion's reply (React DiscussionPanel in discussion-panel.tsx, lazy wrapper discussion-lazy.tsx): one row per Point.
  // Lazy loading: import this file with `{#await import()}` (React lazy + Suspense, fallback null).
  import { untrack } from "svelte";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import ChevronUpIcon from "@lucide/svelte/icons/chevron-up";
  import MessagesSquareIcon from "@lucide/svelte/icons/messages-square";
  import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
  import { canSendOutcomes, counts, editedSinceSent } from "@web/discussions.ts";
  import { RING } from "@web/ring.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import OutcomePopover from "./outcome-popover.svelte";
  import StatusIcon from "./outcome-popover-status-icon.svelte";
  import PointRow from "./discussion-lazy-point-row.svelte";
  import { BTN, clock } from "./panel-shared.ts";

  interface Props {
    discussion: Discussion;
    request: (m: Record<string, unknown>) => Promise<unknown>;
    onOpenPoint: (p: DiscussionPoint) => void;
    onNotice?: (m: string) => void;
  }

  /** The panel under the Discussion's reply: one row per Point. `request` sends discussion.* with the session id. */
  let { discussion: d, request, onOpenPoint, onNotice }: Props = $props();
  const head = $props.id();
  const listId = `${head}-list`;
  const c = $derived(counts(d));
  // Whole-reply Points have no highlight: a chip each opens the same outcome card.
  const whole = $derived(d.points.filter((p) => !p.anchor));
  let panel = $state<HTMLElement>();
  let pop = $state.raw<{ pointId: string; rect: DOMRect }>();
  const pointOpen = $derived(pop && d.points.find((p) => p.id === pop!.pointId));
  // One polite phrase per change: an outcome that became ready or failed.
  const seen = new Map(untrack(() => d.points.map((p) => [p.id, p.status] as const)));
  let live = $state("");
  // A sent Discussion with nothing left to send folds to its header: the announce row under the reply already lists the outcomes.
  const quiet = $derived(d.state === "sent" && d.sentAt !== undefined && !d.points.some((p) => editedSinceSent(d, p)) && !canSendOutcomes(d));
  let expanded = $state(false);
  const folded = $derived(quiet && !expanded);

  $effect(() => {
    d.points.forEach((p, i) => {
      const before = seen.get(p.id);
      if (before === "summarizing" && p.status === "done") live = t("app.discussion.ready", { n: i + 1 });
      else if (before === "summarizing" && p.status === "failed") live = t("app.discussion.failedLive", { n: i + 1 });
      seen.set(p.id, p.status);
    });
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<section bind:this={panel} role="group" aria-labelledby={head} tabindex={-1} data-discussion-panel={d.partId} class="my-2 flex scroll-mt-14 flex-col gap-2.5 rounded-[10px] border-[0.5px] border-border bg-muted p-3 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[2.5px] focus-visible:outline-ring">
  <div class="flex flex-wrap items-center gap-2">
    <MessagesSquareIcon aria-hidden="true" class="size-4 shrink-0" />
    <span id={head} class="font-[530] text-[13px]">
      {t("app.discussion.heading", { count: d.points.length })}
    </span>
    <span class="text-[11px] text-muted-foreground">{d.state === "sent" ? (d.sentAt === undefined ? (d.notice ?? t("app.discussion.state.endedEmpty")) : t("app.discussion.state.sent", { time: clock(d.sentAt) })) : d.state === "ending" ? t("app.discussion.state.ending") : ""}</span>
    {#if d.state === "sent" && (d.points.some((p) => editedSinceSent(d, p)) || canSendOutcomes(d))}
      <Button size="sm" class="ml-auto {BTN}" onclick={() => void request({ type: "discussion.update", id: d.id }).catch((e: Error) => void onNotice?.(e.message))}>
        {t("app.discussion.sendUpdate")}
      </Button>
    {/if}
    <span class="ml-auto text-[11px] text-muted-foreground max-md:hidden">{t("app.discussion.counts", { done: c.done, open: c.open + c.summarizing + c.failed, skipped: c.skipped })}</span>
    {#if quiet}
      <Button variant="ghost" size="sm" class={BTN} aria-expanded={expanded} aria-controls={listId} aria-label={t(expanded ? "app.discussion.hidePoints" : "app.discussion.showPoints")} title={t(expanded ? "app.discussion.hidePoints" : "app.discussion.showPoints")} onclick={() => (expanded = !expanded)}>
        {#if expanded}<ChevronUpIcon aria-hidden="true" />{:else}<ChevronDownIcon aria-hidden="true" />{/if}
      </Button>
    {/if}
  </div>
  <div role="status" aria-atomic="true" class="sr-only">
    {live}
  </div>
  {#if !folded && whole.length > 0}
    <div class="flex flex-wrap gap-1.5" data-testid="whole-reply-chips">
      {#each whole as p (p.id)}
        <button
          type="button"
          data-whole-chip={p.id}
          aria-haspopup="dialog"
          class="flex min-h-7 items-center gap-1.5 rounded-full border-[0.5px] border-border bg-background px-2.5 text-[12px] max-md:min-h-11 {RING}"
          onclick={(e) => (pop = { pointId: p.id, rect: e.currentTarget.getBoundingClientRect() })}
        >
          <StatusIcon status={p.status} />
          {t("app.discussion.wholeReply")}
          <span class="sr-only">{t(`app.discussion.status.${p.status}`)}</span>
        </button>
      {/each}
    </div>
  {/if}
  {#if pop && pointOpen}
    <OutcomePopover
      host={panel}
      point={pointOpen}
      rect={pop.rect}
      discussion={d}
      {request}
      onOpen={() => {
        pop = undefined;
        onOpenPoint(pointOpen);
      }}
      onClose={() => (pop = undefined)}
      {onNotice}
      keep={() => {}}
    />
  {/if}
  <ul id={listId} hidden={folded} class="flex flex-col gap-2">
    {#if !folded}
      {#each d.points as p, i (p.id)}
        <PointRow n={i + 1} {d} {p} {request} onOpen={() => onOpenPoint(p)} {onNotice} />
      {/each}
    {/if}
  </ul>
</section>
