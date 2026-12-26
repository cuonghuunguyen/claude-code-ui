// `app.workspaces` = which projects show; `app.ws` = the Workspace layout (tabs).
import type { SettingsResult, Workspace } from "@claude-ui/protocol";
import { ALL, joined, loadCached, loadCurrent, memberOf, projectsOf, saveCached, saveCurrent } from "@web/workspaces.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, WorkspacesSlice } from "./app-types.ts";
import { watch } from "./runes.svelte.ts";

export function createWorkspaces(app: App): WorkspacesSlice {
  let chosen = $state.raw(loadCurrent());
  let cached = $state.raw(loadCached());
  let editing = $state.raw<{ id?: string }>();
  let deleting = $state.raw<string>();
  const view = () => app.conn.settingsView;
  const list = $derived(view()?.workspaces ?? cached);
  const supported = $derived(!app.popup && (view() === undefined ? cached.length > 0 : view()!.workspaces !== undefined));
  const current = $derived(supported ? list.find((w) => w.id === chosen) : undefined);
  const projects = $derived(projectsOf(current, app.conn.projects, app.conn.worktrees));

  const has = (cwd: string) => !current || cwd === app.conn.assistantCwd || memberOf(current, cwd, app.conn.worktrees);

  function switchTo(id: string) {
    chosen = id;
    saveCurrent(id);
    // The first project of the new workspace is suggested instead of a folder outside it.
    const draft = app.send.draftCwd;
    if (draft && !has(draft)) app.send.draftCwd = undefined;
  }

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
