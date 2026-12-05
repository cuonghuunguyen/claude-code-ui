<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ConnectionStatus } from "@web/client.ts";
  import type { RepoList } from "@web/repo-choice.ts";
  import type { GitRepo } from "@claude-ui/protocol";
  import type { EditorStore } from "@web/editor-store.ts";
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
    headerEnd?: Snippet;
    /** Run the editor sync (disk watch, reload on change) for the store. App turns it off for every view and runs one `EditorSync` itself: fs.watch replaces the watch set per connection. */
    sync?: boolean;
  }

  let { client, status, cwd, side, sideLabel, onSend, onCopy, onViewer, onShowChanges, onFindInFiles, repos, onShowGraph, onOpenCommit, openPath, openLine, openFocus, onOpened, watch, showTree, onToggleTree, gitStamp, visible, editors, surface, suspended, onPopOut, onOpenInFiles, onOpenTab, onItem, revealPath, onRevealed, headerEnd, sync }: Props = $props();
  void [client, status, cwd, side, sideLabel, onSend, onCopy, onViewer, onShowChanges, onFindInFiles, repos, onShowGraph, onOpenCommit, openPath, openLine, openFocus, onOpened, watch, showTree, onToggleTree, gitStamp, visible, editors, surface, suspended, onPopOut, onOpenInFiles, onOpenTab, onItem, revealPath, onRevealed, headerEnd, sync];
</script>

<div data-stub="files-panel"></div>
