<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs } from "../_attrs";

  /** `closeOnClick` defaults to false (Base UI). */
  type Props = { class?: string; value: string; closeOnClick?: boolean; disabled?: boolean; children?: Snippet<[{ checked: boolean }]>; [k: string]: unknown };
  let { class: className, value, closeOnClick = false, children, ...rest }: Props = $props();
</script>

<M.RadioItem {value} closeOnSelect={closeOnClick} {...rest}>
  {#snippet child({ props, checked })}
    {@const attrs = { ...baseAttrs(props, "check"), ...(className ? { class: className } : {}) }}
    <div {...attrs}>{@render children?.({ checked })}</div>
  {/snippet}
</M.RadioItem>
