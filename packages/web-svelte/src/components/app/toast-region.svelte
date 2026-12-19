<script lang="ts">
  import type { Snippet } from "svelte";

  /** The one corner every toast stacks in (first child nearest the corner), so two at once never cover each other. Clicks pass through the gaps. */
  let { children }: { children?: Snippet } = $props();
</script>

<div data-testid="toast-region" data-part="toast-region" class="pointer-events-none fixed right-4 bottom-4 z-1000 flex w-[calc(100vw-2rem)] flex-col-reverse gap-2 min-[601px]:right-8 min-[601px]:bottom-[max(3rem,var(--assistant-bubble-top,0px))] min-[601px]:w-80">
  {@render children?.()}
</div>
