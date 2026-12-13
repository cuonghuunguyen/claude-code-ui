<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";

  /** Click handlers: `onclick` (DOM) or `onSelect`. `closeOnClick` (default true) = Base UI `closeOnClick`. */
  type Props = { class?: string; disabled?: boolean; closeOnClick?: boolean; onSelect?: (e: Event) => void; children?: Snippet; [k: string]: unknown };
  let { class: className, closeOnClick = true, children, ...rest }: Props = $props();
</script>

<M.Item closeOnSelect={closeOnClick} {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...props, ...(props["aria-disabled"] === "false" ? { "aria-disabled": undefined } : {}), ...(className ? { class: className } : {}) }}
    <div {...attrs}>{@render children?.()}</div>
  {/snippet}
</M.Item>
