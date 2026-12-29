<script lang="ts">
  // Sidebar session list: one collapsible group per known project (per repository), its worktrees as collapsible rows; search by title, project name or branch.
  import { tick, untrack } from "svelte";
  import type { Engine, SessionListItem, SessionState, Worktree } from "@claude-ui/protocol";
  import { LOCAL_SIDE } from "@claude-ui/protocol";
  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import ChevronsDownUpIcon from "@lucide/svelte/icons/chevrons-down-up";
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import FolderPlusIcon from "@lucide/svelte/icons/folder-plus";
  import GitBranchIcon from "@lucide/svelte/icons/git-branch";
  import GitBranchPlusIcon from "@lucide/svelte/icons/git-branch-plus";
  import HouseIcon from "@lucide/svelte/icons/house";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import LocateFixedIcon from "@lucide/svelte/icons/locate-fixed";
  import LockIcon from "@lucide/svelte/icons/lock";
  import SquarePenIcon from "@lucide/svelte/icons/square-pen";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import UsersIcon from "@lucide/svelte/icons/users";
  import XIcon from "@lucide/svelte/icons/x";
  import { cn } from "@web/lib/utils";
  import type { CleanupScope } from "@web/cleanup.ts";
  import { ringLocate } from "@web/locate.ts";
  import { count, offer, scrolledFar, seen } from "@web/recommendations.ts";
  import type { SessionAction } from "@web/session-action.ts";
  import { addTag, parseSessionQuery, type FilterTag, type ParsedQuery } from "@web/session-filters.ts";
  import { attentionOnly, attentionWorkers, byDay, classicGroup, collapseKeys, displayTitle, groupByCwd, groupKey, isWorkerKey, limitSessions, loadCollapsed, loadExpandedWorkers, loadSidebarView, MORE, needsAttention, nestWorkers, projectCwd, removableWorktree, revealKeys, rowKey, saveCollapsed, saveExpandedWorkers, saveSidebarView, SHOWN, sortGroups, timeAgo, VIEW_EVENT, workerKey, worktreeName, type FilterContext, type MergeContext, type SessionGroup, type SidebarView, type WorktreeRow } from "@web/sessions.ts";
  import { groupEntries, groupSessions, idleTargets, workerCounts, workerEntries } from "@web/sidebar-menus.ts";
  import type { QuickCompactGate } from "@web/store.ts";
  import { projectName } from "@web/tabs.ts";
  import SideIcon from "@/components/app/sides-side-icon.svelte";
  import SideStatusLine from "@/components/app/sides-side-status-line.svelte";
  import SideBadge from "@/components/app/sides.svelte";
  import type { Attrs } from "@/components/ui/_attrs";
  import { Button } from "@/components/ui/button";
  import { SideLabel, SideState } from "@/lib/context";
  import { labels } from "@/lib/runes/labels.svelte";
  import { locale, t } from "@/lib/runes/i18n.svelte";
  import { shakeToLocate } from "@/lib/runes/locate.svelte";
  import { narrow } from "@/lib/runes/narrow.svelte";
  import IconButton from "./tabs-bar-icon-button.svelte";
  import ProjectAvatar from "./tabs-bar-project-avatar.svelte";
  import SessionSearch from "./session-search.svelte";
  import { emptySearch, lastSegment, OVERLAY, PAD, type Depth } from "./sidebar.ts";
  import SidebarOptions from "./sidebar-options.svelte";
  import SessionRow from "./sidebar-session-row.svelte";
  import AssistantGroup from "./sidebar-assistant-group.svelte";
  import RowContextMenu from "./sidebar-menus-row-context-menu.svelte";
  import RowMenu from "./sidebar-menus-row-menu.svelte";
  import type { SideIconRef } from "./sidebar-menus.ts";
  import Tip from "./sidebar-tip.svelte";

  interface Props {
    list: SessionListItem[];
    /** Known project cwds from the daemon, newest first; a project with no session still gets a group. */
    projects: string[];
    /** Name of the open workspace (`projects` are its members); none = All. */
    inWorkspace?: string;
    onEditWorkspace?: () => void;
    onShowAll?: () => void;
    /** Git worktrees of each project (session.list); a repository with linked ones shows a row per worktree. */
    worktrees?: Record<string, Worktree[]>;
    /** Repository key of each project with an origin (session.list `origins`) and the Side ids in the daemon's order: the projects of one repository merge into one group. */
    origins?: Record<string, string>;
    sideOrder?: string[];
    /** Engines of the daemon's `engines` rows: the search offers Codex only with a row or a listed session. */
    engines?: Engine[];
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
    /** The Assistant folder (session.list `assistant.cwd`): the pinned Assistant group shows only when the daemon names it. */
    assistantCwd?: string;
    /** "+" of the Assistant group: a new Assistant session. */
    onNewAssistant?: () => void;
    /** The folder is on this computer. */
    isLocal?: (cwd: string) => boolean;
    /** The folder is on a Side that is connected. */
    isSideReady?: (cwd: string) => boolean;
  }


  let { list, projects, worktrees, origins, sideOrder, engines, state: stateOf, compactGate, titleLoading, unread, activeId, onOpen, onNew, onRemove, onNewWorktree, onRemoveWorktree, onWarmWorktree, removing, onCleanUp, onEditProject, onProjectSettings, onOpenProject, renaming, renamingFromMenu, onAction, onRenamed, search, reveal: revealSeq, openTabs, onWorkers, onCopy, onArchiveIdle, assistantCwd, onNewAssistant, inWorkspace, onEditWorkspace, onShowAll, isLocal, isSideReady }: Props = $props();

  const emptyId = $props.id();
  const loc = locale();
  // Project names and icons follow the Labels setting.
  const lbl = labels();
  const isNarrow = narrow();
  const sideOf = SideLabel.get();
  const sideInfo = SideState.get().of;
  // Relative times and day groups move on without a list refresh.
  let now = $state(Date.now());
  $effect(() => {
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(timer);
  });
  const ago = (ms: number) => (void loc.locale, timeAgo(ms, now));
  const dayGroups = (sessions: SessionListItem[]) => (void loc.locale, byDay(sessions, now));
  const pname = (cwd: string) => (void lbl.current, projectName(cwd));

  let tags = $state.raw<FilterTag[]>([]);
  let text = $state("");
  const query = $derived<ParsedQuery>({ tags, text: text.trim() });
  let searchEl = $state<HTMLInputElement | null>(null);
  // A long scroll through the list, then 200 ms of stillness, suggests the search box.
  let scrolls: { t: number; top: number }[] = [];
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  const onListScroll = (e: Event & { currentTarget: HTMLElement }) => {
    const el = e.currentTarget;
    const at = Date.now();
    scrolls = [...scrolls.filter((x) => at - x.t <= 10_000), { t: at, top: el.scrollTop }];
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => offer("searchSessions", { far: scrolledFar(scrolls, Date.now(), el.clientHeight), empty: !text && !tags.length }, () => searchEl?.focus()), 200);
  };
  // GH-1477: a plain search that ended without a filter; the same text left twice counts once.
  let searched = "";
  let leaveTimer: ReturnType<typeof setTimeout> | undefined;
  const showFilters = () => {
    if (!searchEl) return;
    searchEl.focus();
    searchEl.value = `${text.trim()} @`.trimStart();
    searchEl.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const onSearchLeave = () => {
    // A window switch blurs the box but leaves it the active element: the search goes on.
    if (document.activeElement === searchEl) return;
    const q = text.trim();
    if (!q || tags.length || q === searched) return;
    searched = q;
    const n = count("plainSearch");
    clearTimeout(leaveTimer);
    // After the focus moved: a prompt box with text blocks the offer.
    leaveTimer = setTimeout(() => offer("searchFilters", { n, used: seen("searchFilter") > 0, narrow: isNarrow.current }, showFilters));
  };
  $effect(() => () => (clearTimeout(stopTimer), clearTimeout(leaveTimer)));
  const applySearch = () => {
    if (!search) return;
    const p = parseSessionQuery(search.text);
    const next = p.text ? `${p.text} ` : "";
    // `/resume` adds `@project=` itself: only another filter is the user's.
    if (p.tags.some((x) => x.key !== "project")) count("searchFilter");
    tags = p.tags.reduce(addTag, [] as FilterTag[]);
    text = next;
    const input = searchEl;
    input?.focus();
    input?.setSelectionRange(next.length, next.length);
  };
  // Per request (seq), not per object: App may pass a new `search` object with the same seq.
  // A $derived only notifies when the number changes; reading `search` in the effect would rerun it for every new object.
  const searchSeq = $derived(search?.seq);
  $effect(() => {
    void searchSeq;
    untrack(applySearch);
  });
  let archivedToggle = $state(false);
  // `@status=archived` shows the archived view like the toggle does.
  const archivedTag = $derived(tags.some((x) => x.key === "status" && x.value === "archived"));
  const archived = $derived(archivedToggle || archivedTag);
  const toggleArchived = (on: boolean) => {
    // Off removes the archived tag; on removes the running and needs-attention tags (they exclude the archived view).
    tags = tags.filter((x) => !(x.key === "status" && (on ? x.value !== "archived" : x.value === "archived")));
    archivedToggle = on;
  };
  let view = $state.raw<SidebarView>(loadSidebarView());
  const setView = (patch: Partial<SidebarView>) => {
    const next = { ...loadSidebarView(), ...view, ...patch };
    view = next;
    saveSidebarView(next);
  };
  // Settings > Layout > Sidebar changes the same setting.
  $effect(() => {
    const sync = () => (view = loadSidebarView());
    window.addEventListener(VIEW_EVENT, sync);
    return () => window.removeEventListener(VIEW_EVENT, sync);
  });
  let collapsed = $state.raw(loadCollapsed());
  // Worker groups start collapsed: their keys live in an expanded set; projects and worktree rows in `collapsed`.
  let expandedW = $state.raw(loadExpandedWorkers());
  const toggle = (cwd: string) => {
    const worker = isWorkerKey(cwd);
    const next = new Set(worker ? expandedW : collapsed);
    if (!next.delete(cwd)) next.add(cwd);
    if (worker) {
      saveExpandedWorkers(next);
      expandedW = next;
    } else {
      saveCollapsed(next);
      collapsed = next;
    }
  };

  // Sessions shown per group or row key (not persisted); a row's id to focus once "Load more" has shown it.
  let limits = $state<Record<string, number>>({});
  let focusId: string | undefined;
  let listEl = $state<HTMLElement | null>(null);
  $effect(() => {
    void limits;
    if (focusId) listEl?.querySelector<HTMLElement>(`[data-session-id="${CSS.escape(focusId)}"]`)?.focus();
    focusId = undefined;
  });
  // In a Workspace a worker is not hidden with a coordinator of another project.
  const shownCwds = $derived(inWorkspace ? new Set(projects.flatMap((p) => [p, ...(worktrees?.[p] ?? []).map((w) => w.path)])) : undefined);
  const shownRow = $derived(shownCwds && ((s: SessionListItem) => !!s.assistant || shownCwds.has(projectCwd(s.cwd))));
  const nested = $derived(nestWorkers(list, archived, shownRow));
  // The pinned Assistant group: its sessions (newest first, same archived view as the projects); a text search narrows them by title, a tag search hides them.
  const ASSISTANT_KEY = "assistant";
  const assistantSessions = $derived.by(() => {
    const own = list.filter((s) => s.assistant && s.archived === archived).sort((a, b) => b.lastActivity - a.lastActivity);
    if (query.tags.length) return [];
    const q = query.text.toLowerCase();
    return q ? own.filter((s) => s.title.toLowerCase().includes(q)) : own;
  });
  const workersAction = (id: string, a: SessionAction) => {
    if (a === "cleanup-workers") return onCleanUp?.({ kind: "coordinator", id, title: list.find((x) => x.id === id)?.title ?? "" });
    if (a !== "close-finished" && a !== "remove-closed") return onAction(id, a);
    const c = workerCounts(nested.workers.get(id) ?? [], stateOf);
    onWorkers?.(a === "close-finished" ? c.finished : c.closed, a === "close-finished" ? "close" : "remove", { id, title: list.find((x) => x.id === id)?.title ?? "" });
  };
  const cleanable = $derived(!!onCleanUp);
  const keepAttention = (s: SessionListItem) => needsAttention(s, { activeId, state: stateOf, unread });
  const merge = $derived<MergeContext | undefined>(view.merge && origins ? { origins, sideOf: (cwd) => sideInfo(cwd)?.id ?? LOCAL_SIDE, sideOrder: sideOrder ?? [], worktrees: worktrees ?? {}, sideLabel: (cwd) => sideOf(cwd)?.label } : undefined);
  // The menu item shows when merging can matter: several Sides, or two projects of one repository.
  const canMerge = $derived((sideOrder?.length ?? 0) > 1 || (origins ? new Set(Object.values(origins)).size < Object.keys(origins).length : false));
  const sideName = (cwd: string) => sideOf(cwd)?.label ?? sideInfo(cwd)?.label ?? t("sidebar.filter.thisMachine");
  const filters: FilterContext = { sideName, stateOf: (s) => stateOf(s), attention: (s) => keepAttention(s) };
  const values = () => ({ projects, worktrees: worktrees ?? {}, sideName, sideId: (cwd: string) => sideInfo(cwd)?.id ?? LOCAL_SIDE, sideOrder: sideOrder ?? [], engines: [...(engines ?? []), ...list.flatMap((s) => (s.engine ? [s.engine] : []))] });
  const shown = $derived.by(() => {
    void loc.locale;
    void lbl.current;
    return sortGroups(groupByCwd(nested.top, query, projects, archived, worktrees, nested.workers, merge, filters), view.sort);
  });
  // Needs attention: a coordinator lists just its workers that qualify too.
  const searching = $derived(!!query.text || query.tags.length > 0);
  // Search still finds every session, and the archived view lists archived ones only.
  const filtering = $derived(view.needsAttention && !searching && !archived);
  const workers = $derived(filtering ? attentionWorkers(nested.workers, keepAttention) : nested.workers);
  const filtered = $derived(filtering ? attentionOnly(shown, nested.workers, keepAttention) : undefined);
  const kept = $derived(filtered ? filtered.groups : shown);
  // Classic: the worktrees' sessions merge into the project's list (no worktree rows); `branches` labels those of a linked worktree.
  const classic = $derived(view.layout === "classic");
  const arranged = $derived.by(() => {
    const branches = new Map<string, string>();
    const rowSides = new Map<string, string>();
    const groups = classic
      ? kept.map((g) => {
          const c = classicGroup(g);
          c.branch.forEach((b, id) => branches.set(id, b));
          c.side.forEach((cwd, id) => rowSides.set(id, cwd));
          return c.group;
        })
      : kept;
    return { branches, rowSides, groups };
  });
  const groups = $derived(arranged.groups);
  // One side status line per side: under its first listed project; in a merged group under the first row of that Side (in the flat
  // layout under the header: it has no rows).
  const status = $derived.by(() => {
    const statusAt = new Map<string, string[]>();
    const statusRows = new Set<string>();
    const seenSides = new Set<string>();
    for (const g of kept) {
      for (const [path, cwd] of g.repo ? g.worktrees.map((r) => [r.path, r.project ?? r.path] as const) : [[g.cwd, g.cwd] as const]) {
        const sid = sideInfo(cwd)?.id;
        if (!sid || seenSides.has(sid)) continue;
        seenSides.add(sid);
        if (g.repo && !classic) statusRows.add(path);
        else statusAt.set(groupKey(g), [...(statusAt.get(groupKey(g)) ?? []), cwd]);
      }
    }
    return { statusAt, statusRows };
  });
  // Menu targets come from the unfiltered, unsearched groups: search and Needs attention never shrink what an action covers.
  const unfiltered = $derived(groupByCwd(nested.top, "", projects, archived, worktrees, nested.workers, merge));
  const baseGroup = (cwd: string) => unfiltered.find((g) => g.cwd === cwd);
  const idle = (sessions: SessionListItem[], days: number) => idleTargets(sessions, nested.workers, { days, now: Date.now(), activeId, state: stateOf });
  const menuBase = (sessions: () => SessionListItem[], where: string, prefix: string) => ({
    prefix,
    archivedView: archived,
    needsAttention: view.needsAttention,
    setNeedsAttention: (needsAttention: boolean) => setView({ needsAttention }),
    archiveCount: (days: number) => idle(sessions(), days).length,
    onArchive: (days: number) => onArchiveIdle?.(idle(sessions(), days), where, days),
  });
  const sideIcon = (cwd: string): SideIconRef => ({ sideCwd: cwd });
  /** The Side of each project of a merged group with several Sides, in the order of its rows; empty for any other group. */
  const sidesOf = (g: SessionGroup) =>
    g.repo && g.sides!.length > 1
      ? g.sides!.map((id) => {
          const cwd = g.members.find((m) => (sideInfo(m)?.id ?? LOCAL_SIDE) === id) ?? g.cwd;
          return { cwd, title: sideOf(cwd)?.label ?? lastSegment(cwd) };
        })
      : [];
  /** A Side's state in words for the Sides tooltip. */
  const sideStateText = (cwd: string) => {
    const st = sideInfo(cwd)?.state ?? "ready";
    return t(st === "ready" ? "sidebar.sideState.ready" : st === "error" ? "sidebar.sideState.error" : st === "off" ? "sidebar.sideState.off" : "sidebar.sideState.starting");
  };
  /** The added projects of a merged group in the order of its main rows (one Project settings item each), titled by Side and clone folder. */
  const mergedProjects = (g: SessionGroup) => {
    if (!g.repo) return [];
    const full = baseGroup(g.cwd) ?? g;
    const rows = full.worktrees.filter((r) => r.main);
    return rows.map((r) => {
      const cwd = r.project ?? r.path;
      return { cwd, title: [sideOf(cwd)?.label, r.clone].filter(Boolean).join(" · ") || lastSegment(cwd) };
    });
  };
  /** Whether a project's main checkout is inside the roots, so a worktree can be created there. */
  const canWorktree = (cwd: string) => !!worktrees?.[cwd]?.some((w) => w.main && !w.outsideRoots);
  /** Menu of a project row: context menu (prefix group-menu-) and kebab below md (project-menu-). */
  const groupMenu = (g: SessionGroup, prefix: string) => () =>
    groupEntries({
      ...menuBase(() => groupSessions(baseGroup(g.cwd) ?? g), pname(g.cwd), prefix),
      newSession: () => onNew(g.cwd),
      copyPath: onCopy && (() => (count("copyPath"), onCopy(g.cwd, "path"))),
      newWorktree:
        onNewWorktree &&
        (mergedProjects(g).length > 1
          ? (() => {
              const own = mergedProjects(g)
                .filter((m) => canWorktree(m.cwd))
                .map((m) => ({ label: t("sidebar.menu.createWorktreeSide", { side: m.title }), icon: sideIcon(m.cwd), onSelect: () => onNewWorktree(m.cwd, false) }));
              return own.length ? own : undefined;
            })()
          : canWorktree(g.cwd)
            ? (quick: boolean) => onNewWorktree(g.cwd, quick)
            : undefined),
      rename: onEditProject && (() => onEditProject(g.cwd)),
      projectSettings:
        onProjectSettings &&
        (mergedProjects(g).length > 1
          ? mergedProjects(g).map((m) => ({ label: t("sidebar.projectSettingsSide", { side: m.title }), icon: sideIcon(m.cwd), onSelect: () => onProjectSettings(m.cwd, m.title) }))
          : () => onProjectSettings(g.cwd, g.repo ? sideOf(g.cwd)?.label : undefined)),
      cleanUp: onCleanUp && (() => onCleanUp(g.repo ? { kind: "repository", cwds: g.members, name: pname(g.cwd) } : { kind: "project", cwd: g.cwd })),
      info: sidesOf(g).map((x) => ({ icon: sideIcon(x.cwd), label: x.title })),
      tail: { id: `${prefix}remove`, label: t("sidebar.menu.removeFromList"), onSelect: () => (g.repo ? onRemove(g.cwd, g.members) : onRemove(g.cwd)) },
    });
  const isBusy = (r: WorktreeRow) => !!(r.removing || removing?.(r.path));
  /** Menu of a worktree row; the main row of a project in a merged group also acts for that project (its Project settings, Remove from list). */
  const rowMenu = (g: SessionGroup, r: WorktreeRow, label: string, prefix: string) => () => {
    const project = r.project ?? g.cwd;
    const member = !!g.repo && r.main;
    return groupEntries({
      ...menuBase(() => (baseGroup(g.cwd)?.worktrees.find((x) => x.path === r.path) ?? r).sessions, label, prefix),
      newSession: r.outsideRoots || isBusy(r) ? undefined : () => onNew(r.path),
      copyPath: onCopy && (() => (count("copyPath"), onCopy(r.path, "path"))),
      newWorktree: member && onNewWorktree && canWorktree(project) ? (quick) => onNewWorktree(project, quick) : undefined,
      cleanUp: member && onCleanUp ? () => onCleanUp({ kind: "project", cwd: project }) : undefined,
      info: g.repo && g.sides!.length > 1 ? [{ icon: sideIcon(project), label: [sideOf(project)?.label, r.path].filter(Boolean).join(" · ") }] : undefined,
      projectSettings: member && onProjectSettings ? () => onProjectSettings(project, sideOf(project)?.label) : undefined,
      tail: member
        ? { id: `${prefix}remove`, label: t("sidebar.menu.removeFromList"), onSelect: () => onRemove(project) }
        : onRemoveWorktree && !isBusy(r) && removableWorktree(worktrees?.[project] ?? [], r)
          ? { id: `${prefix}remove`, label: t("sidebar.menu.deleteWorktree"), onSelect: () => onRemoveWorktree(project, r.path) }
          : undefined,
    });
  };
  const activeSession = $derived(list.find((s) => s.id === activeId));
  // Select active session: open what hides the row (clearing a search or switching to the row's archived view first), then scroll to it; `focus`: move the focus to it; `ring`: ring it (shake to locate, never moves the focus).
  let pendingReveal = $state<{ id: string; focus: boolean; ring: boolean }>();
  const activeKeys = $derived.by(() => {
    if (!activeSession) return undefined;
    const a = activeSession.archived;
    const nv = nestWorkers(list, a, shownRow);
    return revealKeys(activeSession.id, groupByCwd(nv.top, "", projects, a, worktrees, nv.workers, merge), nv.workers, a);
  });
  const revealActive = (focus: boolean, ring = false) => {
    const keys = activeKeys;
    if (!activeSession || !keys) return;
    const a = activeSession.archived;
    if (focus || ring) {
      tags = [];
      text = "";
      archivedToggle = a;
    }
    const open = new Set(collapsed);
    for (const k of keys) open.delete(k);
    saveCollapsed(open);
    collapsed = open;
    const workersOpen = new Set([...expandedW, ...keys.filter(isWorkerKey)]);
    saveExpandedWorkers(workersOpen);
    expandedW = workersOpen;
    pendingReveal = { id: activeSession.id, focus, ring };
  };
  // One-shot: a value present at mount (the list remounts after a re-pair) was served already.
  let servedReveal = untrack(() => revealSeq);
  $effect(() => {
    const seq = revealSeq;
    untrack(() => {
      if (seq && seq !== servedReveal) revealActive(true);
      servedReveal = seq;
    });
  });
  const known = $derived(!!activeKeys);
  const alwaysSelect = $derived(view.alwaysSelect);
  $effect(() => {
    const on = alwaysSelect;
    void activeId;
    const isKnown = known;
    untrack(() => {
      if (on && isKnown) revealActive(false);
    });
  });
  $effect(() => {
    const r = pendingReveal;
    if (!r) return;
    pendingReveal = undefined;
    const find = () => listEl?.querySelector<HTMLElement>(`[data-session-id="${CSS.escape(r.id)}"]`);
    const run = (row: HTMLElement | null | undefined) => {
      if (!r.ring) row?.scrollIntoView?.({ block: "nearest" });
      if (r.focus) row?.focus();
      if (r.ring) ringLocate(row);
    };
    const row = find();
    if (row) return run(row);
    // The reveal opened the groups that hid the row in this same pass (a list mounted with the reveal on): the row is in the DOM after the next update.
    void tick().then(() => run(find()));
  });
  // Shake to locate: reveal the active row like Select active session (no focus move), then ring it.
  shakeToLocate(() => {
    const el = listEl;
    const r = el?.getBoundingClientRect();
    // A hidden sidebar (display none, or a closed drawer moved off screen to the left) stays as it is.
    if (known && el?.checkVisibility?.() !== false && !(r && r.width > 0 && r.right <= 0)) revealActive(false, true);
  });
  const setCollapsedKeys = (update: (c: Set<string>) => Iterable<string>) => {
    const next = new Set(update(collapsed));
    saveCollapsed(next);
    collapsed = next;
  };
  // The other view's worker group keys stay as they are.
  const otherView = (k: string) => (archived ? k.startsWith("coordinator:") : k.startsWith("archived:"));
  const setWorkers = (update: (c: Set<string>) => Iterable<string>) => {
    const next = new Set(update(expandedW));
    saveExpandedWorkers(next);
    expandedW = next;
  };
  const allKeys = $derived(collapseKeys(groups, nested.workers, archived));
  const expandAll = () => {
    setCollapsedKeys(() => []);
    setWorkers((c) => [...c, ...allKeys.filter(isWorkerKey)]);
  };
  const collapseAll = () => {
    setCollapsedKeys((c) => [...c, ...allKeys.filter((k) => !isWorkerKey(k))]);
    setWorkers((c) => [...c].filter(otherView));
  };
  // While searching every match shows, also in collapsed groups and rows.
  const isOpen = (key: string) => searching || (isWorkerKey(key) ? expandedW.has(key) : !collapsed.has(key));
  const emptyText = $derived(t(filtering ? "sidebar.noAttentionSessions" : "sidebar.noSessionsYet"));
  const treeHint = $derived(searching ? t("sidebar.clearSearchFirst") : "");
  const sessionsAlways = (s: SessionListItem) => s.id === activeId || !!workers.get(s.id)?.some((w) => w.id === activeId) || stateOf(s) === "running" || stateOf(s) === "needs_input" || !!workers.get(s.id)?.some((w) => stateOf(w) === "running" || stateOf(w) === "needs_input");
</script>

{#snippet header()}
  <div class="flex h-7 items-center pl-1.5 max-md:h-11">
    <h2 class="min-w-0 flex-1 truncate font-medium text-muted-foreground text-sm">{t("sidebar.projects")}</h2>
    <div class="flex shrink-0 items-center gap-0.5">
      <IconButton label={t("sidebar.openProject")} onClick={onOpenProject} testId="open-project">
        <FolderPlusIcon />
      </IconButton>
      {#if projects.length}
        {#if !view.alwaysSelect}
          <IconButton label={t(known ? "sidebar.selectActive" : "sidebar.selectActiveNone")} disabled={!known} onClick={() => revealActive(true)} testId="sidebar-select-active">
            <LocateFixedIcon />
          </IconButton>
        {/if}
        {#if !isNarrow.current}
          <IconButton label={`${t("sidebar.expandAll")}${treeHint}`} disabled={searching} onClick={expandAll} testId="sidebar-expand-all">
            <ChevronsUpDownIcon />
          </IconButton>
          <IconButton label={`${t("sidebar.collapseAll")}${treeHint}`} disabled={searching} onClick={collapseAll} testId="sidebar-collapse-all">
            <ChevronsDownUpIcon />
          </IconButton>
        {/if}
        <SidebarOptions {view} onView={setView} {canMerge} {archived} onArchived={toggleArchived} onExpand={expandAll} onCollapse={collapseAll} {treeHint} narrow={isNarrow.current} />
      {/if}
    </div>
  </div>
{/snippet}

{#snippet row(x: SessionListItem, d: Depth, worker?: { workerName: string; place: string }, counts?: { finished: string[]; closed: string[] })}
  <SessionRow
    s={x}
    ago={ago(x.lastActivity)}
    st={stateOf(x)}
    compactGate={compactGate?.(x)}
    loading={!!titleLoading?.(x)}
    unread={unread.has(x.id)}
    active={x.id === activeId}
    renaming={renaming === x.id}
    menuRename={!!renamingFromMenu}
    depth={d}
    {classic}
    branch={arranged.branches.get(x.id)}
    sideCwd={arranged.rowSides.get(x.id)}
    local={!!isLocal?.(x.cwd)}
    sideReady={!!isSideReady?.(x.cwd)}
    tab={!!openTabs?.has(x.id)}
    coordinator={!worker && !!counts}
    finished={!worker && counts ? counts.finished.length : 0}
    closedN={!worker && counts ? counts.closed.length : 0}
    {cleanable}
    lang={loc.locale}
    workerName={worker?.workerName}
    place={worker?.place}
    {onOpen}
    onAction={workersAction}
    {onRenamed}
  />
{/snippet}

{#snippet days(all: SessionListItem[], depth: 0 | 1, key0: string, name: string)}
  {@const key = archived ? `archived:${key0}` : key0}
  <!-- While searching every match shows; the active, running and needs-input sessions always do. -->
  {@const limited = searching ? { shown: all, hidden: undefined } : limitSessions(all, limits[key] ?? SHOWN, sessionsAlways)}
  {@const sessions = limited.shown}
  {@const dayList = view.dayHeaders ? dayGroups(sessions) : sessions.length ? [{ title: "", sessions }] : []}
  {#each dayList as day (day.title)}
    <div>
      <!-- OpenCode Home day label: 28px, muted, weight 440, aligned with the row titles. -->
      {#if day.title}
        <h4 class={cn("flex h-7 items-center font-normal text-muted-foreground text-sm", PAD[depth])} data-testid="day-header" data-part="day-header">
          {day.title}
        </h4>
      {/if}
      <ul class="flex flex-col gap-0.5">
        {#each day.sessions as s (s.id)}
          {@const ws = workers.get(s.id) ?? []}
          {@const k = workerKey(s.id, archived)}
          {@const needs = ws.some((w) => stateOf(w) === "needs_input")}
          {@const counts = nested.workers.get(s.id) && workerCounts(nested.workers.get(s.id)!, stateOf)}
          {@render row(s, depth, undefined, counts || undefined)}
          {#if ws.length}
            <li>
              <RowContextMenu
                testId="workers-menu"
                entries={() => {
                  const c = workerCounts(nested.workers.get(s.id) ?? [], stateOf);
                  return workerEntries("workers-menu-", c, { close: () => onWorkers?.(c.finished, "close", { id: s.id, title: s.title }), remove: () => onWorkers?.(c.closed, "remove", { id: s.id, title: s.title }), cleanUp: onCleanUp && (() => onCleanUp({ kind: "coordinator", id: s.id, title: s.title })) });
                }}
              >
                {#snippet children({ props })}
                  <button
                    {...props}
                    class={cn("flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-muted-foreground text-xs outline-none transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none max-md:h-11 pointer-coarse:h-11", PAD[depth + 1])}
                    aria-expanded={isOpen(k)}
                    aria-label={`${t("sidebar.workersOf", { count: ws.length, title: displayTitle(s.title) })}${needs ? `, ${t("sidebar.state.needs_input")}` : ""}`}
                    onclick={() => toggle(k)}
                    data-testid="worker-group-toggle"
                    data-needs-input={needs || undefined}
                  >
                    <ChevronRightIcon class={cn("size-3.5 shrink-0 text-faint transition-transform motion-reduce:transition-none", isOpen(k) && "rotate-90")} aria-hidden="true" />
                    <UsersIcon class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
                    <span>{t("sidebar.workers", { count: ws.length })}</span>
                    {#if needs}
                      <CircleAlertIcon class="size-3.5 shrink-0 text-warning" aria-hidden="true" />
                      <span class="text-warning">{t("sidebar.state.needs_input")}</span>
                    {/if}
                  </button>
                {/snippet}
              </RowContextMenu>
              {#if isOpen(k)}
                <ul class="flex flex-col gap-0.5">
                  {#each ws as w (w.id)}
                    {@render row(w, (depth + 1) as Depth, { workerName: w.workerName ?? w.title, place: worktreeName(w.cwd, worktrees) ?? pname(w.cwd) })}
                  {/each}
                </ul>
              {/if}
            </li>
          {/if}
        {/each}
      </ul>
    </div>
  {/each}
  {#if limited.hidden}
    {@const hiddenId = limited.hidden.id}
    <button
      class={cn("flex h-8 w-full items-center rounded-md text-left text-muted-foreground text-sm outline-none transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none max-md:h-11 pointer-coarse:h-11", PAD[depth])}
      onclick={() => {
        focusId = hiddenId;
        limits = { ...limits, [key]: (limits[key] ?? SHOWN) + MORE };
      }}
      aria-label={t("sidebar.loadMoreIn", { name })}
      data-testid="load-more"
    >
      {t("sidebar.loadMore")}
    </button>
  {/if}
{/snippet}

{#snippet assistantGroup()}
  {#if assistantCwd && onNewAssistant && (!searching && !archived ? true : assistantSessions.length > 0)}
    <AssistantGroup cwd={assistantCwd} open={isOpen(ASSISTANT_KEY)} onToggle={() => toggle(ASSISTANT_KEY)} onNew={onNewAssistant}>
      {#snippet sessions()}
        {@render days(assistantSessions, 0, ASSISTANT_KEY, t("assistant.name"))}
      {/snippet}
    </AssistantGroup>
  {/if}
{/snippet}

{#if !projects.length}
  <div class="flex flex-col gap-2">
    {@render assistantGroup()}
    {@render header()}
    <p class="px-1.5 text-muted-foreground text-sm">{inWorkspace ? t("workspace.empty", { name: inWorkspace }) : t("sidebar.noProjects")}</p>
    {#if inWorkspace}
      <Button variant="secondary" size="sm" class="mx-1.5 self-start max-md:h-11" disabled={!onEditWorkspace} onclick={onEditWorkspace} data-testid="empty-edit-workspace">{t("workspace.choose")}</Button>
    {/if}
    <Button variant="secondary" size="sm" class="mx-1.5 self-start max-md:h-11" onclick={onOpenProject} data-testid="empty-open-project">
      <FolderPlusIcon /> {t("sidebar.addProject")}
    </Button>
  </div>
{:else}
  <div class="flex min-h-0 flex-col gap-2">
    {@render assistantGroup()}
    {@render header()}
    <div class="flex items-center gap-1 max-md:gap-2">
      <SessionSearch
        {tags}
        {text}
        {values}
        bind:inputRef={searchEl}
        onLeave={onSearchLeave}
        onChange={(next, to) => {
          // A running or needs-attention tag leaves the archived view the toggle holds.
          if (archivedToggle && next.some((x) => x.key === "status" && x.value !== "archived")) archivedToggle = false;
          if (next.length > tags.length) count("searchFilter");
          tags = next;
          text = to;
        }}
      />
      <IconButton label={t(archived ? "sidebar.showSessions" : "sidebar.showArchived")} pressed={archived} onClick={() => toggleArchived(!archived)} testId="archived-filter">
        <ArchiveIcon />
      </IconButton>
    </div>
    {#if filtering}
      <p class="flex items-center gap-2 px-1.5 text-muted-foreground text-xs max-md:min-h-11" data-testid="needs-attention-chip">
        <span>{t("sidebar.needsAttentionChip", { count: filtered!.hiddenTotal })}</span>
        <button type="button" class="cursor-pointer rounded text-foreground underline outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:px-2" onclick={() => setView({ needsAttention: false })} data-testid="needs-attention-show-all">
          {t("sidebar.showAll")}
        </button>
      </p>
    {/if}
    <nav class="-mx-1 flex min-h-0 flex-col gap-2 overflow-y-auto px-1" aria-label={t("sidebar.sessions")} data-testid="session-list" bind:this={listEl} onscroll={onListScroll}>
      <span id={emptyId} hidden>{t("sidebar.emptyRow")}</span>
      {#if archived && groups.length}
        <p class="px-1.5 text-muted-foreground text-xs" data-testid="archived-caption">{t("sidebar.archivedSessions")}</p>
      {/if}
      {#if !groups.length}
        <p class="px-1.5 text-muted-foreground text-sm">
          {#if searching}{emptySearch(query, archived, projects)}{#if inWorkspace}{" "}{t("workspace.searched", { name: inWorkspace })}{/if}{:else if archived}{t("sidebar.noArchived")}{:else if filtering}{t("sidebar.noAttentionShowAll")}{:else}{t("sidebar.allArchived")}{/if}
        </p>
        {#if searching && inWorkspace}
          <Button variant="secondary" size="sm" class="mx-1.5 self-start max-md:h-11" onclick={onShowAll} data-testid="search-show-all">{t("workspace.showAll")}</Button>
        {/if}
      {/if}
      {#each groups as g (groupKey(g))}
        {@const open = isOpen(groupKey(g))}
        {@const sidesLabel = g.repo && g.sides!.length > 1 ? t("sidebar.sidesCount", { count: g.sides!.length }) : undefined}
        {@const groupSides = sidesOf(g)}
        {#snippet groupTip()}
          <span class="font-medium">{pname(g.cwd)}</span>
          {#if sidesLabel}
            {#each groupSides as x (x.cwd)}
              <span class="flex items-center gap-1.5">
                <SideIcon cwd={x.cwd} class="text-background" />
                <span>{x.title}</span>
                <span class="opacity-70">· {sideStateText(x.cwd)}</span>
              </span>
            {/each}
          {:else}
            <span class="opacity-70">{g.cwd}</span>
          {/if}
        {/snippet}
        {#snippet groupToggle({ props }: { props: Attrs })}
          <button
            {...props}
            class="flex h-7 w-full items-center gap-2 rounded-md pr-1.5 pl-1.5 text-left max-md:pr-26 pointer-coarse:pr-38 max-md:pointer-coarse:pr-26 text-muted-foreground text-sm outline-none transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none max-md:h-11"
            aria-expanded={open}
            aria-label={sidesLabel ? t("sidebar.sidesNames", { name: pname(g.cwd), count: g.sides!.length, sides: groupSides.map((x) => x.title).join(", ") }) : sideOf(g.cwd) ? `${pname(g.cwd)} (${sideOf(g.cwd)!.label})` : undefined}
            onclick={() => toggle(groupKey(g))}
            data-testid="group-toggle"
            data-part="group-toggle"
          >
            <ProjectAvatar cwd={g.cwd} />
            <span class="min-w-0 truncate font-medium">{pname(g.cwd)}</span>
            {#if sidesLabel}
              <span class="inline-flex h-4 shrink-0 select-none items-center gap-1 whitespace-nowrap rounded-xs border-[0.5px] bg-muted px-1 font-[530] text-[11px] text-muted-foreground leading-none tabular-nums" data-testid="sides-chip">
                {sidesLabel}
              </span>
            {:else}
              <SideBadge cwd={g.cwd} short />
            {/if}
            {#if filtering && !!g.hidden}<span class="shrink-0 font-normal text-faint text-xs" data-testid="hidden-count">{t("sidebar.hiddenCount", { count: g.hidden })}</span>{/if}
            <ChevronRightIcon class={cn("ml-auto size-4 shrink-0 text-faint transition-transform motion-reduce:transition-none", open && "rotate-90")} aria-hidden="true" />
          </button>
        {/snippet}
        <section data-testid="session-group" data-cwd={g.cwd}>
          <RowContextMenu testId="group-menu" entries={groupMenu(g, "group-menu-")}>
            {#snippet children({ props })}
              <h3 {...props} class="group/project relative">
                <Tip trigger={groupToggle} tip={groupTip} />
                <!-- OpenCode project row actions: shown on hover or focus; always on touch screens (no hover there), any width. -->
                <span class={cn("absolute inset-y-0 right-0.5 flex items-center gap-0.5 opacity-100 transition-opacity group-focus-within/project:opacity-100 group-hover/project:opacity-100 motion-reduce:transition-none md:opacity-0 max-md:gap-2 pointer-coarse:gap-2 pointer-coarse:opacity-100", OVERLAY)}>
                  {#if onNewWorktree && !isNarrow.current && canWorktree(g.cwd)}
                    <IconButton label={sidesOf(g).length ? t("sidebar.createWorktreeInSide", { name: pname(g.cwd), side: sideOf(g.cwd)?.label ?? lastSegment(g.cwd) }) : t("sidebar.createWorktreeIn", { name: pname(g.cwd) })} onClick={(e) => onNewWorktree(g.cwd, e.shiftKey)} testId="project-new-worktree" class="size-6">
                      <GitBranchPlusIcon />
                    </IconButton>
                  {/if}
                  <IconButton label={t("sidebar.newSessionIn", { name: pname(g.cwd) })} onClick={() => onNew(g.cwd)} testId="project-new-session" class="size-6">
                    <SquarePenIcon />
                  </IconButton>
                  {#if isNarrow.current}
                    <RowMenu label={pname(g.cwd)} testId="project-menu" entries={groupMenu(g, "project-menu-")} />
                  {:else}
                    <IconButton label={t("sidebar.removeNamedFromList", { name: pname(g.cwd) })} onClick={() => (g.repo ? onRemove(g.cwd, g.members) : onRemove(g.cwd))} testId="project-remove" class="size-6">
                      <XIcon />
                    </IconButton>
                  {/if}
                </span>
              </h3>
            {/snippet}
          </RowContextMenu>
          <!-- A collapsed merged group renders no rows: the lines meant for its rows show under the header then. -->
          {#each [...(status.statusAt.get(groupKey(g)) ?? []), ...(open ? [] : g.worktrees.filter((r) => status.statusRows.has(r.path)).map((r) => r.project ?? r.path))] as cwd (cwd)}
            <SideStatusLine {cwd} />
          {/each}
          {#if open && !g.sessions.length && !g.worktrees.length}<p class="py-1 pl-7 text-muted-foreground text-sm">{emptyText}</p>{/if}
          {#if open}{@render days(g.sessions, 0, g.cwd, pname(g.cwd))}{/if}
          {#if open}
            {#each g.worktrees as r (r.path)}
              {@const rowOpen = isOpen(rowKey(r.path))}
              {@const kind = t(r.main ? "sidebar.kindMain" : "sidebar.kindWorktreeCap")}
              {@const branch = r.branch ?? lastSegment(r.path)}
              <!-- The project the row belongs to; in a merged group with several Sides the row has its Side icon; the Side title and the kind are in the accessible name and the tooltip. -->
              {@const project = r.project ?? g.cwd}
              {@const rowSide = g.repo && g.sides!.length > 1 ? sideOf(project) : undefined}
              {@const clone = g.repo && r.clone ? ` · ${r.clone}` : ""}
              <!-- Below md: only what follows the last "/" (the ticket part of "user/GH-1-fix"); the full name is the aria label and tooltip. Two rows of the project with the same tail keep the full branch; counted on all its rows, not just the searched ones. -->
              {@const sameTail = (g.repo ? g.worktrees.filter((w) => w.side === r.side) : (worktrees?.[g.cwd] ?? g.worktrees)).filter((w) => lastSegment(w.branch ?? lastSegment(w.path)) === lastSegment(branch)).length > 1}
              {@const shortBranch = sameTail ? branch : lastSegment(branch)}
              {@const label = `${rowSide ? `${rowSide.label} · ` : ""}${kind} : ${branch}${clone}`}
              <!-- The row text is the branch only: the kind is the row icon (house, branch), the Side an icon; the name and the tooltip say both. -->
              {@const rowText = `${isNarrow.current ? shortBranch : branch}${clone}`}
              {@const busy = isBusy(r)}
              <!-- A linked worktree with no session at all is one line: no chevron, a click starts a session there. -->
              {@const compact = !r.main && !r.outsideRoots && !r.sessions.length && !baseGroup(g.cwd)?.worktrees.find((x) => x.path === r.path)?.sessions.length}
              {#snippet worktreeTip()}
                <span>{`${rowSide ? `${rowSide.label} · ` : ""}${kind}`}</span>
                <span class="font-medium">{`${branch}${clone}`}</span>
                <span class="opacity-70">{r.outsideRoots ? t("sidebar.outsideRootsTitle", { path: r.path }) : r.path}</span>
              {/snippet}
              {#snippet worktreeToggle({ props }: { props: Attrs })}
                <button
                  {...props}
                  class={cn("flex h-7 w-full items-center gap-2 rounded-md pl-6 text-left text-sm outline-none transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none max-md:h-11 max-md:pr-26 pointer-coarse:pr-26", r.outsideRoots ? "pr-8" : "pr-1.5", "text-muted-foreground")}
                  aria-expanded={compact ? undefined : rowOpen}
                  onclick={() => (compact ? onNew(r.path) : toggle(rowKey(r.path)))}
                  aria-label={`${label}${r.outsideRoots ? ` ${t("sidebar.outsideRoots")}` : ""}${busy ? `, ${t("sidebar.removing")}` : ""}`}
                  aria-describedby={compact ? emptyId : undefined}
                  data-testid="worktree-toggle"
                  data-empty={compact || undefined}
                >
                  {#if busy}
                    <LoaderCircleIcon class="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  {:else if r.main}
                    <HouseIcon class="size-4 shrink-0 text-foreground" aria-hidden="true" data-testid="main-mark" />
                  {:else}
                    <GitBranchIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
                  {/if}
                  {#if rowSide}<SideIcon cwd={project} />{/if}
                  <span class={cn("min-w-0 truncate", r.main ? "font-medium text-foreground" : compact ? "font-normal" : "font-medium")}>{rowText}</span>
                  {#if busy}
                    <span class="shrink-0 text-xs" data-testid="worktree-removing">{t("sidebar.removing")}</span>
                  {/if}
                  {#if !compact}<ChevronRightIcon class={cn("ml-auto size-4 shrink-0 text-faint transition-transform motion-reduce:transition-none", rowOpen && "rotate-90")} aria-hidden="true" />{/if}
                </button>
              {/snippet}
              <div data-testid="worktree-row" data-path={r.path}>
                <!-- OpenCode WorkspaceHeader: house or branch icon, <branch>, chevron; New session on hover. -->
                <RowContextMenu testId="worktree-context-menu" entries={rowMenu(g, r, label, "worktree-context-")}>
                  {#snippet children({ props })}
                    <div {...props} class={cn("group/worktree relative", busy && "*:pointer-events-none opacity-50")} data-removing={busy || undefined} aria-busy={busy || undefined}>
                      <Tip trigger={worktreeToggle} tip={worktreeTip} />
                      <!-- Touch has no tooltip: outside the roots a lock takes New session's place (same slot as the touch actions). -->
                      {#if r.outsideRoots}
                        <span class="pointer-events-none absolute inset-y-0 right-0.5 flex items-center" aria-hidden="true">
                          <span class="grid size-6 place-items-center max-md:size-11 pointer-coarse:size-11">
                            <LockIcon class="size-4 text-faint" data-testid="worktree-outside" />
                          </span>
                        </span>
                      {:else}
                        <span class={cn("absolute inset-y-0 right-0.5 flex items-center opacity-100 transition-opacity group-focus-within/worktree:opacity-100 group-hover/worktree:opacity-100 motion-reduce:transition-none md:opacity-0 max-md:gap-2 pointer-coarse:gap-2 pointer-coarse:opacity-100", OVERLAY)}>
                          <IconButton label={t("sidebar.newSessionIn", { name: label })} onClick={() => onNew(r.path)} disabled={busy} testId="worktree-new-session" class="size-6">
                            <SquarePenIcon />
                          </IconButton>
                          {#if isNarrow.current || (g.repo && r.main)}
                            <RowMenu {label} testId="worktree-menu" disabled={busy} entries={rowMenu(g, r, label, "worktree-menu-")} />
                          {:else if onRemoveWorktree && removableWorktree(worktrees?.[project] ?? [], r)}
                            <IconButton label={t("sidebar.removeNamed", { name: label })} onClick={() => onRemoveWorktree(project, r.path)} disabled={busy} onWarm={onWarmWorktree && (() => onWarmWorktree(project, r.path))} testId="worktree-remove" class="size-6">
                              <Trash2Icon />
                            </IconButton>
                          {/if}
                        </span>
                      {/if}
                    </div>
                  {/snippet}
                </RowContextMenu>
                {#if status.statusRows.has(r.path)}<SideStatusLine cwd={project} inset />{/if}
                {#if rowOpen && !compact && !r.sessions.length}<p class="py-1 pl-12 text-muted-foreground text-sm">{emptyText}</p>{/if}
                {#if rowOpen && !compact}{@render days(r.sessions, 1, rowKey(r.path), label)}{/if}
              </div>
            {/each}
          {/if}
        </section>
      {/each}
    </nav>
  </div>
{/if}
