<script lang="ts">
  import type { Component } from "svelte";
  import Check from "@lucide/svelte/icons/check";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import Clock from "@lucide/svelte/icons/clock";
  import Hourglass from "@lucide/svelte/icons/hourglass";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import { BLOCKING, KIND_LABEL, waitLabel, type AttentionKind, type AttentionRow } from "@web/focus.ts";
  import { timeAgo } from "@web/sessions.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    row: AttentionRow;
    title: string;
    now: number;
    selected: boolean;
    onSelect: () => void;
    onAct: () => void;
  }

  let { row, title, now, selected, onSelect, onAct }: Props = $props();

  const KIND_ICON: Record<AttentionKind, { icon: Component<{ class?: string; "aria-hidden"?: "true" }>; tone: string }> = {
    escalated: { icon: CircleAlert, tone: "text-warning" },
    permission: { icon: CircleAlert, tone: "text-warning" },
    question: { icon: CircleAlert, tone: "text-warning" },
    error: { icon: TriangleAlert, tone: "text-destructive" },
    limit: { icon: Clock, tone: "text-muted-foreground" },
    stuck: { icon: Hourglass, tone: "text-muted-foreground" },
    finished: { icon: Check, tone: "text-success" },
  };

  const kind = $derived(KIND_ICON[row.kind]);
  const kindTone = $derived(BLOCKING.has(row.kind) ? "text-warning" : row.kind === "error" ? "text-destructive" : "text-muted-foreground");
  const age = $derived(row.request ? waitLabel(now - row.since) : row.kind === "stuck" ? "" : timeAgo(row.since, now));
</script>

{#snippet select()}
  {@const Icon = kind.icon}
  <button
    type="button"
    aria-current={selected || undefined}
    class="flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-lg px-2.5 py-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
    onclick={onSelect}
    data-testid="focus-row"
    data-part="focus-row"
    data-row-id={row.id}
    data-kind={row.kind}
  >
    <Icon class="mt-0.5 size-4 shrink-0 {kind.tone}" aria-hidden="true" />
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="flex items-baseline gap-1.5">
        <span class="shrink-0 font-medium text-xs {kindTone}">{KIND_LABEL[row.kind]}</span>
        <span class="min-w-0 flex-1 truncate font-medium">{title}</span>
      </span>
      <span class="truncate text-muted-foreground text-xs">{row.reason}</span>
      {#if row.detail}<span class="truncate text-muted-foreground text-xs">{row.detail}</span>{/if}
    </span>
    <span class="shrink-0 text-muted-foreground text-xs tabular-nums" data-testid="focus-wait">{age}</span>
  </button>
{/snippet}

{#if row.request}
  <div class="flex rounded-lg {selected ? 'bg-secondary ring-2 ring-foreground' : ''}">{@render select()}</div>
{:else}
  <div class="flex items-start gap-1 rounded-lg {selected ? 'bg-secondary ring-2 ring-foreground' : ''}">
    {@render select()}
    <Button type="button" variant="outline" size="sm" class="mt-1.5 mr-1.5 shrink-0 max-md:h-11 pointer-coarse:h-11" onclick={onAct} data-testid="focus-row-action">
      {row.action === "cancel_continue" ? t("app.focusPage.cancelContinue") : t("app.focusPage.openSession")}
    </Button>
  </div>
{/if}
