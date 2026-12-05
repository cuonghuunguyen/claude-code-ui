<script lang="ts">
  // The `sidebar` snippet (App.tsx 4398-4460, below the connection badge and the error line): drawer tools, the session list, the settings button.
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import MoonIcon from "@lucide/svelte/icons/moon";
  import SettingsIcon from "@lucide/svelte/icons/settings";
  import SunIcon from "@lucide/svelte/icons/sun";
  import { nextPref } from "@web/theme.ts";
  import IconButton from "@/chrome/tabs-bar-icon-button.svelte";
  import SessionList from "@/chrome/sidebar.svelte";
  import { t, locale } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const loc = locale();
  const ThemeIcon = $derived({ system: MonitorIcon, light: SunIcon, dark: MoonIcon }[app.ui.theme]);
  const sideOrder = $derived(app.conn.sides?.map((x) => x.id));
</script>

<div class="flex items-center gap-2 sm:hidden" data-testid="drawer-tools">
  <IconButton label={t("app.main.themeLabel", { theme: t(`app.main.theme.${app.ui.theme}`) })} onClick={() => (app.ui.theme = nextPref(app.ui.theme))} testId="drawer-theme">
    <ThemeIcon />
  </IconButton>
</div>
{#if app.conn.status !== "unauthorized"}
  <!-- The list renders its text at init: a language change remounts it (React `memo` + `key={locale}`). -->
  {#key loc.locale}
    <SessionList
      onCopy={(text, what) => app.ui.copyText(text, what)}
      list={app.conn.list}
      projects={app.conn.projects}
      worktrees={app.conn.worktrees}
      origins={app.conn.origins}
      {sideOrder}
      state={(s) => app.actions.rowStateOf(s)}
      compactGate={(s) => app.actions.rowGateOf(s)}
      titleLoading={(s) => app.actions.rowLoadingOf(s)}
      unread={app.tabs.unread as Set<string>}
      activeId={app.ws.currentId}
      onOpen={(id) => app.ws.open(id)}
      onNew={(cwd) => app.send.newSession(cwd)}
      onRemove={(cwd, all) => void app.actions.removeProject(cwd, all)}
      onRemoveWorktree={(project, path) => void app.actions.askRemoveWorktree(project, path)}
      onWarmWorktree={(project, path) => app.actions.warmWorktree(project, path)}
      removing={(path) => app.actions.removingPath(path)}
      onOpenProject={() => {
        app.ui.drawer = false;
        app.actions.openingProject = "open";
      }}
      renaming={app.actions.renaming?.in === "list" ? app.actions.renaming.id : undefined}
      renamingFromMenu={app.actions.renaming?.menu}
      onAction={app.actions.sessionAction("list")}
      onRenamed={(id, title) => app.actions.renamed(id, title)}
      search={app.cmds.resumeSearch}
      reveal={app.tabs.revealSeq}
      openTabs={app.ws.openTabIds}
    />
  {/key}
{/if}
<button
  type="button"
  onclick={() => {
    app.ui.drawer = false;
    app.cmds.settingsOpen = true;
  }}
  class="mt-auto flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11"
  data-testid="open-settings"
  data-command="settings.open"
>
  <SettingsIcon class="size-4" />
  {t("app.main.settings")}
</button>
