<script lang="ts">
  import { Combobox as C } from "bits-ui";
  import type { Snippet } from "svelte";
  import { setRoot, type ComboboxCtx } from "./context";

  /**
   * Single-select combobox. bits-ui does not filter: render only the matching `ComboboxItem`s yourself
   * (Base UI `filter` / `items` are not part of this wrapper). `inputValue` is the text of the `ComboboxInput`.
   */
  type Props = {
    value?: string;
    onValueChange?: (value: string) => void;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    inputValue?: string;
    disabled?: boolean;
    name?: string;
    children?: Snippet;
  };
  let { value = $bindable(""), open = $bindable(false), inputValue = "", children, ...rest }: Props = $props();
  const ctx: ComboboxCtx = $state({
    get value() {
      return value;
    },
    trigger: null,
  });
  setRoot(ctx);
</script>

<C.Root type="single" bind:value bind:open {inputValue} {...rest}>{@render children?.()}</C.Root>
