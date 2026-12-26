<script lang="ts">
  import LayersIcon from "@lucide/svelte/icons/layers";
  import { ITEM, POPUP } from "@web/session-action.ts";
  import { ALL, projectsOf } from "@web/workspaces.ts";
  import LabelIcon from "@/components/app/label-icon.svelte";
  import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator } from "@/components/ui/menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "@/shell/app-context.ts";
  import { CHECK_ITEM } from "./sidebar-menus.ts";
  import Tick from "./sidebar-menus-tick.svelte";

  let { open, anchor, onClose }: { open: boolean; anchor: HTMLElement | null; onClose: () => void } = $props();

  const app = useApp();
  const rows = $derived([
    { id: ALL, name: t("workspace.all"), icon: undefined as string | undefined, count: app.conn.projects.length },
    ...app.workspaces.list.map((w) => ({ id: w.id, name: w.name, icon: w.icon, count: projectsOf(w, app.conn.projects, app.conn.worktrees).length })),
  ]);
</script>

<Menu bind:open={() => open, (o) => !o && onClose()}>
  <MenuContent {anchor} align="start" sideOffset={4} positionerClass="z-50" class="{POPUP} w-60" finalFocus={() => anchor} data-testid="workspace-menu">
    <MenuRadioGroup value={app.workspaces.id} onValueChange={(id) => app.workspaces.switchTo(id as string)}>
      <div class="max-h-[min(20rem,40dvh)] overflow-y-auto">
        {#each rows as w (w.id)}
          <MenuRadioItem value={w.id} class={CHECK_ITEM} closeOnClick data-testid="workspace-item-{w.id}">
            <Tick on={app.workspaces.id === w.id} />
            {#if w.icon}<LabelIcon icon={w.icon} class="size-4 text-[13px]" />{:else}<LayersIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />{/if}
            <span class="min-w-0 flex-1 truncate">{w.name}</span>
            <span class="text-muted-foreground text-xs tabular-nums">{w.count}</span>
          </MenuRadioItem>
        {/each}
      </div>
    </MenuRadioGroup>
    <MenuSeparator class="my-1 h-px bg-border" />
    <MenuItem class={ITEM} disabled={!app.workspaces.ready} onclick={() => (app.workspaces.editing = {})} data-testid="workspace-new">{t("workspace.new")}</MenuItem>
    {#if app.workspaces.current}
      <MenuItem class={ITEM} disabled={!app.workspaces.ready} onclick={() => (app.workspaces.editing = { id: app.workspaces.id })} data-testid="workspace-edit"><span class="truncate">{t("workspace.edit", { name: app.workspaces.current.name })}</span></MenuItem>
    {/if}
  </MenuContent>
</Menu>
