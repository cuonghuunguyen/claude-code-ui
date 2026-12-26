// @module-tag user-visible
// Workspaces of the whole shell with a fake daemon: the sidebar and the new-session projects follow the open workspace.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem, Workspace } from "@claude-ui/protocol";
import { DEFAULTS } from "../../../daemon/src/settings.ts";
import { clearDrafts, saveDraftImages } from "@web/drafts.ts";
import { emit, press, reconnect, setStatus, renderApp, replies, resetFakeDaemon, sent, sessionsChanged, settingsChanged, settle, tabIds, toast } from "./app-test-utils.svelte.ts";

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

/** GH-157 part B review and UI test: what a switch must not lose. */
describe("workspaces: a switch loses nothing", { tags: ["regression"] }, () => {
  const [API2, APP2] = ["dddddddd-dddd-dddd-dddd-dddddddddddd", "cccccccc-cccc-cccc-cccc-cccccccccccc"];
  const read = (key: string) => JSON.parse(localStorage.getItem(key) ?? "null") as never;
  const useTabs = (tabs: string[]) => localStorage.setItem("claude-ui.tabs", JSON.stringify(tabs));
  const save = (id: string, tabs: string[], active = tabs[0]!) => (localStorage.setItem(`claude-ui.tabs:${id}`, JSON.stringify(tabs)), localStorage.setItem(`claude-ui.active-tab:${id}`, active));
  const activeTab = () => page.el.querySelector<HTMLElement>('[data-testid="tab-strip"] [data-testid="tab"] [role="tab"][aria-selected="true"]')?.closest<HTMLElement>('[data-testid="tab"]')?.dataset.tabId;
  const hashTo = async (hash: string) => {
    history.replaceState(null, "", hash);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settle();
  };
  const three = () => ({ sessions: [item(APP, "/work/app"), item(API, "/work/api"), item(API2, "/work/api")], projects: [...projects] });
  const inPane = <T extends HTMLElement = HTMLTextAreaElement>(id: string, selector = "textarea") => page.el.querySelector<T>(`[data-session-id="${id}"] ${selector}`)!;
  const newBox = () => page.el.querySelector<HTMLTextAreaElement>('[data-testid="new-session-tab"] textarea')!;
  const write = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  };
  const key = async (el: HTMLElement, k: string) => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    await settle();
  };
  const away = async () => {
    await pick("be");
    await pick("all");
    await settle();
  };
  beforeEach(() => history.replaceState(null, "", location.pathname));

  it("the first switch stores the split and active tab the workspace started with", async () => {
    useTabs([API, API2, APP]);
    localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [API, API2], at: 1, ratio: 0.5 }));
    extra = { "session.list": three };
    await start();
    await hashTo(`#${API2}`);
    await pick("be");
    await pick("all");
    await pick("be");
    expect(activeTab()).toBe(API2);
    expect(read("claude-ui.split:be")).toMatchObject({ ids: [API, API2] });
  });

  it("the active tab alone is stored by the first switch too", async () => {
    useTabs([API, API2, APP]);
    extra = { "session.list": three };
    await start();
    await hashTo(`#${API2}`);
    await away();
    expect(localStorage.getItem("claude-ui.active-tab:be")).toBe(API2);
  });

  it("a link at page load leaves the split and active tab of the workspace it leaves", async () => {
    useTabs([]);
    save("be", [API, API2], API2);
    const split = JSON.stringify({ dir: "row", ids: [API, API2], at: 1, ratio: 0.5 });
    localStorage.setItem("claude-ui.split:be", split);
    sessionStorage.setItem("claude-ui.workspace", "be");
    extra = { "session.list": three };
    history.replaceState(null, "", `#${APP}`);
    await start();
    expect(q("workspace-button")!.textContent).toContain("All");
    expect(activeTab()).toBe(APP);
    expect(read("claude-ui.tabs:be")).toEqual([API, API2]);
    expect(localStorage.getItem("claude-ui.split:be")).toBe(split);
    expect(localStorage.getItem("claude-ui.active-tab:be")).toBe(API2);
  });

  it("a link or Back to a subagent view outside the workspace keeps the subagent view", async () => {
    useTabs([API]);
    await start();
    await pick("be");
    await hashTo(`#${APP}/agent/run1`);
    expect(q("workspace-button")!.textContent).toContain("All");
    expect(location.hash).toBe(`#${APP}/agent/run1`);
  });

  it("the same link at page load keeps the subagent view", async () => {
    useTabs([]);
    save("be", [API]);
    sessionStorage.setItem("claude-ui.workspace", "be");
    history.replaceState(null, "", `#${APP}/agent/run1`);
    await start();
    expect(q("workspace-button")!.textContent).toContain("All");
    expect(location.hash).toBe(`#${APP}/agent/run1`);
  });

  it("a first message that fails after a switch comes back with its images and says why", async () => {
    useTabs([APP]);
    const image = "data:image/png;base64,AAAA";
    saveDraftImages("new", [image]);
    let fail!: (e: Error) => void;
    extra = { "session.create": () => new Promise((_, r) => (fail = r)) };
    await start();
    await pick("be");
    q("tab-new")!.click();
    await settle();
    await write(newBox(), "my long message");
    await key(newBox(), "Enter");
    await pick("all");
    fail(new Error("spawn failed"));
    await settle(200);
    expect(toast(page.el)!.textContent).toContain("spawn failed");
    await pick("be");
    expect(newBox().value).toBe("my long message");
    expect(page.el.querySelector(`[data-testid="new-session-tab"] img[src="${image}"]`)).not.toBeNull();
    expect(page.el.querySelector('[data-testid="new-session-tab"]')!.textContent).toContain("spawn failed");
  });

  it("a message in a session tab that fails after a switch comes back with its error", async () => {
    useTabs([API, APP]);
    save("be", [API]);
    let fail!: (e: Error) => void;
    extra = { "session.prompt": () => new Promise((_, r) => (fail = r)) };
    await start();
    await hashTo(`#${APP}`);
    await write(inPane(APP), "follow up");
    await key(inPane(APP), "Enter");
    await pick("be");
    fail(new Error("socket gone"));
    await settle();
    await pick("all");
    expect(inPane(APP).value).toBe("follow up");
    expect(inPane(APP).closest("[data-session-id]")!.textContent).toContain("socket gone");
  });

  it("a half-typed bash command survives a switch", async () => {
    useTabs([API, APP]);
    save("be", [API]);
    await start();
    await hashTo(`#${APP}`);
    await key(inPane(APP), "!");
    await write(inPane(APP), "npm run deploy -- --all");
    await away();
    expect(inPane(APP).value).toBe("npm run deploy -- --all");
  });

  it("a half-filled question and permission feedback survive a switch", async () => {
    useTabs([API, APP, APP2]);
    save("be", [API]);
    extra = { "session.list": () => ({ sessions: [item(APP, "/work/app"), item(APP2, "/work/app"), item(API, "/work/api")], projects: [...projects] }) };
    await start();
    await hashTo(`#${APP2}`);
    await hashTo(`#${APP}`);
    emit({ type: "event", sessionId: APP, seq: 1, part: { type: "question", id: "q1", requestId: "q1", toolUseId: "t1", settled: false, questions: [{ question: "Which?", header: "Pick", multiSelect: true, options: [{ label: "npm", description: "" }, { label: "pnpm", description: "" }] }] } });
    emit({ type: "event", sessionId: APP2, seq: 1, part: { type: "permission_request", id: "p1", requestId: "r1", toolUseId: "t2", tool: "Bash", input: { command: "touch x" }, suggestions: [], settled: false } });
    await settle();
    const box = () => inPane<HTMLInputElement>(APP, '[data-testid="question-panel"] input[type="checkbox"]');
    const feedback = () => inPane<HTMLInputElement>(APP2, '[data-testid="permission-panel"] input:not([type="checkbox"])');
    box().click();
    await write(feedback(), "use a temp folder");
    await away();
    expect(box().checked).toBe(true);
    expect(feedback().value).toBe("use a temp folder");
  });

  it("a closed tab is not kept mounted", async () => {
    useTabs([API, APP]);
    save("be", [API]);
    await start();
    await hashTo(`#${APP}`);
    await away();
    page.el.querySelector<HTMLElement>(`[data-testid="tab"][data-tab-id="${APP}"] [data-testid^="tab-close"]`)!.click();
    await settle();
    expect(inPane(APP)).toBeNull();
  });

  it("a worker shown below its coordinator's coordinator opens without a switch", async () => {
    extra = { "session.list": () => ({ sessions: [item(API, "/work/api"), { ...item(APP, "/work/app"), coordinatorId: API, workerName: "impl" }, { ...item(APP2, "/work/app"), coordinatorId: APP, workerName: "rev" }], projects: [...projects] }), "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: item(m.sessionId, m.sessionId === API ? "/work/api" : "/work/app") }) };
    useTabs([]);
    await start();
    await pick("be");
    await hashTo(`#${APP2}`);
    expect(q("workspace-button")!.textContent).toContain("Backend");
  });

  it("a switch keeps a message that is no Undo of closed tabs", async () => {
    extra = { "terminal.list": () => ({ terminals: [] }), "terminal.create": () => new Promise(() => {}) };
    useTabs([API, APP]);
    save("be", [API]);
    localStorage.setItem("claude-ui.dockedSessions", JSON.stringify({ [APP]: "side" }));
    await start();
    await hashTo(`#${API}`);
    q("terminal-toggle")!.click();
    await settle();
    q("dock-menu-bottom")!.click();
    await settle();
    q("dock-reset")!.click();
    await settle();
    const message = toast(page.el)!.textContent;
    await pick("be");
    expect(toast(page.el)?.textContent).toBe(message);
  });

  const panes = () => [...page.el.querySelectorAll<HTMLElement>("main [data-session-id], [data-session-id]:not(button)")].map((e) => e.dataset.sessionId);

  it("a session deleted after its /clear breaks no tab", async () => {
    const NEXT = "dddddddd-dddd-dddd-dddd-dddddddddddd";
    useTabs([APP, API]);
    save("be", [API]);
    const errors: string[] = [];
    const onError = (e: ErrorEvent) => (errors.push(String(e.error ?? e.message)), e.preventDefault());
    window.addEventListener("error", onError);
    await start();
    await hashTo(`#${APP}`);
    await away();
    let sessions = [item(APP, "/work/app"), item(NEXT, "/work/app"), item(API, "/work/api")];
    replies["session.list"] = () => ({ sessions, projects: [...projects] });
    emit({ type: "event", sessionId: APP, seq: 1, part: { type: "session_cleared", id: "c1", sessionId: NEXT } });
    await settle(100);
    sessions = sessions.filter((x) => x.id !== APP);
    sessionsChanged({ type: "sessions.changed", deleted: APP });
    await settle(100);
    await hashTo(`#${API}`);
    window.removeEventListener("error", onError);
    expect(errors).toEqual([]);
    expect(panes()).not.toContain(APP);
  });

  it("a half-typed bash command of a left workspace survives a reconnect, with no Hold", async () => {
    useTabs([API, APP]);
    save("be", [API]);
    extra = { "session.list": () => ({ sessions: [item(APP, "/work/app", "closed"), item(API, "/work/api")], projects: [...projects] }) };
    await start();
    await hashTo(`#${APP}`);
    await key(inPane(APP), "!");
    await write(inPane(APP), "npm run deploy");
    await pick("be");
    setStatus("reconnecting");
    await settle();
    sent.length = 0;
    setStatus("connected");
    reconnect();
    await settle(200);
    expect(sent.filter((m) => m.type === "session.subscribe" && m.sessionId === APP).map((m) => m.background)).toEqual([true]);
    await pick("all");
    await settle(200);
    expect(inPane(APP).value).toBe("npm run deploy");
  });

  for (const newTabThere of [false, true])
    it(`a failed first message keeps its project through a switch${newTabThere ? " to a workspace with its own New session tab" : ""}`, async () => {
      useTabs([APP]);
      save("be", newTabThere ? [API, "new"] : [API]);
      let fail!: (e: Error) => void;
      // The other project is first: without the kept one the box would not suggest "app" by chance.
      extra = { "session.list": () => ({ sessions: [item(APP, "/work/app"), item(API, "/work/api")], projects: ["/work/api", "/work/app"] }), "session.create": () => new Promise((_, r) => (fail = r)) };
      await start();
      await hashTo(`#${APP}`);
      q("tab-new")!.click();
      await settle();
      await write(newBox(), "message for app");
      await key(newBox(), "Enter");
      await pick("be");
      if (newTabThere) expect(q("project-chip")!.textContent).toContain("api");
      fail(new Error("spawn failed"));
      await settle(200);
      await pick("all");
      expect(q("project-chip")!.textContent).toContain("app");
      // With a New session tab there, its project replaced the box's one in between, which ends the error line.
      if (!newTabThere) expect(page.el.querySelector('[data-testid="new-session-tab"]')!.textContent).toContain("spawn failed");
    });

  it("a deleted workspace leaves no hidden pane", async () => {
    useTabs([APP]);
    save("be", [API]);
    await start();
    await hashTo(`#${APP}`);
    await away();
    expect(panes()).toContain(API);
    settingsChanged({ type: "settings_changed", settings: settings([]) });
    await settle(200);
    expect(panes()).not.toContain(API);
    expect(panes()).toContain(APP);
  });

  it("a switch from the command palette puts the focus in the prompt box of the shown tab", async () => {
    // jsdom has no layout: a prompt box in a hidden pane has no layout box.
    const layout = vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (this: HTMLElement) {
      return this.closest('[style*="display: none"]') ? null : document.body;
    });
    useTabs([API, APP]);
    save("be", [API]);
    await start();
    await hashTo(`#${APP}`);
    inPane(APP).focus();
    await press({ key: "o", code: "KeyO", ctrlKey: true, altKey: true });
    await settle(100);
    const row = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((e) => e.textContent!.includes("Backend"))!;
    row.click();
    await settle(300);
    expect(document.activeElement).toBe(inPane(API));
    layout.mockRestore();
  });
});
