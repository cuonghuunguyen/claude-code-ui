// `app.workspaces` = which projects show; `app.ws` = the Workspace layout (tabs), one per workspace.
import { isStandalone, ownerOf } from "@web/pane-ref.ts";
import { hashTab } from "@web/app-shell.ts";
import { FOCUS_TAB, NEW_TAB, runFromHash } from "@web/tabs.ts";
import { loadSaved, savedLayouts, saveSaved, seed } from "@web/workspace-tabs.ts";
import type { SettingsResult, Workspace } from "@claude-ui/protocol";
import { ALL, joined, loadCached, loadCurrent, memberOf, projectsOf, saveCached, saveCurrent, workspaceFor } from "@web/workspaces.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, WorkspacesSlice } from "./app-types.ts";
import { watch } from "./runes.svelte.ts";

export function createWorkspaces(app: App): WorkspacesSlice {
  const atLoad = loadCurrent();
  let chosen = $state.raw(atLoad);
  let cached = $state.raw(loadCached());
  let editing = $state.raw<{ id?: string }>();
  let deleting = $state.raw<string>();
  const view = () => app.conn.settingsView;
  const list = $derived(view()?.workspaces ?? cached);
  const supported = $derived(!app.popup && (view() === undefined ? cached.length > 0 : view()!.workspaces !== undefined));
  const current = $derived(supported ? list.find((w) => w.id === chosen) : undefined);
  const projects = $derived(projectsOf(current, app.conn.projects, app.conn.worktrees));

  const has = (cwd: string) => !current || cwd === app.conn.assistantCwd || memberOf(current, cwd, app.conn.worktrees);

  // The workspace whose tabs app.ws holds, the only id they are saved under. It is not `current`: that changes by itself when the list arrives or a
  // workspace is deleted, and the tabs must change with it first. A workspace with stored tabs shows them at once, before its list is known.
  let held = !app.popup && loadSaved(atLoad) ? atLoad : ALL;
  // A link to a session that the workspace has no tab for (page load): it may belong to another workspace. Handled once.
  const heldAtLoad = held;
  // Read before the layout store writes the link into the held workspace: a link to another workspace changes nothing here.
  const storedAtLoad = app.popup ? undefined : loadSaved(held)!;
  const hashAtLoad = location.hash;
  const hash = app.popup ? undefined : hashTab();
  let link = hash && hash !== FOCUS_TAB && hash !== NEW_TAB && !storedAtLoad!.tabs.includes(hash) ? hash : undefined;

  /** The stored tabs of workspaces that are not shown change in a lazy chunk; a Popup window never writes them. */
  let edits = $state.raw(0);
  const edit = (f: (m: typeof import("@web/workspace-edit.ts")) => void) => {
    if (!app.popup) void import("@web/workspace-edit.ts").then((m) => (f(m), edits++));
  };

  /** The folders of the tab's session and of its coordinators (a worker shows below any of them); undefined: an unknown session. */
  function cwdsOf(tab: string) {
    const id = ownerOf(tab);
    const session = app.ws.sessionOf(id);
    if (!session) return undefined;
    const cwds = [session.cwd];
    const bossOf = (x: string) => app.conn.list.find((s) => s.id === x)?.coordinatorId;
    // The depth limit of the sidebar's nesting.
    for (let boss = bossOf(id), depth = 0; boss && depth < 20; boss = bossOf(boss), depth++) {
      const coordinator = app.ws.sessionOf(boss);
      if (coordinator) cwds.push(coordinator.cwd);
    }
    return cwds;
  }

  /** app.ws takes the tabs of workspace `to`; `open` is shown. */
  function show(to: string, open?: string) {
    if (app.popup || to === held) return;
    let saved = loadSaved(to);
    if (!saved) {
      // The first time: the tabs of All that belong to it, known once the sessions are.
      const w = list.find((x) => x.id === to);
      if (!w || !app.conn.listLoaded) return;
      const member = (tab: string) => tab !== NEW_TAB && !isStandalone(tab) && !!cwdsOf(tab)?.some((c) => c === app.conn.assistantCwd || memberOf(w, c, app.conn.worktrees));
      saved = seed(held === ALL ? app.ws.store.get() : loadSaved(ALL)!, member);
    }
    // An Undo of closed tabs would put them into the other workspace.
    app.tabs.closeUndo();
    // The panes of the tabs left here stay mounted.
    app.ws.keep(app.ws.store.get().tabs);
    held = to;
    app.ws.store.dispatch({ type: "workspace", saved, open });
    app.conn.error = undefined;
  }

  function switchTo(id: string, open?: string) {
    chosen = id;
    saveCurrent(id);
    // The first project of the new workspace is suggested instead of a folder outside it.
    const draft = app.send.draftCwd;
    const sending = app.send.sendCwd;
    show(id, open);
    // The box of a failed send keeps its project (and so its error) where no New session tab shows it.
    if (draft && !has(draft) && (draft !== sending || app.ws.tabs.includes(NEW_TAB))) app.send.draftCwd = undefined;
    if (sending && has(sending)) app.send.draftCwd = sending;
    if (open) app.ws.store.dispatch({ type: "open", id: open });
  }

  /** Something in `cwds` opens from outside: a switch when the open workspace has none of them, with a message. */
  function reachFor(cwds: string[], open?: string) {
    if (!current || cwds.some(has)) return false;
    const to = workspaceFor(list, current.id, cwds, app.conn.worktrees);
    const name = list.find((w) => w.id === to)?.name ?? t("workspace.all");
    switchTo(to, open);
    app.ui.setToast(t("workspace.switched", { name }));
    return true;
  }

  watch(
    () => [view() === undefined, app.conn.listLoaded, current?.id ?? ALL],
    () => {
      // Without the list, a workspace that has stored tabs keeps them.
      if (app.popup || (!current && view() === undefined)) return;
      show(current?.id ?? ALL);
      if (!link || !view() || !app.conn.listLoaded) return;
      const tab = link;
      link = undefined;
      const cwds = cwdsOf(tab);
      if (!cwds) return;
      reachFor(cwds, tab);
      if (held === heldAtLoad) return;
      // The load put the link into the workspace that was open then: its stored tabs, split and active tab go back.
      saveSaved(heldAtLoad, storedAtLoad!);
      // The switch replaced the hash: a subagent view comes back with it.
      history.replaceState(null, "", hashAtLoad);
      app.ws.store.dispatch({ type: "url", tab, run: runFromHash(hashAtLoad) });
    },
  );

  /** The open workspace this window removes: no "deleted elsewhere" message, settings_changed may come before the reply. */
  let leaving: string | undefined;
  async function set(next: Workspace[]) {
    if (chosen !== ALL && !next.some((w) => w.id === chosen)) leaving = chosen;
    try {
      const r = await app.conn.request<SettingsResult>({ type: "settings.set", patch: { workspaces: { list: next } } });
      // The caller's next line sees the list; settings_changed may come later.
      const v = view();
      if (v) app.conn.settingsView = { ...v, workspaces: r.settings.workspaces.list };
    } catch (e) {
      leaving = undefined;
      throw e;
    }
  }

  let broadcasts = app.conn.settingsChanged;
  watch(
    () => view()?.workspaces,
    () => {
      const next = view()?.workspaces;
      if (!next) return;
      const gone = next.some((w) => w.id === chosen) ? undefined : cached.find((w) => w.id === chosen);
      cached = next;
      saveCached(next);
      if (chosen !== ALL && !next.some((w) => w.id === chosen)) switchTo(ALL);
      if (gone && gone.id !== leaving) app.ui.setToast(t("workspace.deletedHere", { name: gone.name }));
      // The tabs of deleted workspaces go. A broken settings file reads as an empty list: an empty one counts only when a change told it.
      const told = app.conn.settingsChanged !== broadcasts;
      broadcasts = app.conn.settingsChanged;
      if (next.length || told)
        edit((m) => {
          m.keepSaved(next.map((w) => w.id));
          // Hidden panes that no tab of a Workspace left reaches.
          const used = new Set([...app.ws.tabs, ...savedLayouts().flatMap((s) => s.tabs)]);
          app.ws.unkeep((id) => !used.has(id));
        });
    },
  );

  return {
    get supported() {
      return supported;
    },
    get list() {
      return list;
    },
    get id() {
      return current?.id ?? ALL;
    },
    get current() {
      return current;
    },
    get projects() {
      return projects;
    },
    /** settings.get answered: until then the list is this browser's cache and must not be written back. */
    get ready() {
      return view() !== undefined;
    },
    has,
    switchTo,
    get stored() {
      return held;
    },
    reach(tab) {
      if (app.popup || !current || tab === NEW_TAB || tab === FOCUS_TAB || isStandalone(tab) || app.ws.tabs.includes(tab)) return false;
      const cwds = cwdsOf(tab);
      return !!cwds && reachFor(cwds, tab);
    },
    reachCwd(cwd) {
      reachFor([cwd]);
    },
    saved: () => (app.popup ? [] : savedLayouts()),
    edit,
    get edits() {
      return edits;
    },
    set,
    async join(cwd) {
      if (!current || has(cwd)) return;
      const { id } = current;
      try {
        const from = view() ? list : (await app.conn.request<SettingsResult>({ type: "settings.get" })).settings.workspaces?.list;
        const next = from && joined(from, id, cwd, app.conn.projects, app.conn.worktrees);
        if (next && next !== from) await set(next);
      } catch (e) {
        // A toast: the new session that follows clears the error line.
        app.ui.setToast((e as Error).message);
      }
    },
    get editing() {
      return editing;
    },
    set editing(v) {
      editing = v;
    },
    get deleting() {
      return deleting;
    },
    set deleting(v) {
      deleting = v;
    },
  };
}
