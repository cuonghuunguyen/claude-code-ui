// session.list of the Sessions module (sessions.ts, its only importer): what the Engines store and what is loaded, as one list.
import { DEFAULT_ENGINE, type ListResult, type SessionListItem, type Worktree } from "@claude-ui/protocol";
import type { Catalogues, CatalogueList, ListCtx } from "./engine-catalogue.ts";
import { cleanLinks } from "./handoff.ts";
import { trim, type Projects } from "./projects.ts";
import type { Session } from "./session.ts";
import type { SessionSettingsStore } from "./session-settings.ts";

export type SessionListDeps = {
  catalogues(): Catalogues;
  settings: Pick<SessionSettingsStore, "get" | "entries" | "ids" | "prune">;
  saveSettings(change: () => void): void;
  /** The canonical path when inside the roots. */
  allowed(path: unknown): string | undefined;
  projects: Projects;
  worktreesOf(cwd: string): Promise<Worktree[] | undefined>;
  originOf(cwd: string): Promise<string | undefined>;
  isAssistantDir(path: string): boolean;
  assistantCwd(): string;
  /** The worktree folders this list shows (inside the roots). */
  shownWorktrees(paths: Set<string>): void;
  /** The settings entry stays although no Engine listed the session. */
  keepEntry(id: string): boolean;
  loaded(): Iterable<Session>;
  has(id: string): boolean;
  title(s: Session): Promise<string>;
  /** Why the Engine of the session is turned off. */
  off(id: string, live: Session): unknown;
};

