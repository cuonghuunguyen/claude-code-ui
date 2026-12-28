// Actions slice: rename, archive, delete, projects (open, create, clone, remove), worktrees, workers, Clean up, labels, project settings, sidebar row state
// (App.tsx 411-412, 422-423, 525-526, 796-846, 1913-1966 (projects), 1968-1989, 1996-2082, 2102-2109, 2143-2230, 3896-3906).
import { type ProjectOpenResult, type SessionListItem, type WorktreeCreateResult, type WorktreeRemoveResult, type WorktreeStatusResult } from "@claude-ui/protocol";
import type { CloneProgressMessage, Request } from "@web/client.ts";
import { lastSegment, type RemovingWt } from "@web/app-shell.ts";
import { BLOCK_TEXT, ignoredText, type CleanupScope } from "@web/cleanup.ts";
import { titleLoading } from "@web/optimistic.ts";
import { inProject, keepsBranch, patchSession, removableWorktree, removeWorktreeText, repoOf } from "@web/sessions.ts";
import type { SessionAction } from "@web/session-action.ts";
import { sameRecord, sameSet } from "@web/stable.ts";
import { tabState } from "@web/store.ts";
import { workerState } from "@web/workers.ts";
import type { CloneProgress, ProjectMode } from "@/git/open-project.types.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { ActionsSlice, App } from "./app-types.ts";
import { stable, sticky } from "./runes.svelte.ts";

type RemovingWorker = NonNullable<ActionsSlice["removingWorker"]>;

