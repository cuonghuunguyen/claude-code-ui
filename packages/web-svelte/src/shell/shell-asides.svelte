<script lang="ts">
  // Aside overlays (App.tsx 4492-4547, docs/spec.md "Aside"): hidden with their owner's tab, still running and subscribed.
  import { useApp } from "./app-context.ts";
  import ShellAside from "./shell-aside.svelte";

  const app = useApp();
</script>

{#each app.asides.asides as a, i (a.id)}
  {#if app.split.visibleIds.includes(a.ownerId)}
    <ShellAside {a} {i} />
  {/if}
{/each}
