// @module-tag user-visible
// The Assistant's driving tools (docs/spec.md "Assistant: drive"): what it may start, send and manage, and how its prompts are marked.
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ASSISTANT_ORIGIN, type ListResult } from "@claude-ui/protocol";
import { afterAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ToolError, type DaemonToolCtx } from "../src/daemon-mcp.ts";
import { BackgroundRunningError } from "../src/engine.ts";
import type { AccessLevel } from "../src/assistant/access.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { driveTools } from "../src/assistant/drive.ts";
import { fakeSessions } from "./fake-sessions.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "drive-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const dir = (name: string) => {
  const p = join(root, name);
  mkdirSync(p, { recursive: true });
  return p;
};
const FULL = dir("full-app");
const STATUS = dir("status-app");
const NONE = dir("none-app");
const WT = dir(join("full-app", ".claude", "worktrees", "feature"));
const ME = "assistant-1";

type FakeSession = { id: string; state: string; mode?: string; works?: boolean };
function setup(o: { sessions?: Record<string, FakeSession & { cwd: string }>; links?: Record<string, Record<string, unknown>>; mode?: string; sendError?: string } = {}) {
  const levels: Record<string, AccessLevel> = { [FULL]: "full", [STATUS]: "none", [NONE]: "none", [WT]: "full" };
  const levelOf = (cwd: string): AccessLevel => levels[cwd] ?? "none";
  const access = {
    levelOf,
    need(cwd: string, project = cwd) {
      if (levelOf(cwd) !== "full") throw new ToolError(`No access to ${project}: call request_access and wait for the user's answer.`);
    },
  };
  const links: Record<string, Record<string, unknown>> = { ...o.links };
  const calls: Record<string, unknown[][]> = {};
  const rec = (name: string) => (...args: unknown[]) => ((calls[name] ??= []).push(args), undefined);
  const make = (f: FakeSession & { cwd: string }) => ({
    id: f.id,
    cwd: f.cwd,
    info: () => ({ state: f.state, model: "sonnet", effort: "high", permissionMode: f.mode ?? "default" }),
    isLive: () => true,
    live: () => true,
    untitled: () => false,
    working: () => !!f.works,
    interrupt: async () => ((calls.interrupt ??= []).push([f.id]), (f.state = "idle")),
    restartQuery: (...a: unknown[]) => {
      if (f.works) throw new BackgroundRunningError();
      rec("restartQuery")(...a);
    },
    setModel: async (m: string) => rec("setModel")(m),
    setEffort: async (m: string) => rec("setEffort")(m),
    setPermissionMode: async (m: string) => rec("setPermissionMode")(m),
    setAgent: async (m: string) => rec("setAgent")(m),
    rewind: async (...a: unknown[]) => rec("rewind")(...a),
  });
  const live = new Map<string, ReturnType<typeof make>>(Object.entries({ [ME]: { id: ME, cwd: join(root, "assistant"), state: "idle", mode: o.mode ?? "acceptEdits" }, ...o.sessions }).map(([id, f]) => [id, make(f)]));
  const list = async (): Promise<ListResult> =>
    ({ sessions: [], projects: [FULL, STATUS, NONE], worktrees: { [FULL]: [{ path: FULL, main: true }, { path: WT, main: false, branch: "feature" }] }, recentProjects: [], permissionModes: [] }) as unknown as ListResult;
  const sent: { id: string; text: string }[] = [];
  const created: { cwd: string; initial: unknown; engine?: string }[] = [];
  const owner = {
    title: async () => "Fix login",
    rename: vi.fn(async () => {}),
    archive: vi.fn(async () => {}),
    fork: vi.fn(async () => ({ id: "forked-1" })),
  };
  const deps = {
    assistantDir: join(root, "assistant"),
    sessions: fakeSessions(live, {
      find: async (id: string) => live.get(id),
      locate: async (id: string) => {
        const s = live.get(id);
        return s && { cwd: s.cwd, live: s };
      },
      list,
      prompt: async (s: { id: string }, text: string) => (sent.push({ id: s.id, text }), o.sendError ? { code: "session_busy", message: o.sendError } : undefined),
      create: async (cwd: string, initial: unknown, engine?: string) => {
        created.push({ cwd, initial, engine });
        const s = make({ id: "new-1", cwd, state: "idle" });
        live.set("new-1", s);
        return s;
      },
      remove: vi.fn(async (id: string) => (live.get(id)?.info().state === "running" ? { code: "session_running", message: "stop" } : undefined)),
    }),
    links: {
      get: (id: string) => links[id],
      set: (id: string, patch: Record<string, unknown>) => void (links[id] = { ...links[id], ...patch }),
    },
    real: (p: string) => p,
    sideOf: () => undefined,
    broadcast: vi.fn(),
    cancelContinue: (id: string) => void rec("cancelContinue")(id),
    models: () => [
      { value: "default", supportsAutoMode: true },
      { value: "sonnet", supportsAutoMode: true },
      { value: "haiku", supportsAutoMode: false },
    ],
    catalogues: { ownerOf: () => owner, byName: () => owner },
  } as unknown as AssistantDeps;
  const tools = driveTools(deps, access as never);
  const call = (name: string, args: Record<string, unknown> = {}, ctx: Partial<DaemonToolCtx> = {}) => tools.find((t) => t.name === name)!.run({ sessionId: ME, cwd: join(root, "assistant"), ...ctx }, args) as Promise<any>;
  return { call, tools, links, sent, created, calls, owner, deps };
}
const target = (id: string, cwd: string, state = "idle") => ({ [id]: { id, cwd, state } });

