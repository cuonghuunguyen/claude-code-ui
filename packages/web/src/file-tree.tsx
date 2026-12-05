// The Files tab's file tree (docs/spec.md "Layout", Side panel): a flat ARIA tree with file-type icons, git marks (each file marked by its own repository), a filter field and keyboard navigation.
import { Fragment, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type RefObject } from "react";
import { ContextMenu } from "@base-ui/react/context-menu";
import { fileNameProblem, LOCAL_SIDE, type FsDeleteResult, type FsEntry, type FsListResult, type FsPathResult, type FsSearchResult, type GitDiffResult, type GitRepo } from "@claude-ui/protocol";
import { ChevronRightIcon, FolderIcon, FolderOpenIcon, XIcon } from "lucide-react";
import { tipMiddleClick, count, offer, tipOpenInFileManager } from "./recommendations.ts";
import { reopenMenu } from "./rec-highlight.ts";
import type { connect, RequestError } from "./client.ts";
import { FileIcon } from "./file-icon.tsx";
import { downloadBlob } from "./download.ts";
import { ancestors, dropPaths, gitMarks, moveFocus, movePaths, pathKey, repoFolders, repoIconText, repoMarks, repoOfPath, searchRows, sortEntries, typeAhead, visibleRows, type DirMark, type DirState, type Editing, type Mark, type RepoRead, type Row } from "./file-tree-model.ts";
import { nameSelection, opErrorText, treeMenuSections, type TreeCommand, type TreeMenuEntry, type TreeTarget } from "./file-tree-menu.ts";
import { canOpenSide, externalEntries, externalHow, isExternalId } from "./open-external-menu.ts";
import { useOpenExternal } from "./open-external-menu-react.ts";
import { createLimiter, gitRows } from "./git-changes.ts";
import { PasteClashDialog, type ClashAsk } from "./paste-clash-dialog.tsx";
import { treeClipboard } from "./tree-clipboard.ts";
import { browserItems, planPaste, rawItems, readFileBlob, runTransfer, type Item, type Progress, type TransferResult } from "./transfer.ts";
import { t, type Key } from "./i18n.ts";
import { useT } from "./i18n-react.ts";

/** Why `name` cannot be a file name, in the UI language. */
const nameProblemText = (name: string, windows: boolean) => {
  const p = fileNameProblem(name, windows);
  return p && t(`common.fileName.${p}` as Key, { name: name.split(".")[0] });
};
import { isImeKey } from "./ime.ts";
import { baseName, isWinPath, joinPath, relPath, repoDir } from "./paths.ts";
import { dragEntries, ENTRIES_DRAG_TYPE, readTreeDrag, TREE_DRAG_TYPE as DRAG_TYPE } from "./tree-drag.ts";
import { setRepoChoice, type RepoList } from "./repo-choice.ts";
import { RepoIcon } from "./repo-selector.tsx";
import { ConfirmDialog, ITEM, POPUP } from "./session-actions.tsx";
import { openContextMenuFromKey } from "./tab-menu.ts";
import { swallowKeyFollowup } from "./context-menu-key.ts";
import { cn } from "@/lib/utils";

type Client = ReturnType<typeof connect>;

export type FileTreeHandle = {
  /** Lists and expands the folders above `path` (and `path` itself with `expandSelf`), scrolls its row into view and focuses it when asked. */
  reveal: (path: string, focus: boolean, expandSelf?: boolean) => Promise<void>;
  collapseAll: () => void;
  /** Lists `dir` again (for a later change of a folder's content). */
  refreshDir: (dir: string) => Promise<void>;
};

export type OpenOptions = { focusEditor?: boolean; pinned?: boolean };

const MARK_STYLE: Record<Mark, { text: string; label: () => string }> = {
  M: { text: "text-info", label: () => t("files.mark.modified") },
  R: { text: "text-info", label: () => t("files.mark.renamed") },
  A: { text: "text-success", label: () => t("files.mark.added") },
  U: { text: "text-destructive", label: () => t("files.mark.untracked") },
  D: { text: "text-destructive", label: () => t("files.mark.deleted") },
};
const DIR_STYLE: Record<DirMark, string> = { D: "text-destructive", M: "text-info", A: "text-success" };

/** The drag of a tree row: JSON `{ path, name, isDir, side }`. */
const mb = (n: number) => `${(n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0)} MB`;
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
/** Commands that move focus themselves (an input, a dialog, the editor): the menu does not return it to the row. */
const MOVES_FOCUS = new Set<TreeCommand>(["open", "openTab", "viewer", "changes", "repoChanges", "repoGraph", "mention", "rename", "duplicate", "delete", "newFile", "newFolder"]);

const parentOf = (p: string) => {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return isWinPath(p) && i === 2 ? p.slice(0, 3) : i <= 0 ? p.slice(0, i + 1) || p : p.slice(0, i);
};
/** The name field's message under its row. */
function NameMessage({ text, depth }: { text: string; depth: number }) {
  return (
    <div id="tree-name-msg" role="alert" className="break-words py-0.5 pr-2 text-destructive [overflow-wrap:anywhere]" style={{ paddingLeft: `${8 + depth * 12 + 20}px` }} data-testid="tree-name-message">
      {text}
    </div>
  );
}

type DeleteAsk = { entry: FsEntry; dirty: number; counting: boolean; count?: FsDeleteResult; countError?: string };

