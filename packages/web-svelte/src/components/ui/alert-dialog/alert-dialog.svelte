<script lang="ts">
  import { AlertDialog as D } from "bits-ui";
  import type { Snippet } from "svelte";

  type Props = { open?: boolean; onOpenChange?: (open: boolean) => void; onOpenChangeComplete?: (open: boolean) => void; children?: Snippet };
  let { open = $bindable(false), children, ...rest }: Props = $props();
</script>

<D.Root bind:open {...rest}>{@render children?.()}</D.Root>