describe("session_send", () => {
  it("marks the prompt as the Assistant's, links the session, and says queued when it steers a running turn", async () => {
    const { call, sent, links } = setup({ sessions: { ...target("a", FULL), ...target("b", WT, "running") } });
    expect(await call("session_send", { sessionId: "a", text: "run the tests" })).toEqual({ sessionId: "a", queued: false });
    expect(await call("session_send", { sessionId: "b", text: "also lint" })).toEqual({ sessionId: "b", queued: true });
    expect(sent).toEqual([
      { id: "a", text: `${ASSISTANT_ORIGIN}run the tests` },
      { id: "b", text: `${ASSISTANT_ORIGIN}also lint` },
    ]);
    expect(links.a).toMatchObject({ assistantId: ME });
    expect(links.b).toMatchObject({ assistantId: ME });
  });
  it("refuses Status, None, Assistant and Aside targets, and auto-mode commands", async () => {
    const { call, sent } = setup({ sessions: { ...target("s", STATUS), ...target("n", NONE), ...target("m", FULL), ...target("x", FULL), ...target("c", FULL) }, links: { m: { assistant: true }, x: { ownerId: "c" } } });
    await expect(call("session_send", { sessionId: "s", text: "hi" })).rejects.toThrow("call request_access");
    await expect(call("session_send", { sessionId: "n", text: "hi" })).rejects.toThrow("call request_access");
    await expect(call("session_send", { sessionId: "m", text: "hi" })).rejects.toThrow("unknown project or session");
    await expect(call("session_send", { sessionId: "x", text: "hi" })).rejects.toThrow("unknown project or session");
    await expect(call("session_send", { sessionId: "c", text: "/auto-mode-eval" })).rejects.toThrow();
    expect(sent).toEqual([]);
  });
});

it("each tool that changes a session is refused with the reason while its engine is off; a stop is not", async () => {
  const { call, sent, owner, calls, deps } = setup({ sessions: target("a", FULL) });
  Object.assign(owner, { off: () => ({ code: "engine_off", message: "Codex is turned off in Settings › Engines." }) });
  for (const [tool, args] of Object.entries({ session_send: { text: "go" }, session_command: { command: "/compact" }, session_configure: { mode: "plan" }, session_fork: {}, session_rename: { title: "x" }, session_archive: { archived: true }, session_delete: {} }))
    await expect(call(tool, { sessionId: "a", ...args }), tool).rejects.toThrow("Codex is turned off in Settings › Engines.");
  expect(sent).toEqual([]);
  expect(calls).toEqual({});
  for (const f of [owner.rename, owner.archive, owner.fork, deps.sessions.remove]) expect(f).not.toHaveBeenCalled();
  await call("session_interrupt", { sessionId: "a" });
});

