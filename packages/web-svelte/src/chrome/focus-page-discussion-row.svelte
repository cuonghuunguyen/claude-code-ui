<script lang="ts">
  import type { DiscussionRow } from "@web/focus.ts";
  import { RING } from "@web/ring.ts";
  import { timeAgo } from "@web/sessions.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    row: DiscussionRow;
    title: string;
    now: number;
    onOpen: () => void;
    onAct: (type: "discussion.end" | "discussion.update") => void;
  }

  /** A Discussion: session and reply, the counts, and Open, End or Send update beside it. */
  let { row, title, now, onOpen, onAct }: Props = $props();

  const d = $derived(row.discussion);
  const counts = $derived.by(() => {
    const writing = d.points.filter((p) => p.status === "summarizing").length;
    return [t("app.discussion.focusPoints", { count: row.points }), writing ? t("app.discussion.focusWriting", { count: writing }) : undefined, row.edited ? t("app.discussion.edited") : undefined].filter(Boolean).join(" · ");
  });
</script>

<li class="flex flex-wrap items-start gap-1 rounded-lg px-1 py-1" data-testid="focus-discussion-row">
  <div class="flex min-w-0 flex-1 basis-48 flex-col px-1.5 py-1 text-sm">
    <span class="flex items-baseline gap-1.5">
      <span class="shrink-0 font-[530] text-[11px] text-muted-foreground">{t("app.discussion.title")}</span>
      <span class="min-w-0 flex-1 truncate font-medium">{title}</span>
      <span class="shrink-0 text-muted-foreground text-xs tabular-nums">{timeAgo(d.at, now)}</span>
    </span>
    <span class="truncate text-muted-foreground text-xs" title={d.title}>{d.title}</span>
    <span class="truncate text-muted-foreground text-xs">{counts}</span>
  </div>
  <div class="flex shrink-0 flex-wrap gap-2 max-sm:basis-full max-sm:px-1.5">
    <Button type="button" variant="outline" size="sm" class="max-md:h-11 {RING}" onclick={onOpen}>{t("app.back.open")}</Button>
    {#if d.state === "active" && row.pending === 0}
      <Button type="button" variant="ghost" size="sm" class="max-md:h-11 max-md:px-3 {RING}" onclick={() => onAct("discussion.end")}>{t("app.discussion.end")}</Button>
    {/if}
    {#if d.state === "sent" && row.edited > 0}
      <Button type="button" variant="ghost" size="sm" class="max-md:h-11 max-md:px-3 {RING}" onclick={() => onAct("discussion.update")}>{t("app.discussion.sendUpdate")}</Button>
    {/if}
  </div>
</li>
