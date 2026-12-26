// @module-tag user-visible
// Workspaces of the whole shell with a fake daemon: the sidebar and the new-session projects follow the open workspace.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem, Workspace } from "@claude-ui/protocol";
import { DEFAULTS } from "../../../daemon/src/settings.ts";
import { clearDrafts } from "@web/drafts.ts";
import { renderApp, replies, resetFakeDaemon, sent, sessionsChanged, settingsChanged, settle, tabIds, toast } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

// Session ids are uuids: a URL hash takes only those.
const APP = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const API = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const item = (id: string, cwd: string, state: SessionListItem["state"] = "idle"): SessionListItem => ({ id, cwd, state, model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title: id, lastActivity: 0, archived: false, transcript: true });
const BACKEND: Workspace = { id: "be", name: "Backend", icon: "🛠️", projects: ["/work/api", "/work/off"] };
const settings = (list: Workspace[] | undefined) => ({ ...DEFAULTS, workspaces: list && { list } });

let page: ReturnType<typeof renderApp>;
let list: Workspace[];
let projects: string[];
/** Replies of one test, over the defaults. */
let extra: Record<string, unknown>;

async function start(o: { old?: boolean } = {}) {
  list = [BACKEND];
  projects = ["/work/app", "/work/api"];
  Object.assign(replies, {
    "session.list": () => ({ sessions: [item(APP, "/work/app", "needs_input"), item(API, "/work/api"), { ...item("worker-session", "/work/app"), coordinatorId: API, workerName: "helper" }], projects: [...projects], recentProjects: [{ cwd: "/work/docs", sessionCount: 1, lastActivity: Date.now() }] }),
    "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: item(m.sessionId, m.sessionId === APP ? "/work/app" : "/work/api") }),
    "models.list": { models: [] },
    "session.commands": { commands: [] },
    "session.agents": { agents: [] },
    "fs.list": { entries: [] },
    "fs.search": { paths: [] },
    "settings.get": () => ({ settings: settings(o.old ? undefined : list) }),
    "settings.set": (m: { patch: { workspaces: { list: Workspace[] } } }) => ({ settings: settings((list = m.patch.workspaces.list)) }),
    "project.open": (m: { cwd: string }) => (projects.push(m.cwd), { cwd: m.cwd }),
  });
  Object.assign(replies, extra);
  page = renderApp();
  await settle();
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const groups = () => [...page.el.querySelectorAll<HTMLElement>('[data-testid="session-group"]')].map((g) => g.dataset.cwd);
/** The element of a lazy chunk: its first load takes long on a loaded machine. */
const shown = async (id: string) => {
  await vi.waitFor(() => expect(q(id)).not.toBeNull(), { timeout: 10_000 });
  await settle();
  return q(id)!;
};
async function pick(id: string) {
  q("workspace-button")!.click();
  (await shown(`workspace-item-${id}`)).click();
  await settle();
}

beforeEach(() => {
  extra = {};
  resetFakeDaemon();
  clearDrafts();
});
afterEach(() => {
  page.unmount();
  window.dispatchEvent(new Event("pagehide"));
  localStorage.clear();
  sessionStorage.clear();
});

const openMenu = async () => {
  q("workspace-button")!.click();
  await shown("workspace-new");
};
const openEdit = async () => {
  await openMenu();
  q("workspace-edit")!.click();
  await shown("workspace-save");
};

describe("workspaces", () => {
  it("a switch filters the sidebar and the new-session project; other projects still count as waiting", async () => {
    await start();
    expect(groups()).toEqual(["/work/app", "/work/api"]);
    const waiting = q("focus-row-sidebar")!.textContent;
    await pick("be");
    expect(groups()).toEqual(["/work/api"]);
    // A worker of another project stays below its coordinator.
    q("worker-group-toggle")!.click();
    await settle();
    expect(page.el.querySelector('[data-testid="session-group"]')!.textContent).toContain("helper");
    expect(q("workspace-button")!.textContent).toContain("Backend");
    expect(q("focus-row-sidebar")!.textContent).toBe(waiting);
    q("tab-new")!.click();
    await settle();
    expect(q("project-chip")!.textContent).toContain("api");
    await pick("all");
    expect(groups()).toEqual(["/work/app", "/work/api"]);
  });

  it("a project added in a workspace joins it", async () => {
    await start();
    await pick("be");
    q("open-project")!.click();
    await vi.waitFor(() => expect(q("recent-row")).not.toBeNull(), { timeout: 10_000 });
    q("recent-row")!.click();
    await settle();
    expect(list[0]!.projects).toEqual(["/work/api", "/work/off", "/work/docs"]);
    expect(groups()).toContain("/work/docs");
  });

  it("the open workspace deleted elsewhere: All, with a message", async () => {
    await start();
    await pick("be");
    settingsChanged({ settings: settings([]) });
    await settle();
    expect(groups()).toEqual(["/work/app", "/work/api"]);
    expect(q("toast")!.textContent).toContain("Backend was deleted");
  });

  it("saving keeps a member that is not listed now", async () => {
    await start();
    await pick("be");
    await openEdit();
    q("workspace-save")!.click();
    await settle();
    expect(list[0]!.projects).toEqual(["/work/api", "/work/off"]);
  });

  it("a daemon without the setting shows no switcher", async () => {
    await start({ old: true });
    expect(q("workspace-button")).toBeNull();
  });
});


const save = async () => {
  q("workspace-save")!.click();
  await settle();
};
const sets = () => sent.filter((m) => m.type === "settings.set").length;
const rowOf = (cwd: string) => document.querySelector<HTMLInputElement>(`[data-testid="workspace-project"][data-cwd="${cwd}"] input`);
const addRecent = async () => {
  q("open-project")!.click();
  await vi.waitFor(() => expect(q("recent-row")).not.toBeNull(), { timeout: 10_000 });
  q("recent-row")!.click();
  await settle();
  await settle();
};

describe("workspaces: review findings", { tags: ["regression"] }, () => {
  it("a worker of a member project shows when its coordinator's project is outside", async () => {
    extra = { "session.list": { sessions: [item("coord", "/work/app"), item(API, "/work/api"), { ...item("w1", "/work/api", "running"), coordinatorId: "coord", workerName: "helper" }], projects: ["/work/app", "/work/api"] } };
    await start();
    await pick("be");
    expect(page.el.querySelector('[data-testid="session-group"]')!.textContent).toContain("w1");
  });

  it("a save keeps a project another client added while the dialog was open", async () => {
    await start();
    await pick("be");
    await openEdit();
    settingsChanged({ settings: settings((list = [{ ...BACKEND, projects: ["/work/api", "/work/off", "/work/app"] }])) });
    await settle();
    await save();
    expect(list[0]!.projects).toEqual(["/work/api", "/work/off", "/work/app"]);
  });

  it("a save keeps a member whose row appeared while the dialog was open", async () => {
    await start();
    await pick("be");
    await openEdit();
    projects.push("/work/off");
    window.dispatchEvent(new Event("focus"));
    await settle();
    await settle();
    expect(rowOf("/work/off")!.checked).toBe(true);
    await save();
    expect(list[0]!.projects).toEqual(["/work/api", "/work/off"]);
  });

  it("a project that cannot join the workspace says why", async () => {
    await start();
    await pick("be");
    replies["settings.set"] = () => {
      throw new Error("disk full");
    };
    await addRecent();
    expect(document.body.textContent).toContain("disk full");
  });

  it("a repository with a worktree added as a project has one row, and unticking it removes it", async () => {
    const wt = [{ path: "/work/api", main: true, branch: "main" }, { path: "/work/api-wt", main: false, branch: "feat" }];
    extra = { "session.list": { sessions: [], projects: ["/work/api-wt", "/work/api"], worktrees: { "/work/api": wt, "/work/api-wt": wt } } };
    await start();
    await pick("be");
    await openEdit();
    expect(rowOf("/work/api-wt")).toBeNull();
    rowOf("/work/api")!.click();
    await settle();
    await save();
    expect(list[0]!.projects).toEqual(["/work/off"]);
  });

  it("a save of a workspace deleted elsewhere says so in the dialog and does not create it again", async () => {
    await start();
    await pick("be");
    await openEdit();
    settingsChanged({ settings: settings((list = [])) });
    await settle();
    await save();
    expect(q("workspace-error")?.textContent).toContain("deleted");
    expect((q("workspace-name") as HTMLInputElement).value).toBe("Backend");
    expect(sets()).toBe(0);
  });

  it("before settings.get answered, the cached list cannot be edited", async () => {
    localStorage.setItem("claude-ui.workspaces", JSON.stringify([BACKEND]));
    localStorage.setItem("claude-ui.workspace", "be");
    extra = { "settings.get": () => new Promise(() => {}) };
    await start();
    await openMenu();
    expect(q("workspace-new")!.getAttribute("data-disabled")).not.toBeNull();
    expect(q("workspace-edit")!.getAttribute("data-disabled")).not.toBeNull();
  });

  it("a project added before settings.get answered joins the daemon's list, not the cached one", async () => {
    localStorage.setItem("claude-ui.workspaces", JSON.stringify([BACKEND]));
    localStorage.setItem("claude-ui.workspace", "be");
    let calls = 0;
    const phone = { id: "new", name: "From phone", projects: [] };
    // The connect's own request never answers.
    extra = { "settings.get": () => (calls++ ? { settings: settings(list) } : new Promise(() => {})) };
    await start();
    list = [BACKEND, phone];
    await addRecent();
    expect(list.map((w) => w.id)).toEqual(["be", "new"]);
    expect(list[0]!.projects).toContain("/work/docs");
  });

  it("an empty search names the workspace and offers All", async () => {
    await start();
    await pick("be");
    const input = q("session-search") as HTMLInputElement;
    input.value = "zzz";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(page.el.textContent).toContain("Searched only the projects of Backend.");
    q("search-show-all")!.click();
    await settle();
    expect(q("workspace-button")!.textContent).toContain("All");
    expect(q("search-show-all")).toBeNull();
  });

  const deleteBackend = async () => {
    await openEdit();
    q("workspace-delete")!.click();
    (await shown("delete-workspace-confirm")).click();
    await settle();
  };

  it("a delete that fails keeps the window in the workspace", async () => {
    await start();
    await pick("be");
    replies["settings.set"] = () => {
      throw new Error("disk full");
    };
    await deleteBackend();
    expect(q("workspace-button")!.textContent).toContain("Backend");
  });

  it("an own delete shows All without a \"deleted elsewhere\" message, also when the broadcast comes first", async () => {
    await start();
    await pick("be");
    replies["settings.set"] = async (m: { patch: { workspaces: { list: Workspace[] } } }) => {
      settingsChanged({ settings: settings((list = m.patch.workspaces.list)) });
      await new Promise((r) => setTimeout(r, 5));
      return { settings: settings(list) };
    };
    await deleteBackend();
    expect(q("workspace-button")!.textContent).toContain("All");
    expect(q("toast")?.textContent ?? "").not.toContain("was deleted");
  });
});

// CodeMirror measures a file tab with an API jsdom lacks.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();

/** GH-157 part B: each workspace has its own tabs. All's are under the keys the tabs were always under. */
describe("tabs of each workspace", () => {
  const ALL_TABS = [APP, API];
  const allStored = () => JSON.parse(localStorage.getItem("claude-ui.tabs") ?? "[]") as string[];
  const stored = (id: string) => (JSON.parse(localStorage.getItem(`claude-ui.tabs:${id}`) ?? "null") ?? undefined) as string[] | undefined;
  const useTabs = (tabs: string[]) => localStorage.setItem("claude-ui.tabs", JSON.stringify(tabs));
  const save = (id: string, tabs: string[], active = tabs[0]) => (localStorage.setItem(`claude-ui.tabs:${id}`, JSON.stringify(tabs)), localStorage.setItem(`claude-ui.active-tab:${id}`, active!));
  const shownTabs = () => tabIds(page.el);
  const activeTab = () => page.el.querySelector<HTMLElement>('[data-testid="tab-strip"] [data-testid="tab"] [role="tab"][aria-selected="true"]')?.closest<HTMLElement>('[data-testid="tab"]')?.dataset.tabId;
  const hashTo = async (hash: string) => {
    history.replaceState(null, "", hash);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settle();
  };
  /** settings.get answers only when the returned function is called. */
  const lateSettings = () => {
    let answer!: () => void;
    const reply = new Promise<unknown>((r) => (answer = () => r({ settings: settings([BACKEND]) })));
    extra = { "settings.get": () => reply };
    return async () => {
      answer();
      await settle();
    };
  };
  beforeEach(() => history.replaceState(null, "", location.pathname));

  it("a workspace known only when the settings arrive does not take All's tabs", async () => {
    useTabs(ALL_TABS);
    sessionStorage.setItem("claude-ui.workspace", "be");
    const answer = lateSettings();
    await start();
    expect(shownTabs()).toEqual(ALL_TABS);
    await answer();
    expect(shownTabs()).toEqual([API]);
    expect(stored("be")).toEqual([API]);
    expect(allStored()).toEqual(ALL_TABS);
  });

  it("its stored tabs show at once without a cached list, and All's stay", async () => {
    useTabs(ALL_TABS);
    save("be", [API]);
    sessionStorage.setItem("claude-ui.workspace", "be");
    const answer = lateSettings();
    await start();
    expect(shownTabs()).toEqual([API]);
    await answer();
    expect(shownTabs()).toEqual([API]);
    expect(allStored()).toEqual(ALL_TABS);
  });

  it("a workspace deleted elsewhere: All's tabs show and its stored ones go", async () => {
    useTabs(ALL_TABS);
    await start();
    await pick("be");
    settingsChanged({ settings: settings([]) });
    await settle();
    expect(shownTabs()).toEqual(ALL_TABS);
    expect(allStored()).toEqual(ALL_TABS);
    await vi.waitFor(() => expect(stored("be")).toBeUndefined());
  });

  it("switch and back shows the same tabs and active tab, also after a reload", async () => {
    useTabs(ALL_TABS);
    await start();
    await hashTo(`#${APP}`);
    await pick("be");
    expect(shownTabs()).toEqual([API]);
    q("tab-new")!.click();
    await settle();
    await pick("all");
    expect(shownTabs()).toEqual(ALL_TABS);
    expect(activeTab()).toBe(APP);
    await pick("be");
    expect(shownTabs()).toEqual([API, "new"]);
    expect(activeTab()).toBe("new");
    page.unmount();
    await start();
    expect(shownTabs()).toEqual([API, "new"]);
    expect(allStored()).toEqual(ALL_TABS);
  });

  it("a session outside opens in a workspace that has it; one in the open workspace stays", async () => {
    useTabs([API]);
    await start();
    await pick("be");
    await hashTo(`#${APP}`);
    expect(q("workspace-button")!.textContent).toContain("All");
    expect(activeTab()).toBe(APP);
    expect(toast(page.el)!.textContent).toContain("Switched to All");
    expect(stored("be")).toEqual([API]);
    await pick("be");
    await hashTo(`#${API}`);
    expect(q("workspace-button")!.textContent).toContain("Backend");
  });

  it("a link to a session outside at page load leaves no tab in the workspace", async () => {
    useTabs([]);
    save("be", [API]);
    sessionStorage.setItem("claude-ui.workspace", "be");
    history.replaceState(null, "", `#${APP}`);
    await start();
    expect(q("workspace-button")!.textContent).toContain("All");
    expect(shownTabs()).toContain(APP);
    await vi.waitFor(() => expect(stored("be")).toEqual([API]));
  });

  it("a removed project's tabs close in the other workspaces too", async () => {
    useTabs(ALL_TABS);
    save("be", [API]);
    await start();
    projects = ["/work/app"];
    replies["session.list"] = () => ({ sessions: [item(APP, "/work/app")], projects: ["/work/app"] });
    sessionsChanged({});
    await settle();
    await vi.waitFor(() => expect(stored("be")).toEqual([]));
    expect(shownTabs()).toEqual([APP]);
  });

  it("a first message sent before a switch opens its session in the workspace it was sent from", async () => {
    useTabs([]);
    let reply!: (v: unknown) => void;
    extra = { "session.create": () => new Promise((r) => (reply = r)) };
    await start();
    await pick("be");
    q("tab-new")!.click();
    await settle();
    const box = page.el.querySelector<HTMLTextAreaElement>("textarea")!;
    box.value = "hello";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settle();
    await pick("all");
    const before = shownTabs();
    reply({ session: item("new-session", "/work/api") });
    await settle();
    await vi.waitFor(() => expect(stored("be")).toContain("new-session"));
    expect(shownTabs()).toEqual(before);
    expect(stored("be")).toContain("new-session");
    expect(allStored()).not.toContain("new-session");
  });

  it("a file tab with unsaved changes stays a tab of its workspace through a switch", async () => {
    const path = "/work/api/a.ts";
    const ref = `file:${API}:${path}`;
    useTabs([]);
    save("be", [API, ref], ref);
    sessionStorage.setItem("claude-ui.workspace", "be");
    localStorage.setItem("claude-ui.editorTabs", JSON.stringify({ v: 1, tabs: [{ path, item: true }], recent: [] }));
    sessionStorage.setItem("claude-ui.editorDrafts", JSON.stringify({ [path]: { draft: "edited", mtime: 1 } }));
    extra = { "fs.read": { content: "x", mtime: 1 } };
    await start();
    await pick("all");
    // Past the debounce of the editor storage.
    await settle(600);
    expect(JSON.parse(localStorage.getItem("claude-ui.editorTabs")!).tabs).toEqual([{ path, item: true }]);
    await pick("be");
    expect(shownTabs()).toContain(ref);
    // Its project removed while another workspace shows: the file goes back to Files with its draft.
    await pick("all");
    replies["session.list"] = () => ({ sessions: [item(APP, "/work/app")], projects: ["/work/app"] });
    sessionsChanged({});
    await settle();
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem("claude-ui.editorTabs")!).tabs).toEqual([{ path }]), { timeout: 5_000 });
    expect(sessionStorage.getItem("claude-ui.editorDrafts")).toContain("edited");
  });
});

