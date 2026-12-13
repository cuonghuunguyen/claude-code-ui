<script lang="ts">
  import EllipsisVerticalIcon from "@lucide/svelte/icons/ellipsis-vertical";
  import { ITEM, POPUP } from "@web/session-action.ts";
  import type { SidebarView } from "@web/sessions.ts";
  import { Menu, MenuCheckboxItem, MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import { ICON_BUTTON } from "./sidebar.ts";
  import { CHECK_ITEM } from "./sidebar-menus.ts";
  import Tick from "./sidebar-menus-tick.svelte";

  /** IntelliJ-style options of the sidebar (kebab in the Projects header): behavior, what shows, grouping, project order; below md also Expand all / Collapse all. */
  interface Props {
    view: SidebarView;
    canMerge: boolean;
    onView: (v: Partial<SidebarView>) => void;
    archived: boolean;
    onArchived: (on: boolean) => void;
    onExpand: () => void;
    onCollapse: () => void;
    treeHint: string;
    narrow: boolean;
  }
  let { view, onView, canMerge, archived, onArchived, onExpand, onCollapse, treeHint, narrow }: Props = $props();
</script>

{#snippet check(label: string, on: boolean, set: (on: boolean) => void, testId: string)}
  <MenuCheckboxItem class={CHECK_ITEM} checked={on} onCheckedChange={set} data-testid={testId}>
    <Tick {on} />
    {label}
  </MenuCheckboxItem>
{/snippet}

<Menu>
  <MenuTrigger aria-label={t("sidebar.options")} title={t("sidebar.options")} class={ICON_BUTTON} data-testid="sidebar-options">
    <EllipsisVerticalIcon aria-hidden="true" />
  </MenuTrigger>
  <MenuContent align="end" sideOffset={4} positionerClass="z-50" class={POPUP} data-testid="sidebar-options-menu">
    {#if narrow}
      <MenuItem class={ITEM} disabled={!!treeHint} onclick={onExpand} data-testid="sidebar-menu-expand-all">{t("sidebar.expandAll")}{treeHint}</MenuItem>
      <MenuItem class={ITEM} disabled={!!treeHint} onclick={onCollapse} data-testid="sidebar-menu-collapse-all">{t("sidebar.collapseAll")}{treeHint}</MenuItem>
      <MenuSeparator class="my-1 h-px bg-border" />
    {/if}
    <MenuGroup>
      <MenuGroupLabel class="px-2 py-1 text-muted-foreground text-xs">{t("sidebar.behavior")}</MenuGroupLabel>
      {@render check(t("sidebar.alwaysSelect"), view.alwaysSelect, (alwaysSelect) => onView({ alwaysSelect }), "sidebar-opt-always-select")}
    </MenuGroup>
    <MenuSeparator class="my-1 h-px bg-border" />
    <MenuGroup>
      <MenuGroupLabel class="px-2 py-1 text-muted-foreground text-xs">{t("sidebar.show")}</MenuGroupLabel>
      {@render check(t("sidebar.archivedSessions"), archived, onArchived, "sidebar-opt-archived")}
      {@render check(t("sidebar.dayHeaders"), view.dayHeaders, (dayHeaders) => onView({ dayHeaders }), "sidebar-opt-day-headers")}
      {@render check(t("sidebar.needsAttention"), view.needsAttention, (on) => onView({ needsAttention: on }), "sidebar-opt-needs-attention")}
    </MenuGroup>
    <MenuSeparator class="my-1 h-px bg-border" />
    <MenuGroup>
      <MenuGroupLabel class="px-2 py-1 text-muted-foreground text-xs">{t("sidebar.groupBy")}</MenuGroupLabel>
      <MenuRadioGroup value={view.layout} onValueChange={(layout) => onView({ layout: layout as SidebarView["layout"] })}>
        {#each ["default", "classic"] as const as v (v)}
          <MenuRadioItem value={v} class={CHECK_ITEM} closeOnClick data-testid="sidebar-opt-group-{v === 'default' ? 'worktree' : 'project'}">
            <Tick on={view.layout === v} />
            {t(v === "default" ? "sidebar.worktree" : "sidebar.project")}
          </MenuRadioItem>
        {/each}
      </MenuRadioGroup>
      {#if canMerge}{@render check(t("sidebar.mergeSides"), view.merge, (merge) => onView({ merge }), "sidebar-opt-merge")}{/if}
    </MenuGroup>
    <MenuSeparator class="my-1 h-px bg-border" />
    <MenuGroup>
      <MenuGroupLabel class="px-2 py-1 text-muted-foreground text-xs">{t("sidebar.sortProjects")}</MenuGroupLabel>
      <MenuRadioGroup value={view.sort} onValueChange={(sort) => onView({ sort: sort as SidebarView["sort"] })}>
        {#each ["recent", "name"] as const as v (v)}
          <MenuRadioItem value={v} class={CHECK_ITEM} closeOnClick data-testid="sidebar-opt-sort-{v}">
            <Tick on={view.sort === v} />
            {t(v === "recent" ? "sidebar.recentActivity" : "sidebar.name")}
          </MenuRadioItem>
        {/each}
      </MenuRadioGroup>
    </MenuGroup>
  </MenuContent>
</Menu>
