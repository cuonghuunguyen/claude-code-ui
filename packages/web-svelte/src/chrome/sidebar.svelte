<script lang="ts">
  import type { SessionListItem, Worktree, SessionState } from "@claude-ui/protocol";
  import type { QuickCompactGate } from "@web/store.ts";
  import type { CleanupScope } from "@web/cleanup.ts";
  import type { SessionAction } from "@web/session-action.ts";

  interface Props {
    list: SessionListItem[];
    /** Known project cwds from the daemon, newest first; a project with no session still gets a group. */
    projects: string[];
    /** Git worktrees of each project (session.list); a repository with linked ones shows a row per worktree. */
    worktrees?: Record<string, Worktree[]>;
    /** Repository key of each project with an origin (session.list `origins`) and the Side ids in the daemon's order: the projects of one repository merge into one group. */
    origins?: Record<string, string>;
    sideOrder?: string[];
    /** Live state of a session, falling back to its list state. */
    state: (s: SessionListItem) => SessionState;
    /** Quick compact gate of a session (store.ts quickCompactGate). */
    compactGate?: (s: SessionListItem) => QuickCompactGate | undefined;
    /** Title still a placeholder after a prompt (GH-133): the row shows a skeleton. */
    titleLoading?: (s: SessionListItem) => boolean;
    unread: Set<string>;
    activeId?: string;
    onOpen: (id: string) => void;
    /** New session in this project or worktree, without a directory picker. */
    onNew: (cwd: string) => void;
    /** Removes the project from the list; files stay. `all`: every project of a merged group (the group header's Remove). */
    onRemove: (cwd: string, all?: string[]) => void;
    /** New worktree in the project's repository: the Create worktree modal; `quick`: Shift+click or menu "New worktree", at once with a generated name. */
    onNewWorktree?: (cwd: string, quick: boolean) => void;
    /** Remove a linked worktree inside the roots that is not locked (the app confirms first). */
    onRemoveWorktree?: (project: string, path: string) => void;
    /** Pointer enter or focus on a worktree's trash button: the app reads its status ahead (GH-463). */
    onWarmWorktree?: (project: string, path: string) => void;
    /** This page removes the worktree now (the list's `removing` flag covers other clients and reloads). */
    removing?: (path: string) => boolean;
    /** Opens the Clean up dialog (GH-377) for a project's repository or a coordinator's workers. */
    onCleanUp?: (scope: CleanupScope) => void;
    /** "Change name and icon…" of a project (GH-515). */
    onEditProject?: (cwd: string) => void;
    /** Opens the Project settings dialog of a project. */
    /** `side`: the Side title of the project, in a merged group, for the dialog title. */
    onProjectSettings?: (cwd: string, side?: string) => void;
    onOpenProject: () => void;
    /** Session whose row shows the title editor. */
    renaming?: string;
    /** The editor was opened from a menu (RenameInput `fromMenu`). */
    renamingFromMenu?: boolean;
    onAction: (id: string, a: SessionAction) => void;
    /** New title, or undefined when the edit was cancelled. */
    onRenamed: (id: string, title: string | undefined) => void;
    /** `/resume` (GH-100): each new `seq` puts `text` into the search box, focuses it and puts the caret at the end. */
    search?: { text: string; seq: number };
    /** Reveal in sidebar (tab menu, GH-359): each new value runs Select active session with focus. */
    reveal?: number;
    /** Sessions with an open tab (Close tab in the row menu). */
    openTabs?: ReadonlySet<string>;
    /** Close finished / Remove closed workers of a coordinator: the worker ids (the app confirms removals). */
    onWorkers?: (ids: string[], action: "close" | "remove", coordinator: { id: string; title: string }) => void;
    /** Copy path of a project or worktree row; the app copies and toasts. */
    onCopy?: (text: string, what: string) => void;
    /** Archive idle sessions older than `days` in `where` (a project or worktree name); the app confirms first. */
    onArchiveIdle?: (ids: string[], where: string, days: number) => void;
  }

  let { list, projects, worktrees, origins, sideOrder, state, compactGate, titleLoading, unread, activeId, onOpen, onNew, onRemove, onNewWorktree, onRemoveWorktree, onWarmWorktree, removing, onCleanUp, onEditProject, onProjectSettings, onOpenProject, renaming, renamingFromMenu, onAction, onRenamed, search, reveal, openTabs, onWorkers, onCopy, onArchiveIdle }: Props = $props();
  void [list, projects, worktrees, origins, sideOrder, state, compactGate, titleLoading, unread, activeId, onOpen, onNew, onRemove, onNewWorktree, onRemoveWorktree, onWarmWorktree, removing, onCleanUp, onEditProject, onProjectSettings, onOpenProject, renaming, renamingFromMenu, onAction, onRenamed, search, reveal, openTabs, onWorkers, onCopy, onArchiveIdle];
</script>

<div data-stub="sidebar"></div>
