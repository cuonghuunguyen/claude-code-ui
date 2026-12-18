// @module-tag user-visible
// What the Assistant may see of a Project (docs/spec.md "Assistant: access"): the override, the account default, symlinked and worktree paths, and the request_access card.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ASSISTANT_NOTICE, LOCAL_SIDE, type Part } from "@claude-ui/protocol";
import { createAccess } from "../src/assistant/access.ts";
import { accessTools } from "../src/assistant/access-tools.ts";
import { driveTools } from "../src/assistant/drive.ts";
import { observeTools } from "../src/assistant/observe.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { createSettings } from "../src/settings.ts";

const tmp = (p: string) => realpathSync(mkdtempSync(join(tmpdir(), p)));
const accountKey = (a: string) => (a === "" || a === "cli" || a === "acct" ? a : "");
const ASSISTANT = tmp("asst-access-cfg-");

function setup(accountOfAssistant?: string) {
  const root = tmp("asst-access-root-");
  const appSettings = createSettings();
  if (accountOfAssistant !== undefined) appSettings.setProject(LOCAL_SIDE, ASSISTANT, { account: accountOfAssistant });
  const access = createAccess({ allowed: (p) => (String(p).startsWith(root) || p === ASSISTANT ? String(p) : undefined), sideOf: () => undefined, real: (p) => { try { return realpathSync(p); } catch { return undefined; } }, appSettings, assistantDir: ASSISTANT, accountKey });
  return { root, appSettings, access };
}
const repo = (root: string, name: string) => {
  const dir = join(root, name);
  mkdirSync(dir);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  execFileSync("git", ["-c", "user.email=a@example.com", "-c", "user.name=a", "commit", "-q", "--allow-empty", "-m", "i"], { cwd: dir });
  return dir;
};

describe("access level of a Project", () => {
  it("is Full by default; the stored override wins; a Project on another Claude account is Status", () => {
    const { root, appSettings, access } = setup();
    const a = repo(root, "a");
    expect(access.levelOf(a)).toBe("full");
    appSettings.setProject(LOCAL_SIDE, a, { assistantAccess: "none" });
    expect(access.levelOf(a)).toBe("none");
    appSettings.setProject(LOCAL_SIDE, a, { account: "acct" });
    expect(access.levelOf(a)).toBe("status");
    appSettings.setProject(LOCAL_SIDE, a, { account: "acct", assistantAccess: "full" });
    expect(access.levelOf(a)).toBe("full");
    expect(() => access.need(a, "full")).not.toThrow();
  });

  it("is Full when both run on the same non-default account", () => {
    const { root, appSettings, access } = setup("acct");
    const a = repo(root, "a");
    expect(access.levelOf(a)).toBe("status");
    appSettings.setProject(LOCAL_SIDE, a, { account: "acct" });
    expect(access.levelOf(a)).toBe("full");
  });

  it("a linked worktree follows its Project", () => {
    const { root, appSettings, access } = setup();
    const a = repo(root, "a");
    const wt = join(root, "a-feature");
    execFileSync("git", ["worktree", "add", "-q", "-b", "feature", wt], { cwd: a });
    appSettings.setProject(LOCAL_SIDE, a, { assistantAccess: "status" });
    expect(access.levelOf(wt)).toBe("status");
    expect(() => access.need(wt, "full", "a")).toThrow(/Status only: call request_access/);
  });

  it("a Project added through a symlink keeps its stored override when asked with the resolved path", () => {
    const { root, appSettings, access } = setup();
    const real = repo(root, "real");
    const link = join(root, "link");
    symlinkSync(real, link);
    appSettings.setProject(LOCAL_SIDE, link, { assistantAccess: "none" });
    expect(access.levelOf(real)).toBe("none");
    expect(access.levelOf(link)).toBe("none");
    appSettings.setProject(LOCAL_SIDE, link, { assistantAccess: "status" });
    expect(access.levelOf(real)).toBe("status");
    // The account default follows the same key.
    appSettings.setProject(LOCAL_SIDE, link, { account: "acct" });
    expect(access.levelOf(real)).toBe("status");
  });

  it("settings refuse an access value that is not full, status or none", () => {
    const { appSettings } = setup();
    expect(() => appSettings.setProject(LOCAL_SIDE, "/x", { assistantAccess: "all" as never })).toThrow();
    expect(appSettings.setProject(LOCAL_SIDE, "/x", { assistantAccess: "none" }).projects.overrides[LOCAL_SIDE]!["/x"]).toEqual({ assistantAccess: "none" });
  });
});

