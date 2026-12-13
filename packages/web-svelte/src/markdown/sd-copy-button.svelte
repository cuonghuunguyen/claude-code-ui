<!-- Port of React streamdown 2.7 (Apache-2.0, Copyright Vercel, Inc.). Modified: Svelte instead of React. See THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  // React Streamdown `CodeBlockCopyButton`: copies `code`, a check for 2 s, disabled while the text streams.
  import SdIcon from "./sd-icon.svelte";
  import { MarkdownRenderContext, SD_TEXT } from "./context";
  import { ACTION_BTN } from "./elements";

  let { code }: { code: string } = $props();
  const r = MarkdownRenderContext.get();
  let copied = $state(false);
  let timer = 0;
  $effect(() => () => clearTimeout(timer));
  async function copy() {
    if (copied || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(code);
      copied = true;
      timer = window.setTimeout(() => (copied = false), 2000);
    } catch {
      // As React Streamdown without onError: nothing.
    }
  }
</script>

<button aria-label={SD_TEXT.copyCode} class={ACTION_BTN} data-streamdown="code-block-copy-button" disabled={r.isAnimating} onclick={copy} title={SD_TEXT.copyCode} type="button"><SdIcon name={copied ? "check" : "copy"} size={14} /></button>
{#if copied}<output aria-live="polite" class="sr-only">{SD_TEXT.copied}</output>{/if}
