<script lang="ts">
  import { Popover as P } from "bits-ui";
  import type { Snippet } from "svelte";

  type Props = { open?: boolean; onOpenChange?: (open: boolean) => void; onOpenChangeComplete?: (open: boolean) => void; children?: Snippet };
  let { open = $bindable(false), children, ...rest }: Props = $props();
</script>

<P.Root bind:open {...rest}>{@render children?.()}</P.Root>
