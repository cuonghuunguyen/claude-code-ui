// @module-tag user-visible
// The Assistant's settings, project, worktree and Side tools (docs/spec.md "Assistant: settings"): what it may read and change,
// and what stays the user's (tokens, bypass modes, the access setting itself).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_SIDE, type ListResult } from "@claude-ui/protocol";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { DaemonToolCtx } from "../src/daemon-mcp.ts";
import { createAccess } from "../src/assistant/access.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { settingsTools } from "../src/assistant/settings.ts";
import { createSettings } from "../src/settings.ts";
import { fakeSessions } from "./fake-sessions.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "assist-settings-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const dir = (name: string) => {
  const p = join(root, name);
  mkdirSync(p, { recursive: true });
  return p;
};
const FULL = dir("full-app");
const NONE = dir("none-app");
const NEW = dir("new-app");
const WT = dir(join("full-app", ".claude", "worktrees", "feature"));
const ME = "assistant-1";

function setup() {
  const appSettings = createSettings();
  appSettings.setProject(LOCAL_SIDE, FULL, { assistantAccess: "full", model: "sonnet" });
  appSettings.setProject(LOCAL_SIDE, NONE, { model: "haiku", jira: { url: "https://acme.atlassian.net" } });
  const listed = [FULL, NONE];
  const write = (f: () => unknown) => {
    try {
      f();
      return undefined;
    } catch (e) {
      return { code: "bad_settings", message: (e as Error).message };
    }
  };
  const sidesList = vi.fn(() => [
    { id: LOCAL_SIDE, label: "Windows", state: "ready" as const },
    { id: "wsl:Ubuntu", label: "WSL Ubuntu", state: "off" as const },
  ]);
  const base = {
    assistantDir: join(root, "assistant"),
    appSettings,
    real: (p: string) => p,
    allowed: (p: string) => (p.startsWith(root) ? p : undefined),
    sideOf: () => undefined,
    providerKey: () => "claude",
    projects: { list: () => listed, open: vi.fn((p: string) => void listed.push(p)), remove: vi.fn((p: string) => void listed.splice(listed.indexOf(p), 1)) },
  };
  const access = createAccess(base as never);
  const deps = {
    ...base,
    sessions: fakeSessions(new Map(), {
      list: async () => ({ sessions: [], projects: [...listed], worktrees: { [FULL]: [{ path: FULL, main: true }, { path: WT, main: false, branch: "feature" }] } }) as unknown as ListResult,
    }),
    broadcast: vi.fn(),
    settingsWrite: (patch: never) => write(() => appSettings.set(patch)),
    projectSettingsWrite: (cwd: string, o: never) => write(() => appSettings.setProject(LOCAL_SIDE, cwd, o)),
    settingsReply: () => ({ settings: appSettings.get(), jiraToken: true, jiraTokens: ["https://acme.atlassian.net"], claudeAccounts: [{ id: "acc1", name: "Work" }] }),
    createIn: vi.fn(async () => ({ path: join(FULL, ".claude", "worktrees", "fix"), branch: "fix" })),
    removeIn: vi.fn(async () => ({})),
    sides: { list: sidesList, start: vi.fn(async () => {}) },
  } as unknown as AssistantDeps;
  const tools = settingsTools(deps, access);
  const call = (name: string, args: Record<string, unknown> = {}) => tools.find((t) => t.name === name)!.run({ sessionId: ME, cwd: deps.assistantDir } as DaemonToolCtx, args) as Promise<any>;
  return { call, tools, deps, appSettings, access };
}

describe("settings_get", () => {
  it("never shows a token and hides the entries of projects without access", async () => {
    const { call } = setup();
    const r = await call("settings_get");
    expect(r.secrets).toEqual({ jiraToken: "[set]", jiraTokens: [{ origin: "https://acme.atlassian.net", token: "[set]" }], claudeAccounts: [{ id: "acc1", name: "Work", token: "[set]" }] });
    expect(Object.keys(r.projects.overrides)).toEqual([FULL]);
    expect(JSON.stringify(r)).not.toContain(NONE);
    expect(r.back).toBeUndefined();
    expect((await call("settings_get", { section: "chat" })).chat).toEqual({ visualize: expect.any(Boolean) });
    await expect(call("settings_get", { section: "nope" })).rejects.toThrow("Unknown section");
  });
});

