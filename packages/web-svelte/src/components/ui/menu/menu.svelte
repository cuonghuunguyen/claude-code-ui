<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";

  /** `modal` is accepted for parity (bits-ui menus are modal when a pointer-blocking layer is wanted: use `preventScroll` on content). */
  type Props = { open?: boolean; onOpenChange?: (open: boolean) => void; onOpenChangeComplete?: (open: boolean) => void; dir?: "ltr" | "rtl"; modal?: boolean; children?: Snippet };
  let { open = $bindable(false), modal: _modal, children, ...rest }: Props = $props();
</script>

<M.Root bind:open {...rest}>{@render children?.()}</M.Root>
