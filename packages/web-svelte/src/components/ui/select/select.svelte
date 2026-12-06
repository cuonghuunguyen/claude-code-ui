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
    /** Picking the already selected row calls `onValueChange` with that value again (React semantics); bits-ui alone reports only changes. */
    repick?: boolean;
    children?: Snippet;
  };
  let { value = $bindable(""), open = $bindable(false), children, repick = false, onValueChange, onOpenChange, ...rest }: Props = $props();

  // bits-ui with `allowDeselect` answers a pick of the selected row with "": that is the re-pick. The value is restored and the popup closed.
  let last = "";
  $effect.pre(() => {
    if (value) last = value;
  });
  const change = (v: string) => {
    if (repick && v === "" && last) {
      value = last;
      open = false;
      onValueChange?.(last);
      onOpenChange?.(false);
      return;
    }
    onValueChange?.(v);
  };
</script>

<S.Root type="single" bind:value bind:open allowDeselect={repick} onValueChange={change} {onOpenChange} {...rest}>{@render children?.()}</S.Root>
