// @module-tag user-visible
// The Assistant's help tools (docs/spec.md "Assistant: help"): the built-in docs, ui_open and setup_check.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ServerMessage } from "@claude-ui/protocol";
import type { DaemonToolCtx } from "../src/daemon-mcp.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { cliLoggedIn, docsRoot, helpTools, HELP_PAGE, pageText } from "../src/assistant/help.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "help-")));
const docs = join(root, "docs");
const proj = join(root, "my-app");
const SECRET = join(root, "secret-app");
const long = `# Long page\n\n${Array.from({ length: 900 }, (_, i) => `Line ${i} of the long page with some words in it.`).join("\n")}\n`;
beforeAll(() => {
  for (const d of ["guide", "features", "reference", "vi"]) mkdirSync(join(docs, d), { recursive: true });
  mkdirSync(proj);
  writeFileSync(join(docs, "guide", "faq.md"), "# FAQ\n\nAnswers.\n");
  writeFileSync(join(docs, "features", "git.md"), "---\ntitle: Git operations\n---\n\n<!-- generated -->\n# Git\n\n![shot](/screenshots/git.png)\n\nCommit things.\n");
  writeFileSync(join(docs, "features", "long.md"), long);
  writeFileSync(join(docs, "reference", "shortcuts.md"), "# Keyboard shortcuts\n\nCtrl+K.\n");
  writeFileSync(join(docs, "vi", "faq.md"), "# Hoi dap\n");
  process.env.CLAUDE_UI_DOCS_DIR = docs;
});
afterAll(() => {
  delete process.env.CLAUDE_UI_DOCS_DIR;
  rmSync(root, { recursive: true, force: true });
});

function setup(o: { projects?: string[]; located?: boolean; sides?: unknown[]; openCode?: unknown; account?: Partial<ReturnType<AssistantDeps["claudeAccount"]>> } = {}) {
  const broadcast = vi.fn<(m: ServerMessage) => void>();
  const deps = {
    assistantDir: join(root, "assistant"),
    list: async () => ({ projects: o.projects ?? [proj, SECRET], sessions: [], worktrees: {}, recentProjects: [], permissionModes: [] }),
    locate: async (id: string) => (o.located === false ? undefined : { cwd: id === "s-secret" ? SECRET : proj }),
    real: (p: string) => p,
    sideOf: () => undefined,
    broadcast,
    clients: () => 2,
    claudeAccount: () => ({ kind: "default", envToken: false, cliLogin: true, ...o.account }),
    sides: { list: () => o.sides ?? [] },
    catalogues: { all: o.openCode === undefined ? [] : [{ requests: { "opencode.status": async (_m: unknown, reply: (r: unknown) => void) => reply(o.openCode) } }] },
  } as unknown as AssistantDeps;
  const tools = helpTools(deps, {} as never);
  const call = (name: string, args: Record<string, unknown> = {}) => tools.find((t) => t.name === name)!.run({ sessionId: "me", cwd: deps.assistantDir } as DaemonToolCtx, args) as Promise<any>;
  return { call, broadcast };
}

describe("help_topics / help_read", () => {
  it("lists the guide, features and reference pages (no vi) with titles", async () => {
    const { topics } = await setup().call("help_topics");
    expect(topics).toEqual([
      { topic: "guide/faq", title: "FAQ" },
      { topic: "features/git", title: "Git operations" },
      { topic: "features/long", title: "Long page" },
      { topic: "reference/shortcuts", title: "Keyboard shortcuts" },
    ]);
  });
  it("reads a page without front matter, comments and images", async () => {
    const r = await setup().call("help_read", { topic: "features/git" });
    expect(r).toMatchObject({ topic: "features/git", title: "Git operations", offset: 0 });
    expect(r.text).toBe("# Git\n\nCommit things.");
    expect(r.next).toBeUndefined();
  });
  it("pages a long page: HELP_PAGE characters per call, `next` continues without gap or overlap", async () => {
    const { call } = setup();
    const first = await call("help_read", { topic: "features/long" });
    expect(first.text.length).toBeLessThanOrEqual(HELP_PAGE);
    expect(first.next).toBe(first.text.length);
    let all = first.text;
    let at: number | undefined = first.next;
    while (at !== undefined) {
      const r = await call("help_read", { topic: "features/long", offset: at });
      all += r.text;
      at = r.next;
    }
    expect(all).toBe(pageText(long).text);
    expect(first.total).toBe(all.length);
  });
  it("an unknown topic or a path trick is refused naming help_topics", async () => {
    const { call } = setup();
    for (const topic of ["nope/x", "guide/missing", "../package", "guide/../../etc/passwd", "vi/faq"]) await expect(call("help_read", { topic })).rejects.toThrow(/help_topics/);
  });
  it("finds the docs next to the build or in the repo when no env is set", () => {
    expect(docsRoot({ CLAUDE_UI_DOCS_DIR: docs })).toBe(docs);
    expect(docsRoot({}, "file:///nowhere/at/all/cli.js")).toBeUndefined();
    // A source checkout: this repo's docs/site.
    expect(docsRoot({})).toMatch(/docs[\\/]site$/);
  });
});

