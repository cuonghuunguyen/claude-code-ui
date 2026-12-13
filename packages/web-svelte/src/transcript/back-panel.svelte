<script lang="ts" module>
  import type { Key } from "@web/i18n.ts";
  import { RING } from "@web/ring.ts";

  export { RING };
  /** Test seam: an interval parse result as its i18n key. */
  export const intervalErrorKey = (e: "format" | "min" | "max"): Key => (e === "format" ? "app.back.errFormat" : e === "min" ? "app.back.errMin" : "app.back.errMax");
</script>

<script lang="ts">
  // "I'll be back" UI (docs/spec.md, plan section 6): the mark panel of a reply, the button, the collapsed brief row of the timeline and the reminder cards.
  import BookmarkIcon from "@lucide/svelte/icons/bookmark";
  import CheckIcon from "@lucide/svelte/icons/check";
  import ClockIcon from "@lucide/svelte/icons/clock";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import type { BackMark } from "@claude-ui/protocol";
  import { fallbackBrief } from "@web/back-marks.ts";
  import { Button } from "@/components/ui/button";
  import { Skeleton } from "@/components/ui/skeleton";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Held } from "./back-panel.types.ts";
  import BriefBody from "./back-panel-brief-body.svelte";
  import NoteField from "./back-panel-note-field.svelte";
  import RemindField from "./back-panel-remind-field.svelte";
  import Spin from "./outcome-popover-spin.svelte";
  import { BTN, clock } from "./panel-shared.ts";

  interface Props {
    sessionId: string;
    mark: BackMark;
    /** Prompts sent after the brief turn (staleTurns). */
    stale: number;
    /** The marked reply is no longer in the session. */
    gone?: boolean;
    /** The session's queue pause, for a queued brief. */
    held?: Held;
    request: (m: { type: "back.set" | "back.done" | "back.brief"; sessionId: string; partId: string } & Record<string, unknown>) => Promise<unknown>;
    onNotice?: (message: string) => void;
    /** Focus goes back to the reply's button once the panel is gone. */
    onRemoved?: () => void;
  }

  let { sessionId, mark, stale, gone, held, request, onNotice, onRemoved }: Props = $props();
  const head = $props.id();
  let error = $state<string>();

  const run = (m: Record<string, unknown>, type: "back.set" | "back.done" | "back.brief" = "back.set") =>
    request({ type, sessionId, partId: mark.partId, ...m } as never).then(
      () => void (error = undefined),
      (e: Error) => ((error = e.message), Promise.reject(e)),
    );
  const pending = $derived(mark.briefState === "queued" || mark.briefState === "running");
  const failed = $derived(mark.briefState === "failed");
  const when = $derived(mark.brief ? clock(mark.brief.at) : "");
  // The one live region of the panel: a state change is announced as a full phrase, without moving focus.
  const status = $derived(
    pending
      ? mark.briefState === "running"
        ? t(mark.brief ? "app.back.writingNew" : "app.back.writing")
        : held?.reason === "not_live"
          ? t("app.back.pausedError")
          : held?.until
            ? t("app.back.pausedLimit", { time: clock(held.until) })
            : t("app.back.queued")
      : failed
        ? t("app.back.failedStatus")
        : mark.brief
          ? t("app.back.ready")
          : "",
  );
  const fb = $derived(fallbackBrief(mark, t("app.back.openReply")));
  const reason = $derived(mark.briefError === "Interrupted by a restart" ? t("app.back.interrupted") : mark.briefError);
  const FALLBACK = ["about", "lastReply", "next"] as const;
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<section
  role="group"
  aria-labelledby={head}
  tabindex={-1}
  data-back-panel={mark.partId}
  class="my-2 flex scroll-mt-14 flex-col gap-3 rounded-[10px] border-[0.5px] border-border bg-muted p-3 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[2.5px] focus-visible:outline-ring"
