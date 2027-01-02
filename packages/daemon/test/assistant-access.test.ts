// @module-tag user-visible
// Whether the Assistant has access to a Project (docs/spec.md "Assistant: access"): full only when the stored override says so, symlinked and worktree paths, nesting, and the request_access card.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ASSISTANT_NOTICE, LOCAL_SIDE, type Part } from "@claude-ui/protocol";
import { createAccess } from "../src/assistant/access.ts";
import { accessTools, requestsOf } from "../src/assistant/access-tools.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { debugTools } from "../src/assistant/debug.ts";
import { driveTools } from "../src/assistant/drive.ts";
import { observeTools } from "../src/assistant/observe.ts";
import { createSettings } from "../src/settings.ts";
import { fakeSessions } from "./fake-sessions.ts";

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
  // The access key of the Assistant the tests act as; `undefined` = unknown.
  const provider: { key: string | undefined } = { key: "claude" };
  const access = createAccess({ allowed: (p) => (String(p).startsWith(root) || p === ASSISTANT ? String(p) : undefined), sideOf: () => undefined, real, appSettings, projects, providerKey: () => provider.key });
  return { root, appSettings, access, provider };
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

function world() {
  const { root, appSettings, access, provider } = setup();
  const proj = repo(root, "billing");
  const symlink = join(root, "billing-link");
  symlinkSync(proj, symlink);
  const api = repo(root, "api");
  const emitted: Part[] = [];
  const prompts: string[] = [];
  const session = { emit: (p: Part) => emitted.push(p) } as never;
  const deps = {
    appSettings, assistantDir: ASSISTANT,
    sessions: fakeSessions(new Map([["assistant-1", session]]), {
      find: async () => undefined,
      list: async () => ({ projects: [symlink, api] }),
      prompt: async (_s: unknown, text: string) => (prompts.push(text), undefined),
    }),
    real,
    sideOf: () => undefined,
    broadcastSettings: vi.fn(),
  } as unknown as AssistantDeps;
  const tool = accessTools(deps, access)[0]!;
  const settle = (sessionId: string, requestId: string, approve: boolean, items?: string[]) => requestsOf(deps, access).settle(sessionId, requestId, approve, items);
  return { appSettings, access, provider, emitted, prompts, tool, settle, symlink, proj, api, broadcast: deps.broadcastSettings };
}
describe("request_access", () => {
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

  describe("several projects (GH-1288)", () => {
    const askMany = (w: ReturnType<typeof world>, projects: string[], reason = "read the logs") => w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { projects, reason }) as Promise<any>;
    it("one card with a row each; Approve ticked grants the ticked rows and denies the rest, one notice", async () => {
      const w = world();
      const r = await askMany(w, ["billing-link", "api"]);
      expect(r).toEqual({
        requestId: expect.any(String),
        results: [{ project: "billing-link", ok: true, pending: true, requestId: r.requestId }, { project: "api", ok: true, pending: true, requestId: r.requestId }],
      });
      expect(w.emitted).toHaveLength(1);
      const card = w.emitted[0] as Extract<Part, { type: "access_request" }>;
      expect(card.items).toEqual([{ id: expect.any(String), project: "billing-link", cwd: w.symlink }, { id: expect.any(String), project: "api", cwd: w.api }]);
      expect(await w.settle("assistant-1", r.requestId, true, [card.items![0]!.id])).toBeUndefined();
      expect(w.access.levelOf(w.proj)).toBe("full");
      expect(w.access.levelOf(w.api)).toBe("none");
      expect(w.emitted.at(-1)).toMatchObject({ settled: true, approved: true, items: [{ approved: true }, { approved: false }] });
      expect(w.prompts).toEqual([`${ASSISTANT_NOTICE} Access: billing-link approved, api denied.`]);
      expect(w.broadcast).toHaveBeenCalledTimes(1);
    });
    it("granted, already-asked and unknown projects stay off the card with their own result", async () => {
      const w = world();
      w.appSettings.setProject(LOCAL_SIDE, w.api, { assistantAccess: "full" });
      const first = await ask(w, "billing-link");
      expect(w.emitted).toHaveLength(1);
      expect(await askMany(w, ["api", "billing-link", "nowhere"])).toEqual({
        results: [{ project: "api", ok: true, granted: true }, { project: "billing-link", ok: true, pending: true, requestId: first.requestId }, { project: "nowhere", ok: false, error: "unknown project or session" }],
      });
      expect(w.emitted).toHaveLength(1);
    });
    it("Deny all denies every row; an unknown row id is refused before any write", async () => {
      const w = world();
      const r = await askMany(w, ["billing-link", "api"]);
      expect(await w.settle("assistant-1", r.requestId, true, ["nope"])).toMatchObject({ code: "bad_request" });
      expect(await w.settle("assistant-1", r.requestId, false)).toBeUndefined();
      expect(w.access.levelOf(w.proj)).toBe("none");
      expect(w.access.levelOf(w.api)).toBe("none");
      expect(w.prompts).toEqual([`${ASSISTANT_NOTICE} Access: billing-link denied, api denied.`]);
    });
    it("needs exactly one of project or projects; more than 20 is refused with a clear message", async () => {
      const w = world();
      expect(() => w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: "api", projects: ["api"], reason: "x" })).toThrow("Give exactly one of project or projects.");
      const r = z.object(w.tool.shape).safeParse({ projects: Array(21).fill("api"), reason: "x" });
      expect(r.error!.issues[0]!.message).toBe("At most 20 projects per call: split the list.");
    });
  });
});

