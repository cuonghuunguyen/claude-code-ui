<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";

  let { class: className, ...rest }: { class?: string; [k: string]: unknown } = $props();
</script>

<M.Separator class={className} {...rest} />
