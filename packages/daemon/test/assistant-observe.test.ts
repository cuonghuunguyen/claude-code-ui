// @module-tag user-visible
// The Assistant's observation tools (docs/spec.md "Assistant"): what it may see of Projects, sessions, transcripts and git, by access level.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ListResult, Part, SessionListItem } from "@claude-ui/protocol";
import { afterAll, describe, expect, it } from "vitest";
import { ToolError, type DaemonToolCtx } from "../src/daemon-mcp.ts";
import type { AccessLevel } from "../src/assistant/access.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { observeTools } from "../src/assistant/observe.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "observe-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const dir = (name: string) => {
  const p = join(root, name);
  mkdirSync(p, { recursive: true });
  return p;
};
const FULL = dir("full-app");
const STATUS = dir("status-app");
const NONE = dir("none-app");
const WT = join(FULL, ".claude", "worktrees", "feature");
const ME = "assistant-1";

const item = (id: string, cwd: string, extra: Partial<SessionListItem> = {}): SessionListItem =>
  ({ id, cwd, state: "idle", model: "sonnet", permissionMode: "default", effort: "high", permissionModes: [], title: `title ${id}`, lastActivity: Date.parse("2026-12-18T10:00:00Z"), archived: false, transcript: true, engine: "claude", ...extra }) as SessionListItem;

type Fake = { parts?: Part[]; state?: string; at?: number; live?: boolean };
function setup(o: { sessions?: SessionListItem[]; levels?: Record<string, AccessLevel>; live?: Record<string, Fake>; links?: Record<string, object>; transcripts?: unknown[]; projects?: string[]; real?: (p: string) => string } = {}) {
  const levels: Record<string, AccessLevel> = { [FULL]: "full", [STATUS]: "none", [NONE]: "none", ...o.levels };
  const levelOf = (cwd: string): AccessLevel => {
    // Exact folders only, like projectOverrides: a subfolder is not its Project.
    return levels[cwd] ?? "none";
  };
  const access = {
    levelOf,
    need(cwd: string, project = cwd) {
      if (levelOf(cwd) !== "full") throw new ToolError(`No access to ${project}: call request_access and wait for the user's answer.`);
    },
  };
  const sessions = o.sessions ?? [];
  const liveMap = new Map(
    Object.entries(o.live ?? {}).map(([id, f]) => [
      id,
      {
        id,
        info: () => ({ state: f.state ?? "idle" }),
        live: () => f.live ?? true,
        activity: () => ({ received: 1, at: f.at ?? Date.now(), progress: 1 }),
        subscribe: (_seq: number, cb: (e: { part: Part }) => void) => {
          for (const part of f.parts ?? []) cb({ part });
          return () => {};
        },
      },
    ]),
  );
  const list = async (): Promise<ListResult> =>
    ({ sessions, projects: o.projects ?? [FULL, STATUS, NONE], worktrees: { [FULL]: [{ path: FULL, main: true, branch: "main" }, { path: WT, main: false, branch: "feature" }] }, recentProjects: [], permissionModes: [] }) as unknown as ListResult;
  const deps = {
    assistantDir: join(root, "assistant"),
    list,
    sessions: liveMap,
    find: async (id: string) => liveMap.get(id),
    locate: async (id: string) => {
      const s = sessions.find((x) => x.id === id);
      return s && { cwd: s.cwd };
    },
    links: { get: (id: string) => o.links?.[id] },
    allowed: (p: unknown) => (typeof p === "string" ? p : undefined),
    real: o.real ?? ((p: string) => p),
    sideOf: () => undefined,
    plans: () => ({ current: () => ({ plan: "max", windows: [], status: "allowed" }) }),
    transcripts: async () => o.transcripts ?? [],
    transcriptFileOf: (id: string) => join(root, `${id}.jsonl`),
  } as unknown as AssistantDeps;
  const tools = observeTools(deps, access as never);
  const call = (name: string, args: Record<string, unknown> = {}, ctx: Partial<DaemonToolCtx> = {}) => tools.find((t) => t.name === name)!.run({ sessionId: ME, cwd: join(root, "assistant"), ...ctx }, args) as Promise<any>;
  return { call, tools };
}

