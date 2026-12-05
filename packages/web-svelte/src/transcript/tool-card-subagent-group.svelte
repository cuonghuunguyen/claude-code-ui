<script lang="ts">
  // A subagent run: header with description and status; `children` is its nested timeline. `awaiting`: a child call waits for a permission answer.
  // `onOpen`: opens the run's subagent view (Open icon right of the header).
  import type { Snippet } from "svelte";
  import SquareArrowOutUpRight from "@lucide/svelte/icons/square-arrow-out-up-right";
  import { label, STATE, text } from "@web/tool-card-logic.ts";
  import { Tool, ToolContent, ToolHeader, ToolOutput } from "@/components/ai-elements/tool";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Subagent, ToolResult } from "./tool-card.types.ts";
  import { useExpanded } from "./tool-card.svelte.ts";

  interface Props {
    part: Subagent;
    result?: ToolResult;
    awaiting?: boolean;
    onOpen?: () => void;
    children: Snippet;
  }

  let { part, result, awaiting, onOpen, children }: Props = $props();
  const exp = useExpanded(() => part.id, () => !!awaiting);
</script>

<Tool data-testid="subagent" data-status={part.status} open={exp.open} onOpenChange={exp.onOpenChange}>
  <div class="flex items-center gap-1">
    <ToolHeader type="dynamic-tool" toolName="Agent" state={STATE[part.status]} statusLabel={label(part.status)} summary={part.description} class="min-w-0 flex-1" />
    {#if onOpen}
      <button
        type="button"
        aria-label={t("session.toolCard.openSubagentLabel", { description: part.description })}
        title={t("session.toolCard.openSubagent")}
        data-testid="subagent-open"
        class="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info pointer-coarse:size-11"
        onclick={onOpen}
      >
        <SquareArrowOutUpRight aria-hidden="true" class="size-4" />
      </button>
    {/if}
  </div>
  <ToolContent class="space-y-2 border-l-2 pl-3">
    {@render children()}
    {#if result}
      <ToolOutput output={result.isError ? undefined : result.output} errorText={result.isError ? text(result.output) : undefined} />
    {/if}
  </ToolContent>
</Tool>
