<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import { cn } from "@web/lib/utils";
  import { POPUP } from "@web/session-action.ts";
  import type { MenuEntry } from "@web/sidebar-menus.ts";
  import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import MenuEntries from "./sidebar-menus-menu-entries.svelte";

  /** `...` menu of a project or worktree row below `md`: the same entries as the context menu, so the label keeps the room. */
  let { label, testId, entries, disabled }: { label: string; testId: string; entries: () => MenuEntry[]; disabled?: boolean } = $props();
</script>

<Menu>
  <MenuTrigger
    aria-label={t("sidebar.actionsFor", { name: label })}
    {disabled}
    title={t("sidebar.actions")}
    class="grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11 [&_svg]:size-4"
    data-testid={testId}
  >
    <EllipsisIcon aria-hidden="true" />
  </MenuTrigger>
  <MenuContent align="end" sideOffset={4} positionerClass="z-50" class={cn(POPUP, "max-w-[calc(100vw-2rem)]")}>
    <MenuEntries kind="menu" entries={entries()} />
  </MenuContent>
</Menu>
