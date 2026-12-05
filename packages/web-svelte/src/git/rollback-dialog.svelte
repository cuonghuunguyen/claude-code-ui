<script lang="ts">
  // Rollback of the Changes tab, Uncommitted mode (docs/spec.md "Layout"): the confirmation dialog of the checked files or one row; the row menu is rollback-dialog-rollback-menu.svelte.
  import { untrack } from "svelte";
  import type { GitRollbackPreview, GitRollbackPreviewResult } from "@claude-ui/protocol";
  import type { connect } from "@web/client.ts";
  import { ofRepo } from "@web/git-branch-menu-text.ts";
  import { runRemoteOp } from "@web/git-remote-ops.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import LocalHistoryHint from "./local-history-hint.svelte";

  type Client = ReturnType<typeof connect>;
  type Loaded = { preview?: GitRollbackPreview; error?: string };

  /** Open while `paths` is set: asks the daemon what a rollback of them does (`git.rollbackPreview`), lists it, and on Confirm sends `git.rollback` with the token. */
  type Props = {
    client: Client;
    cwd: string;
    exact?: boolean;
    repoName?: string;
    paths: string[] | undefined;
    onClose: () => void;
    /** After a successful rollback of `paths`. */
    onDone: (paths: string[]) => void;
  };
  let { client, cwd, exact, repoName, paths, onClose, onDone }: Props = $props();

  let loaded = $state<Loaded>({});
  let deleteAdded = $state(false);
  let gen = 0;
  $effect(() => {
    const p = paths;
    untrack(() => {
      const id = ++gen;
      loaded = {};
      deleteAdded = false;
      if (!p) return;
      client.request<GitRollbackPreviewResult>({ type: "git.rollbackPreview", cwd, ...(exact && { exact: true as const }), paths: p }).then(
        (r) => id === gen && (loaded = r.preview ? { preview: r.preview } : { error: t("files.changes.rollbackNothing") }),
        (e: Error) => id === gen && (loaded = { error: e.message }),
      );
    });
  });
  const files = $derived(loaded.preview?.files ?? []);
  const confirm = () => {
    if (!paths || !loaded.preview) return;
    const n = files.length;
    const done = paths;
    runRemoteOp(
      client,
      { type: "git.rollback", cwd, ...(exact && { exact: true as const }), paths, token: loaded.preview.token, ...(deleteAdded && { deleteAdded: true }) },
      ofRepo(t("files.changes.rolledBack", { count: n }), repoName),
      ofRepo(t("files.changes.rollingBack"), repoName),
      () => onDone(done),
    );
    onClose();
  };
  const hasAdded = $derived(files.some((f) => f.kind === "A"));
</script>

<ConfirmDialog
  open={!!paths}
  title={t("files.changes.rollbackTitle")}
  description={loaded.error ?? t("files.changes.rollbackBody")}
  confirm={t("files.changes.rollback")}
  destructive
  confirmDisabled={!files.length}
  hideConfirm={!!loaded.error}
  onConfirm={confirm}
  onCancel={onClose}
  testId="rollback"
>
  <LocalHistoryHint trigger={!!paths} open={!!paths} />
  {#if files.length > 0}
    <ul class="flex max-h-60 flex-col gap-0.5 overflow-auto font-mono text-xs" aria-label={t("files.changes.rollbackFiles")} data-testid="rollback-files">
      {#each files as f (f.path)}
        <li class="flex min-w-0 gap-2" data-testid="rollback-file">
          <span class="w-4 shrink-0 text-center text-muted-foreground">{f.kind}</span>
          <span class="min-w-0 break-all">{f.oldPath !== undefined ? `${f.oldPath} → ${f.path}` : f.path}</span>
        </li>
      {/each}
    </ul>
  {/if}
  {#if hasAdded}
    <label class="flex min-h-11 items-center gap-2 text-sm md:min-h-7">
      <input type="checkbox" class="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-ring" bind:checked={deleteAdded} data-testid="rollback-delete-added" />
      {t("files.changes.rollbackDeleteAdded")}
    </label>
  {/if}
</ConfirmDialog>
