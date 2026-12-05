<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs } from "../_attrs";

  /** `closeOnClick` defaults to false (Base UI). */
  type Props = { class?: string; checked?: boolean; onCheckedChange?: (checked: boolean) => void; closeOnClick?: boolean; disabled?: boolean; children?: Snippet<[{ checked: boolean }]>; [k: string]: unknown };
  let { class: className, checked = $bindable(false), closeOnClick = false, children, ...rest }: Props = $props();
</script>

<M.CheckboxItem bind:checked closeOnSelect={closeOnClick} {...rest}>
  {#snippet child({ props, checked: on })}
    {@const attrs = { ...baseAttrs(props, "check"), ...(className ? { class: className } : {}) }}
    <div {...attrs}>{@render children?.({ checked: on })}</div>
  {/snippet}
</M.CheckboxItem>
