// @module-tag user-visible
// What a Side answers to the Hub's `session.read` and `git.read` (docs/spec.md "Assistant: observe"): a real Side daemon in process, real git repositories.
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
for (const d of [app, other, webRoot, join(app, "sub")]) mkdirSync(d, { recursive: true });
const git = (...a: string[]) => execFileSync("git", ["-c", "user.email=a@example.com", "-c", "user.name=a", ...a], { cwd: app, stdio: "pipe" });
git("init", "-q", "-b", "main");
writeFileSync(join(app, "a.txt"), "one\n");
git("add", ".");
git("commit", "-q", "-m", "init");
writeFileSync(join(app, "a.txt"), "changed a.txt\n");
symlinkSync(other, join(app, "out"));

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
const gitRead = (what: "status" | "diff", o: { cwd?: string; within?: string; denied?: string[]; granted?: string[]; file?: string } = {}) => call({ type: "git.read", what, cwd: app, within: app, denied: [], granted: [], ...o });

describe.skipIf(process.platform === "win32")("Side reads for the Assistant", () => {
  it("git.read is refused for a cwd outside `within`, also through a link, and for a malformed list; a pathspec with magic is a file name", async () => {
    const granted = { granted: [app] };
    for (const what of ["status", "diff"] as const) {
      expect(await gitRead(what, granted)).toMatchObject({ type: "reply" });
      expect(await gitRead(what, { ...granted, cwd: join(app, "out") })).toMatchObject({ type: "error", code: "bad_request" });
      expect(await gitRead(what, { ...granted, within: join(app, "sub") })).toMatchObject({ type: "error", code: "bad_request" });
      expect(await gitRead(what, { granted: undefined })).toMatchObject({ type: "error", code: "bad_request" });
      expect(await gitRead(what, { ...granted, denied: [join(app, "sub")] })).toMatchObject({ type: "error", code: "no_access" });
    }
    expect((await gitRead("diff", { ...granted, file: "a.txt" })).result.read.diff).toContain("+changed a.txt");
    expect((await gitRead("diff", { ...granted, file: ":(top)a.txt" })).result).toEqual({ read: { diff: "" } });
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