describe("session_send, regression: the driven session's state", () => {
  it("cancels a scheduled automatic continue, as a user's send does", async () => {
    const { call, calls } = setup({ sessions: target("a", FULL) });
    await call("session_send", { sessionId: "a", text: "go" });
    expect(calls.cancelContinue).toEqual([["a"]]);
  });
  it("links the session only when the prompt was taken", async () => {
    const { call, links } = setup({ sessions: target("a", FULL), sendError: "Quick compact running" });
    await expect(call("session_send", { sessionId: "a", text: "go" })).rejects.toThrow("Not sent: Quick compact running");
    expect(links.a).toBeUndefined();
  });
  it("refuses hidden OpenCode fork and inline sessions like Asides", async () => {
    const { call, sent } = setup({ sessions: { ...target("f", FULL), ...target("i", FULL) }, links: { f: { forkOf: { sessionId: "p", callId: "c", prefix: 0 } }, i: { inlineOf: { sessionId: "p", callId: "c" } } } });
    await expect(call("session_send", { sessionId: "f", text: "x" })).rejects.toThrow("unknown project or session");
    await expect(call("session_send", { sessionId: "i", text: "x" })).rejects.toThrow("unknown project or session");
    expect(sent).toEqual([]);
  });
});

describe("session_command", () => {
  it("sends the slash command bare (a prefix would stop the CLI reading it) and still links the session; auto-mode commands are refused", async () => {
    const { call, sent, links } = setup({ sessions: target("a", FULL) });
    await call("session_command", { sessionId: "a", command: "compact", args: "keep the plan" });
    expect(sent).toEqual([{ id: "a", text: "/compact keep the plan" }]);
    expect(links.a).toMatchObject({ assistantId: ME });
    await expect(call("session_command", { sessionId: "a", command: "auto-mode-eval" })).rejects.toThrow("decision log");
  });
});

