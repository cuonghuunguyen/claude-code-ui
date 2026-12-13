<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { ITEM } from "@web/session-action.ts";
  import { ContextMenuItem } from "@/components/ui/context-menu";
  import type { MenuItemProps } from "./git-branch-menu.types";

  /** Item of the context menu's branch actions (React `CtxItem`). */
  let { class: className, onclick, onClick, children, ...rest }: MenuItemProps = $props();
</script>

<ContextMenuItem class={cn(ITEM, className)} onclick={onclick ?? onClick} {...rest}>{@render children?.()}</ContextMenuItem>
