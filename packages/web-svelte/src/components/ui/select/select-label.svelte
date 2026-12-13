<script lang="ts">
  import { Select as S } from "bits-ui";
  import type { Snippet } from "svelte";
  import { cn } from "@web/lib/utils";

  let { class: className, children, ...rest }: { class?: string; children?: Snippet; [k: string]: unknown } = $props();
</script>

<S.GroupHeading data-slot="select-label" class={cn("px-1.5 py-1 text-xs text-muted-foreground", className)} {...rest}>{@render children?.()}</S.GroupHeading>
