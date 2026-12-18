// @module-tag user-visible
// Whether the Assistant has access to a Project (docs/spec.md "Assistant: access"): full only when the stored override says so, symlinked and worktree paths, nesting, and the request_access card.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ASSISTANT_NOTICE, LOCAL_SIDE, type Part } from "@claude-ui/protocol";
import { createAccess } from "../src/assistant/access.ts";
import { accessTools, requestsOf } from "../src/assistant/access-tools.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { debugTools } from "../src/assistant/debug.ts";
import { driveTools } from "../src/assistant/drive.ts";
import { observeTools } from "../src/assistant/observe.ts";
import { createSettings } from "../src/settings.ts";

const tmp = (p: string) => realpathSync(mkdtempSync(join(tmpdir(), p)));
const ASSISTANT = tmp("asst-access-cfg-");
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return undefined;
  }
};

function setup(listed: (root: string) => string[] = () => []) {
  const root = tmp("asst-access-root-");
  const appSettings = createSettings();
  const projects = { list: () => listed(root) } as never;
  const access = createAccess({ allowed: (p) => (String(p).startsWith(root) || p === ASSISTANT ? String(p) : undefined), sideOf: () => undefined, real, appSettings, projects });
  return { root, appSettings, access };
}
const repo = (root: string, name: string) => {
  const dir = join(root, name);
  mkdirSync(dir);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  execFileSync("git", ["-c", "user.email=a@example.com", "-c", "user.name=a", "commit", "-q", "--allow-empty", "-m", "i"], { cwd: dir });
  return dir;
};

describe("access to a Project", () => {
  it("is none by default and full only when the stored override says full; the refusal names request_access", () => {
    const { root, appSettings, access } = setup();
    const a = repo(root, "a");
    expect(access.levelOf(a)).toBe("none");
    expect(() => access.need(a, "a")).toThrow(/No access to a: call request_access/);
    appSettings.setProject(LOCAL_SIDE, a, { assistantAccess: "full" });
    expect(access.levelOf(a)).toBe("full");
    expect(() => access.need(a, "a")).not.toThrow();
    appSettings.setProject(LOCAL_SIDE, a, { assistantAccess: "none" });
    expect(access.levelOf(a)).toBe("none");
  });

  it("a linked worktree follows its Project", () => {
    const { root, appSettings, access } = setup();
    const a = repo(root, "a");
    const wt = join(root, "a-feature");
    execFileSync("git", ["worktree", "add", "-q", "-b", "feature", wt], { cwd: a });
    expect(access.levelOf(wt)).toBe("none");
    appSettings.setProject(LOCAL_SIDE, a, { assistantAccess: "full" });
    expect(access.levelOf(wt)).toBe("full");
  });

  it("a Project added through a symlink keeps its stored override when asked with the resolved path", () => {
    const { root, appSettings, access } = setup();
    const target = repo(root, "real");
    const link = join(root, "link");
    symlinkSync(target, link);
    appSettings.setProject(LOCAL_SIDE, link, { assistantAccess: "full" });
    expect(access.levelOf(target)).toBe("full");
    expect(access.levelOf(link)).toBe("full");
    appSettings.setProject(LOCAL_SIDE, link, { assistantAccess: "none" });
    expect(access.levelOf(target)).toBe("none");
  });

  it("a folder inside a Project or a worktree has its Project's access; a nested Project never takes its parent's", () => {
    const { root, appSettings, access } = setup((r) => [join(r, "mono"), join(r, "mono", "inner")]);
    const mono = repo(root, "mono");
    const inner = join(mono, "inner");
    mkdirSync(join(inner, "src"), { recursive: true });
    mkdirSync(join(mono, "packages", "web"), { recursive: true });
    appSettings.setProject(LOCAL_SIDE, mono, { assistantAccess: "full" });
    expect(access.levelOf(join(mono, "packages", "web"))).toBe("full");
    expect(access.levelOf(inner)).toBe("none");
    expect(access.levelOf(join(inner, "src"))).toBe("none");
    const wt = join(root, "mono-feature");
    execFileSync("git", ["worktree", "add", "-q", "-b", "feature", wt], { cwd: mono });
    mkdirSync(join(wt, "packages"), { recursive: true });
    expect(access.levelOf(join(wt, "packages"))).toBe("full");
  });

  it("settings refuse a value that is not full or none; a stored legacy status reads as none and keeps the other overrides", () => {
    const { appSettings } = setup();
    expect(() => appSettings.setProject(LOCAL_SIDE, "/x", { assistantAccess: "status" as never })).toThrow();
    expect(() => appSettings.setProject(LOCAL_SIDE, "/x", { assistantAccess: "all" as never })).toThrow();
    expect(appSettings.setProject(LOCAL_SIDE, "/x", { assistantAccess: "full" }).projects.overrides[LOCAL_SIDE]!["/x"]).toEqual({ assistantAccess: "full" });
    const file = join(tmp("asst-access-file-"), "settings.json");
    writeFileSync(file, JSON.stringify({ projects: { overrides: { [LOCAL_SIDE]: { "/legacy": { mode: "plan", assistantAccess: "status" } } } } }));
    expect(createSettings({ file }).get().projects.overrides[LOCAL_SIDE]!["/legacy"]).toEqual({ mode: "plan", assistantAccess: "none" });
  });
});

