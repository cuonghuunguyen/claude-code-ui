<script lang="ts">
  // File tree and CodeMirror editor tabs (docs/spec.md "Layout", "Editor"). Files are read and saved through the daemon.
  // Tabs are keyed by absolute path and kept across sessions; the panel shows those inside `cwd`. `onSend` gets an `@path#lines` mention.
  // `openPath` (quick open) opens that file in a tab, then `onOpened` clears it.
  // `watch`: more paths for this connection's fs.watch list (fs.watch replaces it), e.g. the changes tab's files.
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import ChevronsDownUpIcon from "@lucide/svelte/icons/chevrons-down-up";
  import ExternalLinkIcon from "@lucide/svelte/icons/external-link";
  import LocateFixedIcon from "@lucide/svelte/icons/locate-fixed";
  import Maximize2Icon from "@lucide/svelte/icons/maximize-2";
  import RotateCwIcon from "@lucide/svelte/icons/rotate-cw";
  import SquareArrowOutUpRightIcon from "@lucide/svelte/icons/square-arrow-out-up-right";
  import { untrack, type Snippet } from "svelte";
  import { LOCAL_SIDE, type GitRepo } from "@claude-ui/protocol";
  import { loadListWidth, saveListWidth } from "@web/changes-panel-prefs.ts";
  import type { ConnectionStatus } from "@web/client.ts";
  import { createEditorStore, type EditorStore } from "@web/editor-store.ts";
  import { entryMention, isDirty, pin } from "@web/files.ts";
  import { TREE_BESIDE_PX, TREE_WIDTH_KEY } from "@web/files-panel-editor.ts";
  import { trapTab } from "@web/focus-trap.ts";
  import { cn } from "@web/lib/utils";
  import { canOpenSide, externalEntries } from "@web/open-external-menu.ts";
  import { baseName, inDir, relPath } from "@web/paths.ts";
  import { count, tipMiddleClick } from "@web/recommendations.ts";
  import type { RepoList } from "@web/repo-choice.ts";
  import { ITEM, POPUP } from "@web/session-action.ts";
  import { openContextMenuFromKey } from "@web/tab-menu.ts";
  import FileIcon from "@/components/app/file-icon.svelte";
  import { Button } from "@/components/ui/button";
  import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
  import ListResizer from "@/git/changes-panel-list-resizer.svelte";
  import { OpenExternalContext } from "@/lib/context";
  import { containerWidth } from "@/lib/runes/container-width.svelte";
  import { editorStore, editorSync } from "@/lib/runes/editor-store.svelte";
  import { locale as localeRune, t } from "@/lib/runes/i18n.svelte";
  import FileEditor from "./files-panel-file-editor.svelte";
  import FileTree from "./file-tree.svelte";
  import type { FileTreeHandle } from "./file-tree.types.ts";
  import TimelinePanel from "./timeline-panel.svelte";
  import type { Client } from "./files-panel.types.ts";

  interface Props {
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
    /** "dialog": the file dialog's body (lists tabs of files outside `cwd` too, no sync, no Expand). */
    surface?: "panel" | "dialog";
    /** The file dialog is open: the tabs show but no editor mounts, so a tab has one EditorView at a time. */
    suspended?: boolean;
    /** Expand: the file dialog opens on the shared state. */
    onExpand?: () => void;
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
    headerEnd?: Snippet;
    /** Run the editor sync (disk watch, reload on change) for the store. App turns it off for every view and runs one `EditorSync` itself: fs.watch replaces the watch set per connection. */
    sync?: boolean;
  }

  let { client, status, cwd, side, sideLabel, onSend, onCopy, onViewer, onShowChanges, onFindInFiles, repos, onShowGraph, onOpenCommit, openPath, openLine, openFocus, onOpened, watch = [], showTree, onToggleTree, gitStamp, visible = true, editors, surface = "panel", suspended, onExpand, onOpenInFiles, onOpenTab, onItem, revealPath, onRevealed, headerEnd, sync = true }: Props = $props();

  const loc = localeRune(); // keys the FileTree: its texts come from helpers that read the module language
  const openExtRef = OpenExternalContext.get();
  const openExt = $derived(openExtRef.current);
  const external = $derived(!side || canOpenSide(side) ? openExt : undefined);
  const own = untrack(() => (editors ? undefined : createEditorStore(() => client)));
  const store = $derived((editors ?? own)!);
  const snap = editorStore(() => store);
  const tabs = $derived(snap.current.tabs);
  const activePath = $derived(snap.current.activePath);
  const recent = $derived(snap.current.recent);
  const gitNudge = $derived(snap.current.gitNudge);
  const error = $derived(snap.current.error);
  const loading = $derived(snap.current.loading);
  let treeKey = $state(0);
  let filtering = $state(false);
  let tree = $state<FileTreeHandle | undefined>();
  const dialog = $derived(surface === "dialog");
  const open = (path: string, opts: { preview?: boolean; line?: number; focusEditor?: boolean } = {}) => (store.get().tabs[path]?.item ? onItem?.(path) : store.open(path, { cwd, ...opts }));

  $effect(() => {
    const p = openPath;
    if (!p) return;
    untrack(() => {
      void open(p, { line: openLine, focusEditor: openFocus });
      onOpened?.();
    });
  });

  const paths = $derived(Object.keys(tabs));
  editorSync(
    untrack(() => store),
    untrack(() => client),
    () => status,
    () => watch,
    () => !dialog && sync,
  );

  const openLink = (path: string, line?: number) => void open(path, { line });
  const shown = $derived(paths.filter((p) => !tabs[p]!.item && (inDir(p, cwd) || (dialog && tabs[p]!.outside))));
  // The store has one global activePath: a view whose folder does not own it shows the file of this folder that was active last (`recent`, persisted).
  const recentShown = $derived(recent.find((p) => shown.includes(p)));
  const active = $derived(activePath && shown.includes(activePath) ? tabs[activePath] : tabs[recentShown ?? shown[0]!]);
  // Becoming visible makes the shown file the active one, so Expand and save act on it.
  $effect(() => {
    const v = visible;
    const p = active?.path;
    untrack(() => {
      if (v && !dialog && p && store.get().activePath !== p) store.setActive(p);
    });
  });
  let rootEl = $state<HTMLDivElement | null>(null);
  let treeColumn = $state<HTMLDivElement | null>(null);
  let filesButton = $state<HTMLButtonElement | null>(null);
  const width = containerWidth(() => rootEl);
  /** Unmeasured counts as wide, like useNarrow without matchMedia. */
  const wide = $derived(width.current === undefined || width.current >= TREE_BESIDE_PX);
  let treeWidth = $state(loadListWidth(TREE_WIDTH_KEY));
  // Below the threshold the tree is a drawer: open (whatever its state) while no file shows, closed when one appears. The Files button and a change of `showTree` (Toggle file tree, Ctrl+\) flip it; it never writes `showTree`.
  let drawer = $state(false);
  let lastShowTree = untrack(() => showTree);
  let undoing = false;
  $effect(() => {
    const st = showTree;
    untrack(() => {
      if (lastShowTree === st) return;
      lastShowTree = st;
      if (undoing) return void (undoing = false);
      if (wide) return;
      drawer = !drawer;
      // The app flipped its kept "tree shown" setting, which is the beside layout's: flip it back (the drawer has its own state).
      undoing = true;
      onToggleTree();
    });
  });
  // Back to the beside layout: the drawer starts closed the next time the panel is narrow.
  $effect(() => {
    if (wide) drawer = false;
  });
  // No file open: the tree takes the whole panel (both layouts); with a file it is beside the editor, or a drawer over it when narrow.
  const empty = $derived(!active);
  const treeShown = $derived(wide ? showTree : drawer || empty);
  const overlay = $derived(treeShown && !wide && !empty);
  const closeDrawer = (refocus?: boolean) => {
    drawer = false;
    if (refocus) filesButton?.focus();
  };
  let drawerEl = $state<HTMLDivElement | null>(null);
  /** A breadcrumb folder opened the drawer: the tree reveals that folder, not the active file. */
  let folderReveal = false;
  // The first file to show (opened from anywhere) puts the drawer away: it is open on its own only while no file shows.
  $effect(() => {
    if (!empty) drawer = false;
  });
  $effect(() => {
    if (!overlay) return;
    untrack(() => {
      drawerEl?.focus();
      if (folderReveal) folderReveal = false;
      else if (activePath) void tree?.reveal(activePath, true);
    });
  });
  const toggleTree = () => (wide ? onToggleTree() : (drawer = !drawer));

  /** Breadcrumb folder: show the tree, then reveal the folder in it. */
  function revealFolder(dir: string, isDir = true) {
    if (!wide) {
      folderReveal = true;
      drawer = true;
    } else if (!showTree) onToggleTree();
    requestAnimationFrame(() => (folderToReveal = { dir, isDir }));
  }
  /** A breadcrumb folder waiting for the tree: the host may show the tree later than one frame after the click. */
  let folderToReveal = $state<{ dir: string; isDir: boolean }>();
  $effect(() => {
    const r = folderToReveal;
    if (!r || !tree) return;
    folderToReveal = undefined;
    untrack(() => void tree!.reveal(r.dir, true, r.isDir));
  });
  // Reveal in Files (GH-399): the tree shows the file of a tab.
  // Keyed on the number alone: the same request handed in again as a new object does not reveal twice.
  const revealSeq = $derived(revealPath?.seq);
  $effect(() => {
    void revealSeq;
    untrack(() => {
      if (!revealPath) return;
      revealFolder(revealPath.path, !!revealPath.dir);
      onRevealed?.();
    });
  });
