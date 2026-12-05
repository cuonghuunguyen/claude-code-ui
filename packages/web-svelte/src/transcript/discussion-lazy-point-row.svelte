<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import SquareArrowOutUpRightIcon from "@lucide/svelte/icons/square-arrow-out-up-right";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
  import { editedSinceSent, excerptOf } from "@web/discussions.ts";
  import { RING } from "@web/ring.ts";
  import { Badge } from "@/components/ui/badge";
  import { Button } from "@/components/ui/button";
  import { Skeleton } from "@/components/ui/skeleton";
  import { pointStale } from "@/lib/runes/discussions.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { missing } from "@/lib/runes/point-highlights.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import OutcomeEditor from "./discussion-lazy-outcome-editor.svelte";
  import StatusIcon from "./outcome-popover-status-icon.svelte";
  import { BTN } from "./panel-shared.ts";

  interface Props {
    n: number;
    d: Discussion;
    p: DiscussionPoint;
    request: (m: Record<string, unknown>) => Promise<unknown>;
    onOpen: () => void;
    onNotice?: (m: string) => void;
  }

  let { n, d, p, request, onOpen, onNotice }: Props = $props();
  let editing = $state(false);
  let confirm = $state(false);
  let open = $state(false);
  const run = (type: string, extra: Record<string, unknown> = {}) => request({ type, id: d.id, pointId: p.id, ...extra }).catch((e: Error) => void onNotice?.(e.message));
  const excerpt = $derived(excerptOf(p, 400));
  const edited = $derived(editedSinceSent(d, p));
  const busy = $derived(p.status === "summarizing");
  const stale = pointStale(() => p.sessionId);
  const lost = missing();
</script>

<li class="flex flex-col gap-1.5 rounded-md border-[0.5px] border-border bg-background p-2.5" data-point={p.id}>
  <div class="flex flex-wrap items-center gap-2">
    <StatusIcon status={p.status} />
    <button type="button" class="min-w-0 flex-1 rounded-sm text-left text-[13px] {open ? '' : 'line-clamp-1'} {RING}" aria-expanded={open} onclick={() => (open = !open)} title={excerpt ?? t("app.discussion.wholeReply")}>
      <span class="font-[530]">{n}. </span>
      {excerpt ? `“${excerpt}”` : t("app.discussion.wholeReply")}
    </button>
    <span class="text-[11px] text-muted-foreground">{t(`app.discussion.status.${p.status}`)}</span>
    {#if edited}<Badge variant="secondary">{t("app.discussion.edited")}</Badge>{/if}
    {#if lost.current.has(p.id)}<Badge variant="secondary">{t("app.discussion.excerptMissing")}</Badge>{/if}
  </div>
  {#if p.title}
    <p class="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">{p.title}</p>
  {/if}
  {#if busy}
    <div class="flex flex-col gap-2" aria-hidden="true">
      <Skeleton class="h-3 w-full" />
      <Skeleton class="h-3 w-3/4" />
    </div>
  {:else if editing}
    <OutcomeEditor
      label={t("app.discussion.outcomeLabel", { n })}
      initial={p.outcome ?? ""}
      onCancel={() => (editing = false)}
      onSave={(outcome) => void run("discussion.outcome", { outcome }).then(() => (editing = false))}
    />
  {:else if p.status === "failed"}
    <p class="text-[13px] text-destructive [overflow-wrap:anywhere]">{t("app.discussion.failed", { reason: p.error ?? "" })}</p>
  {:else if p.outcome}
    <MessageResponse class="text-sm leading-[1.6] [overflow-wrap:anywhere] {open ? '' : 'line-clamp-2'}" children={p.outcome} />
  {:else}
    <p class="text-[13px] text-muted-foreground">{t("app.discussion.noOutcome")}</p>
  {/if}
  <div class="flex flex-wrap items-center gap-1.5">
    <Button variant="secondary" size="sm" class={BTN} onclick={onOpen}>
      <SquareArrowOutUpRightIcon aria-hidden="true" />
      {t("app.discussion.openPoint")}
    </Button>
    {#if !busy && p.status !== "skipped" && !(p.status === "done" && stale.current === false)}
      <Button variant="ghost" size="sm" class={BTN} onclick={() => void run("discussion.done")}>
        {#if p.status === "done"}<RefreshCwIcon aria-hidden="true" />{:else}<CheckIcon aria-hidden="true" />{/if}
        {t(p.status === "failed" ? "app.discussion.retry" : p.status === "done" ? "app.discussion.regenerate" : "app.discussion.done")}
      </Button>
    {/if}
    {#if (p.status === "done" || p.status === "failed") && !editing && !busy}
      <Button variant="ghost" size="sm" class={BTN} onclick={() => (editing = true)}>
        <PencilIcon aria-hidden="true" />
        {t("app.discussion.edit")}
      </Button>
    {/if}
    {#if !busy}
      <Button variant="ghost" size="sm" class={BTN} onclick={() => void run("discussion.skip", { skipped: p.status !== "skipped" })}>
        {t(p.status === "skipped" ? "app.discussion.include" : "app.discussion.skip")}
      </Button>
    {/if}
    {#if confirm}
      <span role="group" aria-label={t("app.discussion.confirmDelete")} class="ml-auto flex flex-wrap items-center gap-1.5">
        <span class="text-[12px]">{t("app.discussion.confirmDelete")}</span>
        <Button variant="destructive" size="sm" class={BTN} onclick={() => void run("discussion.deletePoint")}>
          {t("app.discussion.confirmYes")}
        </Button>
        <Button variant="ghost" size="sm" class={BTN} onclick={() => (confirm = false)}>
          {t("app.discussion.cancelEdit")}
        </Button>
      </span>
    {:else}
      <Button variant="ghost" size="sm" class="ml-auto {BTN}" aria-label={t("app.discussion.deleteLabel", { n })} title={t("app.discussion.delete")} onclick={() => (confirm = true)}>
        <Trash2Icon aria-hidden="true" />
      </Button>
    {/if}
  </div>
</li>
