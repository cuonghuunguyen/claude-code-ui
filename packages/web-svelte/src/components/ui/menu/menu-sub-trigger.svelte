<script lang="ts">
  import { DropdownMenu as M } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs } from "../_attrs";

  /** Base UI `SubmenuTrigger`. */
  let { class: className, children, ...rest }: { class?: string; disabled?: boolean; openDelay?: number; children?: Snippet; [k: string]: unknown } = $props();
</script>

<M.SubTrigger {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "trigger"), ...(className ? { class: className } : {}) }}
    <div {...attrs}>{@render children?.()}</div>
  {/snippet}
</M.SubTrigger>
