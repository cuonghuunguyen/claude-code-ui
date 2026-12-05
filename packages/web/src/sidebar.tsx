// Sidebar session list (docs/spec.md "Layout"): one collapsible group per known project (per repository), its worktrees as collapsible rows; search by title, project name or branch.
import { EngineTag } from "./engine-tag.tsx";
import { SideBadge, SideIcon, SideLabel, SideState, SideStatusLine } from "./sides.tsx";
import { LabelIcon } from "./label-icon.tsx";
import { Fragment, memo, use, useDeferredValue, useEffect, useEffectEvent, useId, useRef, useState, type ReactElement, type ReactNode, type UIEvent } from "react";
import { useNarrow } from "@/lib/use-narrow.ts";
import { Menu } from "@base-ui/react/menu";
import { ArchiveIcon, ChevronRightIcon, ChevronsDownUpIcon, ChevronsUpDownIcon, CircleAlertIcon, EllipsisVerticalIcon, LocateFixedIcon, FolderPlusIcon, GitBranchIcon, GitBranchPlusIcon, HouseIcon, LoaderCircleIcon, LockIcon, SearchIcon, SquarePenIcon, Trash2Icon, UsersIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LOCAL_SIDE, type SessionListItem, type SessionState, type Worktree } from "@claude-ui/protocol";
import { cn } from "@/lib/utils";
import { useStableProps } from "@/lib/utils-react";
import { TitleSkeleton } from "@/components/ui/skeleton";
import type { CleanupScope } from "./cleanup.ts";
import { SessionSearch } from "./session-search.tsx";
import { addTag, parseSessionQuery, type FilterTag, type ParsedQuery } from "./session-filters.ts";
import { displayTitle, attentionOnly, attentionWorkers, needsAttention, byDay, collapseKeys, groupByCwd, groupKey, limitSessions, isWorkerKey, loadCollapsed, loadExpandedWorkers, loadSidebarView, VIEW_EVENT, MORE, removableWorktree, revealKeys, rowKey, SHOWN, saveCollapsed, saveExpandedWorkers, saveSidebarView, nestWorkers, classicGroup, projectIs, sortGroups, stateName, timeAgo, workerKey, worktreeName, type FilterContext, type MergeContext, type SessionGroup, type SidebarView, type WorktreeRow } from "./sessions.ts";
import { ringLocate } from "./locate.ts";
import { useShakeToLocate } from "./locate-react.ts";
import { useNow } from "./plan-meter.tsx";
import { useLabels } from "./labels-react.ts";
import { projectName } from "./tabs.ts";
import { ICON_BUTTON, IconButton, ProjectAvatar } from "./tabs-bar.tsx";
import type { QuickCompactGate } from "./store.ts";
import { ITEM, POPUP, RenameInput, SessionContextMenu, SessionMenu, type ActionTarget, type SessionAction } from "./session-actions.tsx";
import { CHECK_ITEM, RowContextMenu, RowMenu, Tick } from "./sidebar-menus.tsx";
import { groupEntries, groupSessions, idleTargets, workerCounts, workerEntries } from "./sidebar-menus.ts";
import { useKeyContextMenu } from "./context-menu-key-react.ts";
import { t } from "./i18n.ts";
import { useT } from "./i18n-react.ts";
import { LoaderMark } from "./slots.tsx";
import { count, offer, scrolledFar } from "./recommendations.ts";

/** What follows the last `/` or `\` (a branch tail, a folder name). */
const lastSegment = (p: string) => p.split(/[\\/]/).pop()!;

/** Hover and keyboard focus tooltip of a merged group's rows and header (the Side titles and paths the row text no longer carries); `trigger` is the button. */
function Tip({ tip, trigger }: { tip: ReactNode; trigger: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={trigger} />
      <TooltipContent side="right" align="start" className="max-w-sm flex-col items-start gap-0.5 break-all" data-testid="side-tooltip">
        {tip}
      </TooltipContent>
    </Tooltip>
  );
}

/** Row actions on a desktop pointer: no width is reserved for them, they appear over the end of the row on hover or focus with a fade so the text under them does not clash; a click on the fade reaches the row (the span ignores the pointer, its buttons do not). Touch and narrow screens reserve the width (always visible). */
const OVERLAY = "md:pointer-events-none md:*:pointer-events-auto md:bg-linear-to-l md:from-secondary md:from-75% md:to-transparent md:pl-4 max-md:bg-none pointer-coarse:bg-none pointer-coarse:pl-0";

/** Only states that need attention get an indicator; idle, error and closed rows stay plain. */
function StateIcon({ state }: { state: SessionState }) {
  if (state === "running")
    return (
      <LoaderMark>
        <LoaderCircleIcon className="size-4 shrink-0 animate-spin text-faint motion-reduce:animate-none" aria-hidden />
      </LoaderMark>
    );
  if (state === "needs_input") return <CircleAlertIcon className="size-4 shrink-0 text-warning" aria-hidden />;
  return null;
}

/** Only running and needs input get a label next to the title. */
const stateLabel = (st: SessionState) => (st === "running" || st === "needs_input" ? stateName(st) : undefined);
/** Left padding by depth: project group, worktree row or workers of a group, workers of a worktree row. */
const PAD = ["pl-7", "pl-12", "pl-17"] as const;
type Depth = 0 | 1 | 2;

/** The empty-list text for a search: names the project of a single `project` tag. */
function emptySearch(query: ParsedQuery, archived: boolean, projects: string[]) {
  const { tags, text } = query;
  const project = tags.length === 1 && tags[0]!.key === "project" ? tags[0]!.value : undefined;
  if (tags.length && !project) return t(archived ? "sidebar.noFilterMatchArchived" : "sidebar.noFilterMatch");
  if (!project) return t(archived ? "sidebar.noMatchArchived" : "sidebar.noMatchSession", { text });
  if (!projects.some((p) => projectIs(p, project))) return t("sidebar.noProjectNamed", { project });
  return text ? t(archived ? "sidebar.noInProjectMatchArchived" : "sidebar.noInProjectMatch", { project, text }) : t(archived ? "sidebar.noInProjectArchived" : "sidebar.noInProject", { project });
}

