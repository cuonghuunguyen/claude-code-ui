<script lang="ts">
  import { Select as S } from "bits-ui";
  import type { Snippet } from "svelte";
  import { cn } from "@web/lib/utils";

  let { class: className, children, ...rest }: { class?: string; children?: Snippet; [k: string]: unknown } = $props();
</script>

<S.Group data-slot="select-group" class={cn("scroll-my-1 p-1", className)} {...rest}>{@render children?.()}</S.Group>