describe("settings_set", () => {
  it("applies a valid patch and refuses a wrong value with the rule", async () => {
    const { call, appSettings } = setup();
    expect(await call("settings_set", { patch: { chat: { visualize: false } } })).toEqual({ ok: true });
    expect(appSettings.get().chat.visualize).toBe(false);
    await expect(call("settings_set", { patch: { chat: { visualize: "yes" } } })).rejects.toThrow(/bad_settings/);
    await expect(call("settings_set", { patch: { nope: { x: 1 } } })).rejects.toThrow("unknown setting nope");
  });
  it("refuses tokens, bypass modes, the editor and project overrides, changing nothing", async () => {
    const { call, appSettings } = setup();
    const before = JSON.stringify(appSettings.get());
    await expect(call("settings_set", { patch: { jira: { token: "x" } } })).rejects.toThrow("secrets");
    await expect(call("settings_set", { patch: { sessions: { defaultMode: "bypassPermissions" } } })).rejects.toThrow("bypassPermissions");
    await expect(call("settings_set", { patch: { launcher: { allowBypass: true } } })).rejects.toThrow("launcher");
    await expect(call("settings_set", { patch: { opencode: { autoReplaceDefaults: true } } })).rejects.toThrow("opencode.autoReplaceDefaults");
    await expect(call("settings_set", { patch: { opencode: { path: "/bin/sh" } } })).rejects.toThrow("opencode.path");
    await expect(call("settings_set", { patch: { codex: { path: "/bin/sh" } } })).rejects.toThrow("codex.path");
    await expect(call("settings_set", { patch: { codex: { enabled: true } } })).rejects.toThrow("codex.enabled");
    await expect(call("settings_set", { patch: { editor: { command: "rm" } } })).rejects.toThrow("editor");
    await expect(call("settings_set", { patch: { projects: { overrides: { local: { [NONE]: { assistantAccess: "full" } } } } } })).rejects.toThrow("project_settings_set");
    expect(JSON.stringify(appSettings.get())).toBe(before);
  });
});

describe("settings_set, regression: per-project maps", () => {
  it("keeps the entries of projects without access and refuses naming one", async () => {
    const { call, appSettings } = setup();
    appSettings.set({ git: { commitMessageInstructions: { [NONE]: "secret rule", [FULL]: "old" } } });
    await call("settings_set", { patch: { git: { commitMessageInstructions: { [FULL]: "new" } } } });
    expect(appSettings.get().git.commitMessageInstructions).toEqual({ [NONE]: "secret rule", [FULL]: "new" });
    await expect(call("settings_set", { patch: { git: { commitMessageInstructions: { [NONE]: "x" } } } })).rejects.toThrow("request_access");
    await expect(call("settings_set", { patch: { labels: { projects: { [NONE]: { name: "x" } } } } })).rejects.toThrow("request_access");
    expect(appSettings.get().git.commitMessageInstructions[NONE]).toBe("secret rule");
  });
});

describe("project_settings_set", () => {
  it("never writes assistantAccess and names request_access, for any project", async () => {
    const { call, access } = setup();
    for (const project of ["none-app", "full-app"]) await expect(call("project_settings_set", { project, overrides: { assistantAccess: "full" } })).rejects.toThrow("request_access");
    await expect(call("project_settings_set", { project: "full-app", overrides: { assistantProviders: ["claude"] } })).rejects.toThrow("request_access");
    expect(access.levelOf(NONE)).toBe("none");
  });
  it("is refused without access and, with access, merges: a named field replaces, null removes, the rest stays", async () => {
    const { call, access } = setup();
    await expect(call("project_settings_get", { project: "none-app" })).rejects.toThrow("request_access");
    await expect(call("project_settings_set", { project: NONE, overrides: { model: "opus" } })).rejects.toThrow("request_access");
    const r = await call("project_settings_set", { project: "full-app", overrides: { effort: "high", model: null } });
    expect(r.overrides).toEqual({ assistantAccess: "full", effort: "high" });
    expect(access.entryOf(FULL).o).toEqual({ assistantAccess: "full", effort: "high" });
    // A worktree path resolves to its project.
    expect((await call("project_settings_get", { project: WT })).overrides.effort).toBe("high");
    await expect(call("project_settings_set", { project: "full-app", overrides: { mode: "nope" } })).rejects.toThrow(/bad_settings/);
  });
});

