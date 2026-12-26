// @module-tag user-visible
// Workspaces of the whole shell with a fake daemon: the sidebar and the new-session projects follow the open workspace.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem, Workspace } from "@claude-ui/protocol";
import { DEFAULTS } from "../../../daemon/src/settings.ts";
import { clearDrafts } from "@web/drafts.ts";
import { renderApp, replies, resetFakeDaemon, sent, settingsChanged, settle } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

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
    "session.list": () => ({ sessions: [item("app-session", "/work/app", "needs_input"), item("api-session", "/work/api"), { ...item("worker-session", "/work/app"), coordinatorId: "api-session", workerName: "helper" }], projects: [...projects], recentProjects: [{ cwd: "/work/docs", sessionCount: 1, lastActivity: Date.now() }] }),
    "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: item(m.sessionId, "/work/api") }),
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
    extra = { "session.list": { sessions: [item("coord", "/work/app"), item("api-session", "/work/api"), { ...item("w1", "/work/api", "running"), coordinatorId: "coord", workerName: "helper" }], projects: ["/work/app", "/work/api"] } };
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