</script>

{#snippet treeNav()}
  <nav class="flex min-h-0 flex-1 flex-col overflow-auto py-1 font-mono text-xs" id="file-tree" data-testid="file-tree" data-part="file-tree" aria-label={t("files.panel.tree")}>
    {#key `${cwd}\u0000${loc.locale}`}
      <FileTree
        bind:this={tree}
        {client}
        {cwd}
        {side}
        {sideLabel}
        activePath={active?.path}
        reloadKey={treeKey}
        {gitStamp}
        visible={visible && !suspended && treeShown}
        {gitNudge}
        onFilter={(f: boolean) => (filtering = f)}
        {onCopy}
        onViewer={dialog ? undefined : onViewer}
        onOpenTab={onOpenTab && ((p: string) => (inDir(p, cwd) ? onOpenTab(p) : undefined))}
        {onShowChanges}
        {onFindInFiles}
        {repos}
        {onShowGraph}
        onMention={(es) => onSend(entryMention(es, cwd))}
        onReload={() => (treeKey += 1)}
        onChanged={store.nudge}
        onMoved={store.moved}
        onDeleted={store.deleted}
        dirtyUnder={(path: string) => Object.values(store.get().tabs).filter((tab) => isDirty(tab) && inDir(tab.path, path)).length}
        onOpen={(path, o) => (overlay && (drawer = false), void open(path, { preview: !o.pinned, focusEditor: o.focusEditor }))}
      />
    {/key}
  </nav>
{/snippet}

<!-- Timeline (GH-565): under the tree, in the column and in the drawer; not in the file dialog (its viewer would nest in the dialog). -->
{#snippet timeline()}
  {#if !dialog}
    <TimelinePanel {client} {cwd} path={active?.path} {repos} stamp={`${gitNudge}:${gitStamp ?? ""}:${active?.mtime ?? ""}`} dirty={!!active && isDirty(active)} mtime={active?.mtime} />
  {/if}
{/snippet}

{#snippet tabButton()}
  {#if active && onOpenTab && inDir(active.path, cwd)}
    <Button size="icon-sm" variant="ghost" onclick={() => (onOpenTab(active.path), tipMiddleClick())} title={t("files.openInTab")} aria-label={t("files.openInTab")} class="max-md:size-11 pointer-coarse:size-11" data-testid="open-in-tab">
      <ExternalLinkIcon />
    </Button>
  {/if}
{/snippet}

<!-- Expand in the Files tab, Open in editor in the file dialog (for a file inside `cwd`): the file view's way to the other place. -->
{#snippet place()}
  {#if dialog}
    {@render tabButton()}
    {#if active && inDir(active.path, cwd) && onOpenInFiles}
      <Button size="sm" variant="ghost" onclick={onOpenInFiles} class="max-md:h-11 pointer-coarse:h-11" data-testid="open-in-editor">
        <SquareArrowOutUpRightIcon /> {t("files.panel.openInEditor")}
      </Button>
    {/if}
  {:else}
    {@render tabButton()}
    {#if onExpand}
      <Button size="icon-sm" variant="ghost" onclick={onExpand} title={t("files.panel.expand")} aria-label={t("files.panel.expandLong")} class="max-md:size-11 pointer-coarse:size-11" data-testid="files-popout">
        <Maximize2Icon />
      </Button>
    {/if}
  {/if}
{/snippet}

<div bind:this={rootEl} class="@container flex min-h-0 flex-1 flex-col" data-testid="files-panel" data-part="files-panel" data-layout={wide ? "beside" : "drawer"}>
  <div class="flex items-center gap-1 border-b px-2 py-1 text-xs">
    <Button bind:ref={filesButton} size="xs" variant="ghost" onclick={toggleTree} class="max-md:h-11 pointer-coarse:h-11" aria-expanded={treeShown} aria-controls="file-tree" data-testid="toggle-tree">
      {#if treeShown}<ChevronDownIcon />{:else}<ChevronRightIcon />{/if}
      {t("files.title")}
    </Button>
    {#if treeShown}
      <Button
        size="xs"
        variant="ghost"
        class="ml-auto max-md:size-11 pointer-coarse:size-11"
        onclick={() => tree?.collapseAll()}
        disabled={filtering}
        title={t("files.panel.collapseAll")}
        aria-label={t("files.panel.collapseAll")}
        data-testid="tree-collapse-all"
      >
        <ChevronsDownUpIcon />
      </Button>
      <Button
        size="xs"
        variant="ghost"
        class="max-md:size-11 pointer-coarse:size-11"
        onclick={() => active && void tree?.reveal(active.path, true)}
        disabled={!active}
        title={t("files.panel.reveal")}
        aria-label={t("files.panel.reveal")}
        data-testid="tree-reveal"
      >
        <LocateFixedIcon />
      </Button>
    {/if}
    <Button size="xs" variant="ghost" class={`${treeShown ? "" : "ml-auto "}max-md:size-11 pointer-coarse:size-11`} onclick={() => (treeKey += 1)} title={t("files.panel.reloadTree")} aria-label={t("files.panel.reloadTree")}>
      <RotateCwIcon />
    </Button>
    {@render headerEnd?.()}
  </div>
  {#if error}<p class="px-2 py-1 text-destructive text-xs">{error}</p>{/if}
  <div class={cn("relative flex min-h-0 flex-1", empty && treeShown ? "flex-col" : "flex-row")}>
    {#if wide && treeShown}
      <div
        bind:this={treeColumn}
        class={cn("flex min-h-0 flex-col", empty ? "flex-1" : cn("shrink-0 border-r", !treeWidth && "w-50 @2xl:w-60"))}
        style={!empty && treeWidth ? `width: min(${treeWidth}px, calc(100% - 240px))` : undefined}
      >
        {@render treeNav()}
        {@render timeline()}
      </div>
    {/if}
    {#if wide && treeShown && !empty}
      <ListResizer bind:list={treeColumn} width={treeWidth} onResize={(w) => ((treeWidth = w), saveListWidth(w, TREE_WIDTH_KEY))} label={t("files.panel.resizeTree")} testId="files-tree-resizer" />
    {/if}
    {#if overlay}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="absolute inset-0 z-10 bg-overlay/40" onclick={() => closeDrawer(true)} data-testid="file-tree-scrim"></div>
    {/if}
    <!-- Narrow: one container, so the tree keeps its folders and filter while the drawer is closed (hidden, not unmounted) or no file is open (it then fills the panel). -->
    {#if !wide}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
      <div
        bind:this={drawerEl}
        hidden={!treeShown}
        tabindex={empty ? undefined : -1}
        role={empty ? undefined : "region"}
        aria-label={empty ? undefined : t("files.panel.tree")}
        class={cn("flex flex-col outline-none", empty ? "min-h-0 flex-1" : "absolute inset-y-0 left-0 z-20 w-[min(320px,85%)] border-r bg-card shadow-floating ring-[0.5px] ring-foreground/15")}
        data-testid={empty ? undefined : "file-tree-drawer"}
        onkeydown={(e) => {
          if (!overlay) return;
          if (e.key === "Escape" && !e.defaultPrevented) return (e.preventDefault(), closeDrawer(true));
          trapTab(e);
        }}
      >
        {@render treeNav()}
        {@render timeline()}
      </div>
    {/if}
    <div inert={overlay} class={cn("flex min-h-0 min-w-0 flex-col", empty && treeShown ? "flex-none" : "flex-1")}>
      {#if shown.length > 0}
        <div class="flex h-9 shrink-0 overflow-x-auto border-b bg-card text-xs max-md:h-auto" role="tablist" aria-label={t("files.panel.editorTabs")}>
          {#each shown as p (p)}
            {@const tab = tabs[p]!}
            <ContextMenu>
              <ContextMenuTrigger>
                {#snippet child({ props })}
                  <div
                    {...props}
                    role="tab"
                    tabindex="-1"
                    aria-selected={tab === active}
                    data-testid="editor-tab"
                    class={cn("flex shrink-0 items-center gap-1.5 pl-2 text-muted-foreground hover:bg-accent hover:text-foreground", tab === active && "bg-secondary text-foreground")}
                    title={p}
                    onkeydown={(e: KeyboardEvent & { currentTarget: HTMLElement }) => {
                      openContextMenuFromKey(e, e.currentTarget);
                      if (!e.defaultPrevented) props.onkeydown?.(e);
                    }}
                  >
                    <button
                      class={cn("flex items-center gap-1.5 py-1.5 max-md:min-h-11 max-md:min-w-11", tab.preview && "italic")}
                      aria-label={tab.preview ? t("files.panel.previewTab", { name: baseName(p) }) : undefined}
                      onclick={() => store.setActive(p)}
                      ondblclick={() => store.update(p, pin)}
                      onauxclick={(e) => e.button === 1 && (e.preventDefault(), store.close(p))}
                    >
                      <FileIcon path={p} class="size-4 shrink-0" />
                      <span>
                        {baseName(p)}{#if isDirty(tab)}<span aria-label={t("files.panel.unsaved")}>{" ●"}</span>{/if}{#if tab.conflict}<span class="text-warning">{" !"}</span>{/if}
                      </span>
                    </button>
                    <button
                      class="grid size-6 shrink-0 place-items-center rounded-sm text-muted-foreground hover:text-foreground max-md:size-11 pointer-coarse:size-11"
                      onclick={() => store.close(p)}
                      aria-label={t("files.panel.closeTab", { name: baseName(p) })}
                    >
                      ×
                    </button>
                  </div>
                {/snippet}
              </ContextMenuTrigger>
              <ContextMenuContent positionerClass="z-50" side="right" align="start" sideOffset={2} alignOffset={-5} collisionPadding={5} class={POPUP} data-testid="editor-tab-menu">
                {#if onOpenTab && inDir(p, cwd)}
                  <ContextMenuItem class={ITEM} data-testid="editor-tab-menu-openTab" onclick={() => onOpenTab(p)}>
                    {t("files.openInTab")}
                  </ContextMenuItem>
                {/if}
                <ContextMenuItem class={ITEM} data-testid="editor-tab-menu-close" onclick={() => store.close(p)}>
                  {t("files.close")}
                </ContextMenuItem>
                {#if onCopy}
                  <ContextMenuItem class={ITEM} data-testid="editor-tab-menu-copyPath" onclick={() => (count("copyPath"), onCopy(p, "path"))}>
                    {t("files.menu.copyPath")}
                  </ContextMenuItem>
                  <ContextMenuItem class={ITEM} data-testid="editor-tab-menu-copyRel" onclick={() => onCopy(relPath(p, cwd), "relative path")}>
                    {t("files.menu.copyRel")}
                  </ContextMenuItem>
                {/if}
                {#if external}
                  {#each externalEntries({ isDir: false, editors: external.editors, local: !side || side === LOCAL_SIDE }) as x (x.id)}
                    <ContextMenuItem class={ITEM} data-testid={`editor-tab-menu-${x.testId}`} title={x.title} onclick={() => external.run(p, x.how, cwd)}>
                      {x.label}
                    </ContextMenuItem>
                  {/each}
                {/if}
              </ContextMenuContent>
            </ContextMenu>
          {/each}
        </div>
      {/if}
      {#if loading && active}
        <!-- The editor stays mounted (undo history, cursor, scroll) while another file loads. -->
        <p class="shrink-0 border-b px-2 py-1 text-muted-foreground text-xs" role="status" data-testid="file-loading">
          {t("files.loadingFile")}
        </p>
      {/if}
      {#if suspended}
        <p class="m-auto p-4 text-muted-foreground text-sm" role="status" data-testid="files-suspended">
          {t("files.panel.inDialog")}
        </p>
      {:else if loading && !active}
        <p class="m-auto p-4 text-muted-foreground text-sm" role="status" data-testid="file-loading">
          {t("files.loadingFile")}
        </p>
      {:else if active}
        <FileEditor {store} path={active.path} {cwd} {client} viewRef={store.view} {onSend} onFolder={revealFolder} onLink={openLink} {place} {repos} {onOpenCommit} />
      {:else if !treeShown}
        <p class="m-auto p-4 text-muted-foreground text-sm" data-testid="files-empty">{t("files.panel.openFromTree")}</p>
      {/if}
    </div>
  </div>
</div>
