<script lang="ts">
  import { Combobox as C } from "bits-ui";
  import type { Snippet } from "svelte";
  import { baseAttrs } from "../_attrs";
  import { getRoot } from "./context";

  type Props = { class?: string; children?: Snippet; [k: string]: unknown };
  let { class: className, children, ...rest }: Props = $props();
  const root = getRoot();
  let el: HTMLElement | null = $state(null);
  $effect(() => {
    if (root) root.trigger = el;
  });
</script>

<C.Trigger {...rest}>
  {#snippet child({ props })}
    {@const attrs = { ...baseAttrs(props, "trigger"), ...(className ? { class: className } : {}) }}
    <button {...attrs} bind:this={el}>{@render children?.()}</button>
  {/snippet}
</C.Trigger>
