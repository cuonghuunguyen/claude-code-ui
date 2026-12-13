<script lang="ts">
  // The new-session tab while its first prompt creates the session (GH-133): SessionPane's layout with the prompt, Thinking and skeletons.
  import type { Pending } from "@web/optimistic.ts";
  import { CARD } from "@web/app-layout.ts";
  import { emptySession } from "@web/store.ts";
  import type { SignalItem } from "@web/signal.ts";
  import { timelineKey } from "@web/new-session.ts";
  import { phone as phoneRune } from "@/lib/runes/narrow.svelte";
  import SkeletonHeader from "../transcript/session-skeleton-skeleton-header.svelte";
  import SkeletonComposer from "../transcript/session-skeleton-skeleton-composer.svelte";
  import VirtualTimeline from "../transcript/virtual-timeline.svelte";
  import PendingMessage from "../transcript/timeline-pending-message.svelte";
  import ThinkingRow from "./starting-session-thinking-row.svelte";

  interface Props {
    cwd: string;
    place?: string;
    pending: Pending[];
  }

  let { cwd, place, pending }: Props = $props();
  const phone = phoneRune();
  // Stable empty view (the pending bubbles read the view only for their rewind row).
  const EMPTY_VIEW = emptySession();
  const items: SignalItem[] = [];
</script>

<div class="{CARD} flex-1" data-testid="starting-session" aria-busy="true">
  {#if !phone.current}<SkeletonHeader {cwd} {place} />{/if}
  <VirtualTimeline {items} itemKey={timelineKey} {renderItem} {footer} />
  <SkeletonComposer />
</div>

{#snippet renderItem()}{/snippet}
{#snippet footer()}
  {#each pending as p, i (p.key)}
    <PendingMessage {p} view={EMPTY_VIEW} index={i} />
  {/each}
  <ThinkingRow class="mt-3" turn={pending[pending.length - 1]?.key} />
{/snippet}