/** What the Delete dialog says: for good, no trash; the count of a folder; open files with unsaved edits. */
function deleteText(d: DeleteAsk) {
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

/** The inline name field of a new file or folder and of a rename (Enter and blur commit, Escape cancels; blur with an invalid name cancels). */
function NameInput({
  initial,
  label,
  select,
  windows,
  taken,
  error,
  busy,
  describedBy,
  onCommit,
  onCancel,
  onMessage,
  onType,
}: {
  initial: string;
  label: string;
  select: [number, number];
  windows: boolean;
  /** The name is already used in this folder. */
  taken: (name: string) => boolean;
  /** The daemon's refusal of the last commit. */
  error?: string;
  busy: boolean;
  describedBy: string;
  /** Resolves true when the field is done (it unmounts). */
  onCommit: (name: string) => Promise<boolean>;
  onCancel: () => void;
  /** The message to show under the field. */
  onMessage: (m: string | undefined) => void;
  onType: () => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const name = value.trim();
  const problem = name === initial ? undefined : (nameProblemText(name, windows) ?? (taken(name) ? opErrorText("exists", "", name) : undefined));
  const message = problem ?? error;
  useEffect(() => onMessage(message), [message]);
  useEffect(() => () => onMessage(undefined), []);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.setSelectionRange(...select);
  }, []);
  async function submit(blur: boolean) {
    if (finished.current || busy) return;
    if (name === "" || name === initial || (blur && problem)) {
      finished.current = true;
      return onCancel();
    }
    if (problem) return;
    finished.current = true;
    if (!(await onCommit(name))) finished.current = false;
  }
  return (
    <input
      ref={ref}
      value={value}
      readOnly={busy}
      aria-busy={busy || undefined}
      aria-label={label}
      aria-invalid={message ? true : undefined}
      aria-describedby={message ? describedBy : undefined}
      spellCheck={false}
      autoComplete="off"
      className="h-6 min-w-0 flex-1 rounded-sm bg-background px-1 text-base text-foreground outline-none ring-2 ring-ring max-md:h-9 md:text-xs"
      data-testid="tree-name-input"
      onChange={(e) => (setValue(e.target.value), onType())}
      onKeyDown={(e) => {
        // The tree's navigation and type-ahead, and the panel's Escape, must not see these keys.
        e.stopPropagation();
        if (isImeKey(e.nativeEvent)) return;
        if (e.key === "Enter") (e.preventDefault(), void submit(false));
        if (e.key === "Escape") {
          e.preventDefault();
          finished.current = true;
          onCancel();
        }
      }}
      onBlur={() => void submit(true)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    />
  );
}

/** A promise as a value: the React Compiler skips a component with a try/catch whose body has conditionals, so the catch lives here. */
async function settle<T>(p: Promise<T>): Promise<{ ok: true; result: T } | { ok: false; err: RequestError }> {
  try {
    return { ok: true, result: await p };
  } catch (e) {
    return { ok: false, err: e as RequestError };
  }
}

/** Best effort: no clipboard access is not an error. */
function copyText(text: string) {
  try {
    void navigator.clipboard?.writeText(text)?.catch(() => {});
  } catch {
    // no clipboard access
  }
}

const rowEl = (root: HTMLElement | null, path: string) => [...(root?.querySelectorAll<HTMLElement>("[data-path]") ?? [])].find((e) => e.dataset.path === path);

export function FileTree({
  client,
  cwd,
  side = LOCAL_SIDE,
  sideLabel,
  activePath,
  reloadKey = 0,
  gitStamp,
  visible = true,
  gitNudge = 0,
  onOpen,
  onCopy,
  onViewer,
  onOpenTab,
  onShowChanges,
  onFindInFiles,
  repos,
  onShowGraph,
  onMention,
  onReload,
  onMoved,
  onDeleted,
  onChanged,
  dirtyUnder,
  handleRef,
  onFilter,
}: {
  client: Client;
  cwd: string;
  /** The Daemon (Side id) that owns `cwd` (default: local): every copy, paste and drop request carries it (GH-555). */
  side?: string;
  /** Its name for the confirm text of a drop from another Daemon. */
  sideLabel?: string;
  activePath?: string;
  /** Bumped by the reload button: the root and every expanded folder are listed again and the git marks read again. */
  reloadKey?: number;
  /** Defined in a git work tree; a new value reads the git marks again. */
  gitStamp?: string;
  /** The tree is on screen; the git marks are read only then. */
  visible?: boolean;
  /** Bumped after a save or a change of an open file: reads the git marks again. */
  gitNudge?: number;
  onOpen: (path: string, opts: OpenOptions) => void;
  /** Copy path / Copy relative path: the text and what it is (for the toast). */
  onCopy?: (text: string, what: string) => void;
  /** Open in file dialog (hidden when unset). */
  onViewer?: (path: string) => void;
  /** Open in tab (GH-399; hidden when unset): the file as a main-area tab. Middle click on a file row does the same. */
  onOpenTab?: (path: string) => void;
  /** Show changes (a file with a git mark). */
  onShowChanges?: (path: string) => void;
  /** GH-722: Show me of the Find in files recommendation. */
  onFindInFiles?: () => void;
  /** The repositories of the cwd (`git.repos`): the marks are read per repository. Unset: one `git.diff` of the cwd. */
  repos?: RepoList;
  /** Show graph (a repository folder; hidden when unset). */
  onShowGraph?: () => void;
  /** Add to prompt (GH-707): the row, or every selected row when the row is in a selection of 2 or more. */
  onMention?: (entries: { path: string; isDir: boolean }[]) => void;
  /** Refresh (the header's reload). */
  onReload?: () => void;
  /** A file or folder was renamed: open tabs below `from` follow to `to`. */
  onMoved?: (from: string, to: string) => void;
  /** A file or folder was deleted: its clean tabs close. */
  onDeleted?: (path: string) => void;
  /** Any create, rename, delete or duplicate succeeded (the git marks are read again). */
  onChanged?: () => void;
  /** Open files with unsaved edits at or below `path` (the Delete dialog says so). */
  dirtyUnder?: (path: string) => number;
  handleRef?: RefObject<FileTreeHandle | undefined>;
  /** Told whether the filter field has a query (the tree then shows results). */
  onFilter?: (active: boolean) => void;
}) {
  "use memo"; // opt-in compile (react-compiler.ts); the Files panel keys this tree by the language
  const tr = useT();
  const [model, setModel] = useState<{ dirs: Record<string, DirState>; expanded: ReadonlySet<string> }>({ dirs: {}, expanded: new Set() });
  const modelRef = useRef(model);
  // Layout effect, not a write in render (the React Compiler skips a component that writes a ref while rendering): runs before any effect of the same commit.
  useLayoutEffect(() => {
    modelRef.current = model;
  });
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; paths: string[] }>();
  const [focused, setFocused] = useState<string>();
  /** GH-707: the rows picked with Ctrl/Cmd+click and Shift+click (mouse only), and the row a Shift range starts from. */
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string>(undefined);
  const [marks, setMarks] = useState<ReturnType<typeof gitMarks>>();
  const [, tick] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const filterBox = useRef<HTMLDivElement>(null);
  const pending = useRef<{ path: string; focus: boolean }>(undefined);
  const buffer = useRef({ text: "", timer: 0 });
  const q = query.trim();
  // The context menu: one for the whole tree, its target is the row under the right click or long press (captured before Base UI opens the menu).
  const [menuTarget, setMenuTarget] = useState<TreeTarget>({ kind: "root" });
  const pendingTarget = useRef<string>(undefined);
  const keyOpenedAt = useRef(-Infinity);
  /** The chosen command moved focus (editor, prompt): the menu does not return it to the row. */
  const movedFocus = useRef(false);
  const [editing, setEditing] = useState<Editing>();
  /** The name field's message (invalid name) and the daemon's refusal of the last commit. */
  const [nameMsg, setNameMsg] = useState<string>();
  const [nameError, setNameError] = useState<string>();
  /** A failed delete or duplicate. */
  // GH-757: one line, or a heading with one line per failed row.
  const [opErr, setOpErr] = useState<{ text: string; list: string[] }>();
  const setOpError = (text: string | undefined) => setOpErr(text === undefined ? undefined : { text, list: [] });
  /** The path a request is working on (dimmed row). */
  const [busyPath, setBusyPath] = useState<string>();
  const opBusy = useRef(false);
  const [del, setDel] = useState<DeleteAsk>();
  const delPath = useRef<string>(undefined);
  const delConfirmed = useRef(false);
  const windows = isWinPath(cwd);
  /** GH-612: open in an app; a side's files are not on this machine. */
  const openExt = useOpenExternal();
  const external = canOpenSide(side) ? openExt : undefined;
  // Copy, cut, paste, drag and drop (GH-555).
  const [clip, setClip] = useState(treeClipboard.get());
  const [clash, setClash] = useState<ClashAsk>();
  const [progress, setProgress] = useState<{ p: Progress; cancel: boolean }>();
  const [note, setNote] = useState<string>();
  const [dropDir, setDropDir] = useState<string>();
  const [dropAsk, setDropAsk] = useState<{ items: Item[]; first: Item; count: number; op: "copy" | "cut"; dir: string }>();
  const abort = useRef<AbortController>(undefined);
  useEffect(() => treeClipboard.subscribe(() => setClip(treeClipboard.get())), []);
  async function list(dir: string) {
    setModel((m) => ({ ...m, dirs: { ...m.dirs, [dir]: Array.isArray(m.dirs[dir]) ? m.dirs[dir]! : "loading" } }));
    // The sort is inside the settled promise: a reply that cannot be read becomes the folder's error row, as before GH-1131.
    const got = await settle(client.request<FsListResult>({ type: "fs.list", path: dir }).then((r) => sortEntries(r.entries)));
    const next: DirState = got.ok ? got.result : { error: got.err.message };
    setModel((m) => ({ ...m, dirs: { ...m.dirs, [dir]: next } }));
  }

  useEffect(
    () =>
      treeClipboard.onChanged((s, dir) => {
        if (s === side && Array.isArray(modelRef.current.dirs[dir])) void list(dir);
      }),
    [side],
  );

  const expand = (dir: string) => {
    setModel((m) => ({ ...m, expanded: new Set(m.expanded).add(dir) }));
    if (!Array.isArray(modelRef.current.dirs[dir])) void list(dir);
  };
  const collapse = (dir: string) =>
    setModel((m) => {
      const expanded = new Set(m.expanded);
      expanded.delete(dir);
      return { ...m, expanded };
    });

  // The root on mount; every listed folder again after a reload.
  useEffect(() => {
    void list(cwd);
    for (const d of modelRef.current.expanded) void list(d);
  }, [cwd, reloadKey]);

  useEffect(() => onFilter?.(!!q), [!!q]);
  useEffect(() => {
    if (!q) return;
    let live = true;
    const timer = setTimeout(
      () =>
        client
          .request<FsSearchResult>({ type: "fs.search", cwd, query: q })
          .then((r) => live && setFound({ query: q, paths: r.paths }))
          .catch(() => live && setFound({ query: q, paths: [] })),
      150,
    );
    return () => ((live = false), clearTimeout(timer));
  }, [q, cwd]);

  // Repository folders of the listed repositories, and the key of what is read (a re-asked identical list does not read again).
  const repoList = repos?.list ?? undefined;
  const folders = useMemo(() => (repoList ? repoFolders(repoList, cwd) : new Map<string, GitRepo>()), [repoList, cwd]);
  const listKey = repoList?.map((r) => `${r.path}\0${r.rel}\0${r.outsideRoots ? 1 : 0}`).join("\n");
  const reads = useRef(new Map<string, RepoRead>());
  const [limiter] = useState(() => createLimiter(4));

  // Git marks: read while the tree is on screen in a git work tree; a failed read or a plain directory shows none. One `git.diff` per
  // readable listed repository (at most 4 in flight over all runs); each reply draws at once, the previous marks of a repository stay until its reply.
  useEffect(() => {
    if (!visible || gitStamp === undefined) return void ((reads.current = new Map()), setMarks(undefined));
    let live = true;
    let frame = 0;
    const timer = setTimeout(() => {
      if (!repoList) {
        reads.current = new Map();
        return void client
          .request<GitDiffResult>({ type: "git.diff", cwd, base: "head" })
          .then((r) => live && setMarks(r.diff ? gitMarks(gitRows(r.diff, cwd), cwd) : undefined))
          .catch(() => live && setMarks(undefined));
      }
      const targets = repoList.filter((r) => !r.outsideRoots);
      const tops = repoList.map((r) => repoDir(cwd, r.rel));
      const next = new Map<string, RepoRead>();
      for (const r of targets) {
        const prev = reads.current.get(r.path);
        if (prev) next.set(r.path, prev);
      }
      reads.current = next;
      if (!targets.length) return void setMarks(undefined);
      const limit = limiter;
      // Replies of one frame merge once.
      const draw = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (live) setMarks(repoMarks([...next.values()], tops, cwd));
        });
      };
      for (const r of targets)
        void limit(
          () => live,
          async () => {
            const dir = repoDir(cwd, r.rel);
            const rows = await client
              .request<GitDiffResult>({ type: "git.diff", cwd: r.path, base: "head", exact: true })
              .then((res) => (res.diff ? gitRows(res.diff, dir) : []))
              .catch(() => []);
            if (!live) return;
            next.set(r.path, { dir, rows });
            draw();
          },
        );
    }, 300);
    return () => ((live = false), clearTimeout(timer), cancelAnimationFrame(frame));
  }, [visible, gitStamp, cwd, reloadKey, gitNudge, listKey]);

  const rows: Row[] = q ? (found?.query === q ? searchRows(found.paths.map((p) => joinPath(cwd, p)), cwd) : []) : visibleRows(model, cwd, editing);
  // GH-722: a filter that finds nothing counts once per query.
  const missed = q && found?.query === q && found.paths.length === 0 ? found.query : undefined;
  useEffect(() => {
    if (missed !== undefined) offer("findInFiles", { n: count("filterMiss") }, onFindInFiles);
  }, [missed]);
  const entries = rows.flatMap((r, i) => (r.kind === "entry" ? [{ r, i }] : []));
  const rowAt = (path: string) => rows.findIndex((r) => r.kind === "entry" && r.entry.path === path);
  const visibleEntries = entries.map(({ r }) => ({ path: r.entry.path, isDir: r.entry.isDir }));
  // A path that is no longer listed (collapsed, deleted, filtered) leaves the selection.
  const pickedKey = visibleEntries.map((e) => e.path).join("\0");
  useEffect(() => {
    if (picked.size === 0) return;
    const shown = new Set(visibleEntries.map((e) => e.path));
    const next = [...picked].filter((p) => shown.has(p));
    if (next.length !== picked.size) setPicked(new Set(next));
  }, [pickedKey]);
  const tabPath = [focused, activePath].find((p) => p !== undefined && rowAt(p) >= 0) ?? entries[0]?.r.entry.path;

  // Scroll and focus a revealed or moved-to row once it renders.
  useEffect(() => {
    const p = pending.current;
    const el = p && rowEl(root.current, p.path);
    if (!p || !el) return;
    pending.current = undefined;
    // The sticky filter box covers the top of the scroller: keep the row below it.
    const box = filterBox.current;
    el.style.scrollMarginTop = box ? `${box.getBoundingClientRect().bottom - box.parentElement!.getBoundingClientRect().top}px` : "0px"; // includes the scroller's padding above the box
    el.scrollIntoView?.({ block: "nearest" });
    if (p.focus) el.focus();
  });

  const goTo = (path: string, focus: boolean) => {
    pending.current = { path, focus };
    if (focus) setFocused(path);
    tick((n) => n + 1);
  };

  async function reveal(path: string, focus: boolean, expandSelf = false) {
    setQuery("");
    for (const dir of ancestors(expandSelf ? joinPath(path, "x") : path, cwd)) {
      setModel((m) => ({ ...m, expanded: new Set(m.expanded).add(dir) }));
      if (!Array.isArray(modelRef.current.dirs[dir])) await list(dir);
    }
    goTo(path, focus);
  }
  useImperativeHandle(handleRef, () => ({ reveal, collapseAll: () => setModel((m) => ({ ...m, expanded: new Set() })), refreshDir: list }));

  // Follow the active tab (VS Code's explorer.autoReveal): expand to its file without taking focus.
  useEffect(() => {
    if (activePath && !q) void reveal(activePath, false);
  }, [activePath, cwd]);

  /** A write request: the entry's name for the error text; nothing else runs while one is in flight. */
  async function write<T>(msg: Parameters<Client["request"]>[0], name: string, dir: string): Promise<{ ok: true; result: T } | { ok: false; text: string }> {
    opBusy.current = true;
    const r = await settle(client.request<T>(msg));
    opBusy.current = false;
    if (r.ok) return r;
    if (r.err.code === "not_found") void list(dir);
    return { ok: false, text: opErrorText(r.err.code ?? "", r.err.message, name) };
  }

  /** The names already used in `dir` (a rename's own name excepted); case-insensitive on Windows. */
  const taken = (dir: string, own?: string) => (name: string) => {
    const l = modelRef.current.dirs[dir];
    const k = (n: string) => (windows ? n.toLowerCase() : n);
    return Array.isArray(l) && l.some((e) => e.name !== own && k(e.name) === k(name));
  };

  async function startNew(dir: string, isDir: boolean) {
    setOpError(undefined);
    setNameError(undefined);
    await reveal(dir, false, true);
    setEditing({ kind: "new", dir, isDir });
  }
  async function startRename(path: string) {
    setOpError(undefined);
    setNameError(undefined);
    await reveal(path, false);
    setEditing({ kind: "rename", path });
  }
  /** Leaves the name field: focus goes back to `path`'s row. */
  const stopEditing = (path: string) => {
    setEditing(undefined);
    setNameError(undefined);
    goTo(path, true);
  };

  async function commitNew(e: Extract<Editing, { kind: "new" }>, name: string) {
    if (opBusy.current) return false;
    setBusyPath(e.dir);
    const path = joinPath(e.dir, name);
    const r = await write<FsPathResult>({ type: "fs.create", path, ...(e.isDir && { dir: true }) }, name, e.dir);
    setBusyPath(undefined);
    if (!r.ok) return void setNameError(r.text), false;
    setEditing(undefined);
    await list(e.dir);
    onChanged?.();
    if (e.isDir) await reveal(r.result.path, true);
    else onOpen(r.result.path, { pinned: true, focusEditor: true });
    return true;
  }
  async function commitRename(path: string, name: string) {
    if (opBusy.current) return false;
    const parent = parentOf(path);
    setBusyPath(path);
    const r = await write<FsPathResult>({ type: "fs.rename", path, name }, name, parent);
    setBusyPath(undefined);
    if (!r.ok) return void setNameError(r.text), false;
    const to = r.result.path;
    setEditing(undefined);
    setModel((m) => ({ ...m, ...movePaths(m, path, to) }));
    onMoved?.(path, to);
    await list(parent);
    onChanged?.();
    goTo(to, true);
    return true;
  }

  async function duplicate(entry: FsEntry) {
    if (opBusy.current) return;
    setOpError(undefined);
    setBusyPath(entry.path);
    const r = await write<FsPathResult>({ type: "fs.duplicate", path: entry.path }, entry.name, parentOf(entry.path));
    setBusyPath(undefined);
    if (!r.ok) return setOpError(r.text);
    await list(parentOf(entry.path));
    onChanged?.();
    await reveal(r.result.path, true);
  }

  /** Saves a file of an SSH or container Side on this computer. */
  async function download(entry: FsEntry) {
    setOpError(undefined);
    setBusyPath(entry.path);
    const r = await settle(readFileBlob((m) => client.request(m as never), side, entry.path).then((blob) => downloadBlob(entry.name, blob)));
    if (!r.ok) setOpError(opErrorText(r.err.code ?? "", r.err.message, entry.name));
    setBusyPath(undefined);
  }

  function askDelete(entry: FsEntry) {
    setOpError(undefined);
    delPath.current = entry.path;
    delConfirmed.current = false;
    setDel({ entry, dirty: dirtyUnder?.(entry.path) ?? 0, counting: entry.isDir });
    if (!entry.isDir) return;
    client.request<FsDeleteResult>({ type: "fs.delete", path: entry.path, dryRun: true }).then(
      (count) => setDel((d) => (d?.entry.path === entry.path ? { ...d, counting: false, count } : d)),
      (e: Error) => setDel((d) => (d?.entry.path === entry.path ? { ...d, counting: false, countError: e.message } : d)),
    );
  }
  async function confirmDelete() {
    const d = del;
    if (!d || opBusy.current) return;
    delConfirmed.current = true;
    setDel(undefined);
    const { entry } = d;
    const parent = parentOf(entry.path);
    // Focus goes to the next row after the deleted one (and what is inside it), else the previous one, else the parent folder.
    const list0 = rows.flatMap((r) => (r.kind === "entry" ? [r.entry.path] : []));
    const at = list0.indexOf(entry.path);
    const inside = (p: string) => pathKey(p) === pathKey(entry.path) || pathKey(p).startsWith(pathKey(entry.path) + (windows ? "\\" : "/"));
    const next = list0.slice(at + 1).find((p) => !inside(p)) ?? list0.slice(0, at).reverse().find((p) => !inside(p)) ?? (list0.includes(parent) ? parent : undefined);
    setBusyPath(entry.path);
    const r = await write<FsDeleteResult>({ type: "fs.delete", path: entry.path }, entry.name, parent);
    setBusyPath(undefined);
    if (!r.ok) return setOpError(r.text);
    setModel((m) => ({ ...m, ...dropPaths(m, entry.path) }));
    // A filter result list still holds the row.
    setFound((f) => f && { ...f, paths: f.paths.filter((p) => !inside(joinPath(cwd, p))) });
    onDeleted?.(entry.path);
    await list(parent);
    onChanged?.();
    if (next) goTo(next, true);
  }

  /** Runs a paste or drop into `dir`: the plan, the clash questions, the progress line, then the tree and the open tabs follow. `warn`: shown after a clean run. */
  async function transfer(items: Item[], op: "copy" | "cut", dir: string, warn?: string) {
    if (opBusy.current) return;
    setOpError(undefined);
    setNote(undefined);
    const plan = planPaste(items, { side, dir }, op);
    const rowLines: string[] = [];
    const batchLines: string[] = [];
    for (const f of plan.refused) {
      if (f.code === "into_itself") rowLines.push(tr("files.paste.intoItself", { name: f.name }));
      else if (f.code === "too_large") batchLines.push(tr("files.paste.tooLarge"));
      else batchLines.push(opErrorText(f.code, "", f.name));
    }
    const total = plan.items.length + plan.refused.filter((f) => f.name).length;
    /** One line as before; a heading and a list when several rows are involved. */
    const report = () => {
      const all = [...rowLines, ...batchLines];
      if (!all.length) return false;
      // No failed row: the whole-batch error (or the one refusal of a single row) is the line, without a heading.
      if (!rowLines.length || (all.length === 1 && total < 2)) setOpError(all.join(" "));
      else setOpErr({ text: tr(op === "cut" ? "files.paste.someFailedMove" : "files.paste.someFailedCopy", { count: rowLines.length, total }), list: all });
      return true;
    };
    if (!plan.items.length) return void (!report() && warn && setOpError(warn));
    opBusy.current = true;
    const ac = (abort.current = new AbortController());
    setBusyPath(dir);
    setProgress({ p: { files: 0, totalFiles: 0, bytes: 0, totalBytes: 0 }, cancel: false });
    const timer = setTimeout(() => setProgress((s) => s && { ...s, cancel: true }), 300);
    const run = async () => {
      const names = (await client.request<FsListResult>({ type: "fs.list", path: dir, side } as never)).entries.map((e) => e.name);
      return runTransfer({
        send: (m) => client.request(m as never),
        items: plan.items,
        target: { side, dir, names },
        op,
        signal: ac.signal,
        onProgress: (p) => setProgress((s) => s && { ...s, p }),
        resolve: (name, remaining) =>
          new Promise((res) =>
            setClash({ name, folder: dir === cwd ? tr("files.tree.theProject") : relPath(dir, cwd), remaining, answer: (choice, all) => (setClash(undefined), res({ choice, all })) }),
          ),
      });
    };
    const ran = await settle<TransferResult>(run());
    const r: TransferResult = ran.ok ? ran.result : { done: [], moved: [], skipped: [], linksSkipped: 0, kept: [], failed: [], error: { code: ran.err.code ?? "", message: ran.err.message, name: "" } };
    clearTimeout(timer);
    abort.current = undefined;
    opBusy.current = false;
    setProgress(undefined);
    setBusyPath(undefined);
    for (const f of r.failed) {
      const reason = opErrorText(f.code, f.message, f.name);
      rowLines.push(reason.includes(f.name) ? reason : tr("files.paste.rowError", { name: f.name, reason }));
    }
    if (r.error) batchLines.push(opErrorText(r.error.code, r.error.message, r.error.name));
    const reported = report();
    if (r.cancelled && !r.error) setNote(tr("files.paste.cancelled"));
    else if (r.linksSkipped && !r.error) setNote(tr("files.paste.linksSkipped", { count: r.linksSkipped }) + (r.kept.length ? ` ${tr("files.paste.sourceKept")}` : ""));
    else if (warn && !reported) setOpError(warn);
    if (!r.done.length) return;
    if (op === "cut") {
      for (const m of r.moved) {
        const from = items.find((i) => i.kind === "daemon" && i.path === m.from);
        const src = from?.kind === "daemon" ? from.side : side;
        if (src === side) {
          setModel((s) => ({ ...s, ...movePaths(s, m.from, m.to) }));
          onMoved?.(m.from, m.to);
        } else {
          setModel((s) => ({ ...s, ...dropPaths(s, m.from) }));
          onDeleted?.(m.from);
        }
        await list(parentOf(m.from));
        treeClipboard.notifyChanged(src, parentOf(m.from));
      }
      treeClipboard.clear();
    }
    await list(dir);
    treeClipboard.notifyChanged(side, dir);
    onChanged?.();
    await reveal(r.done[0]!, true);
  }
  /** OS files of a paste (no folders: the clipboard does not carry their content) or a drop. */
  async function transferOs(raw: ReturnType<typeof rawItems>, folders: boolean, dir: string) {
    const { items, osFolders } = await browserItems(raw, folders);
    const warn = osFolders ? tr("files.paste.osFolder") : undefined;
    if (items.length) await transfer(items, "copy", dir, warn);
    else if (warn) setOpError(warn);
  }
  const clipItem = (c: NonNullable<typeof clip>): Item => ({ kind: "daemon", name: c.name, isDir: c.isDir, side: c.side, path: c.path });
  function setClipboard(op: "copy" | "cut", entry: FsEntry) {
    treeClipboard.set({ op, path: entry.path, name: entry.name, isDir: entry.isDir, side });
    // Also as text: a later paste that carries files then means the user copied files in the OS after this.
    copyText(entry.path);
  }
  /** The folder a paste or drop at `target` goes into: a folder row itself, a file row's folder, else the project. */
  const dirAt = (target: EventTarget) => {
    const path = (target as HTMLElement).closest<HTMLElement>("[role=treeitem]")?.dataset.path;
    const r = path === undefined ? undefined : rows.find((x) => x.kind === "entry" && x.entry.path === path);
    return r?.kind === "entry" ? (r.entry.isDir ? r.entry.path : parentOf(r.entry.path)) : cwd;
  };
  function onPasteEvent(e: ClipboardEvent) {
    if ((e.target as HTMLElement).closest("input, textarea")) return;
    const dir = dirAt(e.target);
    const dt = e.clipboardData;
    if (dt.files.length > 0 || Array.from(dt.items ?? []).some((i) => i.kind === "file")) {
      e.preventDefault();
      return void transferOs(rawItems(dt), false, dir);
    }
    const c = treeClipboard.get();
    if (!c) return;
    e.preventDefault();
    void transfer([clipItem(c)], c.op, dir);
  }
  const accepts = (e: DragEvent) => e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes(DRAG_TYPE);
  function onDragOverEvent(e: DragEvent) {
    if (!accepts(e)) return;
    e.preventDefault();
    const files = e.dataTransfer.types.includes("Files");
    e.dataTransfer.dropEffect = files || e.altKey ? "copy" : "move";
    const dir = dirAt(e.target);
    setDropDir(dir === cwd ? undefined : dir);
  }
  function onDropEvent(e: DragEvent) {
    if (!accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setDropDir(undefined);
    const dir = dirAt(e.target);
    const dt = e.dataTransfer;
    if (dt.types.includes("Files")) return void transferOs(rawItems(dt), true, dir);
    const rows = readTreeDrag(dt);
    if (!rows) return;
    const items: Item[] = rows.map((d) => ({ kind: "daemon", name: d.name, isDir: d.isDir, side: d.side, path: d.path }));
    // One tree, one side: every carried row on this side and no Alt/Option means move.
    const op = rows.every((d) => d.side === side) && !e.altKey ? "cut" : "copy";
    // Nothing to ask when everything is refused or does nothing; the transfer says why.
    const plan = planPaste(items, { side, dir }, op);
    if (!plan.items.length) return void transfer(items, op, dir);
    setDropAsk({ items, first: plan.items[0]!, count: plan.items.length, op, dir });
  }

  const targetOf = (path: string | undefined): TreeTarget => {
    const r = path === undefined ? undefined : rows.find((x) => x.kind === "entry" && x.entry.path === path);
    if (!r || r.kind !== "entry") return { kind: "root" };
    const repo = r.entry.isDir && repos?.list ? folders.get(pathKey(r.entry.path)) : undefined;
    return r.entry.isDir ? { kind: "dir", entry: r.entry, expanded: !!r.expanded, ...(repo && !repo.outsideRoots && { repo }) } : { kind: "file", entry: r.entry, changed: !!marks?.files.get(pathKey(r.entry.path)) };
  };
  const captureTarget = (target: EventTarget) => {
    const path = (target as HTMLElement).closest<HTMLElement>("[role=treeitem]")?.dataset.path;
    pendingTarget.current = path;
    // Right click and long press focus the row (VS Code).
    if (path !== undefined) setFocused(path);
  };
  const choose = (rel: string) => repos && setRepoChoice(repos.projectKey, rel);
  function run(id: TreeMenuEntry["id"], t: TreeTarget) {
    const path = t.kind === "root" ? cwd : t.entry.path;
    if (isExternalId(id)) return external?.run(path, externalHow(id), cwd);
    if (MOVES_FOCUS.has(id)) movedFocus.current = true;
    const entry = t.kind === "root" ? undefined : t.entry;
    switch (id) {
      case "cut":
      case "copy":
        return entry && setClipboard(id, entry);
      case "paste": {
        const c = treeClipboard.get();
        return c && void transfer([clipItem(c)], c.op, t.kind === "root" ? cwd : t.kind === "dir" ? t.entry.path : parentOf(t.entry.path));
      }
      case "rename":
        return void startRename(path);
      case "duplicate":
        return entry && void duplicate(entry);
      case "download":
        return entry && void download(entry);
      case "delete":
        return entry && askDelete(entry);
      case "newFile":
        return void startNew(path, false);
      case "newFolder":
        return void startNew(path, true);
      case "open":
        return onOpen(path, { pinned: true, focusEditor: true });
      case "openTab":
        return (onOpenTab?.(path), tipMiddleClick());
      case "viewer":
        return onViewer?.(path);
      case "changes": {
        // The file's own repository is the one Changes lists.
        const own = repos?.list ? repoOfPath(path, repos.list, cwd) : undefined;
        if (own) choose(own.rel);
        return onShowChanges?.(path);
      }
      case "repoChanges":
        if (t.kind !== "dir" || !t.repo) return;
        choose(t.repo.rel);
        return onShowChanges?.(path);
      case "repoGraph":
        if (t.kind !== "dir" || !t.repo) return;
        choose(t.repo.rel);
        return onShowGraph?.();
      case "mention":
        return entry && onMention?.(dragEntries(entry.path, picked, visibleEntries));
      case "copyPath":
        onCopy?.(path, "path");
        return void tipOpenInFileManager(!!external, () => reopenMenu(rowEl(root.current, path), '[data-testid$="ext-menu-reveal"]'));
      case "copyRel":
        return onCopy?.(relPath(path, cwd), "relative path");
      case "collapse":
        return collapse(path);
      case "refresh":
        return onReload?.();
    }
  }
  const toggle = (e: FsEntry) => (modelRef.current.expanded.has(e.path) ? collapse(e.path) : expand(e.path));
  const rowOf = (target: EventTarget) => {
    const path = (target as HTMLElement).closest<HTMLElement>("[role=treeitem]")?.dataset.path;
    return path === undefined ? -1 : rowAt(path);
  };

  /** Ctrl/Cmd+click toggles, Shift+click picks the visible range from the anchor; true: the click was a selection click. Ctrl+click on macOS is the context menu. */
  function selectClick(e: Pick<globalThis.MouseEvent, "ctrlKey" | "metaKey" | "shiftKey" | "altKey">, path: string) {
    const mod = MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (mod && !e.shiftKey && !e.altKey) {
      setPicked((p) => {
        const n = new Set(p);
        if (!n.delete(path)) n.add(path);
        return n;
      });
      anchor.current = path;
      return true;
    }
    if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const paths = visibleEntries.map((x) => x.path);
      const [a, b] = [paths.indexOf(anchor.current ?? ""), paths.indexOf(path)];
      const from = a < 0 ? b : a;
      setPicked(new Set(paths.slice(Math.min(from, b), Math.max(from, b) + 1)));
      if (a < 0) anchor.current = path;
      return true;
    }
    if (picked.size) setPicked(new Set());
    anchor.current = path;
    return false;
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape" && picked.size && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) return (e.stopPropagation(), e.preventDefault(), setPicked(new Set()));
    const i = rowOf(e.target);
    const row = rows[i];
    if (!row || row.kind !== "entry") return;
    const el = (e.target as HTMLElement).closest<HTMLElement>("[role=treeitem]");
    if (el && openContextMenuFromKey(e as KeyboardEvent<HTMLElement>, el)) return void (keyOpenedAt.current = performance.now());
    const plain = !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
    if (plain && e.key === "F2") return (e.preventDefault(), void startRename(row.entry.path));
    if ((plain && e.key === "Delete") || (MAC && e.key === "Backspace" && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey)) return (e.preventDefault(), askDelete(row.entry));
    const mod = MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (mod && !e.shiftKey && !e.altKey && (e.key === "c" || e.key === "x")) return (e.preventDefault(), setClipboard(e.key === "x" ? "cut" : "copy", row.entry));
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return row.entry.isDir ? toggle(row.entry) : onOpen(row.entry.path, e.key === "Enter" ? { focusEditor: true } : {});
    }
    if (e.key.length === 1) {
      window.clearTimeout(buffer.current.timer);
      buffer.current.text += e.key;
      buffer.current.timer = window.setTimeout(() => (buffer.current.text = ""), 500);
      const j = typeAhead(rows, i, buffer.current.text);
      const hit = rows[j];
      if (hit?.kind === "entry") goTo(hit.entry.path, true);
      return e.preventDefault();
    }
    const move = moveFocus(rows, i, e.key);
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    if (move.expand) expand(move.expand);
    if (move.collapse) collapse(move.collapse);
    const target = move.index === undefined ? undefined : rows[move.index];
    if (target?.kind === "entry") goTo(target.entry.path, true);
  }

  const clear = () => (setQuery(""), setFound(undefined));
  const coarse = "max-md:h-11 pointer-coarse:h-11";
  return (
    <>
      <div ref={filterBox} className="sticky top-0 z-10 border-b bg-card px-2 py-1">
        <input
          type="search"
          value={query}
          placeholder={tr("files.filter")}
          aria-label={tr("files.filter")}
          aria-controls="file-tree-rows"
          data-testid="tree-filter"
          className={`h-7 w-full rounded-md border bg-background px-2 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring md:text-xs ${coarse}`}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) return (e.stopPropagation(), clear());
            if (e.key === "ArrowDown" && entries[0]) (e.preventDefault(), goTo(entries[0].r.entry.path, true));
          }}
        />
      </div>
      {opErr && (
        <div role="alert" className="flex items-start gap-1 px-2 py-1 text-destructive" data-testid="tree-op-error">
          <div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
            {opErr.text}
            {opErr.list.length > 0 && (
              <ul className="list-disc pl-4">
                {opErr.list.map((l, i) => (
                  <li key={i} className="[overflow-wrap:anywhere]">
                    {l}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            aria-label={tr("files.dismiss")}
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring max-md:size-11"
            onClick={() => setOpError(undefined)}
          >
            <XIcon className="size-3.5" aria-hidden />
          </button>
        </div>
      )}
      {progress && (
        <div role="status" className="flex items-center gap-2 px-2 py-1 text-muted-foreground" data-testid="tree-paste-progress">
          <span className="min-w-0 flex-1 truncate">{tr("files.paste.progress", { files: progress.p.files, totalFiles: progress.p.totalFiles, bytes: mb(progress.p.bytes), totalBytes: mb(progress.p.totalBytes) })}</span>
          {progress.cancel && (
            <button type="button" className="shrink-0 cursor-pointer rounded-sm px-2 py-0.5 text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" onClick={() => abort.current?.abort()} data-testid="tree-paste-cancel">
              {tr("files.paste.cancel")}
            </button>
          )}
        </div>
      )}
      {note && (
        <div role="status" className="px-2 py-1 text-muted-foreground" data-testid="tree-paste-note">
          {note}
        </div>
      )}
      <ContextMenu.Root onOpenChange={(open) => open && ((movedFocus.current = false), setMenuTarget(targetOf(pendingTarget.current)))}>
      <ContextMenu.Trigger
        render={<div className="flex flex-1 flex-col" onPaste={onPasteEvent} onDragOver={onDragOverEvent} onDrop={onDropEvent} onDragLeave={(e) => !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) && setDropDir(undefined)} />}
        onContextMenuCapture={(e) => captureTarget(e.target)}
        onTouchStartCapture={(e) => captureTarget(e.target)}
        onContextMenu={(e) => swallowKeyFollowup(e, keyOpenedAt)}
      >
      <div role="tree" id="file-tree-rows" aria-multiselectable="true" aria-label={tr("files.title")} ref={root} onKeyDown={onKeyDown}>
        {rows.map((r, i) => {
          const pad = { paddingLeft: `${8 + r.depth * 12}px` };
          if (r.kind === "status")
            return (
              <div key={`s${i}`} role="none" className={r.error ? "px-2 text-destructive" : "px-2 text-muted-foreground"} style={pad}>
                {r.text}
              </div>
            );
          if (r.kind === "input") {
            const e = r.editing;
            const where = e.dir === cwd ? tr("files.tree.theProject") : relPath(e.dir, cwd);
            return (
              <Fragment key="new-input">
                <div role="none" className={`flex h-7 w-full items-center gap-1 pr-2 ${coarse}`} style={{ paddingLeft: `${8 + r.depth * 12}px` }}>
                  <span className="size-3.5 shrink-0" />
                  {e.isDir ? <FolderIcon className="size-4 shrink-0 text-faint" aria-hidden /> : <FileIcon path="untitled" className="size-4 shrink-0" />}
                  <NameInput
                    initial=""
                    select={[0, 0]}
                    label={tr(e.isDir ? "files.tree.newFolderName" : "files.tree.newFileName", { where })}
                    windows={windows}
                    taken={taken(e.dir)}
                    error={nameError}
                    busy={busyPath === e.dir}
                    describedBy="tree-name-msg"
                    onCommit={(name) => commitNew(e, name)}
                    onCancel={() => stopEditing(e.dir)}
                    onMessage={setNameMsg}
                    onType={() => setNameError(undefined)}
                  />
                </div>
                {nameMsg && <NameMessage text={nameMsg} depth={r.depth} />}
              </Fragment>
            );
          }
          const { entry } = r;
          const mark = marks?.files.get(pathKey(entry.path));
          // A moved submodule's letter replaces the folder's dot.
          const dirMark = entry.isDir && !mark ? marks?.dirs.get(pathKey(entry.path)) : undefined;
          const repo = entry.isDir ? folders.get(pathKey(entry.path)) : undefined;
          const repoText = repo && repoIconText(repo, entry.name);
          const inPick = picked.has(entry.path);
          const selected = entry.path === activePath || inPick;
          const marked = selected || entry.path === focused; // focus state outlives pointer hover and blur
          return (
            <Fragment key={entry.path}>
            <div
              role="treeitem"
              tabIndex={entry.path === tabPath ? 0 : -1}
              aria-level={r.depth + 1}
              aria-setsize={r.setsize}
              aria-posinset={r.posinset}
              aria-expanded={entry.isDir ? !!r.expanded : undefined}
              aria-selected={selected}
              data-testid="tree-entry"
              data-path={entry.path}
              data-dir={entry.isDir ? "" : undefined}
              aria-busy={busyPath === entry.path || undefined}
              draggable={!r.renaming}
              onDragStart={(e) => {
                // GH-707: the entries for a prompt box; GH-757: the same rows with name and side, for a move/copy drop inside the tree.
                const carried = dragEntries(entry.path, picked, visibleEntries);
                e.dataTransfer.setData(ENTRIES_DRAG_TYPE, JSON.stringify(carried));
                e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(carried.map((c) => ({ path: c.path, name: c.path === entry.path ? entry.name : baseName(c.path), isDir: c.isDir, side }))));
                e.dataTransfer.setData("text/plain", carried.map((c) => c.path).join("\n"));
                e.dataTransfer.effectAllowed = "copyMove";
              }}
              onDragEnd={() => setDropDir(undefined)}
              className={`flex h-7 w-full cursor-pointer items-center gap-1 pr-2 text-left outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${coarse} ${marked ? "bg-secondary text-foreground" : "hover:bg-muted"} ${busyPath === entry.path || (clip?.op === "cut" && clip.side === side && clip.path === entry.path) ? "opacity-60" : ""} ${dropDir === entry.path ? "ring-2 ring-inset ring-ring" : ""}`}
              style={pad}
              onFocus={() => setFocused(entry.path)}
              onClick={(e) => !selectClick(e, entry.path) && (entry.isDir ? toggle(entry) : onOpen(entry.path, {}))}
              onDoubleClick={() => !entry.isDir && onOpen(entry.path, { pinned: true })}
              onMouseDown={(e) => e.button === 1 && !entry.isDir && onOpenTab && e.preventDefault()}
              onAuxClick={(e) => e.button === 1 && !entry.isDir && onOpenTab && (e.preventDefault(), onOpenTab(entry.path))}
                          >
              {entry.isDir ? (
                <ChevronRightIcon className={`size-3.5 shrink-0 text-faint transition-transform motion-reduce:transition-none ${r.expanded ? "rotate-90" : ""}`} aria-hidden />
              ) : (
                <span className="size-3.5 shrink-0" />
              )}
              {entry.isDir ? (
                r.expanded ? <FolderOpenIcon className="size-4 shrink-0 text-faint" aria-hidden /> : <FolderIcon className="size-4 shrink-0 text-faint" aria-hidden />
              ) : (
                <FileIcon path={entry.path} className="size-4 shrink-0" />
              )}
              {r.renaming ? (
                <NameInput
                  initial={entry.name}
                  select={nameSelection(entry.name, entry.isDir)}
                  label={tr("files.tree.rename", { name: entry.name })}
                  windows={windows}
                  taken={taken(r.parent, entry.name)}
                  error={nameError}
                  busy={busyPath === entry.path}
                  describedBy="tree-name-msg"
                  onCommit={(name) => commitRename(entry.path, name)}
                  onCancel={() => stopEditing(entry.path)}
                  onMessage={setNameMsg}
                  onType={() => setNameError(undefined)}
                />
              ) : (
                <span className="truncate">{entry.name}</span>
              )}
              {repo && repoText && (
                <span role="img" aria-label={repoText.label} title={repoText.title} data-testid="tree-repo-icon" data-kind={repo.kind} className="shrink-0">
                  <RepoIcon kind={repo.kind} className="size-3.5 text-faint" />
                </span>
              )}
              {mark && (
                <>
                  <span className={`ml-auto w-4 shrink-0 text-center font-semibold text-[11px] ${MARK_STYLE[mark].text}`} data-testid="git-mark" aria-hidden>
                    {mark}
                  </span>
                  <span className="sr-only">, {MARK_STYLE[mark].label()}</span>
                </>
              )}
              {dirMark && (
                <>
                  <span className={`ml-auto size-1.5 shrink-0 rounded-full bg-current ${DIR_STYLE[dirMark]}`} data-testid="git-mark" aria-hidden />
                  <span className="sr-only">, {tr("files.tree.containsChanges")}</span>
                </>
              )}
            </div>
            {r.renaming && nameMsg && <NameMessage text={nameMsg} depth={r.depth} />}
            </Fragment>
          );
        })}
      </div>
      {q && found?.query === q && found.paths.length === 0 && (
        <p className="px-2 py-1 text-muted-foreground" role="status">
          {tr("files.tree.noMatch")}
        </p>
      )}
      {q && found?.query === q && found.paths.length >= 50 && <p className="px-2 py-1 text-muted-foreground">{tr("files.tree.first50")}</p>}
      <div className="min-h-6 flex-1" data-testid="tree-empty-space" />
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="z-50">
          <ContextMenu.Popup
            className={cn(POPUP, "max-w-[calc(100vw-2rem)]")}
            data-testid="tree-menu"
            finalFocus={() => (movedFocus.current ? false : (rowEl(root.current, menuTarget.kind === "root" ? tabPath : menuTarget.entry.path) ?? true))}
          >
            {treeMenuSections(menuTarget, MAC, !!onViewer, !!onShowGraph, !!onOpenTab, !!clip, external ? externalEntries({ isDir: menuTarget.kind !== "file", editors: external.editors, local: side === LOCAL_SIDE }) : [], !canOpenSide(side)).map((section, i) => (
                <div key={i} role="none">
                  {i > 0 && <ContextMenu.Separator className="-mx-1 my-1 h-px bg-border" />}
                  {section.map((x) => (
                    <ContextMenu.Item
                      key={x.id}
                      className={cn(ITEM, x.destructive && "text-destructive")}
                      disabled={x.disabled}
                      aria-keyshortcuts={x.keys}
                      data-testid={x.testId}
                      title={x.title}
                      onClick={() => run(x.id, menuTarget)}
                    >
                      <span className="truncate">{x.label}</span>
                      {x.shortcut && (
                        <kbd className="ml-auto pl-4 font-sans text-muted-foreground text-xs" aria-hidden>
                          {x.shortcut}
                        </kbd>
                      )}
                    </ContextMenu.Item>
                  ))}
                </div>
              ))}
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
      </ContextMenu.Root>
      <PasteClashDialog ask={clash} />
      <ConfirmDialog
        open={!!dropAsk}
        title={dropAsk ? tr(`files.paste.${dropAsk.op === "cut" ? "confirmMove" : "confirmCopy"}${dropAsk.count > 1 ? "ManyTitle" : "Title"}`, { name: dropAsk.first.name, count: dropAsk.count }) : ""}
        description={
          dropAsk
            ? tr(`files.paste.${dropAsk.op === "cut" ? "confirmMove" : "confirmCopy"}${dropAsk.count > 1 ? "Many" : ""}`, {
                name: dropAsk.first.name,
                count: dropAsk.count,
                folder: dropAsk.dir === cwd ? tr("files.tree.theProject") : relPath(dropAsk.dir, cwd),
                side: dropAsk.first.kind === "daemon" && dropAsk.first.side !== side && sideLabel ? tr("files.paste.onSide", { side: sideLabel }) : "",
              })
            : ""
        }
        confirm={tr(dropAsk?.op === "cut" ? "files.paste.confirmMoveButton" : "files.paste.confirmCopyButton")}
        onConfirm={() => (dropAsk && void transfer(dropAsk.items, dropAsk.op, dropAsk.dir), setDropAsk(undefined))}
        onCancel={() => setDropAsk(undefined)}
        testId="tree-drop"
      />
      <ConfirmDialog
        open={!!del}
        title={tr("files.tree.deleteTitle", { name: del?.entry.name ?? "" })}
        description={del ? deleteText(del) : ""}
        confirm={tr("files.tree.deleteConfirm")}
        destructive
        confirmDisabled={!!del?.counting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDel(undefined)}
        testId="tree-delete"
        finalFocus={() => (delConfirmed.current ? false : (rowEl(root.current, delPath.current ?? "") ?? true))}
      />
    </>
  );
}

