<script lang="ts">
  // The `dialogs` snippet (App.tsx 4213-4305), in the order of the React tree: quick compact, delete, Clean up, project settings, label, close group (S2), then `shell-confirm-dialogs`.
  import { baseName } from "@web/paths.ts";
  import { projectLabel, saveLabel } from "@web/labels.ts";
  import { sideOfCwd } from "@web/project-settings.ts";
  import { projectEngines } from "@web/new-session.ts";
  import { summaryText } from "@web/cleanup.ts";
  import { projectName } from "@web/tabs.ts";
  import DeleteDialog from "@/components/app/session-actions-delete-dialog.svelte";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import DialogFallback from "@/components/app/lazy-dialog-dialog-fallback.svelte";
  import OnFirstOpen from "@/components/app/lazy-dialog.svelte";
  import QuickCompactDialog from "@/components/app/session-actions-quick-compact-dialog.svelte";
  import LabelDialog from "@/chrome/label-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";
  import ShellConfirmDialogs from "./shell-confirm-dialogs.svelte";

  const app = useApp();
  const act = app.actions;
  const last = $derived(app.tabs.lastClosingGroup);
  const dirty = $derived(app.tabs.dirtyFileCount(last.ids));
  const deletingTitle = $derived(act.deleting && (app.conn.list.find((s) => s.id === act.deleting)?.title || app.conn.titles[act.deleting] || t("app.palette.untitled")));
  const ps = $derived(act.projectSettings);
  // Cancel: back to the chip; closed: the tab that took over (it is in the Tab order), else New session.
  const finalFocus = () =>
    document.querySelector<HTMLElement>(`[data-group-chip="${CSS.escape(last.ids[0] ? app.tabs.groupOfTab(last.ids[0]) : "")}"]`) ??
    document.querySelector<HTMLElement>('[data-testid="tab-strip"] [role="tab"][tabindex="0"]') ??
    document.querySelector<HTMLElement>('[data-testid="tab-new"]');
</script>

<OnFirstOpen open={app.workspaces.editing !== undefined || app.workspaces.deleting !== undefined} load={() => import("./shell-workspace-dialogs.svelte")} />
<QuickCompactDialog
  open={app.asides.compactConfirm !== undefined}
  onCancel={() => (app.asides.compactConfirm = undefined)}
  onConfirm={() => {
    const id = app.asides.compactConfirm!;
    app.asides.compactConfirm = undefined;
    void app.asides.quickCompact(id).catch((e: Error) => (app.conn.error = t("app.prompt.quickCompactFailed", { message: e.message })));
  }}
/>
<OnFirstOpen
  open={act.continuing !== undefined}
  load={() => import("@/components/app/continue-side-dialog.svelte")}
  props={{ sessionId: act.continuing, onClose: () => (act.continuing = undefined) }}
/>
<DeleteDialog title={deletingTitle} onConfirm={() => act.deleteSession(act.deleting!)} onCancel={() => (act.deleting = undefined)} />
{#snippet cleanupFallback()}<DialogFallback size="cleanup" />{/snippet}
<OnFirstOpen
  open={!!act.cleanup}
  fallback={cleanupFallback}
  load={() => import("@/git/cleanup-dialog.svelte")}
  props={{
    scope: act.cleanup,
    list: app.conn.list,
    worktrees: app.conn.worktrees,
    state: (s: Parameters<typeof act.listState>[0]) => act.listState(s),
    request: act.cleanupRequest,
    onClose: () => (act.cleanup = undefined),
    onRemoving: (path: string, on: boolean) => act.markRemoving(path, on),
    onDone: (r: Parameters<typeof summaryText>[0]) => {
      void app.conn.refreshList();
      // A run that outlives its closed dialog reports by toast.
      if (act.cleanup === undefined) app.ui.setToast(r.skipped[0] ? t("app.main.cleanupSkipped", { summary: summaryText(r), label: r.skipped[0].label, reason: r.skipped[0].reason }) : summaryText(r));
    },
  }}
/>
{#if ps}
  {#snippet settingsFallback()}<DialogFallback size="settings" />{/snippet}
  <OnFirstOpen
    open={ps.open}
    fallback={settingsFallback}
    load={() => import("@/chrome/project-settings-dialog.svelte")}
    props={{
      open: ps.open,
      cwd: ps.cwd,
      name: ps.side ? `${projectName(ps.cwd)} · ${ps.side}` : projectName(ps.cwd),
      side: sideOfCwd(app.conn.cwdSides, ps.cwd),
      engines: projectEngines(app.conn.enginesOf(ps.cwd)),
      modelsOf: (engine: Parameters<typeof app.conn.modelsOf>[0]) => app.conn.modelsOf(engine, ps.cwd),
      loadModels: (engine: Parameters<typeof app.conn.sourceOf>[0]) => app.conn.catalogue.load(app.conn.sourceOf(engine, ps.cwd)),
      request: app.conn.request,
      changed: app.conn.settingsChanged,
      onClose: () => (act.projectSettings = { ...ps, open: false }),
    }}
  />
{/if}
<LabelDialog
  open={act.labeling !== undefined}
  title={t("label.projectTitle", { name: act.labeling ? projectName(act.labeling) : "" })}
  fallbackName={act.labeling ? baseName(act.labeling) : ""}
  label={act.labeling ? projectLabel(act.labeling) : undefined}
  onSave={(l) => saveLabel(act.cleanupRequest, "projects", act.labeling!, l)}
  onClose={() => (act.labeling = undefined)}
/>
<ConfirmDialog
  open={app.tabs.closingGroup !== undefined}
  title={t("app.main.closeGroupTitle", { count: last.ids.length, name: last.name })}
  description={`${t("app.main.closeGroupBody")}${dirty ? ` ${t("app.main.closeGroupDirty", { count: dirty })}` : ""}`}
  confirm={t("app.main.closeGroup")}
  onConfirm={() => {
    const g = app.tabs.closingGroup!;
    app.tabs.closingGroup = undefined;
    // The group question names the unsaved file tabs: no second question.
    app.tabs.closeGroup(g.ids, true);
  }}
  onCancel={() => (app.tabs.closingGroup = undefined)}
  {finalFocus}
  testId="close-group"
/>
<ShellConfirmDialogs />
