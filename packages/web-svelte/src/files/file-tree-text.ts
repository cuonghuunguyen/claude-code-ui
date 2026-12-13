// Pure texts and small helpers of the file tree (moved out of file-tree.tsx; `t` is the Svelte rune).
import { fileNameProblem } from "@claude-ui/protocol";
import type { Key } from "@web/i18n.ts";
import type { DirMark, Mark } from "@web/file-tree-model.ts";
import { isWinPath } from "@web/paths.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { RequestError } from "@web/client.ts";
import type { DeleteAsk } from "./file-tree.types.ts";

export const MARK_STYLE: Record<Mark, { text: string; label: () => string }> = {
  M: { text: "text-info", label: () => t("files.mark.modified") },
  R: { text: "text-info", label: () => t("files.mark.renamed") },
  A: { text: "text-success", label: () => t("files.mark.added") },
  U: { text: "text-destructive", label: () => t("files.mark.untracked") },
  D: { text: "text-destructive", label: () => t("files.mark.deleted") },
};
export const DIR_STYLE: Record<DirMark, string> = { D: "text-destructive", M: "text-info", A: "text-success" };

export const mb = (n: number) => `${(n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0)} MB`;
export const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Why `name` cannot be a file name, in the UI language. */
export const nameProblemText = (name: string, windows: boolean) => {
  const p = fileNameProblem(name, windows);
  return p && t(`common.fileName.${p}` as Key, { name: name.split(".")[0] });
};

export const parentOf = (p: string) => {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return isWinPath(p) && i === 2 ? p.slice(0, 3) : i <= 0 ? p.slice(0, i + 1) || p : p.slice(0, i);
};

/** What the Delete dialog says: for good, no trash; the count of a folder; open files with unsaved edits. */
export function deleteText(d: DeleteAsk) {
  const tail = t("files.tree.deleteTail");
  let text: string;
  if (!d.entry.isDir) text = t("files.tree.deleteFile", { tail });
  else if (d.counting) text = t("files.tree.counting");
  else if (d.countError !== undefined) text = t("files.tree.deleteCountError", { error: d.countError, tail });
  else if (d.count?.more) text = t("files.tree.deleteMore", { tail });
  else if (d.count && d.count.files + d.count.folders === 0) text = t("files.tree.deleteEmpty", { tail });
  else text = t("files.tree.deleteFolder", { files: t("files.tree.nFiles", { count: d.count?.files ?? 0 }), folders: t("files.tree.nFolders", { count: d.count?.folders ?? 0 }), tail });
  if (d.dirty) text += ` ${t("files.tree.deleteDirty", { count: d.dirty })}`;
  return text;
}

/** A promise as a value. */
export async function settle<T>(p: Promise<T>): Promise<{ ok: true; result: T } | { ok: false; err: RequestError }> {
  try {
    return { ok: true, result: await p };
  } catch (e) {
    return { ok: false, err: e as RequestError };
  }
}

/** Best effort: no clipboard access is not an error. */
export function copyText(text: string) {
  try {
    void navigator.clipboard?.writeText(text)?.catch(() => {});
  } catch {
    // no clipboard access
  }
}

export const rowEl = (root: HTMLElement | null | undefined, path: string) => [...(root?.querySelectorAll<HTMLElement>("[data-path]") ?? [])].find((e) => e.dataset.path === path);