export function createActions(app: App): ActionsSlice {
  let renaming = $state.raw<ActionsSlice["renaming"]>();
  let deleting = $state.raw<string>();
  let continuing = $state.raw<string>();
  let removing = $state.raw<string>();
  let removingAll = $state.raw<string[]>();
  let openingProject = $state.raw<false | ProjectMode>(false);
  let worktreeJob = $state.raw<ActionsSlice["worktreeJob"]>();
  let creatingWt = $state.raw<string>();
  let removingWt = $state.raw<RemovingWt>();
  /** Worktrees this page removes now (the dialog's Remove and a running Clean up): their rows show Removing…. */
  let removingPaths = $state.raw<ReadonlySet<string>>(new Set());
  let removingWorker = $state.raw<RemovingWorker>();
  let alsoWorktree = $state.raw(false);
  let removingWorkers = $state.raw<ActionsSlice["removingWorkers"]>();
  let archiving = $state.raw<ActionsSlice["archiving"]>();
  let cleanup = $state.raw<CleanupScope>();
  let labeling = $state.raw<string>();
  let projectSettings = $state.raw<ActionsSlice["projectSettings"]>();

  // The dialogs keep their text while they close (a render-phase `last` ref in React).
  const lastRemoving = sticky(() => removing);
  const lastRemovingAll = sticky(() => removingAll);
  const lastRemovingWt = sticky(() => removingWt);
  const lastRemovingWorker = sticky(() => removingWorker);
  const lastRemovingWorkers = sticky(() => removingWorkers);
  const lastArchiving = sticky(() => archiving);

  /** Set on Remove project confirm: the row that takes the focus when the dialog closes. */
  let removed: { next?: string } | undefined;
  /** Set on Remove worktree confirm: the project whose group toggle takes the focus. */
  let removedWt: string | undefined;
  /** A newer ask replaces an older one still checking: its late reply is dropped. */
  let askToken: object | undefined;
  /** The last status of each worktree (warming, remove dialog), and the warm in flight: one at a time, once per 10 s per path. */
  const wtStatus = new Map<string, WorktreeStatusResult>();
  let warmed = { project: "", path: "", at: 0, scan: "" };

  const client = () => app.conn.client!;
  const setError = (m: string | undefined) => (app.conn.error = m);
  const setToast = app.ui.setToast;

  // Open project and its siblings list the projects again (a folder may have been added meanwhile).
  $effect(() => {
    if (openingProject) void app.conn.refreshList();
  });
  /** Creates a worktree of `project`'s repository and opens the new-session tab in it (prompt held until git is done). */
  async function newWorktree(project: string) {
    if (worktreeJob && !worktreeJob.error) return;
    setError(undefined);
    worktreeJob = { project };
    app.send.newSession(project);
    try {
      const { path } = await client().request<WorktreeCreateResult>({ type: "worktree.create", cwd: project });
      await app.conn.refreshList();
      if (app.send.draftCwd === project) app.send.draftCwd = path;
      worktreeJob = undefined;
    } catch (e) {
      worktreeJob = { project, error: (e as Error).message };
    }
  }

  /** Create worktree modal done: a new-session tab in the new worktree. */
  async function openInWorktree(project: string, path: string) {
    creatingWt = undefined;
    setError(undefined);
    app.send.newSession(project);
    await app.conn.refreshList();
    if (app.send.draftCwd === project) app.send.draftCwd = path;
  }

  const cleanupRequest = <T>(m: Request) => client().request<T>(m);

  function warmWorktree(project: string, path: string) {
    const w = warmed;
    if (w.path === path && Date.now() - w.at < 10_000) return;
    if (w.scan) void app.conn.client?.request({ type: "worktree.cancel", cwd: w.project, scan: w.scan }).catch(() => {});
    const scan = crypto.randomUUID();
    warmed = { project, path, at: Date.now(), scan };
    app.conn.client?.request<WorktreeStatusResult>({ type: "worktree.status", cwd: project, path, scan }).then(
      (st) => wtStatus.set(path, st),
      () => {},
    );
  }

  async function askRemoveWorktree(project: string, path: string) {
    setError(undefined);
    // The dialog opens at once; the status (the cached one meanwhile) fills it in.
    const branch = app.conn.worktrees[project]?.find((w) => w.path === path)?.branch ?? lastSegment(path);
    const tok = {};
    askToken = tok;
    removingWt = { project, path, branch, cached: wtStatus.get(path), checking: true };
    try {
      const st = await client().request<WorktreeStatusResult>({ type: "worktree.status", cwd: project, path });
      if (askToken !== tok) return;
      wtStatus.set(path, st);
      const c = removingWt;
      if (c?.path === path) removingWt = { ...c, branch: st.branch, status: st, checking: false };
    } catch (e) {
      if (askToken !== tok) return;
      const c = removingWt;
      if (c?.path === path) removingWt = { ...c, checking: false, error: (e as Error).message };
    }
  }

  function markRemoving(path: string, on: boolean) {
    const n = new Set(removingPaths);
    if (on) n.add(path);
    else n.delete(path);
    removingPaths = n;
  }

  /** Removes in the background: the row shows Removing… until the list refresh drops it; a failure restores it and says why. */
  async function removeWorktree(w: { project: string; path: string; branch?: string; status?: WorktreeStatusResult }) {
    markRemoving(w.path, true);
    try {
      // The counts the user saw: the daemon checks again and refuses (`stale`) when there is more work now.
      const st = w.status;
      const r = await client().request<WorktreeRemoveResult>({ type: "worktree.remove", cwd: w.project, path: w.path, ...(st && { expectSafe: st.safety === "safe", expect: { uncommitted: st.uncommitted, ahead: st.ahead } }) });
      if (r?.ignoredDeleted) setToast(t("app.main.removedIgnored", { name: w.branch ?? lastSegment(w.path), ignored: ignoredText(r.ignoredDeleted) }));
      if (app.send.draftCwd === w.path) app.send.draftCwd = w.project;
      await app.conn.refreshList();
    } catch (e) {
      setError(t("app.main.worktreeNotRemoved", { name: w.branch ?? lastSegment(w.path), message: (e as Error).message }));
    } finally {
      markRemoving(w.path, false);
    }
  }

  /** Rename, archive and delete; the daemon's `sessions.changed` then updates every tab, this one too. */
  function sessionAction(where: "list" | "tab") {
    return (sessionId: string, a: string) => {
      const act = a as SessionAction;
      setError(undefined);
      if (act === "rename" || act === "rename-inline") return void (renaming = { id: sessionId, in: where, menu: act === "rename" });
      if (act === "delete") return void (deleting = sessionId);
      if (act === "continue-side") return void (continuing = sessionId);
      if (act === "quick-compact") return void app.asides.requestQuickCompact(sessionId).catch((e: Error) => setError(t("app.prompt.quickCompactFailed", { message: e.message })));
      if (act === "copy-id") return app.ui.copyText(sessionId, "session ID");
      if (act === "close-tab") return void app.ws.close(sessionId);
      if (act === "unwatch") {
        const by = app.conn.list.find((x) => x.id === sessionId)?.watchedBy;
        return void (by && unwatch(by, [sessionId]).catch(() => {}));
      }
      if (act === "close-worker") return void runWorkers([sessionId], "close");
      if (act === "remove-worker") return void askRemoveWorker(sessionId);
      if (act === "schedule-here") return app.scheduled.scheduleIn(sessionId);
      if (act === "open-schedule") {
        const id = app.conn.list.find((x) => x.id === sessionId)?.scheduledTaskId;
        return void (id && app.scheduled.show(id));
      }
      // The sidebar resolves the bulk actions to worker ids (onWorkers).
      if (act === "close-finished" || act === "remove-closed" || act === "cleanup-workers") return;
      // Shown at once like a rename; a failed archive restores the list.
      app.conn.list = patchSession(app.conn.list, sessionId, { archived: act === "archive" });
      client()
        .request({ type: "session.archive", sessionId, archived: act === "archive" })
        .catch((e: Error) => (setError(e.message), void app.conn.refreshList()));
    };
  }

  /** The user stops Assistant `assistantId` watching `ids` (absent: all it watches). Shown at once; a failed request restores the list, shows the error and rejects. */
  function unwatch(assistantId: string, ids?: string[]): Promise<unknown> {
    app.conn.list = ids ? ids.reduce((l, id) => patchSession(l, id, { watchedBy: undefined }), app.conn.list) : app.conn.list.map((s) => (s.watchedBy === assistantId ? { ...s, watchedBy: undefined } : s));
    return client()
      .request({ type: "assistant.unwatch", sessionId: assistantId, ...(ids && { sessionIds: ids }) })
      .catch((e: Error) => (setError(e.message), void app.conn.refreshList(), Promise.reject(e)));
  }

  function renamed(sessionId: string, title: string | undefined) {
    renaming = undefined;
    if (!title) return;
    // Shown at once; a failed rename restores the list title.
    app.conn.list = patchSession(app.conn.list, sessionId, { title });
    client()
      .request({ type: "session.rename", sessionId, title })
      .catch((e: Error) => (setError(e.message), void app.conn.refreshList()));
  }

  /** worker.close / worker.remove per worker (GH-358): a toast when all went through, else the first error and a list refresh. */
  async function runWorkers(ids: string[], a: "close" | "remove") {
    if (!ids.length) return;
    setError(undefined);
    const results = await Promise.allSettled(ids.map((sessionId) => client().request({ type: a === "close" ? "worker.close" : "worker.remove", sessionId })));
    const bad = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    if (bad.length) {
      setError(t(a === "close" ? "app.main.workersCloseFailed" : "app.main.workersRemoveFailed", { done: ids.length - bad.length, count: ids.length, message: (bad[0]!.reason as Error).message }));
      void app.conn.refreshList();
    } else setToast(t(a === "close" ? "app.main.workersClosed" : "app.main.workersRemoved", { count: ids.length }));
  }

  /** Remove worker: asks first; offers the worker's own worktree too when the app may remove it. */
  async function askRemoveWorker(id: string) {
    const w = app.conn.list.find((s) => s.id === id);
    if (!w) return;
    setError(undefined);
    alsoWorktree = false;
    const worktrees = app.conn.worktrees;
    const hit = Object.entries(worktrees).flatMap(([project, rows]) => rows.filter((r) => r.path === w.cwd && rows.find((x) => x.main)?.path === project && removableWorktree(rows, r)).map((r) => ({ project, path: r.path })))[0];
    const others = hit ? app.conn.list.filter((s) => s.id !== id && s.cwd === hit.path).length : 0;
    removingWorker = { id, name: w.workerName ?? w.title, ...hit, others, loading: !!hit };
    if (!hit) return;
    const patch = (p: Partial<RemovingWorker>) => {
      const c = removingWorker;
      if (c?.id === id) removingWorker = { ...c, ...p };
    };
    try {
      const st = await client().request<WorktreeStatusResult>({ type: "worktree.status", cwd: hit.project, path: hit.path });
      if (st.safety === "blocked") patch({ loading: false, error: t("app.main.worktreeBlocked", { branch: st.branch, reason: BLOCK_TEXT[st.blocked!] }) });
      else patch({ loading: false, branch: st.branch, status: st, text: removeWorktreeText(st, { keepsBranch: keepsBranch(app.conn.worktrees[hit.project], hit.path) }) });
    } catch (e) {
      patch({ loading: false, error: (e as Error).message });
    }
  }

  async function removeWorker(w: RemovingWorker, withWorktree: boolean) {
    setError(undefined);
    try {
      await client().request({ type: "worker.remove", sessionId: w.id });
    } catch (e) {
      return setError((e as Error).message);
    }
    setToast(t("app.main.workerRemoved", { name: w.name }));
    if (withWorktree && w.project && w.path) await removeWorktree({ project: w.project, path: w.path, status: w.status });
  }

  /** Archive idle sessions older than N days: shown at once; a failed request restores the list. At most 8 requests at a time. */
  async function archiveIdle(ids: string[]) {
    setError(undefined);
    app.conn.list = ids.reduce((x, id) => patchSession(x, id, { archived: true }), app.conn.list);
    const failed: Error[] = [];
    for (let i = 0; i < ids.length; i += 8) {
      const rs = await Promise.allSettled(ids.slice(i, i + 8).map((sessionId) => client().request({ type: "session.archive", sessionId, archived: true })));
      for (const r of rs) if (r.status === "rejected") failed.push(r.reason as Error);
    }
    if (failed.length) {
      setError(t("app.main.archiveFailed", { done: ids.length - failed.length, count: ids.length, message: failed[0]!.message }));
      void app.conn.refreshList();
    } else setToast(t("app.main.archived", { count: ids.length }));
  }

  function deleteSession(sessionId: string) {
    deleting = undefined;
    client()
      .request({ type: "session.delete", sessionId })
      .catch((e: Error) => setError(e.message));
  }

  async function openProject(path: string, side?: string) {
    const { cwd } = await client().request<ProjectOpenResult>({ type: "project.open", cwd: path, ...(side && { side }) });
    openingProject = false;
    await app.conn.refreshList();
    await app.workspaces.join(cwd);
    app.send.newSession(cwd, true);
  }

  /** New project / Clone repository: the folder is a project now; the dialog closes and a new session starts in it, as after Open project. */
  async function projectAdded(cwd: string) {
    openingProject = false;
    await app.conn.refreshList();
    await app.workspaces.join(cwd);
    app.send.newSession(cwd, true);
  }
  async function createProject({ parent, name, gitInit, side }: { parent: string; name: string; gitInit: boolean; side?: string }) {
    const { cwd } = await client().request<ProjectOpenResult>({ type: "project.create", path: parent, name, gitInit, ...(side && { side }) });
    await projectAdded(cwd);
  }
  async function cloneRepo({ parent, url, name, id, side }: { parent: string; url: string; name: string; id: string; side?: string }, onProgress: (p: CloneProgress) => void) {
    const { cwd } = await client().stream<ProjectOpenResult, CloneProgressMessage>({ type: "project.clone", path: parent, url, name, id, ...(side && { side }) }, ({ line, phase, percent }) => onProgress({ line, phase, percent }));
    await projectAdded(cwd);
  }

  /** Removes the project from the list (files and transcripts stay) and closes its session tabs; with it the other added projects of its repository (one sidebar group). */
  async function removeProject(cwd: string, all?: string[]) {
    setError(undefined);
    const roots = all?.length ? all : [cwd];
    const worktrees = app.conn.worktrees;
    const gone = app.conn.projects.filter((p) => roots.some((r) => repoOf(p, worktrees) === repoOf(r, worktrees)));
    try {
      for (const p of gone.length ? gone : roots) await client().request({ type: "project.remove", cwd: p });
      // Gone at once; the list refresh below scans every transcript and can take seconds.
      app.conn.projects = app.conn.projects.filter((x) => !gone.includes(x) && !roots.includes(x));
      app.ws.closeTabs(new Set(app.conn.list.filter((s) => roots.some((r) => inProject(r)(s))).map((s) => s.id)));
      if (app.send.draftCwd && roots.includes(app.send.draftCwd)) app.send.draftCwd = undefined;
      await app.conn.refreshList();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Sidebar rows read content-stable maps: a row re-renders when its own state changes, not on every event.
  const listState = (s: SessionListItem) => (s.coordinatorId ? workerState(s, app.conn.views[s.id]) : (tabState(app.conn.views[s.id]) ?? s.state));
  // The Engine decides whether a background task disables the compact or only asks.
  // `follows.views()` is not reactive: reading `conn.views` makes the gate follow the live view.
  const gateOf = (s: SessionListItem) => (void app.conn.views[s.id], app.asides.compactGateFor(s.id, s.state));
  const rowStates = stable(() => Object.fromEntries(app.conn.list.map((s) => [s.id, listState(s)])), sameRecord);
  const rowLoading = stable(() => new Set(app.conn.list.filter((s) => titleLoading(s.title, app.send.prompted.has(s.id))).map((s) => s.id)), sameSet);
  const rowGates = stable(() => Object.fromEntries(app.conn.list.map((s) => [s.id, gateOf(s)])), sameRecord);

  const slice = {
    get renaming() {
      return renaming;
    },
    set renaming(v) {
      renaming = v;
    },
    get deleting() {
      return deleting;
    },
    set deleting(v) {
      deleting = v;
    },
    get removing() {
      return removing;
    },
    set removing(v) {
      removing = v;
    },
    get removingAll() {
      return removingAll;
    },
    set removingAll(v) {
      removingAll = v;
    },
    get continuing() {
      return continuing;
    },
    set continuing(v) {
      continuing = v;
    },
    get openingProject() {
      return openingProject;
    },
    set openingProject(v) {
      openingProject = v;
    },
    get worktreeJob() {
      return worktreeJob;
    },
    set worktreeJob(v) {
      worktreeJob = v;
    },
    get creatingWt() {
      return creatingWt;
    },
    set creatingWt(v) {
      creatingWt = v;
    },
    get removingWt() {
      return removingWt;
    },
    set removingWt(v) {
      removingWt = v;
    },
    get removingWorker() {
      return removingWorker;
    },
    set removingWorker(v) {
      removingWorker = v;
    },
    get alsoWorktree() {
      return alsoWorktree;
    },
    set alsoWorktree(v) {
      alsoWorktree = v;
    },
    get removingWorkers() {
      return removingWorkers;
    },
    set removingWorkers(v) {
      removingWorkers = v;
    },
    get archiving() {
      return archiving;
    },
    set archiving(v) {
      archiving = v;
    },
    get cleanup() {
      return cleanup;
    },
    set cleanup(v) {
      cleanup = v;
    },
    get labeling() {
      return labeling;
    },
    set labeling(v) {
      labeling = v;
    },
    get projectSettings() {
      return projectSettings;
    },
    set projectSettings(v) {
      projectSettings = v;
    },
    sessionAction,
    unwatch,
    renamed,
    deleteSession,
    removeProject,
    openProject,
    createProject,
    cloneRepo,
    newWorktree,
    openInWorktree,
    askRemoveWorktree,
    removeWorktree,
    warmWorktree,
    removingPath: (path) => removingPaths.has(path),
    markRemoving,
    askRemoveWorker,
    runWorkers,
    archiveIdle,
    cleanupRequest,
    rowStateOf: (s) => rowStates.current[s.id] ?? s.state,
    rowLoadingOf: (s) => rowLoading.current.has(s.id),
    rowGateOf: (s) => rowGates.current[s.id],
    listState,
  } as Omit<ActionsSlice, "last" | "confirmRemoveProject" | "takeRemovedRow" | "confirmRemoveWorktree" | "cancelRemoveWorktree" | "takeRemovedWt" | "confirmRemoveWorker">;
  // Dialog support: the `last` values, the focus targets and the confirm steps (read by shell-confirm-dialogs).
  return Object.assign(slice, {
    last: {
      get removing() {
        return lastRemoving.current;
      },
      get removingAll() {
        return lastRemovingAll.current;
      },
      get removingWt() {
        return lastRemovingWt.current;
      },
      get removingWorker() {
        return lastRemovingWorker.current;
      },
      get removingWorkers() {
        return lastRemovingWorkers.current;
      },
      get archiving() {
        return lastArchiving.current;
      },
    },
    /** Remove project confirm: the row below (else above) is taken now: once project.remove answers, the removed row may be gone. */
    confirmRemoveProject() {
      const cwd = removing!;
      const cwds = [...document.querySelectorAll<HTMLElement>('[data-testid="session-group"]')].map((r) => r.dataset.cwd);
      const at = cwds.indexOf(cwd);
      removed = { next: cwds[at + 1] ?? cwds[at - 1] };
      const all = removingAll;
      removing = undefined;
      removingAll = undefined;
      void removeProject(cwd, all);
    },
    takeRemovedRow(): { next?: string } | undefined {
      const r = removed;
      removed = undefined;
      return r;
    },
    confirmRemoveWorktree() {
      const w = removingWt!;
      removedWt = w.project;
      askToken = undefined;
      removingWt = undefined;
      void removeWorktree(w);
    },
    cancelRemoveWorktree() {
      askToken = undefined;
      removingWt = undefined;
    },
    takeRemovedWt(): string | undefined {
      const p = removedWt;
      removedWt = undefined;
      return p;
    },
    confirmRemoveWorker() {
      const w = removingWorker!;
      removingWorker = undefined;
      void removeWorker(w, alsoWorktree && !w.loading && !w.error);
    },
  } satisfies Pick<ActionsSlice, "last" | "confirmRemoveProject" | "takeRemovedRow" | "confirmRemoveWorktree" | "cancelRemoveWorktree" | "takeRemovedWt" | "confirmRemoveWorker">);
}
