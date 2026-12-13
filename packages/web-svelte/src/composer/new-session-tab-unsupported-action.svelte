<script lang="ts">
  // A control the session's Engine lacks: muted and aria-disabled (still focusable), the reason in a tooltip on hover, focus and tap.
  import type { Snippet } from "svelte";
  import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
  import MessageAction from "@/components/ai-elements/message/message-action.svelte";

  let { label, reason, children }: { label: string; reason: string; children?: Snippet } = $props();
  let open = $state(false);
</script>

<TooltipProvider>
  <Tooltip bind:open>
    <TooltipTrigger>
      {#snippet child({ props })}
        <MessageAction {...props} class="cursor-default pointer-coarse:size-11 opacity-50" {label} aria-disabled="true" onclick={(e: MouseEvent) => { (props.onclick as ((e: MouseEvent) => void) | undefined)?.(e); open = true; }}>
          {@render children?.()}
        </MessageAction>
      {/snippet}
    </TooltipTrigger>
    <TooltipContent data-testid="engine-unsupported">{reason}</TooltipContent>
  </Tooltip>
</TooltipProvider>
