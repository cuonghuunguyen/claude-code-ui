<script lang="ts">
  // Test-only (slots.svelte.test.ts): the slot marks and a Thinking phrase inside the Slots provider, and optionally a prompt toolbar.
  import type { ComponentProps } from "svelte";
  import ToolStatusMark from "@/components/ai-elements/tool/tool-status-mark.svelte";
  import PromptToolbar from "@/composer/toolbar.svelte";
  import Slots from "./slots.svelte";
  import SlotsTestPhrase from "./slots-test-phrase.svelte";

  let { toolbar }: { toolbar?: ComponentProps<typeof PromptToolbar> } = $props();
</script>

<Slots>
  <ToolStatusMark state="input-available" />
  <ToolStatusMark state="output-available" />
  <SlotsTestPhrase turn="prompt-1" />
  {#if toolbar}<PromptToolbar {...toolbar} />{/if}
</Slots>
