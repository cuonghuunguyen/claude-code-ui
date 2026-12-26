<script lang="ts">
  // Queued messages (GH-77): chips above the prompt box. Each has Send now (steer), Edit (take back into the box) and Delete.
  import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import XIcon from "@lucide/svelte/icons/x";
  import { untrack } from "svelte";
  import type { QueuedPrompt } from "@claude-ui/protocol";
  import { dateFormat } from "@web/i18n.ts";
  import { summarizePasted } from "@web/pasted-text.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Held } from "./queue-chips.types.ts";

  interface Props {
    items: QueuedPrompt[];
    held?: Held;
    /** Why a bash item cannot run now (Send now is disabled with it as tooltip); undefined = it can. */
    bashWait?: string;
    onSendNow: (id: string) => void;
    onEdit: (id: string) => void;
    onDelete: (id: string) => void;
    /** Focus has nowhere to go: the last chip was removed by its own button. */
    onEmpty?: () => void;
  }

  type Action = "send" | "edit" | "delete";

  const BTN =
    "grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info pointer-coarse:size-11 max-md:size-11 [&_svg]:size-4";

  let { items, held, bashWait, onSendNow, onEdit, onDelete, onEmpty }: Props = $props();

  const heldText = (h: Held): string => {
    if (h.reason === "not_live") return t("session.queue.notLive");
    if (h.until === undefined) return t("session.queue.pausedUntilSend");
    return t("session.queue.pausedUntil", { time: dateFormat({ hour: "2-digit", minute: "2-digit" }).format(new Date(h.until)) });
  };

  let list: HTMLUListElement | undefined = $state();
  // After Send now or Delete the button is gone: focus the same button of the next row, else the previous one, else the caller.
  let focusAfter: { action: Action; index: number } | undefined;
  $effect(() => {
    const n = items.length;
    const f = focusAfter;
    if (!f) return;
    focusAfter = undefined;
    const row = list?.querySelectorAll("li")[Math.min(f.index, n - 1)];
    const button = row?.querySelector<HTMLElement>(`[data-action="${f.action}"]`);
    if (button) button.focus();
    else untrack(() => onEmpty?.());
  });
  const run = (action: Action, index: number, id: string) => {
    if (action !== "edit") focusAfter = { action, index };
    (action === "send" ? onSendNow : action === "edit" ? onEdit : onDelete)(id);
  };
  const shownOf = (item: QueuedPrompt) =>
    item.brief ? t("app.back.queueChip") : item.handoff ? t("app.continue.queueChip") : item.outcome ? t("session.point.queueChip") : item.discussion ? t(item.discussion.waiting ? "app.discussion.queueWaiting" : "app.discussion.banner", { count: item.discussion.waiting ? item.discussion.pending : item.discussion.points }) : summarizePasted(item.text);
</script>

{#if items.length}
  <!-- OpenCode composer dock anatomy (as the external-turn dock): rounded-xl, hairline border, layer-01 background. -->
  <section aria-label={t("session.queue.label")} data-testid="queue-chips" class="flex w-full min-w-0 flex-col gap-1 rounded-xl border-[0.5px] bg-muted px-2 py-2 text-sm">
    <h2 class="px-2 text-muted-foreground text-xs">{t("session.queue.heading", { count: items.length })}</h2>
    <span role="status" class="sr-only">{t("session.queue.status", { count: items.length })}</span>
    <ul bind:this={list} class="flex min-w-0 flex-col {items.length > 3 ? 'max-h-40 overflow-y-auto' : ''}">
      {#each items as item, i (item.id)}
        <!-- GH-622: the brief turn of a Back mark shows as a label, not its prompt text; it has no Edit. -->
        {@const shown = shownOf(item)}
        {@const label = (item.bash ? "! " : "") + shown.slice(0, 40)}
        {@const waits = !!item.bash && !!bashWait}
        <li class="flex min-h-9 min-w-0 flex-wrap items-center gap-1 max-md:min-h-11 pointer-coarse:min-h-11">
          {#if item.bash}
            <span aria-hidden="true" class="shrink-0 pl-2 font-mono text-muted-foreground">!</span>
          {/if}
          <span class="min-w-0 flex-1 truncate {item.bash ? 'font-mono' : 'px-2'}" title={shown}>{shown}</span>
          {#if item.imageCount > 0}
            <span class="shrink-0 rounded-md bg-secondary px-1.5 text-muted-foreground text-xs">+{t("session.queue.images", { count: item.imageCount })}</span>
          {/if}
          {#if !item.brief && !item.handoff && !item.outcome && !item.discussion}
            <button
              type="button"
              data-action="send"
              class="{BTN} aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              aria-label={t("session.queue.sendNowLabel", { label })}
              aria-disabled={waits || undefined}
              title={waits ? bashWait : item.bash ? t("session.queue.runNow") : t("session.queue.sendNow")}
              onclick={() => !waits && run("send", i, item.id)}
            >
              <ArrowUpIcon aria-hidden="true" />
            </button>
          {/if}
          {#if !item.brief && !item.handoff && !item.outcome && !item.discussion}
            <button type="button" data-action="edit" class={BTN} aria-label={t("session.queue.editLabel", { label })} title={t("session.queue.edit")} onclick={() => run("edit", i, item.id)}>
              <PencilIcon aria-hidden="true" />
            </button>
          {/if}
          <button type="button" data-action="delete" class={BTN} aria-label={item.discussion ? t("app.discussion.cancelSendQueued") : item.brief ? t("app.back.deleteQueued") : t("session.queue.deleteLabel", { label })} title={t("session.queue.delete")} onclick={() => run("delete", i, item.id)}>
            <XIcon aria-hidden="true" />
          </button>
          {#if item.error}
            <p role="alert" class="basis-full px-2 pb-1 text-destructive text-xs">{t(item.bash ? "session.queue.notRun" : "session.queue.notSent", { error: item.error })}</p>
          {/if}
        </li>
      {/each}
    </ul>
    {#if held}
      <p data-testid="queue-held" class="px-2 text-muted-foreground text-xs">{heldText(held)}</p>
    {/if}
  </section>
{/if}
