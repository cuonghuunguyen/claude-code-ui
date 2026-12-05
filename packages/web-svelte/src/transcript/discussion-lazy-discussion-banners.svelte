<script lang="ts">
  import type { Discussion } from "@claude-ui/protocol";
  import Banner from "./discussion-lazy-discussion-banner.svelte";

  interface Props {
    discussions: Discussion[];
    queue?: readonly { id: string; discussion?: { id: string } }[];
    request: (m: Record<string, unknown>) => Promise<unknown>;
    onNotice?: (m: string) => void;
    /** Take the queued announce item back (its text returns to the prompt box). */
    onCancelQueued: (itemId: string) => void;
    /** The typed message of an interrupted send goes back into the prompt box. */
    onTakeBack: (text: string) => void;
  }

  /** The banners of a session: one per Discussion that is active, waiting for its send or holding a typed message. */
  let { discussions, queue, request, onNotice, onCancelQueued, onTakeBack }: Props = $props();
</script>

{#each discussions as d (d.id)}
  {@const item = queue?.find((i) => i.discussion?.id === d.id)}
  <Banner
    discussion={d}
    queued={!!item}
    {request}
    {onNotice}
    onGo={() => {
      const el = [...document.querySelectorAll<HTMLElement>("[data-discussion-panel]")].find((e) => e.dataset.discussionPanel === d.partId);
      el?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      el?.focus({ preventScroll: true });
    }}
    onRestoreCarry={() => void request({ type: "discussion.cancelSend", id: d.id }).then((r) => onTakeBack((r as { carry?: string }).carry ?? ""), () => {})}
    onCancelSend={() => (item ? onCancelQueued(item.id) : void request({ type: "discussion.cancelSend", id: d.id }).catch(() => {}))}
  />
{/each}
