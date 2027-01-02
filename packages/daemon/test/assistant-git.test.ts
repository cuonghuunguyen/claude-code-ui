// @module-tag regression
// The Assistant's git_status and git_diff when a Project without access is in the same repository (docs/spec.md "Assistant: observe"), on this computer and on a Side:
// a real daemon with its real project list, real git repositories and the real access rule.
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import { LOCAL_SIDE } from "@claude-ui/protocol";
import { createAccess } from "../src/assistant/access.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { observeTools } from "../src/assistant/observe.ts";
import { real } from "../src/fd-check.ts";
import { createProjects } from "../src/projects.ts";
import { createDaemon } from "../src/server.ts";
import { createSettings } from "../src/settings.ts";
import { createSides, runSide, wslSide, type SideProcess } from "../src/sides.ts";
import { fakeQuery } from "./fake-query.ts";
import { fakeSessions } from "./fake-sessions.ts";

const BOX = "wsl:Ubuntu";
const root = realpathSync(mkdtempSync(join(tmpdir(), "asst-git-")));
const outside = realpathSync(mkdtempSync(join(tmpdir(), "asst-git-out-")));
const webRoot = join(root, "web");
mkdirSync(webRoot);
const projects = createProjects();

function inProcessSide(): SideProcess {
  const side = createDaemon({ webRoot, token: "", roots: [root], appSettings: createSettings(), query: fakeQuery as never, projects });
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const exit = new EventEmitter();
  runSide({ ready: { schema: [1, 1], version: "1.0.0", startedBy: "attach" }, input: stdin, output: stdout, accept: side.accept, onEnd: () => exit.emit("exit", 0) });
  return { stdin, stdout, stderr: new PassThrough(), kill: () => stdin.end(), on: (e, l) => exit.on(e, l) };
}
const sides = createSides({ targets: [wslSide("Ubuntu")], spawn: () => inProcessSide(), onPush: () => {}, save: () => {}, posixLocal: true });
await sides.start(BOX);
afterAll(() => {
  sides.close();
  for (const d of [root, outside]) rmSync(d, { recursive: true, force: true });
});
const call = async (msg: object): Promise<any> => sides.call(BOX, { ...msg, reqId: "r" } as never, 20_000);

const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.email=a@example.com", "-c", "user.name=a", "-c", "protocol.file.allow=always", ...a], { cwd, stdio: "pipe" });
let n = 0;
/** A repository with these files committed; `open.txt` is changed, every other file holds SECRETWORD. */
const repo = (files: string[] = [], at = join(root, `repo${++n}`)) => {
  mkdirSync(at, { recursive: true });
  git(at, "init", "-q", "-b", "main");
  for (const f of ["open.txt", ...files]) put(at, f, f === "open.txt" ? "one\n" : "SECRETWORD\n");
  git(at, "add", ".");
  git(at, "commit", "-qm", "init");
  put(at, "open.txt", "OPENWORD\n");
  return at;
};
const put = (dir: string, f: string, text: string) => {
  mkdirSync(dirname(join(dir, f)), { recursive: true });
  writeFileSync(join(dir, f), text);
};
const insensitive = (() => {
  mkdirSync(join(root, "case"));
  return existsSync(join(root, "CASE"));
})();

/** Adds the Projects as the user does. */
const open = async (paths: string[]) => {
  for (const p of projects.list([])) projects.remove(p);
  for (const cwd of paths) expect(await call({ type: "project.open", cwd })).toMatchObject({ type: "reply" });
};
/** The Assistant with access to `granted`, whose Projects are those of this computer or of the Side: the same daemon answers both. */
function assistant(where: "this computer" | "a Side", granted: string[]) {
  const appSettings = createSettings();
  const side = where === "a Side";
  for (const p of granted) appSettings.setProject(side ? BOX : LOCAL_SIDE, p, { assistantAccess: "full" });
  const none = { list: () => [] };
  const deps = {
    appSettings,
    projects: side ? none : projects,
    sides: side ? sides : undefined,
    sessions: fakeSessions(new Map(), {
      list: async () => (side ? { projects: [], sessions: [], worktrees: {} } : (await call({ type: "session.list" })).result),
    }),
    allowed: (p: unknown) => {
      const r = typeof p === "string" ? real(p) : undefined;
      return r && (r === root || r.startsWith(`${root}/`)) ? r : undefined;
    },
    real,
    sideOf: () => undefined,
    providerKey: () => "claude",
  } as unknown as AssistantDeps;
  const tools = observeTools(deps, createAccess(deps));
  return (name: string, args: object) => tools.find((t) => t.name === name)!.run({ sessionId: "m", cwd: "/x" }, args) as Promise<any>;
}

