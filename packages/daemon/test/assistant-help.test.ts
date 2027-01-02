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
import { fakeSessions } from "./fake-sessions.ts";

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

const SSH = { id: "ssh:example-host", label: "SSH: example-host", state: "ready" };
const WSL = { id: "wsl:dev", label: "WSL: dev", state: "ready" };

function setup(o: { projects?: string[]; located?: boolean | ((id: string) => boolean); sides?: unknown[]; sideIds?: Record<string, string[] | "silent" | "old">; known?: Record<string, string>; contested?: string[]; openCode?: unknown; codex?: { status: unknown; account?: unknown; off?: true }; account?: Partial<ReturnType<AssistantDeps["claudeAccount"]>> } = {}) {
  const broadcast = vi.fn<(m: ServerMessage) => void>();
  const sideCall = vi.fn(async (id: string, m: { type: string; reqId: string }) => {
    const v = o.sideIds?.[id];
    if (v === "silent" || v === undefined) return { type: "error", reqId: m.reqId, code: "side_timeout", message: "x" };
    if (v === "old") return m.type === "session.ids" ? { type: "error", reqId: m.reqId, code: "unknown_type", message: "x" } : { type: "reply", reqId: m.reqId, result: { sessions: [{ id: "side-1" }], projects: [], recentProjects: [] } };
    return { type: "reply", reqId: m.reqId, result: { ids: v } };
  });
  const answer = (r: unknown) => async (_m: unknown, reply: (r: unknown) => void) => reply(r);
  const deps = {
    assistantDir: join(root, "assistant"),
    sessions: fakeSessions(new Map(), {
      locate: async (id: string) => ((typeof o.located === "function" ? !o.located(id) : o.located === false) ? undefined : { cwd: id === "s-secret" ? SECRET : proj }),
      list: async () => ({ projects: o.projects ?? [proj, SECRET], sessions: [], worktrees: {}, recentProjects: [], permissionModes: [] }),
    }),
    real: (p: string) => p,
    sideOf: () => undefined,
    broadcast,
    clients: () => 2,
    claudeAccount: () => ({ kind: "default", envToken: false, cliLogin: true, ...o.account }),
    sides: { list: () => o.sides ?? [], sessionSide: new Map(Object.entries(o.known ?? {})), contested: new Set(o.contested ?? []), call: sideCall },
    catalogues: {
      all: [
        ...(o.openCode === undefined ? [] : [{ requests: { "opencode.status": answer(o.openCode) } }]),
        ...(o.codex ? [{ ...(o.codex.off && { off: () => ({ code: "engine_off", message: "off" }) }), requests: { "codex.status": answer(o.codex.status), "codex.account": answer({ account: o.codex.account }) } }] : []),
      ],
    },
  } as unknown as AssistantDeps;
  const tools = helpTools(deps, {} as never);
  const call = (name: string, args: Record<string, unknown> = {}) => tools.find((t) => t.name === name)!.run({ sessionId: "me", cwd: deps.assistantDir } as DaemonToolCtx, args) as Promise<any>;
  return { call, broadcast, sideCall };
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
  const open = (call: (n: string, a?: Record<string, unknown>) => Promise<any>, sessionId: string) => call("ui_open", { target: { kind: "session", sessionId } });
  it("opens a Side session by its bare or Side-prefixed id: the clients get the bare id, the reply names only the Side", async () => {
    for (const extra of [{ sideIds: { [SSH.id]: ["side-1"], [WSL.id]: [] } }, { known: { "side-1": SSH.id } }]) {
      const { call, broadcast, sideCall } = setup({ located: false, sides: [SSH, WSL], ...extra });
      for (const sessionId of ["side-1", "ssh:example-host:side-1", "SSH: example-host:side-1", "example-host:side-1", "SSH: EXAMPLE-HOST: side-1"]) {
        expect(await open(call, sessionId)).toEqual({ opened: 2, side: "SSH: example-host" });
        expect(broadcast).toHaveBeenLastCalledWith({ type: "assistant.open", target: { kind: "session", sessionId: "side-1" } });
      }
      if (extra.known) expect(sideCall).not.toHaveBeenCalled();
    }
  });
  it("a name shared by two Sides tries both: the session is found on the second", { tags: ["regression"] }, async () => {
    const SSH_DEV = { id: "ssh:dev", label: "SSH: dev", state: "ready" };
    const { call, broadcast } = setup({ located: false, sides: [SSH_DEV, WSL], sideIds: { [SSH_DEV.id]: [], [WSL.id]: ["side-1"] } });
    expect(await open(call, "dev:side-1")).toEqual({ opened: 2, side: "WSL: dev" });
    expect(broadcast).toHaveBeenLastCalledWith({ type: "assistant.open", target: { kind: "session", sessionId: "side-1" } });
    expect(await open(call, "wsl:dev:side-1")).toEqual({ opened: 2, side: "WSL: dev" });
    await expect(open(call, "ssh:dev:side-1")).rejects.toThrow("unknown project or session");
  });
  it("an unknown id stays unknown with or without a prefix, and nothing is broadcast", async () => {
    const { call, broadcast } = setup({ located: (id) => id === "loc-1", sides: [SSH, WSL], sideIds: { [SSH.id]: ["side-1"], [WSL.id]: [] } });
    for (const id of ["nope", "ssh:example-host:nope", "ssh:example-host:", "wsl:dev:side-1", "ssh:example-host:loc-1"]) await expect(open(call, id)).rejects.toThrow("unknown project or session");
    const silent = setup({ located: false, sides: [SSH], sideIds: { [SSH.id]: "silent" } });
    await expect(open(silent.call, "side-1")).rejects.toThrow("unknown project or session");
    expect(broadcast).not.toHaveBeenCalled();
    expect(silent.broadcast).not.toHaveBeenCalled();
  });
  it("a Side that is not running is named", async () => {
    const off = { ...SSH, state: "off" };
    await expect(open(setup({ located: false, sides: [off] }).call, "ssh:example-host:side-1")).rejects.toThrow(/SSH: example-host is not running/);
    await expect(open(setup({ located: false, sides: [off], known: { "side-1": SSH.id } }).call, "side-1")).rejects.toThrow(/SSH: example-host is not running/);
  });
  it("an id two Sides have is refused", async () => {
    for (const o of [{ sideIds: { [SSH.id]: ["side-1"], [WSL.id]: ["side-1"] } }, { contested: ["side-1"] }]) {
      const { call, broadcast } = setup({ located: false, sides: [SSH, WSL], ...o });
      await expect(open(call, "side-1")).rejects.toThrow(/More than one Side/);
      expect(broadcast).not.toHaveBeenCalled();
    }
  });
  it("an older Side without session.ids is asked for its list", async () => {
    const { call } = setup({ located: false, sides: [SSH], sideIds: { [SSH.id]: "old" } });
    expect(await open(call, "side-1")).toEqual({ opened: 2, side: "SSH: example-host" });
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
  it.each([
    ["missing", { status: { state: "missing", message: "Codex was not found." } }, { ok: false, detail: "Codex was not found.", fix: "Install Codex or set its path in Settings › Engines › Codex, or turn Codex off there." }],
    ["too old", { status: { state: "old", message: "Codex 0.1.0 is too old." } }, { ok: false, detail: "Codex 0.1.0 is too old.", fix: "Update Codex, or see its state in Settings › Engines › Codex." }],
    ["signed out", { status: { state: "running", version: "0.179.0" }, account: { state: "signedOut" } }, { ok: false, detail: "Codex 0.179.0 runs but is not signed in.", fix: "Sign in in Settings › Engines › Codex." }],
    ["signed in", { status: { state: "running", version: "0.179.0" }, account: { state: "chatgpt", email: "alice@example.com", plan: "plus" } }, { ok: true, detail: "Codex 0.179.0 runs and is signed in." }],
    ["on another provider", { status: { state: "running", version: "0.179.0" }, account: { state: "provider" } }, { ok: true, detail: "Codex 0.179.0 runs. Its model provider needs no login of Codex." }],
    ["not running", { status: { state: "stopped", version: "0.179.0" }, account: { state: "stopped" } }, { ok: true, detail: "Codex 0.179.0 is installed. Its login is checked once it runs." }],
    ["turned off", { status: { state: "missing" }, off: true as const }, undefined],
  ])("tells what Codex needs when it is %s, never with an e-mail", async (_what, codex, step) => {
    const r = byStep(await setup({ codex }).call("setup_check"));
    expect(r.codex).toEqual(step && { step: "codex", ...step });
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
