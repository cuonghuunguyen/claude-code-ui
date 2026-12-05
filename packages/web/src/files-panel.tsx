// File tree and CodeMirror editor tabs (docs/spec.md "Layout", "Editor"). Files are read and saved through the daemon.
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { basicSetup, EditorView } from "codemirror";
import { EditorState, Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { LOCAL_SIDE, type FsMediaResult, type GitBlameResult, type GitRepo } from "@claude-ui/protocol";
import { canOpenSide, externalEntries } from "./open-external-menu.ts";
import { useOpenExternal } from "./open-external-menu-react.ts";
import { ContextMenu } from "@base-ui/react/context-menu";
import { ChevronDownIcon, ChevronRightIcon, ChevronsDownUpIcon, ExternalLinkIcon, FolderInputIcon, LocateFixedIcon, Maximize2Icon, MessageSquarePlusIcon, RotateCwIcon, SquareArrowOutUpRightIcon, TextQuoteIcon } from "lucide-react";
import { SelectionMenu, useMenuGate } from "./selection-menu.tsx";
import { count, tipMiddleClick } from "./recommendations.ts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Readable } from "./open-path.ts";
import { MessageResponse } from "@/components/ai-elements/message";
import { useNarrow } from "@/lib/use-narrow.ts";
import { useContainerWidth } from "@/lib/use-container-width.ts";
import { cn } from "@/lib/utils";
import { trapTab } from "./focus-trap.ts";
import { ITEM, POPUP } from "./session-actions.tsx";
import { openContextMenuFromKey } from "./tab-menu.ts";
import type { connect, ConnectionStatus, RequestError } from "./client.ts";
import { useLocale, useT } from "./i18n-react.ts";
import { useDark } from "./theme-react.ts";
import { loadLanguage } from "./code-theme.ts";
import { baseName, dirName, inDir, relPath, repoDir } from "./paths.ts";
import { repoOfPath } from "./file-tree-model.ts";
import type { RepoList } from "./repo-choice.ts";
import { MediaView } from "./media-view.tsx";
import { FileIcon } from "./file-icon.tsx";
import { FILE_LINK_PROPS, FileBaseContext, FileImageContext, FileLinkContext } from "./file-links.tsx";
import { FileTree, type FileTreeHandle } from "./file-tree.tsx";
import { blameBase, blameEffects } from "./blame-gutter.ts";
import { blameEntries, type BlameEntry } from "./blame.ts";
import { TimelinePanel } from "./timeline-panel.tsx";
import { ListResizer, loadListWidth, saveListWidth } from "./changes-panel.tsx";
import { usePanelAsk } from "./panel-ask-react.ts";
import { FilePageFrame } from "./artifact-preview.tsx";
import { fileSize, isDirty, isHtml, isMarkdown, loadMdView, mediaKind, pin, entryMention, saveMdView, type MdView } from "./files.ts";
import { setEditorOf } from "./find-in-files.ts";
import { docText, lineBreaks, replaceDoc, selectionMention, selectionQuote } from "./editor-doc.ts";
import { createEditorStore, type EditorStore } from "./editor-store.ts";
import { useEditorStore, useEditorSync } from "./editor-store-react.ts";
import { EditorSync } from "./editor-sync-react.ts";
import { TREE_BESIDE_PX, TREE_WIDTH_KEY, chrome, chromeTheme, darkC, editorHeadRect, editorKeys, languageC, wiringC, type EditorSel } from "./files-panel-editor.ts";

type Client = ReturnType<typeof connect>;

// Find in files reads the selection of the focused editor through this (find-in-files.ts has no CodeMirror of its own).
setEditorOf((el) => EditorView.findFromDOM(el));

export { TREE_BESIDE_PX, editorKeys, chromeTheme };

export { EditorSync };

/**
 * Tabs are keyed by absolute path and kept across sessions; the panel shows those inside `cwd`. `onSend` gets an `@path#lines` mention.
 * `openPath` (quick open) opens that file in a tab, then `onOpened` clears it.
 * `watch`: more paths for this connection's fs.watch list (fs.watch replaces it), e.g. the changes tab's files.
 */
export function FilesPanel({
  client,
  status,
  cwd,
  side,
  sideLabel,
  onSend,
  onCopy,
  onViewer,
  onShowChanges,
  onFindInFiles,
  repos,
  onShowGraph,
  onOpenCommit,
  openPath,
  openLine,
  openFocus,
  onOpened,
  watch = [],
  showTree,
  onToggleTree,
  gitStamp,
  visible = true,
  editors,
  surface = "panel",
  suspended,
  onPopOut,
  onOpenInFiles,
  onOpenTab,
  onItem,
  revealPath,
  onRevealed,
  headerEnd,
  sync = true,
}: {
  client: Client;
  status: ConnectionStatus;
  cwd: string;
  /** The Daemon (Side id) that owns `cwd`, and its name when there are several. */
  side?: string;
  sideLabel?: string;
  onSend: (mention: string) => void;
  /** File tree menu: Copy path / Copy relative path. */
  onCopy?: (text: string, what: string) => void;
  /** File tree menu: Open in file dialog. */
  onViewer?: (path: string) => void;
  /** File tree menu: Show changes. */
  onShowChanges?: (path: string) => void;
  onFindInFiles?: () => void;
  /** The repositories of the cwd: the tree marks each file with its own repository's status. */
  repos?: RepoList;
  /** Show graph on a repository folder (the tree sets the repository selector first). */
  onShowGraph?: () => void;
  /** Annotate: a click on a commit of the gutter opens it in the Graph (the repository selector set to `repo`). */
  onOpenCommit?: (repo: GitRepo, hash: string) => void;
  openPath?: string;
  /** With `openPath`: the line to put the cursor on. */
  openLine?: number;
  /** With `openPath`: the editor takes the focus (an explicit open, #301). */
  openFocus?: boolean;
  onOpened?: () => void;
  watch?: string[];
  /** The file tree's open state is the app's (Toggle file tree, kept per browser). */
  showTree: boolean;
  onToggleTree: () => void;
  /** Defined in a git work tree: a new value reads the tree's git marks again. */
  gitStamp?: string;
  /** The panel is on screen (the tree reads git marks only then). */
  visible?: boolean;
  /** The shared editor state (tabs, drafts, cursor); App owns one so the Files tab and the file dialog show the same. Default: the panel's own. */
  editors?: EditorStore;
  /** "dialog": the file dialog's body (lists tabs of files outside `cwd` too, no sync, no Pop out). */
  surface?: "panel" | "dialog";
  /** The file dialog is open: the tabs show but no editor mounts, so a tab has one EditorView at a time. */
  suspended?: boolean;
  /** Pop out: the file dialog opens on the shared state. */
  onPopOut?: () => void;
  /** Open in editor (dialog only, for a file inside `cwd`): close the dialog and show the Files tab. */
  onOpenInFiles?: () => void;
  /** Open in tab (GH-399): the file as a main-area tab; offered for a file inside `cwd`. */
  onOpenTab?: (path: string) => void;
  /** A Files open of a path that is a file tab already: App focuses that tab (one place per file). */
  onItem?: (path: string) => void;
  /** Reveal in Files: the tree shows this file (a new `seq` reveals again). */
  revealPath?: { path: string; seq: number; /** A folder (a breadcrumb click in a file tab). */ dir?: boolean };
  /** The reveal request was carried out: the app clears it, so a later mount does not reveal it again. */
  onRevealed?: () => void;
  headerEnd?: ReactNode;
  /** Run the editor sync (disk watch, reload on change) for the store. App turns it off for every view and runs one `EditorSync` itself: fs.watch replaces the watch set per connection. */
  sync?: boolean;
}) {
  const tr = useT();
  const { locale } = useLocale(); // keys the compiled FileTree: its texts come from helpers that read the module language
  const openExt = useOpenExternal();
  const external = !side || canOpenSide(side) ? openExt : undefined;
  const [own] = useState(() => (editors ? undefined : createEditorStore(() => client)));
  const store = (editors ?? own)!;
  const { tabs, activePath, recent, gitNudge, error, loading } = useEditorStore(store);
  const [treeKey, setTreeKey] = useState(0);
  const [filtering, setFiltering] = useState(false);
  const tree = useRef<FileTreeHandle>(undefined);
  const editor = store.view;
  const dialog = surface === "dialog";
  const update = store.update;
  const save = store.save;
  const close = store.close;
  const open = (path: string, opts: { preview?: boolean; line?: number; focusEditor?: boolean } = {}) => (store.get().tabs[path]?.item ? onItem?.(path) : store.open(path, { cwd, ...opts }));

  useEffect(() => {
    if (!openPath) return;
    void open(openPath, { line: openLine, focusEditor: openFocus });
    onOpened?.();
  }, [openPath]);

  const paths = Object.keys(tabs);
  useEditorSync(store, client, status, watch, !dialog && sync);

  const openRef = useRef(open);
  openRef.current = open;
  const openLink = useCallback((path: string, line?: number) => void openRef.current(path, { line }), []);
  const shown = paths.filter((p) => !tabs[p]!.item && (inDir(p, cwd) || (dialog && tabs[p]!.outside)));
  // The store has one global activePath: a view whose folder does not own it shows the file of this folder that was active last (`recent`, persisted).
  const recentShown = recent.find((p) => shown.includes(p));
  const active = activePath && shown.includes(activePath) ? tabs[activePath] : tabs[recentShown ?? shown[0]!];
  // Becoming visible makes the shown file the active one, so Pop out and save act on it.
  useEffect(() => {
    if (visible && !dialog && active && store.get().activePath !== active.path) store.setActive(active.path);
  }, [visible, active?.path]);
  const rootRef = useRef<HTMLDivElement>(null);
  const treeColumn = useRef<HTMLDivElement>(null);
  const filesButton = useRef<HTMLButtonElement>(null);
  const width = useContainerWidth(rootRef);
  /** Unmeasured counts as wide, like useNarrow without matchMedia. */
  const wide = width === undefined || width >= TREE_BESIDE_PX;
  const [treeWidth, setTreeWidth] = useState(() => loadListWidth(TREE_WIDTH_KEY));
  // Below the threshold the tree is a drawer: open (whatever its state) while no file shows, closed when one appears. The Files button and a change of `showTree` (Toggle file tree, Ctrl+\) flip it; it never writes `showTree`.
  const [drawer, setDrawer] = useState(false);
  const lastShowTree = useRef(showTree);
  const undoing = useRef(false);
  useEffect(() => {
    if (lastShowTree.current === showTree) return;
    lastShowTree.current = showTree;
    if (undoing.current) return void (undoing.current = false);
    if (wide) return;
    setDrawer((d) => !d);
    // The app flipped its kept "tree shown" setting, which is the beside layout's: flip it back (the drawer has its own state).
    undoing.current = true;
    onToggleTree();
  }, [showTree]);
  // Back to the beside layout: the drawer starts closed the next time the panel is narrow.
  useEffect(() => {
    if (wide) setDrawer(false);
  }, [wide]);
  /** Pop out in the Files tab, Open in editor in the file dialog (for a file inside `cwd`): the file view's way to the other place. */
  const tabButton = active && onOpenTab && inDir(active.path, cwd) && (
    <Button size="icon-sm" variant="ghost" onClick={() => (onOpenTab(active.path), tipMiddleClick())} title={tr("files.openInTab")} aria-label={tr("files.openInTab")} className="max-md:size-11 pointer-coarse:size-11" data-testid="open-in-tab">
      <ExternalLinkIcon />
    </Button>
  );
  const placeButton = !active ? null : dialog ? (
    <>
      {tabButton}
      {inDir(active.path, cwd) && onOpenInFiles && (
        <Button size="sm" variant="ghost" onClick={onOpenInFiles} className="max-md:h-11 pointer-coarse:h-11" data-testid="open-in-editor">
          <SquareArrowOutUpRightIcon /> {tr("files.panel.openInEditor")}
        </Button>
      )}
    </>
  ) : (
    <>
      {tabButton}
      {onPopOut && (
        <Button size="icon-sm" variant="ghost" onClick={onPopOut} title={tr("files.panel.popOut")} aria-label={tr("files.panel.popOutLong")} className="max-md:size-11 pointer-coarse:size-11" data-testid="files-popout">
          <Maximize2Icon />
        </Button>
      )}
    </>
  );
  // No file open: the tree takes the whole panel (both layouts); with a file it is beside the editor, or a drawer over it when narrow.
  const empty = !active;
  const treeShown = wide ? showTree : drawer || empty;
  const overlay = treeShown && !wide && !empty;
  const closeDrawer = (refocus?: boolean) => {
    setDrawer(false);
    if (refocus) filesButton.current?.focus();
  };
  const drawerRef = useRef<HTMLDivElement>(null);
  /** A breadcrumb folder opened the drawer: the tree reveals that folder, not the active file. */
  const folderReveal = useRef(false);
  // The first file to show (opened from anywhere) puts the drawer away: it is open on its own only while no file shows.
  useEffect(() => {
    if (!empty) setDrawer(false);
  }, [empty]);
  useEffect(() => {
    if (!overlay) return;
    drawerRef.current?.focus();
    if (folderReveal.current) folderReveal.current = false;
    else if (activePath) void tree.current?.reveal(activePath, true);
  }, [overlay]);
  const toggleTree = () => (wide ? onToggleTree() : setDrawer((d) => !d));

  /** Breadcrumb folder: show the tree, then reveal the folder in it. */
  function revealFolder(dir: string, isDir = true) {
    if (!wide) {
      folderReveal.current = true;
      setDrawer(true);
    } else if (!showTree) onToggleTree();
    requestAnimationFrame(() => void tree.current?.reveal(dir, true, isDir));
  }
  // Reveal in Files (GH-399): the tree shows the file of a tab.
  useEffect(() => {
    if (!revealPath) return;
    revealFolder(revealPath.path, !!revealPath.dir);
    onRevealed?.();
  }, [revealPath?.seq]);

  const treeNav = (
    <nav
          className="flex min-h-0 flex-1 flex-col overflow-auto py-1 font-mono text-xs"
          id="file-tree"
          data-testid="file-tree" data-part="file-tree"
          aria-label={tr("files.panel.tree")}
        >
          <FileTree
            key={`${cwd}\0${locale}`}
            client={client}
            cwd={cwd}
            side={side}
            sideLabel={sideLabel}
            activePath={active?.path}
            reloadKey={treeKey}
            gitStamp={gitStamp}
            visible={visible && !suspended && treeShown}
            gitNudge={gitNudge}
            handleRef={tree}
            onFilter={setFiltering}
            onCopy={onCopy}
            onViewer={dialog ? undefined : onViewer}
            onOpenTab={onOpenTab && ((p) => (inDir(p, cwd) ? onOpenTab(p) : undefined))}
            onShowChanges={onShowChanges}
            onFindInFiles={onFindInFiles}
            repos={repos}
            onShowGraph={onShowGraph}
            onMention={(es) => onSend(entryMention(es, cwd))}
            onReload={() => setTreeKey((k) => k + 1)}
            onChanged={store.nudge}
            onMoved={store.moved}
            onDeleted={store.deleted}
            dirtyUnder={(path) => Object.values(store.get().tabs).filter((t) => isDirty(t) && inDir(t.path, path)).length}
            onOpen={(path, o) => (overlay && setDrawer(false), void open(path, { preview: !o.pinned, focusEditor: o.focusEditor }))}
          />
        </nav>
  );

  // Timeline (GH-565): under the tree, in the column and in the drawer; not in the file dialog (its viewer would nest in the dialog).
  const timeline = !dialog && (
    <TimelinePanel client={client} cwd={cwd} path={active?.path} repos={repos} stamp={`${gitNudge}:${gitStamp ?? ""}:${active?.mtime ?? ""}`} dirty={!!active && isDirty(active)} mtime={active?.mtime} />
  );

  return (
    <div ref={rootRef} className="@container flex min-h-0 flex-1 flex-col" data-testid="files-panel" data-part="files-panel" data-layout={wide ? "beside" : "drawer"}>
      <div className="flex items-center gap-1 border-b px-2 py-1 text-xs">
        <Button
          ref={filesButton}
          size="xs"
          variant="ghost"
          onClick={toggleTree}
          className="max-md:h-11 pointer-coarse:h-11"
          aria-expanded={treeShown}
          aria-controls="file-tree"
          data-testid="toggle-tree"
        >
          {treeShown ? <ChevronDownIcon /> : <ChevronRightIcon />} {tr("files.title")}
        </Button>
        {treeShown && (
          <>
            <Button
              size="xs"
              variant="ghost"
              className="ml-auto max-md:size-11 pointer-coarse:size-11"
              onClick={() => tree.current?.collapseAll()}
              disabled={filtering}
              title={tr("files.panel.collapseAll")}
              aria-label={tr("files.panel.collapseAll")}
              data-testid="tree-collapse-all"
            >
              <ChevronsDownUpIcon />
            </Button>
            <Button
              size="xs"
              variant="ghost"
              className="max-md:size-11 pointer-coarse:size-11"
              onClick={() => active && void tree.current?.reveal(active.path, true)}
              disabled={!active}
              title={tr("files.panel.reveal")}
              aria-label={tr("files.panel.reveal")}
              data-testid="tree-reveal"
            >
              <LocateFixedIcon />
            </Button>
          </>
        )}
        <Button
          size="xs"
          variant="ghost"
          className={`${treeShown ? "" : "ml-auto "}max-md:size-11 pointer-coarse:size-11`}
          onClick={() => setTreeKey((k) => k + 1)}
          title={tr("files.panel.reloadTree")}
          aria-label={tr("files.panel.reloadTree")}
        >
          <RotateCwIcon />
        </Button>
        {headerEnd}
      </div>
      {error && <p className="px-2 py-1 text-destructive text-xs">{error}</p>}
      <div className={cn("relative flex min-h-0 flex-1", empty && treeShown ? "flex-col" : "flex-row")}>
      {wide && treeShown && (
        <div
          ref={treeColumn}
          className={cn("flex min-h-0 flex-col", empty ? "flex-1" : cn("shrink-0 border-r", !treeWidth && "w-50 @2xl:w-60"))}
          style={!empty && treeWidth ? { width: `min(${treeWidth}px, calc(100% - 240px))` } : undefined}
        >
          {treeNav}
          {timeline}
        </div>
      )}
      {wide && treeShown && !empty && (
        <ListResizer list={treeColumn} width={treeWidth} onResize={(w) => (setTreeWidth(w), saveListWidth(w, TREE_WIDTH_KEY))} label={tr("files.panel.resizeTree")} testId="files-tree-resizer" />
      )}
      {overlay && <div className="absolute inset-0 z-10 bg-overlay/40" onClick={() => closeDrawer(true)} data-testid="file-tree-scrim" />}
      {/* Narrow: one container, so the tree keeps its folders and filter while the drawer is closed (hidden, not unmounted) or no file is open (it then fills the panel). */}
      {!wide && (
        <div
          ref={drawerRef}
          hidden={!treeShown}
          tabIndex={empty ? undefined : -1}
          role={empty ? undefined : "region"}
          aria-label={empty ? undefined : tr("files.panel.tree")}
          className={cn("flex flex-col outline-none", empty ? "min-h-0 flex-1" : "absolute inset-y-0 left-0 z-20 w-[min(320px,85%)] border-r bg-card shadow-floating ring-[0.5px] ring-foreground/15")}
          data-testid={empty ? undefined : "file-tree-drawer"}
          onKeyDown={(e) => {
            if (!overlay) return;
            if (e.key === "Escape" && !e.defaultPrevented) return (e.preventDefault(), closeDrawer(true));
            trapTab(e);
          }}
        >
          {treeNav}
          {timeline}
        </div>
      )}
      <div inert={overlay} className={cn("flex min-h-0 min-w-0 flex-col", empty && treeShown ? "flex-none" : "flex-1")}>
      {shown.length > 0 && (
        <div className="flex h-9 shrink-0 overflow-x-auto border-b bg-card text-xs max-md:h-auto" role="tablist" aria-label={tr("files.panel.editorTabs")}>
          {shown.map((p) => {
            const t = tabs[p]!;
            return (
              <ContextMenu.Root key={p}>
                <ContextMenu.Trigger
                  render={
                    <div
                      role="tab"
                      aria-selected={t === active}
                      data-testid="editor-tab"
                      className={cn("flex shrink-0 items-center gap-1.5 pl-2 text-muted-foreground hover:bg-accent hover:text-foreground", t === active && "bg-secondary text-foreground")}
                      title={p}
                      onKeyDown={(e) => openContextMenuFromKey(e, e.currentTarget)}
                    />
                  }
                >
                  <button
                    className={cn("flex items-center gap-1.5 py-1.5 max-md:min-h-11 max-md:min-w-11", t.preview && "italic")}
                    aria-label={t.preview ? tr("files.panel.previewTab", { name: baseName(p) }) : undefined}
                    onClick={() => store.setActive(p)}
                    onDoubleClick={() => update(p, pin)}
                    onAuxClick={(e) => e.button === 1 && (e.preventDefault(), close(p))}
                  >
                    <FileIcon path={p} className="size-4 shrink-0" />
                    <span>
                      {baseName(p)}
                      {isDirty(t) && <span aria-label={tr("files.panel.unsaved")}> ●</span>}
                      {t.conflict && <span className="text-warning"> !</span>}
                    </span>
                  </button>
                  <button
                    className="grid size-6 shrink-0 place-items-center rounded-sm text-muted-foreground hover:text-foreground max-md:size-11 pointer-coarse:size-11"
                    onClick={() => close(p)}
                    aria-label={tr("files.panel.closeTab", { name: baseName(p) })}
                  >
                    ×
                  </button>
                </ContextMenu.Trigger>
                <ContextMenu.Portal>
                  <ContextMenu.Positioner className="z-50">
                    <ContextMenu.Popup className={POPUP} data-testid="editor-tab-menu">
                      {onOpenTab && inDir(p, cwd) && (
                        <ContextMenu.Item className={ITEM} data-testid="editor-tab-menu-openTab" onClick={() => onOpenTab(p)}>
                          {tr("files.openInTab")}
                        </ContextMenu.Item>
                      )}
                      <ContextMenu.Item className={ITEM} data-testid="editor-tab-menu-close" onClick={() => close(p)}>
                        {tr("files.close")}
                      </ContextMenu.Item>
                      {onCopy && (
                        <>
                          <ContextMenu.Item className={ITEM} data-testid="editor-tab-menu-copyPath" onClick={() => (count("copyPath"), onCopy(p, "path"))}>
                            {tr("files.menu.copyPath")}
                          </ContextMenu.Item>
                          <ContextMenu.Item className={ITEM} data-testid="editor-tab-menu-copyRel" onClick={() => onCopy(relPath(p, cwd), "relative path")}>
                            {tr("files.menu.copyRel")}
                          </ContextMenu.Item>
                        </>
                      )}
                      {external &&
                        externalEntries({ isDir: false, editors: external.editors, local: !side || side === LOCAL_SIDE }).map((x) => (
                          <ContextMenu.Item key={x.id} className={ITEM} data-testid={`editor-tab-menu-${x.testId}`} title={x.title} onClick={() => external.run(p, x.how, cwd)}>
                            {x.label}
                          </ContextMenu.Item>
                        ))}
                    </ContextMenu.Popup>
                  </ContextMenu.Positioner>
                </ContextMenu.Portal>
              </ContextMenu.Root>
            );
          })}
        </div>
      )}
      {loading && active && (
        // The editor stays mounted (undo history, cursor, scroll) while another file loads.
        <p className="shrink-0 border-b px-2 py-1 text-muted-foreground text-xs" role="status" data-testid="file-loading">
          {tr("files.loadingFile")}
        </p>
      )}
      {suspended ? (
        <p className="m-auto p-4 text-muted-foreground text-sm" role="status" data-testid="files-suspended">
          {tr("files.panel.inDialog")}
        </p>
      ) : loading && !active ? (
        <p className="m-auto p-4 text-muted-foreground text-sm" role="status" data-testid="file-loading">
          {tr("files.loadingFile")}
        </p>
      ) : active ? (
        <FileEditor store={store} path={active.path} cwd={cwd} client={client} viewRef={editor} onSend={onSend} onFolder={revealFolder} onLink={openLink} place={placeButton} repos={repos} onOpenCommit={onOpenCommit} />
      ) : (
        !treeShown && <p className="m-auto p-4 text-muted-foreground text-sm" data-testid="files-empty">{tr("files.panel.openFromTree")}</p>
      )}
      </div>
      </div>
    </div>
  );
}

/** The editor body of one file tab: conflict bar, error, notice, media, header (breadcrumb, markdown view, Save, `place`), CodeEditor, markdown preview. Files panel, file dialog and the file tab show it. */
export function FileEditor({
  store,
  path,
  cwd,
  client,
  viewRef,
  onSend,
  onFolder,
  onLink,
  place,
  repos,
  onOpenCommit,
}: {
  store: EditorStore;
  path: string;
  cwd: string;
  client: Client;
  /** Annotate (GH-564): the repositories of the cwd (the toggle shows for a file inside one) and the click on a commit. */
  repos?: RepoList;
  onOpenCommit?: (repo: GitRepo, hash: string) => void;
  /** The mounted CodeEditor's view (the selection menu and Alt+K read it); one ref per mounted editor. */
  viewRef: RefObject<EditorView | undefined>;
  /** Without it (a standalone file tab, GH-1112) there is no "Add to chat", no Quote and no Alt+K. */
  onSend?: (mention: string) => void;
  /** A breadcrumb folder was clicked; without it the path is plain text. */
  onFolder?: (dir: string) => void;
  /** A link of the markdown preview to a file. */
  onLink: (path: string, line?: number) => void;
  /** The header's last button(s): Pop out, Open in editor, Move to Files. */
  place?: ReactNode;
}) {
  const tr = useT();
  const { tabs, sourceOnly, goto, draftsNotKept } = useEditorStore(store);
  // The selection menu (Add to chat, Quote): shown 150 ms after the selection stops changing; the head is where the drag ended.
  const [sel, setSel] = useState<EditorSel>();
  useEffect(() => setSel(undefined), [path]);
  // `seq` counts every report: selecting the same range again after Escape shows the menu again.
  const [seq, setSeq] = useState(0);
  const [menuShown, dismissMenu] = useMenuGate(`${path}:${seq}`, !!sel);
  const active = tabs[path];
  const [mdView, setMdView] = useState<MdView>(loadMdView);
  const narrow = useNarrow();
  const imageUrl = useCallback((p: string) => client.request<FsMediaResult>({ type: "fs.media", path: p }).then((m) => m.url), [client]);
  const md = !!active && !active.media && isMarkdown(path);
  /** Split needs room: below md it shows Preview. */
  const view: MdView = !md ? "source" : sourceOnly === path ? "source" : mdView === "split" && narrow ? "preview" : mdView;
  const previewDoc = useDeferredValue(active?.draft ?? "");
  const previewBase = useMemo(() => ({ base: dirName(path), root: cwd }), [path, cwd]);
  /** GH-1020: an HTML file tab shows its source or, per tab, the rendered page. */
  const html = !!active && !active.media && isHtml(path);
  const htmlPreview = html && active?.htmlView === "preview";
  useEffect(() => viewRef.current?.requestMeasure(), [view, htmlPreview]);
  // A jump to a line (a search hit, a problem) shows the source it points into.
  useEffect(() => {
    if (goto?.path !== path || !htmlPreview) return;
    store.setHtmlView(path, "source");
    if (active?.notice) store.clearGoto(); // no editor mounts to consume it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goto, path]);

  // Annotate: git blame of the saved file in its own repository; re-run on a new disk version (save, outside write). Kept across tabs, not persisted.
  const [annotate, setAnnotate] = useState(false);
  const [blame, setBlame] = useState<{ path: string; entries: BlameEntry[] }>();
  const [annotateNotice, setAnnotateNotice] = useState<string>();
  const repo = onOpenCommit && repos?.list ? repoOfPath(path, repos.list, cwd) : undefined;
  // GH-722: the palette's Annotate (Blame) toggles it for the file the asking editor shows.
  usePanelAsk("annotate", (a) => {
    if (a.path !== path || !repo) return false;
    setAnnotate((v) => !v);
  });
  const top = repo ? repoDir(cwd, repo.rel) : undefined;
  const rel = top ? relPath(path, top).replaceAll("\\", "/") : undefined;
  const text = !!active && !active.media;
  useEffect(() => {
    setAnnotateNotice(undefined);
    if (!annotate || !top || !rel || !text) return setBlame(undefined);
    const tab = store.get().tabs[path];
    if (tab && isDirty(tab)) return (setBlame(undefined), setAnnotateNotice(tr("files.annotate.saveFirst")));
    let live = true;
    client.request<GitBlameResult>({ type: "git.blame", cwd: top, exact: true, path: rel }).then(
      (r) => {
        if (!live) return;
        const now = store.get().tabs[path];
        if (!r.blame) return setBlame(undefined);
        if (now && isDirty(now)) return (setBlame(undefined), setAnnotateNotice(tr("files.annotate.saveFirst")));
        setBlame({ path, entries: blameEntries(r.blame, (now?.draft ?? "").split(/\r\n|\r|\n/).length) });
      },
      (e: RequestError) => {
        if (!live) return;
        setBlame(undefined);
        setAnnotateNotice(e.code === "too_large" ? tr("files.annotate.tooLarge", { size: e.size === undefined ? "" : ` (${fileSize(e.size)})` }) : e.message);
      },
    );
    return () => void (live = false);
  }, [annotate, path, active?.mtime, top, rel, text]);
  if (!active) return null;
  const { save, update } = store;
  const placeHeader = place && (
    <div className="flex min-h-10 shrink-0 items-center justify-end border-b px-3 py-1" data-testid="file-path-header">
      {place}
    </div>
  );
  const htmlToggle = html && (
    <div className="flex rounded-md bg-secondary p-0.5" role="group" aria-label={tr("files.panel.htmlView")}>
      {(["source", "preview"] as const).map((m) => (
        <Button
          key={m}
          size="sm"
          variant="ghost"
          aria-pressed={(m === "preview") === htmlPreview}
          className={`max-md:h-11 pointer-coarse:h-11 ${(m === "preview") === htmlPreview ? "bg-card shadow-xs hover:bg-card" : ""}`}
          onClick={() => store.setHtmlView(path, m)}
          data-testid={`html-view-${m}`}
        >
          {m === "source" ? tr("files.panel.source") : tr("files.panel.preview")}
        </Button>
      ))}
    </div>
  );
  const htmlFrame = htmlPreview && (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col p-2" data-testid="html-preview">
      <FilePageFrame path={path} cwd={cwd} client={client} title={baseName(path)} dirty={isDirty(active)} />
    </div>
  );
  if (active.notice)
    return (
      <>
        {html ? (
          <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1 text-xs" data-testid="file-path-header">
            {htmlToggle}
            <span className="flex-1" />
            {place}
          </div>
        ) : (
          placeHeader
        )}
        {htmlFrame}
        {!htmlPreview && (
          <div className="m-auto flex max-w-full flex-col items-center gap-1 p-4 text-center" data-testid="file-notice" role="status">
            <FileIcon path={path} className="mb-1 size-8" />
            <div className="w-full max-w-full text-xs">
              <Breadcrumb path={path} cwd={cwd} onFolder={onFolder} />
            </div>
            <span className="text-foreground text-sm">{active.notice}</span>
            {active.noticeHint && <span className="text-muted-foreground text-xs">{active.noticeHint}</span>}
          </div>
        )}
      </>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {active.conflict && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-warning/10 px-2 py-1.5 text-xs" role="alert" data-testid="editor-conflict">
          <span className="flex-1">{tr("files.panel.conflict")}</span>
          <Button size="xs" variant="outline" className="max-md:h-11 pointer-coarse:h-11" onClick={() => store.reload(path)}>
            {tr("files.reloadFromDisk")}
          </Button>
          <Button size="xs" variant="outline" className="max-md:h-11 pointer-coarse:h-11" onClick={() => void save(path, true)}>
            {tr("files.panel.overwrite")}
          </Button>
        </div>
      )}
      {active.error && <p className="border-b px-2 py-1 text-destructive text-xs">{active.error}</p>}
      {draftsNotKept && <p className="border-b px-2 py-1 text-destructive text-xs">{tr("files.panel.draftsNotKept")}</p>}
      {active.media ? (
        <>
          {placeHeader}
          <MediaView key={active.media.url} path={path} media={active.media} onShowSource={mediaKind(path) === "svg" ? () => void store.switchView(path, true) : undefined} />
        </>
      ) : (
        <>
          <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1 text-xs" data-testid="file-path-header">
            <Breadcrumb path={path} cwd={cwd} onFolder={onFolder} />
            {md && (
              <div className="flex rounded-md bg-secondary p-0.5" role="group" aria-label={tr("files.panel.mdView")}>
                {(narrow ? (["source", "preview"] as const) : (["source", "preview", "split"] as const)).map((m) => (
                  <Button
                    key={m}
                    size="sm"
                    variant="ghost"
                    aria-pressed={view === m}
                    className={`max-md:h-11 pointer-coarse:h-11 ${view === m ? "bg-card shadow-xs hover:bg-card" : ""}`}
                    onClick={() => (store.setSourceOnly(undefined), setMdView(m), saveMdView(m))}
                    data-testid={`md-view-${m}`}
                  >
                    {m === "source" ? tr("files.panel.source") : m === "preview" ? tr("files.panel.preview") : tr("files.panel.split")}
                  </Button>
                ))}
              </div>
            )}
            {htmlToggle}
            {mediaKind(path) === "svg" && (
              <Button size="xs" variant="outline" disabled={isDirty(active)} onClick={() => void store.switchView(path, false)} className="max-md:h-11 pointer-coarse:h-11">
                {tr("files.artifact.show")}
              </Button>
            )}
            {repo && (
              <Button size="xs" variant="outline" aria-pressed={annotate} onClick={() => setAnnotate((a) => !a)} className="max-md:h-11 pointer-coarse:h-11" data-testid="editor-annotate">
                {tr("files.annotate.toggle")}
              </Button>
            )}
            {active.readOnly ? (
              <Badge variant="secondary" data-testid="editor-read-only">
                {tr("files.readOnly")}
              </Badge>
            ) : (
              <Button size="xs" className="max-md:h-11 pointer-coarse:h-11" disabled={!isDirty(active) || !!active.conflict} onClick={() => void save(path)} data-testid="editor-save">
                {tr("files.panel.save")}
              </Button>
            )}
            {place}
          </div>
          {annotateNotice && (
            <p className="border-b px-2 py-1 text-muted-foreground text-xs" role="status" data-testid="annotate-notice">
              {annotateNotice}
            </p>
          )}
          <div className="flex min-h-0 flex-1">
            <div className={`min-h-0 min-w-0 flex-1 flex-col ${view === "preview" || htmlPreview ? "hidden" : "flex"}`}>
              <CodeEditor
                key={path}
                store={store}
                path={path}
                doc={active.draft}
                viewRef={viewRef}
                onSend={onSend && ((state) => onSend(selectionMention(state, path, cwd)))}
                readOnly={active.readOnly}
                onSelect={(s) => (setSel(s), setSeq((n) => n + 1))}
                onChange={(draft) => update(path, (t) => ({ ...pin(t), draft }))}
                goto={goto?.path === path ? goto : undefined}
                onGoto={store.clearGoto}
                onSave={() => void save(path)}
                blame={repo && onOpenCommit ? { entries: annotate && blame?.path === path ? blame.entries : null, onOpen: (hash) => onOpenCommit(repo, hash) } : undefined}
              />
            </div>
            {htmlFrame}
            {md && view !== "source" && (
              <div
                tabIndex={0}
                aria-label={tr("files.panel.mdPreview")}
                data-testid="md-preview"
                className={`min-h-0 min-w-0 flex-1 overflow-auto px-4 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${view === "split" ? "border-l" : ""}`}
              >
                <FileBaseContext value={previewBase}>
                  <FileLinkContext value={onLink}>
                    <FileImageContext value={imageUrl}>
                      <MessageResponse mode="static" tableMaxHeight={0} {...FILE_LINK_PROPS}>
                        {previewDoc}
                      </MessageResponse>
                    </FileImageContext>
                  </FileLinkContext>
                </FileBaseContext>
              </div>
            )}
          </div>
          {menuShown && sel && onSend && (
            <SelectionMenu
              anchor={() => editorHeadRect(viewRef.current, sel.head)}
              source={() => viewRef.current?.dom ?? null}
              onDismiss={dismissMenu}
              actions={[
                { id: "add", label: tr("common.selection.addToChat"), icon: <MessageSquarePlusIcon />, title: tr("files.panel.sendSelectionTitle"), onSelect: () => viewRef.current && onSend(selectionMention(viewRef.current.state, path, cwd)) },
                {
                  id: "quote",
                  label: tr("session.quote.button"),
                  icon: <TextQuoteIcon />,
                  onSelect: () => {
                    const q = viewRef.current && selectionQuote(viewRef.current.state);
                    if (q) onSend(q);
                  },
                },
              ]}
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * One file as a main-area tab (GH-399): the editor of `path` on the shared store, the tab is an item (kept out of Files). On a reload the store has no tab yet: it reads the file.
 * `focusKey`: a new value focuses the editor with a fine pointer, else calls `onFocusTab` (the strip tab: no keyboard on a touch screen).
 */
export function FileTab({
  store,
  path,
  cwd,
  client,
  focusKey,
  onSend,
  onFolder,
  onLink,
  onMoveToFiles,
  onFocusTab,
  standalone,
  readOnly,
}: {
  store: EditorStore;
  path: string;
  cwd: string;
  client: Client;
  focusKey?: number;
  /** The session actions (Add to chat, reveal a folder, Move to Files) exist only in a session's file tab. */
  onSend?: (mention: string) => void;
  onFolder?: (dir: string) => void;
  onLink: (path: string, line?: number) => void;
  onMoveToFiles?: (path: string) => void;
  onFocusTab: () => void;
  /** A tab opened by path (GH-1112): no session behind it. `readOnly`: the file is outside the allowed folders. */
  standalone?: boolean;
  readOnly?: boolean;
}) {
  const tr = useT();
  const { tabs, error } = useEditorStore(store);
  const viewRef = useRef<EditorView>(undefined);
  const loaded = !!tabs[path];
  useEffect(() => {
    const t = store.get().tabs[path];
    // Reopen closed tab after Move to Files: the store tab is a Files tab again and must leave Files.
    if (t && readOnly && !t.readOnly) store.discard([path]); // restored before the grant was known: read it again, read-only
    if (!store.get().tabs[path]) void store.open(path, { cwd, item: true, ...(readOnly ? { readOnly } : {}) });
    else if (!t?.item) store.toItem(path);
  }, [path, !!readOnly]);
  useEffect(() => {
    if (!focusKey || !loaded) return;
    if (!window.matchMedia?.("(pointer: fine)").matches) return onFocusTab();
    let frames = 60;
    // Until it sticks and no modal dialog is left: a closing one keeps the page behind it inert and its focus trap pulls the focus back (GH-504).
    const focus = () => {
      const v = viewRef.current;
      v?.focus();
      if ((document.activeElement !== v?.contentDOM || document.querySelector("[aria-modal=true]")) && frames-- > 0) requestAnimationFrame(focus);
    };
    requestAnimationFrame(focus);
  }, [focusKey, loaded]);
  if (!loaded)
    return (
      <p className={cn("m-auto p-4 text-sm", error ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="file-tab-loading">
        {error ?? tr("files.loadingFile")}
      </p>
    );
  return (
    <FileEditor
      store={store}
      path={path}
      cwd={cwd}
      client={client}
      viewRef={viewRef}
      onSend={onSend}
      onFolder={onFolder}
      onLink={onLink}
      place={
        onMoveToFiles && (
          <Button size="icon-sm" variant="ghost" onClick={() => onMoveToFiles(path)} title={tr("files.panel.moveToFiles")} aria-label={tr("files.panel.moveToFiles")} className="max-md:size-11 pointer-coarse:size-11" data-testid="file-tab-to-files">
            <FolderInputIcon />
          </Button>
        )
      }
    />
  );
}

/**
 * A file tab opened by path (GH-1112): no session behind it. It asks the daemon first (`ensure`: inside the roots, granted, or the confirm), also after a reload,
 * because a grant lasts as long as the daemon. Cancel closes the tab.
 */
export function StandaloneFileTab({ ensure, onCancel, ...rest }: Omit<Parameters<typeof FileTab>[0], "standalone" | "readOnly"> & { ensure: (path: string) => Promise<Readable>; onCancel: () => void }) {
  const tr = useT();
  const [r, setR] = useState<Readable>();
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    let live = true;
    setR(undefined);
    void ensure(rest.path).then((x) => {
      if (!live) return;
      if ("cancelled" in x) cancel.current();
      else setR(x);
    });
    return () => void (live = false);
  }, [rest.path]);
  if (!r || "cancelled" in r)
    return (
      <p className="m-auto p-4 text-muted-foreground text-sm" role="status" data-testid="file-tab-loading">
        {tr("files.loadingFile")}
      </p>
    );
  if ("error" in r)
    return (
      <p className="m-auto p-4 text-destructive text-sm" role="status" data-testid="file-tab-loading">
        {r.error}
      </p>
    );
  return <FileTab {...rest} standalone readOnly={r.readOnly} />;
}

/** The file's path below `cwd` as folders (a click reveals one in the tree) and the file name. */
function Breadcrumb({ path, cwd, onFolder }: { path: string; cwd: string; onFolder?: (dir: string) => void }) {
  const tr = useT();
  const rel = relPath(path, cwd);
  const parts = rel.split(/[\\/]/).filter(Boolean);
  const base = rel === path ? "" : path.slice(0, path.length - rel.length);
  const sep = path.includes("\\") && !path.includes("/") ? "\\" : "/";
  const collapse = useNarrow() && parts.length > 4;
  // A standalone file tab (GH-1112) has no folder to reveal: the full path as text, cut at its start.
  if (!onFolder)
    return (
      <nav aria-label={tr("files.panel.breadcrumb")} className="min-w-0 max-md:basis-full md:flex-1" title={path}>
        <span className="block truncate text-left font-mono text-muted-foreground" dir="rtl">
          <bdi>{path}</bdi>
        </span>
      </nav>
    );
  // A file at the cwd root has no folders: its name alone would repeat the tab label. The spacer keeps the buttons right-aligned.
  if (parts.length === 1 && rel !== path) return <span className="md:flex-1" />;
  return (
    <nav aria-label={tr("files.panel.breadcrumb")} className="min-w-0 max-md:basis-full md:flex-1" title={path}>
      <ol className="flex min-w-0 items-center font-mono text-muted-foreground">
        {parts.map((part, i) => {
          const last = i === parts.length - 1;
          // A narrow screen keeps the first and last folder and the file; the folders between become one "…".
          if (collapse && i > 0 && i < parts.length - 2)
            return i === 1 ? (
              <li key={i} className="flex shrink-0 items-center" title={parts.slice(1, -2).join(sep)}>
                <span aria-hidden>…</span>
                <ChevronRightIcon className="mx-0.5 size-3 shrink-0 text-faint" aria-hidden />
              </li>
            ) : null;
          return (
            <li key={i} className={`flex items-center ${last ? "min-w-[6ch] shrink" : "min-w-0 shrink-[1000] overflow-hidden"}`}>
              {last ? (
                <span className="flex min-w-0 items-center gap-1 text-foreground" aria-current="page">
                  <FileIcon path={path} className="size-4 shrink-0" />
                  <span className="truncate">{part}</span>
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    className="min-w-0 max-w-[16ch] truncate rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11"
                    onClick={() => onFolder(base + parts.slice(0, i + 1).join(sep))}
                  >
                    {part}
                  </button>
                  <ChevronRightIcon className="mx-0.5 size-3 shrink-0 text-faint" aria-hidden />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}


/** `readOnly`, `tabbable` (content reachable by Tab) and `line` (first line shown) serve the popup viewer; the files tab sets none. */
export function CodeEditor({
  path,
  doc,
  viewRef,
  onChange,
  onSave,
  onSend,
  onSelect,
  readOnly,
  tabbable,
  line,
  goto,
  onGoto,
  store,
  blame,
}: {
  path: string;
  doc: string;
  /** Annotate (GH-564): the gutter's entries (null: no gutter) and the click on a commit. */
  blame?: { entries: BlameEntry[] | null; onOpen: (hash: string) => void };
  /** The shared editor store: the view parks its state (cursor, undo history) here on unmount and takes it back on mount. */
  store?: EditorStore;
  viewRef: RefObject<EditorView | undefined>;
  onChange: (doc: string) => void;
  onSave: () => void;
  onSend?: (state: EditorState) => void;
  /** The main selection after each change of it or of the document (undefined when empty). */
  onSelect?: (sel: EditorSel | undefined) => void;
  readOnly?: boolean;
  tabbable?: boolean;
  line?: number;
  /** The cursor goes to this line when `key` changes (or on mount); `onGoto` then clears it. */
  goto?: { line: number; key: number };
  onGoto?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const reported = useRef(doc);
  const cb = useRef({ onChange, onSave, onSend, onSelect });
  cb.current = { onChange, onSave, onSend, onSelect };
  const open = useRef(blame?.onOpen);
  open.current = blame?.onOpen;

  const dark = useDark();

  useEffect(() => {
    // One state per tab outlives its views: Files tab and file dialog share it through the store. The compartments are module-level
    // because a parked state holds them; the wiring (keys, change listener) is reconfigured to this mount's callbacks.
    const wiring = () => [
      Prec.high(keymap.of(editorKeys({ onSave: () => cb.current.onSave(), onSend: cb.current.onSend && ((s) => cb.current.onSend?.(s)) }))),
      EditorView.updateListener.of((u) => {
        if (u.selectionSet || u.docChanged) {
          const m = u.state.selection.main;
          cb.current.onSelect?.(m.empty ? undefined : { from: m.from, to: m.to, head: m.head });
        }
        if (!u.docChanged) return;
        reported.current = docText(u.state);
        cb.current.onChange(reported.current);
      }),
    ];
    const parkedState = readOnly ? undefined : store?.takeParked(path);
    const v = new EditorView({
      parent: host.current!,
      ...(parkedState
        ? { state: parkedState }
        : {
            doc,
            extensions: [
              basicSetup,
              blameBase,
              lineBreaks(doc),
              wiringC.of(wiring()),
              languageC.of([]),
              chrome,
              darkC.of(EditorView.darkTheme.of(dark)),
              readOnly ? EditorState.readOnly.of(true) : [],
              tabbable ? EditorView.contentAttributes.of({ tabindex: "0", "aria-label": `${baseName(path)}, read-only` }) : [],
            ],
          }),
    });
    // The restored view starts at line 1: scroll to the restored cursor.
    if (parkedState) v.dispatch({ effects: [wiringC.reconfigure(wiring()), darkC.reconfigure(EditorView.darkTheme.of(dark)), EditorView.scrollIntoView(v.state.selection.main.head, { y: "center" })] });
    view.current = viewRef.current = v;
    if (line && !parkedState) {
      const l = v.state.doc.line(Math.min(line, v.state.doc.lines));
      v.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: "start" }) });
    }
    let live = true;
    loadLanguage(path)?.then((l) => live && v.dispatch({ effects: languageC.reconfigure(l) }));
    return () => {
      live = false;
      if (!readOnly) store?.park(path, v.state);
      v.destroy();
      if (viewRef.current === v) viewRef.current = undefined;
    };
  }, [path]);

  useEffect(() => {
    const v = view.current;
    if (!v || !goto) return;
    const l = v.state.doc.line(Math.max(1, Math.min(goto.line, v.state.doc.lines)));
    v.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: "center" }) });
    v.focus();
    onGoto?.();
  }, [goto?.key]);

  // Annotate: after a remount too (the parked state keeps its markers, the host passes the current entries).
  const entries = blame?.entries ?? null;
  useEffect(() => {
    const v = view.current;
    if (v && !readOnly) v.dispatch({ effects: blameEffects(v.state.doc, entries, (h) => open.current?.(h)) });
  }, [entries, path]);

  useEffect(() => view.current?.dispatch({ effects: darkC.reconfigure(EditorView.darkTheme.of(dark)) }), [dark]);

  // A reload from disk (clean tab or "Reload from disk").
  useEffect(() => {
    const v = view.current;
    if (!v || doc === reported.current) return;
    reported.current = doc;
    v.dispatch(replaceDoc(v.state, doc));
  }, [doc]);

  // 16px on narrow screens: iOS zooms into smaller focused text.
  return <div ref={host} className="min-h-0 flex-1 overflow-hidden text-base lg:text-[13px]" data-testid="code-editor" />;
}
