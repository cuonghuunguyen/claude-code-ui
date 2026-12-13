<script lang="ts">
  import { untrack } from "svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import { isExpanded, setExpanded } from "./timeline.ts";

  let { id, summary }: { id: string; summary?: string } = $props();
  // Outside the item: an item leaving the rendered window keeps its open summary.
  let open = $state(untrack(() => isExpanded(`compaction:${id}`)));
</script>

<!-- OpenCode compaction divider (line, label, line, 10px block padding); the summary Claude continues from, collapsed below it. -->
<div data-testid="compaction" class="flex flex-col">
  <div class="flex items-center gap-3 py-2.5 text-muted-foreground text-xs">
    <span class="h-px flex-1 bg-border" aria-hidden="true"></span>
    <span class="whitespace-nowrap">{t("app.timeline.compacted")}</span>
    <span class="h-px flex-1 bg-border" aria-hidden="true"></span>
  </div>
  {#if summary}
    <details
      class="group text-sm"
      data-testid="compaction-summary"
      {open}
      ontoggle={(e) => {
        open = e.currentTarget.open;
        setExpanded(`compaction:${id}`, open);
      }}
    >
      <summary class="mx-auto flex min-h-6 w-fit cursor-pointer items-center rounded px-2 text-muted-foreground text-xs hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
        {t("app.timeline.summary")}
      </summary>
      <div class="mt-2 rounded-lg bg-muted p-3">
        <MessageResponse mode="static" children={summary} />
      </div>
    </details>
  {/if}
</div>
