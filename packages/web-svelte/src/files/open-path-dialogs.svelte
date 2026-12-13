<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  // Open file by path (GH-1112): the path dialog, the confirm for a file outside the allowed folders, and the "add as a project?" of `claude-ui open <folder>`.
  // Lazy (OnFirstOpen in App): none of it is needed at load.
  import { baseName } from "@web/paths.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { PathDialogState } from "./open-path-dialogs.types.ts";

  interface Props {
    pathDialog: PathDialogState | undefined;
    onPathChange: (v: PathDialogState | undefined) => void;
    onSubmitPath: () => void;
    outsideOpen: boolean;
    outsidePath: string;
    onOutside: (ok: boolean) => void;
    folderOpen: boolean;
    folderPath: string;
    onFolderYes: () => void;
    onFolderNo: () => void;
  }

  let { pathDialog, onPathChange, onSubmitPath, outsideOpen, outsidePath, onOutside, folderOpen, folderPath, onFolderYes, onFolderNo }: Props = $props();
</script>

<ConfirmDialog
  open={pathDialog !== undefined}
  title={t("files.openPath.title")}
  description=""
  confirm={t("files.openPath.open")}
  confirmDisabled={!pathDialog?.value.trim()}
  onConfirm={onSubmitPath}
  onCancel={() => onPathChange(undefined)}
  testId="open-path-dialog"
>
  <label class="flex flex-col gap-1 text-sm">
    <span>{t("files.openPath.label")}</span>
    <input
      {@attach focusOnMount}
      class="h-9 rounded-md border bg-transparent px-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
      value={pathDialog?.value ?? ""}
      oninput={(e) => onPathChange({ value: e.currentTarget.value })}
      onkeydown={(e) => e.key === "Enter" && (e.preventDefault(), onSubmitPath())}
      data-testid="open-path-input"
    />
    {#if pathDialog?.error}
      <span role="alert" class="text-destructive text-xs" data-testid="open-path-error">{pathDialog.error}</span>
    {/if}
  </label>
</ConfirmDialog>
<ConfirmDialog
  open={outsideOpen}
  title={t("files.openPath.outsideTitle")}
  description={t("files.openPath.outsideBody", { path: outsidePath })}
  confirm={t("files.openPath.openReadOnly")}
  onConfirm={() => onOutside(true)}
  onCancel={() => onOutside(false)}
  testId="open-outside-confirm"
/>
<ConfirmDialog
  open={folderOpen}
  title={t("files.openPath.addProjectTitle", { folder: baseName(folderPath) })}
  description={t("files.openPath.addProjectBody", { path: folderPath })}
  confirm={t("app.main.openProject")}
  onConfirm={onFolderYes}
  onCancel={onFolderNo}
  testId="open-folder-confirm"
/>
