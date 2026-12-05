// Rows, folder tree and row cache of the Changes tab. Pure: shared by the React and the Svelte panel.
import type { GitRepo } from "@claude-ui/protocol";
import { baseline, callStats, fileStats, type FileChange, type Stats } from "./changes.ts";
import { t } from "./i18n.ts";
import { isWinPath } from "./paths.ts";
import { filePath } from "./tools.ts";
import { textFailure } from "./files.ts";

export type Kind = "A" | "D" | "M" | "R";
/** The pane of a changed image (git modes): the media or why it cannot be shown. */
export type ImagePane = { media?: import("@claude-ui/protocol").FsMediaResult; error?: string; notice?: boolean };
/** Disk content of a changed file: "" once deleted. */
export type Disk = { content?: string; deleted?: boolean; error?: string; notice?: boolean };
/** `kind`: OpenCode's file badge, A(dded) / D(eleted) / M(odified). */
/** `change`: the session's calls on the file (session mode only). `oldPath` (relative to the repository top) and `oldShown` (as the list names it): a renamed file's before side (git modes). */
export type Row = { path: string; /** Relative to the repository top, as git names it (git modes). */ rel?: string; kind: Kind; /** Git modes: an added file not in the index. Shown as `U`; `kind` stays `A`. */ untracked?: boolean; before?: string; after?: string; error?: string; notice?: boolean; stats?: Stats; change?: FileChange; oldPath?: string; oldShown?: string;
  /** A gitlink row (git modes): no file to read or diff. */
  submodule?: { from?: string; to?: string };
  /** A submodule with uncommitted changes in tracked files (`git.status` of it): the files; `dirtyOnly`: its gitlink did not move, so the row exists for this. */
  dirty?: number;
  dirtyOnly?: boolean;
  /** An untracked folder that is a listed nested repository: one row, no files. */
  nested?: GitRepo;
  /** The listed, readable repository this row stands for (submodule or nested), `rel` relative to the session cwd: "Show changes in". */
  repoRel?: string;
  /** A changed image (git modes): shown as images, not a text diff. */
  image?: { before?: ImagePane; after?: ImagePane };
};
export type HunkMeta = { index: number; first: number; last: number };

export const OP_RESULT_IDS = { testId: "changes-op-result", errorId: "changes-op-error" };
export const SUB_PROBES = 10;
export const SUB_PARALLEL = 4;
export const KIND_KEY = { A: "files.changes.added", D: "files.changes.deleted", M: "files.changes.modified", R: "files.changes.renamed", U: "files.changes.untracked" } as const;
export const kindTitle = (k: keyof typeof KIND_KEY) => t(KIND_KEY[k]);
/** The badge letter of a row: untracked additions show `U`. */
export const badgeOf = (r: { kind: Kind; untracked?: boolean }) => (r.kind === "A" && r.untracked ? "U" : r.kind);
export const MODE_KEY = { session: "files.changes.modeSession", uncommitted: "files.changes.modeUncommitted", branch: "files.changes.modeBranch" } as const;
export const KIND_COLOR = { A: "text-success", D: "text-destructive", M: "text-info", R: "text-warning", U: "text-destructive" } as const;

// List view and its sort: one separator whatever the daemon's OS (the tree view joins with "/" too).
export const slashed = (s: string) => s.replaceAll("\\", "/");

/** A folder of OpenCode's review file tree: folders first, then files, each by name. */
export type Folder = { name: string; path: string; folders: Folder[]; files: Row[] };
export function fileTree(rows: Row[], cwd: string): Folder {
  const root: Folder = { name: "", path: "", folders: [], files: [] };
  for (const r of rows) {
    const { dir } = filePath(r.path, cwd);
    // A file outside cwd keeps its absolute directory as one top-level folder.
    let at = root;
    const win = isWinPath(r.path);
    for (const name of !dir ? [] : dir.startsWith("/") || (win && isWinPath(dir)) ? [dir] : dir.split(win ? /[\\/]/ : "/")) {
      let next = at.folders.find((f) => f.name === name);
      if (!next) at.folders.push((next = { name, path: at.path ? `${at.path}/${name}` : name, folders: [], files: [] }));
      at = next;
    }
    at.files.push(r);
  }
  const sort = (f: Folder) => {
    f.folders.sort((a, b) => a.name.localeCompare(b.name)).forEach(sort);
    f.files.sort((a, b) => a.path.localeCompare(b.path));
  };
  sort(root);
  // Compact folders (VS Code): a folder holding only one folder shows as one row "a/b", keyed by the inner path.
  const compact = (f: Folder): Folder => {
    let d = f;
    while (d.folders.length === 1 && !d.files.length) d = { ...d.folders[0]!, name: `${d.name}/${d.folders[0]!.name}` };
    return { ...d, folders: d.folders.map(compact) };
  };
  return { ...root, folders: root.folders.map(compact) };
}
/**
 * Rows per file by its last call: the disk reads come back one by one, and a session tab switch remounts the panel, so without it every
 * read re-parses every diff. Hit only for the same calls, results and disk content; `reading`: the rows while the file is being read.
 */
