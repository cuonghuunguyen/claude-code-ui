<script lang="ts">
  import { Collapsible as C } from "bits-ui";
  import { untrack, type Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { baseAttrs, type ChildSnippet } from "../_attrs";

  type Props = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
    open?: boolean;
    defaultOpen?: boolean;
    disabled?: boolean;
    onOpenChange?: (open: boolean) => void;
    child?: ChildSnippet;
    children?: Snippet;
  };
  let { open = $bindable(), defaultOpen = false, class: className, child, children, ...rest }: Props = $props();
  if (open === undefined) open = untrack(() => defaultOpen);
</script>

<C.Root bind:open data-slot="collapsible" {...(rest as Record<string, never>)}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "popup"), ...(className ? { class: className } : {}) }}
    <div {...attrs}>{@render children?.()}</div>
  {/snippet}
</C.Root>
