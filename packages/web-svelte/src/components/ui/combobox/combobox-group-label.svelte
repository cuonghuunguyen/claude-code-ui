<script lang="ts">
  import { Combobox as C } from "bits-ui";
  import type { Snippet } from "svelte";

  let { class: className, children, ...rest }: { class?: string; children?: Snippet; [k: string]: unknown } = $props();
</script>

<C.GroupHeading class={className} {...rest}>{@render children?.()}</C.GroupHeading>
