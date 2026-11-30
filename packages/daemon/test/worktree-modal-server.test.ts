// @module-tag user-visible
// Create worktree modal over the wire (GH-447): worktree.create per Branch source, worktree.branches, Jira settings, token and search.
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type ServerMessage } from "@claude-ui/protocol";
import { createSecrets } from "../src/secrets.ts";
import { createSettings } from "../src/settings.ts";
import { createProjects } from "../src/projects.ts";
import { createDaemon } from "../src/server.ts";
import { fakeQuery } from "./fake-query.ts";
import { fakeJira, type FakeJira } from "./fake-jira.ts";
// Windows, full suite: this file's git-heavy tests (worktree creates and removes: up to 23 s alone) take 3-4x that with every core busy (60-106 s seen); the global 60 s is not enough, 180 s is.
if (process.platform === "win32") vi.setConfig({ testTimeout: 180_000 });

const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const JIRA_TOKEN = "jira-PAT-do-not-leak-0123456789";
const webRoot = mkdtempSync(join(tmpdir(), "web-"));

function client(p: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${p}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${p}` });
  const inbox: ServerMessage[] = [];
  const raw: string[] = [];
  ws.on("message", (d) => (raw.push(String(d)), inbox.push(JSON.parse(String(d)))));
  const waitFor = (pred: (m: ServerMessage) => boolean) =>
    new Promise<ServerMessage>((resolve) => {
      const t = setInterval(() => {
        const m = inbox.find(pred);
        if (m) clearInterval(t), resolve(m);
      }, 5);
    });
  const request = async (msg: object) => {
    const reqId = Math.random().toString(36);
    ws.send(JSON.stringify({ ...msg, reqId }));
    return (await waitFor((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId)) as { type: string; code?: string; message?: string; result?: any };
  };
  return new Promise<{ request: typeof request; waitFor: typeof waitFor; raw: string[] }>((resolve, reject) => {
    ws.once("error", reject);
    ws.once("open", () => resolve({ request, waitFor, raw }));
  });
}

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
/** root/o.git (bare, branches main and feat/remote), root/repo cloned from it. */
function repoWithOrigin() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wtm-")));
  git(root, "init", "-q", "--bare", "-b", "main", "o.git");
  git(root, "clone", "-q", "o.git", "seed");
  const seed = join(root, "seed");
  git(seed, "checkout", "-q", "-b", "main");
  git(seed, "commit", "-q", "--allow-empty", "-m", "one");
  git(seed, "commit", "-q", "--allow-empty", "-m", "two");
  git(seed, "push", "-q", "origin", "main");
  git(seed, "checkout", "-q", "-b", "feat/remote");
  git(seed, "commit", "-q", "--allow-empty", "-m", "r");
  git(seed, "push", "-q", "origin", "feat/remote");
  git(root, "clone", "-q", "o.git", "repo");
  return { root, repo: join(root, "repo") };
}

let closers: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
});
async function daemon(o: { root: string; repo?: string; secretsFile?: string; settingsFile?: string; jiraFetch?: typeof fetch }) {
  const projects = createProjects();
  if (o.repo) projects.open(o.repo);
  const d = createDaemon({
    webRoot,
    token,
    roots: [o.root],
    query: fakeQuery as never,
    projects,
    appSettings: createSettings({ file: o.settingsFile }),
    secrets: createSecrets({ file: o.secretsFile }),
    ...(o.jiraFetch && { jiraFetch: o.jiraFetch }),
    history: { listSessions: (async () => []) as never, getSessionInfo: (async () => undefined) as never, getSessionMessages: (async () => []) as never },
  });
  await new Promise<void>((r) => d.listen(0, "127.0.0.1", r));
  closers.push(() => d.close());
  last = d;
  return (d.address() as AddressInfo).port;
}
let last: ReturnType<typeof createDaemon> | undefined;
/** An attached Hub's virtual connection (sides.ts runSide) to the last daemon: the way another computer's Hub syncs its settings here. */
function hubConnection() {
  const sent: { type: string; reqId?: string; code?: string; result?: any }[] = [];
  const ws = Object.assign(new EventEmitter(), { OPEN: 1, readyState: 1, bufferedAmount: 0, send: (x: string) => void sent.push(JSON.parse(x)), close() {}, ping() {}, terminate() {} });
  last!.accept(ws as never);
  return async (msg: object) => {
    const reqId = Math.random().toString(36);
    ws.emit("message", Buffer.from(JSON.stringify({ ...msg, reqId })));
    return vi.waitFor(() => sent.find((m) => m.reqId === reqId && (m.type === "reply" || m.type === "error")) ?? Promise.reject(new Error("no reply")), { timeout: 5000 });
  };
}

describe("worktree.create per Branch source", () => {
  it("Name: branch fix-login-u in folder fix-login-u; feat/x in folder feat-x; both marked", async () => {
    const { root, repo } = repoWithOrigin();
    const c = await client(await daemon({ root, repo }));
    expect(await c.request({ type: "worktree.create", cwd: repo, branch: "fix-login-u" })).toMatchObject({ result: { path: join(repo, ".claude", "worktrees", "fix-login-u"), branch: "fix-login-u" } });
    expect(await c.request({ type: "worktree.create", cwd: repo, branch: "feat/x" })).toMatchObject({ result: { path: join(repo, ".claude", "worktrees", "feat-x"), branch: "feat/x" } });
    expect(git(repo, "config", "--get", "branch.feat/x.claudeUiCreated")).toBe("true");
    expect(await c.request({ type: "worktree.create", cwd: repo, branch: "feat/x" })).toMatchObject({ code: "exists" });
    expect(await c.request({ type: "worktree.create", cwd: repo, branch: "-x" })).toMatchObject({ code: "bad_name" });
    expect(await c.request({ type: "worktree.create", cwd: repo, branch: 5 })).toMatchObject({ code: "bad_name" });
  });

  it("Base picker: the start point is the chosen ref", async () => {
    const { root, repo } = repoWithOrigin();
    const c = await client(await daemon({ root, repo }));
    const r = await c.request({ type: "worktree.create", cwd: repo, branch: "on-remote", base: "refs/remotes/origin/feat/remote" });
    expect(git(r.result.path, "rev-parse", "HEAD")).toBe(git(repo, "rev-parse", "origin/feat/remote"));
    const d = await c.request({ type: "worktree.create", cwd: repo, branch: "on-main-1", base: "refs/remotes/origin/main~1" });
    expect(git(d.result.path, "rev-parse", "HEAD")).toBe(git(repo, "rev-parse", "origin/main~1"));
  });

  it("Branch: a remote-only branch checks out as a local tracking branch, a branch checked out elsewhere is refused; delete keeps the branch", async () => {
    const { root, repo } = repoWithOrigin();
    const c = await client(await daemon({ root, repo }));
    const r = await c.request({ type: "worktree.create", cwd: repo, checkout: "refs/remotes/origin/feat/remote" });
    expect(r.result).toEqual({ path: join(repo, ".claude", "worktrees", "feat-remote"), branch: "feat/remote" });
    expect(git(repo, "rev-parse", "--abbrev-ref", "feat/remote@{upstream}")).toBe("origin/feat/remote");
    expect(await c.request({ type: "worktree.create", cwd: repo, checkout: "refs/heads/main" })).toMatchObject({ code: "exists" });
    expect(await c.request({ type: "worktree.remove", cwd: repo, path: r.result.path })).toMatchObject({ type: "reply" });
    expect(git(repo, "rev-parse", "--verify", "refs/heads/feat/remote")).not.toBe("");
  });

  it("deleting a worktree deletes its Created branch after the status listed its commits", async () => {
    const { root, repo } = repoWithOrigin();
    const c = await client(await daemon({ root, repo }));
    const r = await c.request({ type: "worktree.create", cwd: repo, branch: "work/1" });
    git(r.result.path, "commit", "-q", "--allow-empty", "-m", "mine");
    expect(await c.request({ type: "worktree.status", cwd: repo, path: r.result.path })).toMatchObject({ result: { commits: 1, branch: "work/1" } });
    await c.request({ type: "worktree.remove", cwd: repo, path: r.result.path });
    expect(() => git(repo, "rev-parse", "--verify", "refs/heads/work/1")).toThrow();
  });

  it("worktree.branches: local and remote rows, the worktree a branch is in, the default base; fetch and offline", async () => {
    const { root, repo } = repoWithOrigin();
    const c = await client(await daemon({ root, repo }));
    const r = await c.request({ type: "worktree.branches", cwd: repo });
    const by = Object.fromEntries((r.result.branches as { name: string }[]).map((b) => [b.name, b]));
    expect(by["main"]).toMatchObject({ local: true, worktree: repo });
    expect(by["feat/remote"]).toMatchObject({ local: false, remote: "refs/remotes/origin/feat/remote" });
    expect(r.result.defaultBase).toBe("origin/main");
    expect(await c.request({ type: "worktree.branches", cwd: repo, fetch: true })).toMatchObject({ result: { fetched: true } });
    git(repo, "remote", "set-url", "origin", join(root, "gone.git"));
    const off = await c.request({ type: "worktree.branches", cwd: repo, fetch: true });
    expect(off.result.fetchError).toBeTruthy();
    expect(off.result.branches.length).toBeGreaterThan(1);
    expect(await c.request({ type: "worktree.branches", cwd: tmpdir() })).toMatchObject({ code: "cwd_not_allowed" });
  });
});

describe("Jira over the wire", () => {
  let fake: FakeJira | undefined;
  afterEach(async () => {
    await fake?.close();
    fake = undefined;
  });

  it("settings jira fields, write-only token in secrets.json (0600), Test connection and search; the token is in no reply, broadcast or log", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "wtj-")));
    mkdirSync(join(root, "cfg"));
    const secretsFile = join(root, "cfg", "secrets.json");
    const logs: string[] = [];
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" "))));
    closers.push(() => spies.forEach((s) => s.mockRestore()));
    fake = await fakeJira({ auth: `Bearer ${JIRA_TOKEN}`, user: "Dana Center", issues: [{ key: "PRJ-7", type: "Bug", summary: "Crash on save", status: "Open", mine: true }] });
    const port = await daemon({ root, secretsFile, settingsFile: join(root, "cfg", "settings.json") });
    const c = await client(port);
    const other = await client(port);
    expect(await c.request({ type: "jira.search" })).toMatchObject({ code: "jira_not_configured" });
    expect(await c.request({ type: "settings.get" })).toMatchObject({ result: { settings: { jira: { url: "", email: "", template: "{type}/{key}-{summary}" } }, jiraToken: false } });
    expect(await c.request({ type: "settings.set", patch: { jira: { url: "ftp://x" } } })).toMatchObject({ code: "bad_settings" });
    expect(await c.request({ type: "settings.set", patch: { jira: { url: "https://u:p@jira.example.com" } } })).toMatchObject({ code: "bad_settings" });
    expect(await c.request({ type: "settings.set", patch: { jira: { url: fake.url } } })).toMatchObject({ result: { settings: { jira: { url: fake.url } } } });
    expect(await c.request({ type: "jira.test" })).toMatchObject({ code: "jira_not_configured" });
    expect(await c.request({ type: "jira.token", token: "has space" })).toMatchObject({ code: "bad_settings" });
    expect(await c.request({ type: "jira.token", token: JIRA_TOKEN })).toMatchObject({ result: { jiraToken: true } });
    await other.waitFor((m) => m.type === "settings_changed" && m.jiraToken === true);
    if (process.platform !== "win32") expect(statSync(secretsFile).mode & 0o777).toBe(0o600);
    expect(readFileSync(secretsFile, "utf8")).toContain(JIRA_TOKEN);
    expect(readFileSync(join(root, "cfg", "settings.json"), "utf8")).not.toContain(JIRA_TOKEN);
    expect(await c.request({ type: "jira.test" })).toMatchObject({ result: { user: "Dana Center" } });
    expect(await c.request({ type: "jira.search" })).toMatchObject({ result: { tickets: [{ key: "PRJ-7", type: "Bug", summary: "Crash on save", status: "Open" }] } });
    expect(await c.request({ type: "jira.search", text: `${fake.url}/browse/PRJ-7` })).toMatchObject({ result: { tickets: [{ key: "PRJ-7" }] } });
    expect(await c.request({ type: "settings.get" })).toMatchObject({ result: { jiraToken: true } });
    // Wrong token: the error names the problem, not the token.
    expect(await c.request({ type: "jira.token", token: "wrong-one" })).toMatchObject({ result: { jiraToken: true } });
    expect(await c.request({ type: "jira.search" })).toMatchObject({ code: "jira_auth" });
    expect(await c.request({ type: "jira.token", token: null })).toMatchObject({ result: { jiraToken: false } });
    expect(readFileSync(secretsFile, "utf8")).not.toContain("wrong-one");
    for (const text of [...c.raw, ...other.raw, ...logs]) {
      expect(text).not.toContain(JIRA_TOKEN);
      expect(text).not.toContain("wrong-one");
    }
  });

  it("a new Jira origin clears the token, a path change keeps it, an http address is refused (GH-451)", { tags: ["regression"] }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "wtj-")));
    mkdirSync(join(root, "cfg"));
    const secretsFile = join(root, "cfg", "secrets.json");
    const logs: string[] = [];
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" "))));
    closers.push(() => spies.forEach((s) => s.mockRestore()));
    fake = await fakeJira({ auth: `Bearer ${JIRA_TOKEN}`, user: "Dana Center", issues: [] });
    const port = await daemon({ root, secretsFile, settingsFile: join(root, "cfg", "settings.json") });
    const c = await client(port);
    const other = await client(port);
    const setUrl = (url: string) => c.request({ type: "settings.set", patch: { jira: { url } } });
    // Token before any URL: kept when the first URL is set.
    expect(await c.request({ type: "jira.token", token: JIRA_TOKEN })).toMatchObject({ result: { jiraToken: true } });
    expect(await setUrl(fake.url)).toMatchObject({ result: { jiraToken: true } });
    // A non-local http address is refused and changes nothing.
    expect(await setUrl("http://jira.example.com")).toMatchObject({ code: "bad_settings", message: expect.stringContaining("https") });
    expect(await c.request({ type: "settings.get" })).toMatchObject({ result: { settings: { jira: { url: fake.url } }, jiraToken: true } });
    // Same origin, other path: kept.
    expect(await setUrl(`${fake.url}/jira`)).toMatchObject({ result: { jiraToken: true } });
    // Other origin: cleared, in the reply, the broadcast and the file.
    expect(await setUrl("https://jira.example.com")).toMatchObject({ result: { jiraToken: false } });
    await other.waitFor((m) => m.type === "settings_changed" && m.jiraToken === false);
    expect(readFileSync(secretsFile, "utf8")).not.toContain(JIRA_TOKEN);
    expect(await c.request({ type: "jira.test" })).toMatchObject({ code: "jira_not_configured" });
    // Same hostname, other port: another origin.
    expect(await setUrl(fake.url)).toMatchObject({ result: { jiraToken: false } });
    await c.request({ type: "jira.token", token: JIRA_TOKEN });
    expect(await setUrl(`http://127.0.0.1:${Number(new URL(fake.url).port) + 1}`)).toMatchObject({ result: { jiraToken: false } });
    // No URL: cleared too, so URL A -> "" -> URL B never sends A's token to B.
    expect(await setUrl(fake.url)).toMatchObject({ result: { jiraToken: false } });
    await c.request({ type: "jira.token", token: JIRA_TOKEN });
    expect(await setUrl("")).toMatchObject({ result: { jiraToken: false } });
    expect(fake.requests).toEqual([]);
    for (const text of [...c.raw, ...other.raw, ...logs]) expect(text).not.toContain(JIRA_TOKEN);
  });

  it("Jira per Project: a Project's URL and token, one token per origin shared by Projects, unused tokens dropped, no token in any frame, log or settings file (GH-894)", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "wtj-")));
    mkdirSync(join(root, "cfg"));
    const secretsFile = join(root, "cfg", "secrets.json");
    const settingsFile = join(root, "cfg", "settings.json");
    const logs: string[] = [];
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" "))));
    closers.push(() => spies.forEach((s) => s.mockRestore()));
    const PROJECT_TOKEN = "jira-PAT-project-do-not-leak-987654";
    const global = await fakeJira({ auth: `Bearer ${JIRA_TOKEN}`, user: "Global User", issues: [{ key: "GLB-1", type: "Bug", summary: "Global ticket", status: "Open", mine: true }] });
    const site = await fakeJira({ auth: `Bearer ${PROJECT_TOKEN}`, user: "Project User", issues: [{ key: "PRJ-5", type: "Task", summary: "Project ticket", status: "Open", mine: true }] });
    closers.push(() => Promise.all([global.close(), site.close()]));
    const c = await client(await daemon({ root, secretsFile, settingsFile }));
    const a = { side: "local", cwd: "/work/a" };
    const b = { side: "ssh:box", cwd: "/work/b" };
    const noUrl = { side: "local", cwd: "/work/none" };
    await c.request({ type: "settings.set", patch: { jira: { url: global.url } } });
    await c.request({ type: "jira.token", token: JIRA_TOKEN });
    const set = (overrides: object) => c.request({ type: "settings.set", patch: { projects: { overrides } } as never });
    expect(await set({ local: { "/work/a": { jira: { url: site.url, jql: "project = PRJ" } } }, "ssh:box": { "/work/b": { jira: { url: site.url } } } })).toMatchObject({ result: { jiraTokens: [new URL(global.url).origin] } });
    // The Project has no token yet: never the global one.
    expect(await c.request({ type: "jira.search", project: a })).toMatchObject({ code: "jira_not_configured" });
    expect(site.requests).toEqual([]);
    // Saving for the Project stores the token of its origin; the global one stays.
    expect(await c.request({ type: "jira.token", token: PROJECT_TOKEN, project: a })).toMatchObject({ result: { jiraToken: true, jiraTokens: expect.arrayContaining([new URL(global.url).origin, new URL(site.url).origin]) } });
    expect(await c.request({ type: "jira.test", project: a })).toMatchObject({ result: { user: "Project User" } });
    expect(await c.request({ type: "jira.search", project: a })).toMatchObject({ result: { tickets: [{ key: "PRJ-5" }] } });
    // The Project of another Side with the same URL shares the token; a Project without its own URL and no project use the global connection.
    expect(await c.request({ type: "jira.search", project: b })).toMatchObject({ result: { tickets: [{ key: "PRJ-5" }] } });
    expect(await c.request({ type: "jira.search", project: noUrl })).toMatchObject({ result: { tickets: [{ key: "GLB-1" }] } });
    expect(await c.request({ type: "jira.search" })).toMatchObject({ result: { tickets: [{ key: "GLB-1" }] } });
    expect(site.requests.every((r) => r.auth === `Bearer ${PROJECT_TOKEN}`)).toBe(true);
    expect(global.requests.every((r) => r.auth === `Bearer ${JIRA_TOKEN}`)).toBe(true);
    // The old format keeps the global token for an older daemon sharing the file.
    expect(JSON.parse(readFileSync(secretsFile, "utf8"))).toMatchObject({ jiraToken: JIRA_TOKEN, jiraOrigin: new URL(global.url).origin, jiraTokens: { [new URL(site.url).origin]: PROJECT_TOKEN } });
    // Clearing the token of a Project clears it for every Project of that origin.
    expect(await c.request({ type: "jira.token", token: null, project: b })).toMatchObject({ result: { jiraToken: true } });
    expect(await c.request({ type: "jira.search", project: a })).toMatchObject({ code: "jira_not_configured" });
    await c.request({ type: "jira.token", token: PROJECT_TOKEN, project: a });
    // One Project stops using the URL: the token stays for the other; the last one: the token is dropped.
    await set({ "ssh:box": { "/work/b": { jira: { url: site.url } } } });
    expect(readFileSync(secretsFile, "utf8")).toContain(PROJECT_TOKEN);
    expect(await set({})).toMatchObject({ result: { jiraTokens: [new URL(global.url).origin] } });
    expect(readFileSync(secretsFile, "utf8")).not.toContain(PROJECT_TOKEN);
    expect(readFileSync(secretsFile, "utf8")).toContain(JIRA_TOKEN);
    // A malformed project is refused.
    for (const project of [{ side: "local" }, { side: 1, cwd: "/x" }, "x", null, { side: "", cwd: "/x" }]) {
      expect(await c.request({ type: "jira.search", project } as never)).toMatchObject({ code: "bad_request" });
      expect(await c.request({ type: "jira.token", token: "t", project } as never)).toMatchObject({ code: "bad_settings" });
    }
    expect(readFileSync(settingsFile, "utf8")).not.toMatch(new RegExp(`${JIRA_TOKEN}|${PROJECT_TOKEN}`));
    for (const text of [...c.raw, ...logs]) {
      expect(text).not.toContain(JIRA_TOKEN);
      expect(text).not.toContain(PROJECT_TOKEN);
    }
  });

  it("a Hub's settings sync never drops or binds this machine's Jira tokens; its own settings change does (GH-915)", { tags: ["regression"] }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "wtj-")));
    mkdirSync(join(root, "cfg"));
    const secretsFile = join(root, "cfg", "secrets.json");
    const OWN = "https://own.example.com";
    const PROJECT_TOKEN = "jira-PAT-project-do-not-leak-987654";
    const c = await client(await daemon({ root, secretsFile, settingsFile: join(root, "cfg", "settings.json") }));
    const hub = hubConnection();
    // This machine, used as its own Hub: no global URL, a token typed without URL, and a Project of its own site with a token.
    await c.request({ type: "settings.set", patch: { projects: { overrides: { local: { "/work/a": { jira: { url: OWN } } } } } } });
    await c.request({ type: "jira.token", token: PROJECT_TOKEN, project: { side: "local", cwd: "/work/a" } });
    await c.request({ type: "jira.token", token: JIRA_TOKEN });
    // Another computer's Hub syncs its settings (global URL of its own, this Side's Project entries of its own: none).
    expect(await hub({ type: "settings.set", patch: { jira: { url: "https://acme.atlassian.net" }, projects: { overrides: {} } } })).toMatchObject({ type: "reply" });
    expect(JSON.parse(readFileSync(secretsFile, "utf8")).jiraTokens).toEqual({ [OWN]: PROJECT_TOKEN, "": JIRA_TOKEN });
    // A later own change keeps the token of a URL the sync replaced; the token typed without URL goes, as the global URL is set now (never bound to the Hub's site).
    await c.request({ type: "settings.set", patch: { labels: { projects: {}, sides: {} } } });
    expect(JSON.parse(readFileSync(secretsFile, "utf8")).jiraTokens).toEqual({ [OWN]: PROJECT_TOKEN });
  });

  it("a token for a Project without its own Jira URL is refused and the global token stays (GH-915)", { tags: ["regression"] }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "wtj-")));
    mkdirSync(join(root, "cfg"));
    const secretsFile = join(root, "cfg", "secrets.json");
    const c = await client(await daemon({ root, secretsFile, settingsFile: join(root, "cfg", "settings.json") }));
    await c.request({ type: "settings.set", patch: { jira: { url: "https://acme.atlassian.net" }, projects: { overrides: { local: { "/work/a": { jira: { jql: "project = A" } } } } } } });
    await c.request({ type: "jira.token", token: JIRA_TOKEN });
    for (const token of ["other-token-1234", null]) {
      expect(await c.request({ type: "jira.token", token, project: { side: "local", cwd: "/work/a" } })).toMatchObject({ code: "bad_settings", message: expect.stringContaining("own Jira URL") });
      expect(await c.request({ type: "jira.token", token, project: { side: "local", cwd: "/work/none" } })).toMatchObject({ code: "bad_settings" });
    }
    expect(JSON.parse(readFileSync(secretsFile, "utf8"))).toMatchObject({ jiraToken: JIRA_TOKEN, jiraTokens: { "https://acme.atlassian.net": JIRA_TOKEN } });
  });

  it("a stored non-local http Jira URL stays, is never sent the token and says why (GH-451)", { tags: ["regression"] }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "wtj-")));
    mkdirSync(join(root, "cfg"));
    const settingsFile = join(root, "cfg", "settings.json");
    writeFileSync(settingsFile, JSON.stringify({ jira: { url: "http://jira.example.com" } }));
    const jiraFetch = vi.fn(async () => new Response("{}"));
    const c = await client(await daemon({ root, secretsFile: join(root, "cfg", "secrets.json"), settingsFile, jiraFetch: jiraFetch as never }));
    expect(await c.request({ type: "jira.token", token: JIRA_TOKEN })).toMatchObject({ result: { jiraToken: true, settings: { jira: { url: "http://jira.example.com" } } } });
    for (const req of [{ type: "jira.test" }, { type: "jira.search" }] as const) expect(await c.request(req)).toMatchObject({ code: "jira_not_configured", message: expect.stringContaining("https") });
    expect(jiraFetch).not.toHaveBeenCalled();
  });
  it("a hand edit of settings.json to another host never sends the token (GH-487)", { tags: ["regression"] }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "wtj-")));
    mkdirSync(join(root, "cfg"));
    const settingsFile = join(root, "cfg", "settings.json");
    const logs: string[] = [];
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" "))));
    closers.push(() => spies.forEach((s) => s.mockRestore()));
    fake = await fakeJira({ auth: `Bearer ${JIRA_TOKEN}`, user: "Dana Center", issues: [] });
    const fakeB = await fakeJira({ auth: `Bearer ${JIRA_TOKEN}`, user: "Dana Center", issues: [] });
    closers.push(() => fakeB.close());
    const c = await client(await daemon({ root, secretsFile: join(root, "cfg", "secrets.json"), settingsFile }));
    const setUrl = (url: string) => c.request({ type: "settings.set", patch: { jira: { url } } });
    await setUrl(fake.url);
    await c.request({ type: "jira.token", token: JIRA_TOKEN });
    expect(await c.request({ type: "jira.test" })).toMatchObject({ result: { user: "Dana Center" } });
    writeFileSync(settingsFile, JSON.stringify({ jira: { url: fakeB.url } }));
    for (const req of [{ type: "jira.test" }, { type: "jira.search" }] as const) expect(await c.request(req)).toMatchObject({ code: "jira_not_configured" });
    expect(await c.request({ type: "settings.get" })).toMatchObject({ result: { jiraToken: false } });
    expect(fakeB.requests).toEqual([]);
    // Part 2: a token saved without URL, then a hand edit: never bound by the edit.
    await c.request({ type: "jira.token", token: null });
    await setUrl("");
    await c.request({ type: "jira.token", token: JIRA_TOKEN });
    writeFileSync(settingsFile, JSON.stringify({ jira: { url: fakeB.url } }));
    expect(await c.request({ type: "jira.test" })).toMatchObject({ code: "jira_not_configured" });
    expect(await c.request({ type: "settings.set", patch: { notifications: { desktop: false } } })).toMatchObject({ result: { jiraToken: false } });
    // A later save of a URL of the hand-edited host does not bind it either (GH-915).
    expect(await setUrl(`${fakeB.url}/jira`)).toMatchObject({ result: { jiraToken: false } });
    expect(await c.request({ type: "jira.test" })).toMatchObject({ code: "jira_not_configured" });
    // Part 3: a token saved without URL, a hand edit, then at once a save of that host's URL: the edited URL was no empty one, so no bind (GH-915).
    await setUrl("");
    await c.request({ type: "jira.token", token: JIRA_TOKEN });
    writeFileSync(settingsFile, JSON.stringify({ jira: { url: fakeB.url } }));
    expect(await setUrl(`${fakeB.url}/jira`)).toMatchObject({ result: { jiraToken: false } });
    expect(await c.request({ type: "jira.test" })).toMatchObject({ code: "jira_not_configured" });
    expect(fakeB.requests).toEqual([]);
    for (const text of [...c.raw, ...logs]) expect(text).not.toContain(JIRA_TOKEN);
  });

  it("a crash between the URL write and the token clear leaves a token that is never sent (GH-487)", { tags: ["regression"] }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "wtj-")));
    mkdirSync(join(root, "cfg"));
    fake = await fakeJira({ auth: `Bearer ${JIRA_TOKEN}`, issues: [] });
    const fakeB = await fakeJira({ auth: `Bearer ${JIRA_TOKEN}`, issues: [] });
    closers.push(() => fakeB.close());
    writeFileSync(join(root, "cfg", "settings.json"), JSON.stringify({ jira: { url: fakeB.url } }));
    writeFileSync(join(root, "cfg", "secrets.json"), JSON.stringify({ jiraToken: JIRA_TOKEN, jiraOrigin: new URL(fake.url).origin }));
    const c = await client(await daemon({ root, secretsFile: join(root, "cfg", "secrets.json"), settingsFile: join(root, "cfg", "settings.json") }));
    expect(await c.request({ type: "settings.get" })).toMatchObject({ result: { jiraToken: false } });
    expect(await c.request({ type: "jira.test" })).toMatchObject({ code: "jira_not_configured" });
    expect(fakeB.requests).toEqual([]);
  });

  it("an old-format secrets.json token is not sent, is reported as reset and must be entered again (GH-487)", { tags: ["regression"] }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "wtj-")));
    mkdirSync(join(root, "cfg"));
    const secretsFile = join(root, "cfg", "secrets.json");
    fake = await fakeJira({ auth: `Bearer ${JIRA_TOKEN}`, user: "Dana Center", issues: [] });
    writeFileSync(join(root, "cfg", "settings.json"), JSON.stringify({ jira: { url: fake.url } }));
    writeFileSync(secretsFile, JSON.stringify({ jiraToken: JIRA_TOKEN }));
    const c = await client(await daemon({ root, secretsFile, settingsFile: join(root, "cfg", "settings.json") }));
    expect(await c.request({ type: "settings.get" })).toMatchObject({ result: { jiraToken: false, jiraTokenReset: true } });
    expect(await c.request({ type: "jira.test" })).toMatchObject({ code: "jira_not_configured" });
    expect(fake.requests).toEqual([]);
    // An unrelated settings change keeps the flag.
    expect(await c.request({ type: "settings.set", patch: { notifications: { desktop: false } } })).toMatchObject({ result: { jiraTokenReset: true } });
    // The old token is gone from the disk; emptying the URL ends the notice, a later URL does not bring it back.
    expect(readFileSync(secretsFile, "utf8")).not.toContain(JIRA_TOKEN);
    expect(await c.request({ type: "settings.set", patch: { jira: { url: "" } } })).toMatchObject({ result: { jiraToken: false } });
    expect((await c.request({ type: "settings.get" })).result.jiraTokenReset).toBeUndefined();
    await c.request({ type: "settings.set", patch: { jira: { url: fake.url } } });
    const saved = await c.request({ type: "jira.token", token: JIRA_TOKEN });
    expect(saved.result.jiraToken).toBe(true);
    expect(saved.result.jiraTokenReset).toBeUndefined();
    expect(await c.request({ type: "jira.test" })).toMatchObject({ result: { user: "Dana Center" } });
    expect(JSON.parse(readFileSync(secretsFile, "utf8"))).toEqual({ jiraToken: JIRA_TOKEN, jiraOrigin: new URL(fake.url).origin, jiraTokens: { [new URL(fake.url).origin]: JIRA_TOKEN } });
  });
});
