// @module-tag user-visible
// `/memory` (`memory.list`): the instruction files in effect for a folder, per Engine, over the daemon's WebSocket.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boot } from "./codex-boot.ts";
import { fakeQuery } from "./fake-query.ts";

afterEach(() => vi.unstubAllEnvs());

/** A daemon whose project has the instruction files of every Engine, and the folders of the users' own ones. */
async function project(query?: unknown) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "mem-")));
  const write = (path: string) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), "rules\n");
    return join(root, path);
  };
  const files = { claude: write("project/CLAUDE.md"), local: write("project/CLAUDE.local.md"), user: write("claude/CLAUDE.md"), agents: write("project/AGENTS.md"), codexUser: write("codex/AGENTS.md"), openCodeUser: write("config/opencode/AGENTS.md") };
  mkdirSync(join(root, "project/.git"));
  vi.stubEnv("XDG_CONFIG_HOME", join(root, "config"));
  const d = await boot({ root, env: { CODEX_HOME: join(root, "codex") }, ...(query ? { query } : {}), opencode: {} });
  const list = (engine: string, o: object = {}) => d.request({ type: "memory.list", cwd: d.project, engine, ...o });
  return { d, files, list };
}

/** A CLI whose context holds `memoryFiles`. */
const claudeWith = (memoryFiles: object[]) => (p: any) => Object.assign((fakeQuery as any)(p), { getContextUsage: async () => ({ memoryFiles }) });

describe("memory.list", () => {
  it("Claude: a CLI that lists nothing (no login, untrusted folder) still shows the files on disk", async () => {
    const { files, list } = await project(claudeWith([]));
    expect((await list("claude")).result.files).toEqual([
      { path: files.user, scope: "user" },
      { path: files.claude, scope: "project" },
      { path: files.local, scope: "local" },
    ]);
  });

  it("Claude: keeps the CLI's order, scopes and sizes", async () => {
    const root = "/elsewhere";
    const { files, list } = await project(claudeWith([{ path: `${root}/MEMORY.md`, type: "AutoMem", tokens: 7 }]));
    expect((await list("claude")).result.files[0]).toEqual({ path: `${root}/MEMORY.md`, scope: "auto", tokens: 7 });
    expect((await list("claude")).result.files.map((f: { path: string }) => f.path)).toContain(files.claude);
  });

  it("Codex: the files it would read, and for a loaded session the ones it says it read", async () => {
    const { d, files, list } = await project();
    expect((await list("codex")).result.files).toEqual([
      { path: files.codexUser, scope: "user" },
      { path: files.agents, scope: "project" },
    ]);
    const id = await d.session();
    expect((await list("codex", { sessionId: id })).result.files).toEqual([{ path: files.agents, scope: "project" }]);
  });

  it("OpenCode: its own AGENTS.md and the project's", async () => {
    const { files, list } = await project();
    expect((await list("opencode")).result.files).toEqual([
      { path: files.openCodeUser, scope: "user" },
      { path: files.agents, scope: "project" },
    ]);
  });

  it("refuses a folder outside the roots", async () => {
    const { d } = await project();
    expect(await d.request({ type: "memory.list", cwd: tmpdir() })).toMatchObject({ type: "error", code: "cwd_not_allowed" });
  });
});
