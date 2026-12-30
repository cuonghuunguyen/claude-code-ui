<script lang="ts">
  // The Scheduled page in the work area: a lazy chunk, mounted on the first open and then kept, so a half-filled form survives a look into a session.
  // Neither this file nor its static imports may import `@claude-ui/protocol/schedule` or `@web/schedule-form.ts`: croner stays out of the first load.
  import { DEFAULT_ENGINE, LOCAL_SIDE, type Engine } from "@claude-ui/protocol";
  import { projectEngines } from "@web/new-session.ts";
  import { sideTitle } from "@web/side-info.ts";
  import { overridesOf, sideOfCwd } from "@web/project-settings.ts";
  import { displayTitle, projectOf } from "@web/sessions.ts";
  import { isAssistantCwd, SCHEDULED_TAB } from "@web/tabs.ts";
  import LazyDialog from "@/components/app/lazy-dialog.svelte";
  import PaneFallback from "@/components/app/lazy-dialog-pane-fallback.svelte";
  import { labels } from "@/lib/runes/labels.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const names = labels();
  const active = $derived(app.ws.activeId === SCHEDULED_TAB);
  const sideOf = (cwd: string) => sideOfCwd(app.conn.cwdSides, cwd);
  const sideInfo = (id: string) => app.conn.sides?.find((s) => s.id === id);
  // A Side that is not running takes no task: its projects are left out.
  const projects = $derived(app.conn.projects.filter((p) => (sideOf(p) === LOCAL_SIDE || sideInfo(sideOf(p))?.state === "ready") && !isAssistantCwd(p)));
  const sideName = (id: string) => {
    const s = sideInfo(id);
    return s && sideTitle(s, names.current.sides);
  };
  const defaultProject = $derived(app.send.draftProject && projects.includes(app.send.draftProject) ? app.send.draftProject : projects[0]);
  const run = {
    engines: (cwd: string) => projectEngines(app.conn.enginesOf(cwd)).filter((e) => e !== "codex" || !isAssistantCwd(cwd)),
    // The Assistant does not run on Codex: its runs take Claude then, as the daemon does.
    defaultEngine: (cwd: string) => {
      const engine = overridesOf(app.conn.settingsView?.projectOverrides, app.conn.cwdSides, cwd, app.conn.worktrees).engine ?? app.conn.lastEngine;
      return engine === "codex" && isAssistantCwd(cwd) ? DEFAULT_ENGINE : engine;
    },
    models: (engine: Engine, cwd: string) => app.conn.modelsOf(engine, cwd),
    loadModels: (engine: Engine, cwd: string) => app.conn.catalogue.load(app.conn.sourceOf(engine, cwd)),
    modes: (engine: Engine, model: string, cwd: string) => app.send.modesFor(engine, model, cwd),
    caps: (engine: Engine, cwd: string) => app.conn.sourceOf(engine, cwd).capabilities,
  };
  /** The sessions of a project that a task can run in, newest first. */
  const sessions = (cwd: string) => {
    const project = projectOf(cwd, app.conn.worktrees);
    return app.conn.list
      .filter((s) => s.transcript && !s.archived && !s.assistant && !s.coordinatorId && sideOf(s.cwd) === sideOf(cwd) && projectOf(s.cwd, app.conn.worktrees) === project)
      .sort((a, b) => b.lastActivity - a.lastActivity)
      .map((s) => ({ id: s.id, title: displayTitle(s.title) }));
  };
  const sessionTitle = (id: string) => {
    const s = app.conn.list.find((x) => x.id === id);
    return s && displayTitle(s.title);
  };
  const sessionState = (id: string) => {
    const s = app.conn.list.find((x) => x.id === id);
    return s && app.actions.rowStateOf(s);
  };
  const request = (m: unknown) => app.conn.client!.request(m as never);
</script>

{#snippet fallback()}<PaneFallback />{/snippet}

<LazyDialog
  open={active}
  load={() => import("@/chrome/scheduled-page.svelte")}
  {fallback}
  props={{
    get active() {
      return active;
    },
    get rev() {
      return app.scheduled.rev;
    },
    get connected() {
      return app.conn.connected;
    },
    get asked() {
      return app.scheduled.asked;
    },
    get projects() {
      return projects;
    },
    get assistantCwd() {
      return app.conn.assistantCwd;
    },
    get defaultProject() {
      return defaultProject;
    },
    get awake() {
      return app.conn.computerAwake;
    },
    request,
    run,
    sideOf,
    sideInfo,
    sideName,
    connect: (id: string) => app.conn.sideState.act(id),
    sessionState,
    sessions,
    sessionTitle,
    onOpenSession: (id: string) => app.ws.open(id),
    onAwakeSettings: () => app.cmds.openSettingsGroup("general"),
    onOpenProject: () => void (app.actions.openingProject = "open"),
    toast: (text: string) => app.ui.setToast(text),
  }}
/>
