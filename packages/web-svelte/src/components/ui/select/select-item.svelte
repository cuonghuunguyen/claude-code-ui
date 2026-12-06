<script lang="ts">
  import { Select as S } from "bits-ui";
  import type { Snippet } from "svelte";
  import Check from "@lucide/svelte/icons/check";
  import { cn } from "@web/lib/utils";

  /** `label` is the text for `SelectValue` / typeahead; defaults to `value`. */
  type Props = { value: string; label?: string; disabled?: boolean; class?: string; children?: Snippet; [k: string]: unknown };
  let { class: className, value, label, children, ...rest }: Props = $props();
</script>

<S.Item {value} {label} data-slot="select-item" {...rest}>
  {#snippet child({ props, selected })}
    {@const attrs = {
      ...props,
      "data-slot": "select-item",
      class: cn(
        "relative flex w-full cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground not-data-[variant=destructive]:data-[highlighted]:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className,
      ),
    }}
    <div {...attrs}>
      <!-- A div like React's ItemText: the `*:[span]:last:items-center` rule of the row must not match it. -->
      <div class="flex flex-1 shrink-0 gap-2 whitespace-nowrap">{@render children?.()}</div>
      {#if selected}
        <span class="pointer-events-none absolute right-2 flex size-4 items-center justify-center" data-checked=""><Check class="pointer-events-none" /></span>
      {/if}
    </div>
  {/snippet}
</S.Item>
