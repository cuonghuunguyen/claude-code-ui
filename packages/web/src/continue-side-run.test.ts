// @module-tag user-visible
import { describe, expect, it } from "vitest";
import type { GitBranchInfo } from "@claude-ui/protocol";
import type { Request } from "./client.ts";
import { commitAndPush, readMaterials, startOnTarget, type StartInput } from "./continue-side-run.ts";

const HEAD = "a".repeat(40);
const info = (over: Partial<GitBranchInfo> = {}): GitBranchInfo => ({ ref: "refs/heads/feat", local: HEAD, remote: "origin", remoteRef: "refs/heads/feat", push: ["push", "--set-upstream", "origin", "refs/heads/feat:refs/heads/feat"], ...over });

/** A fake daemon: answers by message type and records what it got, in order. */
function fake(answers: Record<string, (m: any) => unknown>) {
  const sent: Request[] = [];
  const req = async <T>(m: Request): Promise<T> => {
    sent.push(m);
    const a = answers[m.type];
    if (!a) throw new Error(`unexpected ${m.type}`);
    return (await a(m)) as T;
  };
  return { sent, req, types: () => sent.map((m) => m.type) };
}

describe("Continue on Side: Materials", () => {
  const source = { "git.operation": () => ({ operation: null }), "git.status": () => ({ status: { branch: "feat", added: 1, removed: 0 } }), "git.diff": () => ({ diff: { prefix: "", files: [{ status: "M", path: "a.ts" }] } }), "git.branch": () => ({ branch: info() }) };
  it("reads files and the push without sending a write, and stops on a merge in progress or a missing remote", async () => {
    const f = fake(source);
    const m = await readMaterials(f.req, "/src");
    expect(m.files.map((x) => x.path)).toEqual(["a.ts"]);
    expect(f.types().every((t) => ["git.operation", "git.status", "git.diff", "git.branch"].includes(t))).toBe(true);
    await expect(readMaterials(fake({ ...source, "git.operation": () => ({ operation: { kind: "merge", conflicted: [] } }) }).req, "/src")).rejects.toThrow("Finish or abort the merge");
    await expect(readMaterials(fake({ ...source, "git.branch": () => ({ branch: info({ remote: undefined, push: undefined, why: { push: "No remote" } }) }) }).req, "/src")).rejects.toThrow("No remote");
  });
  it("sends nothing until approved, then commits and pushes the command git.branch showed", async () => {
    const f = fake({ ...source, "git.commitFiles": () => ({ committed: { hash: "h1", output: "", refs: null } }), "git.push": () => ({ remote: { output: "", refs: null } }) });
    await expect(commitAndPush(f.req, { cwd: "/src", branch: "feat", paths: ["a.ts"], message: "WIP", approved: false, push: true })).rejects.toThrow("Not approved");
    expect(f.sent).toEqual([]);
    const r = await commitAndPush(f.req, { cwd: "/src", branch: "feat", paths: ["a.ts"], message: "WIP", approved: true, push: true });
    expect(f.types()).toEqual(["git.commitFiles", "git.branch", "git.push"]);
    expect(f.sent[2]).toMatchObject({ type: "git.push", local: HEAD, argv: info().push });
    expect(r).toMatchObject({ hash: "h1", pushed: true });
  });
  it("a failed push stops the flow with the git output and keeps the commit", async () => {
    const f = fake({ ...source, "git.commitFiles": () => ({ committed: { hash: "h1", output: "", refs: null } }), "git.push": () => Promise.reject(Object.assign(new Error("rejected: non-fast-forward"), { code: "git_failed" })) });
    await expect(commitAndPush(f.req, { cwd: "/src", branch: "feat", paths: ["a.ts"], message: "WIP", approved: true, push: true })).rejects.toMatchObject({ message: "rejected: non-fast-forward", committed: "h1" });
    expect(f.types().filter((t) => t === "git.push")).toHaveLength(1);
  });
});

