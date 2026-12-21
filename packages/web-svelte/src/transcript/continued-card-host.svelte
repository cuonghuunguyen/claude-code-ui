<script lang="ts">
  // Test host of continued-card.svelte.test.ts: provides the source context and renders the card or the handoff row.
  import { QuickCompactSourceContext, type QuickCompactSource } from "@/lib/context";
  import ContinuedCard from "./continued-card.svelte";
  import HandoffRow from "./handoff-row.svelte";

  let { text, row, sessionId, source }: { text: string; row?: boolean; sessionId?: string; source?: QuickCompactSource } = $props();
  // svelte-ignore state_referenced_locally
  if (source) QuickCompactSourceContext.set(source);
</script>

{#if row}<HandoffRow {text} sessionId={sessionId ?? "src"} />{:else}<ContinuedCard {text} />{/if}
