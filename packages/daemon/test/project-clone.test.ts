// @module-tag user-visible
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ServerMessage } from "@claude-ui/protocol";
import { createProjectArea } from "../src/area-project.ts";
import type { Respond } from "../src/dispatch.ts";
import { cloneUrlError, parseProgress, runClone, type CloneRun } from "../src/project-clone.ts";
import { createProjects } from "../src/projects.ts";

let root: string;
let bare: string;
beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "clone-test-")));
  const work = join(root, "seed");
  mkdirSync(work);
  const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd, stdio: "ignore" });
  git(work, "init", "-q", "-b", "main");
  writeFileSync(join(work, "a.txt"), "a");
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "one");
  bare = join(root, "remote.git");
  git(root, "clone", "-q", "--bare", work, bare);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const inRoot = (p: string) => p === root || p.startsWith(root + "/");
const setup = (run?: CloneRun) => {
  const projects = createProjects();
  const sent: ServerMessage[] = [];
  const area = createProjectArea(
    {
      allowed: (p) => (typeof p === "string" && existsSync(p) && inRoot(realpathSync(p)) ? realpathSync(p) : undefined),
      refused: () => false,
      projects,
      broadcast: (m) => void sent.push(m),
      fsOps: { allowed: (p) => (typeof p === "string" && existsSync(p) && inRoot(realpathSync(p)) ? realpathSync(p) : undefined), refused: () => false, missingInRoots: () => false, roots: [root], busy: () => false },
    },
    { ws: {} as never, send: (m) => void sent.push(m), sameHost: true, sameBrowser: true, fromHub: false, nonceFor: () => "" },
    run,
  );
  const call = async (type: keyof typeof area.handlers, msg: object) => {
    let out: ServerMessage | undefined;
    const r: Respond = { reply: (result) => (out = { type: "reply", reqId: "1", result }), fail: (code, message) => (out = { type: "error", reqId: "1", code, message }) };
    await (area.handlers[type] as (m: never, r: Respond) => unknown)({ type, reqId: "1", ...msg } as never, r);
    return out as ServerMessage;
  };
  return { call, projects, sent };
};
const parent = () => mkdtempSync(join(root, "p-"));

describe("cloneUrlError", () => {
  const ok = () => false;
  it.each([
    ["https://github.com/o/r.git", undefined],
    ["http://example.com/o/r", undefined],
    ["ssh://git@example.com/o/r.git", undefined],
    ["git://example.com/o/r.git", undefined],
    ["git@github.com:o/r.git", undefined],
    ["", "Enter a repository URL."],
    ["-oProxyCommand=x", "The URL cannot start with a dash."],
    ["ext::sh -c id", "This transport is not supported."],
    ["fd::3", "This transport is not supported."],
    ["ftp://example.com/r", "Use an https, ssh or git URL."],
    ["https://example.com/r\nx", "The URL has control characters."],
    ["/etc/passwd", "A local repository must be inside the allowed folders."],
    ["file:///etc/passwd", "A local repository must be inside the allowed folders."],
  ])("%j -> %j", (url, why) => expect(cloneUrlError(url, "/tmp", ok)).toBe(why));
  it("a local repository inside the roots is accepted", () => expect(cloneUrlError("/work/r.git", "/tmp", (p) => p === "/work/r.git")).toBeUndefined());
});

describe("parseProgress", () => {
  it.each([
    ["Receiving objects:  42% (4/9)\r", { line: "Receiving objects:  42% (4/9)", phase: "Receiving objects", percent: 42 }],
    ["remote: Enumerating objects: 9, done.\n", { line: "remote: Enumerating objects: 9, done." }],
    ["Resolving deltas: 10% (1/10)\rResolving deltas: 100% (10/10)\r", { line: "Resolving deltas: 100% (10/10)", phase: "Resolving deltas", percent: 100 }],
    ["\r\n", undefined],
  ])("%j", (chunk, want) => expect(parseProgress(chunk)).toEqual(want));
});

