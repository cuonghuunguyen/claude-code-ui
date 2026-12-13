<script lang="ts">
  import { cn } from "@web/lib/utils";
  import type { MenuItemProps } from "./git-branch-menu.types";

  /** Item of the branch popup's actions pane (React `PopItem`): a plain button. */
  let { class: className, disabled, onclick, onClick, children, ...rest }: MenuItemProps = $props();
  const click = $derived(onclick ?? onClick);
</script>

<button
  type="button"
  role="menuitem"
  aria-disabled={disabled || undefined}
  onclick={disabled ? undefined : click}
  class={cn("flex h-8 w-full cursor-pointer select-none items-center rounded-md px-2 text-left outline-none hover:bg-secondary focus-visible:bg-secondary aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground aria-disabled:hover:bg-transparent max-md:h-11", className)}
  {...rest}
>
  {@render children?.()}
</button>
