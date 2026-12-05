<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import { Button } from "../../ui/button";
  import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../ui/tooltip";

  type Props = ComponentProps<typeof Button> & { tooltip?: string; label?: string };
  let { tooltip, children, label, variant = "ghost", size = "icon-sm", ...rest }: Props = $props();
</script>

{#snippet button()}
  <Button {size} type="button" {variant} {...rest}>
    {@render children?.()}
    <span class="sr-only">{label || tooltip}</span>
  </Button>
{/snippet}

{#if tooltip}
  <TooltipProvider>
    <Tooltip>
      <TooltipTrigger>
        {#snippet child({ props })}
          <span {...props} style="display:contents">{@render button()}</span>
        {/snippet}
      </TooltipTrigger>
      <TooltipContent><p>{tooltip}</p></TooltipContent>
    </Tooltip>
  </TooltipProvider>
{:else}
  {@render button()}
{/if}
