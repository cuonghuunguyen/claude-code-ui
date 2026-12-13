<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";

  /** Base UI `SubmenuRoot`. */
  let { open = $bindable(false), children, ...rest }: { open?: boolean; onOpenChange?: (open: boolean) => void; children?: Snippet } = $props();
</script>

<M.Sub bind:open {...rest}>{@render children?.()}</M.Sub>
