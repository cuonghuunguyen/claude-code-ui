<script lang="ts">
  // The fence renderer of every language an enabled addon claims: plain code while it streams, then the addon's frame.
  import { CodeBlock } from "@/components/ai-elements/code-block";
  import AddonRender from "./addon-render.svelte";
  import type { FenceProps } from "./context";

  let { code, isIncomplete, language }: FenceProps = $props();
</script>

{#snippet plain()}<CodeBlock {code} language={language as never} />{/snippet}
{#if isIncomplete}
  {@render plain()}
{:else}
  <AddonRender target={`fence:${language}`} payload={{ fence: { lang: language, source: code } }} raw={plain} />
{/if}
