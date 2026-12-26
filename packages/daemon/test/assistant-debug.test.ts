// @module-tag user-visible
// The Assistant's logs_read, health and feedback_draft tools (docs/spec.md "Assistant: debug and feedback"): what is redacted and what never leaves a project without access.
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { ToolError, type DaemonToolCtx } from "../src/daemon-mcp.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { debugTools } from "../src/assistant/debug.ts";

const HOME = homedir();
const ctx = { sessionId: "me", cwd: "/cfg/assistant" } as DaemonToolCtx;
const SECRET = "tok-1234567890-abcdef";

function setup(o: { lines?: string[]; levels?: Record<string, "full" | "none">; stale?: string; live?: boolean } = {}) {
  const lines = o.lines ?? [];
  const levels = o.levels ?? { "/work/open": "full", "/work/closed": "none", [`${HOME}/work/closed2`]: "none" };
  const deps = {
    assistantDir: "/cfg/assistant",
    logs: { lines: (n?: number) => (n ? lines.slice(-n) : lines.slice()) },
    secretValues: () => [SECRET],
    buildInfo: { version: "1.2.3", stale: () => o.stale },
    sessions: new Map(o.live === false ? [] : [["me", { claudeQuery: () => ({}) }]]),
    projects: { list: () => Object.keys(levels) },
    worktreesOf: async (p: string) => (p === "/work/closed" ? [{ name: "wt", path: "/wt/closed-wt", branch: "x" }] : []),
    catalogues: { all: [{ entry: () => ({ engine: "claude" }), requests: undefined }, { entry: () => ({ engine: "codex" }), off: () => ({ code: "engine_off", message: "off" }) }, { entry: () => ({ engine: "opencode" }), requests: { "opencode.status": async (_m: unknown, reply: (r: unknown) => void) => reply({ state: "missing", message: `not found in ${HOME}/bin` }) } }] },
    sides: { list: () => [{ id: "local", label: "Mac", state: "ready" }, { id: "ssh:box", label: "buildbox.internal", state: "error", message: "ssh buildbox.internal failed" }] },
    config: { mcp: async () => ({ servers: [{ name: "s1", status: "connected" }] }) },
  } as unknown as AssistantDeps;
  const access = { levelOf: (p: string) => levels[p] ?? "none", need: () => {} } as never;
  const tools = debugTools(deps, access);
  const call = (name: string, args: Record<string, unknown> = {}) => tools.find((t) => t.name === name)!.run(ctx, args) as Promise<any>;
  return { call, tools };
}

describe("logs_read", () => {
  it("returns the last lines redacted and drops lines that name a project without access", async () => {
    const { call } = setup({
      lines: [
        `2026-01-01T00:00:00Z log opened ${HOME}/code/app by alice@corp.test from 10.1.2.3`,
        "log session x: cwd /work/closed/src/billing.ts changed",
        "log worktree /wt/closed-wt/readme read",
        `log auth Bearer abcdefghijklmnop and ${SECRET} and https://user:pw@host.test/x and #token=zzzz1234`,
        "log connect buildbox.internal ok",
        "log fine /work/open/a.ts",
        "2026-01-01T00:00:00Z log █▀▀▀▀▀█ ▄▀▄▀ █▀▀▀▀▀█",
      ],
    });
    const r = await call("logs_read", {});
    const text = r.lines.join("\n");
    expect(text).not.toContain(HOME);
    expect(text).toContain("~/code/app");
    expect(text).not.toContain("alice@corp.test");
    expect(text).toContain("alice@example.com");
    expect(text).not.toContain("10.1.2.3");
    expect(text).not.toContain("closed");
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("abcdefghijklmnop");
    expect(text).not.toContain("user:pw");
    expect(text).not.toContain("zzzz1234");
    expect(text).not.toContain("buildbox.internal");
    expect(text).toContain("/work/open/a.ts");
    expect(text).not.toMatch(/[█▀▄]/);
    expect(r.omitted).toBe(2);
  });

  it("caps lines at 500 (default 100) and filters by grep", async () => {
    const lines = Array.from({ length: 700 }, (_, i) => `log line ${i}`);
    const { call } = setup({ lines });
    expect((await call("logs_read", {})).lines).toHaveLength(100);
    expect((await call("logs_read", { lines: 500 })).lines).toHaveLength(500);
    expect((await call("logs_read", { grep: "line 69", lines: 500 })).lines).toEqual(["log line 69", ...Array.from({ length: 10 }, (_, i) => `log line 69${i}`)]);
    await expect(call("logs_read", { grep: "(" })).rejects.toBeInstanceOf(ToolError);
  });
});

