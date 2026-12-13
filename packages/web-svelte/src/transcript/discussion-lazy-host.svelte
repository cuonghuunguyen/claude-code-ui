<script lang="ts">
  // Test host: the Discussion panel, or the Point popup footer / banner / draft with props as in the React tests.
  import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
  import Panel from "./discussion-lazy.svelte";
  import Footer from "./discussion-lazy-point-footer.svelte";
  import Draft from "./discussion-lazy-draft-point-body.svelte";

  let { kind = "panel", discussion, point, request, onOpenPoint, onClose, stale, onSend, initial, onText }: {
    kind?: "panel" | "footer" | "draft";
    discussion?: Discussion;
    point?: DiscussionPoint;
    request?: (m: Record<string, unknown>) => Promise<unknown>;
    onOpenPoint?: (p: DiscussionPoint) => void;
    onClose?: () => void;
    stale?: boolean;
    onSend?: (text: string) => Promise<unknown>;
    initial?: string;
    onText?: (text: string) => void;
  } = $props();
</script>

{#if kind === "panel"}
  <Panel discussion={discussion!} request={request!} onOpenPoint={onOpenPoint ?? (() => {})} />
{:else if kind === "footer"}
  <Footer discussion={discussion!} point={point!} request={request!} {stale} {onClose} />
{:else}
  <Draft onSend={onSend!} {initial} {onText} />
{/if}
