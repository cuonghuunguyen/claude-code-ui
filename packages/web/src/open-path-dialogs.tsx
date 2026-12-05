// Open file by path (GH-1112): the path dialog, the confirm for a file outside the allowed folders, and the "add as a project?" of `claude-ui open <folder>`.
// Lazy (OnFirstOpen in App.tsx): none of it is needed at load.
import { ConfirmDialog } from "./session-actions.tsx";
import { baseName } from "./paths.ts";
import { useT } from "./i18n-react.ts";

export type PathDialogState = { value: string; error?: string };

export function OpenPathDialogs({
  pathDialog,
  onPathChange,
  onSubmitPath,
  outsideOpen,
  outsidePath,
  onOutside,
  folderOpen,
  folderPath,
  onFolderYes,
  onFolderNo,
}: {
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
}) {
  const tr = useT();
  return (
    <>
      <ConfirmDialog
        open={pathDialog !== undefined}
        title={tr("files.openPath.title")}
        description=""
        confirm={tr("files.openPath.open")}
        confirmDisabled={!pathDialog?.value.trim()}
        onConfirm={onSubmitPath}
        onCancel={() => onPathChange(undefined)}
        testId="open-path-dialog"
      >
        <label className="flex flex-col gap-1 text-sm">
          <span>{tr("files.openPath.label")}</span>
          <input
            autoFocus
            className="h-9 rounded-md border bg-transparent px-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
            value={pathDialog?.value ?? ""}
            onChange={(e) => onPathChange({ value: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), onSubmitPath())}
            data-testid="open-path-input"
          />
          {pathDialog?.error && (
            <span role="alert" className="text-destructive text-xs" data-testid="open-path-error">
              {pathDialog.error}
            </span>
          )}
        </label>
      </ConfirmDialog>
      <ConfirmDialog
        open={outsideOpen}
        title={tr("files.openPath.outsideTitle")}
        description={tr("files.openPath.outsideBody", { path: outsidePath })}
        confirm={tr("files.openPath.openReadOnly")}
        onConfirm={() => onOutside(true)}
        onCancel={() => onOutside(false)}
        testId="open-outside-confirm"
      />
      <ConfirmDialog
        open={folderOpen}
        title={tr("files.openPath.addProjectTitle", { folder: baseName(folderPath) })}
        description={tr("files.openPath.addProjectBody", { path: folderPath })}
        confirm={tr("app.main.openProject")}
        onConfirm={onFolderYes}
        onCancel={onFolderNo}
        testId="open-folder-confirm"
      />
    </>
  );
}