const text = (id: string, t: string): Part => ({ type: "assistant_text", id, text: t }) as Part;

describe("projects_list", () => {
  it("lists every project by name and path; only a project with access shows worktrees and session counts", async () => {
    const { call } = setup({ sessions: [item("a", FULL, { state: "running" }), item("b", WT, { state: "needs_input" }), item("c", STATUS), item("d", NONE)] });
    const { projects } = await call("projects_list");
    expect(projects.map((p: { project: string }) => p.project)).toEqual(["full-app", "status-app", "none-app"]);
    expect(projects[0]).toEqual({ project: "full-app", path: FULL, access: true, worktrees: [{ name: "feature", path: WT, branch: "feature" }], sessions: { running: 1, needsInput: 1, idle: 0 } });
    expect(projects[1]).toEqual({ project: "status-app", path: STATUS, access: false });
    expect(projects[2]).toEqual({ project: "none-app", path: NONE, access: false });
  });
});

describe("sessions_list", () => {
  it("lists the sessions of projects with access only; Assistant and Aside sessions never", async () => {
    const { call } = setup({
      sessions: [item("a", FULL), item("b", STATUS, { state: "running" }), item("c", NONE), item("m", join(root, "assistant"), { assistant: true }), item("x", FULL)],
      links: { x: { ownerId: "a" } },
    });
    const { sessions } = await call("sessions_list");
    expect(sessions).toEqual([
      { sessionId: "a", title: "title a", project: "full-app", state: "idle", lastActivity: "2026-12-18T10:00:00.000Z", engine: "claude", model: "sonnet", live: true, watched: false },
    ]);
  });
  it("flags what needs a look: waiting for the user, error, stalled; filters by state and project", async () => {
    const old = Date.now() - 56 * 60_000;
    const perm = { type: "permission_request", id: "p1", requestId: "r1", tool: "Bash", input: { command: "ls" }, settled: false } as Part;
    const { call } = setup({
      sessions: [item("w", FULL, { state: "needs_input" }), item("e", FULL, { state: "error" }), item("s", FULL, { state: "running" }), item("r", FULL, { state: "running" })],
      live: { w: { state: "needs_input", parts: [perm] }, s: { state: "running", at: old }, r: { state: "running" } },
    });
    const all = (await call("sessions_list")).sessions as { sessionId: string; needsLook?: string; pending?: unknown }[];
    expect(Object.fromEntries(all.map((s) => [s.sessionId, s.needsLook]))).toEqual({ w: "waiting_for_user", e: "error", s: "stalled", r: undefined });
    expect((await call("sessions_list", { state: "running" })).sessions.map((s: { sessionId: string }) => s.sessionId)).toEqual(["s", "r"]);
    await expect(call("sessions_list", { project: "status-app" })).rejects.toThrow("call request_access");
    expect((await call("sessions_list", { limit: 2 })).truncated).toBe(true);
  });
});

