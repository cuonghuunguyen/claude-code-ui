<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";

  /** Menu item rendered as `<a>` (Base UI `LinkItem`). */
  type Props = { class?: string; href: string; target?: string; rel?: string; closeOnClick?: boolean; disabled?: boolean; children?: Snippet; [k: string]: unknown };
  let { class: className, href, target, rel, closeOnClick = true, children, ...rest }: Props = $props();
</script>

<M.Item closeOnSelect={closeOnClick} {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...props, href, target, rel, ...(className ? { class: className } : {}) }}
    <a {...attrs}>{@render children?.()}</a>
  {/snippet}
</M.Item>
