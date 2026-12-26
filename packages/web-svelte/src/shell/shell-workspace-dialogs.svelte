<script lang="ts">
  // The Workspace dialog and its delete confirm (GH-157): a lazy chunk, loaded at the first open.
  import type { Workspace } from "@claude-ui/protocol";
  import { ownerOf } from "@web/pane-ref.ts";
  import { projectOf, repoOf } from "@web/sessions.ts";
  import WorkspaceDialog from "@/chrome/workspace-dialog.svelte";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const ws = app.workspaces;
  // The last seen copy stays: deleted elsewhere, the dialog keeps the user's edit and says so at Save.
  let seen: Workspace | undefined;
  const edited = $derived.by(() => {
    const id = ws.editing?.id;
    return (seen = id ? (ws.list.find((w) => w.id === id) ?? (seen?.id === id ? seen : undefined)) : undefined);
  });
  const rows = $derived.by(() => {
    if (!ws.editing) return [];
    // One row for each repository (what membership compares), its main checkout first.
    const byRoot = new Map<string, string>();
    for (const p of app.conn.projects) {
      const cwd = projectOf(p, app.conn.worktrees);
      const root = repoOf(cwd, app.conn.worktrees);
      if (cwd === root || !byRoot.has(root)) byRoot.set(root, cwd);
    }
    return [...byRoot.values()];
  });
  const deletingName = $derived(ws.list.find((w) => w.id === ws.deleting)?.name ?? "");
  function remove(id: string) {
    // The window goes to All when the list without it arrives, not before: a refused delete changes nothing.
    ws.set(ws.list.filter((w) => w.id !== id)).catch((e: Error) => (app.conn.error = e.message));
  }
  const switcher = () => document.querySelector<HTMLElement>('[data-testid="workspace-button"]');
  // A new workspace starts with the project of the shown tab.
  function shown() {
    const cwd = app.ws.currentId && app.ws.sessionOf(ownerOf(app.ws.currentId))?.cwd;
    return cwd ? [projectOf(cwd, app.conn.worktrees)] : [];
  }
  async function save(w: Workspace) {
    const isNew = !ws.editing?.id;
    if (!isNew && !ws.list.some((x) => x.id === w.id)) throw new Error(t("workspace.errorDeleted"));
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
  finalFocus={() => (ws.deleting ? false : switcher())}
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
  finalFocus={switcher}
  testId="delete-workspace"
/>