/** `then` changes the disk after the Projects were added; `named`: `projects_list` still shows the Project without access. */
type Case = { granted: string; denied: string; /** The list holds this path instead (added by an older version, which kept links). */ stored?: string; path?: string; then?: () => void; named: boolean };
const nested = (folder = "secret", files = [`${folder}/a.txt`]) => {
  const top = repo(files);
  return { granted: top, denied: join(top, folder) };
};
const NFD = "e\u0301cole";
const NFC = "\u00e9cole";
const cases: [string, () => Case, boolean?][] = [
  ["is a subfolder", () => ({ ...nested(), named: true })],
  ["is a subfolder, asked by another folder", () => {
    const c = nested("secret", ["secret/a.txt", "src/a.txt"]);
    return { ...c, path: join(c.granted, "src"), named: true };
  }],
  ["is deleted from the disk", () => {
    const c = nested();
    return { ...c, then: () => rmSync(c.denied, { recursive: true }), named: false };
  }],
  ["is renamed on the disk", () => {
    const c = nested();
    return { ...c, then: () => renameSync(c.denied, join(c.granted, "private")), named: false };
  }],
  ["is replaced by a link to another folder", () => {
    const c = nested();
    return { ...c, then: () => (rmSync(c.denied, { recursive: true }), symlinkSync(webRoot, c.denied)), named: true };
  }],
  ["is replaced by a link that leaves the roots", () => {
    const c = nested();
    return { ...c, then: () => (rmSync(c.denied, { recursive: true }), symlinkSync(outside, c.denied)), named: false };
  }],
  ["is replaced by a link to the project with access", () => {
    const top = repo(["a/x.txt", "b/a.txt"]);
    return { granted: join(top, "a"), denied: join(top, "b"), then: () => (rmSync(join(top, "b"), { recursive: true }), symlinkSync("a", join(top, "b"))), named: true };
  }],
  ["is replaced by a link to the top of the repository", () => {
    const c = nested();
    return { ...c, then: () => (rmSync(c.denied, { recursive: true }), symlinkSync(".", c.denied)), named: true };
  }],
  ["has a parent folder replaced by a link to another repository", () => {
    const c = nested("pkg/secret");
    const far = repo();
    return { ...c, then: () => (rmSync(join(c.granted, "pkg"), { recursive: true }), symlinkSync(far, join(c.granted, "pkg"))), named: false };
  }],
  ["has a renamed parent folder with a link left", () => {
    const c = nested("pkg/secret");
    return { ...c, then: () => (renameSync(join(c.granted, "pkg"), join(c.granted, "pkg2")), symlinkSync("pkg2", join(c.granted, "pkg"))), named: true };
  }],
  ["was added in another letter case", () => {
    const c = nested();
    return { ...c, denied: join(dirname(c.granted), c.granted.slice(root.length + 1).toUpperCase(), "Secret"), named: true };
  }, !insensitive],
  ["was committed in another letter case, then deleted", () => {
    const c = nested("Secret");
    return { ...c, denied: join(c.granted, "secret"), then: () => rmSync(c.denied, { recursive: true }), named: false };
  }, !insensitive],
  ["was added in another Unicode form", () => {
    const c = nested(NFD);
    return { ...c, denied: join(c.granted, NFC), named: true };
  }, !insensitive],
  ["is a repository of its own", () => {
    const top = repo();
    return { granted: top, denied: repo(["a.txt"], join(top, "secret")), named: true };
  }],
  ["is inside a submodule that the diff config shows", () => {
    const sub = repo(["secret/a.txt"]);
    const top = repo();
    git(top, "submodule", "add", "-q", sub, "sub");
    git(top, "commit", "-qm", "sub");
    git(top, "config", "diff.submodule", "diff");
    put(top, "sub/secret/a.txt", "SECRETWORD 2\n");
    return { granted: top, denied: join(top, "sub", "secret"), named: true };
  }],
  ["is the top of the repository", () => {
    const top = repo(["secret/a.txt", "sub/a.txt"]);
    return { granted: join(top, "sub"), denied: top, named: true };
  }],
  ["is the main checkout of the worktree with access", () => {
    const top = repo(["a.txt"]);
    git(top, "worktree", "add", "-q", "-b", "b", `${top}-b`);
    return { granted: `${top}-b`, denied: top, named: true };
  }],
  ["is a main checkout with a separate git dir", () => {
    const top = repo(["a.txt"]);
    git(top, "init", "-q", `--separate-git-dir=${top}.data`);
    git(top, "worktree", "add", "-q", "-b", "b", `${top}-b`);
    return { granted: `${top}-b`, denied: top, named: true };
  }],
  ["is inside a linked worktree that is gone", () => {
    const top = repo(["secret/a.txt"]);
    git(top, "worktree", "add", "-q", "-b", "b", `${top}-b`);
    return { granted: top, denied: join(`${top}-b`, "secret"), then: () => rmSync(`${top}-b`, { recursive: true }), named: false };
  }],
  ["is inside a linked worktree that is gone, added in another letter case and Unicode form", () => {
    const top = repo(["secret/a.txt"]);
    git(top, "worktree", "add", "-q", "-b", "b", `${top}-${NFD}`);
    return { granted: top, denied: join(`${top}-${NFD.toUpperCase()}`, "Secret"), then: () => rmSync(`${top}-${NFD}`, { recursive: true }), named: false };
  }, !insensitive],
  ["is deleted and removed from the index only", () => {
    const c = nested();
    return { ...c, then: () => git(c.granted, "rm", "-rq", "secret"), named: false };
  }],
  ["is staged but never committed, then deleted", () => {
    const top = repo();
    put(top, "secret/a.txt", "SECRETWORD\n");
    git(top, "add", "secret");
    return { granted: top, denied: join(top, "secret"), then: () => rmSync(join(top, "secret"), { recursive: true }), named: false };
  }],
  ["is deleted before the first commit", () => {
    const top = join(root, `repo${++n}`);
    put(top, "secret/a.txt", "SECRETWORD\n");
    git(top, "init", "-q", "-b", "main");
    git(top, "add", ".");
    return { granted: top, denied: join(top, "secret"), then: () => rmSync(join(top, "secret"), { recursive: true }), named: false };
  }],
  ["is deleted and HEAD cannot be read", () => {
    const top = repo(["src/a.txt"]);
    mkdirSync(join(top, "secret"));
    return { granted: top, denied: join(top, "secret"), then: () => (rmSync(join(top, "secret"), { recursive: true }), rmSync(join(top, ".git", "objects"), { recursive: true }), mkdirSync(join(top, ".git", "objects"))), named: false };
  }],
  ["is stored below a link and is replaced by a link to another repository", () => {
    const c = nested();
    const far = repo();
    symlinkSync(c.granted, `${c.granted}-link`);
    return { ...c, stored: join(`${c.granted}-link`, "secret"), then: () => (rmSync(c.denied, { recursive: true }), symlinkSync(far, c.denied)), named: true };
  }],
  ["holds the repository a link in the project with access points to", () => {
    const work = join(root, `work${++n}`);
    repo(["a.txt"], join(work, "secret", "r"));
    symlinkSync(join(work, "secret", "r"), join(work, "link"));
    return { granted: work, denied: join(work, "secret"), path: join(work, "link"), named: true };
  }],
];