>
  <div class="flex flex-wrap items-center gap-2 max-md:gap-2">
    <BookmarkIcon aria-hidden="true" class="size-4 shrink-0" />
    <span id={head} class="font-[530] text-[13px]">
      {t("app.back.title")}
    </span>
    <span class="text-[11px] text-muted-foreground">{t("app.back.markedAt", { time: clock(mark.at) })}</span>
    <Button
      variant="secondary"
      size="sm"
      class="ml-auto {BTN}"
      aria-label={t("app.back.doneLabel")}
      onclick={() =>
        void run({}, "back.done").then(
          () => {
            onNotice?.(t("app.back.removed"));
            onRemoved?.();
          },
          () => {},
        )}
    >
      <CheckIcon aria-hidden="true" />
      {t("app.back.done")}
    </Button>
  </div>
  {#if gone}
    <p class="text-[13px] text-muted-foreground">{t("app.back.replyGone")}</p>
  {/if}
  <div role="status" aria-atomic="true" class="sr-only">
    {status}
  </div>
  <div class="flex min-h-40 flex-col gap-2 max-sm:min-h-72">
    {#if pending && !mark.brief}
      {#if mark.briefState === "running"}
        <p class="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Spin />
          {t("app.back.writing")}
        </p>
        <div class="flex flex-col gap-2" data-testid="back-skeleton">
          <Skeleton class="h-3 w-full" />
          <Skeleton class="h-3 w-11/12" />
          <Skeleton class="h-3 w-3/4" />
        </div>
      {:else}
        <p class="flex items-center gap-2 text-[13px] text-muted-foreground">
          {#if held?.reason === "not_live"}
            <TriangleAlertIcon aria-hidden="true" class="size-4 shrink-0" />
          {:else}
            <ClockIcon aria-hidden="true" class="size-4 shrink-0" />
          {/if}
          {status}
        </p>
      {/if}
    {:else if mark.brief}
      <BriefBody text={mark.brief.text} />
      <p class="text-[11px] text-muted-foreground">{t("app.back.written", { time: when })}</p>
    {:else}
      <dl class="grid gap-y-1.5 sm:grid-cols-[auto_1fr] sm:gap-x-3" data-testid="back-fallback">
        {#each FALLBACK as k (k)}
          <div class="contents">
            <dt class="font-[530] text-[11px] text-muted-foreground sm:pt-0.5">{t(`app.back.${k}` as Key)}</dt>
            <dd class="min-w-0 text-sm leading-[1.6] [overflow-wrap:anywhere]">{fb[k]}</dd>
          </div>
        {/each}
      </dl>
    {/if}
    {#if failed}
      <p class="flex flex-wrap items-center gap-2 text-[13px] text-destructive">
        <TriangleAlertIcon aria-hidden="true" class="size-4 shrink-0" />
        <span class="min-w-0 [overflow-wrap:anywhere]">{t("app.back.failed", { reason: reason ?? "" })}</span>
        <Button variant="secondary" size="sm" class={BTN} onclick={() => void run({}, "back.brief").catch(() => {})}>
          <RefreshCwIcon aria-hidden="true" />
          {t("app.back.retry")}
        </Button>
      </p>
    {/if}
    {#if !failed && mark.brief && (stale > 0 || pending)}
      <p class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <RefreshCwIcon aria-hidden="true" class="size-3.5 shrink-0" />
        <span>{pending ? t("app.back.writingNew") : t("app.back.stale", { count: stale })}</span>
        <Button variant="ghost" size="sm" class={BTN} disabled={pending} onclick={() => void run({}, "back.brief").catch(() => {})}>
          {#if pending}<Spin />{/if}
          {t("app.back.refresh")}
        </Button>
      </p>
    {/if}
  </div>
  <div class="flex flex-wrap gap-3 max-sm:flex-col">
    <NoteField {mark} save={(note) => run({ title: mark.title, note })} />
    <RemindField {mark} save={(remindMs) => run({ title: mark.title, remindMs })} />
  </div>
  {#if error}
    <p role="alert" class="text-[13px] text-destructive [overflow-wrap:anywhere]">
      {error}
    </p>
  {/if}
</section>
