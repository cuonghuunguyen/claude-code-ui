// @module-tag user-visible
// What a Side answers to the Hub's `session.read` and `git.read` (docs/spec.md "Assistant: observe"): a real Side daemon in process, real git repositories.
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import { createDaemon } from "../src/server.ts";
import { createProjects } from "../src/projects.ts";
import { createSettings } from "../src/settings.ts";
import { createSides, runSide, wslSide, type SideProcess } from "../src/sides.ts";
import { fakeQuery } from "./fake-query.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "side-read-")));
const links = join(root, "sessions.json");
const app = join(root, "app");
const other = join(root, "other");
const webRoot = join(root, "web");
for (const d of [app, other, webRoot, join(app, "secret"), join(app, "sub")]) mkdirSync(d, { recursive: true });
const git = (...a: string[]) => execFileSync("git", ["-c", "user.email=a@example.com", "-c", "user.name=a", ...a], { cwd: app, stdio: "pipe" });
git("init", "-q", "-b", "main");
for (const f of ["a.txt", "secret/a.txt", "sub/a.txt"]) writeFileSync(join(app, f), "one\n");
git("add", ".");
git("commit", "-q", "-m", "init");
for (const f of ["a.txt", "secret/a.txt", "sub/a.txt"]) writeFileSync(join(app, f), `changed ${f}\n`);
for (const f of ["secret/staged.txt", "sub/staged.txt"]) writeFileSync(join(app, f), `staged ${f}\n`);
git("add", "secret/staged.txt", "sub/staged.txt");
for (const f of ["secret/new.txt", "sub/new.txt"]) writeFileSync(join(app, f), "new\n");
symlinkSync(other, join(app, "out"));
symlinkSync(join(app, "secret"), join(app, "into"));

function inProcessSide(): SideProcess {
  const side = createDaemon({ webRoot, token: "", roots: [root], appSettings: createSettings(), settingsFile: links, query: fakeQuery as never, projects: createProjects() });
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const exit = new EventEmitter();
  runSide({ ready: { schema: [1, 1], version: "1.0.0", startedBy: "attach" }, input: stdin, output: stdout, accept: side.accept, onEnd: () => exit.emit("exit", 0) });
  return { stdin, stdout, stderr: new PassThrough(), kill: () => stdin.end(), on: (e, l) => exit.on(e, l) };
}
const sides = createSides({ targets: [wslSide("Ubuntu")], spawn: () => inProcessSide(), onPush: () => {}, save: () => {}, posixLocal: true });
await sides.start("wsl:Ubuntu");
afterAll(() => {
  sides.close();
  rmSync(root, { recursive: true, force: true });
});

const call = async (msg: object): Promise<any> => sides.call("wsl:Ubuntu", { ...msg, reqId: "r" } as never, 20_000);
const gitRead = (what: "status" | "diff", o: { cwd?: string; within?: string; hide?: string[]; file?: string; staged?: boolean } = {}) => call({ type: "git.read", what, cwd: app, within: app, hide: [], ...o });

