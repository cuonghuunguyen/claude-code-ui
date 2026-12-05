<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import { cn } from "@web/lib/utils";
  import { POPUP, type ActionTarget, type SessionAction } from "@web/session-action.ts";
  import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import { picked } from "./session-actions-picked";
  import Items from "./session-actions.svelte";

  /** `...` button that opens the session menu. Revealed on row hover or focus; always shown on touch screens. */
  let { target, onAction, class: className }: { target: ActionTarget; onAction: (a: SessionAction) => void; class?: string } = $props();
  // The picker keeps its state for the component's life; `onAction` is read on each pick.
  const { pick, finalFocus } = picked((a) => onAction(a));
</script>

<Menu>
  <MenuTrigger
    aria-label={t("sidebar.actionsFor", { name: target.title })}
    title={t("sidebar.actions")}
    class={cn(
      "grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11 [&_svg]:size-4",
      className,
    )}
    data-testid="session-menu"
  >
    <EllipsisIcon aria-hidden="true" />
  </MenuTrigger>
  <MenuContent align="end" sideOffset={4} positionerClass="z-50" class={cn(POPUP, "max-w-[calc(100vw-2rem)]")} {finalFocus}>
    <Items kind="menu" {target} onAction={pick} />
  </MenuContent>
</Menu>
