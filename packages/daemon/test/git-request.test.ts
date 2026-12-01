// @module-tag user-visible
import { describe, expect, it, vi } from "vitest";
import { WorktreeError, markWorktreeStale } from "../src/git.ts";
import { GitRequestError, gitRequest, read, write, type GitRequestContext } from "../src/git-request.ts";
import { dropShares, shareRead } from "../src/git-share.ts";

const context = () => {
  const marked: string[] = [];
  const ctx: GitRequestContext = { allowed: (p) => (typeof p === "string" ? p : undefined), inside: () => true, topOf: async (cwd) => cwd, markStale: (cwd) => void marked.push(cwd) };
  return { ctx, marked };
};

describe("gitRequest error map", () => {
  it.each([
    ["WorktreeError keeps code and size", new WorktreeError("too_large", "file too large", 99), { code: "too_large", message: "file too large", size: 99 }],
    ["GitRequestError keeps code and size", new GitRequestError("binary", "binary file: a.png", 12), { code: "binary", message: "binary file: a.png", size: 12 }],
    ["other errors become git_failed", new Error("boom"), { code: "git_failed", message: "boom", size: undefined }],
  ])("%s", async (_name, error, expected) => {
    const { ctx } = context();
    expect(await gitRequest(ctx, { cwd: "/r" }, read(async () => { throw error; }))).toEqual({ error: expected });
  });
});

describe("gitRequest stale marking", () => {
  it.each([
    ["write succeeded", write, undefined, true],
    ["write failed: git_failed", write, new WorktreeError("git_failed", "hook"), true],
    ["write failed: stale", write, new WorktreeError("stale", "moved"), true],
    ["write failed: bad_request", write, new GitRequestError("bad_request", "bad"), false],
    ["read succeeded", read, undefined, false],
    ["read failed: git_failed", read, new WorktreeError("git_failed", "x"), false],
  ])("%s", async (_name, op, error, marks) => {
    const { ctx, marked } = context();
    await gitRequest(ctx, { cwd: "/r" }, op(async () => { if (error) throw error; return {}; }));
    expect(marked).toEqual(marks ? ["/r"] : []);
  });
});

describe("gitRequest refusals", () => {
  it.each([
    ["outside the roots", { cwd: undefined }, "cwd_not_allowed"],
    ["not a repository top", { cwd: "/r", exact: true }, "not_git"],
  ])("%s: run is not called and nothing is marked stale", async (_name, msg, code) => {
    const { ctx, marked } = context();
    ctx.allowed = (p) => (p === undefined ? undefined : String(p));
    ctx.topOf = async () => "/other";
    let ran = false;
    const out = await gitRequest(ctx, msg, write(async () => { ran = true; return {}; }));
    expect(out).toMatchObject({ error: { code } });
    expect([ran, marked]).toEqual([false, []]);
  });
});

describe("gitRequest shared reads", () => {
  const gate = () => {
    let open: () => void = () => {};
    const wait = new Promise<void>((r) => (open = r));
    return { wait, open };
  };
  it("reads with one type, folder and share key run once; another key, type or folder runs again", async () => {
    const { ctx } = context();
    const g = gate();
    let runs = 0;
    const op = (share: string) => read(async () => { const n = ++runs; await g.wait; return { n }; }, share);
    const all = [
      gitRequest(ctx, { type: "git.diff", cwd: "/r" }, op("a")),
      gitRequest(ctx, { type: "git.diff", cwd: "/r", exact: true }, op("a")),
      gitRequest(ctx, { type: "git.diff", cwd: "/r" }, op("b")),
      gitRequest(ctx, { type: "git.log", cwd: "/r" }, op("a")),
      gitRequest(ctx, { type: "git.diff", cwd: "/other" }, op("a")),
    ];
    await vi.waitFor(() => expect(runs).toBe(4));
    g.open();
    const out = await Promise.all(all);
    expect(out[0]).toEqual(out[1]);
    expect(runs).toBe(4);
    expect(await gitRequest(ctx, { type: "git.diff", cwd: "/r" }, op("a"))).toEqual({ result: { n: 5 } });
  });
  it("a write drops the running read: a read after it starts a new one, the earlier waiters keep their result", async () => {
    const { ctx } = context();
    const g = gate();
    let runs = 0;
    const slow = read(async () => { const n = ++runs; await g.wait; return { n }; }, "a");
    const first = gitRequest(ctx, { type: "git.status", cwd: "/r" }, slow);
    await vi.waitFor(() => expect(runs).toBe(1));
    await gitRequest(ctx, { type: "git.fetch", cwd: "/r" }, write(async () => ({})));
    const second = gitRequest(ctx, { type: "git.status", cwd: "/r" }, slow);
    await vi.waitFor(() => expect(runs).toBe(2));
    g.open();
    expect(await first).toEqual({ result: { n: 1 } });
    expect(await second).toEqual({ result: { n: 2 } });
  });
  it("dropShares(match) drops only the reads whose repository top matches", async () => {
    const g = gate();
    let runs = 0;
    const run = () => { runs++; return g.wait; };
    void shareRead("k1", "/a", run);
    void shareRead("k2", "/b", run);
    dropShares((top) => top === "/a");
    void shareRead("k1", "/a", run);
    void shareRead("k2", "/b", run);
    expect(runs).toBe(3);
    g.open();
    await g.wait;
  });
  it("fresh never joins the running read, and later requests join the fresh one", async () => {
    const { ctx } = context();
    let disk = "old";
    const open: (() => void)[] = [];
    const op = () => read(async () => { const seen = disk; await new Promise<void>((r) => open.push(r)); return { seen }; }, "k");
    const first = gitRequest(ctx, { type: "git.diff", cwd: "/r" }, op());
    await vi.waitFor(() => expect(open).toHaveLength(1));
    disk = "new";
    const reload = gitRequest(ctx, { type: "git.diff", cwd: "/r", fresh: true }, op());
    const joined = gitRequest(ctx, { type: "git.diff", cwd: "/r" }, op());
    await vi.waitFor(() => expect(open).toHaveLength(2));
    open.forEach((f) => f());
    expect(await first).toEqual({ result: { seen: "old" } });
    expect(await reload).toEqual({ result: { seen: "new" } });
    expect(await joined).toEqual({ result: { seen: "new" } });
  });
  it("a session turn end drops the share of a repository below the session folder, and of the one that holds it, not of an unrelated one", async () => {
    for (const [top, turn, dropped] of [["/ws/a", "/ws", true], ["/ws", "/ws/a/sub", true], ["/ws/a", "/ws/a", true], ["/x/other", "/ws", false]] as const) {
      const ctx: GitRequestContext = { allowed: (p) => String(p), inside: () => true, topOf: async () => top, markStale: () => {} };
      let runs = 0;
      const open: (() => void)[] = [];
      const op = () => read(async () => { runs++; await new Promise<void>((r) => open.push(r)); return {}; }, "k");
      const first = gitRequest(ctx, { type: "git.diff", cwd: top }, op());
      await vi.waitFor(() => expect(runs).toBe(1));
      markWorktreeStale(turn);
      const second = gitRequest(ctx, { type: "git.diff", cwd: top }, op());
      await new Promise((r) => setTimeout(r, 20));
      expect(runs).toBe(dropped ? 2 : 1);
      open.forEach((f) => f());
      await Promise.all([first, second]);
    }
  });
});