export function createSessionList(deps: SessionListDeps): () => Promise<ListResult> {
  const { settings, projects, allowed, isAssistantDir } = deps;

  /**
   * session.list: every tab asks on each sessions.changed, turn start and end and focus, often at once. Requests that arrive
   * while a list runs share one list that starts after it (so it still sees what changed before them), not one list each.
   */
  let listing: Promise<ListResult> | undefined;
  let nextListing: Promise<ListResult> | undefined;
  function list(): Promise<ListResult> {
    if (!listing) return (listing = listNow().finally(() => (listing = undefined)));
    return (nextListing ??= listing.catch(() => {}).then(() => ((nextListing = undefined), list())));
  }

  async function listNow(): Promise<ListResult> {
    const catalogues = deps.catalogues();
    // One read of sessions.json per list (settings.get() reads the file again on every call, json-file.ts), made when the first catalogue asks.
    let snapshot: ReturnType<ListCtx["read"]> | undefined;
    const read = () =>
      (snapshot ??= (() => {
        const linked = new Map(settings.entries());
        // A coordinator is a session with a worker.
        const coordinators = new Set([...linked.values()].flatMap((l) => (l.coordinatorId && l.name ? [l.coordinatorId] : [])));
        const links = (id: string) => {
          const l = linked.get(id);
          return {
            ...(coordinators.has(id) && { coordinator: true as const }),
            ...(l?.coordinatorId && l.name && { coordinatorId: l.coordinatorId, workerName: l.name }),
            ...(l?.assistant && { assistant: true as const }),
            ...(l?.assistantId && { origin: "assistant" as const }),
            ...(l?.watchedBy && { watchedBy: l.watchedBy }),
            ...(l?.interrupted && { interrupted: l.interrupted }),
            ...(l?.scheduled && { scheduledTaskId: l.scheduled.taskId }),
            ...(cleanLinks(l?.continuedTo) && { continuedTo: cleanLinks(l?.continuedTo)! }),
          };
        };
        return { linked, links };
      })());
    const lists: CatalogueList[] = [];
    const items = new Map<string, SessionListItem>();
    // The Engines whose store is one global scan list first: their sessions seed the project list.
    for (const c of catalogues.all)
      if (c.listScope === "roots") {
        const l = await c.list({ read });
        lists.push(l);
        for (const i of l.items) items.set(i.id, i);
      }
    // Sessions whose stored data was never seen in this run (no prompt sent, or its first prompt failed before the CLI wrote one).
    for (const s of deps.loaded())
      // A Scheduled run has its name before its Engine lists it.
      if (!items.has(s.id) && !deps.off(s.id, s) && !read().linked.get(s.id)?.ownerId) items.set(s.id, { ...s.info(), title: read().linked.get(s.id)?.scheduled ? await deps.title(s) : "New session", lastActivity: s.createdAt, archived: false, transcript: false, ...(!s.live() && { live: false as const }), ...read().links(s.id) });
    const listed = [...items.values()];
    // Upgrade from "every transcript cwd is a project": the projects with saved claude-ui state stay, once.
    if (!projects.seeded)
      try {
        const saved = new Set(settings.ids());
        projects.seed(listed.filter((s) => saved.has(s.id) && !isAssistantDir(s.cwd)));
      } catch (err) {
        // In memory it holds; the next start seeds again.
        console.error("saving projects failed:", err);
      }
    // An added project whose directory is gone or left the roots is not listed (its New session would fail).
    const open = projects.list(listed).filter((cwd) => allowed(cwd));
    const worktrees: Record<string, Worktree[]> = {};
    await Promise.all(
      open.map(async (cwd) => {
        const l = await deps.worktreesOf(cwd);
        if (l) worktrees[cwd] = l;
      }),
    );
    const origins: Record<string, string> = {};
    await Promise.all(
      open.map(async (cwd) => {
        // The project's own folder: a linked worktree of a bare repository has no main entry, and every worktree shares the common dir.
        const key = await deps.originOf(cwd);
        if (key) origins[cwd] = key;
      }),
    );
    const worktreePaths = new Set(Object.values(worktrees).flatMap((l) => l.filter((w) => !w.outsideRoots).map((w) => w.path)));
    deps.shownWorktrees(worktreePaths);
    // Sessions of a project's worktrees show under the project (outside the roots there are none: `listed` has only allowed cwds).
    const shown = new Set([...open, ...worktreePaths]);
    const byId = new Map(listed.map((s) => [s.id, s]));
    // The Engines whose store is asked per folder list after the project list, for the shown folders.
    for (const c of catalogues.all)
      if (c.listScope === "folders") {
        const l = await c.list({ read, folders: [...shown] });
        lists.push(l);
        for (const i of l.items) byId.set(i.id, i);
      }
    const all2 = [...byId.values()];
    // Entries of sessions deleted outside this daemon (CLI, file removed): no stored data and not live (session-settings.ts prune).
    // Each Engine keeps the entries of what it listed, or of what it did not ask about.
    // Without the Codex engine nobody knows its sessions: their modes stay for the next run with it.
    deps.saveSettings(() => settings.prune((id) => deps.has(id) || lists.some((l) => l.keep(id)) || deps.keepEntry(id)));
    // Assistant sessions list whatever the Project list (the folder is no Project).
    const topIds = new Set(all2.filter((s) => shown.has(trim(s.cwd)) || s.assistant).map((s) => s.id));
    return {
      engines: catalogues.all.filter((c) => !c.off?.()).map((c) => c.entry()),
      projects: open,
      recentProjects: projects.recent(listed.filter((s) => !s.assistant && !isAssistantDir(s.cwd))).filter((r) => !shown.has(r.cwd)),
      assistant: { cwd: deps.assistantCwd() },
      worktrees,
      origins,
      // A worker of a listed coordinator shows under it, also when the user removed the worker's project.
      // An Aside is not listed (the OpenCode catalogues name every fork).
      sessions: all2.filter((s) => !read().linked.get(s.id)?.ownerId && !settings.get(s.id)?.ownerId && (topIds.has(s.id) || (s.coordinatorId && topIds.has(s.coordinatorId)))).sort((a, b) => b.lastActivity - a.lastActivity),
      permissionModes: catalogues.byName(DEFAULT_ENGINE)?.entry().permissionModes ?? [],
    };
  }

  return list;
}