describe("health", () => {
  it("reports versions, engines, sides and MCP servers without hostnames or home paths", async () => {
    const { call } = setup({ stale: "restart to use the new build" });
    const r = await call("health");
    expect(r.version).toBe("1.2.3");
    expect(r.staleNote).toBe("restart to use the new build");
    expect(r.engines).toEqual([{ engine: "claude" }, { engine: "opencode", state: "missing", message: "not found in ~/bin" }]);
    expect(r.sides).toEqual([{ state: "error", message: "ssh host failed" }]);
    expect(r.mcp).toEqual({ servers: [{ name: "s1", status: "connected" }] });
    expect(JSON.stringify(r)).not.toContain(HOME);
  });

  it("does not start Claude just to list MCP servers", async () => {
    const { call } = setup({ live: false });
    expect((await call("health")).mcp).toMatchObject({ note: expect.stringContaining("Not checked") });
  });
});

describe("feedback_draft", () => {
  it("builds the GitHub new-issue URL of this repo with the title and body, with diagnostics redacted", async () => {
    const { call } = setup({ lines: [`log opened ${HOME}/code/app by alice@corp.test`, `log token ${SECRET}`] });
    const r = await call("feedback_draft", { kind: "bug", title: "Sidebar is slow", body: `Seen in ${HOME}/code/app, mail bob@corp.test` });
    const u = new URL(r.url);
    expect(`${u.origin}${u.pathname}`).toBe("https://github.com/cuonghuunguyen/claude-code-ui/issues/new");
    expect(u.searchParams.get("title")).toBe("Sidebar is slow");
    expect(u.searchParams.get("labels")).toBe("bug");
    const body = u.searchParams.get("body")!;
    expect(body).toBe(r.body);
    expect(body).toContain("Seen in ~/code/app, mail alice@example.com");
    expect(body).toContain("1.2.3");
    expect(body).toContain("engines: claude, opencode");
    expect(body).not.toContain("[object");
    expect(body).not.toContain(HOME);
    expect(body).not.toContain("corp.test");
    expect(body).not.toContain(SECRET);
    expect(r.title).toBe("Sidebar is slow");
  });

  it("leaves out diagnostics on request and marks a feature request", async () => {
    const { call } = setup({ lines: ["log something"] });
    const r = await call("feedback_draft", { kind: "feature", title: "Idea", body: "Please add X", diagnostics: false });
    expect(r.body).toBe("Please add X");
    expect(new URL(r.url).searchParams.get("labels")).toBe("enhancement");
  });

  it("never carries content of a project without access, not from the logs and not from the text", async () => {
    const { call } = setup({ lines: ["log read /work/closed/secret.ts", "log read /work/open/ok.ts"] });
    const r = await call("feedback_draft", { kind: "bug", title: "Crash in /work/closed/src", body: "See /work/closed/src/a.ts and /work/open/b.ts" });
    expect(`${r.title}\n${r.body}\n${r.url}`).not.toMatch(/closed|secret/);
    expect(r.body).toContain("/work/open/b.ts");
    expect(r.body).toContain("<project>");
    expect(r.body).toContain("/work/open/ok.ts");
  });

  it("also hides a closed project written home-relative (~/...)", async () => {
    const { call } = setup({ lines: ["log read ~/work/closed2/secret.ts", `log read ${HOME}/work/closed2/x.ts`, "log ssh bob@devbox: refused"] });
    const r = await call("feedback_draft", { kind: "bug", title: "t", body: "see ~/work/closed2/src/billing.ts" });
    expect(`${r.body}${r.url}`).not.toMatch(/closed2|billing|secret|bob|devbox/);
    expect(r.body).toContain("<project>");
  });

  it("survives emoji at a cut and a diagnostics block that alone is over the limit", async () => {
    const { call } = setup({ lines: ["log 😀".repeat(900), `log half ${"😀".slice(0, 1)} emoji`] });
    const big = await call("feedback_draft", { kind: "bug", title: "😀".repeat(300), body: "😀".repeat(5000) });
    expect(big.url.length).toBeLessThanOrEqual(6000);
    expect(() => decodeURIComponent(new URL(big.url).search.slice(1).replace(/&/g, ""))).not.toThrow();
    const huge = setup({ stale: "s".repeat(7000) });
    const r = await huge.call("feedback_draft", { kind: "bug", title: "t", body: "hello" });
    expect(r.url.length).toBeLessThanOrEqual(6000);
    expect(r.truncated).toBe(true);
  });

  it("cuts the body so the whole URL stays within 6000 characters", async () => {
    const { call } = setup({ lines: Array.from({ length: 50 }, (_, i) => `log ${"é".repeat(60)} ${i}`) });
    const r = await call("feedback_draft", { kind: "bug", title: "Big", body: "ü".repeat(4000) });
    expect(r.url.length).toBeLessThanOrEqual(6000);
    expect(r.truncated).toBe(true);
    expect(new URL(r.url).searchParams.get("body")).toBe(r.body);
  });
});
