<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";

  type Props = { class?: string; value?: string; onValueChange?: (value: string) => void; disabled?: boolean; children?: Snippet; [k: string]: unknown };
  let { class: className, value = $bindable(""), children, ...rest }: Props = $props();
</script>

<M.RadioGroup bind:value class={className} {...rest}>{@render children?.()}</M.RadioGroup>