describe.skipIf(process.platform === "win32")("Side reads for the Assistant", () => {
  it.each([["status"], ["diff"]] as const)("git.read %s leaves out a hidden folder and limits a subfolder project to its folder", async (what) => {
    const all = JSON.stringify((await gitRead(what)).result);
    expect(all).toContain("secret/a.txt");
    const hidden = JSON.stringify((await gitRead(what, { hide: [join(app, "secret")] })).result);
    expect(hidden).toContain("sub/a.txt");
    expect(hidden).not.toContain("secret");
    const sub = JSON.stringify((await gitRead(what, { cwd: join(app, "sub"), within: join(app, "sub") })).result);
    expect(sub).toContain("sub/a.txt");
    expect(sub).not.toContain("secret/");
    expect(sub).not.toMatch(/(?<!sub\/)a\.txt/);
  });

  it("git.read diff: staged and file keep the same limits", async () => {
    const staged = (await gitRead("diff", { staged: true, hide: [join(app, "secret")] })).result.read.diff;
    expect(staged).toContain("sub/staged.txt");
    expect(staged).not.toContain("secret");
    expect((await gitRead("diff", { file: "secret/a.txt", hide: [join(app, "secret")] })).result).toEqual({ read: { diff: "" } });
    expect(await gitRead("diff", { file: "secret/a.txt", cwd: join(app, "sub"), within: join(app, "sub") })).toMatchObject({ type: "error", code: "bad_request" });
    // A pathspec with magic is a file name, not a pattern.
    expect((await gitRead("diff", { file: ":(top)secret/a.txt", hide: [join(app, "secret")] })).result).toEqual({ read: { diff: "" } });
  });

  it("a symlink out of the project, or into a hidden project, is refused", async () => {
    for (const what of ["status", "diff"] as const) {
      expect(await gitRead(what, { cwd: join(app, "out") })).toMatchObject({ type: "error", code: "bad_request" });
      expect(await gitRead(what, { cwd: join(app, "into"), hide: [join(app, "secret")] })).toMatchObject({ type: "error", code: "bad_request" });
    }
  });

  // A case-insensitive volume (the macOS default) finds a folder under any letter case.
  it.skipIf(!existsSync(join(app, "SECRET")))("another letter case of a hidden folder is refused", async () => {
    for (const what of ["status", "diff"] as const) expect(await gitRead(what, { cwd: join(app, "SECRET"), hide: [join(app, "secret")] })).toMatchObject({ type: "error", code: "bad_request" });
  });

  describe("git names a folder in another way than the disk", { tags: ["regression"] }, () => {
    const NFD = "E\u0301cole";
    const NFC = "\u00e9cole"; // lower case and composed
    const insensitive = existsSync(join(app, "SECRET"));
    let n = 0;
    /** A repository with `folder/a.txt` and `open/a.txt` committed under exactly these names, then changed on disk. */
    const repo = (folder: string) => {
      const dir = join(root, `repo${++n}`);
      const run = (...a: string[]) => execFileSync("git", ["-c", "user.email=a@example.com", "-c", "user.name=a", "-c", "core.precomposeunicode=false", ...a], { cwd: dir, stdio: "pipe" });
      for (const d of [folder, "open"]) mkdirSync(join(dir, d), { recursive: true });
      run("init", "-q", "-b", "main");
      run("config", "core.precomposeunicode", "true"); // what git sets on macOS
      const text = (word: string) => Array.from({ length: 20 }, (_, i) => `${word} ${i}\n`).join("");
      writeFileSync(join(dir, folder, "a.txt"), text("SECRETWORD"));
      writeFileSync(join(dir, "open", "a.txt"), text("OPENWORD"));
      run("add", ".");
      run("commit", "-q", "-m", "init");
      for (const d of [folder, "open"]) writeFileSync(join(dir, d, "a.txt"), `changed\n`);
      return { dir, run };
    };
    const move = (dir: string, from: string, to: string) => {
      renameSync(join(dir, from), join(dir, "tmp"));
      renameSync(join(dir, "tmp"), join(dir, to));
    };
    /** Everything the Hub can read of `dir` with `hide`. */
    const read = async (dir: string, hide: string[], files: string[]) => {
      const o = { cwd: dir, within: dir, hide };
      const all = [await gitRead("status", o), await gitRead("diff", o), await gitRead("diff", { ...o, staged: true })];
      for (const file of files) all.push(await gitRead("diff", { ...o, file }));
      for (const r of all) expect(r.type).toBe("reply");
      return JSON.stringify(all);
    };

    it.skipIf(!insensitive).each([
      ["a parent folder in another letter case", "secret", "secret", (d: string) => join(d.replace("repo", "REPO"), "secret")],
      ["committed in another letter case", "Secret", "secret", (d: string) => join(d, "secret")],
      ["another letter case outside ASCII and another Unicode form", NFD, NFC, (d: string) => join(d, NFC)],
      ["committed in a decomposed Unicode form", NFD, NFD, (d: string) => join(d, NFD)],
      ["a case pair of another length", "stra\u00dfe", "STRASSE", (d: string) => join(d, "strasse")],
    ])("hidden folder: %s", async (_name, committed, onDisk, hidden) => {
      const { dir } = repo(committed);
      if (onDisk !== committed) move(dir, committed, onDisk);
      writeFileSync(join(dir, onDisk, "new-secret.txt"), "SECRETWORD\n");
      const files = [`${committed}/a.txt`, `${onDisk}/a.txt`];
      const got = await read(dir, [hidden(dir)], files);
      expect(got).toContain("open/a.txt");
      expect(got).not.toMatch(/SECRETWORD|new-secret|cole|stra|secret\//i);
      // The folder is gone: its deleted files stay hidden.
      rmSync(join(dir, onDisk), { recursive: true });
      const gone = await read(dir, [hidden(dir)], files);
      expect(gone).toContain("open/a.txt");
      expect(gone).not.toMatch(/SECRETWORD|cole|stra|secret\//i);
    });

    it.skipIf(!insensitive)("a project folder committed in another Unicode form still shows its own files", async () => {
      const { dir } = repo(NFD);
      const within = join(dir, NFD);
      const got = JSON.stringify([await gitRead("diff", { cwd: within, within }), await gitRead("diff", { cwd: within, within, file: `${NFD}/a.txt` })]);
      expect(got.match(/-SECRETWORD 1\\n/g)).toHaveLength(2);
      expect(got).not.toContain("OPENWORD");
      // The file asked for in the decomposed form, committed composed.
      const composed = repo("\u00c9cole").dir;
      expect((await gitRead("diff", { cwd: composed, within: composed, hide: [join(composed, "open")], file: `${NFD}/a.txt` })).result.read.diff).toContain("SECRETWORD");
    });

    it.skipIf(insensitive)("a folder that differs by letter case only is another folder on a case-sensitive volume", async () => {
      const { dir } = repo("Secret");
      mkdirSync(join(dir, "secret"));
      expect(await read(dir, [join(dir, "secret")], [])).toContain("Secret/a.txt");
    });

    it("a hidden folder replaced by a link keeps its committed files hidden", async () => {
      const { dir } = repo("secret");
      rmSync(join(dir, "secret"), { recursive: true });
      symlinkSync(other, join(dir, "secret"));
      expect(await read(dir, [join(dir, "secret")], ["secret/a.txt"])).not.toMatch(/SECRETWORD|secret\//);
    });

    it("a file moved into or out of a hidden folder shows its visible half only", async () => {
      const { dir, run } = repo("secret");
      run("checkout", "-q", ".");
      run("mv", "open/a.txt", "secret/moved-in.txt");
      run("mv", "secret/a.txt", "open/moved-out.txt");
      const o = { cwd: dir, within: dir, hide: [join(dir, "secret")] };
      expect((await gitRead("status", o)).result.read.files).toEqual([{ path: "open/a.txt", status: "deleted" }, { path: "open/moved-out.txt", status: "added" }]);
      for (const staged of [true, false]) expect((await gitRead("diff", { ...o, staged })).result.read.diff).not.toMatch(/secret\/|moved-in|rename from/);
    });
  });

  it("session.read gives tail, part, summary and usage of a session; an Aside and an Assistant session are unknown_session", async () => {
    const created = await call({ type: "session.create", cwd: app });
    const sessionId = created.result.session.id as string;
    await call({ type: "session.prompt", sessionId, text: "hello there" });
    let tail: any;
    for (let i = 0; i < 200; i++) {
      tail = (await call({ type: "session.read", sessionId })).result;
      if (tail.state === "idle" && tail.entries.length > 1) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(tail.entries[0]).toBe("prompt: hello there");
    const summary = (await call({ type: "session.read", sessionId, mode: "summary" })).result;
    expect(summary).toMatchObject({ firstPrompt: "hello there", turns: 1 });
    expect((await call({ type: "session.read", sessionId, mode: "usage" })).result).toMatchObject({ turns: 1, inputTokens: expect.any(Number) });
    expect(await call({ type: "session.read", sessionId, part: "nope" })).toMatchObject({ type: "error", code: "bad_request" });

    for (const link of [{ ownerId: "x" }, { assistant: true }]) {
      writeFileSync(links, JSON.stringify({ [sessionId]: link }));
      expect(await call({ type: "session.read", sessionId })).toMatchObject({ type: "error", code: "unknown_session" });
    }
  });
});
