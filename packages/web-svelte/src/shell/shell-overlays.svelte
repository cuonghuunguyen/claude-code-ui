<script lang="ts">
  // The `overlays` part 1 (App.tsx 4860-4887): the Quote button, the switch-Discussion dialog and the Discuss selection button, lazy loaded (React `lazy`, fallback null).
  import QuoteButton from "@/transcript/quote-button.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
</script>

<QuoteButton onQuote={(q) => app.asides.quoteSelection(q)} />
{#if app.asides.switching}
  {#await import("@/transcript/discussion-lazy-switch-discussion-dialog.svelte") then m}
    {@const SwitchDiscussionDialog = m.default}
    <SwitchDiscussionDialog onCancel={() => (app.asides.switching = undefined)} onConfirm={() => app.asides.confirmSwitch()} />
  {/await}
{/if}
{#await import("@/transcript/discussion-lazy-discuss-selection.svelte") then m}
  {@const DiscussSelection = m.default}
  <DiscussSelection onDiscuss={(ownerId, draft) => app.asides.startPointDraft(ownerId, draft)} />
{/await}
