<script lang="ts">
  // The new-session tab and the starting-session card (App.tsx 4596-4636).
  import type { AgentsResult, CommandsResult, VoiceInstall } from "@claude-ui/protocol";
  import { projectOf, worktreeName } from "@web/sessions.ts";
  import { NEW_TAB } from "@web/tabs.ts";
  import NewSessionTab from "@/composer/new-session-tab.svelte";
  import StartingSession from "@/composer/starting-session.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const commandsRev = $derived(Object.values(app.conn.configChanged).reduce((a, b) => a + b, 0));
  const uploadDraft = $derived(app.send.uploadDraft);
  const job = $derived(app.actions.worktreeJob);
  const pending = $derived(app.send.optimistic[NEW_TAB]);
</script>

<!-- Mounted while the tab is open: hidden, it keeps its draft; replaced by the created session, it starts empty next time. -->
{#if app.ws.tabs.includes(NEW_TAB) || app.ws.kept.includes(NEW_TAB)}
  <NewSessionTab
    active={app.ws.activeId === NEW_TAB && !pending?.length}
    projects={app.workspaces.projects}
    worktrees={app.conn.worktrees}
    cwd={app.send.draftProject}
    onCwd={(c) => {
      app.send.draftCwd = c;
      if (app.actions.worktreeJob?.error) app.actions.worktreeJob = undefined;
    }}
    onNewWorktree={(p) => void app.actions.newWorktree(p)}
    worktreeJob={job?.project === projectOf(app.send.draftProject ?? "", app.conn.worktrees) ? job : undefined}
    models={app.conn.modelsOf(app.send.draftEngine, app.send.draftProject)}
    modelFooter={app.conn.modelFooterOf(app.send.draftEngine, app.send.draftProject)}
    draft={app.send.draft}
    onDraft={(d) => app.send.changeDraft(d)}
    modes={app.send.draftModes}
    caps={app.send.engineEntry?.capabilities}
    engines={app.send.offeredEngines.length ? app.send.offeredEngines : undefined}
    onOpenEngineSettings={(engine) => app.cmds.openSettingsGroup(engine)}
    onOpenProject={() => (app.actions.openingProject = "open")}
    onNewProject={() => (app.actions.openingProject = "new")}
    onCloneRepo={() => (app.actions.openingProject = "clone")}
    onOpenPath={() => (app.paneTab.pathDialog = { value: "" })}
    onUpload={uploadDraft}
    onVoice={(lang) => app.conn.client!.request<VoiceInstall>({ type: "voice.install", lang })}
    onSearch={(cwd) => app.send.search(cwd)}
    {commandsRev}
    onCommands={(cwd, engine) => app.conn.client!.request<CommandsResult>({ type: "session.commands", cwd, engine }).then((r) => r.commands)}
    onAgents={(cwd, engine) => app.conn.client!.request<AgentsResult>({ type: "session.agents", cwd, engine })}
    onStart={(cwd, opts, first) => app.send.createSession(cwd, opts, first)}
    onDialog={(d, arg) => app.cmds.openDialog(d, arg)}
    bind:inputRef={app.send.newPrompt}
    connected={app.conn.connected}
    insert={app.ws.activeId === NEW_TAB ? app.send.insert : undefined}
    onInserted={() => (app.send.insert = undefined)}
  />
{/if}
{#if app.ws.activeId === NEW_TAB && !!pending?.length && app.send.draftProject}
  <!-- The height of the pane tabs row the session card has below lg (28px, 44px on touch, + the main gap): the prompt does not move when the session shows. -->
  <div class="h-7 shrink-0 pointer-coarse:h-11 lg:hidden" aria-hidden="true"></div>
  <StartingSession cwd={app.send.draftProject} place={worktreeName(app.send.draftProject, app.conn.worktrees)} {pending} />
{/if}