describe.skipIf(process.platform === "win32")("project.create", () => {
  it("makes the folder, runs git init and adds the project", async () => {
    const { call, projects, sent } = setup();
    const p = parent();
    const r = await call("project.create", { path: p, name: "new-app" });
    expect(r).toMatchObject({ type: "reply", result: { cwd: join(p, "new-app") } });
    expect(existsSync(join(p, "new-app", ".git"))).toBe(true);
    expect(projects.has(join(p, "new-app"))).toBe(true);
    expect(sent).toContainEqual({ type: "sessions.changed" });
  });
  it("inside a parent that is a repository, the new project gets its own repository", async () => {
    const { call } = setup();
    const outer = parent();
    execFileSync("git", ["init", "-q"], { cwd: outer });
    await call("project.create", { path: outer, name: "inner" });
    expect(execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: join(outer, "inner") }).toString().trim()).toBe(join(outer, "inner"));
  });
  it("without git init the folder has no repository", async () => {
    const { call } = setup();
    const p = parent();
    await call("project.create", { path: p, name: "plain", gitInit: false });
    expect(existsSync(join(p, "plain"))).toBe(true);
    expect(existsSync(join(p, "plain", ".git"))).toBe(false);
  });
  it.each([
    ["a/b", "bad_name"],
    ["", "bad_name"],
    ["..", "bad_name"],
  ])("name %j is refused: %s", async (name, code) => expect(await setup().call("project.create", { path: parent(), name })).toMatchObject({ type: "error", code }));
  it("an existing folder is refused and not added", async () => {
    const { call, projects } = setup();
    const p = parent();
    mkdirSync(join(p, "dup"));
    expect(await call("project.create", { path: p, name: "dup" })).toMatchObject({ type: "error", code: "exists" });
    expect(projects.has(join(p, "dup"))).toBe(false);
  });
  it("a parent outside the roots is refused", async () => expect(await setup().call("project.create", { path: tmpdir(), name: "x" })).toMatchObject({ type: "error", code: "path_not_allowed" }));
});

describe.skipIf(process.platform === "win32")("project.clone", () => {
  it("clones a local repository, streams progress, adds the project", async () => {
    const { call, projects, sent } = setup();
    const p = parent();
    const r = await call("project.clone", { path: p, url: bare, name: "cloned", id: "c1" });
    expect(r).toMatchObject({ type: "reply", result: { cwd: join(p, "cloned") } });
    expect(existsSync(join(p, "cloned", "a.txt"))).toBe(true);
    expect(projects.has(join(p, "cloned"))).toBe(true);
    expect(sent.some((m) => m.type === "project.clone.progress" && m.reqId === "1")).toBe(true);
  });
  it("a clone into a parent that is a repository is a repository of its own", async () => {
    const outer = parent();
    execFileSync("git", ["init", "-q"], { cwd: outer });
    expect(await setup().call("project.clone", { path: outer, url: bare, name: "inner", id: "c7" })).toMatchObject({ type: "reply" });
    expect(existsSync(join(outer, "inner", ".git"))).toBe(true);
  });
  it("an existing folder is refused before git runs", async () => {
    const p = parent();
    mkdirSync(join(p, "taken"));
    expect(await setup().call("project.clone", { path: p, url: bare, name: "taken", id: "c2" })).toMatchObject({ type: "error", code: "exists" });
  });
  it("a refused URL answers bad_url", async () => expect(await setup().call("project.clone", { path: parent(), url: "ext::sh -c id", name: "x", id: "c3" })).toMatchObject({ type: "error", code: "bad_url" }));
  it("a repository that does not exist answers git_failed with git's text", async () =>
    expect(await setup().call("project.clone", { path: parent(), url: join(root, "seed", "a.txt"), name: "x", id: "c4" })).toMatchObject({ type: "error", code: "git_failed" }));
  it("a failed credential prompt answers auth_failed", async () => {
    const { call, projects } = setup(async () => ({ code: "auth_failed", message: "Permission denied (publickey)." }));
    const p = parent();
    expect(await call("project.clone", { path: p, url: "git@example.com:o/r.git", name: "x", id: "c5" })).toMatchObject({ type: "error", code: "auth_failed" });
    expect(projects.has(join(p, "x"))).toBe(false);
  });
  it("cancel kills git: the clone answers cancelled and the project is not added", async () => {
    // A git that waits on a pipe that never fills: the clone ends only when cancelled.
    const slow = join(root, "slow.sh");
    writeFileSync(slow, "#!/bin/sh\nsleep 30\n", { mode: 0o755 });
    const { call, projects } = setup((o) => runClone({ ...o, url: o.url }));
    const p = parent();
    const env = process.env.GIT_SSH_COMMAND;
    process.env.GIT_SSH_COMMAND = slow;
    try {
      const running = call("project.clone", { path: p, url: "ssh://git@example.com/o/r.git", name: "slow", id: "c6" });
      await new Promise((r) => setTimeout(r, 400));
      expect(await call("project.cloneCancel", { path: p, id: "c6" })).toMatchObject({ type: "reply" });
      expect(await running).toMatchObject({ type: "error", code: "cancelled" });
      expect(projects.has(join(p, "slow"))).toBe(false);
    } finally {
      if (env === undefined) delete process.env.GIT_SSH_COMMAND;
      else process.env.GIT_SSH_COMMAND = env;
    }
  });
});