describe("session_start", () => {
  it("starts in a Full project with the origin prefix, links and watches it, and caps the mode (bypass becomes auto)", async () => {
    const { call, sent, created, links } = setup({ mode: "bypassPermissions" });
    const r = await call("session_start", { project: "full-app", prompt: "fix it" });
    expect(r).toMatchObject({ sessionId: "new-1", cwd: FULL, project: "full-app", mode: "auto", watched: true });
    expect(created[0]).toMatchObject({ cwd: FULL, initial: { permissionMode: "auto" }, engine: "claude" });
    expect(sent).toEqual([{ id: "new-1", text: `${ASSISTANT_ORIGIN}fix it` }]);
    expect(links["new-1"]).toEqual({ assistantId: ME, watchedBy: ME });
  });
  it("starts in a linked worktree by name, without watching when asked; auto falls back to default for a model without it", async () => {
    const { call, links, created } = setup({ mode: "auto" });
    const r = await call("session_start", { worktree: "feature", prompt: "go", watch: false, model: "haiku" });
    expect(r).toMatchObject({ cwd: WT, mode: "default", watched: false });
    expect(r.modeNote).toContain("auto is not available");
    expect(created[0]!.cwd).toBe(WT);
    expect(links["new-1"]).toEqual({ assistantId: ME });
  });
  it("refuses a Status or hidden project, an unknown model and a missing or double target", async () => {
    const { call, created } = setup();
    await expect(call("session_start", { project: "status-app", prompt: "x" })).rejects.toThrow("call request_access");
    await expect(call("session_start", { project: "none-app", prompt: "x" })).rejects.toThrow("call request_access");
    await expect(call("session_start", { cwd: root, prompt: "x" })).rejects.toThrow("unknown project or session");
    await expect(call("session_start", { project: "full-app", prompt: "x", model: "nope" })).rejects.toThrow("Unknown model");
    await expect(call("session_start", { prompt: "x" })).rejects.toThrow("exactly one");
    await expect(call("session_start", { project: "full-app", cwd: FULL, prompt: "x" })).rejects.toThrow("exactly one");
    expect(created).toEqual([]);
  });
  it("refuses a cwd that is not a folder or is a subfolder, and links nothing when the first prompt fails", async () => {
    const { call, created } = setup();
    mkdirSync(join(FULL, "src"), { recursive: true });
    await expect(call("session_start", { cwd: join(FULL, "src"), prompt: "x" })).rejects.toThrow(/Start in the project or one of its worktrees/);
    await expect(call("session_start", { cwd: join(FULL, "gone"), prompt: "x" })).rejects.toThrow(`Not a folder on this computer: ${join(FULL, "gone")}`);
    expect(created).toEqual([]);
    const f = setup({ sendError: "nope" });
    await expect(f.call("session_start", { project: "full-app", prompt: "x" })).rejects.toThrow("first prompt failed: nope");
    expect(f.links["new-1"]).toBeUndefined();
  });
  it("starts no Codex session that could only read: Don't ask of the Assistant itself is refused", async () => {
    const { call, created } = setup({ mode: "dontAsk" });
    await expect(call("session_start", { project: "full-app", prompt: "x", engine: "codex" })).rejects.toThrow("A Codex session in dontAsk could only read.");
    expect(created).toEqual([]);
  });
  it("never offers bypassPermissions or dontAsk", () => {
    const { tools } = setup();
    const shape = tools.find((t) => t.name === "session_start")!.shape as unknown as { mode: { safeParse: (v: unknown) => { success: boolean } } };
    expect(shape.mode.safeParse("bypassPermissions").success).toBe(false);
    expect(shape.mode.safeParse("dontAsk").success).toBe(false);
    expect(shape.mode.safeParse("plan").success).toBe(true);
  });
});

describe("management tools", () => {
  it("interrupt and close stop a running turn; close drops the CLI", async () => {
    const { call, calls } = setup({ sessions: target("a", FULL, "running") });
    expect(await call("session_interrupt", { sessionId: "a" })).toEqual({ state: "idle" });
    const r = setup({ sessions: target("b", FULL, "running") });
    expect(await r.call("session_close", { sessionId: "b" })).toEqual({ closed: true });
    expect(r.calls.interrupt).toEqual([["b"]]);
    expect(r.calls.restartQuery).toEqual([[]]);
    expect(calls.interrupt).toEqual([["a"]]);
  });
  it("session_close refuses while background work runs (GH-146)", { tags: ["regression"] }, async () => {
    const { call, calls } = setup({ sessions: { b: { id: "b", cwd: FULL, state: "idle", works: true } } });
    await expect(call("session_close", { sessionId: "b" })).rejects.toThrow(/^Not closed: Background work/);
    expect(calls.restartQuery).toBeUndefined();
  });
  it("configure sets what is given; rewind and rename and archive and fork reach the session or its Engine", async () => {
    const { call, calls, owner, links } = setup({ sessions: target("a", FULL) });
    await call("session_configure", { sessionId: "a", model: "haiku", effort: "low", mode: "plan" });
    expect(calls.setModel).toEqual([["haiku"]]);
    expect(calls.setEffort).toEqual([["low"]]);
    expect(calls.setPermissionMode).toEqual([["plan"]]);
    await call("session_rewind", { sessionId: "a", userMessageId: "u1", mode: "both" });
    expect(calls.cancelContinue).toEqual([["a"]]);
    expect(calls.rewind).toEqual([["u1", "both"]]);
    expect(await call("session_rename", { sessionId: "a", title: "New name" })).toEqual({ title: "New name" });
    expect(owner.rename).toHaveBeenCalledWith("a", FULL, "New name");
    await call("session_archive", { sessionId: "a", archived: true });
    expect(owner.archive).toHaveBeenCalledWith("a", FULL, true);
    expect(await call("session_fork", { sessionId: "a" })).toEqual({ sessionId: "forked-1" });
    // The fork starts with its source's settings (as session.fork does) and is linked to the Assistant.
    expect(links["forked-1"]).toEqual({ assistantId: ME, model: "sonnet", permissionMode: "default", effort: "high" });
  });
  it("delete refuses a running session and deletes an idle one", async () => {
    const { call } = setup({ sessions: { ...target("a", FULL, "running"), ...target("b", FULL) } });
    await expect(call("session_delete", { sessionId: "a" })).rejects.toThrow("interrupt it first");
    expect(await call("session_delete", { sessionId: "b" })).toEqual({ deleted: true });
  });
  it("a session of a project without access cannot be managed", async () => {
    const { call, owner } = setup({ sessions: target("s", STATUS) });
    await expect(call("session_rename", { sessionId: "s", title: "x" })).rejects.toThrow("call request_access");
    await expect(call("session_delete", { sessionId: "s" })).rejects.toThrow("call request_access");
    expect(owner.rename).not.toHaveBeenCalled();
  });
  it("ask tools name the session in their card title", async () => {
    const { tools } = setup({ sessions: target("a", FULL) });
    const t = (n: string) => tools.find((x) => x.name === n)!;
    expect(await t("session_send").title!({ sessionId: ME, cwd: "" }, { sessionId: "a", text: "run  the\ntests" })).toBe('Send to "Fix login": run the tests');
    expect(await t("session_delete").title!({ sessionId: ME, cwd: "" }, { sessionId: "a" })).toBe('Delete session "Fix login"');
    expect(await t("session_start").title!({ sessionId: ME, cwd: "" }, { project: "full-app", prompt: "fix it" })).toBe("Start session in full-app: fix it");
    expect(tools.filter((x) => x.permission === "ask").map((x) => x.name).sort()).toEqual(["session_command", "session_configure", "session_delete", "session_fork", "session_rewind", "session_send", "session_start"]);
  });
});

