<script lang="ts">
  import { Select as S } from "bits-ui";
  import type { Snippet } from "svelte";
  import { cn } from "@web/lib/utils";

  /** `children` receives the selected value (React: `(value) => label`). Without children the item label (from `items`) is shown. */
  type Props = { class?: string; placeholder?: string; children?: Snippet<[string | undefined]>; [k: string]: unknown };
  let { class: className, placeholder, children: render, ...rest }: Props = $props();
</script>

<S.Value {placeholder} data-slot="select-value" class={cn("flex flex-1 text-left", className)} {...rest}>
  {#snippet children({ selection })}
    {#if render}
      {@render render(selection.type === "single" ? selection.selected?.value : undefined)}
    {:else if selection.type === "single"}
      {selection.selected?.label ?? placeholder}
    {/if}
  {/snippet}
</S.Value>
