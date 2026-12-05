<script lang="ts">
  import type { ContextUsage } from "@claude-ui/protocol";
  import { colorOf, share } from "@web/context-meter-logic.ts";

  interface Props {
    usage: ContextUsage;
  }

  let { usage }: Props = $props();
</script>

<div data-testid="context-bar" data-part="context-bar" class="mt-3 flex h-2 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
  <!-- Buffer and free space fill the rest of the window; they are not in totalTokens. -->
  {#each usage.categories as c (c.name)}
    {#if c.kind === "used"}
      <span title={c.name} style:width={share(c.tokens, usage.maxTokens)} style:background={colorOf(c)}></span>
    {/if}
  {/each}
</div>
