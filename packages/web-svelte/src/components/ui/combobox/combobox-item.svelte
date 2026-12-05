<script lang="ts">
  import { Combobox as C } from "bits-ui";
  import type { Snippet } from "svelte";
  import { getRoot, setItem } from "./context";

  /** `data-highlighted` / `data-selected` / `data-disabled` as Base UI. `label` = text put in the input on select; defaults to `value`. */
  type Props = { class?: string; value: string; label?: string; disabled?: boolean; children?: Snippet<[{ selected: boolean; highlighted: boolean }]>; [k: string]: unknown };
  let { class: className, value, label, children, ...rest }: Props = $props();
  const root = getRoot();
  const selected = $derived(root?.value === value);
  setItem({
    get selected() {
      return selected;
    },
  });
</script>

<C.Item {value} {label} {...rest}>
  {#snippet child({ props, selected: on, highlighted })}
    {@const attrs = { ...props, ...(className ? { class: className } : {}) }}
    <div {...attrs}>{@render children?.({ selected: on, highlighted })}</div>
  {/snippet}
</C.Item>
