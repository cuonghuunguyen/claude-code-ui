<script lang="ts">
  import ChevronUpIcon from "@lucide/svelte/icons/chevron-up";
  import MessagesSquareIcon from "@lucide/svelte/icons/messages-square";
  import type { Discussion } from "@claude-ui/protocol";
  import { canSendOutcomes, counts } from "@web/discussions.ts";
  import { RING } from "@web/ring.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import Spin from "./outcome-popover-spin.svelte";
  import { BTN } from "./panel-shared.ts";

  interface Props {
    discussion: Discussion;
    queued: boolean;
    request: (m: Record<string, unknown>) => Promise<unknown>;
    onGo: () => void;
    onCancelSend: () => void;
    /** The message of a send a restart interrupted goes back into the prompt box. */
    onRestoreCarry?: () => void;
    onNotice?: (m: string) => void;
  }

  /** Banner above the prompt box while a Discussion is active or waiting to be sent (in the page flow, never over the composer). */
  let { discussion: d, queued, request, onGo, onCancelSend, onRestoreCarry, onNotice }: Props = $props();
  let confirm = $state(false);
  const c = $derived(counts(d));
  const waiting = $derived(c.open + c.summarizing);
  const run = (type: string) => request({ type, id: d.id }).catch((e: Error) => void onNotice?.(e.message));
</script>

<!-- svelte-ignore a11y_no_redundant_roles -->
<section role="region" aria-label={t("app.discussion.title")} data-discussion-banner="true" class="flex flex-col gap-1.5 rounded-[10px] border-[0.5px] border-border bg-muted p-2.5">
  <div class="flex flex-wrap items-center gap-2">
    {#if d.state === "ending"}
      <Spin />
    {:else}
      <MessagesSquareIcon aria-hidden="true" class="size-4 shrink-0" />
    {/if}
    <span class="min-w-fit max-w-full flex-1 text-[13px] [overflow-wrap:anywhere] max-md:basis-full">
      {d.state === "ending"
        ? queued && !waiting
          ? t("app.discussion.bannerQueued")
          : t("app.discussion.bannerEnding", { count: c.summarizing + c.open })
        : d.state === "sent" && !d.notice && !canSendOutcomes(d)
          ? t("app.discussion.state.endedEmpty")
          : t("app.discussion.banner", { count: d.points.length })}
    </span>
    {#if d.state === "active"}
      <span class="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground max-md:hidden">{t("app.discussion.counts", { done: c.done, open: c.open + c.summarizing + c.failed, skipped: c.skipped })}</span>
    {/if}
    {#if d.state === "active"}
      {#if confirm}
        <span role="group" aria-label={t("app.discussion.confirmCancel", { count: d.points.length })} class="flex basis-full flex-wrap items-center gap-1.5">
          <span class="text-[12px]">{t("app.discussion.confirmCancel", { count: d.points.length })}</span>
          <Button variant="destructive" size="sm" class={BTN} onclick={() => void run("discussion.cancel")}>
            {t("app.discussion.cancel")}
          </Button>
          <Button variant="ghost" size="sm" class={BTN} onclick={() => (confirm = false)}>
            {t("app.discussion.cancelEdit")}
          </Button>
        </span>
      {:else}
        <Button size="sm" class={BTN} onclick={() => void run("discussion.end")}>
          {t("app.discussion.end")}
        </Button>
        <Button variant="ghost" size="sm" class={BTN} onclick={() => (confirm = true)}>
          {t("app.discussion.cancel")}
        </Button>
        <Button variant="ghost" size="icon-sm" class="max-md:size-11 {RING}" aria-label={t("app.discussion.goPanel")} title={t("app.discussion.goPanel")} onclick={onGo}>
          <ChevronUpIcon aria-hidden="true" />
        </Button>
      {/if}
    {:else if d.state === "ending"}
      <Button variant="secondary" size="sm" class={BTN} onclick={onCancelSend}>
        {t("app.discussion.cancelSend")}
      </Button>
    {/if}
  </div>
  {#if d.state === "active"}
    <p class="text-[12px] text-muted-foreground">{t("app.discussion.helper")}</p>
  {/if}
  {#if d.notice}
    <p class="flex flex-wrap items-center gap-2 text-[12px] text-warning [overflow-wrap:anywhere]">
      {d.notice}
      {#if d.state !== "ending" && d.carry && onRestoreCarry}
        <Button variant="secondary" size="sm" class={BTN} onclick={onRestoreCarry}>
          {t("app.discussion.putBack")}
        </Button>
      {/if}
    </p>
  {/if}
</section>