const rowCache = new WeakMap<object, { change: FileChange; reading?: Row[]; read?: { d: Disk; rows: Row[] } }>();
const same = <T,>(a: T[], b: T[]) => a.length === b.length && a.every((x, i) => x === b[i]);
export function cachedRows(change: FileChange, d: Disk | undefined): Row[] {
  const last = change.calls.at(-1)!;
  let hit = rowCache.get(last);
  if (!hit || !same(hit.change.calls, change.calls) || !same(hit.change.results, change.results)) rowCache.set(last, (hit = { change }));
  if (!d) return (hit.reading ??= fileRows(change, d));
  const r = hit.read;
  if (r && r.d.content === d.content && r.d.deleted === d.deleted && r.d.error === d.error && r.d.notice === d.notice) return r.rows;
  hit.read = { d, rows: fileRows(change, d) };
  return hit.read.rows;
}

/** The list row of a changed file, none when it was created and deleted again; `d`: its disk content, undefined while being read. */
export function fileRows(change: FileChange, d: Disk | undefined): Row[] {
  if (d?.content === undefined) {
    // Only show call stats while reading (no error); if read failed, show error only.
    return [{ change, path: change.path, error: d?.error, notice: d?.notice, stats: d?.error ? undefined : callStats(change), kind: "M" }];
  }
  const before = baseline(d.content, change);
  const old = before === undefined ? undefined : textFailure(before);
  // Added: the file did not exist (original null), or a restored transcript's Write created it. An existing empty file is M.
  const created = change.original === null || (change.original === undefined && before === "");
  // Created and deleted again: no net change, so no row (OpenCode's before/after list has none).
  if (d.deleted && created) return [];
  const kind = d.deleted ? "D" : created ? "A" : "M";
  // If before side failed, show error with correct kind, no stats.
  if (old) return [{ change, path: change.path, error: old.text, notice: old.notice, kind }];
  // A deleted file with an unknown before has no net stats; the per-call sums would not count the deletion.
  if (before === undefined) return [{ change, path: change.path, after: d.content, stats: d.deleted ? undefined : callStats(change), kind }];
  return [{ change, path: change.path, before, after: d.content, stats: fileStats(before, d.content, change.path), kind }];
}
export const treeOrder = (f: Folder): Row[] => [...f.folders.flatMap(treeOrder), ...f.files];

/** The rect spanning the selected lines that are fully inside `clip` (the diff's scroll box, else the viewport), at the x of the last one; pierre marks them `data-selected-line` inside its shadow root. undefined when none is: a row cut by the box edge would put the menu over the controls around the box. */
export function selectedLinesRect(box: HTMLElement | null, clip: HTMLElement | null | undefined): DOMRect | undefined {
  const lines = box?.querySelector("diffs-container")?.shadowRoot?.querySelectorAll("[data-selected-line]");
  if (!lines?.length) return undefined;
  const c = clip?.getBoundingClientRect();
  // A box without height has no layout (not attached, display none): do not clip by it.
  const top = c?.height ? Math.max(0, c.top) : 0;
  const bottom = c?.height ? Math.min(window.innerHeight, c.bottom) : window.innerHeight;
  let last: DOMRect | undefined;
  let first: DOMRect | undefined;
  for (const l of lines) {
    const r = l.getBoundingClientRect();
    if (r.top < top || r.bottom > bottom) continue;
    if (!first || r.top < first.top) first = r;
    if (!last || r.bottom >= last.bottom) last = r;
  }
  return first && last && new DOMRect(last.left, first.top, last.width, last.bottom - first.top);
}
