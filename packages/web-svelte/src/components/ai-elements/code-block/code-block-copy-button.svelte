<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import Check from "@lucide/svelte/icons/check";
  import Copy from "@lucide/svelte/icons/copy";
  import { cn } from "@web/lib/utils";
  import { Button } from "../../ui/button";
  import { CodeBlockContext } from "./code-block-context";

  type Props = ComponentProps<typeof Button> & { onCopy?: () => void; onError?: (error: Error) => void; timeout?: number };
  let { onCopy, onError, timeout = 2000, children, class: className, ...rest }: Props = $props();
  let isCopied = $state(false);
  let timer = 0;
  const ctx = CodeBlockContext.get();

  async function copyToClipboard() {
    if (typeof window === "undefined" || !navigator?.clipboard?.writeText) {
      onError?.(new Error("Clipboard API not available"));
      return;
    }
    try {
      if (!isCopied) {
        await navigator.clipboard.writeText(ctx.code);
        isCopied = true;
        onCopy?.();
        timer = window.setTimeout(() => (isCopied = false), timeout);
      }
    } catch (error) {
      onError?.(error as Error);
    }
  }
  $effect(() => () => window.clearTimeout(timer));
</script>

<Button class={cn("shrink-0", className)} onclick={copyToClipboard} size="icon" variant="ghost" {...rest}>
  {#if children}{@render children()}{:else if isCopied}<Check size={14} />{:else}<Copy size={14} />{/if}
</Button>
