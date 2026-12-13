<script lang="ts">
  import { Combobox as C } from "bits-ui";

  type Props = { class?: string; placeholder?: string; [k: string]: unknown };
  let { class: className, ...rest }: Props = $props();
</script>

<C.Input class={className} {...rest} />