describe("Continue on Side: Start", () => {
  const id = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
  const upload = `/h/.config/claude-ui/uploads/${id}/u-abc123/shot.png`;
  const input = (over: Partial<StartInput> = {}): StartInput => ({
    source: { sessionId: "src", cwd: "/src", head: HEAD },
    target: { side: "ssh:box", sideLabel: "SSH: box", project: "/t/app", engine: "claude", model: "default", effort: "default", mode: "acceptEdits" },
    branch: "feat",
    handoff: `## Goal\nsee ${upload}`,
    handoffId: "0123456789ab",
    worktrees: [{ path: "/t/app", branch: "main", main: true }],
    liveIn: () => false,
    ...over,
  });
  // The branch does not exist on the target until it is checked out (then it is at the pushed head).
  const target = (over: Record<string, (m: any) => unknown> = {}) => {
    let made = false;
    return fake({
      "git.remoteUrl": () => ({ url: "u", remote: "origin" }),
      "git.fetch": () => ({ remote: { output: "", refs: null } }),
      "git.branch": () => (made ? { branch: { ref: "refs/heads/feat", local: HEAD } } : Promise.reject(new Error("Unknown branch"))),
      "git.status": () => ({ status: { branch: "main", added: 0, removed: 0 } }),
      "git.diff": () => ({ diff: { prefix: "", files: [] } }),
      "git.checkout": () => ((made = true), { written: { output: "", refs: null } }),
      "worktree.create": () => ((made = true), { path: "/t/wt", branch: "feat" }),
      "session.create": () => ({ session: { id: "new", permissionMode: "default", permissionModes: ["default", "acceptEdits"] } }),
      "session.setPermissionMode": () => ({}),
      "uploads.export": (m) => ({ files: [{ path: m.paths[0], name: "shot.png", data: "eA==" }], skipped: [] }),
      "fs.upload": (m) => ({ path: `/t/uploads/${m.name}` }),
      "session.prompt": () => ({}),
      "session.continued": () => ({}),
      ...over,
    });
  };

  it("checks out, creates the session, copies files, sends the first prompt, then links, all on the target Side", async () => {
    const f = target();
    const rows: string[] = [];
    const r = await startOnTarget(f.req, input(), (row, s) => s === "done" && rows.push(row), () => 7, () => "once-1");
    expect(f.types()).toEqual(["git.remoteUrl", "git.fetch", "git.branch", "git.status", "git.diff", "git.checkout", "git.branch", "session.create", "session.setPermissionMode", "uploads.export", "fs.upload", "fs.upload", "session.prompt", "session.continued"]);
    expect(rows).toEqual(["branch", "session", "files", "prompt", "link"]);
    expect(f.sent.filter((m) => m.type !== "uploads.export" && m.type !== "session.continued").every((m) => m.side === "ssh:box")).toBe(true);
    expect(f.sent.find((m) => m.type === "git.checkout")).toMatchObject({ cwd: "/t/app", ref: "refs/remotes/origin/feat" });
    const prompt = f.sent.find((m) => m.type === "session.prompt") as { text: string; once: string };
    expect(prompt.text.split("\n")[0]).toBe("[claude-ui continued] source=src side=ssh:box");
    expect(prompt.text).toContain("/t/uploads/shot.png");
    expect(prompt.text).toContain("/t/uploads/handoff.md");
    expect(prompt.once).toBe("once-1");
    expect(f.sent.at(-1)).toMatchObject({ type: "session.continued", sessionId: "src", handoffId: "0123456789ab", to: { sessionId: "new", side: "ssh:box", cwd: "/t/app", at: 7 } });
    expect(r).toMatchObject({ sessionId: "new", cwd: "/t/app", warnings: [] });
  });
  it("makes a worktree when a session runs in the main checkout, and stops on a diverged branch", async () => {
    const f = target();
    expect((await startOnTarget(f.req, input({ liveIn: () => true }), () => {})).cwd).toBe("/t/wt");
    expect(f.types()).not.toContain("git.checkout");
    const g = target({ "git.branch": () => ({ branch: { ref: "refs/heads/feat", local: "b".repeat(40), ahead: 1, behind: 0 } }) });
    await expect(startOnTarget(g.req, input(), () => {})).rejects.toMatchObject({ message: expect.stringContaining("commits that are not on origin"), row: "branch" });
    expect(g.types()).not.toContain("session.create");
  });
  it("stops when the branch on the target is not at the pushed commit", async () => {
    const f = target({ "git.checkout": () => ({ written: { output: "", refs: null } }), "git.branch": () => Promise.reject(new Error("Unknown branch")) });
    await expect(startOnTarget(f.req, input(), () => {})).rejects.toMatchObject({ message: expect.stringContaining("not at the pushed commit"), row: "branch" });
    expect(f.types()).not.toContain("session.create");
  });
  it("a failed prompt names its row, and a retry reuses the created session", async () => {
    let n = 0;
    const f = target({ "session.prompt": () => (n++ ? {} : Promise.reject(new Error("not live"))) });
    const e = await startOnTarget(f.req, input({ once: "k" }), () => {}).catch((x) => x);
    expect(e).toMatchObject({ message: "not live", row: "prompt" });
    await startOnTarget(f.req, input({ created: "new", once: "k" }), () => {});
    expect(f.sent.filter((m) => m.type === "session.prompt").map((m: any) => m.once)).toEqual(["k", "k"]);
    expect(f.types().filter((t) => t === "session.create")).toHaveLength(1);
  });
});
