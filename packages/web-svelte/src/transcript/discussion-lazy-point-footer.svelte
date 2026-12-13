<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import OutcomeEditor from "./discussion-lazy-outcome-editor.svelte";
  import Spin from "./outcome-popover-spin.svelte";
  import { BTN } from "./panel-shared.ts";

  interface Props {
    discussion: Discussion;
    point: DiscussionPoint;
    request: (m: Record<string, unknown>) => Promise<unknown>;
    stale?: boolean;
    onClose?: () => void;
  }

  /** Footer of a Point popup: Done / Regenerate, Skip, and the outcome card (writing, text with Edit, failure). */
  let { discussion: d, point: p, request, stale, onClose }: Props = $props();
  let editing = $state(false);
  const run = (type: string, extra: Record<string, unknown> = {}) => request({ type, id: d.id, pointId: p.id, ...extra }).catch(() => {});
  const busy = $derived(p.status === "summarizing");
  // A done Point with no message since its outcome: Done only closes the popup (no new outcome turn).
  const closes = $derived(p.status === "done" && stale === false && !!onClose);
</script>

<footer aria-label={t("session.point.footerLabel")} class="flex shrink-0 flex-col gap-2 border-t bg-muted p-2.5" data-point-footer="true">
  {#if busy}
    <p role="status" class="flex items-center gap-2 text-[13px] text-muted-foreground">
      <Spin />
      {t("app.discussion.status.summarizing")}
    </p>
  {:else if editing}
    <OutcomeEditor label={t("session.point.outcome")} initial={p.outcome ?? ""} onCancel={() => (editing = false)} onSave={(outcome) => void run("discussion.outcome", { outcome }).then(() => (editing = false))} />
  {:else if p.status === "failed"}
    <p role="alert" class="text-[13px] text-destructive [overflow-wrap:anywhere]">
      {t("session.point.failed", { reason: p.error ?? "" })}
    </p>
  {:else if p.status === "skipped"}
    <p class="text-[13px] text-muted-foreground">{t("session.point.skipped")}</p>
  {:else if p.outcome}
    <div class="flex flex-col gap-1">
      <span class="font-[530] text-[11px] text-muted-foreground">{t("session.point.outcome")}</span>
      <MessageResponse class="text-sm leading-[1.6] [overflow-wrap:anywhere]" children={p.outcome} />
    </div>
  {/if}
  <div class="flex flex-wrap items-center justify-end gap-2">
    {#if p.status === "done" && !editing}
      <Button variant="ghost" size="sm" class={BTN} onclick={() => (editing = true)}>
        <PencilIcon aria-hidden="true" />
        {t("app.discussion.edit")}
      </Button>
    {/if}
    <Button variant="secondary" size="sm" class={BTN} onclick={() => void run("discussion.skip", { skipped: p.status !== "skipped" })}>
      {t(p.status === "skipped" ? "app.discussion.include" : "app.discussion.skip")}
    </Button>
    {#if p.status !== "skipped"}
      <Button size="sm" class={BTN} disabled={busy} onclick={() => (closes ? onClose!() : void run("discussion.done"))}>
        <CheckIcon aria-hidden="true" />
        {t(p.status === "failed" ? "app.discussion.retry" : p.status === "done" && !closes ? "app.discussion.regenerate" : "app.discussion.done")}
      </Button>
    {/if}
  </div>
</footer>