describe("workspaces: UI test findings", { tags: ["regression"] }, () => {
  const type = async (id: string, value: string) => {
    const input = q(id) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  };
  const renamedElsewhere = () => settingsChanged({ settings: settings((list = [{ ...BACKEND, name: "Backend 2", icon: "🚀" }])) });

  it("a name and icon the user did not change follow another client's rename", async () => {
    await start();
    await pick("be");
    await openEdit();
    renamedElsewhere();
    await settle();
    expect((q("workspace-name") as HTMLInputElement).value).toBe("Backend 2");
    await save();
    expect(list[0]).toMatchObject({ name: "Backend 2", icon: "🚀" });
  });

  it("a changed name is saved over another client's rename; the unchanged icon follows", async () => {
    await start();
    await pick("be");
    await openEdit();
    await type("workspace-name", "Mine");
    renamedElsewhere();
    await settle();
    await save();
    expect(list[0]).toMatchObject({ name: "Mine", icon: "🚀" });
  });

  const closers = {
    Save: () => q("workspace-save")!.click(),
    Cancel: () => q("workspace-cancel")!.click(),
    Escape: () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })),
  };
  it.each(["new", "edit"].flatMap((from) => Object.keys(closers).map((by) => [from, by as keyof typeof closers] as const)))("the focus returns to the switcher: %s dialog closed by %s", async (from, by) => {
    await start();
    await pick("be");
    await openMenu();
    q(`workspace-${from}`)!.click();
    await shown("workspace-save");
    if (from === "new") await type("workspace-name", "Web");
    closers[by]();
    await vi.waitFor(() => expect(q("workspace-dialog")).toBeNull());
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).dataset.testid).toBe("workspace-button"), { timeout: 2000 });
  });
});