describe("request_access", () => {
  function world() {
    const { root, appSettings, access } = setup();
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
      real,
      sideOf: () => undefined,
      broadcastSettings: vi.fn(),
      sendPrompt: async (_s: unknown, text: string) => (prompts.push(text), undefined),
    } as unknown as AssistantDeps;
    const tool = accessTools(deps, access)[0]!;
    const settle = (sessionId: string, requestId: string, approve: boolean) => requestsOf(deps, access).settle(sessionId, requestId, approve);
    return { appSettings, access, emitted, prompts, tool, settle, symlink, proj, broadcast: deps.broadcastSettings };
  }
  const ask = (w: ReturnType<typeof world>, project: string, reason = "read the failing job") => w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project, reason }) as Promise<{ requestId: string; pending: boolean }>;

  it("a project without access: the card is shown, Approve stores full under the key the Project is listed by and tells the Assistant", async () => {
    const w = world();
    expect(w.access.levelOf(w.proj)).toBe("none");
    const r = await ask(w, "billing-link");
    expect(r.pending).toBe(true);
    expect(w.emitted).toEqual([{ type: "access_request", id: r.requestId, project: basename(w.symlink), cwd: w.symlink, reason: "read the failing job", settled: false }]);
    // Asking again returns the same card.
    expect(await ask(w, "billing-link", "again")).toEqual(r);
    expect(w.emitted).toHaveLength(1);

    expect(await w.settle("assistant-1", r.requestId, true)).toBeUndefined();
    expect(w.appSettings.get().projects.overrides[LOCAL_SIDE]![w.symlink]).toMatchObject({ assistantAccess: "full" });
    expect(w.access.levelOf(w.proj)).toBe("full");
    expect(w.emitted.at(-1)).toMatchObject({ id: r.requestId, settled: true, approved: true });
    expect(w.prompts).toEqual([`${ASSISTANT_NOTICE} Access to ${basename(w.symlink)}: approved.`]);
    expect(w.broadcast).toHaveBeenCalled();
    // The first answer wins.
    expect(await w.settle("assistant-1", r.requestId, false)).toMatchObject({ code: "not_found" });
  });

  it("Deny changes nothing and tells the Assistant", async () => {
    const w = world();
    const r = await ask(w, w.symlink, "x");
    await w.settle("assistant-1", r.requestId, false);
    expect(w.access.levelOf(w.proj)).toBe("none");
    expect(w.emitted.at(-1)).toMatchObject({ settled: true, approved: false });
    expect(w.prompts).toEqual([`${ASSISTANT_NOTICE} Access to ${basename(w.symlink)}: denied.`]);
  });

  it("a project already with access answers granted; an unknown project is refused", async () => {
    const w = world();
    w.appSettings.setProject(LOCAL_SIDE, w.symlink, { assistantAccess: "full" });
    expect(await w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: "billing-link", reason: "x" })).toEqual({ granted: true });
    expect(w.emitted).toHaveLength(0);
    await expect(ask(w, "nowhere")).rejects.toThrow("unknown project or session");
  });

  it("an answer for another session or an unknown request is refused", async () => {
    const w = world();
    const r = await ask(w, w.symlink, "x");
    expect(await w.settle("other", r.requestId, true)).toMatchObject({ code: "not_found" });
    expect(await w.settle("assistant-1", "nope", true)).toMatchObject({ code: "not_found" });
    expect(w.access.levelOf(w.proj)).toBe("none");
  });
});

describe("a project without access nested in a project with access", () => {
  it("stays refused: its sessions are not listed under the parent, not readable, not driven", async () => {
    const { root, appSettings, access } = setup();
    const outer = join(root, "mono");
    const inner = join(outer, "secret");
    mkdirSync(inner, { recursive: true });
    appSettings.setProject(LOCAL_SIDE, outer, { assistantAccess: "full" });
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
    const { projects } = (await call(observe, "projects_list", {})) as { projects: { project: string; access: boolean; sessions?: unknown }[] };
    expect(projects.map((p) => [p.project, p.access, "sessions" in p])).toEqual([["mono", true, true], ["secret", false, false]]);
    await expect(call(observe, "session_read", { sessionId: "s1" })).rejects.toThrow("call request_access");
    await expect(call(observe, "git_status", { path: inner })).rejects.toThrow("call request_access");
    const drive = driveTools(deps, access);
    await expect(call(drive, "session_send", { sessionId: "s1", text: "hi" })).rejects.toThrow("call request_access");
    await expect(call(drive, "session_start", { cwd: inner, prompt: "x" })).rejects.toThrow("call request_access");
    expect(deps.sendPrompt).not.toHaveBeenCalled();
  });
});

describe("logs_read with the real access check", () => {
  it("a project with no stored access (the default) and a project nested in one with access never leave in the logs; one with access does", async () => {
    const { root, appSettings, access } = setup((r) => [join(r, "open"), join(r, "closed"), join(r, "open", "inner")]);
    const open = join(root, "open");
    const closed = join(root, "closed");
    const inner = join(open, "inner");
    mkdirSync(inner, { recursive: true });
    mkdirSync(closed);
    appSettings.setProject(LOCAL_SIDE, open, { assistantAccess: "full" });
    const lines = [`log fine ${open}/a.ts`, `log secret ${closed}/b.ts`, `log nested ${inner}/c.ts`];
    const deps = {
      assistantDir: ASSISTANT,
      logs: { lines: () => lines.slice() },
      secretValues: () => [],
      projects: { list: () => [open, closed, inner] },
      worktreesOf: async () => [],
    } as unknown as AssistantDeps;
    const tool = debugTools(deps, access).find((t) => t.name === "logs_read")!;
    const r = (await tool.run({ sessionId: "me", cwd: ASSISTANT }, {})) as { lines: string[] };
    const text = r.lines.join("\n");
    expect(text).toContain("a.ts");
    expect(text).not.toContain("b.ts");
    expect(text).not.toContain("c.ts");
  });
});
