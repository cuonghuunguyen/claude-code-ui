<script lang="ts">
  // Monospace output, cut to MAX_LINES lines until expanded. `plain`: Bash output, ANSI colors and no box of its own. `tail`: the cut keeps the last lines (live shell output).
  import { cn } from "@web/lib/utils";
  import { parseAnsi, type CSSProperties } from "@web/ansi.ts";
  import { MAX_LINES } from "@web/tool-card-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useExpanded } from "./tool-card.svelte.ts";

  let { id, text, error, plain = false, wrap = false, tail = false }: { id: string; text: string; error: boolean; plain?: boolean; wrap?: boolean; tail?: boolean } = $props();
  const exp = useExpanded(() => `lines:${id}`);
  const lines = $derived(text.replace(/\n$/, "").split("\n"));
  const shown = $derived(exp.open ? lines.join("\n") : (tail ? lines.slice(-MAX_LINES) : lines.slice(0, MAX_LINES)).join("\n"));
  const css = (s: CSSProperties) =>
    Object.entries(s)
      .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`)
      .join(";") || undefined;
</script>

<div>
  <pre
    class={cn(
      "overflow-x-auto font-mono text-xs",
      (error && !plain) || wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
      error && "text-destructive",
      !plain && "rounded-md p-2",
      !plain && (error ? "bg-destructive/10" : "bg-muted/50"),
    )}>{#if plain}{#each parseAnsi(shown) as seg, i (i)}<span style={css(seg.style)}>{seg.text}</span>{/each}{:else}{shown}{/if}</pre>
  {#if lines.length > MAX_LINES}
    <button type="button" class="mt-1 text-muted-foreground text-xs hover:underline" onclick={() => exp.onOpenChange(!exp.open)}>
      {exp.open ? t("session.toolCard.showLess") : t("session.toolCard.showAll", { count: lines.length })}
    </button>
  {/if}
</div>
