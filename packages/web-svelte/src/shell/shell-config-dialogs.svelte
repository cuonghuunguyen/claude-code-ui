<script lang="ts">
  // The `overlays` part 3: the open-path dialogs (S5), Open project (S3), the config dialogs (S9): MCP, slash commands, shells, addons, plugins, settings (App.tsx 4926-5042).
  import { capabilitiesOf, DEFAULT_ENGINE, engineOf, LOCAL_SIDE, type FsListResult, type SideCheck, type SideSetup, type SshAddResult } from "@claude-ui/protocol";
  import { projectOf } from "@web/sessions.ts";
  import { projectName } from "@web/tabs.ts";
  import { pushSupported } from "@web/push.ts";
  import { sideOfCwd as sideOfCwdOf } from "@web/project-settings.ts";
  import DialogFallback from "@/components/app/lazy-dialog-dialog-fallback.svelte";
  import OnFirstOpen from "@/components/app/lazy-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";
  import ShellAddonCommands from "./shell-addon-commands.svelte";

  const app = useApp();
  const act = app.actions;
  const pt = app.paneTab;
  const cmds = app.cmds;
  const request = <T,>(m: Parameters<NonNullable<typeof app.conn.client>["request"]>[0]) => app.conn.client!.request(m) as Promise<T>;
  const proj = $derived(app.send.project);
  const root = $derived(proj ? projectOf(proj, app.conn.worktrees) : undefined);
  // What `/status` says about its session: Engine, model and mode as the toolbar shows them.
  const statusSession = $derived.by(() => {
    const sid = cmds.statusDialog?.sessionId;
    const s = sid ? (app.conn.list.find((x) => x.id === sid) ?? app.conn.infos[sid]) : undefined;
    if (!s) return { caps: app.send.shownCaps, engine: app.send.shownEngine ?? DEFAULT_ENGINE, model: "", mode: "default" as const };
    const view = app.conn.views[s.id];
    const model = view?.model ?? s.model;
    return {
      caps: capabilitiesOf(s),
      engine: engineOf(s),
      model: app.conn.modelsOf(engineOf(s), s.cwd).find((m) => m.value === model)?.displayName ?? model,
      mode: view?.permissionMode ?? s.permissionMode,
    };
  });
</script>

<!-- Open file by path (GH-1112): the path dialog, the confirm for a file outside the allowed folders, the "add as a project?" of `claude-ui open <folder>` (App.tsx 4961-4978). -->
<OnFirstOpen
  open={pt.pathDialog !== undefined || pt.outsideAsk !== undefined || pt.folderAsk !== undefined}
  load={() => import("@/files/open-path-dialogs.svelte")}
  props={{
    pathDialog: pt.pathDialog,
    onPathChange: (v: { value: string; error?: string } | undefined) => (pt.pathDialog = v),
    onSubmitPath: pt.submitPath,
    outsideOpen: pt.outsideAsk !== undefined,
    outsidePath: pt.lastOutsideAsk?.path ?? "",
    onOutside: (ok: boolean) => (pt.outsideAsk?.done(ok), (pt.outsideAsk = undefined)),
    folderOpen: pt.folderAsk !== undefined,
    folderPath: pt.lastFolderAsk ?? "",
    onFolderYes: () => {
      const p = pt.folderAsk!;
      pt.folderAsk = undefined;
      act.openProject(p).catch((e: Error) => app.ui.setToast(e.message));
    },
    onFolderNo: () => (pt.folderAsk = undefined),
  }}
