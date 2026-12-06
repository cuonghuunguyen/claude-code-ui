<script lang="ts">
  // Test-only (slots.svelte.test.ts): the Thinking row's text, the theme phrase of a turn or the built-in label.
  import { thinkingPhrase } from "./slots-runes.svelte";

  let { turn }: { turn?: string } = $props();
  const phrase = thinkingPhrase(() => turn);
</script>

<b data-testid="phrase">{phrase.current ?? "Thinking"}</b>