describe("project_add and project_remove", () => {
  it("adds without access: the new project starts with none", async () => {
    const { call, deps, access } = setup();
    const r = await call("project_add", { path: NEW });
    expect(r).toMatchObject({ project: "new-app", added: true, access: false });
    expect(deps.projects.open).toHaveBeenCalledWith(NEW);
    expect(access.levelOf(NEW)).toBe("none");
    await expect(call("project_add", { path: join(tmpdir(), "outside-the-roots") })).rejects.toThrow("may use");
    await expect(call("project_add", { path: "relative/x" })).rejects.toThrow("absolute");
    expect(await call("project_add", { path: NEW })).toMatchObject({ added: false });
  });
  it("adding a linked worktree folder leaves the main project's access alone", async () => {
    const repo = dir("wt-main");
    const git = (...a: string[]) => execFileSync("git", ["-C", repo, "-c", "user.email=a@example.com", "-c", "user.name=a", ...a], { stdio: "ignore" });
    git("init", "-q");
    git("commit", "-q", "--allow-empty", "-m", "init");
    const linked = join(root, "wt-linked");
    git("worktree", "add", "-q", linked, "-b", "linked");
    const { call, access, appSettings, deps } = setup();
    appSettings.setProject(LOCAL_SIDE, repo, { assistantAccess: "full" });
    (deps.projects.list as () => string[])().push(repo);
    expect(access.entryOf(linked).key).toBe(repo);
    expect(await call("project_add", { path: linked })).toMatchObject({ added: true, access: true });
    expect(access.entryOf(repo).o.assistantAccess).toBe("full");
  });
  it("removes only a project with access, and a project added again starts without the old grant", async () => {
    const { call, deps, access, appSettings } = setup();
    appSettings.setProject(LOCAL_SIDE, FULL, { assistantAccess: "full", assistantProviders: ["claude", "opencode/deepseek"], model: "sonnet" });
    await expect(call("project_remove", { project: "none-app" })).rejects.toThrow("request_access");
    await expect(call("project_remove", { project: WT })).rejects.toThrow("inside full-app");
    expect(await call("project_remove", { project: "full-app" })).toEqual({ removed: "full-app", path: FULL });
    expect(deps.projects.remove).toHaveBeenCalledWith(FULL);
    expect(access.entryOf(FULL).o.assistantAccess).toBeUndefined();
    expect(access.entryOf(FULL).o.assistantProviders).toBeUndefined();
    expect(await call("project_add", { path: FULL })).toMatchObject({ added: true, access: false });
  });
});

describe("worktree_create and worktree_remove", () => {
  it("need access to the project", async () => {
    const { call, deps } = setup();
    await expect(call("worktree_create", { project: "none-app", branch: "x" })).rejects.toThrow("request_access");
    await expect(call("worktree_remove", { project: "none-app", worktree: "feature" })).rejects.toThrow("request_access");
    expect(deps.createIn).not.toHaveBeenCalled();
    expect(deps.removeIn).not.toHaveBeenCalled();
  });
  it("create passes the branch and base; remove checks the work is safe and never takes the main checkout", async () => {
    const { call, deps } = setup();
    expect(await call("worktree_create", { project: "full-app", branch: "fix", base: "origin/main" })).toEqual({ path: join(FULL, ".claude", "worktrees", "fix"), branch: "fix" });
    expect(deps.createIn).toHaveBeenCalledWith(FULL, { branch: "fix", base: "origin/main" });
    await expect(call("worktree_create", { project: "full-app" })).rejects.toThrow("branch or a name");
    await expect(call("worktree_remove", { project: "full-app", worktree: "full-app" })).rejects.toThrow("no linked worktree");
    expect(await call("worktree_remove", { project: "full-app", worktree: "feature" })).toEqual({ removed: "feature", path: WT });
    expect(deps.removeIn).toHaveBeenCalledWith(FULL, WT, { expectSafe: true });
  });
  it("reports a refused removal as a tool error", async () => {
    const { call, deps } = setup();
    vi.mocked(deps.removeIn).mockRejectedValueOnce(Object.assign(new Error("has uncommitted work"), { code: "stale" }));
    await expect(call("worktree_remove", { project: "full-app", worktree: "feature" })).rejects.toThrow("Worktree not removed: has uncommitted work");
  });
});

describe("sides", () => {
  it("lists sides and connects one by label; unknown and local sides are refused", async () => {
    const { call, deps } = setup();
    expect((await call("sides_list")).sides[1]).toEqual({ side: "WSL Ubuntu", id: "wsl:Ubuntu", state: "off" });
    expect(await call("side_connect", { side: "WSL Ubuntu" })).toMatchObject({ side: "WSL Ubuntu" });
    expect(deps.sides!.start).toHaveBeenCalledWith("wsl:Ubuntu");
    await expect(call("side_connect", { side: "nope" })).rejects.toThrow("Unknown Side");
    await expect(call("side_connect", { side: LOCAL_SIDE })).rejects.toThrow("Unknown Side");
  });
  it("reports a failed start", async () => {
    const { call, deps } = setup();
    vi.mocked(deps.sides!.start).mockRejectedValueOnce(new Error("wsl.exe not found"));
    await expect(call("side_connect", { side: "wsl:Ubuntu" })).rejects.toThrow("did not start: wsl.exe not found");
  });
});
