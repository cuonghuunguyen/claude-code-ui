<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ChildSnippet } from "@/components/ui/_attrs";
  import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

  /** Hover and keyboard focus tooltip of a merged group's rows and header (the Side titles and paths the row text no longer carries); `trigger` renders the button. */
  let { tip, trigger }: { tip: Snippet; trigger: ChildSnippet } = $props();
</script>

<Tooltip>
  <TooltipTrigger child={trigger} />
  <TooltipContent side="right" align="start" class="max-w-sm flex-col items-start gap-0.5 break-all" data-testid="side-tooltip">
    {@render tip()}
  </TooltipContent>
</Tooltip>