describe("request_access", () => {
  function world() {
    const { root, appSettings, access } = setup("acct");
    const proj = repo(root, "billing");
    const symlink = join(root, "billing-link");
    symlinkSync(proj, symlink);
    const emitted: Part[] = [];
    const prompts: string[] = [];
    const session = { emit: (p: Part) => emitted.push(p) } as never;
    const deps = {
      appSettings, assistantDir: ASSISTANT,
      sessions: new Map([["assistant-1", session]]),
      find: async () => undefined,
      list: async () => ({ projects: [symlink] }),
      real: (p: string) => realpathSync(p),
      broadcastSettings: vi.fn(),
      sendPrompt: async (_s: unknown, text: string) => (prompts.push(text), undefined),
    } as unknown as AssistantDeps;
    const tool = accessTools(deps, access)[0]!;
    const settle = async (sessionId: string, requestId: string, approve: boolean) => (await import("../src/assistant/access-tools.ts")).requestsOf(deps, access).settle(sessionId, requestId, approve);
    return { appSettings, access, emitted, prompts, tool, settle, deps, symlink, proj, broadcast: deps.broadcastSettings };
  }

  it("a Status project: the card is shown, Approve stores Full under the key the Project is listed by and tells the Assistant", async () => {
    const w = world();
    expect(w.access.levelOf(w.proj)).toBe("status");
    const r = (await w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: "billing-link", level: "full", reason: "read the failing job" })) as { requestId: string; pending: boolean };
    expect(r.pending).toBe(true);
    expect(w.emitted).toEqual([{ type: "access_request", id: r.requestId, project: basename(w.symlink), cwd: w.symlink, level: "full", reason: "read the failing job", settled: false }]);
    // Asking again returns the same card.
    expect(await w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: "billing-link", level: "full", reason: "again" })).toEqual(r);
    expect(w.emitted).toHaveLength(1);

    expect(await w.settle("assistant-1", r.requestId, true)).toBeUndefined();
    expect(w.appSettings.get().projects.overrides[LOCAL_SIDE]![w.symlink]).toMatchObject({ assistantAccess: "full" });
    expect(w.access.levelOf(w.proj)).toBe("full");
    expect(w.emitted.at(-1)).toMatchObject({ id: r.requestId, settled: true, approved: true });
    expect(w.prompts).toEqual([`${ASSISTANT_NOTICE} Access to ${basename(w.symlink)}: approved (full).`]);
    expect(w.broadcast).toHaveBeenCalled();
    // The first answer wins.
    expect(await w.settle("assistant-1", r.requestId, false)).toMatchObject({ code: "not_found" });
  });

  it("Deny changes nothing and tells the Assistant", async () => {
    const w = world();
    const r = (await w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: w.symlink, level: "full", reason: "x" })) as { requestId: string };
    await w.settle("assistant-1", r.requestId, false);
    expect(w.access.levelOf(w.proj)).toBe("status");
    expect(w.emitted.at(-1)).toMatchObject({ settled: true, approved: false });
    expect(w.prompts).toEqual([`${ASSISTANT_NOTICE} Access to ${basename(w.symlink)}: denied.`]);
  });

  it("a project that is None looks unknown; one already at the level answers granted", async () => {
    const w = world();
    w.appSettings.setProject(LOCAL_SIDE, w.symlink, { assistantAccess: "none" });
    await expect(w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: "billing-link", level: "full", reason: "x" })).rejects.toThrow("unknown project or session");
    w.appSettings.setProject(LOCAL_SIDE, w.symlink, { assistantAccess: "full" });
    expect(await w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: "billing-link", level: "full", reason: "x" })).toEqual({ granted: true, level: "full" });
    expect(w.emitted).toHaveLength(0);
  });

  it("an answer for another session or an unknown request is refused", async () => {
    const w = world();
    const r = (await w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: w.symlink, level: "full", reason: "x" })) as { requestId: string };
    expect(await w.settle("other", r.requestId, true)).toMatchObject({ code: "not_found" });
    expect(await w.settle("assistant-1", "nope", true)).toMatchObject({ code: "not_found" });
    expect(w.access.levelOf(w.proj)).toBe("status");
  });
});

describe("a None Project nested in a Full Project", () => {
  it("stays hidden: its sessions are not listed under the parent, not readable, not driven", async () => {
    const { root, appSettings, access } = setup();
    const outer = join(root, "mono");
    const inner = join(outer, "secret");
    mkdirSync(inner, { recursive: true });
    appSettings.setProject(LOCAL_SIDE, inner, { assistantAccess: "none" });
    const sessions = [{ id: "s1", cwd: inner, state: "idle", title: "secret work", lastActivity: 0, engine: "claude", model: "x", archived: false }];
    const live = { id: "s1", info: () => ({ state: "idle" }), live: () => true, activity: () => ({ at: Date.now() }), subscribe: () => () => {} };
    const deps = {
      assistantDir: ASSISTANT,
      list: async () => ({ sessions, projects: [outer, inner], worktrees: {} }),
      sessions: new Map([["s1", live]]), find: async () => live, locate: async () => ({ cwd: inner }),
      links: { get: () => undefined }, allowed: (p: string) => p, real: (p: string) => p, sideOf: () => undefined,
      sendPrompt: vi.fn(),
    } as unknown as AssistantDeps;
    const call = (tools: ReturnType<typeof observeTools>, name: string, args: object) => tools.find((t) => t.name === name)!.run({ sessionId: "asst", cwd: ASSISTANT }, args);
    const observe = observeTools(deps, access);
    expect(access.levelOf(inner)).toBe("none");
    expect(((await call(observe, "sessions_list", {})) as { sessions: unknown[] }).sessions).toEqual([]);
    expect(((await call(observe, "projects_list", {})) as { projects: { project: string; sessions: { idle: number } }[] }).projects.map((p) => [p.project, p.sessions.idle])).toEqual([["mono", 0]]);
    await expect(call(observe, "session_read", { sessionId: "s1" })).rejects.toThrow("unknown project or session");
    await expect(call(observe, "git_status", { path: inner })).rejects.toThrow("unknown project or session");
    const drive = driveTools(deps, access);
    await expect(call(drive, "session_send", { sessionId: "s1", text: "hi" })).rejects.toThrow("unknown project or session");
    await expect(call(drive, "session_start", { cwd: inner, prompt: "x" })).rejects.toThrow("unknown project or session");
    expect(deps.sendPrompt).not.toHaveBeenCalled();
  });
});
