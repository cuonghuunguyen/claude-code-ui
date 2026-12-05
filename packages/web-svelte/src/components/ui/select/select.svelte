<script lang="ts">
  import { Select as S } from "bits-ui";
  import type { Snippet } from "svelte";

  /** Single-value select. Pass `items` ({ value, label }[]) so `SelectValue` can show the label while the popup is closed. */
  type Props = {
    value?: string;
    onValueChange?: (value: string) => void;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    items?: { value: string; label: string; disabled?: boolean }[];
    disabled?: boolean;
    required?: boolean;
    name?: string;
    children?: Snippet;
  };
  let { value = $bindable(""), open = $bindable(false), children, ...rest }: Props = $props();
</script>

<S.Root type="single" bind:value bind:open {...rest}>{@render children?.()}</S.Root>
