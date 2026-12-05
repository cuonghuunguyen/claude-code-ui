<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";
  import { CodeBlock } from "../code-block";

  /** `output`: string or object is drawn as a JSON code block; anything else through `children` (React: a ReactNode output) or as text. */
  type Props = Omit<HTMLAttributes<HTMLDivElement>, "children"> & { output?: unknown; errorText?: string; children?: Snippet };
  let { class: className, output, errorText, children, ...rest }: Props = $props();
  const kind = $derived(typeof output === "string" ? "string" : typeof output === "object" && output !== null && !children ? "object" : "node");
</script>

{#if output || errorText}
  <div class={cn("space-y-2", className)} {...rest}>
    <h4 class="font-medium text-muted-foreground text-xs uppercase tracking-wide">{errorText ? t("session.ai.error") : t("session.ai.result")}</h4>
    <div class={cn("overflow-x-auto rounded-md text-xs [&_table]:w-full", errorText ? "bg-destructive/10 text-destructive" : "bg-muted/50 text-foreground")}>
      {#if errorText}<div>{errorText}</div>{/if}
      {#if kind === "string"}
        <CodeBlock code={output as string} language="json" />
      {:else if kind === "object"}
        <CodeBlock code={JSON.stringify(output, null, 2)} language="json" />
      {:else if children}
        <div>{@render children()}</div>
      {:else}
        <div>{output}</div>
      {/if}
    </div>
  </div>
{/if}
