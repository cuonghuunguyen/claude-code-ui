<script lang="ts">
  // Test-only: the same PastedBlock inside another element type, so the block remounts (a pending prompt bubble replaced by its echo).
  import PastedBlock from "./pasted-text.svelte";

  let { wrap, body, id }: { wrap: "div" | "section"; body: string; id: string } = $props();
</script>

{#if wrap === "div"}
  <div data-testid="pending"><PastedBlock {body} {id} /></div>
{:else}
  <section><PastedBlock {body} {id} /></section>
{/if}