describe("ui_open", () => {
  it("broadcasts the target and reports the clients reached", async () => {
    const { call, broadcast } = setup();
    expect(await call("ui_open", { target: { kind: "settings", section: "keyboard" } })).toEqual({ opened: 2 });
    expect(broadcast).toHaveBeenCalledWith({ type: "assistant.open", target: { kind: "settings", section: "keyboard" } });
    await call("ui_open", { target: { kind: "focus" } });
    expect(broadcast).toHaveBeenLastCalledWith({ type: "assistant.open", target: { kind: "focus" } });
    await call("ui_open", { target: { kind: "session", sessionId: "abc" } });
    expect(broadcast).toHaveBeenLastCalledWith({ type: "assistant.open", target: { kind: "session", sessionId: "abc" } });
  });
  it("resolves a project by name or path to its path; an unknown one is refused", async () => {
    const { call, broadcast } = setup();
    await call("ui_open", { target: { kind: "projectSettings", project: "my-app" } });
    expect(broadcast).toHaveBeenLastCalledWith({ type: "assistant.open", target: { kind: "projectSettings", project: proj } });
    await call("ui_open", { target: { kind: "projectSettings", project: SECRET } });
    expect(broadcast).toHaveBeenLastCalledWith({ type: "assistant.open", target: { kind: "projectSettings", project: SECRET } });
    await expect(call("ui_open", { target: { kind: "projectSettings", project: "ghost" } })).rejects.toThrow("unknown project or session");
    expect(broadcast).toHaveBeenCalledTimes(2);
  });
  it("opens a session or project without revealing anything of it: the reply holds no title, cwd or content", async () => {
    const { call } = setup();
    expect(await call("ui_open", { target: { kind: "session", sessionId: "s-secret" } })).toEqual({ opened: 2 });
    expect(await call("ui_open", { target: { kind: "projectSettings", project: "secret-app" } })).toEqual({ opened: 2 });
  });
  it("an unknown session is refused and nothing is broadcast", async () => {
    const { call, broadcast } = setup({ located: false });
    await expect(call("ui_open", { target: { kind: "session", sessionId: "gone" } })).rejects.toThrow("unknown project or session");
    expect(broadcast).not.toHaveBeenCalled();
  });
});

describe("setup_check", () => {
  const byStep = (r: { steps: { step: string; ok: boolean; fix?: string }[] }) => Object.fromEntries(r.steps.map((s) => [s.step, s]));
  it("reports a healthy setup: every step ok", async () => {
    const r = await setup({ sides: [{ label: "WSL: dev", state: "ready" }], openCode: { state: "running", version: "1.2.3" } }).call("setup_check");
    expect(r.steps.map((s: { step: string }) => s.step)).toEqual(["claude_cli", "login", "account", "first_project", "opencode", "sides"]);
    expect(r.steps.every((s: { ok: boolean }) => s.ok)).toBe(true);
  });
  it("names what is missing with a fix: no login, no project, a failed OpenCode, a Side in error", async () => {
    const r = byStep(await setup({ projects: [], account: { cliLogin: false }, openCode: { state: "old", message: "OpenCode 0.1 is too old" }, sides: [{ label: "Docker: x", state: "error", message: "not running" }] }).call("setup_check"));
    expect(r.login).toMatchObject({ ok: false, fix: expect.stringContaining("/login") });
    expect(r.first_project).toMatchObject({ ok: false, fix: expect.any(String) });
    expect(r.opencode).toMatchObject({ ok: false, detail: "OpenCode 0.1 is too old" });
    expect(r.sides).toMatchObject({ ok: false, detail: "Docker: x: not running" });
  });
  it("a token account or an environment token counts as logged in; a missing OpenCode is optional", async () => {
    const r = byStep(await setup({ account: { kind: "token", name: "Work", cliLogin: false }, openCode: { state: "missing" } }).call("setup_check"));
    expect(r.login.ok).toBe(true);
    expect(r.account).toMatchObject({ ok: true, detail: "Sessions run on the token account Work." });
    expect(r.opencode.ok).toBe(true);
  });
});

describe("cliLoggedIn", () => {
  it("looks for the credentials file or an oauthAccount key, never reads a token", () => {
    const home = join(root, "home");
    mkdirSync(join(home, ".claude"), { recursive: true });
    expect(cliLoggedIn({}, home)).toBe(false);
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "a@example.com" } }));
    expect(cliLoggedIn({}, home)).toBe(true);
    writeFileSync(join(home, ".claude.json"), "{}");
    writeFileSync(join(home, ".claude", ".credentials.json"), "{}");
    expect(cliLoggedIn({}, home)).toBe(true);
  });
});