>
  {#snippet fallback()}{/snippet}
</OnFirstOpen>

<OnFirstOpen
  open={!!act.openingProject}
  load={() => import("@/git/open-project.svelte")}
  props={{
    open: !!act.openingProject,
    mode: act.openingProject || "open",
    onOpenChange: (o: boolean) => o || (act.openingProject = false),
    onCreate: act.createProject,
    onClone: act.cloneRepo,
    onCancelClone: ({ parent, id, side }: { parent: string; id: string; side?: string }) => app.conn.request({ type: "project.cloneCancel", path: parent, id, ...(side && { side }) }),
    list: async (path?: string, side?: string) => (await app.conn.request<FsListResult>({ type: "fs.list", ...(path && { path }), ...(side && { side }) })).entries,
    onPick: act.openProject,
    recent: app.conn.recentProjects,
    sides: app.conn.sides,
    docker: app.conn.docker,
    ssh: !!app.conn.ssh,
    onAddSshHost: async (command: string) => {
      const r = await app.conn.request<SshAddResult>({ type: "ssh.add", command });
      await app.conn.refreshList();
      return r.side;
    },
    onStartSide: (side: string, setup?: SideSetup) => app.conn.request({ type: "side.start", side, ...(setup && { setup }) }),
    onCheckSide: (side: string) => app.conn.request<SideCheck>({ type: "side.check", side }),
    onUpdateRemote: (side: string) => app.conn.request({ type: "side.updateRemote", side }),
    sideOf: app.conn.sideOf.sideOf,
    // Focus goes to the new-session prompt, not back to the button that opened the dialog.
    finalFocus: app.send.newPrompt,
  }}
/>
{#if cmds.mcp}
  <OnFirstOpen
    open={cmds.mcp.open}
    load={() => import("@/composer/mcp-dialog.svelte")}
    props={{
      open: cmds.mcp.open,
      cwd: cmds.mcp.cwd,
      sessionId: cmds.mcp.sessionId,
      server: cmds.mcp.server,
      changed: app.conn.configChanged[cmds.mcp.cwd],
      engine: app.send.shownEngine,
      config: app.send.shownCaps.config,
      request,
      onClose: () => (cmds.mcp = { ...cmds.mcp!, open: false }),
      onNotice: (text: string) => app.ui.setToast(text),
    }}
  />
{/if}
{#if cmds.skillsDialog}
  <OnFirstOpen
    open={cmds.skillsDialog.open}
    load={() => import("@/composer/skills-dialog.svelte")}
    props={{
      open: cmds.skillsDialog.open,
      cwd: cmds.skillsDialog.cwd,
      sessionId: cmds.skillsDialog.sessionId,
      commands: cmds.skillsCommands,
      changed: app.conn.configChanged[cmds.skillsDialog.cwd],
      engine: app.send.shownEngine,
      config: app.send.shownCaps.config,
      request,
      onRun: cmds.runCommand,
      onClose: () => (cmds.skillsDialog = { ...cmds.skillsDialog!, open: false }),
      onNotice: (text: string) => app.ui.setToast(text),
    }}
  />
{/if}
{#if cmds.statusDialog}
  <OnFirstOpen
    open={cmds.statusDialog.open}
    load={() => import("@/composer/status-dialog.svelte")}
    props={{ open: cmds.statusDialog.open, cwd: cmds.statusDialog.cwd, sessionId: cmds.statusDialog.sessionId, ...statusSession, request, onClose: () => (cmds.statusDialog = { ...cmds.statusDialog!, open: false }) }}
  />
{/if}
{#if cmds.memoryDialog}
  <OnFirstOpen
    open={cmds.memoryDialog.open}
    load={() => import("@/composer/memory-dialog.svelte")}
    props={{
      open: cmds.memoryDialog.open,
      cwd: cmds.memoryDialog.cwd,
      sessionId: cmds.memoryDialog.sessionId,
      engine: cmds.memoryDialog.engine,
      request,
      // `openByPath` reads the local side only: a Side's path would be not found, or name a file of this machine.
      onOpen: (path: string) => {
        const { cwd } = cmds.memoryDialog!;
        cmds.memoryDialog = { ...cmds.memoryDialog!, open: false };
        if (sideOfCwdOf(app.conn.cwdSides, cwd) !== LOCAL_SIDE) return app.ui.setToast(t("files.openPath.notLocal"));
        void pt.openByPath(path);
      },
      onClose: () => (cmds.memoryDialog = { ...cmds.memoryDialog!, open: false }),
    }}
  />
{/if}
{#if cmds.shellsDialog}
  <OnFirstOpen
    open={cmds.shellsDialog.open}
    load={() => import("@/composer/shells-dialog.svelte")}
    props={{
      open: cmds.shellsDialog.open,
      view: cmds.shellsDialog.sessionId ? app.conn.views[cmds.shellsDialog.sessionId] : undefined,
      engine: app.conn.list.find((s) => s.id === cmds.shellsDialog!.sessionId)?.engine,
      output: (toolUseId: string) => request({ type: "session.shellOutput", sessionId: cmds.shellsDialog!.sessionId!, toolUseId }),
      kill: (toolUseId: string) => request({ type: "session.stopShell", sessionId: cmds.shellsDialog!.sessionId!, toolUseId }),
      stopRun: (subagentId: string) => request({ type: "session.stopSubagent", sessionId: cmds.shellsDialog!.sessionId!, subagentId }),
      showRun: (toolUseId: string) => {
        const sessionId = cmds.shellsDialog!.sessionId!;
        cmds.shellsDialog = { ...cmds.shellsDialog!, open: false };
        app.send.revealRun = { sessionId, callId: toolUseId };
      },
      onClose: () => (cmds.shellsDialog = { ...cmds.shellsDialog!, open: false }),
    }}
  />
{/if}
<ShellAddonCommands />
<OnFirstOpen
  open={cmds.addonsOpen}
  load={() => import("@/transcript/addons-dialog.svelte")}
  props={{
    open: cmds.addonsOpen,
    changed: app.addons.addonsRev,
    log: app.addons.addonLog.log,
    onClearLog: (name: string) => app.addons.addonLog.change({ drop: name }),
    request,
    onClose: () => (cmds.addonsOpen = false),
  }}
/>
{#if cmds.plugins}
  <OnFirstOpen
    open={cmds.plugins.open}
    load={() => import("@/composer/plugins-dialog.svelte")}
    props={{
      open: cmds.plugins.open,
      cwd: cmds.plugins.cwd,
      engine: app.send.shownEngine,
      config: app.send.shownCaps.config,
      sessionId: cmds.plugins.sessionId,
      changed: app.conn.configChanged[cmds.plugins.cwd],
      reloadFailed: !!cmds.plugins.sessionId && app.conn.reloadFailed.has(cmds.plugins.sessionId),
      request,
      onRestarted: (ids: string[]) => (app.conn.reloadFailed = new Set([...app.conn.reloadFailed].filter((x) => !ids.includes(x)))),
      onClose: () => (cmds.plugins = { ...cmds.plugins!, open: false }),
      onNotice: (text: string) => app.ui.setToast(text),
    }}
  />
{/if}
{#snippet settingsFallback()}<DialogFallback size="settings" />{/snippet}
<OnFirstOpen
  open={cmds.settingsOpen}
  fallback={settingsFallback}
  load={() => import("@/chrome/settings-dialog.svelte")}
  props={{
    open: cmds.settingsOpen,
    onLogin: () => ((cmds.settingsOpen = false), app.term.openLogin()),
    onProjectSettings: root ? () => ((cmds.settingsOpen = false), (act.projectSettings = { open: true, cwd: root })) : undefined,
    project: root ? { cwd: root, name: projectName(root), side: sideOfCwdOf(app.conn.cwdSides, root) } : undefined,
    update: app.conn.update,
    onCheckUpdate: () => app.conn.checkUpdate(),
    sides: app.conn.sides,
    docker: app.conn.docker,
    push: { on: app.alerts.pushOn, supported: pushSupported(), busy: app.alerts.pushBusy, error: app.alerts.pushError, toggle: () => void app.alerts.togglePush() },
    changed: app.conn.settingsChanged,
    request,
    initialEngine: cmds.settingsEngine,
    onClose: () => ((cmds.settingsOpen = false), (cmds.settingsEngine = undefined)),
    tabGrouping: app.tabs.grouping,
    onTabGrouping: (g: typeof app.tabs.grouping) => (app.tabs.grouping = g),
    onRestartGuide: () => app.guide.startGuide("settings"),
    tabCompact: app.tabs.compact,
    onTabCompact: (on: boolean) => (app.tabs.compact = on),
    tabAutoClose: app.tabs.autoClose,
    onTabAutoClose: (v: typeof app.tabs.autoClose) => (app.tabs.autoClose = v),
    onShortcuts: () => ((cmds.settingsOpen = false), (cmds.shortcutsOpen = true)),
    onAddons: () => ((cmds.settingsOpen = false), (cmds.addonsOpen = true)),
    onProvidersChanged: app.conn.catalogue.providersChanged,
    codexAccounts: app.conn.codexAccounts,
    sideEngines: app.conn.sideEngines,
  }}
/>
