<script lang="ts">
  // The Files tab's file tree (docs/spec.md "Layout", Side panel): a flat ARIA tree with file-type icons, git marks (each file marked by its own repository), a filter field and keyboard navigation.
  import { untrack } from "svelte";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import FolderIcon from "@lucide/svelte/icons/folder";
  import FolderOpenIcon from "@lucide/svelte/icons/folder-open";
  import XIcon from "@lucide/svelte/icons/x";
  import { LOCAL_SIDE, type FsDeleteResult, type FsEntry, type FsListResult, type FsPathResult, type FsSearchResult, type GitRepo } from "@claude-ui/protocol";
  import { downloadBlob } from "@web/download.ts";
  import { ancestors, dropPaths, moveFocus, movePaths, pathKey, repoFolders, repoIconText, repoOfPath, searchRows, sortEntries, typeAhead, visibleRows, type DirState, type Editing, type Row, type TreeModel } from "@web/file-tree-model.ts";
  import { downloadErrorText, nameSelection, opErrorText, treeMenuSections, type TreeCommand, type TreeMenuEntry, type TreeTarget } from "@web/file-tree-menu.ts";
  import type { Key } from "@web/i18n.ts";
  import { cn } from "@web/lib/utils";
  import { canOpenSide, externalEntries, externalHow, isExternalId } from "@web/open-external-menu.ts";
  import { baseName, isWinPath, joinPath, relPath } from "@web/paths.ts";
  import { count, offer, tipMiddleClick, tipOpenInFileManager } from "@web/recommendations.ts";
  import { reopenMenu } from "@web/rec-highlight.ts";
  import { setRepoChoice, type RepoList } from "@web/repo-choice.ts";
  import { ITEM, POPUP } from "@web/session-action.ts";
  import { swallowKeyFollowup } from "@web/context-menu-key.ts";
  import { openContextMenuFromKey } from "@web/tab-menu.ts";
  import { dragEntries, ENTRIES_DRAG_TYPE, readTreeDrag, TREE_DRAG_TYPE as DRAG_TYPE } from "@web/tree-drag.ts";
  import { treeClipboard } from "@web/tree-clipboard.ts";
  import { browserItems, planPaste, rawItems, readFileBlob, readFolderZip, runTransfer, type Item, type Send, type Progress, type TransferResult } from "@web/transfer.ts";
  import type { RequestError } from "@web/client.ts";
  import FileIcon from "@/components/app/file-icon.svelte";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
  import { OpenExternalContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import RepoIcon from "@/git/repo-selector-repo-icon.svelte";
  import PasteClashDialog from "./paste-clash-dialog.svelte";
  import NameInput from "./file-tree-name-input.svelte";
  import NameMessage from "./file-tree-name-message.svelte";
  import { treeMarks } from "./file-tree-marks.svelte.ts";
  import { copyText, deleteText, DIR_STYLE, MAC, MARK_STYLE, mb, parentOf, rowEl, settle } from "./file-tree-text.ts";
  import type { Client, ClashAsk, DeleteAsk, FileTreeHandle, OpenOptions } from "./file-tree.types.ts";

  type Props = {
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
    /** React `handleRef`; the component also exports `reveal`, `collapseAll`, `refreshDir` (use `bind:this`). */
    handleRef?: { current: FileTreeHandle | undefined };
    /** Told whether the filter field has a query (the tree then shows results). */
    onFilter?: (active: boolean) => void;
  };
  let {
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
  }: Props = $props();

  /** Commands that move focus themselves (an input, a dialog, the editor): the menu does not return it to the row. */
  const MOVES_FOCUS = new Set<TreeCommand>(["open", "openTab", "viewer", "changes", "repoChanges", "repoGraph", "mention", "rename", "duplicate", "delete", "newFile", "newFolder"]);

  let model = $state.raw<TreeModel>({ dirs: {}, expanded: new Set() });
  let query = $state("");
  let found = $state.raw<{ query: string; paths: string[] }>();
  let focused = $state<string>();
  /** GH-707: the rows picked with Ctrl/Cmd+click and Shift+click (mouse only), and the row a Shift range starts from. */
  let picked = $state.raw<ReadonlySet<string>>(new Set());
  let anchor: string | undefined;
  let root: HTMLDivElement | undefined;
  let filterBox: HTMLDivElement | undefined;
  let pending = $state.raw<{ path: string; focus: boolean }>();
  const buffer = { text: "", timer: 0 };
  const q = $derived(query.trim());
  // The context menu: one for the whole tree, its target is the row under the right click or long press (captured before the menu opens).
  let menuTarget = $state.raw<TreeTarget>({ kind: "root" });
  let pendingTarget: string | undefined;
  const keyOpenedAt = { current: -Infinity };
  /** The chosen command moved focus (editor, prompt): the menu does not return it to the row. */
  let movedFocus = false;
  let editing = $state.raw<Editing>();
  /** The name field's message (invalid name) and the daemon's refusal of the last commit. */
  let nameMsg = $state<string>();
  let nameError = $state<string>();
  /** A failed delete or duplicate. GH-757: one line, or a heading with one line per failed row. */
  let opErr = $state.raw<{ text: string; list: string[] }>();
  const setOpError = (text: string | undefined) => (opErr = text === undefined ? undefined : { text, list: [] });
  /** The path a request is working on (dimmed row). */
  let busyPath = $state<string>();
  let opBusy = false;
  let del = $state.raw<DeleteAsk>();
  let delPath: string | undefined;
  let delConfirmed = false;
  const windows = $derived(isWinPath(cwd));
  /** GH-612: open in an app; a side's files are not on this machine. */
  const openExtRef = OpenExternalContext.get();
  const openExt = $derived(openExtRef.current);
  const external = $derived(canOpenSide(side) ? openExt : undefined);
  // Copy, cut, paste, drag and drop (GH-555).
  let clip = $state.raw(treeClipboard.get());
  let clash = $state.raw<ClashAsk>();
  let progress = $state.raw<{ p: Progress; cancel: boolean }>();
  let note = $state<string>();
  let dropDir = $state<string>();
  let dropAsk = $state.raw<{ items: Item[]; first: Item; count: number; op: "copy" | "cut"; dir: string }>();
  let abort: AbortController | undefined;
  $effect(() => treeClipboard.subscribe(() => (clip = treeClipboard.get())));

  async function list(dir: string) {
    model = { ...model, dirs: { ...model.dirs, [dir]: Array.isArray(model.dirs[dir]) ? model.dirs[dir]! : "loading" } };
    // The sort is inside the settled promise: a reply that cannot be read becomes the folder's error row.
    const got = await settle(client.request<FsListResult>({ type: "fs.list", path: dir }).then((r) => sortEntries(r.entries)));
    const next: DirState = got.ok ? got.result : { error: got.err.message };
    model = { ...model, dirs: { ...model.dirs, [dir]: next } };
  }

  $effect(() =>
    treeClipboard.onChanged((s, dir) => {
      if (s === side && Array.isArray(model.dirs[dir])) void list(dir);
    }),
  );

  const expand = (dir: string) => {
    model = { ...model, expanded: new Set(model.expanded).add(dir) };
    if (!Array.isArray(model.dirs[dir])) void list(dir);
  };
  const collapse = (dir: string) => {
    const expanded = new Set(model.expanded);
    expanded.delete(dir);
    model = { ...model, expanded };
  };

  // The root on mount; every listed folder again after a reload.
  $effect(() => {
    void [cwd, reloadKey];
    untrack(() => {
      void list(cwd);
      for (const d of model.expanded) void list(d);
    });
  });

  const filterActive = $derived(!!q);
  $effect(() => onFilter?.(filterActive));
  $effect(() => {
    if (!q) return;
    const [query, dir] = [q, cwd];
    let live = true;
    const timer = setTimeout(
      () =>
        client
          .request<FsSearchResult>({ type: "fs.search", cwd: dir, query })
          .then((r) => live && (found = { query, paths: r.paths }))
          .catch(() => live && (found = { query, paths: [] })),
      150,
    );
    return () => ((live = false), clearTimeout(timer));
  });

  // Repository folders of the listed repositories.
  const repoList = $derived(repos?.list ?? undefined);
  const folders = $derived(repoList ? repoFolders(repoList, cwd) : new Map<string, GitRepo>());
  const marks = treeMarks({ client: () => client, cwd: () => cwd, visible: () => visible, gitStamp: () => gitStamp, reloadKey: () => reloadKey, gitNudge: () => gitNudge, repoList: () => repoList });

  const rows: Row[] = $derived(q ? (found?.query === q ? searchRows(found.paths.map((p) => joinPath(cwd, p)), cwd) : []) : visibleRows(model, cwd, editing));
  // GH-722: a filter that finds nothing counts once per query.
  const missed = $derived(q && found?.query === q && found.paths.length === 0 ? found.query : undefined);
  $effect(() => {
    if (missed !== undefined) untrack(() => offer("findInFiles", { n: count("filterMiss") }, onFindInFiles));
  });
  const entries = $derived(rows.flatMap((r, i) => (r.kind === "entry" ? [{ r, i }] : [])));
  const rowAt = (path: string) => rows.findIndex((r) => r.kind === "entry" && r.entry.path === path);
  const visibleEntries = $derived(entries.map(({ r }) => ({ path: r.entry.path, isDir: r.entry.isDir })));
  // A path that is no longer listed (collapsed, deleted, filtered) leaves the selection.
  const pickedKey = $derived(visibleEntries.map((e) => e.path).join("\0"));
  $effect(() => {
    void pickedKey;
    untrack(() => {
      if (picked.size === 0) return;
      const shown = new Set(visibleEntries.map((e) => e.path));
      const next = [...picked].filter((p) => shown.has(p));
      if (next.length !== picked.size) picked = new Set(next);
    });
  });
  const tabPath = $derived([focused, activePath].find((p) => p !== undefined && rowAt(p) >= 0) ?? entries[0]?.r.entry.path);

  // Scroll and focus a revealed or moved-to row once it renders.
  $effect(() => {
    const p = pending;
    void rows;
    const el = p && rowEl(root, p.path);
    if (!p || !el) return;
    pending = undefined;
    // The sticky filter box covers the top of the scroller: keep the row below it.
    const box = filterBox;
    el.style.scrollMarginTop = box ? `${box.getBoundingClientRect().bottom - box.parentElement!.getBoundingClientRect().top}px` : "0px"; // includes the scroller's padding above the box
    el.scrollIntoView?.({ block: "nearest" });
    if (p.focus) el.focus();
  });

  const goTo = (path: string, focus: boolean) => {
    pending = { path, focus };
    if (focus) focused = path;
  };

  /** Lists and expands the folders above `path` (and `path` itself with `expandSelf`), scrolls its row into view and focuses it when asked. */
  export async function reveal(path: string, focus: boolean, expandSelf = false) {
    query = "";
    for (const dir of ancestors(expandSelf ? joinPath(path, "x") : path, cwd)) {
      model = { ...model, expanded: new Set(model.expanded).add(dir) };
      if (!Array.isArray(model.dirs[dir])) await list(dir);
    }
    goTo(path, focus);
  }
  export function collapseAll() {
    model = { ...model, expanded: new Set() };
  }
  /** Lists `dir` again (for a later change of a folder's content). */
  export const refreshDir = list;
  $effect(() => {
    if (!handleRef) return;
    const handle: FileTreeHandle = { reveal, collapseAll, refreshDir };
    handleRef.current = handle;
    return () => {
      if (handleRef.current === handle) handleRef.current = undefined;
    };
  });

  // Follow the active tab (VS Code's explorer.autoReveal): expand to its file without taking focus.
  $effect(() => {
    const p = activePath;
    void cwd;
    untrack(() => {
      if (p && !q) void reveal(p, false);
    });
  });

  /** A write request: the entry's name for the error text; nothing else runs while one is in flight. */
  async function write<T>(msg: Parameters<Client["request"]>[0], name: string, dir: string): Promise<{ ok: true; result: T } | { ok: false; text: string }> {
    opBusy = true;
    const r = await settle(client.request<T>(msg));
    opBusy = false;
    if (r.ok) return r;
    if (r.err.code === "not_found") void list(dir);
    return { ok: false, text: opErrorText(r.err.code ?? "", r.err.message, name) };
  }

  /** The names already used in `dir` (a rename's own name excepted); case-insensitive on Windows. */
  const taken = (dir: string, own?: string) => (name: string) => {
    const l = model.dirs[dir];
    const k = (n: string) => (windows ? n.toLowerCase() : n);
    return Array.isArray(l) && l.some((e) => e.name !== own && k(e.name) === k(name));
  };

  async function startNew(dir: string, isDir: boolean) {
    setOpError(undefined);
    nameError = undefined;
    await reveal(dir, false, true);
    editing = { kind: "new", dir, isDir };
  }
  async function startRename(path: string) {
    setOpError(undefined);
    nameError = undefined;
    await reveal(path, false);
    editing = { kind: "rename", path };
  }
  /** Leaves the name field: focus goes back to `path`'s row. */
  const stopEditing = (path: string) => {
    editing = undefined;
    nameError = undefined;
    goTo(path, true);
  };

  async function commitNew(e: Extract<Editing, { kind: "new" }>, name: string) {
    if (opBusy) return false;
    busyPath = e.dir;
    const path = joinPath(e.dir, name);
    const r = await write<FsPathResult>({ type: "fs.create", path, ...(e.isDir && { dir: true }) }, name, e.dir);
    busyPath = undefined;
    if (!r.ok) return void (nameError = r.text), false;
    editing = undefined;
    await list(e.dir);
    onChanged?.();
    if (e.isDir) await reveal(r.result.path, true);
    else onOpen(r.result.path, { pinned: true, focusEditor: true });
    return true;
  }
  async function commitRename(path: string, name: string) {
    if (opBusy) return false;
    const parent = parentOf(path);
    busyPath = path;
    const r = await write<FsPathResult>({ type: "fs.rename", path, name }, name, parent);
    busyPath = undefined;
    if (!r.ok) return void (nameError = r.text), false;
    const to = r.result.path;
    editing = undefined;
    model = { ...model, ...movePaths(model, path, to) };
    onMoved?.(path, to);
    await list(parent);
    onChanged?.();
    goTo(to, true);
    return true;
  }

  async function duplicate(entry: FsEntry) {
    if (opBusy) return;
    setOpError(undefined);
    busyPath = entry.path;
    const r = await write<FsPathResult>({ type: "fs.duplicate", path: entry.path }, entry.name, parentOf(entry.path));
    busyPath = undefined;
    if (!r.ok) return setOpError(r.text);
    await list(parentOf(entry.path));
    onChanged?.();
    await reveal(r.result.path, true);
  }

  /** Saves a file of an SSH or container Side on this computer; a folder as `<name>.zip`. */
  async function download(entry: FsEntry) {
    setOpError(undefined);
    busyPath = entry.path;
    const send: Send = (m) => client.request(m as never);
    const r = await settle(entry.isDir ? readFolderZip(send, side, entry.path, entry.name).then((blob) => downloadBlob(`${entry.name}.zip`, blob)) : readFileBlob(send, side, entry.path).then((blob) => downloadBlob(entry.name, blob)));
    if (!r.ok) setOpError(downloadErrorText(r.err.code ?? "", r.err.message, entry.name));
    busyPath = undefined;
  }

  function askDelete(entry: FsEntry) {
    setOpError(undefined);
    delPath = entry.path;
    delConfirmed = false;
    del = { entry, dirty: dirtyUnder?.(entry.path) ?? 0, counting: entry.isDir };
    if (!entry.isDir) return;
    client.request<FsDeleteResult>({ type: "fs.delete", path: entry.path, dryRun: true }).then(
      (count) => {
        if (del?.entry.path === entry.path) del = { ...del, counting: false, count };
      },
      (e: Error) => {
        if (del?.entry.path === entry.path) del = { ...del, counting: false, countError: e.message };
      },
    );
  }
  async function confirmDelete() {
    const d = del;
    if (!d || opBusy) return;
    delConfirmed = true;
    del = undefined;
    const { entry } = d;
    const parent = parentOf(entry.path);
    // Focus goes to the next row after the deleted one (and what is inside it), else the previous one, else the parent folder.
    const list0 = rows.flatMap((r) => (r.kind === "entry" ? [r.entry.path] : []));
    const at = list0.indexOf(entry.path);
    const inside = (p: string) => pathKey(p) === pathKey(entry.path) || pathKey(p).startsWith(pathKey(entry.path) + (windows ? "\\" : "/"));
    const next = list0.slice(at + 1).find((p) => !inside(p)) ?? list0.slice(0, at).reverse().find((p) => !inside(p)) ?? (list0.includes(parent) ? parent : undefined);
    busyPath = entry.path;
    const r = await write<FsDeleteResult>({ type: "fs.delete", path: entry.path }, entry.name, parent);
    busyPath = undefined;
    if (!r.ok) return setOpError(r.text);
    model = { ...model, ...dropPaths(model, entry.path) };
    // A filter result list still holds the row.
    found = found && { ...found, paths: found.paths.filter((p) => !inside(joinPath(cwd, p))) };
    onDeleted?.(entry.path);
    await list(parent);
    onChanged?.();
    if (next) goTo(next, true);
  }

  /** Runs a paste or drop into `dir`: the plan, the clash questions, the progress line, then the tree and the open tabs follow. `warn`: shown after a clean run. */
  async function transfer(items: Item[], op: "copy" | "cut", dir: string, warn?: string) {
    if (opBusy) return;
    setOpError(undefined);
    note = undefined;
    const plan = planPaste(items, { side, dir }, op);
    const rowLines: string[] = [];
    const batchLines: string[] = [];
    for (const f of plan.refused) {
      if (f.code === "into_itself") rowLines.push(t("files.paste.intoItself", { name: f.name }));
      else if (f.code === "too_large") batchLines.push(t("files.paste.tooLarge"));
      else batchLines.push(opErrorText(f.code, "", f.name));
    }
    const total = plan.items.length + plan.refused.filter((f) => f.name).length;
    /** One line as before; a heading and a list when several rows are involved. */
    const report = () => {
      const all = [...rowLines, ...batchLines];
      if (!all.length) return false;
      // No failed row: the whole-batch error (or the one refusal of a single row) is the line, without a heading.
      if (!rowLines.length || (all.length === 1 && total < 2)) setOpError(all.join(" "));
      else opErr = { text: t(op === "cut" ? "files.paste.someFailedMove" : "files.paste.someFailedCopy", { count: rowLines.length, total }), list: all };
      return true;
    };
    if (!plan.items.length) return void (!report() && warn && setOpError(warn));
    opBusy = true;
    const ac = (abort = new AbortController());
    busyPath = dir;
    progress = { p: { files: 0, totalFiles: 0, bytes: 0, totalBytes: 0 }, cancel: false };
    const timer = setTimeout(() => (progress = progress && { ...progress, cancel: true }), 300);
    const run = async () => {
      const names = (await client.request<FsListResult>({ type: "fs.list", path: dir, side } as never)).entries.map((e) => e.name);
      return runTransfer({
        send: (m) => client.request(m as never),
        items: plan.items,
        target: { side, dir, names },
        op,
        signal: ac.signal,
        onProgress: (p) => (progress = progress && { ...progress, p }),
        resolve: (name, remaining) =>
          new Promise((res) =>
            (clash = { name, folder: dir === cwd ? t("files.tree.theProject") : relPath(dir, cwd), remaining, answer: (choice, all) => ((clash = undefined), res({ choice, all })) }),
          ),
      });
    };
    const ran = await settle<TransferResult>(run());
    const r: TransferResult = ran.ok ? ran.result : { done: [], moved: [], skipped: [], linksSkipped: 0, kept: [], failed: [], error: { code: ran.err.code ?? "", message: ran.err.message, name: "" } };
    clearTimeout(timer);
    abort = undefined;
    opBusy = false;
    progress = undefined;
    busyPath = undefined;
    for (const f of r.failed) {
      const reason = opErrorText(f.code, f.message, f.name);
      rowLines.push(reason.includes(f.name) ? reason : t("files.paste.rowError", { name: f.name, reason }));
    }
    if (r.error) batchLines.push(opErrorText(r.error.code, r.error.message, r.error.name));
    const reported = report();
    if (r.cancelled && !r.error) note = t("files.paste.cancelled");
    else if (r.linksSkipped && !r.error) note = t("files.paste.linksSkipped", { count: r.linksSkipped }) + (r.kept.length ? ` ${t("files.paste.sourceKept")}` : "");
    else if (warn && !reported) setOpError(warn);
    if (!r.done.length) return;
    if (op === "cut") {
      for (const m of r.moved) {
        const from = items.find((i) => i.kind === "daemon" && i.path === m.from);
        const src = from?.kind === "daemon" ? from.side : side;
        if (src === side) {
          model = { ...model, ...movePaths(model, m.from, m.to) };
          onMoved?.(m.from, m.to);
        } else {
          model = { ...model, ...dropPaths(model, m.from) };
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
  async function transferOs(raw: ReturnType<typeof rawItems>, withFolders: boolean, dir: string) {
    const { items, osFolders } = await browserItems(raw, withFolders);
    const warn = osFolders ? t("files.paste.osFolder") : undefined;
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
  const dirAt = (target: EventTarget | null) => {
    const path = (target as HTMLElement).closest<HTMLElement>("[role=treeitem]")?.dataset.path;
    const r = path === undefined ? undefined : rows.find((x) => x.kind === "entry" && x.entry.path === path);
    return r?.kind === "entry" ? (r.entry.isDir ? r.entry.path : parentOf(r.entry.path)) : cwd;
  };
  function onPasteEvent(e: ClipboardEvent) {
    if ((e.target as HTMLElement).closest("input, textarea")) return;
    const dir = dirAt(e.target);
    const dt = e.clipboardData!;
    if (dt.files.length > 0 || Array.from(dt.items ?? []).some((i) => i.kind === "file")) {
      e.preventDefault();
      return void transferOs(rawItems(dt), false, dir);
    }
    const c = treeClipboard.get();
    if (!c) return;
    e.preventDefault();
    void transfer([clipItem(c)], c.op, dir);
  }
  const accepts = (e: DragEvent) => !!e.dataTransfer && (e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes(DRAG_TYPE));
  function onDragOverEvent(e: DragEvent) {
    if (!accepts(e)) return;
    e.preventDefault();
    const files = e.dataTransfer!.types.includes("Files");
    e.dataTransfer!.dropEffect = files || e.altKey ? "copy" : "move";
    const dir = dirAt(e.target);
    dropDir = dir === cwd ? undefined : dir;
  }
  function onDropEvent(e: DragEvent) {
    if (!accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dropDir = undefined;
    const dir = dirAt(e.target);
    const dt = e.dataTransfer!;
    if (dt.types.includes("Files")) return void transferOs(rawItems(dt), true, dir);
    const dragged = readTreeDrag(dt);
    if (!dragged) return;
    const items: Item[] = dragged.map((d) => ({ kind: "daemon", name: d.name, isDir: d.isDir, side: d.side, path: d.path }));
    // One tree, one side: every carried row on this side and no Alt/Option means move.
    const op = dragged.every((d) => d.side === side) && !e.altKey ? "cut" : "copy";
    // Nothing to ask when everything is refused or does nothing; the transfer says why.
    const plan = planPaste(items, { side, dir }, op);
    if (!plan.items.length) return void transfer(items, op, dir);
    dropAsk = { items, first: plan.items[0]!, count: plan.items.length, op, dir };
  }

  const targetOf = (path: string | undefined): TreeTarget => {
    const r = path === undefined ? undefined : rows.find((x) => x.kind === "entry" && x.entry.path === path);
    if (!r || r.kind !== "entry") return { kind: "root" };
    const repo = r.entry.isDir && repos?.list ? folders.get(pathKey(r.entry.path)) : undefined;
    return r.entry.isDir ? { kind: "dir", entry: r.entry, expanded: !!r.expanded, ...(repo && !repo.outsideRoots && { repo }) } : { kind: "file", entry: r.entry, changed: !!marks.current?.files.get(pathKey(r.entry.path)) };
  };
  const captureTarget = (target: EventTarget | null) => {
    const path = (target as HTMLElement).closest<HTMLElement>("[role=treeitem]")?.dataset.path;
    pendingTarget = path;
    // Right click and long press focus the row (VS Code).
    if (path !== undefined) focused = path;
  };
  const choose = (rel: string) => repos && setRepoChoice(repos.projectKey, rel);
  function runCommand(id: TreeMenuEntry["id"], target: TreeTarget) {
    const path = target.kind === "root" ? cwd : target.entry.path;
    if (isExternalId(id)) return external?.run(path, externalHow(id), cwd);
    if (MOVES_FOCUS.has(id)) movedFocus = true;
    const entry = target.kind === "root" ? undefined : target.entry;
    switch (id) {
      case "cut":
      case "copy":
        return entry && setClipboard(id, entry);
      case "paste": {
        const c = treeClipboard.get();
        return c && void transfer([clipItem(c)], c.op, target.kind === "root" ? cwd : target.kind === "dir" ? target.entry.path : parentOf(target.entry.path));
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
        if (target.kind !== "dir" || !target.repo) return;
        choose(target.repo.rel);
        return onShowChanges?.(path);
      case "repoGraph":
        if (target.kind !== "dir" || !target.repo) return;
        choose(target.repo.rel);
        return onShowGraph?.();
      case "mention":
        return entry && onMention?.(dragEntries(entry.path, picked, visibleEntries));
      case "copyPath":
        onCopy?.(path, "path");
        return void tipOpenInFileManager(!!external, () => reopenMenu(rowEl(root, path), '[data-testid$="ext-menu-reveal"]'));
      case "copyRel":
        return onCopy?.(relPath(path, cwd), "relative path");
      case "collapse":
        return collapse(path);
      case "refresh":
        return onReload?.();
    }
  }
  const toggle = (e: FsEntry) => (model.expanded.has(e.path) ? collapse(e.path) : expand(e.path));
  const rowOf = (target: EventTarget | null) => {
    const path = (target as HTMLElement).closest<HTMLElement>("[role=treeitem]")?.dataset.path;
    return path === undefined ? -1 : rowAt(path);
  };

  /** Ctrl/Cmd+click toggles, Shift+click picks the visible range from the anchor; true: the click was a selection click. Ctrl+click on macOS is the context menu. */
  function selectClick(e: Pick<MouseEvent, "ctrlKey" | "metaKey" | "shiftKey" | "altKey">, path: string) {
    const mod = MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (mod && !e.shiftKey && !e.altKey) {
      const n = new Set(picked);
      if (!n.delete(path)) n.add(path);
      picked = n;
      anchor = path;
      return true;
    }
    if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const paths = visibleEntries.map((x) => x.path);
      const [a, b] = [paths.indexOf(anchor ?? ""), paths.indexOf(path)];
      const from = a < 0 ? b : a;
      picked = new Set(paths.slice(Math.min(from, b), Math.max(from, b) + 1));
      if (a < 0) anchor = path;
      return true;
    }
    if (picked.size) picked = new Set();
    anchor = path;
    return false;
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape" && picked.size && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) return (e.stopPropagation(), e.preventDefault(), (picked = new Set()));
    const i = rowOf(e.target);
    const row = rows[i];
    if (!row || row.kind !== "entry") return;
    const el = (e.target as HTMLElement).closest<HTMLElement>("[role=treeitem]");
    if (el && openContextMenuFromKey(e, el)) return void (keyOpenedAt.current = performance.now());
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
      window.clearTimeout(buffer.timer);
      buffer.text += e.key;
      buffer.timer = window.setTimeout(() => (buffer.text = ""), 500);
      const j = typeAhead(rows, i, buffer.text);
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

  const clear = () => ((query = ""), (found = undefined));
  const coarse = "max-md:h-11 pointer-coarse:h-11";
  const sections = $derived(treeMenuSections(menuTarget, MAC, !!onViewer, !!onShowGraph, !!onOpenTab, !!clip, external ? externalEntries({ isDir: menuTarget.kind !== "file", editors: external.editors, local: side === LOCAL_SIDE }) : [], !canOpenSide(side)));
  const chain = <E extends Event>(ours: (e: E) => void, theirs: unknown) => (e: E) => {
    ours(e);
    if (!e.defaultPrevented && typeof theirs === "function") theirs(e);
  };
  const dropKey = (a: NonNullable<typeof dropAsk>, one: string) => `files.paste.${a.op === "cut" ? "confirmMove" : "confirmCopy"}${one}` as Key;
</script>

<div bind:this={filterBox} class="sticky top-0 z-10 border-b bg-card px-2 py-1">
  <input
    type="search"
    bind:value={query}
    placeholder={t("files.filter")}
    aria-label={t("files.filter")}
    aria-controls="file-tree-rows"
    data-testid="tree-filter"
    class={`h-7 w-full rounded-md border bg-background px-2 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring md:text-xs ${coarse}`}
    onkeydown={(e) => {
      if (e.key === "Escape" && query) return (e.stopPropagation(), clear());
      if (e.key === "ArrowDown" && entries[0]) (e.preventDefault(), goTo(entries[0].r.entry.path, true));
    }}
  />
</div>
{#if opErr}
  <div role="alert" class="flex items-start gap-1 px-2 py-1 text-destructive" data-testid="tree-op-error">
    <div class="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
      {opErr.text}
      {#if opErr.list.length > 0}
        <ul class="list-disc pl-4">
          {#each opErr.list as l}
            <li class="[overflow-wrap:anywhere]">{l}</li>
          {/each}
        </ul>
      {/if}
    </div>
    <button
      type="button"
      aria-label={t("files.dismiss")}
      class="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring max-md:size-11"
      onclick={() => setOpError(undefined)}
    >
      <XIcon class="size-3.5" aria-hidden="true" />
    </button>
  </div>
{/if}
{#if progress}
  <div role="status" class="flex items-center gap-2 px-2 py-1 text-muted-foreground" data-testid="tree-paste-progress">
    <span class="min-w-0 flex-1 truncate">{t("files.paste.progress", { files: progress.p.files, totalFiles: progress.p.totalFiles, bytes: mb(progress.p.bytes), totalBytes: mb(progress.p.totalBytes) })}</span>
    {#if progress.cancel}
      <button type="button" class="shrink-0 cursor-pointer rounded-sm px-2 py-0.5 text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" onclick={() => abort?.abort()} data-testid="tree-paste-cancel">
        {t("files.paste.cancel")}
      </button>
    {/if}
  </div>
{/if}
{#if note}
  <div role="status" class="px-2 py-1 text-muted-foreground" data-testid="tree-paste-note">{note}</div>
{/if}
<ContextMenu onOpenChange={(open) => open && ((movedFocus = false), (menuTarget = targetOf(pendingTarget)))}>
  <ContextMenuTrigger>
    {#snippet child({ props })}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        {...props}
        class="flex flex-1 flex-col"
        onpaste={onPasteEvent}
        ondragover={onDragOverEvent}
        ondrop={onDropEvent}
        ondragleave={(e) => !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) && (dropDir = undefined)}
        oncontextmenucapture={(e) => captureTarget(e.target)}
        ontouchstartcapture={(e) => captureTarget(e.target)}
        oncontextmenu={chain((e: MouseEvent) => swallowKeyFollowup({ nativeEvent: e, preventDefault: () => e.preventDefault() }, keyOpenedAt), props.oncontextmenu)}
      >
        <!-- svelte-ignore a11y_interactive_supports_focus -->
        <div role="tree" id="file-tree-rows" aria-multiselectable="true" aria-label={t("files.title")} bind:this={root} onkeydown={onKeyDown}>
          {#each rows as r, i (r.kind === "status" ? `s${i}` : r.kind === "input" ? "new-input" : r.entry.path)}
            {#if r.kind === "status"}
              <div role="none" class={r.error ? "px-2 text-destructive" : "px-2 text-muted-foreground"} style:padding-left="{8 + r.depth * 12}px">
                {r.text}
              </div>
            {:else if r.kind === "input"}
              {@const e = r.editing}
              {@const where = e.dir === cwd ? t("files.tree.theProject") : relPath(e.dir, cwd)}
              <div role="none" class={`flex h-7 w-full items-center gap-1 pr-2 ${coarse}`} style:padding-left="{8 + r.depth * 12}px">
                <span class="size-3.5 shrink-0"></span>
                {#if e.isDir}
                  <FolderIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
                {:else}
                  <FileIcon path="untitled" class="size-4 shrink-0" />
                {/if}
                <NameInput
                  initial=""
                  select={[0, 0]}
                  label={t(e.isDir ? "files.tree.newFolderName" : "files.tree.newFileName", { where })}
                  {windows}
                  taken={taken(e.dir)}
                  error={nameError}
                  busy={busyPath === e.dir}
                  describedBy="tree-name-msg"
                  onCommit={(name) => commitNew(e, name)}
                  onCancel={() => stopEditing(e.dir)}
                  onMessage={(m) => (nameMsg = m)}
                  onType={() => (nameError = undefined)}
                />
              </div>
              {#if nameMsg}<NameMessage text={nameMsg} depth={r.depth} />{/if}
            {:else}
              {@const entry = r.entry}
              {@const mark = marks.current?.files.get(pathKey(entry.path))}
              <!-- A moved submodule's letter replaces the folder's dot. -->
              {@const dirMark = entry.isDir && !mark ? marks.current?.dirs.get(pathKey(entry.path)) : undefined}
              {@const repo = entry.isDir ? folders.get(pathKey(entry.path)) : undefined}
              {@const repoText = repo && repoIconText(repo, entry.name)}
              {@const selected = entry.path === activePath || picked.has(entry.path)}
              {@const marked = selected || entry.path === focused}
              <!-- svelte-ignore a11y_click_events_have_key_events -->
              <div
                role="treeitem"
                tabindex={entry.path === tabPath ? 0 : -1}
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
                ondragstart={(e) => {
                  // GH-707: the entries for a prompt box; GH-757: the same rows with name and side, for a move/copy drop inside the tree.
                  const carried = dragEntries(entry.path, picked, visibleEntries);
                  const dt = e.dataTransfer!;
                  dt.setData(ENTRIES_DRAG_TYPE, JSON.stringify(carried));
                  dt.setData(DRAG_TYPE, JSON.stringify(carried.map((c) => ({ path: c.path, name: c.path === entry.path ? entry.name : baseName(c.path), isDir: c.isDir, side }))));
                  dt.setData("text/plain", carried.map((c) => c.path).join("\n"));
                  dt.effectAllowed = "copyMove";
                }}
                ondragend={() => (dropDir = undefined)}
                class={`flex h-7 w-full cursor-pointer items-center gap-1 pr-2 text-left outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${coarse} ${marked ? "bg-secondary text-foreground" : "hover:bg-muted"} ${busyPath === entry.path || (clip?.op === "cut" && clip.side === side && clip.path === entry.path) ? "opacity-60" : ""} ${dropDir === entry.path ? "ring-2 ring-inset ring-ring" : ""}`}
                style:padding-left="{8 + r.depth * 12}px"
                onfocus={() => (focused = entry.path)}
                onclick={(e) => !selectClick(e, entry.path) && (entry.isDir ? toggle(entry) : onOpen(entry.path, {}))}
                ondblclick={() => !entry.isDir && onOpen(entry.path, { pinned: true })}
                onmousedown={(e) => e.button === 1 && !entry.isDir && onOpenTab && e.preventDefault()}
                onauxclick={(e) => e.button === 1 && !entry.isDir && onOpenTab && (e.preventDefault(), onOpenTab(entry.path))}
              >
                {#if entry.isDir}
                  <ChevronRightIcon class={`size-3.5 shrink-0 text-faint transition-transform motion-reduce:transition-none ${r.expanded ? "rotate-90" : ""}`} aria-hidden="true" />
                {:else}
                  <span class="size-3.5 shrink-0"></span>
                {/if}{#if entry.isDir}
                  {#if r.expanded}
                    <FolderOpenIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
                  {:else}
                    <FolderIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
                  {/if}
                {:else}
                  <FileIcon path={entry.path} class="size-4 shrink-0" />
                {/if}{#if r.renaming}
                  <NameInput
                    initial={entry.name}
                    select={nameSelection(entry.name, entry.isDir)}
                    label={t("files.tree.rename", { name: entry.name })}
                    {windows}
                    taken={taken(r.parent, entry.name)}
                    error={nameError}
                    busy={busyPath === entry.path}
                    describedBy="tree-name-msg"
                    onCommit={(name) => commitRename(entry.path, name)}
                    onCancel={() => stopEditing(entry.path)}
                    onMessage={(m) => (nameMsg = m)}
                    onType={() => (nameError = undefined)}
                  />
                {:else}
                  <span class="truncate">{entry.name}</span>
                {/if}{#if repo && repoText}
                  <span role="img" aria-label={repoText.label} title={repoText.title} data-testid="tree-repo-icon" data-kind={repo.kind} class="shrink-0">
                    <RepoIcon kind={repo.kind} class="size-3.5 text-faint" />
                  </span>
                {/if}{#if mark}
                  <span class={`ml-auto w-4 shrink-0 text-center font-semibold text-[11px] ${MARK_STYLE[mark].text}`} data-testid="git-mark" aria-hidden="true">{mark}</span><span class="sr-only">, {MARK_STYLE[mark].label()}</span>
                {/if}{#if dirMark}
                  <span class={`ml-auto size-1.5 shrink-0 rounded-full bg-current ${DIR_STYLE[dirMark]}`} data-testid="git-mark" aria-hidden="true"></span><span class="sr-only">, {t("files.tree.containsChanges")}</span>
                {/if}
              </div>
              {#if r.renaming && nameMsg}<NameMessage text={nameMsg} depth={r.depth} />{/if}
            {/if}
          {/each}
        </div>
        {#if q && found?.query === q && found.paths.length === 0}
          <p class="px-2 py-1 text-muted-foreground" role="status">{t("files.tree.noMatch")}</p>
        {/if}
        {#if q && found?.query === q && found.paths.length >= 50}
          <p class="px-2 py-1 text-muted-foreground">{t("files.tree.first50")}</p>
        {/if}
        <div class="min-h-6 flex-1" data-testid="tree-empty-space"></div>
      </div>
    {/snippet}
  </ContextMenuTrigger>
  <ContextMenuContent
    positionerClass="z-50"
    side="right"
    align="start"
    sideOffset={2}
    alignOffset={-5}
    collisionPadding={5}
    class={cn(POPUP, "max-w-[calc(100vw-2rem)]")}
    data-testid="tree-menu"
    finalFocus={() => (movedFocus ? false : (rowEl(root, menuTarget.kind === "root" ? tabPath : menuTarget.entry.path) ?? true))}
  >
    {#each sections as section, i}
      <div role="none">
        {#if i > 0}<ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />{/if}
        {#each section as x (x.id)}
          <ContextMenuItem class={cn(ITEM, x.destructive && "text-destructive")} disabled={x.disabled} aria-keyshortcuts={x.keys} data-testid={x.testId} title={x.title} onclick={() => runCommand(x.id, menuTarget)}>
            <span class="truncate">{x.label}</span>
            {#if x.shortcut}
              <kbd class="ml-auto pl-4 font-sans text-muted-foreground text-xs" aria-hidden="true">{x.shortcut}</kbd>
            {/if}
          </ContextMenuItem>
        {/each}
      </div>
    {/each}
  </ContextMenuContent>
</ContextMenu>
<PasteClashDialog ask={clash} />
<ConfirmDialog
  open={!!dropAsk}
  title={dropAsk ? t(`${dropKey(dropAsk, "")}${dropAsk.count > 1 ? "ManyTitle" : "Title"}` as Key, { name: dropAsk.first.name, count: dropAsk.count }) : ""}
  description={dropAsk
    ? t(dropKey(dropAsk, dropAsk.count > 1 ? "Many" : ""), {
        name: dropAsk.first.name,
        count: dropAsk.count,
        folder: dropAsk.dir === cwd ? t("files.tree.theProject") : relPath(dropAsk.dir, cwd),
        side: dropAsk.first.kind === "daemon" && dropAsk.first.side !== side && sideLabel ? t("files.paste.onSide", { side: sideLabel }) : "",
      })
    : ""}
  confirm={t(dropAsk?.op === "cut" ? "files.paste.confirmMoveButton" : "files.paste.confirmCopyButton")}
  onConfirm={() => (dropAsk && void transfer(dropAsk.items, dropAsk.op, dropAsk.dir), (dropAsk = undefined))}
  onCancel={() => (dropAsk = undefined)}
  testId="tree-drop"
/>
<ConfirmDialog
  open={!!del}
  title={t("files.tree.deleteTitle", { name: del?.entry.name ?? "" })}
  description={del ? deleteText(del) : ""}
  confirm={t("files.tree.deleteConfirm")}
  destructive
  confirmDisabled={!!del?.counting}
  onConfirm={() => void confirmDelete()}
  onCancel={() => (del = undefined)}
  testId="tree-delete"
  finalFocus={() => (delConfirmed ? false : (rowEl(root, delPath ?? "") ?? true))}
/>
