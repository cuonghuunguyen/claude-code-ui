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
  page = renderApp();
  await settle();
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const groups = () => [...page.el.querySelectorAll<HTMLElement>('[data-testid="session-group"]')].map((g) => g.dataset.cwd);
async function pick(id: string) {
  q("workspace-button")!.click();
  await settle();
  await settle();
  q(`workspace-item-${id}`)!.click();
  await settle();
}

beforeEach(() => {
  resetFakeDaemon();
  clearDrafts();
});
afterEach(() => {
  page.unmount();
  window.dispatchEvent(new Event("pagehide"));
  localStorage.clear();
  sessionStorage.clear();
});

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
    q("workspace-button")!.click();
    await settle();
    await settle();
    q("workspace-edit")!.click();
    await settle();
    await settle();
    q("workspace-save")!.click();
    await settle();
    expect(list[0]!.projects).toEqual(["/work/api", "/work/off"]);
  });

  it("a daemon without the setting shows no switcher", async () => {
    await start({ old: true });
    expect(q("workspace-button")).toBeNull();
  });
});
