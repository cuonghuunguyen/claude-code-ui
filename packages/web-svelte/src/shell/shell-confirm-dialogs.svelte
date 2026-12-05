<script lang="ts">
  // Remove project, Create worktree, Remove worker(s), Archive idle, Remove worktree (App.tsx 4250-4296, 4306-4390).
  import { removeDialogText } from "@web/app-shell.ts";
  import { sideOfCwd } from "@web/project-settings.ts";
  import { daysLabel } from "@web/sidebar-menus.ts";
  import { projectName } from "@web/tabs.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import DialogFallback from "@/components/app/lazy-dialog-dialog-fallback.svelte";
  import OnFirstOpen from "@/components/app/lazy-dialog.svelte";
  import { shownPrompt } from "@/components/app/config-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const act = app.actions;
  const last = $derived(act.last);
  const many = $derived((last.removingAll?.length ?? 0) > 1);
  const lw = $derived(last.removingWorker);
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="session-group"]')];
</script>

<ConfirmDialog
  open={act.removing !== undefined}
  title={many ? t("app.main.removeRepoTitle", { name: projectName(last.removing ?? ""), count: last.removingAll!.length }) : t("app.main.removeProject")}
  description={many ? t("app.main.removeRepoBody", { name: projectName(last.removing ?? ""), count: last.removingAll!.length }) : t("app.main.removeProjectBody", { name: projectName(last.removing ?? "") })}
  confirm={t("app.main.remove")}
  onConfirm={() => act.confirmRemoveProject()}
  onCancel={() => {
    act.removing = undefined;
    act.removingAll = undefined;
  }}
  finalFocus={() => {
    // The removed row's button is gone: the next project row, else the previous one, else the prompt box or Open project.
    const target = act.takeRemovedRow();
    if (target === undefined) return true;
    const row = rows().find((r) => target.next !== undefined && r.dataset.cwd === target.next);
    return row?.querySelector<HTMLElement>('[data-testid="group-toggle"]') ?? shownPrompt() ?? document.querySelector<HTMLElement>('[data-testid="open-project"]');
  }}
  testId="remove-project"
/>
{#snippet worktreeFallback()}<DialogFallback size="worktree" />{/snippet}
<OnFirstOpen
  open={!!act.creatingWt}
  fallback={worktreeFallback}
  load={() => import("@/git/create-worktree-dialog.svelte")}
  props={{
    project: act.creatingWt,
    side: act.creatingWt === undefined ? undefined : sideOfCwd(app.conn.cwdSides, act.creatingWt),
    sideLabel: act.creatingWt === undefined ? undefined : app.conn.sideOf.badge(act.creatingWt)?.label,
    request: app.conn.request,
    onClose: () => (act.creatingWt = undefined),
    onCreated: (project: string, r: { path: string }) => void act.openInWorktree(project, r.path),
    onJiraSettings: (own: boolean) => {
      const p = act.creatingWt;
      act.creatingWt = undefined;
      if (own && p) act.projectSettings = { open: true, cwd: p };
      else app.cmds.openSettingsGroup("jira");
    },
  }}
/>
<ConfirmDialog
  open={act.removingWorker !== undefined}
  title={t("app.main.removeWorkerTitle", { name: lw?.name ?? "" })}
  description={t("app.main.removeWorkerBody")}
  confirm={t("app.main.remove")}
  destructive
  confirmDisabled={!!act.removingWorker?.loading && act.alsoWorktree}
  onConfirm={() => act.confirmRemoveWorker()}
  onCancel={() => (act.removingWorker = undefined)}
  testId="remove-worker"
>
  {#if lw?.path}
    <div class="flex flex-col gap-1 text-sm">
      {#if !lw.error}
        <label class="flex min-h-8 cursor-pointer items-center gap-2 max-md:min-h-11">
          <input type="checkbox" class="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-ring" checked={act.alsoWorktree} disabled={lw.loading} onchange={(e) => (act.alsoWorktree = e.currentTarget.checked)} data-testid="remove-worker-worktree" />
          <span>{t("app.main.alsoRemoveWorktree", { branch: lw.branch ?? "" })}</span>
        </label>
      {/if}
      <p class="text-muted-foreground" data-testid="remove-worker-worktree-text">
        {lw.error ?? (lw.loading ? t("app.main.checkingWorktree") : lw.text)}
        {!lw.error && lw.others > 0 ? ` ${t("app.main.otherSessions", { count: lw.others })}` : ""}
      </p>
    </div>
  {/if}
</ConfirmDialog>
<ConfirmDialog
  open={act.removingWorkers !== undefined}
  title={t("app.main.removeWorkersTitle", { count: last.removingWorkers?.ids.length ?? 0 })}
  description={t("app.main.removeWorkersBody", { title: last.removingWorkers?.title ?? "", names: last.removingWorkers?.names ?? "" })}
  confirm={t("app.main.remove")}
  destructive
  onConfirm={() => {
    const ids = act.removingWorkers!.ids;
    act.removingWorkers = undefined;
    void act.runWorkers(ids, "remove");
  }}
  onCancel={() => (act.removingWorkers = undefined)}
  testId="remove-workers"
/>
<ConfirmDialog
  open={act.archiving !== undefined}
  title={t("app.main.archiveTitle", { count: last.archiving?.ids.length ?? 0 })}
  description={t("app.main.archiveBody", { where: last.archiving?.where ?? "", days: daysLabel(last.archiving?.days ?? 1) })}
  confirm={t("app.main.archive")}
  onConfirm={() => {
    const ids = act.archiving!.ids;
    act.archiving = undefined;
    void act.archiveIdle(ids);
  }}
  onCancel={() => (act.archiving = undefined)}
  testId="archive-idle"
/>
<ConfirmDialog
  open={act.removingWt !== undefined}
  title={t("app.main.removeWorktreeTitle", { branch: last.removingWt?.branch ?? "" })}
  description={removeDialogText(last.removingWt, app.conn.worktrees)}
  confirm={t("app.main.removeWorktree")}
  destructive
  confirmDisabled={last.removingWt?.checking}
  hideConfirm={!!last.removingWt && (last.removingWt.error !== undefined || last.removingWt.status?.safety === "blocked")}
  onConfirm={() => act.confirmRemoveWorktree()}
  onCancel={() => act.cancelRemoveWorktree()}
  finalFocus={() => {
    // Cancel / Esc: back to the trash button (default). Confirmed: its row is gone; the project's group toggle.
    const p = act.takeRemovedWt();
    if (p === undefined) return true;
    return rows().find((g) => g.dataset.cwd === p)?.querySelector<HTMLElement>('[data-testid="group-toggle"]') ?? true;
  }}
  testId="remove-worktree"
/>
