<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { createRawTokens, highlightCode, tokenStyle, type BundledLanguage, type TokenizedCode } from "./highlight";

  type Props = { code: string; language: BundledLanguage; showLineNumbers?: boolean; class?: string };
  let { code, language, showLineNumbers = false, class: className }: Props = $props();

  // Line number styles using CSS counters
  const LINE_NUMBER_CLASSES = cn(
    "block",
    "before:content-[counter(line)]",
    "before:inline-block",
    "before:[counter-increment:line]",
    "before:w-8",
    "before:mr-4",
    "before:text-right",
    "before:text-muted-foreground/50",
    "before:font-mono",
    "before:select-none",
  );

  const rawTokens = $derived(createRawTokens(code));
  // Synchronous cache lookup: a cached result needs no state.
  const syncTokens = $derived(highlightCode(code, language) ?? rawTokens);
  // Async result (after shiki loads); reset when the code or language changes.
  let asyncTokens = $state<TokenizedCode | null>(null);
  $effect(() => {
    let cancelled = false;
    asyncTokens = null;
    highlightCode(code, language, (result) => {
      if (!cancelled) asyncTokens = result;
    });
    return () => {
      cancelled = true;
    };
  });
  const tokenized = $derived(asyncTokens ?? syncTokens);
</script>

<div class="relative overflow-auto">
  <pre
    class={cn("dark:!bg-[var(--shiki-dark-bg)] dark:!text-[var(--shiki-dark)] m-0 p-4 text-sm", className)}
    style="background-color:{tokenized.bg};color:{tokenized.fg}"
  ><code class={cn("font-mono text-sm", showLineNumbers && "[counter-increment:line_0] [counter-reset:line]")}>{#each tokenized.tokens as line, i (i)}<span class={showLineNumbers ? LINE_NUMBER_CLASSES : "block"}>{#if line.length === 0}{"\n"}{:else}{#each line as token, j (j)}<span class="dark:!bg-[var(--shiki-dark-bg)] dark:!text-[var(--shiki-dark)]" style={tokenStyle(token)}>{token.content}</span>{/each}{/if}</span>{/each}</code></pre>
</div>
