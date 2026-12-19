<script lang="ts">
  // The `overlays` part 1 (App.tsx 4860-4887): the Quote button, the switch-Discussion dialog and the Discuss selection button, lazy loaded (React `lazy`, fallback null), then the guide tour (4841-4859).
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

{#if app.guide.guideRun}
  {@const run = app.guide.guideRun}
  {#key run.n}
    {#await import("@/chrome/guide-tour.svelte") then m}
      {@const GuideTour = m.default}
      <GuideTour ids={run.ids} start={run.start} host={app.guide.guideHost} onStep={(id) => app.guide.onStep(id)} onEnd={(o) => app.guide.endGuide(o)} returnFocus={app.guide.returnFocus()} />
    {/await}
  {/key}
{/if}
