<script lang="ts">
  import { Message, MessageActions, MessageContent } from "@/components/ai-elements/message";
  import { smoothText } from "@/lib/runes/smooth.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import QuoteAction from "./quote-button-quote-action.svelte";
  import { FILE_LINK_PROPS } from "./timeline-file-link-props.ts";

  let { text, streaming }: { text: string; streaming: boolean } = $props();
  const smooth = smoothText(() => text, () => streaming);
  const shown = $derived(smooth.current);
  const revealing = $derived(streaming || shown.length < text.length);
  // A text with a `<details>` that streamed stays in streaming mode: the static mode renders another tree, which would remount the cards and close the ones the user opened (GH-1052). The repair of incomplete Markdown stops with the reveal.
  let streamed = false;
  const mode = $derived.by(() => {
    if (revealing && text.includes("<details")) streamed = true;
    return revealing || streamed ? "streaming" : "static";
  });
</script>

<!-- OpenCode text part margin-top 24px, on top of the 12px timeline gap. -->
<Message from="assistant" class="relative mt-6" data-testid="assistant-text" data-part="assistant-text">
  <MessageContent>
    <MessageResponse {mode} isAnimating={revealing} parseIncompleteMarkdown={revealing} {...FILE_LINK_PROPS} children={shown} />
  </MessageContent>
  <!-- Overlay in the 24px gap above the text: no height added; touch uses the floating Quote button. -->
  {#if !revealing}
    <MessageActions class="absolute -top-7 right-0 opacity-0 transition-opacity motion-reduce:transition-none group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:hidden">
      <QuoteAction {text} />
    </MessageActions>
  {/if}
</Message>