describe("Side projects", () => {
  const BOX = "ssh:box";
  const row = (id: string, cwd: string) => ({ id, cwd, state: "idle", title: "t", lastActivity: 0, engine: "claude", model: "x", archived: false });
  function world(local: string[] = [], listed: { projects: string[]; sessions: (ReturnType<typeof row> | null)[]; worktrees?: Record<string, { path: string; main?: boolean }[]>; cwdSides?: Record<string, string> } = { projects: ["/srv/app"], sessions: [row("s1", "/srv/app")] }, files: { sessionId: string; cwd: string; summary: string; lastModified: number; file: string }[] = []) {
    const { root, appSettings, access, provider } = setup();
    const emitted: Part[] = [];
    const prompts: string[] = [];
    let fs: (path: string) => unknown | Promise<unknown> = () => ({ type: "reply", result: {} });
    let slow: number | undefined;
    let other: unknown = { type: "error", code: "side_timeout", message: "x" };
    const calls: { id: string; type: string; path?: string; cwd?: string; [k: string]: unknown }[] = [];
    // What a Side answers to `session.read` and `git.read`: text that must never reach the Assistant without access.
    let read: (m: { type: string; mode?: string; what?: string }) => unknown = (m) => ({ type: "reply", result: m.type === "git.read" ? { read: { diff: "SECRET" } } : { sessionId: "s1", state: "idle", entries: ["SECRET"] } });
    // `sessions.search` of a Side: the streamed hits per folder (`cwd`), then the reply.
    let found: Record<string, { sessionId: string; cwd: string; title: string; snippet: string }[]> = {};
    const sides = {
      list: () => [{ id: LOCAL_SIDE, label: "Linux", state: "ready" }, { id: BOX, label: "SSH: box", state: "ready" }, { id: "ssh:other", label: "SSH: other", state: "ready" }, { id: "ssh:off", label: "SSH: off", state: "off" }],
      call: async (id: string, m: { type: string; reqId: string; path?: string; cwd?: string }, ms = 5_000, onStream?: (m: unknown) => void) => {
        const { reqId, ...sent } = m;
        calls.push({ ...sent, id });
        if (id === "ssh:other") return other;
        if (m.type === "session.list" && slow) return new Promise((done) => setTimeout(() => done(slow! < ms ? { type: "reply", reqId: m.reqId, result: { projects: listed.projects, sessions: [] } } : { type: "error", code: "side_timeout", message: "x" }), Math.min(slow!, ms)));
        if (m.type === "session.list") return { type: "reply", reqId: m.reqId, result: { projects: listed.projects, sessions: listed.sessions, recentProjects: [], worktrees: listed.worktrees ?? {}, ...(listed.cwdSides && { cwdSides: listed.cwdSides }) } };
        if (m.type === "sessions.search") {
          for (const h of found[m.cwd!] ?? []) onStream?.({ type: "sessions.search.result", reqId: m.reqId, sessionId: h.sessionId, cwd: h.cwd, title: h.title, hits: [{ messageId: "m", role: "user", snippet: h.snippet }] });
          return { type: "reply", reqId: m.reqId, result: { scannedFiles: 1, scannedBytes: 1, ms: 1 } };
        }
        if (m.type === "session.read" || m.type === "git.read") return { reqId: m.reqId, ...((await read(m)) as object) };
        return { reqId: m.reqId, ...((await fs(m.path!)) as object) };
      },
    };
    const session = { emit: (p: Part) => emitted.push(p) } as never;
    const deps = {
      appSettings, assistantDir: ASSISTANT, sides,
      sessions: fakeSessions(new Map([["assistant-1", session]]), {
        find: async () => undefined,
        locate: async () => undefined,
        list: async () => ({ projects: local, sessions: [], worktrees: {} }),
        prompt: async (_s: unknown, text: string) => (prompts.push(text), undefined),
      }),
      plans: () => ({ current: () => undefined }),
      links: { get: () => undefined },
      transcripts: async () => files,
      transcriptFileOf: (id: string) => files.find((f) => f.sessionId === id)!.file,
      real: (p: string) => p, sideOf: () => undefined,
      broadcastSettings: vi.fn(),
    } as unknown as AssistantDeps;
    const call = (tools: ReturnType<typeof observeTools>, name: string, args: object) => tools.find((t) => t.name === name)!.run({ sessionId: "assistant-1", cwd: ASSISTANT }, args);
    const ask = (args: object) => call(accessTools(deps, access), "request_access", { reason: "look", ...args }) as Promise<{ requestId: string }>;
    const settle = (id: string, approve: boolean, items?: string[]) => requestsOf(deps, access).settle("assistant-1", id, approve, items);
    return { root, appSettings, provider, emitted, prompts, ask, settle, calls, setFs: (f: typeof fs) => (fs = f), setOther: (o: unknown) => (other = o), setFound: (f: typeof found) => (found = f), setRead: (f: typeof read) => (read = f), setSlow: (ms: number) => (slow = ms), observe: (name: string, args: object = {}) => call(observeTools(deps, access), name, args) as Promise<any>, projectsList: () => call(observeTools(deps, access), "projects_list", {}) as Promise<{ projects: object[]; unreachable?: string[] }> };
  }

  it("projects_list shows a connected Side's project with its side; with access it counts the sessions; a Side that does not answer is named", async () => {
    const w = world();
    expect(await w.projectsList()).toEqual({ projects: [{ project: "app", path: "/srv/app", side: "SSH: box", access: false }], unreachable: ["SSH: other"] });
    w.appSettings.setProject(BOX, "/srv/app", { assistantAccess: "full" });
    expect((await w.projectsList()).projects).toEqual([{ project: "app", path: "/srv/app", side: "SSH: box", access: true, worktrees: [], sessions: { running: 0, needsInput: 0, idle: 1 } }]);
    expect(w.calls.some((c) => c.id === "ssh:off")).toBe(false);
  });

  describe("sessions_list and transcripts_search over Side projects (GH-1350)", { tags: ["regression"] }, () => {
    const at = (ms: number) => ({ lastActivity: ms });
    const sessions = [
      { ...row("s-old", "/srv/app"), ...at(1_000), state: "running" },
      { ...row("s-new", "/srv/app/.claude/worktrees/feat"), ...at(3_000) },
      { ...row("s-nested", "/srv/app/lib"), ...at(2_000) },
      { ...row("s-other", "/srv/other"), ...at(4_000) },
      { ...row("s-sub", "/srv/app/packages/web"), ...at(500) },
    ];
    const listed = { projects: ["/srv/app", "/srv/app/lib", "/srv/other"], sessions };
    const ids = (r: { sessions: { sessionId: string }[] }) => r.sessions.map((s) => s.sessionId);

    it("lists the sessions projects_list counts: by name with side, by path, unfiltered; newest first with the Side label", async () => {
      const w = world([], listed);
      w.appSettings.setProject(BOX, "/srv/app", { assistantAccess: "full" });
      w.appSettings.setProject(BOX, "/srv/app/lib", { assistantAccess: "full" });
      const byName = await w.observe("sessions_list", { project: "app", side: "SSH: box" });
      expect(ids(byName)).toEqual(["s-new", "s-old", "s-sub"]);
      expect(byName.sessions[0]).toMatchObject({ project: "app", side: "SSH: box", state: "idle", lastActivity: "1970-01-01T00:00:03.000Z" });
      expect(byName.unreachable).toBeUndefined();
      expect(ids(await w.observe("sessions_list", { project: "/srv/app" }))).toEqual(["s-new", "s-old", "s-sub"]);
      expect(ids(await w.observe("sessions_list", { project: "/srv/app/.claude/worktrees/feat" }))).toEqual(["s-new", "s-old", "s-sub"]);
      const all = await w.observe("sessions_list", {});
      expect(ids(all)).toEqual(["s-new", "s-nested", "s-old", "s-sub"]);
      expect(all.unreachable).toEqual(["SSH: other"]);
      expect(ids(await w.observe("sessions_list", { state: "running" }))).toEqual(["s-old"]);
      expect(ids(await w.observe("sessions_list", { side: "local" }))).toEqual([]);
      expect(ids(await w.observe("sessions_list", { limit: 1 }))).toEqual(["s-new"]);
    });

    it("a name that is on this computer and on a Side, or on two Sides, is ambiguous like request_access; a path or side resolves it", async () => {
      const w = world(["/home/u/app"], listed);
      w.appSettings.setProject(BOX, "/srv/app", { assistantAccess: "full" });
      for (const tool of ["sessions_list", "transcripts_search"]) await expect(w.observe(tool, { query: "ticket", project: "app" })).rejects.toThrow("Several projects are named app: give side and path (this computer /home/u/app, SSH: box /srv/app)");
      expect(ids(await w.observe("sessions_list", { project: "app", side: "SSH: box" }))).toEqual(["s-new", "s-old", "s-sub"]);
      expect(ids(await w.observe("sessions_list", { project: "/srv/app" }))).toEqual(["s-new", "s-old", "s-sub"]);
    });

    it("a Side project without access is not listed and a project argument naming it asks for request_access with the side", async () => {
      const w = world([], listed);
      w.appSettings.setProject(BOX, "/srv/app", { assistantAccess: "full" });
      expect(ids(await w.observe("sessions_list", {}))).toEqual(["s-new", "s-old", "s-sub"]);
      await expect(w.observe("sessions_list", { project: "other", side: "SSH: box" })).rejects.toThrow('No access to other on SSH: box: call request_access with side "SSH: box"');
      await expect(w.observe("sessions_list", { project: "nope", side: "SSH: box" })).rejects.toThrow("unknown project or session");
    });

    it("transcripts_search returns the hits of Side projects with access (folder by folder, redacted title, side named); a Project without access is never searched", async () => {
      const w = world([], listed);
      w.appSettings.setProject(BOX, "/srv/app", { assistantAccess: "full" });
      w.setFound({
        "/srv/app": [{ sessionId: "s-old", cwd: "/srv/app", title: "ticket one", snippet: "the ticket" }, { sessionId: "s-nested", cwd: "/srv/app/lib", title: "not mine", snippet: "ticket" }],
        "/srv/app/.claude/worktrees/feat": [],
        "/srv/app/packages/web": [{ sessionId: "s-sub", cwd: "/srv/app/packages/web", title: "sub", snippet: "ticket in a subfolder" }],
        "/srv/other": [{ sessionId: "s-other", cwd: "/srv/other", title: "secret", snippet: "ticket" }],
      });
      const r = await w.observe("transcripts_search", { query: "ticket" });
      expect(r.hits).toEqual([
        { sessionId: "s-old", title: "ticket one", snippet: "the ticket", side: "SSH: box" },
        { sessionId: "s-sub", title: "sub", snippet: "ticket in a subfolder", side: "SSH: box" },
      ]);
      expect(w.calls.filter((c) => c.type === "sessions.search").map((c) => c.cwd).sort()).toEqual(["/srv/app", "/srv/app/.claude/worktrees/feat", "/srv/app/packages/web"]);
      expect((await w.observe("transcripts_search", { query: "ticket", project: "app", side: "SSH: box" })).hits.map((h: { sessionId: string }) => h.sessionId)).toEqual(["s-old", "s-sub"]);
      await expect(w.observe("transcripts_search", { query: "ticket", project: "other", side: "SSH: box" })).rejects.toThrow("call request_access");
    });
  });

  describe("session_read, usage and git tools on a Side (GH-1352)", { tags: ["regression"] }, () => {
    const listed = {
      projects: ["/srv/app", "/srv/app/secret", "/srv/app/open", "/srv/other"],
      sessions: [row("s-app", "/srv/app"), row("s-secret", "/srv/app/secret"), row("s-other", "/srv/other"), row("s-loose", "/tmp/loose")],
      worktrees: { "/srv/app/secret": [{ path: "/srv/app/wt-secret" }] },
    };
    const sideWorld = (...full: string[]) => {
      const w = world([], listed);
      for (const p of full) w.appSettings.setProject(BOX, p, { assistantAccess: "full" });
      const reads = () => w.calls.filter((c) => c.type === "session.read" || c.type === "git.read");
      return { ...w, reads };
    };

    it("a session of a project without access is refused before the Side is asked, by session_read (tail, summary, part) and usage", async () => {
      const w = sideWorld("/srv/app");
      for (const sessionId of ["s-other", "s-secret"]) {
        for (const args of [{}, { mode: "summary" }, { part: "m1" }]) await expect(w.observe("session_read", { sessionId, ...args })).rejects.toThrow('call request_access with side "SSH: box"');
        await expect(w.observe("usage", { sessionId })).rejects.toThrow("No access to");
      }
      for (const sessionId of ["nope", "s-loose"]) await expect(w.observe("session_read", { sessionId })).rejects.toThrow("unknown project or session");
      expect(w.reads()).toEqual([]);

      expect(await w.observe("session_read", { sessionId: "s-app", lastN: 3 })).toEqual({ sessionId: "s1", state: "idle", entries: ["SECRET"], side: "SSH: box" });
      expect(w.reads().at(-1)).toMatchObject({ id: BOX, type: "session.read", sessionId: "s-app", lastN: 3 });
      w.setRead(() => ({ type: "reply", result: { state: "idle", firstPrompt: "p", lastResult: "r", todos: [], turns: 1, costUsd: 0 } }));
      expect(await w.observe("session_read", { sessionId: "s-app", mode: "summary" })).toMatchObject({ title: "t", firstPrompt: "p", side: "SSH: box" });
      w.setRead(() => ({ type: "reply", result: { turns: 2, costUsd: 1 } }));
      expect(await w.observe("usage", { sessionId: "s-app" })).toMatchObject({ session: { turns: 2, costUsd: 1 }, side: "SSH: box" });
      expect(w.reads().at(-1)).toMatchObject({ mode: "usage" });
    });

    it("git tools refuse a project, path, worktree path, nested project and `..` path without access", async () => {
      const w = sideWorld("/srv/app");
      const bad = [{ project: "other", side: "SSH: box" }, { path: "/srv/other" }, { project: "/srv/app/secret" }, { path: "/srv/app/secret/src" }, { path: "/srv/app/wt-secret" }, { path: "/srv/app/../other" }, { path: "/srv/app/./secret" }, { path: "/srv/app//secret" }, { project: "/srv/app/x/../secret" }];
      for (const args of bad) for (const tool of ["git_status", "git_diff"]) await expect(w.observe(tool, args), JSON.stringify(args)).rejects.toThrow("call request_access");
      expect(w.reads()).toEqual([]);
    });

    it("a worktree of several Projects belongs to the main checkout, a worktree added as a Project to itself, in any list order", async () => {
      // `main` with the linked worktrees `b` (added as a Project too) and `c`: every Project's list names all three.
      const trees = [{ path: "/srv/main", main: true }, { path: "/srv/b" }, { path: "/srv/c" }];
      const shared = (projects: string[]) => ({ projects, sessions: [row("s-b", "/srv/b"), row("s-c", "/srv/c")], worktrees: { "/srv/main": trees, "/srv/b": trees } });
      const refused = 'call request_access with side "SSH: box"';
      for (const order of [["/srv/main", "/srv/b"], ["/srv/b", "/srv/main"]]) {
        const onlyB = world([], shared(order));
        onlyB.appSettings.setProject(BOX, "/srv/b", { assistantAccess: "full" });
        await expect(onlyB.observe("git_diff", { path: "/srv/c" })).rejects.toThrow(refused);
        await expect(onlyB.observe("session_read", { sessionId: "s-c" })).rejects.toThrow(refused);
        expect(await onlyB.observe("git_diff", { path: "/srv/b" })).toMatchObject({ diff: "SECRET" });
        const onlyMain = world([], shared(order));
        onlyMain.appSettings.setProject(BOX, "/srv/main", { assistantAccess: "full" });
        await expect(onlyMain.observe("git_diff", { path: "/srv/b" })).rejects.toThrow(refused);
        await expect(onlyMain.observe("session_read", { sessionId: "s-b" })).rejects.toThrow(refused);
        expect(await onlyMain.observe("session_read", { sessionId: "s-c" })).toMatchObject({ side: "SSH: box" });
      }
      // The main checkout is no Project: a linked worktree that is one does not give its siblings.
      const alone = world([], shared(["/srv/b"]));
      alone.appSettings.setProject(BOX, "/srv/b", { assistantAccess: "full" });
      await expect(alone.observe("git_diff", { path: "/srv/c" })).rejects.toThrow("unknown project or session");
      // A linked worktree added through a symlink is not found in its own list: a tie goes to the Project without access.
      for (const order of [["/srv/main", "/srv/link-b"], ["/srv/link-b", "/srv/main"]]) {
        const link = world([], { projects: order, sessions: [], worktrees: { "/srv/main": trees, "/srv/link-b": trees } });
        link.appSettings.setProject(BOX, "/srv/link-b", { assistantAccess: "full" });
        await expect(link.observe("git_diff", { path: "/srv/c" })).rejects.toThrow(refused);
      }
    });

    it("git tools: a project without access below the folder is refused before the Side is asked; else the Side gets the folders without and the projects with access", async () => {
      const w = sideWorld("/srv/app", "/srv/app/open");
      // Another Side's Project below the same path says nothing about this Side.
      w.setOther({ type: "reply", result: { projects: ["/srv/app/src/elsewhere"], sessions: [] } });
      for (const tool of ["git_status", "git_diff"]) await expect(w.observe(tool, { project: "app" })).rejects.toThrow("the project secret (/srv/app/secret), which you have no access to");
      expect(w.reads()).toEqual([]);
      expect(await w.observe("git_diff", { path: "/srv/app/src", file: "a.txt", staged: true })).toEqual({ diff: "SECRET", side: "SSH: box" });
      expect(w.reads().at(-1)).toEqual({ id: BOX, type: "git.read", what: "diff", cwd: "/srv/app/src", within: "/srv/app", denied: ["/srv/app/secret", "/srv/app/wt-secret", "/srv/other"], granted: ["/srv/app", "/srv/app/open"], file: "a.txt", staged: true });
      w.setRead(() => ({ type: "reply", result: { read: null } }));
      await expect(w.observe("git_status", { path: "/srv/app/src" })).rejects.toThrow("Not a git repository.");
      expect(w.reads().at(-1)).toMatchObject({ what: "status", cwd: "/srv/app/src" });
    });

    it("a session of a Side's own Side is not listed under a parent project; a malformed row is skipped", async () => {
      const w = world([], { projects: ["/srv/app", "/srv/app/remote"], sessions: [null, { id: "x" } as never, row("s-app", "/srv/app"), row("s-far", "/srv/app/remote")], cwdSides: { "/srv/app/remote": "ssh:far" } });
      w.appSettings.setProject(BOX, "/srv/app", { assistantAccess: "full" });
      expect((await w.observe("sessions_list", {})).sessions.map((s: { sessionId: string }) => s.sessionId)).toEqual(["s-app"]);
      await expect(w.observe("session_read", { sessionId: "s-far" })).rejects.toThrow("unknown project or session");
    });

    it.each([
      ["unknown_type", "SSH: box runs an older Claude UI"],
      ["side_timeout", "SSH: box did not answer: try again"],
      ["side_not_ready", "SSH: box is not running: connect it with side_connect"],
    ])("a Side that answers %s gives a clear error and no data", async (code, message) => {
      const w = sideWorld("/srv/app", "/srv/app/open");
      w.setRead(() => ({ type: "error", code, message: "raw" }));
      await expect(w.observe("session_read", { sessionId: "s-app" })).rejects.toThrow(message);
      await expect(w.observe("usage", { sessionId: "s-app" })).rejects.toThrow(message);
      await expect(w.observe("git_status", { project: "open" })).rejects.toThrow(message);
      await expect(w.observe("git_diff", { project: "open" })).rejects.toThrow(message);
    });

    it("one session id on two Sides asks for side; side picks one", async () => {
      const w = sideWorld("/srv/app");
      w.setOther({ type: "reply", result: { projects: ["/srv/app"], sessions: [row("s-app", "/srv/app")] } });
      w.appSettings.setProject("ssh:other", "/srv/app", { assistantAccess: "full" });
      await expect(w.observe("session_read", { sessionId: "s-app" })).rejects.toThrow("Several Sides have session s-app: give side (SSH: box, SSH: other)");
      await expect(w.observe("git_status", { project: "app" })).rejects.toThrow("Several projects are named app: give side and path (SSH: box /srv/app, SSH: other /srv/app)");
      expect(await w.observe("session_read", { sessionId: "s-app", side: "SSH: box" })).toMatchObject({ side: "SSH: box" });
      await expect(w.observe("session_read", { sessionId: "s-app", side: "local" })).rejects.toThrow("unknown project or session");
    });
  });

  it("transcripts_search orders the hits of this computer and its Sides together, newest first, and says when the cap cut some", { tags: ["regression"] }, async () => {
    const files0 = tmp("asst-search-");
    const file = (n: number) => {
      const f = join(files0, `${n}.jsonl`);
      writeFileSync(f, `${JSON.stringify({ type: "user", uuid: `u${n}`, message: { role: "user", content: "ticket" } })}\n`);
      return { sessionId: `l${n}`, cwd: "", summary: `local ${n}`, lastModified: n * 1_000, file: f };
    };
    const box = (id: string, at: number) => ({ ...row(id, "/srv/app"), lastActivity: at });
    const run = async (localCount: number, sideRows: ReturnType<typeof row>[]) => {
      const files = Array.from({ length: localCount }, (_, i) => file(i + 1));
      const local: string[] = [];
      const w = world(local, { projects: ["/srv/app"], sessions: sideRows }, files);
      local.push(join(w.root, "loc"));
      mkdirSync(local[0]!, { recursive: true });
      files.forEach((f) => (f.cwd = local[0]!));
      w.appSettings.setProject(LOCAL_SIDE, local[0]!, { assistantAccess: "full" });
      w.appSettings.setProject(BOX, "/srv/app", { assistantAccess: "full" });
      w.setFound({ "/srv/app": sideRows.map((s) => ({ sessionId: s.id, cwd: s.cwd, title: s.id, snippet: "ticket" })) });
      const r = await w.observe("transcripts_search", { query: "ticket" });
      return { ids: r.hits.map((h: { sessionId: string }) => h.sessionId) as string[], stopped: r.stopped as string | undefined };
    };
    expect(await run(2, [box("s-newest", 9_000), box("s-oldest", 500)])).toEqual({ ids: ["s-newest", "l2", "l1", "s-oldest"], stopped: undefined });
    const full = await run(20, [box("s-newest", 90_000)]);
    expect(full.ids.slice(0, 2)).toEqual(["s-newest", "l20"]);
    expect(full.ids).toHaveLength(20);
    expect(full.stopped).toBe("sessions");
  });

  it("transcripts_search says stopped when 20 hits of a Side end the search before every folder is asked", { tags: ["regression"] }, async () => {
    const sessions = Array.from({ length: 20 }, (_, i) => row(`s${i}`, "/srv/app"));
    const w = world([], { projects: ["/srv/app"], sessions: [...sessions, ...Array.from({ length: 8 }, (_, i) => row(`t${i}`, `/srv/app/d${i}`))] });
    w.appSettings.setProject(BOX, "/srv/app", { assistantAccess: "full" });
    w.setFound({ "/srv/app": sessions.map((s) => ({ sessionId: s.id, cwd: s.cwd, title: s.id, snippet: "ticket" })) });
    expect(await w.observe("transcripts_search", { query: "ticket" })).toMatchObject({ stopped: "sessions" });
    expect(w.calls.filter((c) => c.type === "sessions.search").length).toBeLessThan(9);
  });

  it("request_access by path waits for a Side that needs 8 s for its list", { tags: ["regression"] }, async () => {
    vi.useFakeTimers();
    try {
      const w = world();
      w.setSlow(8_000);
      const asked = w.ask({ project: "/srv/app" });
      asked.catch(() => {});
      await vi.advanceTimersByTimeAsync(8_000);
      expect(await asked).toMatchObject({ pending: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it("request_access names the Side on the card; Approve stores full under the Side and tells the Assistant; Deny stores nothing", async () => {
    const w = world();
    const r = await w.ask({ project: "app" });
    expect(w.emitted).toEqual([{ type: "access_request", id: r.requestId, project: "app", cwd: "/srv/app", side: "SSH: box", reason: "look", settled: false }]);
    expect(await w.settle(r.requestId, true)).toBeUndefined();
    expect(w.calls.at(-1)).toEqual({ id: BOX, type: "fs.list", path: "/srv/app" });
    expect(w.appSettings.get().projects.overrides[BOX]!["/srv/app"]).toMatchObject({ assistantAccess: "full" });
    expect(w.appSettings.get().projects.overrides[LOCAL_SIDE]).toBeUndefined();
    expect(w.prompts).toEqual([`${ASSISTANT_NOTICE} Access to app (SSH: box): approved.`]);
    expect(await w.ask({ project: "app" })).toEqual({ granted: true });

    const d = world();
    const r2 = await d.ask({ project: "app" });
    await d.settle(r2.requestId, false);
    expect(d.appSettings.get().projects.overrides[BOX]).toBeUndefined();
    expect(d.prompts).toEqual([`${ASSISTANT_NOTICE} Access to app (SSH: box): denied.`]);
  });

  it("an OpenCode Assistant: the card names Side and provider, the Side is still checked, Approve stores that provider under the Side; Claude has none there", async () => {
    const w = world();
    w.provider.key = "opencode/deepseek";
    const r = await w.ask({ project: "app" });
    expect(w.emitted).toEqual([{ type: "access_request", id: r.requestId, project: "app", cwd: "/srv/app", side: "SSH: box", provider: "opencode/deepseek", reason: "look", settled: false }]);
    // The Side refuses: nothing stored.
    w.setFs(() => ({ type: "error", code: "cwd_not_allowed", message: "no" }));
    expect(await w.settle(r.requestId, true)).toMatchObject({ code: "side_refused" });
    expect(w.appSettings.get().projects.overrides[BOX]).toBeUndefined();
    const r2 = await w.ask({ project: "app" });
    w.setFs(() => ({ type: "reply", result: {} }));
    expect(await w.settle(r2.requestId, true)).toBeUndefined();
    expect(w.calls.filter((c) => c.type === "fs.list")).toHaveLength(2);
    expect(w.appSettings.get().projects.overrides[BOX]!["/srv/app"]).toEqual({ assistantAccess: "full", assistantProviders: ["opencode/deepseek"] });
    expect(w.prompts.at(-1)).toBe(`${ASSISTANT_NOTICE} Access to app (SSH: box) for OpenCode · deepseek: approved.`);
    expect(await w.ask({ project: "app" })).toEqual({ granted: true });
    w.provider.key = "claude";
    expect(await w.ask({ project: "app" })).toMatchObject({ pending: true });
  });

  it("a batch from an OpenCode Assistant: one card with the provider; each ticked row adds the provider to what the project already has", async () => {
    const w = world([ASSISTANT]);
    w.appSettings.setProject(BOX, "/srv/app", { assistantAccess: "full" });
    w.provider.key = "opencode/deepseek";
    const r = (await w.ask({ projects: [{ project: "app", side: "SSH: box" }, ASSISTANT] })) as any;
    expect(w.emitted[0]).toMatchObject({ provider: "opencode/deepseek", items: [expect.objectContaining({ cwd: "/srv/app" }), expect.objectContaining({ cwd: ASSISTANT })] });
    expect(await w.settle(r.requestId, true)).toBeUndefined();
    expect(w.appSettings.get().projects.overrides[BOX]!["/srv/app"]).toEqual({ assistantAccess: "full", assistantProviders: ["claude", "opencode/deepseek"] });
    expect(w.appSettings.get().projects.overrides[LOCAL_SIDE]![ASSISTANT]).toEqual({ assistantAccess: "full", assistantProviders: ["opencode/deepseek"] });
    expect(w.prompts.at(-1)).toContain("for OpenCode · deepseek");
  });

  it("a Side whose settings forbid the project refuses the grant with a clear error", async () => {
    const w = world();
    const r = await w.ask({ project: "app" });
    w.setFs(() => ({ type: "error", code: "cwd_not_allowed", message: "no" }));
    expect(await w.settle(r.requestId, true)).toMatchObject({ code: "side_refused", message: expect.stringMatching(/SSH: box does not allow \/srv\/app/) });
    expect(w.appSettings.get().projects.overrides[BOX]).toBeUndefined();
    expect(w.emitted.at(-1)).toMatchObject({ settled: true, approved: false });
    expect(w.prompts[0]).toContain("refused by SSH: box");
  });

  it("a folder that changed while the Side checks (path_not_allowed) keeps the card waiting, not denied", { tags: ["regression"] }, async () => {
    const w = world();
    const r = await w.ask({ project: "app" });
    w.setFs(() => ({ type: "error", code: "path_not_allowed", message: "changed during the request" }));
    expect(await w.settle(r.requestId, true)).toMatchObject({ code: "side_error", message: expect.stringContaining("changed during the request") });
    expect(w.emitted).toHaveLength(1);
    expect(w.prompts).toEqual([]);
    w.setFs(() => ({ type: "reply", result: {} }));
    expect(await w.settle(r.requestId, true)).toBeUndefined();
  });

  it("a Side error other than its roots keeps the card waiting and says why", { tags: ["regression"] }, async () => {
    const w = world();
    const r = await w.ask({ project: "app" });
    w.setFs(() => ({ type: "error", code: "fs_error", message: "EACCES" }));
    expect(await w.settle(r.requestId, true)).toMatchObject({ code: "side_error", message: expect.stringContaining("EACCES") });
    expect(w.appSettings.get().projects.overrides[BOX]).toBeUndefined();
    expect(w.emitted).toHaveLength(1);
    w.setFs(() => ({ type: "reply", result: {} }));
    expect(await w.settle(r.requestId, true)).toBeUndefined();
    expect(w.appSettings.get().projects.overrides[BOX]!["/srv/app"]).toMatchObject({ assistantAccess: "full" });
  });

  it("an unknown project names the Sides that did not answer", { tags: ["regression"] }, async () => {
    const w = world();
    await expect(w.ask({ project: "nope" })).rejects.toThrow(/^unknown project or session \(SSH: other did not answer/);
  });

  it("asking again while the Side checks the grant returns the same request", { tags: ["regression"] }, async () => {
    const w = world();
    const r = await w.ask({ project: "app" });
    let release!: () => void;
    w.setFs(() => new Promise<unknown>((res) => (release = () => res({ type: "reply", result: {} }))) as never);
    const first = w.settle(r.requestId, true);
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    expect(await w.ask({ project: "app" })).toEqual({ requestId: r.requestId, pending: true });
    expect(w.emitted).toHaveLength(1);
    expect(await w.settle(r.requestId, true)).toMatchObject({ code: "not_found" });
    release();
    expect(await first).toBeUndefined();
    expect(w.appSettings.get().projects.overrides[BOX]!["/srv/app"]).toMatchObject({ assistantAccess: "full" });
  });

  it("a Side that is not running at Approve keeps the card waiting", async () => {
    const w = world();
    const r = await w.ask({ project: "app" });
    w.setFs(() => ({ type: "error", code: "side_not_ready", message: "x" }));
    expect(await w.settle(r.requestId, true)).toMatchObject({ code: "side_not_ready", message: expect.stringContaining("SSH: box is not running") });
    expect(w.emitted).toHaveLength(1);
    w.setFs(() => ({ type: "reply", result: {} }));
    expect(await w.settle(r.requestId, true)).toBeUndefined();
    expect(w.appSettings.get().projects.overrides[BOX]!["/srv/app"]).toMatchObject({ assistantAccess: "full" });
  });

  it("the same name on this computer and a Side asks for side and path; side picks one", async () => {
    const w = world(["/home/me/app"]);
    await expect(w.ask({ project: "app" })).rejects.toThrow(/Several projects are named app: give side and path/);
    await w.ask({ project: "app", side: "SSH: box" });
    expect(w.emitted.at(-1)).toMatchObject({ cwd: "/srv/app", side: "SSH: box" });
    await w.ask({ project: "app", side: "local" });
    expect(w.emitted.at(-1)).toMatchObject({ cwd: "/home/me/app" });
    expect(w.emitted.at(-1)).not.toHaveProperty("side");
    await expect(w.ask({ project: "app", side: "nowhere" })).rejects.toThrow(/Unknown side nowhere/);
  });

  describe("several projects, local and Side (GH-1288)", () => {
    const local = basename(ASSISTANT);
    const ids = (w: ReturnType<typeof world>) => (w.emitted[0] as Extract<Part, { type: "access_request" }>).items!.map((x) => x.id);

    it("one card names the Side per row; Approve grants every ticked row through the Side's own check", async () => {
      const w = world([ASSISTANT]);
      const r = (await w.ask({ projects: [ASSISTANT, { project: "app", side: "SSH: box" }] })) as any;
      expect(r.results).toEqual([{ project: ASSISTANT, ok: true, pending: true, requestId: r.requestId }, { project: "app", ok: true, pending: true, requestId: r.requestId }]);
      expect(w.emitted).toHaveLength(1);
      expect(w.emitted[0]).toMatchObject({ items: [{ project: local, cwd: ASSISTANT }, { project: "app", cwd: "/srv/app", side: "SSH: box" }] });
      expect(await w.settle(r.requestId, true)).toBeUndefined();
      expect(w.calls.filter((c) => c.type === "fs.list")).toEqual([{ id: BOX, type: "fs.list", path: "/srv/app" }]);
      expect(w.appSettings.get().projects.overrides[BOX]!["/srv/app"]).toMatchObject({ assistantAccess: "full" });
      expect(w.appSettings.get().projects.overrides[LOCAL_SIDE]![ASSISTANT]).toMatchObject({ assistantAccess: "full" });
      expect(w.prompts).toEqual([`${ASSISTANT_NOTICE} Access: ${local} approved, app (SSH: box) approved.`]);
    });

    it("a Side row its Side refuses is not granted and says why; the other rows are still granted and the card settles", async () => {
      const w = world([ASSISTANT]);
      const r = (await w.ask({ projects: [{ project: "app", side: "SSH: box" }, ASSISTANT] })) as any;
      w.setFs(() => ({ type: "error", code: "cwd_not_allowed", message: "no" }));
      expect(await w.settle(r.requestId, true)).toBeUndefined();
      expect(w.appSettings.get().projects.overrides[BOX]).toBeUndefined();
      expect(w.appSettings.get().projects.overrides[LOCAL_SIDE]![ASSISTANT]).toMatchObject({ assistantAccess: "full" });
      expect(w.emitted.at(-1)).toMatchObject({ settled: true, approved: true, items: [{ approved: false, error: expect.stringMatching(/SSH: box does not allow \/srv\/app/) }, { approved: true }] });
      expect(w.prompts[0]).toMatch(/^\[claude-ui assistant notice\] Access: app \(SSH: box\) not granted \(SSH: box does not allow/);
    });

    it("an unticked Side row is never sent to its Side; a Side that is not running fails only its row", async () => {
      const w = world([ASSISTANT]);
      const r = (await w.ask({ projects: [ASSISTANT, { project: "app", side: "SSH: box" }] })) as any;
      expect(await w.settle(r.requestId, true, [ids(w)[0]!])).toBeUndefined();
      expect(w.calls.some((c) => c.type === "fs.list")).toBe(false);
      expect(w.appSettings.get().projects.overrides[BOX]).toBeUndefined();
      const d = world([ASSISTANT]);
      const r2 = (await d.ask({ projects: [{ project: "app", side: "SSH: box" }] })) as any;
      d.setFs(() => ({ type: "error", code: "side_not_ready", message: "x" }));
      expect(await d.settle(r2.requestId, true)).toBeUndefined();
      expect(d.emitted.at(-1)).toMatchObject({ settled: true, items: [{ approved: false, error: expect.stringContaining("SSH: box is not running") }] });
    });

    it("a Side project already granted or already asked stays off the card; an unknown name is its own error", async () => {
      const w = world([ASSISTANT]);
      w.appSettings.setProject(BOX, "/srv/app", { assistantAccess: "full" });
      const first = (await w.ask({ project: ASSISTANT })) as any;
      expect(await w.ask({ projects: [{ project: "app", side: "SSH: box" }, ASSISTANT, "nowhere"] })).toEqual({
        results: [{ project: "app", ok: true, granted: true }, { project: ASSISTANT, ok: true, pending: true, requestId: first.requestId }, { project: "nowhere", ok: false, error: "unknown project or session (SSH: other did not answer: try again)" }],
      });
      expect(w.emitted).toHaveLength(1);
    });
  });
});

describe("access per engine and provider (GH-1289)", () => {
  const stored = (w: ReturnType<typeof world>) => w.appSettings.get().projects.overrides[LOCAL_SIDE]![w.symlink];

  it("a stored full without providers covers Claude only; the refusal for another provider names it", () => {
    const w = world();
    w.appSettings.setProject(LOCAL_SIDE, w.symlink, { assistantAccess: "full" });
    expect(w.access.levelOf(w.proj)).toBe("full");
    w.provider.key = "opencode/deepseek";
    expect(w.access.levelOf(w.proj)).toBe("none");
    expect(() => w.access.need(w.proj, "billing")).toThrow("No access to billing for OpenCode · deepseek: call request_access");
  });

  it("the providers list decides, and an unknown provider has no access", () => {
    const w = world();
    w.appSettings.setProject(LOCAL_SIDE, w.symlink, { assistantAccess: "full", assistantProviders: ["opencode/deepseek"] });
    w.provider.key = "opencode/deepseek";
    expect(w.access.levelOf(w.proj)).toBe("full");
    w.provider.key = "claude";
    expect(w.access.levelOf(w.proj)).toBe("none");
    w.provider.key = "opencode/openai";
    expect(w.access.levelOf(w.proj)).toBe("none");
    w.provider.key = undefined;
    expect(w.access.levelOf(w.proj)).toBe("none");
    expect(() => w.access.need(w.proj, "billing")).toThrow("provider of your model is not known");
  });

  it("settings refuse a list that is empty, has a bad or repeated key, or is no array", () => {
    const { appSettings } = setup();
    for (const bad of [[], ["x"], ["claude", "claude"], "claude", ["opencode/"]]) expect(() => appSettings.setProject(LOCAL_SIDE, "/x", { assistantAccess: "full", assistantProviders: bad as never })).toThrow();
    expect(appSettings.setProject(LOCAL_SIDE, "/x", { assistantAccess: "full", assistantProviders: ["claude", "opencode/deepseek"] }).projects.overrides[LOCAL_SIDE]!["/x"]).toEqual({ assistantAccess: "full", assistantProviders: ["claude", "opencode/deepseek"] });
  });

  it("a request from another provider on a Claude-granted project shows a card naming it; Approve adds it", async () => {
    const w = world();
    w.appSettings.setProject(LOCAL_SIDE, w.symlink, { assistantAccess: "full" });
    w.provider.key = "opencode/deepseek";
    const r = (await w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: "billing-link", reason: "x" })) as { requestId: string };
    expect(w.emitted[0]).toMatchObject({ type: "access_request", provider: "opencode/deepseek" });
    await w.settle("assistant-1", r.requestId, true);
    expect(stored(w)).toEqual({ assistantAccess: "full", assistantProviders: ["claude", "opencode/deepseek"] });
    expect(w.prompts).toEqual([`${ASSISTANT_NOTICE} Access to ${basename(w.symlink)} for OpenCode · deepseek: approved.`]);
  });

  it("Approve from OpenCode on a project without access grants that provider only; from Claude it stores no providers", async () => {
    const w = world();
    w.provider.key = "opencode/deepseek";
    const r = (await w.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: "billing-link", reason: "x" })) as { requestId: string };
    await w.settle("assistant-1", r.requestId, true);
    expect(stored(w)).toEqual({ assistantAccess: "full", assistantProviders: ["opencode/deepseek"] });
    const c = world();
    const q = (await c.tool.run({ sessionId: "assistant-1", cwd: ASSISTANT }, { project: "billing-link", reason: "x" })) as { requestId: string };
    expect(c.emitted[0]).not.toHaveProperty("provider");
    await c.settle("assistant-1", q.requestId, true);
    expect(stored(c)).toEqual({ assistantAccess: "full" });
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
      sessions: fakeSessions(new Map([["s1", live]]), {
        find: async () => live,
        locate: async () => ({ cwd: inner }),
        list: async () => ({ sessions, projects: [outer, inner], worktrees: {} }),
        prompt: vi.fn(),
      }),
      links: { get: () => undefined }, allowed: (p: string) => p, real: (p: string) => p, sideOf: () => undefined,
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
    expect(deps.sessions.prompt).not.toHaveBeenCalled();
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
