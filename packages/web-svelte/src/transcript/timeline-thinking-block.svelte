<script lang="ts">
  // The model's thinking as one collapsible row (GH-1311): preview and duration collapsed, markdown opened; open while it streams.
  import Brain from "@lucide/svelte/icons/brain";
  import type { Part } from "@claude-ui/protocol";
  import { duration } from "@web/duration.ts";
  import { thinkingPreview } from "@web/thinking.ts";
  import { Shimmer } from "@/components/ai-elements/shimmer";
  import { Tool, ToolChevron, ToolContent, toolRowClass } from "@/components/ai-elements/tool";
  import { CollapsibleTrigger } from "@/components/ui/collapsible";
  import { FILE_LINK_PROPS } from "@/files/file-links";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import { useExpanded } from "./tool-card.svelte.ts";

  let { part }: { part: Extract<Part, { type: "thinking" }> } = $props();
  // A click that closes the row while it streams keeps it closed.
  let userClosed = $state(false);
  const exp = useExpanded(() => `thinking:${part.id}`, () => part.streaming && !userClosed);
  const change = (next: boolean) => {
    if (part.streaming && !next) userClosed = true;
    exp.onOpenChange(next);
  };
  const preview = $derived(thinkingPreview(part.text));
  const took = $derived(!part.streaming && (part.durationMs ?? 0) >= 1000 ? duration(part.durationMs!) : "");
</script>

<Tool data-testid="thinking-block" data-streaming={part.streaming || undefined} open={exp.open} onOpenChange={change}>
  <CollapsibleTrigger class={toolRowClass} aria-label={t("app.timeline.thinkingToggle")}>
    <Brain class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    {#if part.streaming}<Shimmer as="span" class="font-medium" text={t("app.timeline.thinking")} />{:else}<span class="font-medium">{t("app.timeline.thinking")}</span>{/if}
    <span class="min-w-0 truncate text-muted-foreground" data-testid="thinking-preview">{preview}</span>
    <span class="ml-auto flex shrink-0 items-center gap-2">
      {#if took}<span class="text-muted-foreground text-xs tabular-nums" data-testid="thinking-duration">{took}</span>{/if}
      <ToolChevron />
    </span>
  </CollapsibleTrigger>
  <ToolContent class="pl-3 text-[13px] text-muted-foreground">
    <MessageResponse mode={part.streaming ? "streaming" : "static"} isAnimating={part.streaming} parseIncompleteMarkdown={part.streaming} {...FILE_LINK_PROPS} children={part.text} />
  </ToolContent>
</Tool>