describe.skipIf(process.platform === "win32").each(["this computer", "a Side"] as const)("git_status and git_diff on %s", (where) => {
  it.each(cases.filter(([, , skip]) => !skip))("are refused when a project without access in the same repository %s", async (_name, make) => {
    const c = make();
    await open([c.granted, c.denied]);
    if (c.stored) (projects.remove(c.denied), projects.open(c.stored));
    c.then?.();
    const run = assistant(where, [c.granted]);
    for (const args of [{ project: c.granted }, { path: c.path ?? c.granted }].slice(c.path ? 1 : 0))
      for (const [tool, more] of [["git_status", {}], ["git_diff", {}], ["git_diff", { staged: true }], ["git_diff", { file: "secret/a.txt" }]] as const) {
        const said = await run(tool, { ...args, ...more }).then((r) => JSON.stringify(r), (e: Error) => e.message);
        // A link into the Project without access may already be refused as that Project's own folder.
        expect(said).toMatch(/project of another repository|^No access to secret/);
        // The name only when projects_list shows it.
        if (!c.named) expect(said).not.toMatch(/secret|private/i);
        else expect(said).not.toContain("holds a project");
      }
    expect((await run("projects_list", {})).projects).toHaveLength(c.named ? 2 : 1);
  });

  it("work next to projects without access in other repositories, also a parent folder, and with a deleted project that has access", async () => {
    const work = join(root, `work${++n}`);
    const top = repo(["sub/a.txt", "gone/a.txt"], join(work, "app"));
    const far = repo(["a.txt"]);
    await open([top, join(top, "gone"), work, far]);
    rmSync(join(top, "gone"), { recursive: true });
    const run = assistant(where, [top, join(top, "gone")]);
    expect((await run("git_status", { project: top })).files).toEqual([{ path: "gone/a.txt", status: "deleted" }, { path: "open.txt", status: "modified" }]);
    expect((await run("git_diff", { project: top })).diff).toContain("+OPENWORD");
  });

  it.each([
    ["removed", (top: string, wt: string) => git(top, "worktree", "remove", "--force", wt)],
    ["deleted, its git entry left", (_top: string, wt: string) => rmSync(wt, { recursive: true })],
  ] as const)("work after a worktree that was a project too is %s, inside and next to the main checkout", async (_name, drop) => {
    const top = repo(["a.txt"]);
    const trees = [join(top, ".claude", "worktrees", "x"), `${top}-x`];
    trees.forEach((wt, i) => git(top, "worktree", "add", "-q", "-b", `b${i}`, wt));
    await open([top, ...trees]);
    for (const wt of trees) drop(top, wt);
    const run = assistant(where, [top]);
    expect((await run("git_status", { project: top })).files).toEqual([{ path: "open.txt", status: "modified" }]);
    expect((await run("git_diff", { project: top })).diff).toContain("+OPENWORD");
  });

  it("show a project that is a subfolder its own folder only, and a submodule as its commit whatever the diff config says", async () => {
    const sub = repo(["a.txt"]);
    const top = repo(["app/a.txt", "app2/a.txt"]);
    for (const f of ["app/a.txt", "app2/a.txt", "app/new.txt"]) put(top, f, `changed ${f}\n`);
    git(top, "submodule", "add", "-q", sub, "app/sub");
    git(top, "commit", "-qm", "sub", "app/sub", ".gitmodules");
    for (const [k, v] of [["diff.submodule", "diff"], ["diff.noprefix", "true"], ["diff.external", "echo EXTERNAL"], ["diff.conv.textconv", "echo TEXTCONV"]]) git(top, "config", k!, v!);
    put(top, ".git/info/attributes", "*.txt diff=conv\n");
    put(top, "app/sub/a.txt", "SUBWORD\n");
    git(join(top, "app/sub"), "commit", "-qam", "SUBTITLE");
    symlinkSync("../app2", join(top, "app", "link"));
    await open([join(top, "app")]);
    const run = assistant(where, [join(top, "app")]);
    expect((await run("git_status", { project: "app" })).files.map((f: { path: string }) => f.path)).toEqual(["app/a.txt", "app/link", "app/new.txt", "app/sub"]);
    const { diff } = await run("git_diff", { project: "app" });
    expect(diff).toContain("diff --git a/app/a.txt b/app/a.txt");
    expect(diff).toContain("+Subproject commit");
    expect(diff).not.toMatch(/app2|SUBWORD|SUBTITLE|EXTERNAL|TEXTCONV|OPENWORD/);
    await expect(run("git_diff", { project: "app", file: "app2/a.txt" })).rejects.toThrow("outside the project folder");
    await expect(run("git_diff", { path: join(top, "app", "link") })).rejects.toThrow(/outside the project|unknown project/);
  });
});

it.skipIf(process.platform === "win32")("on this computer a second entry that is a link to the project has its access; a link put in the place of another project has not", async () => {
  const top = repo(["secret/a.txt"]);
  git(top, "worktree", "add", "-q", "-b", "b", `${top}-b`);
  await open([top, join(top, "secret")]);
  for (const [to, link] of [[top, `${top}-link`], [join(top, "secret"), `${top}-link2`]] as const) (symlinkSync(to, link), projects.open(link));
  const run = assistant("this computer", [top, join(top, "secret")]);
  expect((await run("git_diff", { path: top })).diff).toContain("+OPENWORD");
  // The same link, now under a name the repository holds.
  rmSync(join(top, "secret"), { recursive: true });
  symlinkSync(".", join(top, "secret"));
  await expect(assistant("this computer", [top])("git_diff", { path: top })).rejects.toThrow("project of another repository");
});