/** IntelliJ-style options of the sidebar (kebab in the Projects header): behavior, what shows, grouping, project order; below md also Expand all / Collapse all. */
function SidebarOptions({ view, onView, canMerge, archived, onArchived, onExpand, onCollapse, treeHint, narrow }: { view: SidebarView; canMerge: boolean; onView: (v: Partial<SidebarView>) => void; archived: boolean; onArchived: (on: boolean) => void; onExpand: () => void; onCollapse: () => void; treeHint: string; narrow: boolean }) {
  const t = useT();
  const check = (label: string, on: boolean, set: (on: boolean) => void, testId: string) => (
    <Menu.CheckboxItem className={CHECK_ITEM} checked={on} onCheckedChange={set} data-testid={testId}>
      <Tick on={on} />
      {label}
    </Menu.CheckboxItem>
  );
  return (
    <Menu.Root>
      <Menu.Trigger aria-label={t("sidebar.options")} title={t("sidebar.options")} className={ICON_BUTTON} data-testid="sidebar-options">
        <EllipsisVerticalIcon aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} className="z-50">
          <Menu.Popup className={POPUP} data-testid="sidebar-options-menu">
            {narrow && (
              <>
                <Menu.Item className={ITEM} disabled={!!treeHint} onClick={onExpand} data-testid="sidebar-menu-expand-all">
                  {t("sidebar.expandAll")}{treeHint}
                </Menu.Item>
                <Menu.Item className={ITEM} disabled={!!treeHint} onClick={onCollapse} data-testid="sidebar-menu-collapse-all">
                  {t("sidebar.collapseAll")}{treeHint}
                </Menu.Item>
                <Menu.Separator className="my-1 h-px bg-border" />
              </>
            )}
            <Menu.Group>
              <Menu.GroupLabel className="px-2 py-1 text-muted-foreground text-xs">{t("sidebar.behavior")}</Menu.GroupLabel>
              {check(t("sidebar.alwaysSelect"), view.alwaysSelect, (alwaysSelect) => onView({ alwaysSelect }), "sidebar-opt-always-select")}
            </Menu.Group>
            <Menu.Separator className="my-1 h-px bg-border" />
            <Menu.Group>
              <Menu.GroupLabel className="px-2 py-1 text-muted-foreground text-xs">{t("sidebar.show")}</Menu.GroupLabel>
              {check(t("sidebar.archivedSessions"), archived, onArchived, "sidebar-opt-archived")}
              {check(t("sidebar.dayHeaders"), view.dayHeaders, (dayHeaders) => onView({ dayHeaders }), "sidebar-opt-day-headers")}
              {check(t("sidebar.needsAttention"), view.needsAttention, (on) => onView({ needsAttention: on }), "sidebar-opt-needs-attention")}
            </Menu.Group>
            <Menu.Separator className="my-1 h-px bg-border" />
            <Menu.Group>
              <Menu.GroupLabel className="px-2 py-1 text-muted-foreground text-xs">{t("sidebar.groupBy")}</Menu.GroupLabel>
              <Menu.RadioGroup value={view.layout} onValueChange={(layout) => onView({ layout: layout as SidebarView["layout"] })}>
                {(["default", "classic"] as const).map((v) => (
                  <Menu.RadioItem key={v} value={v} className={CHECK_ITEM} closeOnClick data-testid={`sidebar-opt-group-${v === "default" ? "worktree" : "project"}`}>
                    <Tick on={view.layout === v} />
                    {t(v === "default" ? "sidebar.worktree" : "sidebar.project")}
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
              {canMerge && check(t("sidebar.mergeSides"), view.merge, (merge) => onView({ merge }), "sidebar-opt-merge")}
            </Menu.Group>
            <Menu.Separator className="my-1 h-px bg-border" />
            <Menu.Group>
              <Menu.GroupLabel className="px-2 py-1 text-muted-foreground text-xs">{t("sidebar.sortProjects")}</Menu.GroupLabel>
              <Menu.RadioGroup value={view.sort} onValueChange={(sort) => onView({ sort: sort as SidebarView["sort"] })}>
                {(["recent", "name"] as const).map((v) => (
                  <Menu.RadioItem key={v} value={v} className={CHECK_ITEM} closeOnClick data-testid={`sidebar-opt-sort-${v}`}>
                    <Tick on={view.sort === v} />
                    {t(v === "recent" ? "sidebar.recentActivity" : "sidebar.name")}
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Group>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function SessionList({
  list,
  projects,
  worktrees,
  origins,
  sideOrder,
  state,
  compactGate,
  titleLoading,
  unread,
  activeId,
  onOpen,
  onNew,
  onRemove,
  onNewWorktree,
  onRemoveWorktree,
  onWarmWorktree,
  removing,
  onCleanUp,
  onEditProject,
  onProjectSettings,
  onOpenProject,
  renaming,
  renamingFromMenu,
  onAction,
  onRenamed,
  search,
  reveal: revealSeq,
  openTabs,
  onWorkers,
  onCopy,
  onArchiveIdle,
}: {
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
}) {
  "use memo"; // opt-in compile (react-compiler.ts); texts come from helpers that read the module language, so App keys this list by the language
  const t = useT();
  const emptyId = useId();
  useLabels();
  const narrow = useNarrow();
  const sideOf = use(SideLabel);
  const sideInfo = use(SideState).of;
  // Stable for the memo rows: a tab switch re-renders only the two rows whose active mark changes.
  // Relative times and day groups move on without a list refresh; a row re-renders only when its label changes.
  const now = useNow(60_000, true);
  const [tags, setTags] = useState<FilterTag[]>([]);
  const [text, setText] = useState("");
  // The list follows the search a step behind (deferred): the box takes each key at once, and a long list of matches renders in the background,
  // dropped when the next key comes (one letter can match ~900 sessions; rendering them held every key for over a second).
  // A cleared search applies at once: the short list is cheap, and revealing the active session focuses its row right after.
  const deferredTags = useDeferredValue(tags);
  const deferredText = useDeferredValue(text);
  const cleared = !text.trim() && !tags.length;
  const query: ParsedQuery = cleared ? { tags, text: "" } : { tags: deferredTags, text: deferredText.trim() };
  const searchRef = useRef<HTMLInputElement>(null);
  // GH-518: a long scroll through the list, then 200 ms of stillness, suggests the search box.
  const emptyQuery = !text && !tags.length;
  const queryRef = useRef(emptyQuery);
  useEffect(() => {
    queryRef.current = emptyQuery;
  });
  const scrolls = useRef<{ t: number; top: number }[]>([]);
  const stopTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onListScroll = (e: UIEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const now = Date.now();
    scrolls.current = [...scrolls.current.filter((x) => now - x.t <= 10_000), { t: now, top: el.scrollTop }];
    clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(() => offer("searchSessions", { far: scrolledFar(scrolls.current, Date.now(), el.clientHeight), empty: queryRef.current }, () => searchRef.current?.focus()), 200);
  };
  useEffect(() => () => clearTimeout(stopTimer.current), []);
  const applySearch = useEffectEvent(() => {
    if (!search) return;
    const p = parseSessionQuery(search.text);
    const next = p.text ? `${p.text} ` : "";
    setTags(p.tags.reduce(addTag, [] as FilterTag[]));
    setText(next);
    const input = searchRef.current;
    input?.focus();
    input?.setSelectionRange(next.length, next.length);
  });
  // Per request (seq), not per object: App may pass a new `search` object with the same seq.
  const searchSeq = search?.seq;
  useEffect(() => applySearch(), [searchSeq]);
  const [archivedToggle, setArchived] = useState(false);
  // `@status=archived` shows the archived view like the toggle does.
  const archivedTag = tags.some((x) => x.key === "status" && x.value === "archived");
  const archived = archivedToggle || archivedTag;
  const toggleArchived = (on: boolean) => {
    // Off removes the archived tag; on removes the running and needs-attention tags (they exclude the archived view).
    setTags((c) => c.filter((x) => !(x.key === "status" && (on ? x.value !== "archived" : x.value === "archived"))));
    setArchived(on);
  };
  const [view, setViewState] = useState(loadSidebarView);
  const setView = (patch: Partial<SidebarView>) => {
    const next = { ...loadSidebarView(), ...view, ...patch };
    setViewState(next);
    saveSidebarView(next);
  };
  // Settings > Layout > Sidebar changes the same setting.
  useEffect(() => {
    const sync = () => setViewState(loadSidebarView());
    window.addEventListener(VIEW_EVENT, sync);
    return () => window.removeEventListener(VIEW_EVENT, sync);
  }, []);
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  // Worker groups start collapsed: their keys live in an expanded set; projects and worktree rows in `collapsed`.
  const [expandedW, setExpandedW] = useState(loadExpandedWorkers);
  const toggle = (cwd: string) => {
    const [set, setSet, save] = isWorkerKey(cwd) ? ([expandedW, setExpandedW, saveExpandedWorkers] as const) : ([collapsed, setCollapsed, saveCollapsed] as const);
    const next = new Set(set);
    if (!next.delete(cwd)) next.add(cwd);
    save(next);
    setSet(next);
  };

  // Sessions shown per group or row key (not persisted); a row's id to focus once "Load more" has shown it.
  const [limits, setLimits] = useState<Record<string, number>>({});
  const focusId = useRef<string>(undefined);
  const listRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focusId.current) listRef.current?.querySelector<HTMLElement>(`[data-session-id="${CSS.escape(focusId.current)}"]`)?.focus();
    focusId.current = undefined;
  });
  const nested = nestWorkers(list, archived);
  const workersAction = (id: string, a: SessionAction) => {
    if (a === "cleanup-workers") return onCleanUp?.({ kind: "coordinator", id, title: list.find((x) => x.id === id)?.title ?? "" });
    if (a !== "close-finished" && a !== "remove-closed") return onAction(id, a);
    const c = workerCounts(nested.workers.get(id) ?? [], state);
    onWorkers?.(a === "close-finished" ? c.finished : c.closed, a === "close-finished" ? "close" : "remove", { id, title: list.find((x) => x.id === id)?.title ?? "" });
  };
  const rowProps = useStableProps({ onOpen, onAction: workersAction, onRenamed });
  const cleanable = !!onCleanUp;
  const top = nested.top;
  const keepAttention = (s: SessionListItem) => needsAttention(s, { activeId, state, unread });
  const merge: MergeContext | undefined = view.merge && origins ? { origins, sideOf: (cwd) => sideInfo(cwd)?.id ?? LOCAL_SIDE, sideOrder: sideOrder ?? [], worktrees: worktrees ?? {}, sideLabel: (cwd) => sideOf(cwd)?.label } : undefined;
  // The menu item shows when merging can matter: several Sides, or two projects of one repository.
  const canMerge = (sideOrder?.length ?? 0) > 1 || (origins ? new Set(Object.values(origins)).size < Object.keys(origins).length : false);
  const sideName = (cwd: string) => sideOf(cwd)?.label ?? sideInfo(cwd)?.label ?? t("sidebar.filter.thisMachine");
  const filters: FilterContext = { sideName, stateOf: state, attention: keepAttention };
  const values = () => ({ projects, worktrees: worktrees ?? {}, sideName, sideId: (cwd: string) => sideInfo(cwd)?.id ?? LOCAL_SIDE, sideOrder: sideOrder ?? [] });
  const shown = sortGroups(groupByCwd(top, query, projects, archived, worktrees, nested.workers, merge, filters), view.sort);
  // Needs attention: a coordinator lists just its workers that qualify too.
  const searching = !!query.text || query.tags.length > 0;
  // Search still finds every session, and the archived view lists archived ones only.
  const filtering = view.needsAttention && !searching && !archived;
  const workers = filtering ? attentionWorkers(nested.workers, keepAttention) : nested.workers;
  const filtered = filtering ? attentionOnly(shown, nested.workers, keepAttention) : undefined;
  const kept = filtered ? filtered.groups : shown;
  // Classic: the worktrees' sessions merge into the project's list (no worktree rows); `branches` labels those of a linked worktree.
  const classic = view.layout === "classic";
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
  // One side status line per side: under its first listed project; in a merged group under the first row of that Side (in the flat
  // layout under the header: it has no rows).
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
  // Menu targets come from the unfiltered, unsearched groups: search and Needs attention never shrink what an action covers.
  const unfiltered: { groups?: SessionGroup[] } = {};
  const baseGroup = (cwd: string) => {
    if (!unfiltered.groups) unfiltered.groups = groupByCwd(nested.top, "", projects, archived, worktrees, nested.workers, merge);
    return unfiltered.groups.find((g) => g.cwd === cwd);
  };
  const idle = (sessions: SessionListItem[], days: number) => idleTargets(sessions, nested.workers, { days, now: Date.now(), activeId, state });
  const menuBase = (sessions: () => SessionListItem[], where: string, prefix: string) => ({
    prefix,
    archivedView: archived,
    needsAttention: view.needsAttention,
    setNeedsAttention: (needsAttention: boolean) => setView({ needsAttention }),
    archiveCount: (days: number) => idle(sessions(), days).length,
    onArchive: (days: number) => onArchiveIdle?.(idle(sessions(), days), where, days),
  });
  /** The Side of each project of a merged group with several Sides, in the order of its rows; empty for any other group. */
  const sidesOf = (g: SessionGroup) => (g.repo && g.sides!.length > 1 ? g.sides!.map((id) => {
        const cwd = g.members.find((m) => (sideInfo(m)?.id ?? LOCAL_SIDE) === id) ?? g.cwd;
        return { cwd, title: sideOf(cwd)?.label ?? lastSegment(cwd) };
      }) : []);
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
      ...menuBase(() => groupSessions(baseGroup(g.cwd) ?? g), projectName(g.cwd), prefix),
      newSession: () => onNew(g.cwd),
      copyPath: onCopy && (() => (count("copyPath"), onCopy(g.cwd, "path"))),
      newWorktree: onNewWorktree && (mergedProjects(g).length > 1
        ? (() => {
            const own = mergedProjects(g).filter((m) => canWorktree(m.cwd)).map((m) => ({ label: t("sidebar.menu.createWorktreeSide", { side: m.title }), icon: <SideIcon cwd={m.cwd} />, onSelect: () => onNewWorktree(m.cwd, false) }));
            return own.length ? own : undefined;
          })()
        : canWorktree(g.cwd) ? (quick: boolean) => onNewWorktree(g.cwd, quick) : undefined),
      rename: onEditProject && (() => onEditProject(g.cwd)),
      projectSettings: onProjectSettings && (mergedProjects(g).length > 1 ? mergedProjects(g).map((m) => ({ label: t("sidebar.projectSettingsSide", { side: m.title }), icon: <SideIcon cwd={m.cwd} />, onSelect: () => onProjectSettings(m.cwd, m.title) })) : () => onProjectSettings(g.cwd, g.repo ? sideOf(g.cwd)?.label : undefined)),
      cleanUp: onCleanUp && (() => onCleanUp(g.repo ? { kind: "repository", cwds: g.members, name: projectName(g.cwd) } : { kind: "project", cwd: g.cwd })),
      info: sidesOf(g).map((x) => ({ icon: <SideIcon cwd={x.cwd} />, label: x.title })),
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
      info: g.repo && g.sides!.length > 1 ? [{ icon: <SideIcon cwd={project} />, label: [sideOf(project)?.label, r.path].filter(Boolean).join(" · ") }] : undefined,
      projectSettings: member && onProjectSettings ? () => onProjectSettings(project, sideOf(project)?.label) : undefined,
      tail: member
        ? { id: `${prefix}remove`, label: t("sidebar.menu.removeFromList"), onSelect: () => onRemove(project) }
        : onRemoveWorktree && !isBusy(r) && removableWorktree(worktrees?.[project] ?? [], r)
          ? { id: `${prefix}remove`, label: t("sidebar.menu.deleteWorktree"), onSelect: () => onRemoveWorktree(project, r.path) }
          : undefined,
    });
  };
  const activeSession = list.find((s) => s.id === activeId);
  // Select active session: open what hides the row (clearing a search or switching to the row's archived view first), then scroll to it; `focus`: move the focus to it; `ring`: ring it (shake to locate, never moves the focus).
  const [reveal, setReveal] = useState<{ id: string; focus: boolean; ring: boolean }>();
  const activeKeys = (() => {
    if (!activeSession) return undefined;
    const a = activeSession.archived;
    const nv = nestWorkers(list, a);
    return revealKeys(activeSession.id, groupByCwd(nv.top, "", projects, a, worktrees, nv.workers, merge), nv.workers, a);
  })();
  const revealActive = (focus: boolean, ring = false) => {
    const keys = activeKeys;
    if (!activeSession || !keys) return;
    const a = activeSession.archived;
    if (focus || ring) {
      setTags([]);
      setText("");
      setArchived(a);
    }
    setCollapsed((c) => {
      const next = new Set(c);
      for (const k of keys) next.delete(k);
      saveCollapsed(next);
      return next;
    });
    setExpandedW((c) => {
      const next = new Set([...c, ...keys.filter(isWorkerKey)]);
      saveExpandedWorkers(next);
      return next;
    });
    setReveal({ id: activeSession.id, focus, ring });
  };
  const servedReveal = useRef(revealSeq);
  const serveReveal = useEffectEvent(() => {
    // One-shot: a value present at mount (the list remounts after a re-pair) was served already.
    if (revealSeq && revealSeq !== servedReveal.current) revealActive(true);
    servedReveal.current = revealSeq;
  });
  useEffect(() => serveReveal(), [revealSeq]);
  const known = !!activeKeys;
  const alwaysSelect = view.alwaysSelect;
  const selectActive = useEffectEvent(() => {
    if (alwaysSelect && known) revealActive(false);
  });
  useEffect(() => selectActive(), [alwaysSelect, activeId, known]);
  useEffect(() => {
    if (!reveal) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-session-id="${CSS.escape(reveal.id)}"]`);
    if (!reveal.ring) row?.scrollIntoView({ block: "nearest" });
    if (reveal.focus) row?.focus();
    if (reveal.ring) ringLocate(row);
    setReveal(undefined);
  }, [reveal]);
  // GH-517: shake to locate: reveal the active row like Select active session (no focus move), then ring it.
  useShakeToLocate(() => {
    const el = listRef.current;
    const r = el?.getBoundingClientRect();
    // A hidden sidebar (display none, or a closed drawer moved off screen to the left) stays as it is.
    if (known && el?.checkVisibility?.() !== false && !(r && r.width > 0 && r.right <= 0)) revealActive(false, true);
  });
  const setAll = (update: (c: Set<string>) => Iterable<string>) =>
    setCollapsed((c) => {
      const next = new Set(update(c));
      saveCollapsed(next);
      return next;
    });
  // The other view's worker group keys stay as they are.
  const otherView = (k: string) => (archived ? k.startsWith("coordinator:") : k.startsWith("archived:"));
  const setWorkers = (update: (c: Set<string>) => Iterable<string>) =>
    setExpandedW((c) => {
      const next = new Set(update(c));
      saveExpandedWorkers(next);
      return next;
    });
  const allKeys = collapseKeys(groups, nested.workers, archived);
  const expandAll = () => {
    setAll(() => []);
    setWorkers((c) => [...c, ...allKeys.filter(isWorkerKey)]);
  };
  const collapseAll = () => {
    setAll((c) => [...c, ...allKeys.filter((k) => !isWorkerKey(k))]);
    setWorkers((c) => [...c].filter(otherView));
  };
  // While searching every match shows, also in collapsed groups and rows.
  const isOpen = (key: string) => searching || (isWorkerKey(key) ? expandedW.has(key) : !collapsed.has(key));
  const days = (all: SessionListItem[], depth: 0 | 1, key: string, name: string) => {
    key = archived ? `archived:${key}` : key;
    // While searching every match shows; the active, running and needs-input sessions always do.
    const { shown: sessions, hidden } = searching
      ? { shown: all, hidden: undefined }
      : limitSessions(all, limits[key] ?? SHOWN, (s) => s.id === activeId || !!workers.get(s.id)?.some((w) => w.id === activeId) || state(s) === "running" || state(s) === "needs_input" || !!workers.get(s.id)?.some((w) => state(w) === "running" || state(w) === "needs_input"));
    return [
      ...(view.dayHeaders ? byDay(sessions, now) : sessions.length ? [{ title: "", sessions }] : []).map((day) => (
        <div key={day.title}>
          {/* OpenCode Home day label: 28px, muted, weight 440, aligned with the row titles. */}
          {day.title && (
            <h4 className={cn("flex h-7 items-center font-normal text-muted-foreground text-sm", PAD[depth])} data-testid="day-header" data-part="day-header">
              {day.title}
            </h4>
          )}
          <ul className="flex flex-col gap-0.5">
            {day.sessions.map((s) => {
              const ws = workers.get(s.id) ?? [];
              const k = workerKey(s.id, archived);
              const needs = ws.some((w) => state(w) === "needs_input");
              const counts = nested.workers.get(s.id) && workerCounts(nested.workers.get(s.id)!, state);
              const row = (x: SessionListItem, d: Depth, worker?: { workerName: string; place: string }) => (
                <SessionRow
                  key={x.id}
                  s={x}
                  ago={timeAgo(x.lastActivity, now)}
                  st={state(x)}
                  compactGate={compactGate?.(x)}
                  loading={!!titleLoading?.(x)}
                  unread={unread.has(x.id)}
                  active={x.id === activeId}
                  renaming={renaming === x.id}
                  menuRename={!!renamingFromMenu}
                  depth={d}
                  classic={classic}
                  branch={branches.get(x.id)}
                  sideCwd={rowSides.get(x.id)}
                  tab={!!openTabs?.has(x.id)}
                  coordinator={!worker && !!counts}
                  finished={!worker && counts ? counts.finished.length : 0}
                  closedN={!worker && counts ? counts.closed.length : 0}
                  cleanable={cleanable}
                  {...worker}
                  {...rowProps}
                />
              );
              return (
                <Fragment key={s.id}>
                  {row(s, depth)}
                  {!!ws.length && (
                    <li>
                      <RowContextMenu
                        testId="workers-menu"
                        entries={() => {
                          const c = workerCounts(nested.workers.get(s.id) ?? [], state);
                          return workerEntries("workers-menu-", c, { close: () => onWorkers?.(c.finished, "close", { id: s.id, title: s.title }), remove: () => onWorkers?.(c.closed, "remove", { id: s.id, title: s.title }), cleanUp: onCleanUp && (() => onCleanUp({ kind: "coordinator", id: s.id, title: s.title })) });
                        }}
                      >
                      <button
                        className={cn("flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-muted-foreground text-xs outline-none transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none max-md:h-11 pointer-coarse:h-11", PAD[depth + 1])}
                        aria-expanded={isOpen(k)}
                        aria-label={`${t("sidebar.workersOf", { count: ws.length, title: displayTitle(s.title) })}${needs ? `, ${t("sidebar.state.needs_input")}` : ""}`}
                        onClick={() => toggle(k)}
                        data-testid="worker-group-toggle"
                        data-needs-input={needs || undefined}
                      >
                        <ChevronRightIcon className={cn("size-3.5 shrink-0 text-faint transition-transform motion-reduce:transition-none", isOpen(k) && "rotate-90")} aria-hidden />
                        <UsersIcon className="size-3.5 shrink-0 text-faint" aria-hidden />
                        <span>{t("sidebar.workers", { count: ws.length })}</span>
                        {needs && (
                          <>
                            <CircleAlertIcon className="size-3.5 shrink-0 text-warning" aria-hidden />
                            <span className="text-warning">{t("sidebar.state.needs_input")}</span>
                          </>
                        )}
                      </button>
                      </RowContextMenu>
                      {isOpen(k) && <ul className="flex flex-col gap-0.5">{ws.map((w) => row(w, (depth + 1) as Depth, { workerName: w.workerName ?? w.title, place: worktreeName(w.cwd, worktrees) ?? projectName(w.cwd) }))}</ul>}
                    </li>
                  )}
                </Fragment>
              );
            })}
          </ul>
        </div>
      )),
      hidden && (
        <button
          key="more"
          className={cn("flex h-8 w-full items-center rounded-md text-left text-muted-foreground text-sm outline-none transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none max-md:h-11 pointer-coarse:h-11", PAD[depth])}
          onClick={() => {
            focusId.current = hidden.id;
            setLimits((l) => ({ ...l, [key]: (l[key] ?? SHOWN) + MORE }));
          }}
          aria-label={t("sidebar.loadMoreIn", { name })}
          data-testid="load-more"
        >
          {t("sidebar.loadMore")}
        </button>
      ),
    ];
  };
  const emptyText = t(filtering ? "sidebar.noAttentionSessions" : "sidebar.noSessionsYet");
  const treeHint = searching ? t("sidebar.clearSearchFirst") : "";
  const header = (
    <div className="flex h-7 items-center pl-1.5 max-md:h-11">
      <h2 className="min-w-0 flex-1 truncate font-medium text-muted-foreground text-sm">{t("sidebar.projects")}</h2>
      <div className="flex shrink-0 items-center gap-0.5">
        <IconButton label={t("sidebar.openProject")} onClick={onOpenProject} testId="open-project">
          <FolderPlusIcon />
        </IconButton>
        {!!projects.length && (
          <>
            {!view.alwaysSelect && (
              <IconButton label={t(known ? "sidebar.selectActive" : "sidebar.selectActiveNone")} disabled={!known} onClick={() => revealActive(true)} testId="sidebar-select-active">
                <LocateFixedIcon />
              </IconButton>
            )}
            {!narrow && (
              <>
                <IconButton label={`${t("sidebar.expandAll")}${treeHint}`} disabled={searching} onClick={expandAll} testId="sidebar-expand-all">
                  <ChevronsUpDownIcon />
                </IconButton>
                <IconButton label={`${t("sidebar.collapseAll")}${treeHint}`} disabled={searching} onClick={collapseAll} testId="sidebar-collapse-all">
                  <ChevronsDownUpIcon />
                </IconButton>
              </>
            )}
            <SidebarOptions view={view} onView={setView} canMerge={canMerge} archived={archived} onArchived={toggleArchived} onExpand={expandAll} onCollapse={collapseAll} treeHint={treeHint} narrow={narrow} />
          </>
        )}
      </div>
    </div>
  );
  if (!projects.length)
    return (
      <div className="flex flex-col gap-2">
        {header}
        <p className="px-1.5 text-muted-foreground text-sm">{t("sidebar.noProjects")}</p>
        <Button variant="secondary" size="sm" className="mx-1.5 self-start max-md:h-11" onClick={onOpenProject} data-testid="empty-open-project">
          <FolderPlusIcon /> {t("sidebar.addProject")}
        </Button>
      </div>
    );
  return (
    <div className="flex min-h-0 flex-col gap-2">
      {header}
      <div className="flex items-center gap-1 max-md:gap-2">
        <SessionSearch
          tags={tags}
          text={text}
          values={values}
          inputRef={searchRef}
          onChange={(next, to) => {
            // A running or needs-attention tag leaves the archived view the toggle holds.
            if (archivedToggle && next.some((x) => x.key === "status" && x.value !== "archived")) setArchived(false);
            setTags(next);
            setText(to);
          }}
        />
        <IconButton
          label={t(archived ? "sidebar.showSessions" : "sidebar.showArchived")}
          pressed={archived}
          onClick={() => toggleArchived(!archived)}
          testId="archived-filter"
        >
          <ArchiveIcon />
        </IconButton>
      </div>
      {filtering && (
        <p className="flex items-center gap-2 px-1.5 text-muted-foreground text-xs max-md:min-h-11" data-testid="needs-attention-chip">
          <span>{t("sidebar.needsAttentionChip", { count: filtered!.hiddenTotal })}</span>
          <button type="button" className="cursor-pointer rounded text-foreground underline outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:px-2" onClick={() => setView({ needsAttention: false })} data-testid="needs-attention-show-all">
            {t("sidebar.showAll")}
          </button>
        </p>
      )}
      <nav className="-mx-1 flex min-h-0 flex-col gap-2 overflow-y-auto px-1" aria-label={t("sidebar.sessions")} data-testid="session-list" ref={listRef} onScroll={onListScroll}>
        <span id={emptyId} hidden>
          {t("sidebar.emptyRow")}
        </span>
        {archived && !!groups.length && (
          <p className="px-1.5 text-muted-foreground text-xs" data-testid="archived-caption">
            {t("sidebar.archivedSessions")}
          </p>
        )}
        {!groups.length && (
          <p className="px-1.5 text-muted-foreground text-sm">
            {searching
              ? emptySearch(query, archived, projects)
              : archived
                ? t("sidebar.noArchived")
                : filtering
                  ? t("sidebar.noAttentionShowAll")
                : t("sidebar.allArchived")}
          </p>
        )}
        {groups.map((g) => {
          const open = isOpen(groupKey(g));
          const sidesLabel = g.repo && g.sides!.length > 1 ? t("sidebar.sidesCount", { count: g.sides!.length }) : undefined;
          const groupSides = sidesOf(g);
          const toggleButton = (
            <button
              className="flex h-7 w-full items-center gap-2 rounded-md pr-1.5 pl-1.5 text-left max-md:pr-26 pointer-coarse:pr-38 max-md:pointer-coarse:pr-26 text-muted-foreground text-sm outline-none transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none max-md:h-11"
              aria-expanded={open}
              aria-label={sidesLabel ? t("sidebar.sidesNames", { name: projectName(g.cwd), count: g.sides!.length, sides: groupSides.map((x) => x.title).join(", ") }) : sideOf(g.cwd) ? `${projectName(g.cwd)} (${sideOf(g.cwd)!.label})` : undefined}
              onClick={() => toggle(groupKey(g))}
              data-testid="group-toggle" data-part="group-toggle"
            >
              <ProjectAvatar cwd={g.cwd} />
              <span className="min-w-0 truncate font-medium">{projectName(g.cwd)}</span>
              {sidesLabel ? (
                <span className="inline-flex h-4 shrink-0 select-none items-center gap-1 whitespace-nowrap rounded-xs border-[0.5px] bg-muted px-1 font-[530] text-[11px] text-muted-foreground leading-none tabular-nums" data-testid="sides-chip">
                  {sidesLabel}
                </span>
              ) : (
                <SideBadge cwd={g.cwd} short />
              )}
              {filtering && !!g.hidden && <span className="shrink-0 font-normal text-faint text-xs" data-testid="hidden-count">{t("sidebar.hiddenCount", { count: g.hidden })}</span>}
              <ChevronRightIcon className={cn("ml-auto size-4 shrink-0 text-faint transition-transform motion-reduce:transition-none", open && "rotate-90")} aria-hidden />
            </button>
          );
          return (
            <section key={groupKey(g)} data-testid="session-group" data-cwd={g.cwd}>
              <RowContextMenu testId="group-menu" entries={groupMenu(g, "group-menu-")}>
              <h3 className="group/project relative">
                <Tip
                  trigger={toggleButton}
                  tip={
                    <>
                      <span className="font-medium">{projectName(g.cwd)}</span>
                      {sidesLabel ? (
                        groupSides.map((x) => (
                          <span key={x.cwd} className="flex items-center gap-1.5">
                            <SideIcon cwd={x.cwd} className="text-background" />
                            <span>{x.title}</span>
                            <span className="opacity-70">· {sideStateText(x.cwd)}</span>
                          </span>
                        ))
                      ) : (
                        <span className="opacity-70">{g.cwd}</span>
                      )}
                    </>
                  }
                />
                {/* OpenCode project row actions: shown on hover or focus; always on touch screens (no hover there), any width. */}
                <span className={cn("absolute inset-y-0 right-0.5 flex items-center gap-0.5 opacity-100 transition-opacity group-focus-within/project:opacity-100 group-hover/project:opacity-100 motion-reduce:transition-none md:opacity-0 max-md:gap-2 pointer-coarse:gap-2 pointer-coarse:opacity-100", OVERLAY)}>
                  {onNewWorktree && !narrow && canWorktree(g.cwd) && (
                    <IconButton label={sidesOf(g).length ? t("sidebar.createWorktreeInSide", { name: projectName(g.cwd), side: sideOf(g.cwd)?.label ?? lastSegment(g.cwd) }) : t("sidebar.createWorktreeIn", { name: projectName(g.cwd) })} onClick={(e) => onNewWorktree(g.cwd, e.shiftKey)} testId="project-new-worktree" className="size-6">
                      <GitBranchPlusIcon />
                    </IconButton>
                  )}
                  <IconButton label={t("sidebar.newSessionIn", { name: projectName(g.cwd) })} onClick={() => onNew(g.cwd)} testId="project-new-session" className="size-6">
                    <SquarePenIcon />
                  </IconButton>
                  {narrow ? (
                    <RowMenu label={projectName(g.cwd)} testId="project-menu" entries={groupMenu(g, "project-menu-")} />
                  ) : (
                    <IconButton label={t("sidebar.removeNamedFromList", { name: projectName(g.cwd) })} onClick={() => (g.repo ? onRemove(g.cwd, g.members) : onRemove(g.cwd))} testId="project-remove" className="size-6">
                      <XIcon />
                    </IconButton>
                  )}
                </span>
              </h3>
              </RowContextMenu>
              {/* A collapsed merged group renders no rows: the lines meant for its rows show under the header then. */}
              {[...(statusAt.get(groupKey(g)) ?? []), ...(open ? [] : g.worktrees.filter((r) => statusRows.has(r.path)).map((r) => r.project ?? r.path))].map((cwd) => <SideStatusLine key={cwd} cwd={cwd} />)}
              {open && !g.sessions.length && !g.worktrees.length && <p className="py-1 pl-7 text-muted-foreground text-sm">{emptyText}</p>}
              {open && days(g.sessions, 0, g.cwd, projectName(g.cwd))}
              {open &&
                g.worktrees.map((r) => {
                  const rowOpen = isOpen(rowKey(r.path));
                  const kind = t(r.main ? "sidebar.kindMain" : "sidebar.kindWorktreeCap");
                  const branch = r.branch ?? lastSegment(r.path);
                  // The project the row belongs to; in a merged group with several Sides the row has its Side icon; the Side title and the kind are in the accessible name and the tooltip.
                  const project = r.project ?? g.cwd;
                  const rowSide = g.repo && g.sides!.length > 1 ? sideOf(project) : undefined;
                  const clone = g.repo && r.clone ? ` · ${r.clone}` : "";
                  // Below md: only what follows the last "/" (the ticket part of "user/GH-1-fix"); the full name is the aria label and tooltip.
                  // Two rows of the project with the same tail (alice/fix, bob/fix) keep the full branch; counted on all its rows, not just the searched ones.
                  const sameTail = (g.repo ? g.worktrees.filter((w) => w.side === r.side) : (worktrees?.[g.cwd] ?? g.worktrees)).filter((w) => lastSegment(w.branch ?? lastSegment(w.path)) === lastSegment(branch)).length > 1;
                  const shortBranch = sameTail ? branch : lastSegment(branch);
                  const label = `${rowSide ? `${rowSide.label} · ` : ""}${kind} : ${branch}${clone}`;
                  // The row text is the branch only: the kind is the row icon (house, branch), the Side an icon; the name and the tooltip say both.
                  const text = `${narrow ? shortBranch : branch}${clone}`;
                  const busy = isBusy(r);
                  // A linked worktree with no session at all is one line: no chevron, a click starts a session there.
                  const compact = !r.main && !r.outsideRoots && !r.sessions.length && !(baseGroup(g.cwd)?.worktrees.find((x) => x.path === r.path)?.sessions.length);
                  const rowButton = (
                      <button
                        className={cn("flex h-7 w-full items-center gap-2 rounded-md pl-6 text-left text-sm outline-none transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none max-md:h-11 max-md:pr-26 pointer-coarse:pr-26", r.outsideRoots ? "pr-8" : "pr-1.5", "text-muted-foreground")}
                        aria-expanded={compact ? undefined : rowOpen}
                        onClick={() => (compact ? onNew(r.path) : toggle(rowKey(r.path)))}
                        aria-label={`${label}${r.outsideRoots ? ` ${t("sidebar.outsideRoots")}` : ""}${busy ? `, ${t("sidebar.removing")}` : ""}`}
                        aria-describedby={compact ? emptyId : undefined}
                        data-testid="worktree-toggle"
                        data-empty={compact || undefined}
                      >
                        {busy ? <LoaderCircleIcon className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden /> : r.main ? <HouseIcon className="size-4 shrink-0 text-foreground" aria-hidden data-testid="main-mark" /> : <GitBranchIcon className="size-4 shrink-0 text-faint" aria-hidden />}
                        {rowSide && <SideIcon cwd={project} />}
                        <span className={cn("min-w-0 truncate", r.main ? "font-medium text-foreground" : compact ? "font-normal" : "font-medium")}>{text}</span>
                        {busy && (
                          <span className="shrink-0 text-xs" data-testid="worktree-removing">
                            {t("sidebar.removing")}
                          </span>
                        )}
                        {!compact && <ChevronRightIcon className={cn("ml-auto size-4 shrink-0 text-faint transition-transform motion-reduce:transition-none", rowOpen && "rotate-90")} aria-hidden />}
                      </button>
                  );
                  return (
                    <div key={r.path} data-testid="worktree-row" data-path={r.path}>
                      {/* OpenCode WorkspaceHeader: house or branch icon, <branch>, chevron; New session on hover. */}
                      <RowContextMenu testId="worktree-context-menu" entries={rowMenu(g, r, label, "worktree-context-")}>
                      <div className={cn("group/worktree relative", busy && "*:pointer-events-none opacity-50")} data-removing={busy || undefined} aria-busy={busy || undefined}>
                        <Tip
                          trigger={rowButton}
                          tip={
                            <>
                              <span>{`${rowSide ? `${rowSide.label} · ` : ""}${kind}`}</span>
                              <span className="font-medium">{`${branch}${clone}`}</span>
                              <span className="opacity-70">{r.outsideRoots ? t("sidebar.outsideRootsTitle", { path: r.path }) : r.path}</span>
                            </>
                          }
                        />
                        {/* Touch has no tooltip: outside the roots a lock takes New session's place (same slot as the touch actions). */}
                        {r.outsideRoots ? (
                          <span className="pointer-events-none absolute inset-y-0 right-0.5 flex items-center" aria-hidden>
                            <span className="grid size-6 place-items-center max-md:size-11 pointer-coarse:size-11">
                              <LockIcon className="size-4 text-faint" data-testid="worktree-outside" />
                            </span>
                          </span>
                        ) : (
                          <span className={cn("absolute inset-y-0 right-0.5 flex items-center opacity-100 transition-opacity group-focus-within/worktree:opacity-100 group-hover/worktree:opacity-100 motion-reduce:transition-none md:opacity-0 max-md:gap-2 pointer-coarse:gap-2 pointer-coarse:opacity-100", OVERLAY)}>
                            <IconButton label={t("sidebar.newSessionIn", { name: label })} onClick={() => onNew(r.path)} disabled={busy} testId="worktree-new-session" className="size-6">
                              <SquarePenIcon />
                            </IconButton>
                            {narrow || (g.repo && r.main) ? (
                              <RowMenu label={label} testId="worktree-menu" disabled={busy} entries={rowMenu(g, r, label, "worktree-menu-")} />
                            ) : (
                              onRemoveWorktree &&
                              removableWorktree(worktrees?.[project] ?? [], r) && (
                                <IconButton label={t("sidebar.removeNamed", { name: label })} onClick={() => onRemoveWorktree(project, r.path)} disabled={busy} onWarm={onWarmWorktree && (() => onWarmWorktree(project, r.path))} testId="worktree-remove" className="size-6">
                                  <Trash2Icon />
                                </IconButton>
                              )
                            )}
                          </span>
                        )}
                      </div>
                      </RowContextMenu>
                      {statusRows.has(r.path) && <SideStatusLine cwd={project} inset />}
                      {rowOpen && !compact && !r.sessions.length && <p className="py-1 pl-12 text-muted-foreground text-sm">{emptyText}</p>}
                      {rowOpen && !compact && days(r.sessions, 1, rowKey(r.path), label)}
                    </div>
                  );
                })}
            </section>
          );
        })}
      </nav>
    </div>
  );
}

const SessionRow = memo(function SessionRow({
  s,
  ago,
  st,
  compactGate,
  loading,
  unread,
  active,
  renaming,
  menuRename,
  depth,
  classic,
  branch,
  sideCwd,
  workerName,
  place,
  tab,
  coordinator,
  finished,
  closedN,
  cleanable,
  onOpen,
  onAction,
  onRenamed,
}: {
  s: SessionListItem;
  /** Title still a placeholder after a prompt (GH-133). */
  loading: boolean;
  /** Relative time of the last activity ("5m"). */
  ago: string;
  st: SessionState;
  compactGate?: QuickCompactGate;
  unread: boolean;
  active: boolean;
  renaming: boolean;
  menuRename: boolean;
  /** Indent level (PAD). */
  depth: Depth;
  /** Classic layout: the row says its state as text and, in a linked worktree, its branch. */
  classic?: boolean;
  branch?: string;
  /** Classic, merged group: the project cwd of a session not on this machine; the row shows its Side badge. */
  sideCwd?: string;
  /** A worker under its coordinator: the row shows its name, place and state as text. */
  workerName?: string;
  place?: string;
  /** The session has an open tab. */
  tab: boolean;
  /** A coordinator with listed workers: how many Close finished / Remove closed would act on. */
  coordinator: boolean;
  finished: number;
  closedN: number;
  /** The Clean up dialog is available: the coordinator menu offers Clean up workers…. */
  cleanable?: boolean;
  onOpen: (id: string) => void;
  onAction: (id: string, a: SessionAction) => void;
  onRenamed: (id: string, title: string | undefined) => void;
}) {
  const t = useT();
  const label = stateLabel(st);
  const sideBadge = use(SideLabel);
  const sideName = sideCwd ? sideBadge(sideCwd)?.label : undefined;
  // Classic: every state reads as text (workers already do).
  const stateText = classic && !workerName ? stateName(st) : undefined;
  const target: ActionTarget = {
    title: s.title,
    archived: s.archived,
    busy: st === "running" || st === "needs_input",
    transcript: s.transcript,
    compactGate,
    copyId: true,
    tab,
    worker: workerName ? { closed: st === "closed" } : undefined,
    coordinator: coordinator ? { finished, closed: closedN, cleanUp: cleanable } : undefined,
  };
  const act = (a: SessionAction) => onAction(s.id, a);
  if (renaming)
    return (
      <li className={cn("flex h-8 items-center pr-1.5 max-md:h-11", PAD[depth])}>
        <RenameInput title={s.title} onDone={(text) => onRenamed(s.id, text)} fromMenu={menuRename} />
      </li>
    );
  return (
    <SessionContextMenu target={target} onAction={act}>
      <li className="group relative">
        <button
          data-testid="session-item" data-part="session-item"
          data-session-id={s.id}
          data-state={st}
          className={cn(
            "flex h-10 w-full cursor-pointer items-center gap-2 rounded-md pr-8 max-md:pr-12 text-left text-sm outline-none transition-colors hover:bg-secondary/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none max-md:h-11",
            PAD[depth],
            active && "bg-secondary",
          )}
          aria-current={active ? "page" : undefined}
          data-worker={workerName}
          aria-label={(workerName ? [workerName, t("sidebar.worker"), stateName(st), place, unread && t("sidebar.unread")] : [displayTitle(s.title), stateText ?? label, branch && t("sidebar.branchNamed", { branch }), sideName, unread && t("sidebar.unread")]).filter(Boolean).join(", ")}
          onClick={() => onOpen(s.id)}
          title={workerName ? `${displayTitle(s.title)}\n${s.cwd}` : stateText ? `${displayTitle(s.title)} (${[stateText, branch, sideName].filter(Boolean).join(", ")})` : label ? `${displayTitle(s.title)} (${label})` : displayTitle(s.title)}
        >
          <EngineTag engine={s.engine} />
          {workerName ? (
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium text-foreground">{workerName}</span>
              <span className="truncate text-muted-foreground text-xs">{`${place} · ${stateName(st)}`}</span>
            </span>
          ) : stateText ? (
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex min-w-0 items-baseline gap-1.5">
                {loading ? <TitleSkeleton title={s.title} className="h-3.5 w-28" /> : <span className="min-w-0 truncate font-medium text-foreground">{displayTitle(s.title)}</span>}
                {branch && <span className="min-w-0 shrink-[2] truncate text-muted-foreground text-xs" data-testid="session-branch">{branch}</span>}
                {sideCwd && sideName && <span className="self-center"><SideBadge cwd={sideCwd} short /></span>}
              </span>
              <span className="truncate text-muted-foreground text-xs" data-testid="session-state">{stateText}</span>
            </span>
          ) : loading ? (
            <TitleSkeleton title={s.title} className="h-3.5 w-28" />
          ) : (
            <span className="min-w-0 flex-1 truncate font-medium text-foreground">{displayTitle(s.title)}</span>
          )}
          {unread && <span className="size-1.5 shrink-0 rounded-full bg-info" data-testid="unread-marker" aria-hidden />}
          <StateIcon state={st} />
          <span className="shrink-0 text-muted-foreground text-xs tabular-nums">{ago}</span>
        </button>
        <SessionMenu
          target={target}
          onAction={act}
          className="-translate-y-1/2 absolute top-1/2 right-1 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-popup-open:opacity-100 pointer-coarse:opacity-100"
        />
      </li>
    </SessionContextMenu>
  );
});
