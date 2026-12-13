<script lang="ts">
  import { Tooltip } from "bits-ui";
  import type { ComponentProps } from "svelte";

  let { open = $bindable(false), ...rest }: ComponentProps<typeof Tooltip.Root> = $props();
</script>

<Tooltip.Root bind:open {...rest} />
