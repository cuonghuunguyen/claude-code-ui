<!-- Port of React streamdown 2.7 (Apache-2.0, Copyright Vercel, Inc.). Modified: Svelte instead of React. See THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  // React Streamdown `MarkdownA` with link safety on (its default): a button that asks before opening the external link.
  import type { Element } from "hast";
  import type { Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { portal } from "./portal";
  import SdIcon from "./sd-icon.svelte";
  import { classOf } from "./hast";
  import { lockScroll, SD_TEXT } from "./context";

  let { node, attrs, children }: { node: Element; attrs: Record<string, string | boolean>; children: Snippet } = $props();
  const href = $derived(typeof node.properties?.href === "string" ? node.properties.href : undefined);
  const incomplete = $derived(href === "streamdown:incomplete-link");
  let open = $state(false);
  let copied = $state(false);
  $effect(() => {
    if (!open) return;
    const unlock = lockScroll();
    const key = (e: KeyboardEvent) => e.key === "Escape" && (open = false);
    document.addEventListener("keydown", key);
    return () => (document.removeEventListener("keydown", key), unlock());
  });
  const click = (e: MouseEvent) => href && !incomplete && (e.preventDefault(), (open = true));
  const go = () => (href && window.open(href, "_blank", "noreferrer"), (open = false));
  async function copy() {
    try {
      await navigator.clipboard.writeText(href ?? "");
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      // As React Streamdown: nothing.
    }
  }
</script>

{#if href}
  <button class={cn("wrap-anywhere appearance-none text-left font-medium text-primary underline", classOf(node))} data-incomplete={incomplete} data-streamdown="link" onclick={click} type="button">{@render children()}</button>{#if open}
    <div use:portal class="fixed inset-0 z-50 flex items-center justify-center bg-background/50 backdrop-blur-sm" data-streamdown="link-safety-modal" onclick={() => (open = false)} onkeydown={(e) => e.key === "Escape" && (open = false)} role="button" tabindex="0">
      <div class="relative mx-4 flex w-full max-w-md flex-col gap-4 rounded-xl border bg-background p-6 shadow-lg" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()} role="presentation">
        <button class="absolute top-4 right-4 rounded-md p-1 text-muted-foreground transition-all hover:bg-muted hover:text-foreground" onclick={() => (open = false)} title={SD_TEXT.close} type="button"><SdIcon name="x" size={16} /></button>
        <div class="flex flex-col gap-2">
          <div class="flex items-center gap-2 font-semibold text-lg"><SdIcon name="external" size={20} /><span>{SD_TEXT.openExternalLink}</span></div>
          <p class="text-muted-foreground text-sm">{SD_TEXT.externalLinkWarning}</p>
        </div>
        <div class={cn("break-all rounded-md bg-muted p-3 font-mono text-sm", href.length > 100 && "max-h-32 overflow-y-auto")}>{href}</div>
        <div class="flex gap-2">
          <button class="flex flex-1 items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 font-medium text-sm transition-all hover:bg-muted" onclick={copy} type="button">
            {#if copied}<SdIcon name="check" size={14} /><span>{SD_TEXT.copied}</span>{:else}<SdIcon name="copy" size={14} /><span>{SD_TEXT.copyLink}</span>{/if}
          </button>
          <button class="flex flex-1 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground text-sm transition-all hover:bg-primary/90" onclick={go} type="button"><SdIcon name="external" size={14} /><span>{SD_TEXT.openLink}</span></button>
        </div>
      </div>
    </div>
  {/if}
{:else}
  <a {...attrs} class={cn("wrap-anywhere font-medium text-primary underline", classOf(node))} data-incomplete={incomplete} data-streamdown="link" rel="noreferrer" target="_blank">{@render children()}</a>
{/if}
