<script lang="ts">
  // Inline code that is a file reference (`src/a.ts:12`) is a button that opens it; other code stays as it is.
  import { fileRef } from "@web/file-refs.ts";
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";
  import { INLINE_CODE } from "@/markdown/elements";
  import { attrsOf, classOf } from "@/markdown/hast";
  import type { NodeProps } from "@/markdown/context";
  import { refClass, target } from "./file-links-target.ts";

  let { node, children }: NodeProps = $props();
  const tg = target();
  const text = $derived(node.children.length === 1 && node.children[0]!.type === "text" ? node.children[0]!.value : undefined);
  const ref = $derived(tg.open && tg.base && text ? fileRef(text, tg.base, tg.root) : undefined);
</script>

{#if ref}
  <button type="button" class={`rounded bg-muted px-1.5 py-0.5 font-mono text-sm ${refClass}`} title={t("files.openInDialog")} onclick={() => tg.open!(ref.path, ref.line)}>{text}</button>
{:else}
  <code {...attrsOf(node)} class={cn(INLINE_CODE, classOf(node))} data-streamdown="inline-code">{@render children?.()}</code>
{/if}
