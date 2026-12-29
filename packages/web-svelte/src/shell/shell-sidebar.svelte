<script lang="ts">
  // The `sidebar` snippet, S3 complete, S8: Focus row and drawer keep-awake; drawer search (App.tsx 4398-4460, below the connection badge and the error line): drawer tools, the session list, the settings button.
  import BotIcon from "@lucide/svelte/icons/bot";
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import MoonIcon from "@lucide/svelte/icons/moon";
  import SearchIcon from "@lucide/svelte/icons/search";
  import SettingsIcon from "@lucide/svelte/icons/settings";
  import SunIcon from "@lucide/svelte/icons/sun";
  import { confirmNames } from "@web/sidebar-menus.ts";
  import { quickOpenLabel } from "@web/quick-open-key.ts";
  import { nextPref } from "@web/theme.ts";
  import { FOCUS_TAB, SCHEDULED_TAB } from "@web/tabs.ts";
  import KeepAwakeButton from "@/composer/keep-awake-button.svelte";
  import FocusRow from "@/chrome/focus-page-focus-row.svelte";
  import ScheduledRow from "@/chrome/scheduled-row.svelte";
  import IconButton from "@/chrome/tabs-bar-icon-button.svelte";
  import { LOCAL_SIDE } from "@claude-ui/protocol";
  import { sideOfCwd } from "@web/project-settings.ts";
  import SessionList from "@/chrome/sidebar.svelte";
  import WorkspaceButton from "@/chrome/workspace-button.svelte";
  import { t, locale } from "@/lib/runes/i18n.svelte";
  import { afterFrame } from "@/lib/runes/after-frame.svelte";
  import { narrow } from "@/lib/runes/narrow.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const loc = locale();
  const ThemeIcon = $derived({ system: MonitorIcon, light: SunIcon, dark: MoonIcon }[app.ui.theme]);
  const sideOrder = $derived(app.conn.sides?.map((x) => x.id));
  const isNarrow = narrow();
  // Out of view (the closed phone drawer, a hidden sidebar), the list mounts a frame after the first sessions arrived, not in the commit that
  // draws the shown tab (the cached load); from then on it stays mounted as before.
  const listLate = afterFrame(() => app.conn.list.length > 0);
  const listShown = $derived((isNarrow.current ? app.ui.drawer : app.ui.sidebar) || listLate.current);
</script>

<div class="flex items-center gap-2 sm:hidden" data-testid="drawer-tools">
  {#if app.cmds.canQuickOpen}
    <IconButton
      label={quickOpenLabel()}
      onClick={() => {
        app.ui.drawer = false;
        app.cmds.showQuickOpen();
      }}
      testId="drawer-quick-open"
    >
      <SearchIcon />
    </IconButton>
  {/if}
  {#if app.conn.assistantCwd}
    <IconButton
      label={app.bubble.badge > 0 ? t("assistant.bubble.labelCount", { count: app.bubble.badge }) : t("assistant.bubble.label")}
      onClick={() => {
        app.ui.drawer = false;
        app.bubble.show();
      }}
      testId="drawer-assistant"
    >
      <BotIcon />
    </IconButton>
  {/if}
  <KeepAwakeButton status={app.alerts.awake.status} error={app.alerts.awake.error} onToggle={app.alerts.toggleScreen} testId="drawer-keep-awake" />
  <IconButton label={t("app.main.themeLabel", { theme: t(`app.main.theme.${app.ui.theme}`) })} onClick={() => (app.ui.theme = nextPref(app.ui.theme))} testId="drawer-theme">
    <ThemeIcon />
  </IconButton>
</div>
{#if app.conn.status !== "unauthorized"}
  {#if app.workspaces.supported}<WorkspaceButton />{/if}
  <FocusRow count={app.alerts.waitingN} active={app.ws.activeId === FOCUS_TAB} onOpen={() => app.ws.open(FOCUS_TAB)} />
  <ScheduledRow active={app.ws.activeId === SCHEDULED_TAB} onOpen={() => app.ws.open(SCHEDULED_TAB)} />
  <!-- The list renders its text at init: a language change remounts it (React `memo` + `key={locale}`). -->
  {#key loc.locale}
    {#if listShown}
    <SessionList
      onCopy={(text, what) => app.ui.copyText(text, what)}
      list={app.conn.list}
      projects={app.workspaces.projects}
      inWorkspace={app.workspaces.current?.name}
      onEditWorkspace={app.workspaces.ready ? () => (app.workspaces.editing = { id: app.workspaces.id }) : undefined}
      onShowAll={() => app.workspaces.switchTo("all")}
      worktrees={app.conn.worktrees}
      origins={app.conn.origins}
      isLocal={(cwd) => sideOfCwd(app.conn.cwdSides, cwd) === LOCAL_SIDE}
      isSideReady={(cwd) => app.conn.sideState.of(cwd)?.state === "ready"}
      {sideOrder}
      engines={app.conn.enginesOf().map((e) => e.engine)}
      state={(s) => app.actions.rowStateOf(s)}
      compactGate={(s) => app.actions.rowGateOf(s)}
      titleLoading={(s) => app.actions.rowLoadingOf(s)}
      unread={app.tabs.unread as Set<string>}
      activeId={app.ws.currentId}
      onOpen={(id) => app.ws.open(id)}
      onNew={(cwd) => app.send.newSession(cwd)}
      assistantCwd={app.conn.assistantCwd}
      onNewAssistant={() => {
        app.ui.drawer = false;
        app.send.newSession(app.conn.assistantCwd);
      }}
      onRemove={(cwd, all) => {
        app.actions.removing = cwd;
        app.actions.removingAll = all;
      }}
      onNewWorktree={(cwd, quick) => {
        app.ui.drawer = false;
        if (quick) void app.actions.newWorktree(cwd);
        else app.actions.creatingWt = cwd;
      }}
      onRemoveWorktree={(project, path) => void app.actions.askRemoveWorktree(project, path)}
      onWarmWorktree={(project, path) => app.actions.warmWorktree(project, path)}
      removing={(path) => app.actions.removingPath(path)}
      onCleanUp={(scope) => {
        app.ui.drawer = false;
        app.actions.cleanup = scope;
      }}
      onEditProject={(cwd) => {
        app.ui.drawer = false;
        app.actions.labeling = cwd;
      }}
      onProjectSettings={(cwd, side) => {
        app.ui.drawer = false;
        app.actions.projectSettings = { open: true, cwd, side };
      }}
      onOpenProject={() => {
        app.ui.drawer = false;
        app.actions.openingProject = "open";
      }}
      renaming={app.actions.renaming?.in === "list" ? app.actions.renaming.id : undefined}
      renamingFromMenu={app.actions.renaming?.menu}
      onAction={app.actions.sessionAction("list")}
      onRenamed={(id, title) => app.actions.renamed(id, title)}
      onWorkers={(ids, a, c) => {
        if (!ids.length) return;
        if (a === "close") return void app.actions.runWorkers(ids, "close");
        app.actions.removingWorkers = { ids, title: c.title, names: confirmNames(ids.map((id) => app.conn.list.find((s) => s.id === id)?.workerName ?? id)) };
      }}
      onArchiveIdle={(ids, where, days) => void (ids.length && (app.actions.archiving = { ids, where, days }))}
      search={app.cmds.resumeSearch}
      reveal={app.tabs.revealSeq}
      openTabs={app.ws.openTabIds}
    />
    {/if}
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
