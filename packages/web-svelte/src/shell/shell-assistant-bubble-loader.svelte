<script lang="ts">
  // The Assistant bubble loads once the daemon names an Assistant folder (docs/spec.md "Assistant: bubble"): the entry chunk keeps only this loader.
  import SessionSkeleton from "@/transcript/session-skeleton.svelte";
  import { useApp } from "./app-context.ts";
  import SessionTab from "./session-tab.svelte";

  const app = useApp();
</script>

{#if app.conn.assistantCwd && !app.popup}
  {#await import("./shell-assistant-bubble.svelte") then m}
    {@const Bubble = m.default}
    <Bubble Tab={SessionTab} Skeleton={SessionSkeleton} />
  {/await}
{/if}
