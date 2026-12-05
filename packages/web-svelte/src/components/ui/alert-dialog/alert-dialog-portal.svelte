<script lang="ts">
  import { AlertDialog as D } from "bits-ui";
  import type { Snippet } from "svelte";

  let { children, ...rest }: { to?: string | HTMLElement; disabled?: boolean; children?: Snippet } = $props();
</script>

<D.Portal {...rest}>{@render children?.()}</D.Portal>
