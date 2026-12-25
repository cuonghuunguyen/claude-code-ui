<script lang="ts">
  // The Workspace dialog and its delete confirm (GH-157): a lazy chunk, loaded at the first open.
  import type { Workspace } from "@claude-ui/protocol";
  import { ownerOf } from "@web/pane-ref.ts";
  import { projectOf } from "@web/sessions.ts";
  import { ALL } from "@web/workspaces.ts";
  import WorkspaceDialog from "@/chrome/workspace-dialog.svelte";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const ws = app.workspaces;
  const edited = $derived(ws.editing?.id ? ws.list.find((w) => w.id === ws.editing!.id) : undefined);
  const rows = $derived(ws.editing ? [...new Set(app.conn.projects.map((p) => projectOf(p, app.conn.worktrees)))] : []);
  const deletingName = $derived(ws.list.find((w) => w.id === ws.deleting)?.name ?? "");
  function remove(id: string) {
    if (ws.id === id) ws.switchTo(ALL);
    ws.set(ws.list.filter((w) => w.id !== id)).catch((e: Error) => (app.conn.error = e.message));
  }
  // A new workspace starts with the project of the shown tab.
  function shown() {
    const cwd = app.ws.currentId && app.ws.sessionOf(ownerOf(app.ws.currentId))?.cwd;
    return cwd ? [projectOf(cwd, app.conn.worktrees)] : [];
  }
  async function save(w: Workspace) {
    const isNew = !ws.editing?.id;
    await ws.set(isNew ? [...ws.list, w] : ws.list.map((x) => (x.id === w.id ? w : x)));
    if (isNew) ws.switchTo(w.id);
  }
</script>

<WorkspaceDialog
  open={ws.editing !== undefined}
  workspace={edited}
  list={ws.list}
  projects={rows}
  worktrees={app.conn.worktrees}
  preticked={ws.editing && !ws.editing.id ? shown() : []}
  sideOf={(cwd) => app.conn.sideOf.badge(cwd)?.label}
  onSave={save}
  onDelete={edited
    ? () => {
        ws.deleting = edited!.id;
        ws.editing = undefined;
      }
    : undefined}
  onClose={() => (ws.editing = undefined)}
/>
<ConfirmDialog
  open={ws.deleting !== undefined}
  title={t("workspace.deleteTitle", { name: deletingName })}
  description={t("workspace.deleteBody")}
  confirm={t("workspace.delete")}
  destructive
  onConfirm={() => {
    const id = ws.deleting!;
    ws.deleting = undefined;
    remove(id);
  }}
  onCancel={() => (ws.deleting = undefined)}
  finalFocus={() => document.querySelector<HTMLElement>('[data-testid="workspace-button"]')}
  testId="delete-workspace"
/>