describe("session_send to many sessions (GH-1288)", () => {
  const two = () => setup({ sessions: { ...target("a", FULL), ...target("b", WT, "running"), ...target("n", NONE) } });
  it("sends one text to each listed session; one refused session does not stop the others", async () => {
    const { call, sent, links } = two();
    expect(await call("session_send", { sessionIds: ["a", "n", "b"], text: "rebase" })).toEqual({
      results: [
        { sessionId: "a", ok: true, queued: false },
        { sessionId: "n", ok: false, error: expect.stringContaining("call request_access") },
        { sessionId: "b", ok: true, queued: true },
      ],
    });
    expect(sent).toEqual([{ id: "a", text: `${ASSISTANT_ORIGIN}rebase` }, { id: "b", text: `${ASSISTANT_ORIGIN}rebase` }]);
    expect(links.a).toMatchObject({ assistantId: ME });
    expect(links.b).toMatchObject({ assistantId: ME });
    expect(links.n).toBeUndefined();
  });
  it("messages send each session its own text, in order", async () => {
    const { call, sent } = two();
    const r = await call("session_send", { messages: [{ sessionId: "a", text: "one" }, { sessionId: "b", text: "two" }] });
    expect(r.results.map((x: { ok: boolean }) => x.ok)).toEqual([true, true]);
    expect(sent.map((x) => x.text)).toEqual([`${ASSISTANT_ORIGIN}one`, `${ASSISTANT_ORIGIN}two`]);
  });
  it("unticked sessions of the user's card edit come back as unticked and get nothing", async () => {
    const { call, sent, tools } = two();
    const card = await tools.find((x) => x.name === "session_send")!.batch!({ sessionId: ME, cwd: "" }, { sessionIds: ["a", "b"], text: "x" });
    expect(card!.token).toEqual(expect.any(String));
    expect(await call("session_send", { sessionIds: ["a"], text: "x", unticked: ["b"], untickedToken: card!.token })).toEqual({
      results: [{ sessionId: "a", ok: true, queued: false }, { sessionId: "b", ok: false, error: "Unticked by the user." }],
    });
    expect(sent.map((x) => x.id)).toEqual(["a"]);
    // The token is used once.
    expect((await call("session_send", { sessionIds: ["a"], text: "x", unticked: ["b"], untickedToken: card!.token })).results).toHaveLength(1);
  });
  it("an unticked list the model sets itself is ignored: no card token, or a made-up one", { tags: ["regression"] }, async () => {
    const { call, sent } = two();
    expect((await call("session_send", { sessionIds: ["a", "b"], text: "x", unticked: ["b"] })).results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true]);
    expect((await call("session_send", { sessionIds: ["a", "b"], text: "x", unticked: ["b"], untickedToken: "guess" })).results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true]);
    expect(sent.map((x) => x.id)).toEqual(["a", "b", "a", "b"]);
  });
  it("one session twice in messages is refused before anything is sent", { tags: ["regression"] }, async () => {
    const { call, sent } = two();
    await expect(call("session_send", { messages: [{ sessionId: "a", text: "one" }, { sessionId: "b", text: "x" }, { sessionId: "a", text: "two" }] })).rejects.toThrow("Session a is listed twice in messages: put its texts in one message.");
    expect(sent).toEqual([]);
  });
  it("needs exactly one of sessionId, sessionIds or messages, and text where it belongs; a listed-twice id is refused", async () => {
    const { call } = two();
    const one = "Give exactly one of sessionId, sessionIds or messages.";
    await expect(call("session_send", { text: "x" })).rejects.toThrow(one);
    await expect(call("session_send", { sessionId: "a", sessionIds: ["b"], text: "x" })).rejects.toThrow(one);
    await expect(call("session_send", { messages: [{ sessionId: "a", text: "x" }], text: "y" })).rejects.toThrow("text goes inside each message");
    await expect(call("session_send", { sessionIds: ["a"] })).rejects.toThrow("text is required.");
    const r = await call("session_send", { sessionIds: ["a", "a"], text: "x" });
    expect(r.results[1]).toEqual({ sessionId: "a", ok: false, error: "Listed twice." });
  });
  it("the card lists one row per session and the title counts them", async () => {
    const { tools } = two();
    const t = tools.find((x) => x.name === "session_send")!;
    const c = { sessionId: ME, cwd: "" };
    expect(await t.batch!(c, { sessionIds: ["a", "zz"], text: "go" })).toEqual({ key: "sessionIds", token: expect.any(String), rows: [{ id: "a", label: "Fix login" }, { id: "zz", label: "zz" }] });
    expect(await t.batch!(c, { messages: [{ sessionId: "a", text: "do  this" }] })).toEqual({ key: "messages", token: expect.any(String), rows: [{ id: "a", label: "Fix login", detail: "do this" }] });
    expect(await t.batch!(c, { sessionId: "a", text: "go" })).toBeUndefined();
    expect(await t.title!(c, { sessionIds: ["a", "b"], text: "go" })).toBe("Send to 2 sessions: go");
    expect(await t.title!(c, { messages: [{ sessionId: "a", text: "x" }, { sessionId: "b", text: "y" }] })).toBe("Send to 2 sessions");
  });
  it("refuses more than 20 sessions with a clear message", () => {
    const { tools } = two();
    const r = z.object(tools.find((x) => x.name === "session_send")!.shape).safeParse({ sessionIds: Array(21).fill("a"), text: "x" });
    expect(r.success).toBe(false);
    expect(r.error!.issues[0]!.message).toBe("At most 20 sessions per call: split the list.");
  });
  it("delete, rewind, fork, command, start and configure stay one target per call", () => {
    const { tools } = two();
    for (const n of ["session_delete", "session_rewind", "session_fork", "session_command", "session_start", "session_configure"]) {
      const keys = Object.keys(tools.find((x) => x.name === n)!.shape);
      expect(keys.filter((k) => ["sessionIds", "messages", "projects"].includes(k))).toEqual([]);
    }
  });
});
