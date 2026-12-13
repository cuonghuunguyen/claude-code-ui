<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";
  import { cn } from "@web/lib/utils";
  import { CollapsibleTrigger } from "../../ui/collapsible";
  import ToolChevron from "./tool-chevron.svelte";
  import ToolStatusMark from "./tool-status-mark.svelte";
  import { toolRowClass, type ToolState } from "./types";

  /** Borderless row: tool name, muted summary, meta, status, chevron (OpenCode basic-tool trigger). */
  type Props = Omit<ComponentProps<typeof CollapsibleTrigger>, "children" | "title" | "type"> & {
    title?: string;
    /** One-line summary of the input, shown after the tool name; a string is truncated at the end. */
    summary?: string | Snippet;
    /** Shown before the status, e.g. diff stats. */
    meta?: Snippet;
    /** Native tooltip of the whole row, e.g. the full file path. */
    tooltip?: string;
    /** Shown instead of the state's own label, e.g. "Stopped" on output-denied. */
    statusLabel?: string;
    /** `"dynamic-tool"` (with `toolName`) or `"tool-<name>"`. */
    type: string;
    state: ToolState;
    toolName?: string;
  };
  let { class: className, title, summary, meta, tooltip, statusLabel, type, state, toolName, ...rest }: Props = $props();
  const derivedName = $derived(type === "dynamic-tool" ? toolName : type.split("-").slice(1).join("-"));
</script>

<CollapsibleTrigger class={cn(toolRowClass, className)} title={tooltip} {...rest}>
  <span class="shrink-0 font-medium">{title ?? derivedName}</span>
  {#if typeof summary === "string"}
    {#if summary}<span class="min-w-0 truncate text-muted-foreground">{summary}</span>{/if}
  {:else if summary}
    {@render summary()}
  {/if}
  <span class="ml-auto flex shrink-0 items-center gap-2">
    {@render meta?.()}
    <ToolStatusMark {state} label={statusLabel} />
    <ToolChevron />
  </span>
</CollapsibleTrigger>