describe("session_read", () => {
  const prompt = { type: "user_text", id: "u1", text: "fix the bug" } as Part;
  const parts = [prompt, text("a1", "x".repeat(5000)), { type: "tool_call", id: "t1", tool: "Bash", status: "done", input: { command: "ls" } } as Part, { type: "turn_result", id: "tr1", durationMs: 1, costUsd: 0.25, usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheCreationTokens: 0 }, isError: false } as Part];
  it("tail: timeline lines as worker_read formats them, a long reply cut with the call that reads the rest", async () => {
    const { call } = setup({ sessions: [item("a", FULL)], live: { a: { parts } } });
    const r = await call("session_read", { sessionId: "a" });
    expect(r.sessionId).toBe("a");
    expect(r.entries).toEqual(["prompt: fix the bug", expect.stringMatching(/^reply: x{4000}… \[1000 more characters\] read them: session_read {"sessionId":"a","part":"a1","offset":4000}$/), 'tool Bash (done): {"command":"ls"}', "turn ended"]);
    expect(await call("session_read", { sessionId: "a", part: "a1", offset: 4000 })).toMatchObject({ part: "a1", offset: 4000, total: 5000 });
  });
  it("summary: first prompt, last reply, turns and cost", async () => {
    const { call } = setup({ sessions: [item("a", FULL)], live: { a: { parts } } });
    expect(await call("session_read", { sessionId: "a", mode: "summary" })).toMatchObject({ title: "title a", state: "idle", firstPrompt: "fix the bug", turns: 1, costUsd: 0.25 });
  });
  it("a project without access asks for request_access; an Assistant session looks unknown", async () => {
    const { call } = setup({ sessions: [item("s", STATUS), item("n", NONE), item("m", join(root, "assistant"))], links: { m: { assistant: true } }, live: { s: {}, n: {}, m: {} } });
    await expect(call("session_read", { sessionId: "s" })).rejects.toThrow(/call request_access/);
    await expect(call("session_read", { sessionId: "n" })).rejects.toThrow("call request_access");
    await expect(call("session_read", { sessionId: "m" })).rejects.toThrow("unknown project or session");
    await expect(call("session_read", { sessionId: "nope" })).rejects.toThrow("unknown project or session");
  });
});

describe("access is asked about the Project folder, not a subfolder", () => {
  it("a session or path in a subfolder of a project without access is refused", async () => {
    const sub = join(STATUS, "packages", "web");
    const { call } = setup({ sessions: [item("s", sub)], live: { s: {} }, transcripts: [{ sessionId: "s", cwd: sub, summary: "x", lastModified: 1 }] });
    await expect(call("session_read", { sessionId: "s" })).rejects.toThrow(/request_access/);
    await expect(call("git_diff", { path: sub })).rejects.toThrow(/request_access/);
    expect((await call("sessions_list")).sessions).toEqual([]);
    expect((await call("transcripts_search", { query: "needle" })).hits).toEqual([]);
  });
});

describe("transcripts_search", () => {
  const line = (id: string, t: string) => `${JSON.stringify({ type: "user", uuid: `u-${id}`, message: { content: t } })}\n`;
  it("searches Full projects only", async () => {
    for (const id of ["f", "s", "n"]) writeFileSync(join(root, `${id}.jsonl`), line(id, `the needle is in ${id}`));
    const t = (id: string, cwd: string) => ({ sessionId: id, cwd, summary: `sum ${id}`, lastModified: 1 });
    const { call } = setup({ transcripts: [t("f", FULL), t("s", STATUS), t("n", NONE)] });
    const { hits } = await call("transcripts_search", { query: "needle" });
    expect(hits).toEqual([{ sessionId: "f", title: "sum f", snippet: "the needle is in f" }]);
    await expect(call("transcripts_search", { query: "needle", project: "status-app" })).rejects.toThrow(/request_access/);
  });
});

