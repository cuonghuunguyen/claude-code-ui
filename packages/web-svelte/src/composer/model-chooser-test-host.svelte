<script lang="ts">
  // Test-only: a chooser (Chooser or ModelChooser) whose footer snippet renders the model picker's footer, the way the toolbar does.
  import type { Component } from "svelte";
  import ModelFooter from "./toolbar-model-footer.svelte";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let { chooser, footer, ...rest }: { chooser: Component<any>; footer?: { error?: string; onRetry?: () => void; onConnect: () => void }; [k: string]: unknown } = $props();
  const Chooser = $derived(chooser);
</script>

{#snippet foot(close: () => void)}
  {#if footer}<ModelFooter error={footer.error} onRetry={footer.onRetry ?? (() => {})} onConnect={footer.onConnect} {close} />{/if}
{/snippet}

<Chooser {...rest} footer={footer ? foot : undefined} />