describe("git_status and git_diff", () => {
  const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.email=a@example.com", "-c", "user.name=a", ...a], { cwd, stdio: "pipe" });
  it("reports branch and changed files and the diff text of a Full project; Status is refused", async () => {
    git(FULL, "init", "-q", "-b", "main");
    writeFileSync(join(FULL, "a.txt"), "one\n");
    git(FULL, "add", ".");
    git(FULL, "commit", "-q", "-m", "init");
    writeFileSync(join(FULL, "a.txt"), "two\n");
    writeFileSync(join(FULL, "b.txt"), "new\n");
    const { call } = setup();
    expect(await call("git_status", { project: "full-app" })).toMatchObject({ branch: "main", ahead: 0, behind: 0, files: [{ path: "a.txt", status: "modified" }, { path: "b.txt", status: "untracked" }] });
    const d = await call("git_diff", { path: FULL, file: "a.txt" });
    expect(d.diff).toContain("-one");
    expect(d.diff).toContain("+two");
    expect((await call("git_diff", { project: "full-app", staged: true })).diff).toBe("");
    await expect(call("git_status", { project: "status-app" })).rejects.toThrow(/request_access/);
    await expect(call("git_diff", { project: "none-app" })).rejects.toThrow("call request_access");
    await expect(call("git_diff", { project: "full-app", file: "../x" })).rejects.toThrow();
  });

  it("leaves out the files of a nested project without access", { tags: ["regression"] }, async () => {
    const nested = join(FULL, "private-app");
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(nested, "tracked.txt"), "one\n");
    git(FULL, "add", ".");
    git(FULL, "commit", "-q", "-m", "nested");
    writeFileSync(join(nested, "tracked.txt"), "SECRET\n");
    writeFileSync(join(nested, "new.txt"), "SECRET\n");
    const { call } = setup({ projects: [FULL, nested] });
    expect(JSON.stringify(await call("git_status", { project: "full-app" }))).not.toContain("private-app");
    expect(JSON.stringify(await call("git_diff", { project: "full-app" }))).not.toContain("SECRET");
    expect((await call("git_diff", { project: "full-app", file: "private-app/tracked.txt" })).diff).toBe("");
    rmSync(nested, { recursive: true });
    git(FULL, "commit", "-q", "-am", "gone");
  });

  it.each([
    ["added with a parent folder in another letter case", (app: string) => join(app.replace("spelled", "SPELLED"), "secret")],
    ["replaced by a link", (app: string) => join(app, "secret")],
  ] as const)("leaves out the files of a nested project without access %s", { tags: ["regression"] }, async (name, stored) => {
    const app = dir(`spelled-${name.length}`);
    const link = name.startsWith("replaced");
    if (!link && !existsSync(app.replace("spelled", "SPELLED"))) return; // a case-sensitive volume
    dir(join(`spelled-${name.length}`, "secret"));
    git(app, "init", "-q", "-b", "main");
    for (const f of ["a.txt", "secret/a.txt"]) writeFileSync(join(app, f), "SECRET\n");
    git(app, "add", ".");
    git(app, "commit", "-q", "-m", "init");
    for (const f of ["a.txt", "secret/a.txt"]) writeFileSync(join(app, f), "changed\n");
    if (link) {
      rmSync(join(app, "secret"), { recursive: true });
      symlinkSync(NONE, join(app, "secret"));
    }
    const { call } = setup({ projects: [app, stored(app)], levels: { [app]: "full" }, real: (p) => realpathSync(p) });
    for (const args of [{ project: app }, { path: app }]) for (const tool of ["git_status", "git_diff"]) {
      const got = JSON.stringify(await call(tool, args));
      expect(got).toContain("a.txt");
      expect(got).not.toContain("secret");
    }
  });
});

describe("usage", () => {
  it("returns the plan usage and, for a session, its summed turn cost", async () => {
    const tr = (n: number) => ({ type: "turn_result", id: `t${n}`, durationMs: 1, costUsd: 0.5, usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 1, cacheCreationTokens: 2 }, isError: false }) as Part;
    const { call } = setup({ sessions: [item("a", FULL), item("s", STATUS)], live: { a: { parts: [tr(1), tr(2)] }, s: {} } });
    expect(await call("usage")).toEqual({ plan: { plan: "max", windows: [], status: "allowed" } });
    expect(await call("usage", { sessionId: "a" })).toMatchObject({ session: { turns: 2, costUsd: 1, inputTokens: 20, outputTokens: 10, cacheReadTokens: 2, cacheCreationTokens: 4 } });
    await expect(call("usage", { sessionId: "s" })).rejects.toThrow(/request_access/);
  });
});
