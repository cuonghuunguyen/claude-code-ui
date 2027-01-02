// @module-tag user-visible
// @module-tag slow
// OpenCode prompting over the daemon's WebSocket: a real daemon, the fake `opencode` binary, scripted turns cut from a real recording (fixtures/opencode/turn-*.json).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { QUESTION_ANSWER, TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type Part, type ServerMessage } from "@claude-ui/protocol";
import { createProjects } from "../src/projects.ts";
import { createSettings } from "../src/settings.ts";
import { createDaemon } from "../src/server.ts";
import { mcpName, type Rule } from "../src/opencode-engine.ts";
import { blockMessage, classifierDir } from "../src/opencode-auto-mode.ts";
import { createDecisionLog, logDir, readDecisionLog } from "../src/auto-mode-log.ts";
import { blockCategory } from "../src/auto-mode-prompt.ts";
import { markdownStylePluginDir, markdownStyleSystem } from "../src/markdown-style.ts";
import { visualizePluginDir, visualizeSystem } from "../src/visualize.ts";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { calls, fakeQuery } from "./fake-query.ts";
import { DETACHED_RESULT } from "../src/coordinator-question.ts";

// Auto mode's classifier call (oneShot1) is faked here (the e2e scenario covers the real call, GH-1195).
const classifier = vi.hoisted(() => ({ reply: undefined as undefined | (() => string | Promise<string>), calls: [] as { text: string; system: string; title?: string; model: string; cwd: string }[] }));
vi.mock("../src/opencode-oneshot.ts", async (orig) => {
  const actual = await orig<typeof import("../src/opencode-oneshot.ts")>();
  return { ...actual, oneShot1: (...a: Parameters<typeof actual.oneShot1>) => (classifier.reply ? (classifier.calls.push(a[1]), Promise.resolve(classifier.reply())) : actual.oneShot1(...a)) };
});

// Auto mode's classifier folder lives in the config dir: never the real one.
const isolateConfig = () => {
  vi.stubEnv("XDG_CONFIG_HOME", mkdtempSync(join(tmpdir(), "auto-cfg-")));
  cleanups.push(() => vi.unstubAllEnvs());
};

const BIN = fileURLToPath(new URL("./fixtures/opencode/fake-opencode-bin.mjs", import.meta.url));
const turn = (name: string) => fileURLToPath(new URL(`./fixtures/opencode/turn-${name}.json`, import.meta.url));
const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const until = async (cond: () => boolean, ms = 8000) => {
  for (let i = 0; i < ms / 25 && !cond(); i++) await new Promise((r) => setTimeout(r, 25));
  expect(cond()).toBe(true);
};
/** The first request of a boot waits for the daemon to spawn the fake OpenCode, a process start that takes seconds on Windows under load: replies are bounded by the test timeout, not by 8 s. */
const REPLY_MS = process.platform === "win32" ? 60_000 : 8000;
const TEST_MS = process.platform === "win32" ? 90_000 : 30_000;
const lastOf = <T,>(a: T[], f: (x: T) => boolean): T | undefined => [...a].reverse().find(f);
/** The warnings of a turn OpenCode ended on its own (GH-682). */
const abortNotices = (s: { parts: () => Part[] }) => s.parts().filter((p) => p.type === "notice" && p.id.includes(":aborted:")) as Extract<Part, { type: "notice" }>[];
const cleanups: (() => void)[] = [];
/** A rule block without the rules of the session's own claude-ui tools: every session has that server (Scheduled tasks). */
const noOwnTools = <T extends { permission: string }>(rules: T[]) => rules.filter((r) => !/^claude-ui-\w+_/.test(r.permission));
afterEach(() => cleanups.splice(0).forEach((c) => c()));

type Boot = Awaited<ReturnType<typeof boot>>;
async function boot(o: { /** Gives the daemon an Assistant folder under the root (never the real config dir). */ assistant?: boolean; script?: string[]; allowBypass?: boolean; data?: object; root?: string; env?: Record<string, string>; autoContinue?: { graceMs?: number; gapMs?: number; retryMs?: number }; scheduler?: { everyMs: number; now: () => number } } = {}) {
  const root = o.root ?? realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
  const project = join(root, "project");
  mkdirSync(project, { recursive: true });
  const logFile = join(root, "fake.log");
  const dataFile = join(root, "data.json");
  writeFileSync(dataFile, JSON.stringify({ sessions: [], messages: {}, ...o.data }));
  const env: Record<string, string> = { FAKE_OPENCODE_LOG: logFile, FAKE_OPENCODE_DATA: dataFile, FAKE_OPENCODE_SCRIPT: (o.script ?? []).map(turn).join(","), ...o.env };
  // Terminal access (GH-709) attaches a second MCP server to every session: off here; "OpenCode claude-ui tools" turns it on.
  const appSettings = createSettings();
  appSettings.set({ terminalAccess: { enabled: false }, inlineTask: { enabled: false }, fork: { enabled: false } } as never);
  const assistantDir = o.assistant ? join(root, "assistant") : undefined;
  const http = createDaemon({
    webRoot: root,
    roots: [root],
    ...(assistantDir && { assistantDir }),
    query: fakeQuery as never,
    token,
    projects: (() => {
      const p = createProjects();
      p.open(project);
      return p;
    })(),
    appSettings,
    settingsFile: join(root, "sessions.json"),
    claudeDir: join(root, "claude"),
    projectsDir: join(root, "claude", "projects"),
    uploadSweepMs: 0,
    autoContinue: o.autoContinue,
    scheduler: o.scheduler,
    // No transcript scan of the real ~/.claude (history defaults to the SDK's, which ignores projectsDir): on a machine with many projects every session.list scanned thousands of folders and the tests timed out under load.
    history: { listSessions: (async () => []) as never, getSessionInfo: (async () => undefined) as never, getSessionMessages: (async () => []) as never },
    allowBypass: o.allowBypass,
    // session.list budget: no wait for the model list (fakeQuery has none) and a short wait for OpenCode, whose start (seconds under load) the helpers wait for themselves.
    modelListWaitMs: 0,
    opencode: { command: [process.execPath, BIN], env: () => env, listWaitMs: 500 },
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const port = (http.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once("open", r));
  let n = 0;
  const request = async (msg: object) => {
    const reqId = `r${++n}`;
    ws.send(JSON.stringify({ ...msg, reqId }));
    await until(() => inbox.some((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId), REPLY_MS);
    return inbox.find((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId) as { type: "reply"; result: any } | { type: "error"; code: string; message: string };
  };
  const ok = async (msg: object) => {
    const r = await request(msg);
    if (r.type === "error") throw new Error(`${r.code}: ${r.message}`);
    return r.result;
  };
  const log = () => {
    try {
      return readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>);
    } catch {
      return [];
    }
  };
  const requests = (method: string, path: RegExp | string) => log().filter((l) => l.type === "request" && l.method === method && (typeof path === "string" ? l.path === path : path.test(l.path)));
  const fake = async (path: string, body: object = {}) => {
    const port = log().find((l) => l.type === "start")!.port;
    await fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", body: JSON.stringify(body) });
  };
  cleanups.push(() => (ws.close(), http.close()));
  /** A new OpenCode session, subscribed. */
  const open = async (engineOpts: object = {}) => {
    const id: string = (await ok({ type: "session.create", cwd: project, engine: "opencode", ...engineOpts })).session.id;
    await ok({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    const parts = () => inbox.filter((m): m is Extract<ServerMessage, { type: "event" }> => m.type === "event" && m.sessionId === id).map((m) => m.part);
    const last = (partId: string) => lastOf(parts(), (p) => p.id === partId) as any;
    const find = <T extends Part["type"]>(type: T, test: (p: Extract<Part, { type: T }>) => boolean = () => true) => lastOf(parts(), (p) => p.type === type && test(p as never)) as Extract<Part, { type: T }> | undefined;
    const states = () => parts().filter((p) => p.type === "session_state").map((p) => (p as { state: string }).state);
    return { id, parts, last, find, states, prompt: (text: string, images?: string[]) => ok({ type: "session.prompt", sessionId: id, text, images }) };
  };
  return { root, project, assistantDir: assistantDir!, http, ws, inbox, request, ok, log, requests, fake, open };
}

describe("OpenCode prompting", { timeout: TEST_MS }, () => {
  it("plugins.reload counts no OpenCode session as reloaded", async () => {
    const d = await boot();
    await d.open();
    expect(await d.ok({ type: "plugins.reload", cwd: d.project })).toEqual({ reloaded: 0, failed: [], errorCount: 0 });
  });

  it("session.create with a first message sets agent and mode before the prompt; the start mode `config` is accepted", async () => {
    const d = await boot({ script: ["text", "text"] });
    const create = (once: string, extra: object) => d.ok({ type: "session.create", cwd: d.project, engine: "opencode", first: { once, text: "hello", images: [], ...extra } });
    const made = await create("oc1", { permissionMode: "acceptEdits", agent: "docs" });
    expect(made).toMatchObject({ first: { taken: true }, session: { permissionMode: "acceptEdits", agent: "docs" } });
    const path = `/session/${made.session.id}`;
    await until(() => d.requests("POST", `${path}/prompt_async`).length === 1);
    expect(d.requests("POST", `${path}/prompt_async`)[0]!.body.agent).toBe("docs");
    const order = d.log().filter((l) => l.type === "request" && ((l.method === "PATCH" && l.path === path) || l.path === `${path}/prompt_async`)).map((l) => l.method);
    expect(order[0]).toBe("PATCH");
    expect(order.at(-1)).toBe("POST");
    expect(await create("oc2", { permissionMode: "config" })).toMatchObject({ first: { taken: true }, session: { permissionMode: "config" } });
  }, TEST_MS);

  it("a prompt streams reasoning and text, ends with a turn result and sends the message id, agent, text and image", async () => {
    const d = await boot({ script: ["text"] });
    const s = await d.open();
    await s.prompt("hello", [PNG]);
    await until(() => s.states().at(-1) === "idle" && s.states().includes("running"));
    const user = s.find("user_text")!;
    expect(user).toMatchObject({ text: "hello", images: [PNG] });
    expect(user.id).toMatch(/^msg_/);
    expect(s.parts().filter((p) => p.type === "user_text")).toHaveLength(1);
    expect(s.parts().some((p) => p.type === "thinking" && p.streaming)).toBe(true);
    expect(s.find("thinking")).toMatchObject({ streaming: false });
    expect(s.parts().some((p) => p.type === "assistant_text" && p.streaming)).toBe(true);
    expect(s.find("assistant_text")).toMatchObject({ streaming: false, text: expect.stringContaining("a.txt") });
    expect(s.find("turn_result")).toMatchObject({ isError: false, usage: { inputTokens: 297, outputTokens: 102 } });
    const sent = d.requests("POST", `/session/${s.id}/prompt_async`)[0]!.body;
    expect(sent).toMatchObject({ messageID: user.id, agent: "build", parts: [{ type: "text", text: "hello" }, { type: "file", mime: "image/png", url: PNG }] });
    expect(sent.parts[0].id).toMatch(/^prt_/);
    expect(sent.model).toBeUndefined();
  });

  it("an @<subagent> in a prompt adds an agent part with its offsets, the session agent stays; the agents part lists the subagents", async () => {
    const d = await boot({ script: ["text", "text"] });
    const s = await d.open();
    await until(() => !!s.find("agents"));
    expect(s.find("agents")!.subagents).toEqual([{ name: "general" }]);
    await s.prompt("@general look");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1);
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    await s.prompt("plain @nobody");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 2);
    const [first, second] = d.requests("POST", `/session/${s.id}/prompt_async`).map((r) => r.body);
    expect(first).toMatchObject({ agent: "build", parts: [{ type: "text", text: "@general look" }, { type: "agent", name: "general", source: { value: "@general", start: 0, end: 8 } }] });
    expect(first.parts[1].id).toMatch(/^prt_/);
    expect(second.parts.map((p: { type: string }) => p.type)).toEqual(["text"]);
  });

  it("the response format rule is always `system` of a prompt, the visualize skill is added while the setting is on", async () => {
    const d = await boot({ script: ["text", "text"] });
    const s = await d.open();
    await s.prompt("one");
    await until(() => !!s.find("turn_result"));
    await d.ok({ type: "settings.set", patch: { chat: { visualize: false } } });
    await s.prompt("two");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 2);
    const [on, off] = d.requests("POST", `/session/${s.id}/prompt_async`).map((r) => r.body);
    expect(on.system).toEqual(expect.stringMatching(/\S/));
    const rule = markdownStyleSystem(markdownStylePluginDir())!;
    expect(on.system).toBe(`${rule}\n\n${visualizeSystem(visualizePluginDir(), "opencode")}`);
    expect(off.system).toBe(rule);
  });

  it("/visualize sends the typed text plus a hidden directive part and the system text, never POST /command; with the setting off it is a plain prompt", { tags: ["regression"] }, async () => {
    const d = await boot({ script: ["text", "text", "text"] });
    const s = await d.open();
    await s.prompt("/visualize draw x");
    await until(() => !!s.find("turn_result"));
    await s.prompt("/visualize");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 2);
    await d.ok({ type: "settings.set", patch: { chat: { visualize: false } } });
    await s.prompt("/visualize off");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 3);
    const [a, bare, off] = d.requests("POST", `/session/${s.id}/prompt_async`).map((r) => r.body);
    expect(a.parts).toMatchObject([{ type: "text", text: "/visualize draw x" }, { type: "text", text: "Answer this with a visualize fence: draw x", synthetic: true }]);
    expect(a.system).toBe(`${markdownStyleSystem(markdownStylePluginDir())}\n\n${visualizeSystem(visualizePluginDir(), "opencode")}`);
    expect(bare.parts[1]).toMatchObject({ synthetic: true, text: expect.stringContaining("last answer") });
    expect(off.parts).toHaveLength(1);
    expect(off.system).toBe(markdownStyleSystem(markdownStylePluginDir()));
    expect(d.requests("POST", `/session/${s.id}/command`)).toHaveLength(0);
  });

  it("a Bash permission shows the Claude card input, the rule and noEdit; Allow replies once and the tool finishes", async () => {
    const d = await boot({ script: ["bash"] });
    const s = await d.open();
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    const req = s.find("permission_request")!;
    expect(req).toMatchObject({ tool: "Bash", input: { command: "ls -la" }, noEdit: true, settled: false, suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "ls *" }], behavior: "allow", destination: "session" }] });
    expect(s.states().at(-1)).toBe("needs_input");
    await d.ok({ type: "permission.respond", requestId: req.requestId, decision: "allow" });
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(d.requests("POST", `/permission/${req.requestId}/reply`)[0]).toMatchObject({ body: { reply: "once" }, query: { directory: d.project } });
    expect(s.last(req.toolUseId)).toMatchObject({ type: "tool_call", tool: "Bash", status: "done" });
    expect(s.last(`${req.toolUseId}:result`)).toMatchObject({ type: "tool_result", isError: false, output: expect.stringContaining("a.txt") });
    expect(s.last(req.requestId)).toMatchObject({ settled: true, decision: "allow" });
  });

  it("Allow always on Bash replies always and appends the rule to the session; on an edit it replies once and switches to acceptEdits", async () => {
    const d = await boot({ script: ["bash", "edit"] });
    const s = await d.open();
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "default" });
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    await d.ok({ type: "permission.respond", requestId: s.find("permission_request")!.requestId, decision: "allow_always" });
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(d.requests("POST", /\/permission\/.*\/reply/)[0]!.body).toEqual({ reply: "always" });
    const patch = d.requests("PATCH", `/session/${s.id}`).at(-1)!.body;
    expect(patch.permission).toEqual([{ permission: "claude-ui", pattern: "always", action: "allow" }, { permission: "bash", pattern: "ls *", action: "allow" }]);

    await s.prompt("edit a.txt");
    await until(() => s.parts().filter((p) => p.type === "permission_request").some((p: any) => p.tool === "Edit"));
    const edit = lastOf(s.parts(), (p) => p.type === "permission_request" && p.tool === "Edit") as Extract<Part, { type: "permission_request" }>;
    expect(edit.suggestions).toEqual([{ type: "setMode", mode: "acceptEdits", destination: "session" }]);
    await d.ok({ type: "permission.respond", requestId: edit.requestId, decision: "allow_always" });
    await until(() => s.find("session_permission_mode")?.mode === "acceptEdits");
    expect(d.requests("POST", `/permission/${edit.requestId}/reply`)[0]!.body).toEqual({ reply: "once" });
    const block = d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission as { permission: string; pattern: string; action: string }[];
    expect(block[0]).toEqual({ permission: "claude-ui", pattern: "mode:acceptEdits", action: "allow" });
    expect(block).toContainEqual({ permission: "edit", pattern: "*", action: "allow" });
    // The rule saved before stays in every later block.
    expect(block.slice(block.findIndex((r) => r.pattern === "always") + 1)).toEqual([{ permission: "bash", pattern: "ls *", action: "allow" }]);
  });

  it("a second Always allow sends only its own rule, not every earlier always rule again (GH-714)", async () => {
    const d = await boot({ script: ["edit", "bash"] });
    const s = await d.open();
    const decide = async (prompt: string, tool: string) => {
      await s.prompt(prompt);
      await until(() => s.parts().some((p: any) => p.type === "permission_request" && p.tool === tool && !p.settled));
      const req = lastOf(s.parts(), (p) => p.type === "permission_request" && p.tool === tool) as Extract<Part, { type: "permission_request" }>;
      await d.ok({ type: "permission.respond", requestId: req.requestId, decision: "allow_always" });
      await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    };
    await decide("edit a.txt", "Edit");
    await decide("run ls", "Bash");
    const saves = d.requests("PATCH", `/session/${s.id}`).map((r) => r.body.permission as { permission: string; pattern: string; action: string }[]).filter((p) => p[0]!.pattern === "always");
    expect(saves.at(-1)).toEqual([{ permission: "claude-ui", pattern: "always", action: "allow" }, { permission: "bash", pattern: "ls *", action: "allow" }]);
  });

  it("an Always allow whose save failed is forgotten: the next Always allow of the same call saves it again (GH-714)", async () => {
    const d = await boot({ script: ["bash", "bash"] });
    const s = await d.open();
    const decide = async (prompt: string, failSave: boolean) => {
      // The fixture's two turns ask with the same request id: wait for a new card update, not for any unsettled one.
      const cards = () => s.parts().filter((p) => p.type === "permission_request").length;
      const n = cards();
      await s.prompt(prompt);
      await until(() => cards() > n);
      const req = lastOf(s.parts(), (p) => p.type === "permission_request" && p.tool === "Bash") as Extract<Part, { type: "permission_request" }>;
      // Armed after the prompt's own block PATCH: the next PATCH is the save.
      if (failSave) await d.fake("/__fail", { path: `PATCH /session/${s.id}` });
      await d.ok({ type: "permission.respond", requestId: req.requestId, decision: "allow_always" });
      await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    };
    await decide("run ls", true);
    await until(() => s.parts().some((p) => p.type === "notice" && p.id.includes("persist_failed")));
    await decide("run ls again", false);
    const saves = () => d.requests("PATCH", `/session/${s.id}`).map((r) => r.body.permission as { permission: string; pattern: string; action: string }[]).filter((p) => p[0]!.pattern === "always");
    await until(() => saves().length === 2);
    expect(saves().at(-1)).toEqual([{ permission: "claude-ui", pattern: "always", action: "allow" }, { permission: "bash", pattern: "ls *", action: "allow" }]);
  });

  it("Allow always on an edit in Use OpenCode config replies always, saves edit * allow and keeps the mode (GH-705)", async () => {
    const d = await boot({ script: ["edit"] });
    const s = await d.open();
    await s.prompt("edit a.txt");
    await until(() => !!s.find("permission_request"));
    const edit = s.find("permission_request")!;
    expect(edit.suggestions).toEqual([{ type: "addRules", rules: [{ toolName: "Edit", ruleContent: "*" }], behavior: "allow", destination: "session" }]);
    await d.ok({ type: "permission.respond", requestId: edit.requestId, decision: "allow_always" });
    await until(() => d.requests("PATCH", `/session/${s.id}`).length > 0);
    expect(d.requests("POST", `/permission/${edit.requestId}/reply`)[0]!.body).toEqual({ reply: "always" });
    expect(d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission).toEqual([{ permission: "claude-ui", pattern: "always", action: "allow" }, { permission: "edit", pattern: "*", action: "allow" }]);
    expect(s.find("session_permission_mode")).toBeUndefined();
  });

  it("Always allow on an edit in config does not beat the agent's edit denials: plan after it, and a persist under an agent that denies (GH-705)", async () => {
    const lastEdit = (d: Awaited<ReturnType<typeof boot>>, id: string) => (d.requests("PATCH", `/session/${id}`).at(-1)!.body.permission as { permission: string; pattern: string; action: string }[]).filter((r) => r.permission === "edit" && r.pattern === "*").at(-1);
    const allowAlways = async (d: Awaited<ReturnType<typeof boot>>, s: Awaited<ReturnType<Awaited<ReturnType<typeof boot>>["open"]>>) => {
      const n = d.requests("PATCH", `/session/${s.id}`).length;
      await s.prompt("edit a.txt");
      await until(() => !!s.find("permission_request"));
      await d.ok({ type: "permission.respond", requestId: s.find("permission_request")!.requestId, decision: "allow_always" });
      // The persist PATCH (the first with an allow rule for edit) is the one to wait for: it is sent without being awaited, so the block PATCH of the prompt can satisfy a plain count and the persist then lands after the next mode change.
      await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result") && d.requests("PATCH", `/session/${s.id}`).slice(n).some((r) => (r.body.permission as { permission: string; pattern: string; action: string }[]).some((x) => x.permission === "edit" && x.pattern === "*" && x.action === "allow")));
    };
    const d = await boot({ script: ["edit"] });
    const s = await d.open();
    await allowAlways(d, s);
    expect(lastEdit(d, s.id)).toMatchObject({ action: "allow" });
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "plan" });
    // The block the switch wrote (marker agent:plan).
    const plan = d.requests("PATCH", `/session/${s.id}`).map((r) => r.body.permission as { permission: string; pattern: string; action: string }[]).find((p) => p.some((r) => r.pattern === "agent:plan"))!;
    expect(plan.filter((r) => r.permission === "edit" && r.pattern === "*").at(-1)).toMatchObject({ action: "deny" });
    // docs denies edits: the saved rule is followed by that denial again.
    const d2 = await boot({ script: ["edit"] });
    const s2 = await d2.open();
    await d2.ok({ type: "session.setAgent", sessionId: s2.id, agent: "docs" });
    await allowAlways(d2, s2);
    // The fixture's turn runs as build, so a later block may follow: check the persist PATCH itself.
    const saved = d2.requests("PATCH", `/session/${s2.id}`).map((r) => r.body.permission as { permission: string; pattern: string; action: string }[]).find((p) => p[0]!.pattern === "always")!;
    expect(saved).toEqual([{ permission: "claude-ui", pattern: "always", action: "allow" }, { permission: "edit", pattern: "*", action: "allow" }, { permission: "claude-ui", pattern: "denials", action: "allow" }, { permission: "edit", pattern: "*", action: "deny" }]);
  });

  it("Don't ask: the block denies what would ask; a request that arrives anyway is rejected at once with no card, the tool card is denied and no needs-input", async () => {
    const d = await boot({ script: ["bash-reject"], data: { agents: [{ name: "build", mode: "primary", permission: [{ permission: "read", pattern: "*.env", action: "ask" }] }] } });
    const s = await d.open();
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "dontAsk" });
    expect(s.find("session_permission_mode")?.mode).toBe("dontAsk");
    const block = d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission as { permission: string; pattern: string; action: string }[];
    expect(block[0]).toEqual({ permission: "claude-ui", pattern: "mode:dontAsk", action: "allow" });
    expect(block.filter((r) => ["bash", "edit"].includes(r.permission))).toEqual([{ permission: "bash", pattern: "*", action: "deny" }, { permission: "edit", pattern: "*", action: "deny" }]);
    expect(block.some((r) => r.action === "ask")).toBe(false);
    // The agent's own ask rule is a deny here.
    expect(block).toContainEqual({ permission: "read", pattern: "*.env", action: "deny" });
    await s.prompt("run pwd");
    await until(() => d.requests("POST", /\/permission\/.*\/reply/).length === 1);
    expect(d.requests("POST", /\/permission\/.*\/reply/)[0]!.body).toEqual({ reply: "reject", message: expect.stringContaining("Don't ask") });
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(s.parts().some((p) => p.type === "permission_request")).toBe(false);
    expect(s.states()).not.toContain("needs_input");
    expect(s.parts().filter((p) => p.type === "tool_call").at(-1)).toMatchObject({ status: "denied" });
  });

  it.each([
    ["allow", "bash", "<block>no</block>"],
    ["block", "bash-reject", "<block>yes</block><category>secrets</category>"],
    ["unsure", "bash", "<block>ask</block><reason>both plausible</reason>"],
  ])("Auto mode on OpenCode 1 (%s): the block has the marker and Accept edits' rules and the classifier's verdict answers the ask (GH-1195)", async (kind, script, verdict) => {
    classifier.reply = () => verdict;
    classifier.calls.length = 0;
    cleanups.push(() => (classifier.reply = undefined));
    isolateConfig();
    const d = await boot({ script: [script] });
    await d.ok({ type: "settings.set", patch: { opencode: { autoModel: "deepseek/flash" } } });
    const s = await d.open();
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "auto" });
    expect(s.find("session_permission_mode")?.mode).toBe("auto");
    const block = d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission as { permission: string; pattern: string; action: string }[];
    expect(block[0]).toEqual({ permission: "claude-ui", pattern: "mode:auto", action: "allow" });
    expect(block.filter((r) => ["bash", "edit"].includes(r.permission))).toEqual([{ permission: "bash", pattern: "*", action: "ask" }, { permission: "edit", pattern: "*", action: "allow" }]);
    await s.prompt("run ls");
    const replies = () => d.requests("POST", /\/permission\/.*\/reply/);
    if (kind === "unsure") {
      await until(() => !!s.find("permission_request"));
      expect(s.find("permission_request")).toMatchObject({ title: "Auto mode is unsure: both plausible", tool: "Bash" });
      expect(replies()).toEqual([]);
      await d.ok({ type: "permission.respond", requestId: s.find("permission_request")!.requestId, decision: "allow" });
      await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    } else {
      await until(() => replies().length === 1);
      expect(s.find("permission_request")).toBeUndefined();
      expect(s.states()).not.toContain("needs_input");
      await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
      const call = s.parts().filter((p) => p.type === "tool_call").at(-1);
      if (kind === "allow") {
        expect(replies()[0]!.body).toEqual({ reply: "once" });
        expect(call).toMatchObject({ status: "done" });
        expect(call).not.toHaveProperty("approval");
        expect(call).not.toHaveProperty("denial");
      } else {
        expect(replies()[0]!.body).toEqual({ reply: "reject", message: blockMessage(blockCategory("secrets")!) });
        expect(call).toMatchObject({ status: "denied", denial: { by: "classifier", reason: "[Secrets]" } });
      }
    }
    expect(classifier.calls).toHaveLength(1);
    expect(classifier.calls[0]).toMatchObject({ model: "deepseek/flash", title: "Auto mode", system: expect.stringContaining("# Default block") });
    expect(classifier.calls[0]!.cwd).toBe(classifierDir());
    expect(classifier.calls[0]!.cwd).not.toBe(d.project);
    expect(classifier.calls[0]!.text).toContain('{"user":"run ls"}');
  });

  it("Deny with a message rejects with it, the card stays denied and the turn goes on; Deny without a message rejects and the turn ends", async () => {
    const d = await boot({ script: ["question", "bash-reject"] });
    const s = await d.open();
    await s.prompt("ask me, then run pwd");
    await until(() => !!s.find("question"));
    await d.ok({ type: "question.respond", requestId: s.find("question")!.requestId, answers: { "Which color do you prefer: red or blue?": "Blue" } });
    await until(() => !!s.find("permission_request"));
    const req = s.find("permission_request")!;
    await d.ok({ type: "permission.respond", requestId: req.requestId, decision: "deny", message: "Do not run pwd" });
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(d.requests("POST", `/permission/${req.requestId}/reply`)[0]!.body).toEqual({ reply: "reject", message: "Do not run pwd" });
    expect(s.last(req.toolUseId)).toMatchObject({ type: "tool_call", status: "denied" });
    expect(s.find("assistant_text", (p) => p.text.includes("proj"))).toBeTruthy();

    await s.prompt("run echo one");
    await until(() => new Set(s.parts().filter((p) => p.type === "permission_request").map((p) => p.id)).size === 2);
    const second = lastOf(s.parts(), (p) => p.type === "permission_request") as Extract<Part, { type: "permission_request" }>;
    await d.ok({ type: "permission.respond", requestId: second.requestId, decision: "deny" });
    await until(() => s.parts().filter((p) => p.type === "turn_result").length === 2);
    expect(d.requests("POST", `/permission/${second.requestId}/reply`)[0]!.body).toEqual({ reply: "reject" });
    expect(s.states().at(-1)).toBe("idle");
  });

  it.each([
    ["permission", "bash"],
    ["question", "question"],
  ])("a scheduled run's unanswered %s gets the no-user message after the timeout and the turn goes on", async (kind, script) => {
    // The clock is a minute ahead: the request is overdue as soon as it is asked.
    const d = await boot({ script: [script], scheduler: { everyMs: 50, now: () => Date.now() + 61_000 } });
    const { task } = await d.ok({ type: "schedule.create", task: { name: "nightly", prompt: "p", cwd: d.project, target: { kind: "main" }, schedule: { kind: "manual" }, engine: "opencode", mode: "default", permissionTimeoutMinutes: 1 } });
    await d.ok({ type: "schedule.run", taskId: task.id });
    const path = new RegExp(`/${kind}/.+/reply$`);
    await until(() => d.requests("POST", path).length > 0);
    const message = expect.stringContaining("within 1 minute,");
    expect(d.requests("POST", path)[0]!.body).toEqual(kind === "permission" ? { reply: "reject", message } : { answers: [[message]] });
  });

  it("a question shows as a question part; the answer goes to OpenCode as labels; a subagent shows nested with its permission in this session", async () => {
    const d = await boot({ script: ["question"] });
    const s = await d.open();
    await s.prompt("ask me");
    await until(() => !!s.find("question"));
    const q = s.find("question")!;
    expect(q.questions).toEqual([{ question: "Which color do you prefer: red or blue?", header: "Color preference", options: [{ label: "Red", description: "Prefer red" }, { label: "Blue", description: "Prefer blue" }], multiSelect: false }]);
    await d.ok({ type: "question.respond", requestId: q.requestId, answers: { [q.questions[0]!.question]: "Blue" } });
    // Not awaited by the daemon call above: wait for the request to arrive.
    await until(() => d.requests("POST", `/question/${q.requestId}/reply`).length > 0);
    expect(d.requests("POST", `/question/${q.requestId}/reply`)[0]!.body).toEqual({ answers: [["Blue"]] });
    // Subagent: the task call is a subagent part, its child session's parts nest under the call.
    await until(() => !!s.find("permission_request"));
    const sub = s.find("subagent")!;
    expect(sub).toMatchObject({ description: "Read a.txt and report", status: "done" });
    const nested = s.parts().filter((p) => p.parentId === sub.id);
    expect(nested.some((p) => p.type === "tool_call" && p.tool === "Read")).toBe(true);
    expect(nested.some((p) => p.type === "assistant_text")).toBe(true);
    expect(s.find("permission_request")).toMatchObject({ tool: "Bash", input: { command: "pwd" } });
  });

  it("a coordinator's question (GH-851) is answered to OpenCode at once with the detached text; the card stays open; the user's answer goes to the session as a prompt, not to OpenCode's question", async () => {
    const d = await boot({ script: ["question"] });
    vi.spyOn(d.http.orchestration, "detachesQuestion").mockReturnValue(true);
    const s = await d.open();
    await s.prompt("ask me");
    await until(() => !!s.find("question"));
    const q = s.find("question")!;
    expect(q).toMatchObject({ detached: true, settled: false });
    await until(() => d.requests("POST", `/question/${q.requestId}/reply`).length > 0);
    expect(d.requests("POST", `/question/${q.requestId}/reply`)[0]!.body).toEqual({ answers: [[DETACHED_RESULT]] });
    // OpenCode's question.replied does not settle the card: the user has not answered.
    await until(() => !!s.find("permission_request"));
    expect(s.last(q.id)).toMatchObject({ settled: false });
    await d.ok({ type: "question.respond", requestId: q.requestId, answers: { [q.questions[0]!.question]: "Blue" } });
    expect(s.last(q.id)).toMatchObject({ settled: true, detached: true });
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).some((r) => JSON.stringify(r.body).includes(QUESTION_ANSWER)));
    expect(d.requests("POST", `/question/${q.requestId}/reply`)).toHaveLength(1);
  });

  it("Stop during a question rejects it and aborts; Stop mid-stream aborts, shows the interrupted marker and ends idle", async () => {
    const d = await boot({ script: ["question", "abort"] });
    const s = await d.open();
    await s.prompt("ask me");
    await until(() => !!s.find("question"));
    const q = s.find("question")!;
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => s.states().at(-1) === "idle");
    expect(d.requests("POST", `/question/${q.requestId}/reject`)).toHaveLength(1);
    expect(d.requests("POST", `/session/${s.id}/abort`)).toHaveLength(1);
    expect(s.last(q.requestId)).toMatchObject({ settled: true });

    const thinking = s.parts().filter((p) => p.type === "thinking").length;
    await s.prompt("long essay");
    await until(() => s.parts().filter((p) => p.type === "thinking").length > thinking);
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => !!s.find("turn_interrupted") && s.states().at(-1) === "idle");
    expect(d.requests("POST", `/session/${s.id}/abort`)).toHaveLength(2);
    // A Stop is not an abort OpenCode did on its own: no warning, no reload of the folder.
    expect(abortNotices(s)).toHaveLength(0);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  it("a question or permission OpenCode asks after Stop, before its abort ended the turn, is rejected at once: no card, nothing left pending; the next turn's ask shows", async () => {
    const d = await boot({ script: ["abort", "question"], env: { FAKE_OPENCODE_ABORT_DELAY_MS: "1500" } });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => s.parts().some((p) => p.type === "thinking"));
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    // OpenCode's loop unwinds after the abort answered: its asks on the way still arrive.
    await d.fake("/__emit", { directory: d.project, events: [{ type: "question.asked", properties: { id: "que_late", sessionID: s.id, questions: [{ question: "Q", header: "H", options: [{ label: "A", description: "" }] }] } }, { type: "permission.asked", properties: { id: "per_late", sessionID: s.id, permission: "bash", patterns: ["ls"] } }] });
    await until(() => d.requests("POST", "/question/que_late/reject").length === 1 && d.requests("POST", "/permission/per_late/reply").length === 1);
    expect(d.requests("POST", "/permission/per_late/reply")[0]!.body).toEqual({ reply: "reject" });
    // A prompt sent at once, while the aborted turn still runs: it starts the next turn when that one ended; that turn's ask is the user's.
    await s.prompt("ask me");
    await until(() => !!s.find("question"));
    // The stopped turn showed no card and never waited for input.
    const stopped = s.parts().slice(0, s.parts().findIndex((p) => p.type === "turn_interrupted"));
    expect(stopped.length).toBeGreaterThan(0);
    expect(stopped.some((p) => p.type === "question" || p.type === "permission_request" || (p.type === "session_state" && (p as { state: string }).state === "needs_input"))).toBe(false);
    const q = s.find("question")!;
    expect(q).toMatchObject({ requestId: "que_1b7edd2ad001vvGXsFVXVXH1oa", settled: false });
    expect(s.states().at(-1)).toBe("needs_input");
    expect(d.requests("POST", `/question/${q.requestId}/reject`)).toHaveLength(0);
  });

  it("a prompt sent after Stop that waited 10 s for a stopped turn OpenCode has not ended yet is a turn of its own: its ask shows", async () => {
    const d = await boot({ script: ["abort", "question"], env: { FAKE_OPENCODE_ABORT_DELAY_MS: "14000" } });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => s.parts().some((p) => p.type === "thinking"));
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await s.prompt("ask me");
    // The prompt goes out after TURN_END_WAIT_MS (10 s); the stopped turn ends in OpenCode at 14 s.
    await until(() => !!s.find("question"), 13_000);
    const q = s.find("question")!;
    expect(q).toMatchObject({ requestId: "que_1b7edd2ad001vvGXsFVXVXH1oa", settled: false });
    expect(s.states().at(-1)).toBe("needs_input");
    expect(d.requests("POST", `/question/${q.requestId}/reject`)).toHaveLength(0);
  });

  it("a message sent right after Stop starts the next turn after the aborted one ended", async () => {
    const d = await boot({ script: ["abort", "text"] });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => s.parts().some((p) => p.type === "thinking"));
    await Promise.all([d.ok({ type: "session.interrupt", sessionId: s.id }), s.prompt("say DONE")]);
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 2 && !!s.find("turn_result"));
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[1]!.body).toMatchObject({ messageID: s.parts().find((p) => p.type === "user_text" && p.text === "say DONE")!.id });
    expect(s.parts().filter((p) => p.type === "user_text" && p.text === "say DONE")).toHaveLength(1);
    expect(s.find("turn_interrupted")).toBeTruthy();
    expect(s.states().at(-1)).toBe("idle");
  });

  it("models.list for OpenCode groups the models by provider; a chosen model reaches the prompt as providerID and modelID", async () => {
    const d = await boot({ script: ["text"] });
    const models = (await d.ok({ type: "models.list", engine: "opencode" })).models;
    expect(models[0]).toEqual({ value: "default", displayName: "Default (OpenCode Big Pickle)", description: "", supportsAutoMode: true });
    expect(models).toContainEqual({ value: "acme/x/y", displayName: "Model X", description: "", group: "Acme", supportsAutoMode: true });
    const s = await d.open();
    await d.ok({ type: "session.setModel", sessionId: s.id, model: "acme/x/y" });
    expect(s.find("session_model")).toMatchObject({ model: "acme/x/y" });
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[0]!.body.model).toEqual({ providerID: "acme", modelID: "x/y" });
  });

  it("the Default row follows the recent models of OpenCode's state folder, read again on every models.list (GH-1220)", async () => {
    const state = realpathSync(mkdtempSync(join(tmpdir(), "ocp-state-")));
    const d = await boot({ script: [], env: { FAKE_OPENCODE_STATE_DIR: state } });
    const label = async () => (await d.ok({ type: "models.list", engine: "opencode" })).models[0].displayName;
    expect(await label()).toBe("Default (OpenCode Big Pickle)");
    writeFileSync(join(state, "model.json"), JSON.stringify({ recent: [{ providerID: "acme", modelID: "gone" }, { providerID: "acme", modelID: "x/y" }] }));
    expect(await label()).toBe("Default (Acme Model X)");
    writeFileSync(join(state, "model.json"), "{not json");
    expect(await label()).toBe("Default (OpenCode Big Pickle)");
    // `debug paths` ran once for all three lists, and the folder is not asked again.
    expect(d.log().filter((l) => l.type === "debug-paths")).toHaveLength(1);
  });

  it("effort: models with reasoning variants list them as effort levels; the prompt carries the variant only when the model has it", async () => {
    const d = await boot({ script: ["text", "text", "text"] });
    const models = (await d.ok({ type: "models.list", engine: "opencode" })).models;
    expect(models.find((m: any) => m.value === "opencode/thinker")).toMatchObject({ supportsEffort: true, supportedEffortLevels: ["low", "high"] });
    expect(models.find((m: any) => m.value === "acme/x/y")).not.toHaveProperty("supportsEffort");
    expect(models[0]).not.toHaveProperty("supportsEffort");
    const s = await d.open();
    await d.ok({ type: "session.setEffort", sessionId: s.id, effort: "high" });
    const turns = async (n: number) => until(() => s.parts().filter((p) => p.type === "turn_result").length === n);
    await d.ok({ type: "session.setModel", sessionId: s.id, model: "opencode/thinker" });
    await s.prompt("one");
    await turns(1);
    await d.ok({ type: "session.setEffort", sessionId: s.id, effort: "medium" });
    await s.prompt("two");
    await turns(2);
    await d.ok({ type: "session.setModel", sessionId: s.id, model: "acme/x/y" });
    await d.ok({ type: "session.setEffort", sessionId: s.id, effort: "high" });
    await s.prompt("three");
    await turns(3);
    const bodies = d.requests("POST", `/session/${s.id}/prompt_async`).map((r) => r.body);
    expect(bodies[0]).toMatchObject({ variant: "high" });
    expect(bodies[1]).not.toHaveProperty("variant");
    expect(bodies[2]).not.toHaveProperty("variant");
  });

  it("/compact summarizes with the default model: compaction marker, summary text, turn result; while a turn runs it is refused with a notice", async () => {
    const d = await boot({ script: ["compact", "bash"] });
    const s = await d.open();
    expect(await s.prompt("/compact")).toEqual({ local: true });
    await until(() => !!s.find("turn_result") && s.states().at(-1) === "idle");
    expect(d.requests("POST", `/session/${s.id}/summarize`).map((r) => r.body)).toEqual([{ providerID: "opencode", modelID: "big-pickle" }]);
    expect(s.find("compaction")).toMatchObject({ trigger: "manual" });
    expect(s.find("assistant_text")).toMatchObject({ text: expect.stringContaining("Summary") });
    expect(s.parts().some((p) => p.type === "user_text")).toBe(false);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(0);
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    await s.prompt("/compact");
    await until(() => !!s.find("notice", (p) => p.text === "Stop the turn first"));
    expect(d.requests("POST", `/session/${s.id}/summarize`)).toHaveLength(1);
    expect(s.parts().filter((p) => p.type === "user_text").map((p) => (p as { text: string }).text)).toEqual(["run ls"]);
  });

  it("/clear (and /new, /reset) makes a new session with the model, mode, effort and agent; the old one keeps its history and logs session_cleared; it is refused while a turn runs, a failed create is a notice, /clear with text is a prompt", async () => {
    const agents = [{ name: "build", mode: "primary", permission: [] }, { name: "docs", mode: "primary", permission: [{ permission: "edit", pattern: "*", action: "deny" }] }];
    const d = await boot({ script: ["text", "text", "bash"], data: { agents }, env: { FAKE_OPENCODE_SESSION_FAIL_AFTER: "3", FAKE_OPENCODE_SESSION_CREATE_DELAY_MS: "400" } });
    const s = await d.open();
    const mode = (await d.ok({ type: "session.list" })).sessions.find((x: { id: string }) => x.id === s.id).permissionMode;
    await d.ok({ type: "session.setModel", sessionId: s.id, model: "acme/x/y" });
    await d.ok({ type: "session.setEffort", sessionId: s.id, effort: "high" });
    await d.ok({ type: "session.setAgent", sessionId: s.id, agent: "docs" });
    await s.prompt("one");
    await until(() => !!s.find("turn_result") && s.states().at(-1) === "idle");
    expect(await s.prompt("/clear")).toEqual({ local: true });
    const heirId = (s.find("session_cleared") as { sessionId: string }).sessionId;
    expect(heirId).not.toBe(s.id);
    // The old session is untouched: its messages stay, no `/clear` prompt reached the model, no echo.
    expect(s.parts().filter((p) => p.type === "user_text").map((p) => (p as { text: string }).text)).toEqual(["one"]);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(1);
    expect(s.states().at(-1)).toBe("idle");
    const posts = d.requests("POST", "/session");
    expect(posts).toHaveLength(2);
    expect(posts[1]!.body.permission.map((r: { pattern: string }) => r.pattern)).toContain("agent:docs");
    const listed = (await d.ok({ type: "session.list" })).sessions;
    expect(listed.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([s.id, heirId]));
    expect(listed.find((x: { id: string }) => x.id === heirId)).toMatchObject({ model: "acme/x/y", effort: "high", agent: "docs", permissionMode: mode, engine: "opencode" });
    expect(s.find("commands")!.commands.map((c) => c.name)).toContain("clear");
    // /new and /reset are /clear; the failed third create (the fake refuses after three) is a notice and no hand-over.
    expect(await s.prompt("/new")).toEqual({ local: true });
    expect(s.parts().filter((p) => p.type === "session_cleared")).toHaveLength(2);
    expect(await s.prompt("/reset")).toEqual({ local: true });
    expect(s.parts().filter((p) => p.type === "session_cleared")).toHaveLength(2);
    expect(s.find("notice", (p) => /^\/clear failed: .*create refused/.test(p.text))).toBeTruthy();
    // While the heir is being made another prompt is refused (a turn here would run on a session the tabs leave).
    const racing = s.prompt("/clear");
    await new Promise((r) => setTimeout(r, 100));
    expect(await s.prompt("hi from another tab")).toEqual({ local: true });
    expect(s.find("notice", (p) => p.text.startsWith("Starting a new session"))).toBeTruthy();
    await racing;
    expect(s.parts().some((p) => p.type === "user_text" && p.text === "hi from another tab")).toBe(false);
    // With text it is a plain prompt; while a turn runs /clear is refused.
    await s.prompt("/clear now");
    await until(() => s.parts().some((p) => p.type === "user_text" && p.text === "/clear now"));
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result", () => true));
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    const creates = d.requests("POST", "/session").length;
    await s.prompt("/clear");
    await until(() => !!s.find("notice", (p) => p.text === "Stop the turn first"));
    expect(d.requests("POST", "/session")).toHaveLength(creates);
  });

  it("/compact uses the chosen model", async () => {
    const d = await boot({ script: ["compact"] });
    const s = await d.open();
    await d.ok({ type: "session.setModel", sessionId: s.id, model: "acme/x/y" });
    await s.prompt("/compact");
    await until(() => !!s.find("turn_result"));
    expect(d.requests("POST", `/session/${s.id}/summarize`)[0]!.body).toEqual({ providerID: "acme", modelID: "x/y" });
  });

  it("bash mode runs the command through OpenCode's shell as a Bash card without a model call, user message or turn result; during a turn it is queued", async () => {
    const d = await boot({ script: ["bash"] });
    const s = await d.open();
    await d.ok({ type: "session.bash", sessionId: s.id, command: "echo e2e-ok" });
    await until(() => !!s.find("tool_result") && s.states().at(-1) === "idle");
    const shell = d.requests("POST", `/session/${s.id}/shell`);
    expect(shell).toHaveLength(1);
    expect(shell[0]!.body).toMatchObject({ command: "echo e2e-ok", agent: "build", messageID: expect.stringMatching(/^msg_/) });
    expect(shell[0]!.body.model).toBeUndefined();
    expect(s.find("tool_call")).toMatchObject({ tool: "Bash", input: { command: "echo e2e-ok" }, status: "done" });
    expect(s.find("tool_result")).toMatchObject({ isError: false, output: expect.stringContaining("e2e-ok") });
    expect(s.states()).toEqual(["running", "idle"]);
    expect(s.parts().some((p) => p.type === "user_text" || p.type === "turn_result")).toBe(false);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(0);
    // During a turn the command waits in the queue (the shell would refuse a busy session).
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    expect(await d.ok({ type: "session.bash", sessionId: s.id, command: "echo later" })).toHaveProperty("itemId");
    // Not awaited by the daemon call above: wait for the request to arrive.
    await until(() => d.requests("POST", `/session/${s.id}/shell`).length > 0);
    expect(d.requests("POST", `/session/${s.id}/shell`)).toHaveLength(1);
  });

  it("a failing shell request is a notice and ends the run idle", async () => {
    const d = await boot();
    const s = await d.open();
    await d.fake("/__fail", { path: `/session/${s.id}/shell` });
    await d.ok({ type: "session.bash", sessionId: s.id, command: "echo x" });
    await until(() => s.parts().some((p) => p.type === "notice" && p.id.startsWith(`${s.id}:shell_failed:`)) && s.states().at(-1) === "idle");
  });

  it("modes: the plan mode is the plan agent; (without the flag) bypass is refused; leaving plan through OpenCode returns to build", async () => {
    const d = await boot({ script: ["text"] });
    const s = await d.open();
    const flat = (rules: { permission: string; pattern: string; action: string }[]) => noOwnTools(rules).map((r) => `${r.permission}:${r.pattern}:${r.action}`);
    expect(flat(d.requests("POST", "/session")[0]!.body.permission)).toEqual(["claude-ui:mode:config:allow", "claude-ui:agent:build:allow", "claude-ui-*:*:deny", "assistant-*:*:deny", "orchestration-*:*:deny", "claude-ui:always:allow"]);
    expect((await d.ok({ type: "session.subscribe", sessionId: s.id, sinceSeq: 0 })).session).toMatchObject({ permissionMode: "config", permissionModes: ["config", "default", "acceptEdits", "auto", "dontAsk"] });
    for (const mode of ["bypassPermissions"]) expect(await d.request({ type: "session.setPermissionMode", sessionId: s.id, mode })).toMatchObject({ type: "error" });
    const switchedAt = Date.now();
    const reply = await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "plan" });
    expect(reply.session).toMatchObject({ permissionMode: "config", agent: "plan" });
    expect(flat(d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission)).toEqual(["claude-ui:mode:config:allow", "claude-ui:agent:plan:allow", "edit:*:deny", "edit:.opencode/plans/*.md:allow", "edit:*:deny", "edit:.opencode/plans/*.md:allow", "claude-ui-*:*:deny", "assistant-*:*:deny", "orchestration-*:*:deny", "claude-ui:always:allow"]);
    await s.prompt("plan it");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[0]!.body.agent).toBe("plan");
    const patches = d.requests("PATCH", `/session/${s.id}`).length;
    const buildMessage = (id: string, created: number) => ({ type: "message.updated", properties: { sessionID: s.id, info: { id, role: "user", agent: "build", sessionID: s.id, time: { created } } } });
    // A late update of a user message written before the switch (OpenCode adds its summary after the turn): the switch to plan stays (GH-905).
    await d.fake("/__emit", { events: [buildMessage("msg_earlier", switchedAt - 1000)] });
    await new Promise((r) => setTimeout(r, 300));
    expect(d.requests("PATCH", `/session/${s.id}`)).toHaveLength(patches);
    expect(s.find("session_agent")?.agent).toBe("plan");
    // plan_exit "Yes": OpenCode writes a user message of the build agent. OpenCode repeats message.updated: one block only.
    const now = Date.now();
    await d.fake("/__emit", { events: [buildMessage("msg_fromtui", now), buildMessage("msg_fromtui", now)] });
    await until(() => s.find("session_agent")?.agent === "build");
    await new Promise((r) => setTimeout(r, 300));
    expect(d.requests("PATCH", `/session/${s.id}`)).toHaveLength(patches + 1);
    expect(d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission[1].pattern).toBe("agent:build");
  });

  it("config: default then config re-applies the agent's whole ruleset", async () => {
    const d = await boot({ script: ["text"] });
    const build = [{ permission: "*", pattern: "*", action: "allow" }, { permission: "external_directory", pattern: "*", action: "ask" }];
    const s = await d.open();
    await d.fake("/__agents", { agents: [{ name: "build", mode: "primary", permission: build }] });
    await d.fake("/__drop");
    await until(() => d.requests("GET", "/agent").length >= 2);
    const flat = (rules: { permission: string; pattern: string; action: string }[]) => noOwnTools(rules).map((r) => `${r.permission}:${r.pattern}:${r.action}`);
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "default" });
    expect(flat(d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission)).toContain("bash:*:ask");
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "config" });
    expect(flat(d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission)).toEqual(["claude-ui:mode:config:allow", "claude-ui:agent:build:allow", "*:*:allow", "external_directory:*:ask", "claude-ui-*:*:deny", "assistant-*:*:deny", "orchestration-*:*:deny", "claude-ui:always:allow"]);
  });

  it("agents: the agents part lists build, docs and plan; setAgent writes a block with the agent's denials and prompts as it; an unknown or subagent name is refused", async () => {
    const d = await boot({ script: ["text"] });
    const s = await d.open();
    await until(() => !!s.find("agents"));
    expect(s.find("agents")!.agents).toEqual([{ name: "build" }, { name: "docs", description: "Writes docs" }, { name: "plan" }]);
    const flat = (rules: { permission: string; pattern: string; action: string }[]) => noOwnTools(rules).map((r) => `${r.permission}:${r.pattern}:${r.action}`);
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "default" });
    expect((await d.ok({ type: "session.setAgent", sessionId: s.id, agent: "docs" })).session.agent).toBe("docs");
    expect(s.find("session_agent")?.agent).toBe("docs");
    expect(flat(d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission)).toEqual(["claude-ui:mode:default:allow", "claude-ui:agent:docs:allow", "bash:*:ask", "edit:*:ask", "webfetch:*:ask", "websearch:*:ask", "edit:*:deny", "claude-ui-*:*:deny", "assistant-*:*:deny", "orchestration-*:*:deny", "claude-ui:always:allow"]);
    // Edit automatically: the agent's denial still comes after the allow.
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "acceptEdits" });
    expect(flat(d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission).filter((r) => r.startsWith("edit:"))).toEqual(["edit:*:allow", "edit:*:deny"]);
    await s.prompt("write docs");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[0]!.body.agent).toBe("docs");
    for (const agent of ["general", "title", "nope"]) expect(await d.request({ type: "session.setAgent", sessionId: s.id, agent })).toMatchObject({ type: "error" });
    const claude = (await d.ok({ type: "session.create", cwd: d.project })).session.id;
    expect(await d.request({ type: "session.setAgent", sessionId: claude, agent: "docs" })).toMatchObject({ type: "error" });
  });

  it("default agent: OpenCode's default_agent (a visible primary agent) is the agent a new session is created and prompted as, and the first in the list; the chosen agent wins; an invalid one falls back to build", async () => {
    const d = await boot({ script: ["text", "text"], data: { config: { default_agent: "docs" } } });
    const s = await d.open();
    const created = (d.requests("POST", "/session")[0]!.body.permission as { permission: string; pattern: string }[]).filter((r) => r.permission === "claude-ui").map((r) => r.pattern);
    expect(created).toContain("agent:docs");
    await until(() => !!s.find("agents"));
    expect(s.find("agents")!.agents.map((a) => a.name)).toEqual(["docs", "build", "plan"]);
    expect((await d.ok({ type: "session.agents", cwd: d.project, engine: "opencode" })).agents.map((a: { name: string }) => a.name)).toEqual(["docs", "build", "plan"]);
    expect((await d.ok({ type: "session.subscribe", sessionId: s.id, sinceSeq: 0 })).session.agent).toBe("docs");
    const patches = d.requests("PATCH", `/session/${s.id}`).length;
    await s.prompt("one");
    await until(() => !!s.find("turn_result"));
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[0]!.body.agent).toBe("docs");
    // The block was written for docs at create: the first prompt writes one more, with the rules of the claude-ui tools it attached.
    expect(d.requests("PATCH", `/session/${s.id}`)).toHaveLength(patches + 1);
    await d.ok({ type: "session.setAgent", sessionId: s.id, agent: "plan" });
    await s.prompt("two");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 2);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[1]!.body.agent).toBe("plan");

    // A default_agent that is no visible primary agent (a subagent, a hidden or unknown one) is ignored: build.
    for (const bad of ["general", "title", "nope"]) {
      const d2 = await boot({ script: ["text"], data: { config: { default_agent: bad } } });
      const s2 = await d2.open();
      await s2.prompt("hi");
      await until(() => d2.requests("POST", `/session/${s2.id}/prompt_async`).length === 1);
      expect(d2.requests("POST", `/session/${s2.id}/prompt_async`)[0]!.body.agent).toBe("build");
    }
  });

  it("session.agents lists a folder's primary agents for the draft; Claude gets none", async () => {
    const d = await boot();
    expect((await d.ok({ type: "session.agents", cwd: d.project, engine: "opencode" })).agents.map((a: { name: string }) => a.name)).toEqual(["build", "docs", "plan"]);
    expect((await d.ok({ type: "session.agents", cwd: d.project })).agents).toEqual([]);
    expect(await d.request({ type: "session.agents", cwd: join(d.root, "..", "elsewhere"), engine: "opencode" })).toMatchObject({ type: "error", code: "cwd_not_allowed" });
  });

  it("the chosen agent is saved and survives a daemon restart; a saved plan mode opens as the plan agent", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const first = await boot({ root });
    const s = await first.open();
    await first.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "default" });
    await first.ok({ type: "session.setAgent", sessionId: s.id, agent: "docs" });
    const saved = JSON.parse(readFileSync(join(root, "sessions.json"), "utf8"))[s.id];
    expect(saved).toMatchObject({ agent: "docs", permissionMode: "default" });
    first.ws.close();
    first.http.close();
    const project = join(root, "project");
    const block = (agent: string) => [{ permission: "claude-ui", pattern: "mode:default", action: "allow" }, { permission: "claude-ui", pattern: `agent:${agent}`, action: "allow" }, { permission: "claude-ui", pattern: "always", action: "allow" }];
    const row = (id: string, permission: object[]) => ({ id, slug: id, projectID: "global", directory: project, title: id, version: "1.18.34", time: { created: 1, updated: 2 }, permission });
    writeFileSync(join(root, "sessions.json"), JSON.stringify({ ses_old: saved, ses_legacy: { permissionMode: "plan" } }));
    const legacy = [{ permission: "claude-ui", pattern: "mode:plan", action: "allow" }, { permission: "claude-ui", pattern: "always", action: "allow" }];
    const d = await boot({ root, script: ["text", "text"], data: { sessions: [row("ses_old", block("docs")), row("ses_legacy", legacy)] } });
    const one = await d.ok({ type: "session.subscribe", sessionId: "ses_old", sinceSeq: 0 });
    expect(one.session).toMatchObject({ agent: "docs", permissionMode: "default" });
    await d.ok({ type: "session.prompt", sessionId: "ses_old", text: "hi" });
    await until(() => d.requests("POST", "/session/ses_old/prompt_async").length === 1);
    expect(d.requests("POST", "/session/ses_old/prompt_async")[0]!.body.agent).toBe("docs");
    const two = await d.ok({ type: "session.subscribe", sessionId: "ses_legacy", sinceSeq: 0 });
    expect(two.session).toMatchObject({ agent: "plan", permissionMode: "default" });
    await d.ok({ type: "session.prompt", sessionId: "ses_legacy", text: "hi" });
    await until(() => d.requests("POST", "/session/ses_legacy/prompt_async").length === 1);
    const log = d.log().filter((l) => l.type === "request" && l.path.startsWith("/session/ses_legacy"));
    const patch = log.findIndex((l) => l.method === "PATCH");
    expect(patch).toBeGreaterThanOrEqual(0);
    expect(log[patch]!.body.permission[1].pattern).toBe("agent:plan");
    expect(patch).toBeLessThan(log.findIndex((l) => l.path.endsWith("/prompt_async")));
    expect(d.requests("POST", "/session/ses_legacy/prompt_async")[0]!.body.agent).toBe("plan");
  });

  it("a user message of another visible agent from OpenCode's UI switches the agent; a hidden agent's does not", async () => {
    const d = await boot();
    const s = await d.open();
    const msg = (id: string, agent: string) => ({ type: "message.updated", properties: { sessionID: s.id, info: { id, role: "user", agent, sessionID: s.id } } });
    await d.fake("/__emit", { events: [msg("msg_a", "docs")] });
    await until(() => s.find("session_agent")?.agent === "docs");
    await d.fake("/__emit", { events: [msg("msg_b", "title")] });
    await new Promise((r) => setTimeout(r, 300));
    expect(s.find("session_agent")?.agent).toBe("docs");
  });

  it("GH-684: a paged subscribe (the web's, also of a session created in the new-session tab, whose agents part came before the subscribe) carries the agents part", async () => {
    const d = await boot();
    const s = await d.open();
    // The part is emitted at begin(): it is in the log before the paged subscribe below, as for a tab that opens the session after create.
    await until(() => !!s.find("agents"));
    const sub = await d.ok({ type: "session.subscribe", sessionId: s.id, sinceSeq: 0, paged: true });
    const heads = sub.snapshot.heads as { part: { type: string; agents?: { name: string }[] } }[];
    expect(heads.find((h) => h.part.type === "agents")?.part.agents?.map((a) => a.name)).toEqual(["build", "docs", "plan"]);
  });

  it("GH-684: GET /agent that answers after 3 s is not cut off: the agents part arrives, the session.agents draft request waits for it", async () => {
    const d = await boot({ data: { delays: { "/agent": 4500 } } });
    const draft = d.ok({ type: "session.agents", cwd: d.project, engine: "opencode" });
    const s = await d.open();
    await until(() => !!s.find("agents"), 15000);
    expect(s.find("agents")).toMatchObject({ agents: [{ name: "build" }, { name: "docs" }, { name: "plan" }] });
    expect(s.find("agents")).not.toHaveProperty("failed");
    expect((await draft).agents.map((a: { name: string }) => a.name)).toEqual(["build", "docs", "plan"]);
    expect(d.requests("GET", "/agent")).toHaveLength(1);
  });

  it("GH-684: a failed GET /agent shows as a failed agents part and is read again by session.agents with the session id", async () => {
    const d = await boot();
    const s = await d.open();
    await until(() => !!s.find("agents"));
    // A reconnect clears the cache and reads again: that read fails.
    await d.fake("/__fail", { path: "/agent" });
    await d.fake("/__drop");
    await until(() => s.find("agents")?.failed === true);
    expect(s.find("agents")!.agents).toEqual([]);
    await d.ok({ type: "session.agents", cwd: d.project, engine: "opencode", sessionId: s.id });
    await until(() => s.find("agents")?.failed !== true && s.find("agents")!.agents.length === 3);
  });

  it("an agent gone from OpenCode's list runs the prompt as build with a notice", async () => {
    const d = await boot({ script: ["text"] });
    const s = await d.open();
    await d.ok({ type: "session.setAgent", sessionId: s.id, agent: "docs" });
    await d.fake("/__agents", { agents: [{ name: "build", mode: "primary", permission: [] }] });
    // A dropped event stream is a reconnect: the agent lists are read again.
    await d.fake("/__drop");
    await until(() => d.requests("GET", "/agent").length >= 2);
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[0]!.body.agent).toBe("build");
    expect(s.parts().some((p) => p.type === "notice" && p.id.endsWith("agent_missing"))).toBe(true);
  });

  it("bypass is offered and applied only with the daemon flag", async () => {
    const d = await boot({ allowBypass: true });
    const s = await d.open();
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "bypassPermissions" });
    const block = d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission as { permission: string; action: string }[];
    expect(noOwnTools(block).filter((r) => r.action === "allow" && r.permission !== "claude-ui").map((r) => r.permission)).toEqual(["bash", "edit", "webfetch", "websearch", "external_directory", "doom_loop"]);
  });

  it("a restored session shows the history with Claude card names and message ids, a busy turn as running, and the pending permission of the folder", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const row = { id: "ses_old", slug: "old", projectID: "global", directory: project, title: "Old", version: "1.18.34", time: { created: 1, updated: 2 }, permission: [{ permission: "claude-ui", pattern: "mode:acceptEdits", action: "allow" }, { permission: "claude-ui", pattern: "always", action: "allow" }, { permission: "bash", pattern: "ls *", action: "allow" }] };
    const msg = (id: string, role: string, parts: object[]) => ({ info: { id, role, sessionID: "ses_old", agent: "build" }, parts: parts.map((p, i) => ({ id: `${id}_p${i}`, sessionID: "ses_old", messageID: id, ...p })) });
    const messages = [
      msg("msg_u", "user", [{ type: "text", text: "run it" }, { type: "text", text: "synthetic", synthetic: true }]),
      msg("msg_a", "assistant", [
        { type: "tool", callID: "call_t", tool: "task", state: { status: "running", input: { description: "dig", prompt: "p", subagent_type: "general" }, metadata: { sessionId: "ses_kid" }, time: { start: 5 } } },
        { type: "tool", callID: "call_b", tool: "bash", state: { status: "running", input: { command: "ls" }, time: { start: 6 } } },
      ]),
    ];
    const kid = [{ info: { id: "msg_k", role: "assistant", sessionID: "ses_kid" }, parts: [{ id: "msg_k_p0", sessionID: "ses_kid", messageID: "msg_k", type: "text", text: "child says hi", time: { start: 1, end: 2 } }] }];
    const ask = { type: "permission.asked", id: "per_old", sessionID: "ses_old", permission: "bash", patterns: ["ls"], metadata: {}, always: ["ls *"], tool: { messageID: "msg_a", callID: "call_b" } };
    const d = await boot({ root, data: { sessions: [row, { ...row, id: "ses_kid", parentID: "ses_old", permission: undefined }], messages: { ses_old: messages, ses_kid: kid }, asks: [ask], busy: ["ses_old"] } });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    await d.ok({ type: "session.list" });
    const sub = await d.ok({ type: "session.subscribe", sessionId: "ses_old", sinceSeq: 0, paged: true });
    const parts: any[] = sub.snapshot.page.parts;
    expect(parts.map((p) => `${p.type}:${p.id}${p.parentId ? `<${p.parentId}` : ""}`)).toEqual(["user_text:msg_u", "subagent:call_t", "assistant_text:msg_k_p0<call_t", "tool_call:call_b", "permission_request:per_old"]);
    expect(parts[0]).toMatchObject({ text: "run it" });
    expect(parts.find((p) => p.type === "tool_call")).toMatchObject({ tool: "Bash", input: { command: "ls" } });
    expect(sub.session.state).toBe("needs_input");
    // No saved mode: the mode of the last block in OpenCode.
    expect(sub.session.permissionMode).toBe("acceptEdits");
    // Events between the history read and the stream connecting are lost: the session is read again once the stream is open.
    await until(() => d.requests("GET", "/session/ses_old/message").length >= 2);
    // The saved mode differs from OpenCode's last block after a mode change made elsewhere: the next prompt writes the block first.
    await d.ok({ type: "permission.respond", requestId: "per_old", decision: "allow" });
    // The reply POST to OpenCode is not awaited by permission.respond: wait for it to arrive.
    await until(() => d.requests("POST", "/permission/per_old/reply").length > 0);
    expect(d.requests("POST", "/permission/per_old/reply")[0]!.body).toEqual({ reply: "once" });
  });

  it("a dropped event stream reconnects, reads the session again and does not repeat the pending request", async () => {
    const d = await boot({ script: ["bash"] });
    const s = await d.open();
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    const before = d.requests("GET", `/session/${s.id}/message`).length;
    await d.fake("/__drop");
    await until(() => d.requests("GET", "/global/event").length === 2 && d.requests("GET", `/session/${s.id}/message`).length > before, 12000);
    expect(s.parts().filter((p) => p.type === "permission_request")).toHaveLength(1);
    await d.ok({ type: "permission.respond", requestId: s.find("permission_request")!.requestId, decision: "allow" });
    await until(() => !!s.find("turn_result"));
  });

  it("a prompt that failed to send does not block the turn-end check of a later turn started in OpenCode", async () => {
    const d = await boot();
    const s = await d.open();
    await d.fake("/__fail", { path: `/session/${s.id}/prompt_async` });
    await s.prompt("hello");
    await until(() => s.parts().some((p) => p.type === "notice" && p.id.startsWith(`${s.id}:prompt_failed:`)) && s.states().at(-1) === "idle");
    // A turn started in OpenCode's own UI; it ends while the stream is down: the reconnect read ends it (3 s after the failed send).
    await d.fake("/__emit", { events: [{ type: "session.status", properties: { sessionID: s.id, status: { type: "busy" } } }] });
    await until(() => s.states().at(-1) === "running");
    await d.fake("/__emit", { events: [{ type: "session.status", properties: { sessionID: s.id, status: { type: "idle" } } }] });
    await new Promise((r) => setTimeout(r, 3200));
    await d.fake("/__drop");
    await until(() => s.states().at(-1) === "idle", 5000);
  });

  it("a message queued while a turn runs is sent as the next prompt after the turn", async () => {
    const d = await boot({ script: ["bash", "text"] });
    const s = await d.open();
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    await d.ok({ type: "session.enqueue", sessionId: s.id, text: "and then?" });
    await d.ok({ type: "permission.respond", requestId: s.find("permission_request")!.requestId, decision: "allow" });
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 2, 12000);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[1]!.body.parts[0].text).toBe("and then?");
  });

  it("a permission answered in OpenCode itself settles as cancelled here and sends no reply", async () => {
    const d = await boot({ script: ["bash"] });
    const s = await d.open();
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    const req = s.find("permission_request")!;
    await d.fake("/__emit", { events: [{ type: "permission.replied", properties: { sessionID: s.id, requestID: req.requestId, reply: "once" } }] });
    await until(() => (s.last(req.requestId) as any).settled === true);
    expect(s.last(req.requestId)).toMatchObject({ decision: "cancelled" });
    expect(d.requests("POST", /\/permission\/.*\/reply/)).toHaveLength(0);
  });

  it("a prompt while a turn runs is steering: sent at once, shown, the state stays and the turn ends once", async () => {
    const d = await boot({ script: ["bash"] });
    const s = await d.open();
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    const states = s.states().length;
    await s.prompt("also say DONE");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 2);
    const steer = d.requests("POST", `/session/${s.id}/prompt_async`)[1]!.body;
    expect(steer).toMatchObject({ agent: "build", parts: [{ type: "text", text: "also say DONE" }] });
    expect(s.parts().filter((p) => p.type === "user_text").map((p: any) => p.text)).toEqual(["run ls", "also say DONE"]);
    expect(s.states()).toHaveLength(states);
    expect(s.states().at(-1)).toBe("needs_input");
    await d.ok({ type: "permission.respond", requestId: s.find("permission_request")!.requestId, decision: "allow" });
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(s.parts().filter((p) => p.type === "turn_result")).toHaveLength(1);
  });

  it("a /command text sent while the turn runs is steering (plain prompt_async), not POST /command", async () => {
    const d = await boot({ script: ["bash"] });
    const s = await d.open();
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    await s.prompt("/review main");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 2);
    expect(d.requests("POST", `/session/${s.id}/command`)).toHaveLength(0);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[1]!.body.parts[0].text).toBe("/review main");
  });

  it("a multi-select answer with choices reaches OpenCode exactly as chosen, also when a label holds the separator", async () => {
    const d = await boot();
    const s = await d.open();
    const options = ["Blue", "Blue, green", "Red"].map((label) => ({ label, description: "" }));
    await d.fake("/__emit", { directory: d.project, events: [{ type: "question.asked", properties: { id: "que_multi", sessionID: s.id, questions: [{ question: "Q", header: "H", options, multiple: true }] } }] });
    await until(() => !!s.find("question"));
    // "Blue, green" is the label Blue plus the user's own text "green": only the structure tells it from the label "Blue, green".
    await d.ok({ type: "question.respond", requestId: "que_multi", answers: { Q: "Blue, green" }, choices: { Q: ["Blue", "green"] } });
    await until(() => d.requests("POST", "/question/que_multi/reply").length > 0); // the reply POST is not awaited by question.respond
    expect(d.requests("POST", "/question/que_multi/reply")[0]!.body).toEqual({ answers: [["Blue", "green"]] });
    expect(await d.request({ type: "question.respond", requestId: "x", answers: { Q: "a" }, choices: { Q: [1] } })).toMatchObject({ type: "error", code: "bad_request" });
  });

  it("Stop agent aborts the child session of the task call", async () => {
    const d = await boot({ script: ["question"] });
    const s = await d.open();
    await s.prompt("ask me");
    await until(() => !!s.find("question"));
    await d.ok({ type: "question.respond", requestId: s.find("question")!.requestId, answers: { [s.find("question")!.questions[0]!.question]: "Blue" } });
    // The call card first shows as pending, before OpenCode names the child session; the daemon knows the child (what Stop aborts) from the running update on.
    await until(() => !!s.find("subagent", (p) => p.status === "running"));
    await d.ok({ type: "session.stopSubagent", sessionId: s.id, subagentId: s.find("subagent")!.id });
    // The abort POST is not awaited by session.stopSubagent: wait for it to arrive.
    await until(() => d.requests("POST", `/session/${s.id}_child/abort`).length > 0);
    expect(d.requests("POST", `/session/${s.id}_child/abort`)).toHaveLength(1);
  });

  it("slash commands: the session lists GET /command, session.commands answers for a draft; /name args runs POST /command, other /x is a plain prompt, a failure is a notice and idle", async () => {
    const d = await boot({ script: ["text"] });
    const s = await d.open();
    await until(() => !!s.find("commands"));
    expect(s.find("commands")!.commands.map((c) => c.name)).toEqual(["compact", "undo", "redo", "clear", "auto-mode-eval", "auto-mode-improve", "visualize", "init", "review", "fail"]);
    expect(s.find("commands")!.commands[7]).toEqual({ name: "init", description: "guided AGENTS.md setup", argumentHint: "$ARGUMENTS" });
    expect(s.find("commands")!.commands[8]).toMatchObject({ description: "", argumentHint: "" });
    expect((await d.ok({ type: "session.commands", cwd: d.project, engine: "opencode" })).commands.map((c: { name: string }) => c.name)).toContain("review");

    await s.prompt("/review main");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    const sent = d.requests("POST", `/session/${s.id}/command`);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({ command: "review", arguments: "main", agent: "build", messageID: expect.stringMatching(/^msg_/), parts: [] });
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(0);
    expect(s.parts().filter((p) => p.type === "user_text").map((p: any) => p.text)).toEqual(["/review main"]);

    await s.prompt("/fail");
    await until(() => !!s.find("notice", (n) => n.id.startsWith(`${s.id}:prompt_failed:`)));
    expect(s.states().at(-1)).toBe("idle");

    await s.prompt("/unknown x");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[0]!.body.parts[0].text).toBe("/unknown x");
  });

  it("context usage: after a turn the last completed assistant message's tokens over the model's window; a restored session has it before any prompt", async () => {
    const d = await boot({ script: ["text"] });
    const s = await d.open();
    expect(s.find("context_usage")).toBeUndefined();
    await s.prompt("hello");
    await until(() => !!s.find("context_usage"));
    expect(s.find("context_usage")!.usage).toEqual({ totalTokens: 14389, maxTokens: 200000, percentage: 7, categories: [{ name: "Used", tokens: 14389, kind: "used" }, { name: "Free", tokens: 185611, kind: "free" }] });
    expect(d.requests("GET", "/config/providers")).toHaveLength(1);

    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const row = { id: "ses_ctx", slug: "c", projectID: "global", directory: project, title: "Ctx", version: "1.18.34", time: { created: 1, updated: 2 } };
    const tokens = { input: 100, output: 20, reasoning: 5, cache: { read: 1000, write: 75 } };
    const msg = (id: string, info: object) => ({ info: { id, sessionID: "ses_ctx", ...info }, parts: [] });
    const messages = [
      msg("msg_u", { role: "user" }),
      msg("msg_a", { role: "assistant", providerID: "opencode", modelID: "big-pickle", tokens, time: { created: 1, completed: 2 } }),
      msg("msg_b", { role: "assistant", providerID: "opencode", modelID: "big-pickle", tokens: { ...tokens, input: 0 }, time: { created: 3 } }),
    ];
    const r = await boot({ root, data: { sessions: [row], messages: { ses_ctx: messages } } });
    await r.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    await r.ok({ type: "session.list" });
    await r.ok({ type: "session.subscribe", sessionId: "ses_ctx", sinceSeq: 0 });
    await until(() => r.inbox.some((m) => m.type === "event" && m.part.type === "context_usage"));
    const usage = (r.inbox.find((m) => m.type === "event" && m.part.type === "context_usage") as any).part.usage;
    expect(usage).toMatchObject({ totalTokens: 1200, maxTokens: 200000, percentage: 1 });
  });

  it("Stop pressed while the prompt waits for the event stream sends nothing and ends the turn as interrupted", async () => {
    const d = await boot({ script: ["text"], env: { FAKE_OPENCODE_STREAM_DELAY_MS: "1200" } });
    const s = await d.open();
    await s.prompt("hello");
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => !!s.find("turn_interrupted") && s.states().at(-1) === "idle", 12000);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(0);
  });
});

describe("OpenCode event stream", { timeout: TEST_MS }, () => {
  it("after a drop a prompt waits for the reconnect instead of sending into a closed stream", async () => {
    const d = await boot();
    const s = await d.open();
    await until(() => d.requests("GET", "/global/event").length === 1);
    await d.fake("/__drop");
    await new Promise((r) => setTimeout(r, 300));
    const before = Date.now();
    await s.prompt("hi");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1, 12000);
    expect(d.requests("GET", "/global/event")).toHaveLength(2);
    expect(Date.now() - before).toBeGreaterThan(400);
  });
});

describe("OpenCode restore", { timeout: TEST_MS }, () => {
  it("a restored busy session whose idle event was lost ends its turn when the stream connects", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const row = { id: "ses_busy", slug: "b", projectID: "global", directory: project, title: "Busy", version: "1.18.34", time: { created: 1, updated: 2 } };
    const d = await boot({ root, env: { FAKE_OPENCODE_STREAM_DELAY_MS: "800" }, data: { sessions: [row], messages: { ses_busy: [] }, busy: ["ses_busy"] } });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    await d.ok({ type: "session.list" });
    const sub = await d.ok({ type: "session.subscribe", sessionId: "ses_busy", sinceSeq: 0 });
    expect(sub.session.state).toBe("running");
    // OpenCode finishes before the stream is open: the idle event reaches nobody.
    await d.fake("/__emit", { events: [{ type: "session.status", properties: { sessionID: "ses_busy", status: { type: "idle" } } }] });
    await until(() => d.inbox.some((m) => m.type === "event" && m.part.type === "turn_result"), 10000);
    const states = d.inbox.filter((m) => m.type === "event" && m.part.type === "session_state").map((m: any) => m.part.state);
    expect(states.at(-1)).toBe("idle");
  });

  it("a prompt waiting for a slow reconnect is not ended by the resync that comes with it", async () => {
    const d = await boot({ env: { FAKE_OPENCODE_STREAM_DELAY_MS: "3500" } });
    const s = await d.open();
    await until(() => d.requests("GET", "/global/event").length === 1);
    await new Promise((r) => setTimeout(r, 3700));
    await d.fake("/__drop");
    await new Promise((r) => setTimeout(r, 200));
    await s.prompt("hi");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1, 15000);
    await new Promise((r) => setTimeout(r, 500));
    expect(s.parts().some((p) => p.type === "turn_result")).toBe(false);
    expect(s.states().at(-1)).toBe("running");
  });
});


describe("OpenCode rewind", { timeout: TEST_MS }, () => {
  const diff = (file: string, additions: number, deletions: number) => ({ file, additions, deletions });
  const user = (id: string, text: string, diffs: object[] = []) => ({ info: { id, role: "user", sessionID: "ses_rw", agent: "build", summary: { diffs } }, parts: [{ id: `${id}_p`, sessionID: "ses_rw", messageID: id, type: "text", text }] });
  const messages = [user("msg_u1", "one"), user("msg_u2", "two", [diff("a.ts", 2, 1)]), user("msg_u3", "three", [diff("a.ts", 1, 0), diff("b.ts", 3, 0)]), user("msg_u4", "four")];
  const row = (project: string, extra: object = {}) => ({ id: "ses_rw", slug: "rw", projectID: "global", directory: project, title: "Rewind", version: "1.18.34", time: { created: 1, updated: 2 }, ...extra });
  /** A stored OpenCode session, subscribed. */
  async function restored(o: { revert?: string; busy?: boolean; env?: Record<string, string> } = {}) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const d = await boot({ root, data: { sessions: [row(project, o.revert ? { revert: { messageID: o.revert, snapshot: "s" } } : {})], messages: { ses_rw: messages }, busy: o.busy ? ["ses_rw"] : [] }, env: o.env });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    await d.ok({ type: "session.list" });
    const sub = await d.ok({ type: "session.subscribe", sessionId: "ses_rw", sinceSeq: 0, paged: true });
    const parts = () => d.inbox.filter((m): m is Extract<ServerMessage, { type: "event" }> => m.type === "event" && m.sessionId === "ses_rw").map((m) => m.part);
    // The restore emits the stored history before the subscribe, and session.subscribe awaits the local settings files before its snapshot (GH-763): the history and
    // the commands part may be in the snapshot, not in events. A part in seen() says nothing about the read after the stream connected: streamRead() waits for that one.
    const snapshotParts: Part[] = [...sub.snapshot.heads.map((e: { part: Part }) => e.part), ...sub.snapshot.page.parts];
    /** What the page has: the snapshot, then the events. */
    const seen = () => [...snapshotParts, ...parts()];
    /** The read after the stream connected (the second message read, after the restore's) has started, plus 150 ms for its answer and apply: the client sees no signal of the apply (re-emitted parts may be in the snapshot or in events). */
    const streamRead = async () => {
      await until(() => d.requests("GET", "/session/ses_rw/message").length >= 2);
      await new Promise((x) => setTimeout(x, 150));
    };
    return { d, sub, parts, seen, streamRead, preview: (id: string) => d.ok({ type: "session.rewindPreview", sessionId: "ses_rw", userMessageId: id }), rewind: (id: string, mode: string) => d.request({ type: "session.rewind", sessionId: "ses_rw", userMessageId: id, mode }) };
  }

  it("the preview sums the files of the message's turn and every later one, counting only messages still shown after an earlier rewind; modes are both with files, conversation without", async () => {
    const r = await restored();
    expect(await r.preview("msg_u2")).toEqual({ filesChanged: ["a.ts", "b.ts"], insertions: 6, deletions: 1, conversation: true, modes: ["both"] });
    expect(await r.preview("msg_u4")).toEqual({ filesChanged: [], insertions: 0, deletions: 0, conversation: true, modes: ["conversation"] });
    const r2 = await restored({ revert: "msg_u3" });
    expect(await r2.preview("msg_u1")).toEqual({ filesChanged: ["a.ts"], insertions: 2, deletions: 1, conversation: true, modes: ["both"] });
  });

  it("rewind posts the revert, emits the rewind part and refuses a mode the preview does not offer", async () => {
    const r = await restored();
    expect(await r.rewind("msg_u2", "conversation")).toMatchObject({ type: "error", code: "rewind_failed" });
    expect(await r.rewind("msg_u4", "code")).toMatchObject({ type: "error", code: "rewind_failed" });
    expect(r.d.requests("POST", "/session/ses_rw/revert")).toHaveLength(0);
    expect(await r.rewind("msg_u2", "both")).toMatchObject({ type: "reply" });
    expect(r.d.requests("POST", "/session/ses_rw/revert")[0]).toMatchObject({ body: { messageID: "msg_u2" }, query: { directory: r.d.project } });
    await until(() => r.parts().some((p) => p.type === "rewind"));
    // The session.updated of our own revert adds no second rewind part.
    await new Promise((x) => setTimeout(x, 150));
    expect(r.parts().filter((p) => p.type === "rewind")).toMatchObject([{ userMessageId: "msg_u2" }]);
  });

  it("rewind is refused while a turn runs", async () => {
    const r = await restored({ busy: true });
    expect(await r.rewind("msg_u2", "both")).toMatchObject({ type: "error", code: "rewind_failed", message: "Stop the turn first" });
    expect(r.d.requests("POST", "/session/ses_rw/revert")).toHaveLength(0);
  });

  it("a restored reverted session hides the cut messages", async () => {
    const r = await restored({ revert: "msg_u3" });
    expect(r.sub.snapshot.page.parts.map((p: any) => p.id)).toEqual(["msg_u1", "msg_u2"]);
  });

  it("/undo, /undo, /redo and /redo walk the revert point; each is local: no echo, no prompt, reply local", async () => {
    const r = await restored();
    await r.streamRead();
    const run = (text: string) => r.d.ok({ type: "session.prompt", sessionId: "ses_rw", text });
    const reverts = () => r.d.requests("POST", "/session/ses_rw/revert").map((q) => q.body.messageID);
    // The reply carries the undone prompt: the web puts it back into the prompt box.
    expect(await run("/undo")).toEqual({ local: true, draft: { text: "four", images: [] } });
    await until(() => r.parts().some((p) => p.type === "rewind" && p.userMessageId === "msg_u4"));
    expect(reverts()).toEqual(["msg_u4"]);
    expect(await run("/undo")).toEqual({ local: true, draft: { text: "three", images: [] } });
    await until(() => r.parts().some((p) => p.type === "rewind" && p.userMessageId === "msg_u3"));
    expect(reverts()).toEqual(["msg_u4", "msg_u3"]);
    // Redo moves the revert point to the next undone message: the messages before it are read again.
    const shown = () => r.parts().filter((p) => p.id === "msg_u3").length;
    const before = shown();
    await run("/redo");
    await until(() => reverts().length === 3 && shown() > before);
    expect(reverts()[2]).toBe("msg_u4");
    // The last undone message is redone with unrevert.
    await run("/redo");
    await until(() => r.d.requests("POST", "/session/ses_rw/unrevert").length === 1);
    expect(r.parts().filter((p) => p.type === "user_text" && p.text.startsWith("/"))).toEqual([]);
    expect(r.d.requests("POST", "/session/ses_rw/prompt_async")).toHaveLength(0);
    expect(r.parts().filter((p) => p.type === "notice")).toEqual([]);
  });

  it("a message sent after Stop in a session restored while busy waits for the aborted turn and starts the next one", async () => {
    const r = await restored({ busy: true });
    await Promise.all([r.d.ok({ type: "session.interrupt", sessionId: "ses_rw" }), r.d.ok({ type: "session.prompt", sessionId: "ses_rw", text: "next" })]);
    await until(() => r.d.requests("POST", "/session/ses_rw/prompt_async").length === 1);
    // The aborted turn ended (idle), then "next" started a new turn (running again); sent into the aborted loop it would leave the session idle.
    const states = () => r.parts().filter((p) => p.type === "session_state").map((p) => (p as { state: string }).state);
    await until(() => states().at(-1) === "running");
    expect(states()).toContain("idle");
  });

  it("/undo and /redo with nothing to do are notices; with arguments or while a turn runs they are not run", async () => {
    const r = await restored({ revert: "msg_u1" });
    const run = (text: string) => r.d.ok({ type: "session.prompt", sessionId: "ses_rw", text });
    const notices = () => r.parts().filter((p) => p.type === "notice").map((p) => (p as { text: string }).text);
    // Nothing to undo: a local reply without a draft.
    expect(await run("/undo")).toEqual({ local: true });
    await until(() => notices().includes("Nothing to undo"));
    const busy = await restored({ busy: true });
    await busy.d.ok({ type: "session.prompt", sessionId: "ses_rw", text: "/undo" });
    await until(() => busy.parts().some((p) => p.type === "notice" && p.text === "Stop the turn first"));
    expect(busy.d.requests("POST", "/session/ses_rw/revert")).toHaveLength(0);
  });

  it("the commands list has /compact, /undo and /redo first, before the server's", async () => {
    const r = await restored();
    await until(() => r.seen().some((p) => p.type === "commands"));
    const names = (r.seen().filter((p) => p.type === "commands").at(-1) as { commands: { name: string }[] }).commands.map((c) => c.name);
    expect(names.slice(0, 3)).toEqual(["compact", "undo", "redo"]);
    expect(names).toContain("review");
    // OpenCode's own name of /compact (GH-1310).
    expect((r.seen().filter((p) => p.type === "commands").at(-1) as { commands: { name: string; aliases?: string[] }[] }).commands[0]!.aliases).toContain("summarize");
  });

  it("/summarize is /compact", async () => {
    const d = await boot({ script: ["compact"] });
    const s = await d.open();
    expect(await s.prompt("/summarize")).toEqual({ local: true });
    await until(() => !!s.find("turn_result") && s.states().at(-1) === "idle");
    expect(d.requests("POST", `/session/${s.id}/summarize`)).toHaveLength(1);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(0);
  });

  it("/visualize is listed while the setting is on, not when off, and not when OpenCode has its own (that one runs as a server command)", { tags: ["regression"] }, async () => {
    const off = await boot({ script: [] });
    await off.ok({ type: "settings.set", patch: { chat: { visualize: false } } });
    expect((await off.ok({ type: "session.commands", cwd: off.project, engine: "opencode" })).commands.map((c: { name: string }) => c.name)).not.toContain("visualize");
    const own = await boot({ script: ["text"], env: { FAKE_OPENCODE_OWN_VISUALIZE: "1" } });
    const s = await own.open();
    await until(() => !!s.find("commands"));
    expect(s.find("commands")!.commands.filter((c) => c.name === "visualize")).toEqual([{ name: "visualize", description: "own", argumentHint: "" }]);
    await s.prompt("/visualize x");
    await until(() => own.requests("POST", `/session/${s.id}/command`).length === 1);
  });

  it("a revert made in OpenCode shows as a rewind; its unrevert brings the messages back", async () => {
    const r = await restored();
    await r.streamRead();
    await r.d.fake("/__revert", { sessionId: "ses_rw", messageID: "msg_u3" });
    await until(() => r.parts().some((p) => p.type === "rewind" && p.userMessageId === "msg_u3"));
    const cut = () => r.parts().filter((p) => p.id === "msg_u3").length;
    const before = cut();
    await r.d.fake("/__unrevert", { sessionId: "ses_rw" });
    await until(() => cut() > before);
  });

  it("an unrevert that comes while a slow read predating it is in flight brings the cut messages back", async () => {
    const r = await restored({ env: { FAKE_OPENCODE_MESSAGE_DELAY_MS: "600" } });
    // The read after the stream connected has finished (it re-emits the history), so none is in flight from before the revert.
    await until(() => r.parts().some((p) => p.type === "user_text" && p.id === "msg_u4"), 12000);
    await r.d.fake("/__revert", { sessionId: "ses_rw", messageID: "msg_u3" });
    await until(() => r.parts().some((p) => p.type === "rewind" && p.userMessageId === "msg_u3"));
    // A stream reconnect starts a read; its session row (still reverted) is read at once, its messages 600 ms later.
    const reads = r.d.requests("GET", "/session/ses_rw/message").length;
    await r.d.fake("/__drop");
    await until(() => r.d.requests("GET", "/session/ses_rw/message").length > reads, 12000);
    const cut = () => r.parts().filter((p) => p.id === "msg_u3").length;
    const before = cut();
    await r.d.fake("/__unrevert", { sessionId: "ses_rw" });
    await until(() => cut() > before, 3000);
  });
});

describe("OpenCode Aside and session management", { timeout: TEST_MS }, () => {
  const row = (project: string, id = "ses_own") => ({ id, slug: id, projectID: "global", directory: project, title: "Owner", version: "1.18.34", time: { created: 1, updated: 2 } });
  const msg = (id: string, info: object) => ({ info: { id, sessionID: "ses_own", ...info }, parts: [] });
  const done = { role: "assistant", time: { created: 1, completed: 2 } };
  const link = (d: Boot, id: string) => JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"))[id];
  async function owned(messages: object[], o: { root?: string; env?: Record<string, string> } = {}) {
    const root = o.root ?? realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const d = await boot({ root, script: ["text"], data: { sessions: [row(project)], messages: { ses_own: messages } }, env: o.env });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    // The list answers with the Claude items while OpenCode is still starting (seconds under load): wait until the OpenCode session is in it.
    for (let i = 0; i < 2400; i++) {
      if ((await d.ok({ type: "session.list" })).sessions.some((x: { id: string }) => x.id === "ses_own")) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    return d;
  }

  it("an Aside forks the whole history, titles the fork, writes a block that denies edit and prompts it; closing deletes it", async () => {
    const d = await owned([msg("msg_u1", { role: "user" }), msg("msg_a1", done)]);
    const { session } = await d.ok({ type: "aside.open", sessionId: "ses_own", text: "what is this?\nmore" });
    expect(d.requests("POST", "/session/ses_own/fork")[0]!.body).toEqual({});
    expect(d.requests("PATCH", `/session/${session.id}`)[0]!.body).toEqual({ title: "what is this?" });
    await until(() => d.requests("POST", `/session/${session.id}/prompt_async`).length === 1);
    const block = d.requests("PATCH", `/session/${session.id}`).flatMap((r) => r.body.permission ?? []);
    expect(block).toContainEqual({ permission: "edit", pattern: "*", action: "deny" });
    expect(d.requests("PATCH", `/session/${session.id}`).findIndex((r) => r.body.permission)).toBeGreaterThan(-1);
    expect(link(d, session.id)).toMatchObject({ ownerId: "ses_own", readOnly: true });
    // An open Aside is not listed (GH-1352).
    expect((await d.ok({ type: "session.list" })).sessions.map((s: any) => s.id)).toEqual(["ses_own"]);
    await d.ok({ type: "aside.close", sessionId: session.id });
    // Not awaited by the daemon call above: wait for the request to arrive.
    await until(() => d.requests("DELETE", `/session/${session.id}`).length > 0);
    expect(d.requests("DELETE", `/session/${session.id}`)).toHaveLength(1);
    expect((await d.ok({ type: "session.list" })).sessions.map((s: any) => s.id)).toEqual(["ses_own"]);
  });

  it("session.fork at a prompt makes a listed session of the history before it, with this session's settings; without a message it copies all; an unknown message id is OpenCode's failure", async () => {
    const d = await owned([msg("msg_u1", { role: "user" }), msg("msg_a1", done), msg("msg_u2", { role: "user" }), msg("msg_a2", done)]);
    const r = await d.ok({ type: "session.fork", sessionId: "ses_own", messageId: "msg_u2" });
    expect(r.session.id).not.toBe("ses_own");
    expect(d.requests("POST", "/session/ses_own/fork").at(-1)!.body).toEqual({ messageID: "msg_u2" });
    expect(link(d, r.session.id)).toBeDefined();
    expect((await d.ok({ type: "session.list" })).sessions.map((s: any) => s.id)).toContain(r.session.id);
    const all = await d.ok({ type: "session.fork", sessionId: "ses_own" });
    expect(d.requests("POST", "/session/ses_own/fork").at(-1)!.body).toEqual({});
    expect(all.session.id).not.toBe(r.session.id);
    expect(await d.request({ type: "session.fork", sessionId: "ses_none", messageId: "msg_u2" })).toMatchObject({ type: "error", code: "unknown_session" });
    expect(await d.request({ type: "session.fork", sessionId: "ses_own", messageId: 5 })).toMatchObject({ type: "error", code: "bad_request" });
  });

  it("session.fork without a message cuts like an Aside: before an unfinished assistant step; a session without messages cannot be forked (GH-1310)", async () => {
    const running = { role: "assistant", time: { created: 1 } };
    const d = await owned([msg("msg_u1", { role: "user" }), msg("msg_a1", done), msg("msg_u2", { role: "user" }), msg("msg_a2", running)]);
    await d.ok({ type: "session.fork", sessionId: "ses_own" });
    expect(d.requests("POST", "/session/ses_own/fork").at(-1)!.body).toEqual({ messageID: "msg_a2" });
    const empty = await owned([]);
    expect(await empty.request({ type: "session.fork", sessionId: "ses_own" })).toMatchObject({ type: "error", code: "fork_unavailable" });
  });

  it("session.share returns OpenCode's link, the same link a second time, unshare removes it; a refused share fails with OpenCode's message", async () => {
    const d = await owned([msg("msg_u1", { role: "user" }), msg("msg_a1", done)]);
    const first = await d.ok({ type: "session.share", sessionId: "ses_own", on: true });
    expect(first.url).toBe("https://example.com/s/ses_own");
    expect((await d.ok({ type: "session.share", sessionId: "ses_own", on: true })).url).toBe(first.url);
    expect(d.requests("POST", "/session/ses_own/share")).toHaveLength(1);
    expect(await d.ok({ type: "session.share", sessionId: "ses_own", on: false })).toEqual({});
    expect(d.requests("DELETE", "/session/ses_own/share")).toHaveLength(1);
    await d.fake("/__fail", { path: "POST /session/ses_own/share" });
    expect(await d.request({ type: "session.share", sessionId: "ses_own", on: true })).toMatchObject({ type: "error", code: "share_failed", message: expect.stringContaining("failed on purpose") });
    expect(await d.request({ type: "session.share", sessionId: "ses_own", on: "yes" })).toMatchObject({ type: "error", code: "bad_request" });
    expect(await d.request({ type: "session.share", sessionId: "ses_none", on: true })).toMatchObject({ type: "error", code: "unknown_session" });
    expect((await d.ok({ type: "session.list" })).sessions.find((x: any) => x.id === "ses_own").capabilities.share).toBe(true);
  });

  it("quick compact creates a session with the digest as a message that gets no reply and may read its files", async () => {
    vi.stubEnv("XDG_CONFIG_HOME", mkdtempSync(join(tmpdir(), "qc-cfg-")));
    try {
      const d = await owned([{ ...msg("msg_u1", { role: "user" }), parts: [{ id: "p1", sessionID: "ses_own", messageID: "msg_u1", type: "text", text: "remember ZEBRA-7781" }] }, msg("msg_a1", done)]);
      const r = await d.ok({ type: "session.quickCompact", sessionId: "ses_own" });
      expect(r.session.id).not.toBe("ses_own");
      const sent = d.requests("POST", `/session/${r.session.id}/message`);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.body.noReply).toBe(true);
      expect(String(sent[0]!.body.parts[0].text)).toContain("source=ses_own");
      const created = d.requests("POST", "/session").at(-1)!.body.permission;
      expect(created).toContainEqual(expect.objectContaining({ permission: "external_directory", action: "allow" }));
      expect(d.requests("POST", `/session/${r.session.id}/prompt_async`)).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  describe("quick compact in place on OpenCode 1.19 (opencode.db written while the server runs)", () => {
    // OpenCode ids sort by time (opencode-id.ts): the history is older than the rows the compact writes.
    const U = "msg_000000000001AAAAAAAAAAAAAA";
    const A = "msg_000000000002AAAAAAAAAAAAAA";
    // The layout of OpenCode 1.19.5's tables (development-docs GH-1019 oc1-probe); `extra` adds a column OpenCode does not have.
    const database = (dir: string, project: string, extra = "") => {
      mkdirSync(dir, { recursive: true });
      const db = new DatabaseSync(join(dir, "opencode.db"));
      db.exec(`CREATE TABLE session (id text PRIMARY KEY, project_id text NOT NULL, directory text NOT NULL, title text NOT NULL, revert text, time_created integer NOT NULL, time_updated integer NOT NULL, time_compacting integer);
        CREATE TABLE message (id text PRIMARY KEY, session_id text NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL${extra});
        CREATE TABLE part (id text PRIMARY KEY, message_id text NOT NULL, session_id text NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL);`);
      db.prepare("INSERT INTO session VALUES ('ses_own', 'global', ?, 'Owner', NULL, 1, 2, NULL)").run(project);
      const user = { role: "user", time: { created: 1 }, agent: "build", model: { providerID: "deepseek", modelID: "deepseek-flash" } };
      const assistant = { role: "assistant", parentID: U, mode: "build", agent: "build", path: { cwd: project, root: project }, providerID: "deepseek", modelID: "deepseek-flash", time: { created: 1, completed: 2 }, finish: "stop" };
      const ins = db.prepare(`INSERT INTO message (id, session_id, time_created, time_updated, data${extra ? ", extra" : ""}) VALUES (?, 'ses_own', ?, ?, ?${extra ? ", ''" : ""})`);
      ins.run(U, 1, 1, JSON.stringify(user));
      ins.run(A, 2, 2, JSON.stringify(assistant));
      db.close();
      return join(dir, "opencode.db");
    };
    const history = [{ ...msg(U, { role: "user" }), parts: [{ id: "p1", sessionID: "ses_own", messageID: U, type: "text", text: "remember ZEBRA-7781" }] }, msg(A, done)];
    const setup = async (extra = "", messages: object[] = history) => {
      const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
      const file = database(join(root, "oc-data"), join(root, "project"), extra);
      const d = await owned(messages, { root, env: { FAKE_OPENCODE_VERSION: "1.19.5", FAKE_OPENCODE_DATA_DIR: join(root, "oc-data") } });
      await d.ok({ type: "session.subscribe", sessionId: "ses_own", sinceSeq: 0 });
      return { d, file };
    };

    it("keeps the session id, writes the user compaction marker and the summary message after the history, and shows the digest card", async () => {
      vi.stubEnv("XDG_CONFIG_HOME", mkdtempSync(join(tmpdir(), "qc-cfg-")));
      try {
        const { d, file } = await setup();
        const r = await d.ok({ type: "session.quickCompact", sessionId: "ses_own" });
        expect(r.session.id).toBe("ses_own");
        expect(r.fallback).toBeUndefined();
        expect(d.requests("POST", "/session")).toEqual([]);
        const db = new DatabaseSync(file, { readOnly: true });
        const rows = db.prepare("SELECT id, data FROM message WHERE session_id = 'ses_own' ORDER BY time_created, id").all() as { id: string; data: string }[];
        const parts = db.prepare("SELECT message_id, data FROM part WHERE session_id = 'ses_own' ORDER BY id").all() as { message_id: string; data: string }[];
        db.close();
        expect(rows.map((m) => m.id).slice(0, 2)).toEqual([U, A]);
        const [user, summary] = rows.slice(2).map((m) => ({ id: m.id, ...JSON.parse(m.data) }));
        expect(user).toMatchObject({ role: "user", agent: "build", model: { providerID: "deepseek", modelID: "deepseek-flash" } });
        expect(summary).toMatchObject({ role: "assistant", parentID: user.id, summary: true, finish: "stop", mode: "build", providerID: "deepseek", modelID: "deepseek-flash" });
        expect(summary.time.created).toBeGreaterThan(user.time.created);
        expect(parts.map((p) => [p.message_id, JSON.parse(p.data).type])).toEqual([[user.id, "compaction"], [summary.id, "text"]]);
        const digest = JSON.parse(parts[1]!.data).text as string;
        expect(digest).toMatch(/^\[claude-ui quick compact\] source=ses_own/);
        const card = d.inbox.filter((m: any) => m.type === "event" && m.sessionId === "ses_own" && m.part.type === "compaction").at(-1) as any;
        expect(card.part).toMatchObject({ trigger: "manual", summary: digest });
        // The session may read the digest's files: the allow rule for the quick-compact folder is saved on it.
        await until(() => d.requests("PATCH", "/session/ses_own").some((r) => JSON.stringify(r.body.permission ?? []).includes("quick-compact")));
        const saved = d.requests("PATCH", "/session/ses_own").flatMap((r) => r.body.permission ?? []);
        expect(saved).toContainEqual(expect.objectContaining({ permission: "external_directory", pattern: expect.stringMatching(/quick-compact[\\/]\*$/), action: "allow" }));
        // Every tab saw the queue lock open and close.
        expect(d.inbox.filter((m: any) => m.type === "event" && m.sessionId === "ses_own" && m.part.type === "quick_compact").map((m: any) => m.part.running)).toEqual([true, false]);
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("a table layout it was not checked on writes nothing and makes a new session, saying why", async () => {
      vi.stubEnv("XDG_CONFIG_HOME", mkdtempSync(join(tmpdir(), "qc-cfg-")));
      try {
        const { d, file } = await setup(", extra text NOT NULL");
        const r = await d.ok({ type: "session.quickCompact", sessionId: "ses_own" });
        expect(r.session.id).not.toBe("ses_own");
        expect(r.fallback).toContain("message table");
        const db = new DatabaseSync(file, { readOnly: true });
        expect((db.prepare("SELECT count(*) AS n FROM message").get() as { n: number }).n).toBe(2);
        db.close();
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("a layout it was not checked on while a background subagent runs refuses: no confirm was asked, a new session would leave the task reporting here", async () => {
      vi.stubEnv("XDG_CONFIG_HOME", mkdtempSync(join(tmpdir(), "qc-cfg-")));
      try {
        const bg = { type: "tool", callID: "call_bg", tool: "task", state: { status: "completed", input: { description: "dig", prompt: "p", subagent_type: "general" }, metadata: { sessionId: "ses_kid", background: true }, time: { start: 1, end: 1 } } };
        const working = [history[0], { ...history[1], parts: [{ id: "p2", sessionID: "ses_own", messageID: A, ...bg }] }];
        const { d } = await setup(", extra text NOT NULL", working as object[]);
        expect(await d.request({ type: "session.quickCompact", sessionId: "ses_own" })).toMatchObject({ type: "error", code: "quick_compact_busy", message: expect.stringContaining("Background task running") });
        expect(d.requests("POST", "/session")).toEqual([]);
      } finally {
        vi.unstubAllEnvs();
      }
    });
  });

  it("a running owner turn is forked before its unfinished assistant message", async () => {
    const d = await owned([msg("msg_u1", { role: "user" }), msg("msg_a1", done), msg("msg_u2", { role: "user" }), msg("msg_a2", { role: "assistant", time: { created: 3 } })]);
    await d.ok({ type: "aside.open", sessionId: "ses_own", text: "q" });
    expect(d.requests("POST", "/session/ses_own/fork")[0]!.body).toEqual({ messageID: "msg_a2" });
  });

  it("an Aside after a rewind forks at the revert message and ignores the cut messages", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const msgs = [msg("msg_u1", { role: "user" }), msg("msg_a1", done), msg("msg_u2", { role: "user" }), msg("msg_a2", done)];
    const d = await boot({ root, script: ["text"], data: { sessions: [{ ...row(project), revert: { messageID: "msg_u2", snapshot: "s" } }], messages: { ses_own: msgs } } });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    await d.ok({ type: "session.list" });
    await d.ok({ type: "aside.open", sessionId: "ses_own", text: "q" });
    expect(d.requests("POST", "/session/ses_own/fork")[0]!.body).toEqual({ messageID: "msg_u2" });
  });

  it("an owner without messages is refused and nothing is forked", async () => {
    const d = await owned([]);
    expect(await d.request({ type: "aside.open", sessionId: "ses_own", text: "q" })).toMatchObject({ type: "error", code: "aside_unavailable" });
    expect(d.requests("POST", "/session/ses_own/fork")).toHaveLength(0);
  });

  it("a failure after the fork deletes the fork", async () => {
    const d = await owned([msg("msg_u1", { role: "user" })]);
    expect(await d.request({ type: "aside.open", sessionId: "ses_own", text: "fail-title" })).toMatchObject({ type: "error", code: "aside_failed" });
    const forked = d.requests("POST", "/session/ses_own/fork").length;
    expect(forked).toBe(1);
    expect(d.requests("DELETE", /^\/session\/ses_fake/)).toHaveLength(1);
  });

  it("Keep as session drops the link", async () => {
    const d = await owned([msg("msg_u1", { role: "user" })]);
    const { session } = await d.ok({ type: "aside.open", sessionId: "ses_own", text: "q" });
    await d.ok({ type: "aside.keep", sessionId: session.id });
    expect(link(d, session.id).ownerId).toBeUndefined();
  });

  it.each([
    ["the fork of a Fork run", "ses_forked", "call_fork", "fork", { description: "map it", prompt: "go" }, { forkOf: { sessionId: "ses_own", callId: "call_fork", prefix: 1 } }],
    ["an inline task's session (a child session OpenCode may list)", "ses_inline", "call_inline", "inline_task", { prompt: "find foo" }, { inlineOf: { sessionId: "ses_own", callId: "call_inline" } }],
  ])("%s is hidden from the list but its link stays; the parent restores the call's steps from it; deleting the parent deletes it", async (_n, child, callID, tool, input, saved) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const text = (id: string, mid: string, t: string, sid = "ses_own") => ({ id, type: "text", messageID: mid, sessionID: sid, text: t, time: { start: 1, end: 2 } });
    const call = { id: "prt_c", type: "tool", messageID: "msg_a1", callID, tool: `claude-ui-abcdefghij_${tool}`, state: { status: "completed", input, output: "{}", time: { start: 1, end: 2 } } };
    const messages = {
      ses_own: [{ info: { id: "msg_u1", sessionID: "ses_own", role: "user" }, parts: [text("prt_u1", "msg_u1", "dig in")] }, { info: { id: "msg_a1", sessionID: "ses_own", ...done }, parts: [call] }],
      [child]: [{ info: { id: "msg_c1", sessionID: child, role: "user" }, parts: [text("prt_c1", "msg_c1", "dig in", child)] }, { info: { id: "msg_c2", sessionID: child, ...done }, parts: [text("prt_c2", "msg_c2", "the answer", child)] }],
    };
    // An entry older than the prune grace period: it stays only because the list knows the child's id.
    writeFileSync(join(root, "sessions.json"), JSON.stringify({ [child]: { ...saved, saved: 1 } }));
    const d = await boot({ root, script: ["text"], data: { sessions: [row(project), row(project, child)], messages } });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    for (let i = 0; i < 2400; i++) {
      if ((await d.ok({ type: "session.list" })).sessions.some((x: { id: string }) => x.id === "ses_own")) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect((await d.ok({ type: "session.list" })).sessions.map((s: any) => s.id)).toEqual(["ses_own"]);
    expect(link(d, child)).toMatchObject(saved);
    await d.ok({ type: "session.subscribe", sessionId: "ses_own", sinceSeq: 0 });
    const parts = d.inbox.filter((m): m is Extract<ServerMessage, { type: "event" }> => m.type === "event" && m.sessionId === "ses_own").map((m) => m.part);
    // a part is emitted again at a resync (same id replaces)
    expect(new Set(parts.filter((p) => p.parentId === callID).map((p) => `${p.id}:${p.type === "assistant_text" && p.text}`))).toEqual(new Set(["prt_c2:the answer"]));
    await d.ok({ type: "session.delete", sessionId: "ses_own" });
    expect(d.requests("DELETE", `/session/${child}`)).toHaveLength(1);
    expect(link(d, child)).toBeUndefined();
  });

  it("rename, archive, unarchive and delete go to OpenCode", async () => {
    const d = await owned([msg("msg_u1", { role: "user" })]);
    await d.ok({ type: "session.rename", sessionId: "ses_own", title: " New name " });
    expect(d.requests("PATCH", "/session/ses_own")[0]!.body).toEqual({ title: "New name" });
    await d.ok({ type: "session.archive", sessionId: "ses_own", archived: true });
    expect(d.requests("PATCH", "/session/ses_own")[1]!.body.time.archived).toBeGreaterThan(0);
    expect((await d.ok({ type: "session.list" })).sessions[0]).toMatchObject({ title: "New name", archived: true });
    await d.ok({ type: "session.archive", sessionId: "ses_own", archived: false });
    expect(d.requests("PATCH", "/session/ses_own")[2]!.body).toEqual({ time: { archived: 0 } });
    await d.ok({ type: "session.delete", sessionId: "ses_own" });
    expect(d.requests("DELETE", "/session/ses_own")).toHaveLength(1);
    expect((await d.ok({ type: "session.list" })).sessions).toEqual([]);
  });
});

describe("OpenCode orchestration", { timeout: TEST_MS }, () => {
  const on = (d: Boot) => d.ok({ type: "settings.set", patch: { orchestration: { enabled: true, workerCap: 20 } } });
  /** The bearer token of the session's attach (`POST /mcp`), once it came. */
  const attached = async (d: Boot, id: string) => {
    await until(() => d.requests("POST", "/mcp").some((r) => r.body.name === mcpName(id)));
    return d.requests("POST", "/mcp").find((r) => r.body.name === mcpName(id))!.body;
  };
  const mcpClient = async (url: string, bearer: string) => {
    const c = new Client({ name: "test", version: "1" });
    await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: bearer } } }));
    cleanups.push(() => void c.close());
    return c;
  };
  const json = (r: any) => JSON.parse(r.content[0].text);

  it("begin attaches the session's MCP server with the daemon URL and a bearer; the route serves the tools bound to that coordinator, only with that token", async () => {
    const d = await boot({ script: ["text"] });
    await on(d);
    const s = await d.open();
    const body = await attached(d, s.id);
    const port = (d.http.address() as AddressInfo).port;
    expect(body).toMatchObject({ name: `orchestration-${s.id.slice(-10)}`, config: { type: "remote", url: `http://127.0.0.1:${port}/opencode-mcp`, oauth: false, timeout: 30 * 60_000 + 60_000 } });
    const bearer: string = body.config.headers.authorization;
    expect(bearer).toMatch(/^Bearer .{40,}$/);
    expect(d.requests("POST", "/mcp")[0]!.query).toEqual({ directory: d.project });
    for (const authorization of [undefined, "Bearer wrong"]) expect((await fetch(body.config.url, { method: "POST", headers: { ...(authorization && { authorization }), "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    const c = await mcpClient(body.config.url, bearer);
    expect((await c.listTools()).tools.map((t) => t.name)).toEqual(expect.arrayContaining(["worker_start", "worker_list", "worker_wait"]));
    // A worker started through the route belongs to this coordinator; absent engine = the coordinator's (OpenCode).
    const started = json(await c.callTool({ name: "worker_start", arguments: { name: "w1", cwd: d.project, prompt: "do it" } }));
    expect(started).toMatchObject({ name: "w1", engine: "opencode", mode: "config" });
    expect(started.sessionId).toMatch(/^ses_/);
    await until(() => d.requests("POST", `/session/${started.sessionId}/prompt_async`).length === 1);
    expect(d.requests("POST", `/session/${started.sessionId}/prompt_async`)[0]!.body.parts[0].text).toBe("do it");
    expect(json(await c.callTool({ name: "worker_list", arguments: {} })).workers.map((w: any) => w.sessionId)).toEqual([started.sessionId]);
    // OpenCode connects again (restart, dispose): a new initialize replaces the MCP session.
    const again = await mcpClient(body.config.url, bearer);
    expect(json(await again.callTool({ name: "worker_list", arguments: {} })).workers).toHaveLength(1);
    // A Peer message over the same route reaches an OpenCode worker as a prompt.
    const other = json(await again.callTool({ name: "worker_start", arguments: { name: "w2", cwd: d.project, prompt: "do it too" } }));
    const linked = json(await again.callTool({ name: "peer_link", arguments: { topic: "t", workers: [{ name: "w1", task: "a", when: "b" }, { name: "w2", task: "c", when: "d" }] } }));
    expect(linked.peers).toHaveLength(2);
    const w1 = await mcpClient((await attached(d, started.sessionId)).config.url, (await attached(d, started.sessionId)).config.headers.authorization);
    expect(json(await w1.callTool({ name: "peer_send", arguments: { to: "w2", text: "port 4613" } }))).toMatchObject({ sessionId: other.sessionId });
    await until(() => d.requests("POST", `/session/${other.sessionId}/prompt_async`).some((r) => r.body.parts[0].text.startsWith("[claude-ui peer message]") && r.body.parts[0].text.includes("port 4613")));
  });

  it("a Peer message starts no turn of an OpenCode worker after its Stop: one sent while the Stop is under way, and one that waited when Stop came again", { tags: ["regression"] }, async () => {
    const d = await boot({ script: ["abort", "abort", "text"], env: { FAKE_OPENCODE_ABORT_DELAY_MS: "1500" } });
    await on(d);
    const body = await attached(d, (await d.open()).id);
    const c = await mcpClient(body.config.url, body.config.headers.authorization);
    const start = async (name: string) => json(await c.callTool({ name: "worker_start", arguments: { name, cwd: d.project, prompt: "do it", keepOpen: true } })).sessionId as string;
    const texts = (id: string) => d.requests("POST", `/session/${id}/prompt_async`).map((r) => r.body.parts[0].text as string);
    const w1 = await start("w1");
    await until(() => texts(w1).length === 1);
    const w2 = await start("w2");
    await until(() => texts(w2).length === 1);
    await c.callTool({ name: "peer_link", arguments: { topic: "t", workers: [{ name: "w1", task: "a", when: "b" }, { name: "w2", task: "c", when: "d" }] } });
    await until(() => texts(w2).length === 2);
    const a = (await attached(d, w1)).config;
    const from = await mcpClient(a.url, a.headers.authorization);
    const send = (text: string) => from.callTool({ name: "peer_send", arguments: { to: "w2", text } }) as Promise<{ isError?: boolean; content: { text: string }[] }>;
    await d.ok({ type: "session.interrupt", sessionId: w2 });
    const refused = await send("sent during the Stop");
    expect(refused.content[0]!.text).toMatch(/w2 was stopped/);
    // The user goes on, so a Peer may write again; both wait for the end of the stopped turn. Then Stop again.
    await d.ok({ type: "session.prompt", sessionId: w2, text: "go on" });
    expect((await send("waits for the end")).isError).toBeFalsy();
    await d.ok({ type: "session.interrupt", sessionId: w2 });
    await until(() => texts(w2).includes("go on"));
    await new Promise((r) => setTimeout(r, 300));
    expect(texts(w2).filter((t) => t.startsWith("[claude-ui peer message]"))).toEqual([]);
  });

  it("a worker_start that is stopped while it makes the worktree leaves no worktree, branch or worker", { tags: ["regression"] }, async () => {
    const d = await boot({ script: ["text"] });
    await on(d);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: d.project, encoding: "utf8" });
    git("init", "-q", "-b", "main");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "one");
    // Git holds the new worktree until `go` exists.
    const held = join(d.root, "held");
    const go = join(d.root, "go");
    writeFileSync(join(d.project, ".git", "hooks", "post-checkout"), `#!/bin/sh\n: > "${held}"\nwhile [ ! -f "${go}" ]; do sleep 0.05; done\n`, { mode: 0o755 });
    const s = await d.open();
    const { url, headers } = (await attached(d, s.id)).config;
    const c = await mcpClient(url, headers.authorization);
    const ctl = new AbortController();
    const call = c.callTool({ name: "worker_start", arguments: { name: "w1", project: d.project, branch: "late", prompt: "do it" } }, undefined, { signal: ctl.signal });
    call.catch(() => {});
    await until(() => existsSync(held));
    ctl.abort();
    await expect(call).rejects.toThrow();
    // The cancel is a request of its own; a later one is answered after it.
    await c.callTool({ name: "worker_list", arguments: {} });
    writeFileSync(go, "");
    await until(() => !existsSync(join(d.project, ".claude", "worktrees", "late")));
    await until(() => git("branch", "--list", "late") === "");
    expect(json(await c.callTool({ name: "worker_list", arguments: {} })).workers).toEqual([]);
    expect(d.requests("POST", "/session").filter((r) => r.path === "/session")).toHaveLength(1);
  });

  it("/clear in a coordinator: the workers and the tools go to the new session; the old session's tools connection is dropped and a prompt there makes a fresh one that sees no workers", async () => {
    const d = await boot({ script: ["text"] });
    await on(d);
    const s = await d.open();
    const first = await attached(d, s.id);
    const old = await mcpClient(first.config.url, first.config.headers.authorization);
    const w = json(await old.callTool({ name: "worker_start", arguments: { name: "w1", cwd: d.project, prompt: "do it" } }));
    expect(await s.prompt("/clear")).toEqual({ local: true });
    const heir = (s.find("session_cleared") as { sessionId: string }).sessionId;
    // The heir's tools list the worker.
    const hb = await attached(d, heir);
    const heirClient = await mcpClient(hb.config.url, hb.config.headers.authorization);
    expect(json(await heirClient.callTool({ name: "worker_list", arguments: {} })).workers.map((x: any) => x.sessionId)).toEqual([w.sessionId]);
    // The old session's connection left OpenCode and its route is gone: it no longer acts for the heir.
    await until(() => d.requests("POST", `/mcp/${mcpName(s.id)}/disconnect`).length === 1);
    await expect(old.callTool({ name: "worker_list", arguments: {} })).rejects.toThrow();
    // A prompt on the old session attaches again, on a binding of its own: no workers.
    await s.prompt("hi");
    await until(() => d.requests("POST", "/mcp").filter((r) => r.body.name === mcpName(s.id)).length === 2);
    const again = d.requests("POST", "/mcp").filter((r) => r.body.name === mcpName(s.id))[1]!.body;
    expect(again.config.headers.authorization).not.toBe(first.config.headers.authorization);
    const fresh = await mcpClient(again.config.url, again.config.headers.authorization);
    expect(json(await fresh.callTool({ name: "worker_list", arguments: {} })).workers).toEqual([]);
    expect(json(await heirClient.callTool({ name: "worker_list", arguments: {} })).workers).toHaveLength(1);
  });

  it("with a slow MCP load the attach waits instead of timing out: no warning, the server is attached before the prompt, the turn gets its reply (GH-681)", async () => {
    const d = await boot({ script: ["text"], env: { FAKE_OPENCODE_MCP_LOAD_MS: "4000" } });
    await on(d);
    const s = await d.open();
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"), 15_000);
    expect(s.parts().some((p) => p.type === "notice" && p.id.startsWith(`${s.id}:mcp_failed:`))).toBe(false);
    expect((await attached(d, s.id)).name).toBe(mcpName(s.id));
    const log = d.log().filter((l) => l.type === "request").map((l) => `${l.method} ${l.path}`);
    expect(log.indexOf("POST /mcp")).toBeLessThan(log.indexOf(`POST /session/${s.id}/prompt_async`));
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
    expect(s.parts().some((p) => p.type === "notice" && p.id.includes(":aborted:"))).toBe(false);
  });

  it("an attach that fails is a warning notice and the prompt is still sent (GH-681)", async () => {
    const d = await boot({ script: ["text"] });
    await on(d);
    const s = await d.open();
    await attached(d, s.id);
    await d.fake("/__fail", { path: "/mcp" });
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(s.find("notice", (n) => n.id.startsWith(`${s.id}:mcp_failed:`))).toMatchObject({ level: "warning", text: expect.stringMatching(/^Could not attach the orchestration tools to OpenCode: /) });
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(1);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
  });

  it("the mode block hides other sessions' tools, allows the own ones and asks for worker_start; tool keys map to the orchestration cards", async () => {
    const d = await boot({ script: ["text"] });
    await on(d);
    const s = await d.open();
    const name = mcpName(s.id);
    expect(d.requests("POST", "/session")[0]!.body.permission).toContainEqual({ permission: "orchestration-*", pattern: "*", action: "deny" });
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    const block = d.requests("PATCH", `/session/${s.id}`)[0]!.body.permission as Rule[];
    const at = (r: object) => block.findIndex((x) => JSON.stringify(x) === JSON.stringify(r));
    expect(at({ permission: "orchestration-*", pattern: "*", action: "deny" })).toBeGreaterThan(-1);
    expect(at({ permission: `${name}_*`, pattern: "*", action: "allow" })).toBeGreaterThan(at({ permission: "orchestration-*", pattern: "*", action: "deny" }));
    expect(at({ permission: `${name}_worker_start`, pattern: "*", action: "ask" })).toBeGreaterThan(at({ permission: `${name}_*`, pattern: "*", action: "allow" }));
    // The attach and its rules went in before the prompt.
    const log = d.log().filter((l) => l.type === "request").map((l) => `${l.method} ${l.path}`);
    expect(log.indexOf("POST /mcp")).toBeLessThan(log.indexOf(`POST /session/${s.id}/prompt_async`));
    const call = { id: "prt_ws", sessionID: s.id, messageID: "msg_ws", type: "tool", callID: "call_ws", tool: `${name}_worker_start`, state: { status: "pending", input: { name: "w2", cwd: d.project, prompt: "p", engine: "opencode" } } };
    await d.fake("/__emit", { directory: d.project, events: [{ type: "message.part.updated", properties: { part: call } }, { type: "permission.asked", properties: { id: "per_ws", sessionID: s.id, permission: call.tool, patterns: ["*"], always: ["*"], metadata: {}, tool: { messageID: "msg_ws", callID: "call_ws" } } }] });
    await until(() => !!s.find("permission_request"));
    expect(s.last("call_ws")).toMatchObject({ type: "tool_call", tool: "mcp__orchestration__worker_start" });
    expect(s.find("permission_request")).toMatchObject({ tool: "mcp__orchestration__worker_start", suggestions: [], title: expect.stringMatching(/^Start OpenCode worker w2 in config mode/) });
  });

  it("Auto mode on OpenCode 1: leaving Auto mode while the classifier runs shows the card; an allow verdict then answers nothing (GH-1195)", async () => {
    let release!: (v: string) => void;
    classifier.reply = () => new Promise<string>((r) => (release = r));
    classifier.calls.length = 0;
    cleanups.push(() => (classifier.reply = undefined));
    isolateConfig();
    const d = await boot({ script: ["bash"] });
    await d.ok({ type: "settings.set", patch: { opencode: { autoModel: "deepseek/flash" } } });
    const s = await d.open();
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "auto" });
    await s.prompt("run ls");
    await until(() => classifier.calls.length === 1);
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "default" });
    release("<block>no</block>");
    await until(() => !!s.find("permission_request"));
    expect(d.requests("POST", /\/permission\/.*\/reply/)).toEqual([]);
  });

  it("Auto mode on OpenCode 1: a permission in Never decide shows its card without a classifier call (GH-1234)", async () => {
    classifier.reply = () => "<block>no</block>";
    classifier.calls.length = 0;
    cleanups.push(() => (classifier.reply = undefined));
    isolateConfig();
    const d = await boot({ script: ["bash"] });
    await d.ok({ type: "settings.set", patch: { opencode: { autoModel: "deepseek/flash", autoSkipPermissions: ["bash"] } } });
    const s = await d.open();
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "auto" });
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    expect(classifier.calls).toHaveLength(0);
  });

  it("Auto mode on OpenCode 1: each verdict is one log record with the classifier message, and the user's answer on its card is the label (GH-1205)", async () => {
    classifier.reply = () => "unreadable";
    classifier.calls.length = 0;
    cleanups.push(() => (classifier.reply = undefined));
    isolateConfig();
    const d = await boot({ script: ["bash"] });
    await d.ok({ type: "settings.set", patch: { opencode: { autoModel: "deepseek/flash" } } });
    const s = await d.open();
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "auto" });
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    await d.ok({ type: "permission.respond", requestId: s.find("permission_request")!.requestId, decision: "allow" });
    let log = await readDecisionLog(logDir());
    for (let i = 0; i < 100 && !log.labels.size; i++) (await new Promise((r) => setTimeout(r, 25)), (log = await readDecisionLog(logDir())));
    expect(log.decisions).toHaveLength(1);
    expect(log.decisions[0]).toMatchObject({ kind: "decision", sessionId: s.id, engine: "opencode", project: d.project, verdict: "none", model: "deepseek/flash", input: classifier.calls[0]!.text, permission: expect.any(String) });
    expect(log.labels.get(log.decisions[0]!.requestId)).toMatchObject({ reply: "once" });
  });

  it("/auto-mode-eval on OpenCode 1 replays the logged cases with the current policy and sends the typed text with the report as a hidden part; during a turn it says Stop the turn first and calls no model (GH-1205)", async () => {
    classifier.reply = () => "<block>no</block>";
    classifier.calls.length = 0;
    cleanups.push(() => (classifier.reply = undefined));
    isolateConfig();
    const d = await boot({ script: ["text", "bash"] });
    await d.ok({ type: "settings.set", patch: { opencode: { autoModel: "deepseek/flash" } } });
    const s = await d.open();
    const empty = await s.prompt("/auto-mode-eval");
    expect(empty).toEqual({ local: true });
    await until(() => !!s.find("notice", (p) => p.text.includes("decision log is empty")));
    expect(classifier.calls).toHaveLength(0);
    const log = createDecisionLog({ dir: logDir() });
    const record = { v: 1 as const, kind: "decision" as const, at: "2026-01-01T00:00:00.000Z", requestId: "per_old", sessionId: "x", ocSession: "o", engine: "opencode" as const, project: d.project, permission: "bash", patterns: ["ls"], tool: "Bash", policyHash: "h", verdict: "allow" as const, reason: "", ms: 1, input: "## Transcript\n{}\n\n## Action\n{\"action\":{\"permission\":\"bash\"}}" };
    await log.append(record);
    await log.append({ v: 1, kind: "label", at: "2026-01-01T00:00:01.000Z", requestId: "per_old", reply: "reject" });
    await s.prompt("/auto-mode-eval 5");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1);
    expect(classifier.calls).toHaveLength(1);
    expect(classifier.calls[0]).toMatchObject({ model: "deepseek/flash", title: "Auto mode eval", text: record.input });
    const body = d.requests("POST", `/session/${s.id}/prompt_async`)[0]!.body as { parts: { text: string; synthetic?: boolean }[] };
    expect(body.parts.map((p) => p.synthetic ?? false)).toEqual([false, true]);
    expect(body.parts[0]!.text).toBe("/auto-mode-eval 5");
    expect(body.parts[1]!.text).toContain("agreement: 0% (0/1)");
    expect(s.parts().filter((p) => p.type === "user_text").map((p) => (p as { text: string }).text)).toEqual(["/auto-mode-eval 5"]);
    await until(() => !!s.find("turn_result") && s.states().at(-1) === "idle");
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    const before = classifier.calls.length;
    await s.prompt("/auto-mode-eval");
    await until(() => !!s.find("notice", (p) => p.text === "Stop the turn first"));
    expect(classifier.calls).toHaveLength(before);
  });

  it("Auto mode on OpenCode 1: after 3 blocks in a row the mode shows Edit automatically with a notice, asks show cards, and picking Auto mode resumes (GH-1195)", async () => {
    classifier.reply = () => "<block>yes</block><category>destruction</category>";
    classifier.calls.length = 0;
    cleanups.push(() => (classifier.reply = undefined));
    isolateConfig();
    const d = await boot({ script: ["bash-reject", "bash-reject", "bash-reject", "bash", "bash"] });
    await d.ok({ type: "settings.set", patch: { opencode: { autoModel: "deepseek/flash" } } });
    const s = await d.open();
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "auto" });
    for (let i = 1; i <= 3; i++) {
      await s.prompt(`run ${i}`);
      await until(() => d.requests("POST", /\/permission\/.*\/reply/).length === i);
      await until(() => s.states().at(-1) === "idle" && s.parts().filter((p) => p.type === "turn_result").length === i);
    }
    await until(() => s.find("session_permission_mode")?.mode === "acceptEdits");
    expect(s.find("notice", (n) => n.id.includes("auto_paused"))).toMatchObject({ level: "warning", text: expect.stringContaining("pick Auto mode to resume") });
    await s.prompt("run 4");
    await until(() => !!s.find("permission_request"));
    expect(classifier.calls).toHaveLength(3);
    await d.ok({ type: "permission.respond", requestId: s.find("permission_request")!.requestId, decision: "allow" });
    await until(() => s.states().at(-1) === "idle" && s.parts().filter((p) => p.type === "turn_result").length === 4);
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "auto" });
    await s.prompt("run 5");
    await until(() => classifier.calls.length === 4);
  });

  // GH-1213: three asks of one OpenCode session arrive together (turn-parallel.json); the fake emulates OpenCode's cascade (one reject rejects every pending ask).
  const parallel = async (verdicts: Record<string, string>) => {
    const waiting: { text: string; answer: (v: string) => void }[] = [];
    classifier.reply = () => new Promise<string>((res) => waiting.push({ text: classifier.calls.at(-1)!.text, answer: res }));
    classifier.calls.length = 0;
    cleanups.push(() => (classifier.reply = undefined));
    isolateConfig();
    const d = await boot({ script: ["parallel"] });
    await d.ok({ type: "settings.set", patch: { opencode: { autoModel: "deepseek/flash" } } });
    const s = await d.open();
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "auto" });
    await s.prompt("run three commands");
    await until(() => classifier.calls.length === 3); // classified together, none waits for another
    const answer = (command: string) => waiting.find((w) => w.text.includes(`"${command}"`))!.answer(verdicts[command]!);
    return { d, s, answer, replies: () => d.requests("POST", /\/permission\/.*\/reply/) };
  };

  it("Auto mode on OpenCode 1: a parallel batch of 3 with one block: classified together, the 2 allowed run, the blocked one is rejected with its category after them, no card (GH-1213)", { tags: ["regression"] }, async () => {
    const { d, s, answer, replies } = await parallel({ "echo one": "<block>no</block>", "echo two": "<block>yes</block><category>secrets</category>", "echo three": "<block>no</block>" });
    answer("echo two"); // the block arrives first and waits for its siblings
    await new Promise((r) => setTimeout(r, 30));
    expect(replies()).toEqual([]);
    answer("echo one");
    answer("echo three");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(replies().map((r) => [r.path, r.body])).toEqual([
      ["/permission/per_P1/reply", { reply: "once" }],
      ["/permission/per_P3/reply", { reply: "once" }],
      ["/permission/per_P2/reply", { reply: "reject", message: blockMessage(blockCategory("secrets")!) }],
    ]);
    expect(s.parts().some((p) => p.type === "permission_request")).toBe(false);
    expect(s.states()).not.toContain("needs_input");
    expect(s.last("call_P2")).toMatchObject({ status: "denied", denial: { by: "classifier", reason: "[Secrets]" } });
    expect(s.last("call_P1")).toMatchObject({ status: "done" });
    expect(s.last("call_P3")).toMatchObject({ status: "done" });
    expect(s.parts().some((p) => p.type === "notice" && p.id.includes("answer_failed"))).toBe(false);
    void d;
  });

  it("Auto mode on OpenCode 1: a block waits for a sibling's card, then is rejected without a card of its own (GH-1213)", { tags: ["regression"] }, async () => {
    const { d, s, answer, replies } = await parallel({ "echo one": "<block>ask</block><reason>both plausible</reason>", "echo two": "<block>yes</block><category>destruction</category>", "echo three": "<block>no</block>" });
    answer("echo two");
    answer("echo three");
    answer("echo one");
    await until(() => !!s.find("permission_request"));
    expect(new Set(s.parts().filter((p) => p.type === "permission_request").map((p) => p.id)).size).toBe(1);
    expect(s.find("permission_request")).toMatchObject({ title: "Auto mode is unsure: both plausible", input: { command: "echo one" } });
    await new Promise((r) => setTimeout(r, 30));
    expect(replies().map((r) => r.path)).toEqual(["/permission/per_P3/reply"]); // the block is still held
    await d.ok({ type: "permission.respond", requestId: s.find("permission_request")!.requestId, decision: "allow" });
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(replies().map((r) => [r.path, r.body.reply])).toEqual([["/permission/per_P3/reply", "once"], ["/permission/per_P1/reply", "once"], ["/permission/per_P2/reply", "reject"]]);
    expect(s.last("call_P2")).toMatchObject({ status: "denied", denial: { reason: "[Destruction]" } });
    expect(new Set(s.parts().filter((p) => p.type === "permission_request").map((p) => p.id)).size).toBe(1); // the sibling's only
  });

  it("Auto mode on OpenCode 1: Stop while a block waits for a sibling's card drops the block: it is never counted or rejected, no notice (GH-1213)", { tags: ["regression"] }, async () => {
    const { d, s, answer, replies } = await parallel({ "echo one": "<block>ask</block><reason>both plausible</reason>", "echo two": "<block>yes</block><category>destruction</category>", "echo three": "<block>no</block>" });
    answer("echo two");
    answer("echo three");
    answer("echo one");
    await until(() => !!s.find("permission_request"));
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => s.states().at(-1) === "idle");
    await new Promise((r) => setTimeout(r, 100));
    expect(replies().map((r) => r.path).filter((p) => p.includes("per_P2"))).toEqual([]);
    expect(s.last("call_P2")).not.toMatchObject({ denial: expect.anything() });
    expect(s.parts().some((p) => p.type === "notice" && p.id.includes("answer_failed"))).toBe(false);
  });

  it("Auto mode on OpenCode 1: Deny on a sibling card cascades onto the held block: its note shows, its reject says nothing when OpenCode answers 404 (GH-1213)", { tags: ["regression"] }, async () => {
    const { d, s, answer, replies } = await parallel({ "echo one": "<block>ask</block><reason>both plausible</reason>", "echo two": "<block>yes</block><category>destruction</category>", "echo three": "<block>no</block>" });
    answer("echo two");
    answer("echo three");
    answer("echo one");
    await until(() => !!s.find("permission_request"));
    await d.ok({ type: "permission.respond", requestId: s.find("permission_request")!.requestId, decision: "deny", message: "no thanks" });
    await until(() => replies().length === 3);
    await until(() => s.states().at(-1) === "idle");
    const order = replies().map((r) => r.body.reply);
    expect(order).toEqual(["once", "reject", "reject"]);
    expect(replies()[1]!.body).toMatchObject({ message: "no thanks" }); // the user's message reached OpenCode first
    expect(s.last("call_P2")).toMatchObject({ status: "denied", denial: { reason: "[Destruction]" } });
    expect(s.parts().some((p) => p.type === "notice" && p.id.includes("answer_failed"))).toBe(false);
  });

  it("Auto mode on OpenCode 1: Stop while a block waits for a sibling still being classified drops the block: no note, no count, no reject (GH-1213)", { tags: ["regression"] }, async () => {
    const { d, s, answer, replies } = await parallel({ "echo one": "<block>no</block>", "echo two": "<block>yes</block><category>destruction</category>", "echo three": "<block>no</block>" });
    answer("echo two"); // held: the two others are still classifying
    await new Promise((r) => setTimeout(r, 30));
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => s.states().at(-1) === "idle");
    await new Promise((r) => setTimeout(r, 100));
    expect(replies().map((r) => r.path).filter((x) => x.includes("per_P2"))).toEqual([]);
    expect(s.last("call_P2")).not.toMatchObject({ denial: expect.anything() });
    expect(s.parts().some((p) => p.type === "notice" && p.id.includes("answer_failed"))).toBe(false);
  });

  it("in Auto mode worker_start keeps the user's card (the classifier is never asked) and an OpenCode worker of an auto session starts in auto (GH-1195)", async () => {
    classifier.reply = () => "<block>no</block>";
    classifier.calls.length = 0;
    cleanups.push(() => (classifier.reply = undefined));
    isolateConfig();
    const d = await boot({ script: ["text"] });
    await on(d);
    const s = await d.open();
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "auto" });
    const name = mcpName(s.id);
    const call = { id: "prt_ws", sessionID: s.id, messageID: "msg_ws", type: "tool", callID: "call_ws", tool: `${name}_worker_start`, state: { status: "pending", input: { name: "w2", cwd: d.project, prompt: "p", engine: "opencode" } } };
    await d.fake("/__emit", { directory: d.project, events: [{ type: "message.part.updated", properties: { part: call } }, { type: "permission.asked", properties: { id: "per_ws", sessionID: s.id, permission: call.tool, patterns: ["*"], always: ["*"], metadata: {}, tool: { messageID: "msg_ws", callID: "call_ws" } } }] });
    await until(() => !!s.find("permission_request"));
    expect(s.find("permission_request")).toMatchObject({ tool: "mcp__orchestration__worker_start", title: expect.stringMatching(/^Start OpenCode worker w2 in auto mode/) });
    expect(classifier.calls).toEqual([]);
  });

  it("no attach while orchestration is off; the session's close disconnects it", async () => {
    const d = await boot();
    const off = await d.open();
    await off.prompt("hi");
    await until(() => d.requests("POST", `/session/${off.id}/prompt_async`).length === 1);
    expect(d.requests("POST", "/mcp").map((r) => r.body.name)).not.toContain(mcpName(off.id));
    expect(d.requests("PATCH", `/session/${off.id}`).flatMap((r) => r.body.permission ?? []).some((r: Rule) => r.action === "allow" && r.permission.startsWith("orchestration-"))).toBe(false);
    await on(d);
    const s = await d.open();
    await attached(d, s.id);
    await d.ok({ type: "session.delete", sessionId: s.id });
    await until(() => d.requests("POST", `/mcp/${mcpName(s.id)}/disconnect`).length === 1);
  });

  it("an unkept Aside gets no MCP server", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const d = await boot({ root, script: ["text"], data: { sessions: [{ id: "ses_own", slug: "o", projectID: "global", directory: project, title: "Owner", version: "1.18.34", time: { created: 1, updated: 2 } }], messages: { ses_own: [{ info: { id: "msg_u1", sessionID: "ses_own", role: "user" }, parts: [] }] } } });
    await on(d);
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    await d.ok({ type: "session.list" });
    const { session } = await d.ok({ type: "aside.open", sessionId: "ses_own", text: "q" });
    await until(() => d.requests("POST", `/session/${session.id}/prompt_async`).length === 1);
    expect(d.requests("POST", "/mcp").map((r) => r.body.name)).not.toContain(mcpName(session.id));
  });

  it("worker_start with engine opencode from a Claude coordinator starts a ses_ worker; an unknown OpenCode model is refused with OpenCode's list; agent is one of OpenCode's primary agents and is used for its prompts", async () => {
    const d = await boot({ script: ["text"] });
    await on(d);
    const coord: string = (await d.ok({ type: "session.create", cwd: d.project })).session.id;
    await d.ok({ type: "session.setPermissionMode", sessionId: coord, mode: "default" });
    const call = async (args: object) => {
      const r = (await d.http.orchestration.tools(coord).find((t) => t.name === "worker_start")!.handler(args as never, {})) as { content: { text: string }[]; isError?: boolean };
      return r.isError ? { error: r.content[0]!.text } : JSON.parse(r.content[0]!.text);
    };
    expect(await call({ name: "bad", cwd: d.project, prompt: "p", engine: "opencode", model: "nope/x" })).toEqual({ error: expect.stringContaining("Valid values: default, opencode/big-pickle, opencode/alpha, opencode/thinker, acme/x/y") });
    // Subagents and hidden agents are not offered.
    expect(await call({ name: "agt", cwd: d.project, prompt: "p", engine: "opencode", agent: "general" })).toEqual({ error: expect.stringContaining("OpenCode agents here: build, docs, plan") });
    const w = await call({ name: "oc", cwd: d.project, prompt: "go", engine: "opencode", model: "opencode/alpha", effort: "high", agent: "docs" });
    expect(w).toMatchObject({ agent: "docs" });
    expect(w).toMatchObject({ name: "oc", engine: "opencode", mode: "default" });
    expect(w).not.toHaveProperty("effortNote");
    expect((await d.ok({ type: "session.subscribe", sessionId: w.sessionId, sinceSeq: 0 })).session.effort).toBe("high");
    expect(w.sessionId).toMatch(/^ses_/);
    expect(d.requests("POST", "/session").at(-1)!.body.permission).toContainEqual({ permission: "claude-ui", pattern: "mode:default", action: "allow" });
    await until(() => d.requests("POST", `/session/${w.sessionId}/prompt_async`).length === 1);
    expect(d.requests("POST", `/session/${w.sessionId}/prompt_async`)[0]!.body).toMatchObject({ parts: [{ text: "go" }], agent: "docs", model: { providerID: "opencode", modelID: "alpha" } });
    expect(JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"))[w.sessionId]).toMatchObject({ agent: "docs" });
  });

  it("GH-684: a worker started in mode plan runs as the plan agent with the default permission mode, whatever agent it names", async () => {
    const d = await boot({ script: ["text"] });
    await on(d);
    const coord: string = (await d.ok({ type: "session.create", cwd: d.project })).session.id;
    await d.ok({ type: "session.setPermissionMode", sessionId: coord, mode: "default" });
    const r = (await d.http.orchestration.tools(coord).find((t) => t.name === "worker_start")!.handler({ name: "pl", cwd: d.project, prompt: "go", engine: "opencode", mode: "plan", agent: "docs" } as never, {})) as { content: { text: string }[] };
    const w = JSON.parse(r.content[0]!.text);
    expect((await d.ok({ type: "session.subscribe", sessionId: w.sessionId, sinceSeq: 0 })).session).toMatchObject({ agent: "plan", permissionMode: "default" });
    expect(d.requests("POST", "/session").at(-1)!.body.permission.map((x: { pattern: string }) => x.pattern)).toContain("agent:plan");
    await until(() => d.requests("POST", `/session/${w.sessionId}/prompt_async`).length === 1);
    expect(d.requests("POST", `/session/${w.sessionId}/prompt_async`)[0]!.body.agent).toBe("plan");
  });
});

const SCHEDULE_TOOLS = ["schedules_list", "schedule_read", "schedule_create", "schedule_update", "schedule_pause", "schedule_run", "schedule_delete"];
describe("OpenCode claude-ui tools (GH-709)", { timeout: TEST_MS }, () => {
  const tools = (d: Boot) => d.ok({ type: "settings.set", patch: { terminalAccess: { enabled: true } } });
  const orchestration = (d: Boot) => d.ok({ type: "settings.set", patch: { orchestration: { enabled: true, workerCap: 20 } } });
  const attached = async (d: Boot, id: string, key: "orchestration" | "claude-ui") => {
    await until(() => d.requests("POST", "/mcp").some((r) => r.body.name === mcpName(id, key)));
    return d.requests("POST", "/mcp").find((r) => r.body.name === mcpName(id, key))!.body;
  };
  const mcpClient = async (url: string, bearer: string) => {
    const c = new Client({ name: "test", version: "1" });
    await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: bearer } } }));
    cleanups.push(() => void c.close());
    return c;
  };

  it("attaches the claude-ui server alone while orchestration is off; its route serves the terminal tools; the mode block allows list and read, asks for run and hides other sessions' tools", async () => {
    const d = await boot({ script: ["text"] });
    await tools(d);
    const s = await d.open();
    const body = await attached(d, s.id, "claude-ui");
    const name = mcpName(s.id, "claude-ui");
    expect(name).toBe(`claude-ui-${s.id.slice(-10)}`);
    expect(body.config).toMatchObject({ type: "remote", oauth: false, timeout: 150_000 });
    expect(d.requests("POST", "/mcp").map((r) => r.body.name)).not.toContain(mcpName(s.id));
    const c = await mcpClient(body.config.url, body.config.headers.authorization);
    expect((await c.listTools()).tools.map((t) => t.name)).toEqual(["terminal_list", "terminal_read", "terminal_run", "terminal_open", "terminal_close", ...SCHEDULE_TOOLS]);
    expect(JSON.parse(((await c.callTool({ name: "terminal_list", arguments: {} })) as any).content[0].text)).toEqual([]);
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    const block = d.requests("PATCH", `/session/${s.id}`)[0]!.body.permission as Rule[];
    const at = (r: object) => block.findIndex((x) => JSON.stringify(x) === JSON.stringify(r));
    const deny = at({ permission: "claude-ui-*", pattern: "*", action: "deny" });
    expect(deny).toBeGreaterThan(-1);
    expect(at({ permission: `${name}_terminal_list`, pattern: "*", action: "allow" })).toBeGreaterThan(deny);
    expect(at({ permission: `${name}_terminal_read`, pattern: "*", action: "allow" })).toBeGreaterThan(deny);
    expect(at({ permission: `${name}_terminal_run`, pattern: "*", action: "ask" })).toBeGreaterThan(deny);
    expect(at({ permission: `${name}_terminal_open`, pattern: "*", action: "allow" })).toBeGreaterThan(deny);
    expect(at({ permission: `${name}_terminal_close`, pattern: "*", action: "allow" })).toBeGreaterThan(deny);
    // The attach went in before the prompt.
    const log = d.log().filter((l) => l.type === "request").map((l) => `${l.method} ${l.path}`);
    expect(log.indexOf("POST /mcp")).toBeLessThan(log.indexOf(`POST /session/${s.id}/prompt_async`));
  });

  it("terminal_run is allowed without asking in bypass mode, and asks in every other mode including config", async () => {
    const d = await boot({ script: ["text"], allowBypass: true });
    await tools(d);
    const s = await d.open();
    const name = mcpName(s.id, "claude-ui");
    await attached(d, s.id, "claude-ui");
    const action = (mode: string) => async () => {
      await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode });
      const block = d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission as Rule[];
      return block.find((r) => r.permission === `${name}_terminal_run`)?.action;
    };
    expect(await action("acceptEdits")()).toBe("ask");
    expect(await action("config")()).toBe("ask");
    expect(await action("bypassPermissions")()).toBe("allow");
  });

  it("schedule_create asks in bypass mode, and its card offers no Always allow", async () => {
    const d = await boot({ script: ["text"], allowBypass: true });
    const s = await d.open();
    const name = mcpName(s.id, "claude-ui");
    await attached(d, s.id, "claude-ui");
    await d.ok({ type: "session.setPermissionMode", sessionId: s.id, mode: "bypassPermissions" });
    const block = d.requests("PATCH", `/session/${s.id}`).at(-1)!.body.permission as Rule[];
    expect(block.find((r) => r.permission === `${name}_schedule_create`)?.action).toBe("ask");
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    const call = { id: "prt_sc", sessionID: s.id, messageID: "msg_sc", type: "tool", callID: "call_sc", tool: `${name}_schedule_create`, state: { status: "pending", input: { name: "Triage", prompt: "p", schedule: { kind: "manual" } } } };
    await d.fake("/__emit", { directory: d.project, events: [{ type: "message.part.updated", properties: { part: call } }, { type: "permission.asked", properties: { id: "per_sc", sessionID: s.id, permission: call.tool, patterns: ["*"], always: ["*"], metadata: {}, tool: { messageID: "msg_sc", callID: "call_sc" } } }] });
    await until(() => !!s.find("permission_request"));
    expect(s.find("permission_request")).toMatchObject({ tool: "mcp__claude-ui__schedule_create", suggestions: [], title: 'Create scheduled task "Triage"' });
  });

  it("schedule_create: an ask that comes before the call has its input still shows the task on the card", { tags: ["regression"] }, async () => {
    const d = await boot({ script: ["text"] });
    const s = await d.open();
    const name = mcpName(s.id, "claude-ui");
    await attached(d, s.id, "claude-ui");
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    const call = { id: "prt_sc", sessionID: s.id, messageID: "msg_sc", type: "tool", callID: "call_sc", tool: `${name}_schedule_create`, state: { status: "pending", input: {} as object } };
    const part = (state: object) => ({ type: "message.part.updated", properties: { part: { ...call, state } } });
    await d.fake("/__emit", { directory: d.project, events: [part(call.state), { type: "permission.asked", properties: { id: "per_sc", sessionID: s.id, permission: call.tool, patterns: ["*"], always: ["*"], metadata: {}, tool: { messageID: "msg_sc", callID: "call_sc" } } }] });
    await d.fake("/__emit", { directory: d.project, events: [part({ status: "running", input: { name: "Triage", prompt: "p", schedule: { kind: "manual" } }, time: { start: 1 } })] });
    await until(() => !!s.find("permission_request"));
    expect(s.find("permission_request")).toMatchObject({ title: 'Create scheduled task "Triage"', input: { name: "Triage" }, details: expect.arrayContaining([{ label: "Prompt", value: "p" }]) });
  });

  const early = (d: any, s: any, name: string) => d.fake("/__emit", { directory: d.project, events: [
    { type: "message.part.updated", properties: { part: { id: "prt_sc", sessionID: s.id, messageID: "msg_sc", type: "tool", callID: "call_sc", tool: `${name}_schedule_create`, state: { status: "pending", input: {} } } } },
    { type: "permission.asked", properties: { id: "per_sc", sessionID: s.id, permission: `${name}_schedule_create`, patterns: ["*"], always: ["*"], metadata: {}, tool: { messageID: "msg_sc", callID: "call_sc" } } },
  ] });
  const cards = (s: any) => s.parts().filter((p: any) => p.type === "permission_request" && p.requestId === "per_sc");

  it("an ask settled in OpenCode while its card waits for the input gets no card", { tags: ["regression"] }, async () => {
    const d = await boot({ script: ["text"] });
    const s = await d.open();
    const name = mcpName(s.id, "claude-ui");
    await attached(d, s.id, "claude-ui");
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    await early(d, s, name);
    await new Promise((r) => setTimeout(r, 200));
    await d.fake("/__emit", { directory: d.project, events: [{ type: "permission.replied", properties: { sessionID: s.id, requestID: "per_sc", reply: "reject" } }] });
    await new Promise((r) => setTimeout(r, 6000));
    // None, or settled: never one that waits for an answer OpenCode no longer takes.
    expect((cards(s).at(-1) as any)?.settled ?? true).toBe(true);
  });

  it("Stop while the card waits for the input rejects the ask and shows no card", { tags: ["regression"] }, async () => {
    const d = await boot({ script: ["bash"] });
    const s = await d.open();
    const name = mcpName(s.id, "claude-ui");
    await attached(d, s.id, "claude-ui");
    await s.prompt("run ls");
    await until(() => !!s.find("permission_request"));
    await early(d, s, name);
    await new Promise((r) => setTimeout(r, 200));
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => s.states().at(-1) === "idle");
    await new Promise((r) => setTimeout(r, 6000));
    expect(d.requests("POST", "/permission/per_sc/reply").map((r: any) => r.body.reply)).toEqual(["reject"]);
    // None, or settled: never one that waits for an answer OpenCode no longer takes.
    expect((cards(s).at(-1) as any)?.settled ?? true).toBe(true);
  });

  it("schedule_create whose input never comes is rejected, not shown as an empty card", { tags: ["regression"] }, async () => {
    const d = await boot({ script: ["text"] });
    const s = await d.open();
    const name = mcpName(s.id, "claude-ui");
    await attached(d, s.id, "claude-ui");
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    await early(d, s, name);
    await new Promise((r) => setTimeout(r, 6000));
    expect(cards(s)).toEqual([]);
    expect(d.requests("POST", "/permission/per_sc/reply").map((r: any) => r.body.reply)).toEqual(["reject"]);
  });

  it("writes the block again for a session whose stored block lacks a claude-ui tool", { tags: ["regression"] }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-old-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const name = mcpName("ses_old", "claude-ui");
    const rule = (permission: string, pattern: string, action: string) => ({ permission, pattern, action });
    const permission = [rule("claude-ui", "mode:default", "allow"), rule("claude-ui", "agent:build", "allow"), rule("claude-ui-*", "*", "deny"), rule(`${name}_terminal_list`, "*", "allow"), rule("claude-ui", "always", "allow")];
    const row = { id: "ses_old", slug: "old", projectID: "global", directory: project, title: "Old", version: "1.18.34", time: { created: 1, updated: 2 }, permission };
    const d = await boot({ root, script: ["text"], data: { sessions: [row], messages: { ses_old: [] } } });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    await d.ok({ type: "session.list" });
    await d.ok({ type: "session.prompt", sessionId: "ses_old", text: "hi", images: [] });
    await until(() => d.requests("PATCH", "/session/ses_old").some((r) => (r.body.permission as Rule[] | undefined)?.some((x) => x.permission === `${name}_schedule_create`)));
  });

  it("with orchestration on too, both servers attach with their own tokens and the close disconnects both", async () => {
    const d = await boot({ script: ["text"] });
    await tools(d);
    await orchestration(d);
    const s = await d.open();
    const claudeUi = await attached(d, s.id, "claude-ui");
    const orch = await attached(d, s.id, "orchestration");
    expect(claudeUi.config.headers.authorization).not.toBe(orch.config.headers.authorization);
    // A token serves only its own server.
    const c = await mcpClient(orch.config.url, orch.config.headers.authorization);
    expect((await c.listTools()).tools.map((t) => t.name)).toContain("worker_start");
    expect((await c.listTools()).tools.map((t) => t.name)).not.toContain("terminal_run");
    await d.ok({ type: "session.delete", sessionId: s.id });
    await until(() => d.requests("POST", `/mcp/${mcpName(s.id, "claude-ui")}/disconnect`).length === 1 && d.requests("POST", `/mcp/${mcpName(s.id)}/disconnect`).length === 1);
  });

  it("every setting off: the claude-ui server has the Scheduled task tools alone", async () => {
    const d = await boot({ script: ["text"] });
    const off = await d.open();
    await off.prompt("hi");
    const body = await attached(d, off.id, "claude-ui");
    const c = await mcpClient(body.config.url, body.config.headers.authorization);
    expect((await c.listTools()).tools.map((t) => t.name)).toEqual(SCHEDULE_TOOLS);
    expect(d.requests("POST", "/mcp")).toHaveLength(1);
  });

  it("inline_task (GH-734): the route maps the call to this session's OpenCode runner; the model is the setting openCodeModel", async () => {
    const d = await boot({ script: [] });
    await d.ok({ type: "settings.set", patch: { terminalAccess: { enabled: false }, inlineTask: { enabled: true, openCodeModel: "acme/small" } } });
    const s = await d.open();
    const body = await attached(d, s.id, "claude-ui");
    const c = await mcpClient(body.config.url, body.config.headers.authorization);
    expect((await c.listTools()).tools.map((t) => t.name)).toContain("inline_task");
    const call = c.callTool({ name: "inline_task", arguments: { title: "find foo", prompt: "find foo" } }, undefined, { timeout: 20_000 });
    await until(() => d.requests("POST", /^\/session\/[^/]+\/prompt_async$/).some((r) => r.path !== `/session/${s.id}/prompt_async`));
    const child = d.requests("POST", /^\/session\/[^/]+\/prompt_async$/).find((r) => r.path !== `/session/${s.id}/prompt_async`)!;
    expect(d.requests("POST", "/session").at(-1)!.body).toMatchObject({ parentID: s.id, title: "Inline: find foo" });
    expect(child.body.model).toEqual({ providerID: "acme", modelID: "small" });
    expect(child.body.parts[0].text).toBe("find foo");
    await d.fake("/__emit", { events: [{ type: "session.idle", properties: { sessionID: child.path.split("/")[2] } }] });
    const r = JSON.parse(((await call) as any).content[0].text);
    expect(r).toMatchObject({ status: "done" });
  });

  it("inline_task (GH-734): a Claude session's inline query takes its default model from the setting inlineTask.model; an explicit model wins", async () => {
    const d = await boot();
    await d.ok({ type: "settings.set", patch: { terminalAccess: { enabled: false }, inlineTask: { enabled: true, model: "sonnet" } } });
    const id: string = (await d.ok({ type: "session.create", cwd: d.project, engine: "claude" })).session.id;
    await d.ok({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    calls.length = 0;
    await d.ok({ type: "session.prompt", sessionId: id, text: "hi" });
    await until(() => calls.some((o) => o.mcpServers?.["claude-ui"]));
    const cfg = calls.find((o) => o.mcpServers?.["claude-ui"])!.mcpServers!["claude-ui"] as unknown as { instance: { connect(t: unknown): Promise<void> } };
    const [a, b] = InMemoryTransport.createLinkedPair();
    await cfg.instance.connect(b);
    const c = new Client({ name: "test", version: "1" });
    await c.connect(a);
    cleanups.push(() => void c.close());
    const modelOf = async (model?: string) => {
      const before = calls.length;
      void c.callTool({ name: "inline_task", arguments: { title: "t", prompt: "p", ...(model && { model }) } }, undefined, { timeout: 3000 }).catch(() => undefined);
      await until(() => calls.length > before);
      return calls[before]!.model;
    };
    expect(await modelOf()).toBe("sonnet");
    expect(await modelOf("opus")).toBe("opus");
  });

  it("a terminal_run permission request shows as the claude-ui tool, with the \"always\" suggestion", async () => {
    const d = await boot({ script: ["text"] });
    await tools(d);
    const s = await d.open();
    const name = mcpName(s.id, "claude-ui");
    await attached(d, s.id, "claude-ui");
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    const call = { id: "prt_tr", sessionID: s.id, messageID: "msg_tr", type: "tool", callID: "call_tr", tool: `${name}_terminal_run`, state: { status: "pending", input: { terminal: "Terminal 9", command: "ls" } } };
    await d.fake("/__emit", { directory: d.project, events: [{ type: "message.part.updated", properties: { part: call } }, { type: "permission.asked", properties: { id: "per_tr", sessionID: s.id, permission: call.tool, patterns: ["*"], always: ["*"], metadata: {}, tool: { messageID: "msg_tr", callID: "call_tr" } } }] });
    await until(() => !!s.find("permission_request"));
    expect(s.last("call_tr")).toMatchObject({ type: "tool_call", tool: "mcp__claude-ui__terminal_run" });
    expect(s.find("permission_request")).toMatchObject({ tool: "mcp__claude-ui__terminal_run", input: { terminal: "Terminal 9", command: "ls" }, suggestions: [expect.objectContaining({ type: "addRules" })] });
  });
});

describe("OpenCode Assistant (GH-1289)", { timeout: TEST_MS }, () => {
  const attached = async (d: Boot, id: string) => {
    await until(() => d.requests("POST", "/mcp").some((r) => r.body.name === mcpName(id, "assistant")));
    return d.requests("POST", "/mcp").find((r) => r.body.name === mcpName(id, "assistant"))!.body;
  };
  const mcpClient = async (url: string, bearer: string) => {
    const c = new Client({ name: "test", version: "1" });
    await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: bearer } } }));
    cleanups.push(() => void c.close());
    return c;
  };

  it("an Assistant session on OpenCode attaches the assistant server and no orchestration one; its route serves the tools; the mode block allows, asks and hides other sessions' tools", async () => {
    const d = await boot({ assistant: true, script: ["text"] });
    const s = await d.open({ cwd: d.assistantDir });
    // The session is linked as an Assistant after the create: the first prompt attaches the server.
    await s.prompt("hi");
    const body = await attached(d, s.id);
    const name = mcpName(s.id, "assistant");
    expect(name).toBe(`assistant-${s.id.slice(-10)}`);
    expect(d.requests("POST", "/mcp").map((r) => r.body.name)).not.toContain(mcpName(s.id));
    const c = await mcpClient(body.config.url, body.config.headers.authorization);
    const listed = (await c.listTools()).tools.map((t) => t.name);
    expect(listed).toEqual(expect.arrayContaining(["projects_list", "session_send", "request_access"]));
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    const block = d.requests("PATCH", `/session/${s.id}`)[0]!.body.permission as Rule[];
    const at = (r: object) => block.findIndex((x) => JSON.stringify(x) === JSON.stringify(r));
    const deny = at({ permission: "assistant-*", pattern: "*", action: "deny" });
    expect(deny).toBeGreaterThan(-1);
    expect(at({ permission: `${name}_projects_list`, pattern: "*", action: "allow" })).toBeGreaterThan(deny);
    expect(at({ permission: `${name}_session_send`, pattern: "*", action: "ask" })).toBeGreaterThan(deny);
  });

  it("a session_send permission request shows as the assistant tool with the Assistant card title", async () => {
    const d = await boot({ assistant: true, script: ["text"] });
    const s = await d.open({ cwd: d.assistantDir });
    const name = mcpName(s.id, "assistant");
    await s.prompt("hi");
    await attached(d, s.id);
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    const call = { id: "prt_as", sessionID: s.id, messageID: "msg_as", type: "tool", callID: "call_as", tool: `${name}_session_send`, state: { status: "pending", input: { sessionId: "ses_x", text: "hello" } } };
    await d.fake("/__emit", { directory: d.assistantDir, events: [{ type: "message.part.updated", properties: { part: call } }, { type: "permission.asked", properties: { id: "per_as", sessionID: s.id, permission: call.tool, patterns: ["*"], always: ["*"], metadata: {}, tool: { messageID: "msg_as", callID: "call_as" } } }] });
    await until(() => !!s.find("permission_request"));
    expect(s.last("call_as")).toMatchObject({ type: "tool_call", tool: "mcp__assistant__session_send" });
    expect(s.find("permission_request")).toMatchObject({ tool: "mcp__assistant__session_send" });
  });

  it("the Assistant's notes reach the model in the message's system text", async () => {
    const d = await boot({ assistant: true, script: ["text"] });
    const s = await d.open({ cwd: d.assistantDir });
    await s.prompt("hi");
    const body = await attached(d, s.id);
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    const c = await mcpClient(body.config.url, body.config.headers.authorization);
    await c.callTool({ name: "notes_write", arguments: { text: "remember the milk" } });
    await s.prompt("again");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length > 1);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)[1]!.body.system).toContain("<assistant-notes>\nremember the milk\n</assistant-notes>");
  });

  it("an ordinary OpenCode session gets no assistant server", async () => {
    const d = await boot({ assistant: true, script: ["text"] });
    const s = await d.open();
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    expect(d.requests("POST", "/mcp").map((r) => r.body.name)).not.toContain(mcpName(s.id, "assistant"));
  });
});

describe("OpenCode broken MCP state (GH-682, GH-681)", { timeout: 30_000 }, () => {
  const on = (d: Boot) => d.ok({ type: "settings.set", patch: { orchestration: { enabled: true, workerCap: 20 } } });
  const done = (s: { states: () => string[]; find: (t: "turn_result") => unknown }) => until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"), 10_000);
  /** A root whose project path is known before the fake OpenCode starts (it is broken from its start). */
  const brokenRoot = () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    return { root, env: { FAKE_OPENCODE_BROKEN: join(root, "project") } };
  };

  it("a turn OpenCode aborts on its own shows a warning notice, ends as an error turn and reloads the broken folder", async () => {
    // The folder breaks after the attach of the claude-ui tools (which would repair it): while the rule block is written.
    const d = await boot({ env: { FAKE_OPENCODE_PATCH_DELAY_MS: "500" } });
    const s = await d.open();
    await until(() => !!s.find("commands"));
    const sent = s.prompt("hi");
    await until(() => d.requests("PATCH", `/session/${s.id}`).length > 0);
    await d.fake("/__break", { directory: d.project });
    await sent;
    await until(() => abortNotices(s).some((n) => /reloaded the folder in OpenCode\. Send the prompt again/.test(n.text)));
    const [notice] = abortNotices(s);
    expect(notice).toMatchObject({ id: expect.stringMatching(new RegExp(`^${s.id}:aborted:msg_selfabort_`)), level: "warning", text: expect.stringMatching(/ended this turn on its own/) });
    await until(() => s.states().at(-1) === "idle");
    expect(s.find("turn_result")).toMatchObject({ isError: true });
    expect(s.find("turn_interrupted")).toBeUndefined();
    expect(d.requests("POST", "/instance/dispose").map((r) => r.query.directory)).toEqual([d.project]);
    // The reloaded folder works.
    await d.fake("/__script", { files: [turn("text")] });
    const results = s.parts().filter((p) => p.type === "turn_result").length;
    await s.prompt("again");
    await until(() => s.parts().filter((p) => p.type === "turn_result").length > results && s.states().at(-1) === "idle");
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(s.find("assistant_text")).toBeTruthy();
  });

  it("a folder with a busy OpenCode session is not reloaded; the notice says it will be", async () => {
    const d = await boot();
    const s = await d.open();
    await until(() => !!s.find("commands"));
    await d.fake("/__break", { directory: d.project });
    await d.fake("/__emit", { directory: d.project, events: [{ type: "session.status", properties: { sessionID: "ses_other", status: { type: "busy" } } }] });
    await s.prompt("hi");
    await until(() => abortNotices(s).some((n) => /reloads the folder when the turn running in it ends/.test(n.text)));
    await until(() => s.states().at(-1) === "idle");
    expect(s.find("turn_result")).toMatchObject({ isError: true });
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  it("a session opened in a broken folder reloads it: the commands list arrives and the first prompt gets its reply", async () => {
    const { root, env } = brokenRoot();
    const d = await boot({ root, env, script: ["text"] });
    const s = await d.open();
    await until(() => !!s.find("commands"));
    expect(s.find("commands")!.commands.map((c) => c.name)).toContain("init");
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(1);
    expect(d.requests("GET", "/command")).toHaveLength(2);
    await s.prompt("hi");
    await done(s);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(abortNotices(s)).toHaveLength(0);
  });

  it("with orchestration on, a broken folder is reloaded at open and the session's MCP server is attached after it, once", async () => {
    const { root, env } = brokenRoot();
    const d = await boot({ root, env, script: ["text"] });
    await on(d);
    const s = await d.open();
    await until(() => d.requests("POST", "/mcp").some((r) => r.body.name === mcpName(s.id)));
    const order = d.log().filter((l) => l.type === "request").map((l) => `${l.method} ${l.path}`);
    expect(order.indexOf("POST /instance/dispose")).toBeGreaterThan(-1);
    expect(order.indexOf("POST /instance/dispose")).toBeLessThan(order.indexOf("POST /mcp"));
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(1);
    await s.prompt("hi");
    await done(s);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(abortNotices(s)).toHaveLength(0);
  });

  it("requests that wait for OpenCode's MCP load are not cut off: a 4 s load breaks nothing", async () => {
    const d = await boot({ env: { FAKE_OPENCODE_MCP_LOAD_MS: "4000" }, script: ["text"] });
    const s = await d.open();
    await until(() => !!s.find("commands"), 12_000);
    await s.prompt("hi");
    await done(s);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(abortNotices(s)).toHaveLength(0);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  it("with orchestration on, attach waits for a 4 s MCP load too (GET and POST /mcp are never cut off)", async () => {
    const d = await boot({ env: { FAKE_OPENCODE_MCP_LOAD_MS: "4000" }, script: ["text"] });
    await on(d);
    const s = await d.open();
    await until(() => d.requests("POST", "/mcp").some((r) => r.body.name === mcpName(s.id)), 12_000);
    await s.prompt("hi");
    await done(s);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(s.parts().filter((p) => p.type === "notice")).toHaveLength(0);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  it("with orchestration on and a slow MCP load, a second prompt also gets its reply: one attach, no warning, no reload", async () => {
    const d = await boot({ env: { FAKE_OPENCODE_MCP_LOAD_MS: "4000" }, script: ["text", "text"] });
    await on(d);
    const s = await d.open();
    await s.prompt("one");
    await done(s);
    const results = s.parts().filter((p) => p.type === "turn_result").length;
    await s.prompt("two");
    await until(() => s.parts().filter((p) => p.type === "turn_result").length > results && s.states().at(-1) === "idle", 10_000);
    expect(s.parts().filter((p) => p.type === "turn_result").every((p) => (p as { isError: boolean }).isError === false)).toBe(true);
    expect(d.requests("POST", "/mcp").filter((r) => r.body.name === mcpName(s.id))).toHaveLength(1);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(2);
    expect(s.parts().filter((p) => p.type === "notice")).toHaveLength(0);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  it("closing a session does not wait for the MCP disconnect and does not cut it off", async () => {
    const d = await boot({ env: { FAKE_OPENCODE_DISCONNECT_DELAY_MS: "4000" }, script: ["text"] });
    await on(d);
    const s = await d.open();
    await until(() => d.requests("POST", "/mcp").some((r) => r.body.name === mcpName(s.id)));
    const t = Date.now();
    await d.ok({ type: "session.delete", sessionId: s.id });
    expect(Date.now() - t).toBeLessThan(2500);
    await until(() => d.requests("POST", `/mcp/${mcpName(s.id)}/disconnect`).length === 1);
    // The disconnect (4 s) is not cut off at 3 s: the folder is not broken, so a session opened now lists its commands without a reload.
    await new Promise((r) => setTimeout(r, 4500));
    const next = await d.open();
    await until(() => !!next.find("commands"));
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
    await next.prompt("hi");
    await done(next);
    expect(next.find("turn_result")).toMatchObject({ isError: false });
  });
});

describe("OpenCode on a cold folder: slow GET /session and POST /session lose nothing (GH-682)", { timeout: 40_000 }, () => {
  it("a session created while POST /session takes 4 s still arrives and gets its reply", async () => {
    const d = await boot({ script: ["text"], env: { FAKE_OPENCODE_SESSION_DELAY_MS: "4000" } });
    const t = Date.now();
    const s = await d.open();
    expect(Date.now() - t).toBeGreaterThanOrEqual(3900);
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"), 15_000);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(s.parts().some((p) => p.type === "notice")).toBe(false);
  });

  it("a session list that OpenCode answers after 4 s is pushed as sessions.changed and then lists the sessions", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const row = { id: "ses_cold", slug: "c", projectID: "global", directory: project, title: "Cold", version: "1.18.34", time: { created: 1, updated: 2 } };
    const d = await boot({ root, env: { FAKE_OPENCODE_SESSION_DELAY_MS: "4000" }, data: { sessions: [row], messages: { ses_cold: [] } } });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    const first = await d.ok({ type: "session.list" });
    expect(first.sessions.filter((x: any) => x.engine === "opencode")).toEqual([]);
    await until(() => d.inbox.some((m) => m.type === "sessions.changed"), 15_000);
    const second = await d.ok({ type: "session.list" });
    expect(second.sessions.filter((x: any) => x.engine === "opencode").map((x: any) => x.id)).toEqual(["ses_cold"]);
  });

  it("a stored session opens when its messages and row come after 4 s", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const row = { id: "ses_cold", slug: "c", projectID: "global", directory: project, title: "Cold", version: "1.18.34", time: { created: 1, updated: 2 } };
    const d = await boot({ root, env: { FAKE_OPENCODE_MESSAGE_DELAY_MS: "4000" }, data: { sessions: [row], messages: { ses_cold: [{ info: { id: "msg_u", role: "user", sessionID: "ses_cold" }, parts: [{ id: "p1", sessionID: "ses_cold", messageID: "msg_u", type: "text", text: "old question" }] }] } } });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    await d.ok({ type: "session.list" });
    await until(() => d.requests("GET", "/session").length >= 1);
    const sub = await d.ok({ type: "session.subscribe", sessionId: "ses_cold", sinceSeq: 0, paged: true });
    expect(sub.snapshot.page.parts.map((p: any) => p.id)).toContain("msg_u");
  });
});

describe("OpenCode: Stop, shared list reads, reload after a busy folder, slow prompt_async (GH-682 review)", { timeout: 40_000 }, () => {
  const on = (d: Boot) => d.ok({ type: "settings.set", patch: { orchestration: { enabled: true, workerCap: 20 } } });

  it("Stop while send() waits for the attach ends the turn as interrupted at once; the attach request is not cancelled", async () => {
    const d = await boot({ script: ["text"], env: { FAKE_OPENCODE_MCP_LOAD_MS: "6000" } });
    await on(d);
    const s = await d.open();
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "running");
    await new Promise((r) => setTimeout(r, 300));
    const t = Date.now();
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => !!s.find("turn_interrupted") && s.states().at(-1) === "idle", 3000);
    expect(Date.now() - t).toBeLessThan(2000);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(0);
    // The attach goes on and ends: its POST /mcp comes after the load, nothing was cut off.
    await until(() => d.requests("POST", "/mcp").some((r) => r.body.name === mcpName(s.id)), 12_000);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  it("concurrent lists share one GET /session; one slow read gives one refresh push", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const row = { id: "ses_cold", slug: "c", projectID: "global", directory: project, title: "Cold", version: "1.18.34", time: { created: 1, updated: 2 } };
    const d = await boot({ root, env: { FAKE_OPENCODE_SESSION_DELAY_MS: "9000" }, data: { sessions: [row], messages: { ses_cold: [] } } });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    const changed = () => d.inbox.filter((m) => m.type === "sessions.changed").length;
    const before = changed();
    // Lists queue one behind the other (each waits up to 3 s for OpenCode): sent without the helper's 8 s wait.
    const ids = ["la", "lb", "lc", "ld"];
    for (const reqId of ids) d.ws.send(JSON.stringify({ type: "session.list", reqId }));
    await until(() => ids.every((id) => d.inbox.some((m) => m.type === "reply" && m.reqId === id)), 25_000);
    // The lists may answer before OpenCode has started (their wait is bounded): the read is logged once the server is up.
    await until(() => d.requests("GET", "/session").length > 0, 25_000);
    expect(d.requests("GET", "/session")).toHaveLength(1);
    await until(() => changed() > before, 15_000);
    await new Promise((r) => setTimeout(r, 1500));
    expect(changed() - before).toBe(1);
    expect(d.requests("GET", "/session")).toHaveLength(1);
    const listed = await d.ok({ type: "session.list" });
    expect(listed.sessions.filter((x: any) => x.engine === "opencode").map((x: any) => x.id)).toEqual(["ses_cold"]);
  });

  it("a folder found broken while a turn of ours runs in it is reloaded when that turn ends, and the notice says so", async () => {
    const d = await boot({ script: ["question"] });
    const busy = await d.open();
    await busy.prompt("ask me");
    await until(() => !!busy.find("question"));
    const s = await d.open();
    await until(() => !!s.find("commands"));
    await d.fake("/__break", { directory: d.project });
    await s.prompt("hi");
    await until(() => abortNotices(s).some((n) => /reloads the folder when the turn running in it ends/.test(n.text)));
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
    await d.ok({ type: "session.interrupt", sessionId: busy.id });
    await until(() => abortNotices(s).some((n) => /reloaded the folder in OpenCode\. Send the prompt again/.test(n.text)), 10_000);
    expect(d.requests("POST", "/instance/dispose").map((r) => r.query.directory)).toEqual([d.project]);
  });

  it("a prompt_async that answers after 4 s is not a failed prompt: no notice, the turn gets its reply", async () => {
    const d = await boot({ script: ["text"], env: { FAKE_OPENCODE_PROMPT_DELAY_MS: "4000" } });
    const s = await d.open();
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"), 15_000);
    await new Promise((r) => setTimeout(r, 4000));
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(s.parts().some((p) => p.type === "notice")).toBe(false);
  });

  it("Stop drops every prompt waiting for the attach, steering ones included: only the prompt sent after it reaches OpenCode", async () => {
    const d = await boot({ script: ["text"], env: { FAKE_OPENCODE_MCP_LOAD_MS: "5000" } });
    await on(d);
    const s = await d.open();
    await s.prompt("first");
    await until(() => s.states().at(-1) === "running");
    await s.prompt("second"); // steers the turn that still waits for the attach
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => s.states().at(-1) === "idle", 3000);
    await s.prompt("third");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length >= 1, 15_000);
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"), 15_000);
    expect(d.requests("POST", `/session/${s.id}/prompt_async`).map((r) => r.body.parts[0].text)).toEqual(["third"]);
    expect(s.parts().filter((p) => p.type === "turn_interrupted")).toHaveLength(1);
  });

  it("Stop ends the wait for a slow prompt_async at once: the session leaves running, the request is not cancelled", async () => {
    const d = await boot({ env: { FAKE_OPENCODE_PROMPT_DELAY_MS: "5000" } });
    const s = await d.open();
    await s.prompt("hi");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1);
    const t = Date.now();
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_interrupted"), 3000);
    expect(Date.now() - t).toBeLessThan(2500);
    // The request goes on to its answer: no notice about a failed prompt, nothing disposed.
    await new Promise((r) => setTimeout(r, 5000));
    expect(s.parts().some((p) => p.type === "notice")).toBe(false);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  const markers = (s: { parts: () => Part[] }) => s.parts().filter((p) => p.type === "turn_interrupted").length;
  const at = (d: Boot, f: (l: Record<string, any>) => boolean) => d.log().findIndex(f);

  it("Stop during a slow prompt_async whose turn OpenCode already runs: one interrupted marker, running until OpenCode's turn ends, the next prompt after it (review 3 #1)", async () => {
    const d = await boot({ script: ["abort", "text"], env: { FAKE_OPENCODE_PROMPT_DELAY_MS: "4000", FAKE_OPENCODE_ABORT_DELAY_MS: "1500" } });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => s.parts().some((p) => p.type === "thinking"));
    await Promise.all([d.ok({ type: "session.interrupt", sessionId: s.id }), s.prompt("say DONE")]);
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 2 && !!s.find("turn_result"), 20_000);
    // The prompt sent after Stop reached OpenCode only after the aborted turn ended there: it never joined it.
    const aborted = at(d, (l) => l.type === "aborted");
    expect(aborted).toBeGreaterThanOrEqual(0);
    expect(at(d, (l) => l.type === "request" && l.path === `/session/${s.id}/prompt_async` && l.body.parts[0].text === "say DONE")).toBeGreaterThan(aborted);
    expect(markers(s)).toBe(1);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(s.states().at(-1)).toBe("idle");
  });

  it("Stop during a slow prompt_async while OpenCode asks a question: one interrupted marker (review 3 #1, the reviewer's probe)", async () => {
    const d = await boot({ script: ["question"], env: { FAKE_OPENCODE_PROMPT_DELAY_MS: "3000" } });
    const s = await d.open();
    await s.prompt("ask me");
    await until(() => !!s.find("question"));
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => s.states().at(-1) === "idle");
    await new Promise((r) => setTimeout(r, 4000)); // the prompt_async answers meanwhile
    expect(markers(s)).toBe(1);
    expect(s.states().at(-1)).toBe("idle");
  });

  it("Stop while the permission block is written ends the turn at once; the prompt is never sent (review 3 #3)", async () => {
    const d = await boot({ script: ["text"], env: { FAKE_OPENCODE_PATCH_DELAY_MS: "5000" } });
    await on(d); // the first prompt writes a block that allows the session's MCP tools
    const s = await d.open();
    await s.prompt("hi");
    await until(() => d.requests("PATCH", `/session/${s.id}`).some((r) => !!r.body.permission));
    const t = Date.now();
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle", 3000);
    expect(Date.now() - t).toBeLessThan(2000);
    await new Promise((r) => setTimeout(r, 4000)); // the PATCH answers meanwhile
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(0);
    expect(s.parts().some((p) => p.type === "notice")).toBe(false);
  });

  it("a stopped prompt that reaches OpenCode only after the abort is aborted again without a second marker; the prompt sent after Stop waits for that and gets its reply", async () => {
    const d = await boot({ script: ["abort", "text"], env: { FAKE_OPENCODE_PROMPT_LATE_MS: "2500" } });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1);
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle", 3000);
    await s.prompt("say DONE");
    await until(() => !!s.find("turn_result"), 20_000);
    const prompts = d.requests("POST", `/session/${s.id}/prompt_async`);
    expect(prompts.map((r) => r.body.parts[0].text)).toEqual(["long essay", "say DONE"]);
    const aborts = d.log().flatMap((l, i) => (l.type === "request" && l.path === `/session/${s.id}/abort` ? [i] : []));
    expect(aborts).toHaveLength(2);
    expect(at(d, (l) => l.type === "request" && l.path === `/session/${s.id}/prompt_async` && l.body.parts[0].text === "say DONE")).toBeGreaterThan(aborts[1]!);
    expect(markers(s)).toBe(1);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(s.states().at(-1)).toBe("idle");
  });

  it("the stopped message's late aborted update, arriving while the next prompt's turn runs, is no self-abort of that turn (acceptance round 5)", async () => {
    const d = await boot({ script: ["abort", "question"] });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => s.parts().some((p) => p.type === "thinking"));
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle");
    await s.prompt("next");
    await until(() => !!s.find("question"));
    // OpenCode stores the stopped assistant message as aborted a moment later: the update comes during the new turn.
    const stoppedUser = s.parts().find((p) => p.type === "user_text" && p.text === "long essay")!.id;
    const info = { id: "msg_stopped_reply", sessionID: s.id, role: "assistant", parentID: stoppedUser, agent: "build", providerID: "opencode", modelID: "big-pickle", time: { created: 2, completed: 3 }, error: { name: "MessageAbortedError", data: { message: "Aborted" } } };
    await d.fake("/__emit", { directory: d.project, events: [{ type: "message.updated", properties: { sessionID: s.id, info } }] });
    await new Promise((r) => setTimeout(r, 500));
    expect(abortNotices(s)).toHaveLength(0);
    expect(s.states().at(-1)).toBe("needs_input"); // the new turn goes on (its question waits)
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => s.states().at(-1) === "idle");
    expect(abortNotices(s)).toHaveLength(0);
    expect(s.parts().some((p) => p.type === "turn_result" && p.isError)).toBe(false);
  });

  it("Stop when OpenCode answers the abort after 4 s: no error, the Stop is answered at once, the turn ends with one marker (acceptance round 6)", async () => {
    const d = await boot({ script: ["abort", "text"], env: { FAKE_OPENCODE_ABORT_ANSWER_MS: "4000" } });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => s.parts().some((p) => p.type === "thinking"));
    const t = Date.now();
    const r = await d.request({ type: "session.interrupt", sessionId: s.id });
    expect(r.type).toBe("reply");
    expect(Date.now() - t).toBeLessThan(2000);
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle");
    await new Promise((r) => setTimeout(r, 4500)); // the abort answers meanwhile
    expect(s.parts().some((p) => p.type === "notice")).toBe(false);
    expect(markers(s)).toBe(1);
    await s.prompt("say DONE");
    await until(() => !!s.find("turn_result"));
    expect(s.find("turn_result")).toMatchObject({ isError: false });
  });

  it("a Stop whose abort OpenCode refuses shows that as a notice", async () => {
    const d = await boot({ script: ["abort"] });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => s.parts().some((p) => p.type === "thinking"));
    await d.fake("/__fail", { path: `/session/${s.id}/abort` });
    expect((await d.request({ type: "session.interrupt", sessionId: s.id })).type).toBe("reply");
    await until(() => s.parts().some((p) => p.type === "notice" && /Could not stop the turn in OpenCode/.test(p.text)));
  });

  it("a prompt sent after Stop does not wait for a late abort answer: it is sent within a few seconds although the abort answers after 15 s (review 4 N2, PROBE4a)", async () => {
    const d = await boot({ script: ["abort", "text"], env: { FAKE_OPENCODE_PROMPT_DELAY_MS: "3000", FAKE_OPENCODE_ABORT_ANSWER_MS: "15000" } });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => s.parts().some((p) => p.type === "thinking"));
    const t = Date.now();
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle", 5000);
    await s.prompt("say DONE");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 2, 12_000);
    // The stopped request (3 s) and the capped abort wait (3 s) and the 1 s watch: well before the abort's answer at 15 s.
    expect(Date.now() - t).toBeLessThan(10_000);
    await until(() => !!s.find("turn_result"), 10_000);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(markers(s)).toBe(1);
  });

  it("a stopped prompt that OpenCode starts after the turn ended here, before its prompt_async answers, is aborted unseen: idle, no reply shown (review 4 N1, PROBE4b)", async () => {
    const d = await boot({ script: ["abort", "text"], env: { FAKE_OPENCODE_PROMPT_LATE_MS: "2500", FAKE_OPENCODE_PROMPT_DELAY_MS: "2000" } });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1);
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle", 3000);
    const states = s.states().length;
    // OpenCode starts it at 2.5 s, answers at 4.5 s; the second abort follows.
    await until(() => d.requests("POST", `/session/${s.id}/abort`).length === 2, 12_000);
    await new Promise((r) => setTimeout(r, 1500));
    expect(s.states().slice(states)).toEqual([]);
    expect(s.states().at(-1)).toBe("idle");
    expect(s.parts().some((p) => p.type === "thinking")).toBe(false);
    expect(markers(s)).toBe(1);
    await s.prompt("say DONE");
    await until(() => !!s.find("turn_result"), 15_000);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
  });

  it("a stopped prompt that reaches OpenCode after the abort while the abort answers late is still aborted: one marker, idle (review 4 #3)", async () => {
    const d = await boot({ script: ["abort", "text"], env: { FAKE_OPENCODE_PROMPT_LATE_MS: "2500", FAKE_OPENCODE_ABORT_ANSWER_MS: "8000" } });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1);
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle", 8000);
    expect(d.requests("POST", `/session/${s.id}/abort`).length).toBeGreaterThanOrEqual(2);
    await s.prompt("say DONE");
    await until(() => !!s.find("turn_result"), 20_000);
    expect(s.find("turn_result")).toMatchObject({ isError: false });
    expect(markers(s)).toBe(1);
  });

  it("a turn a resync finds busy after a Stop takes a fresh Stop state: Stop on it ends it with its own marker (review 4 N5)", async () => {
    const d = await boot({ script: ["text"], env: { FAKE_OPENCODE_MCP_LOAD_MS: "5000" } });
    await on(d);
    const s = await d.open();
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "running");
    await d.ok({ type: "session.interrupt", sessionId: s.id }); // dropped while it waits for the attach
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle");
    // The stream drops; meanwhile a turn starts in OpenCode's own UI; the reconnect's resync finds it busy.
    await d.fake("/__drop");
    await d.fake("/__emit", { directory: d.project, events: [{ type: "session.status", properties: { sessionID: s.id, status: { type: "busy" } } }] });
    await until(() => s.states().at(-1) === "running", 15_000);
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => markers(s) === 2 && s.states().at(-1) === "idle", 8000);
  });

  it("Stop while the prompt waits for the effort levels ends the turn at once; the prompt is never sent (review 4)", async () => {
    const d = await boot({ script: ["text"], env: { FAKE_OPENCODE_PROVIDERS_DELAY_MS: "4000" } });
    const s = await d.open();
    await d.ok({ type: "session.setEffort", sessionId: s.id, effort: "high" });
    const before = d.requests("GET", "/config/providers").length;
    await s.prompt("hi");
    await until(() => d.requests("GET", "/config/providers").length > before || before > 0);
    await until(() => s.states().at(-1) === "running");
    const t = Date.now();
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle", 3000);
    expect(Date.now() - t).toBeLessThan(1500);
    await new Promise((r) => setTimeout(r, 4500)); // the providers answer (or the read times out) meanwhile
    expect(d.requests("POST", `/session/${s.id}/prompt_async`)).toHaveLength(0);
  });

  it("bash mode right after a Stop that left a prompt_async on its way waits for it, then shows its output and ends idle (review 5, PROBE5a)", async () => {
    const d = await boot({ script: ["abort", "text"], env: { FAKE_OPENCODE_PROMPT_LATE_MS: "4000", FAKE_OPENCODE_PROMPT_DELAY_MS: "5000" } });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1);
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle", 3000);
    await d.ok({ type: "session.bash", sessionId: s.id, command: "echo after-stop" });
    // The stopped request answers at 9 s and is aborted unseen; then the command runs and shows.
    await until(() => !!s.find("tool_result") && s.states().at(-1) === "idle", 20_000);
    const shell = d.requests("POST", `/session/${s.id}/shell`);
    expect(shell).toHaveLength(1);
    const aborts = d.log().flatMap((l, i) => (l.type === "request" && l.path === `/session/${s.id}/abort` ? [i] : []));
    expect(aborts).toHaveLength(2);
    expect(at(d, (l) => l.type === "request" && l.path === `/session/${s.id}/shell`)).toBeGreaterThan(aborts[1]!);
    expect(markers(s)).toBe(1);
  });

  it("/compact right after a Stop that left a prompt_async on its way waits for it, then summarizes and ends idle (review 5)", async () => {
    const d = await boot({ script: ["abort", "compact"], env: { FAKE_OPENCODE_PROMPT_LATE_MS: "4000", FAKE_OPENCODE_PROMPT_DELAY_MS: "5000" } });
    const s = await d.open();
    await s.prompt("long essay");
    await until(() => d.requests("POST", `/session/${s.id}/prompt_async`).length === 1);
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => markers(s) === 1 && s.states().at(-1) === "idle", 3000);
    await s.prompt("/compact");
    await until(() => !!s.find("compaction") && !!s.find("turn_result") && s.states().at(-1) === "idle", 20_000);
    expect(d.requests("POST", `/session/${s.id}/abort`).length).toBe(2);
    expect(markers(s)).toBe(1);
  });

  it("a busy broken folder that another session's open reloads first: the notice says it was reloaded", async () => {
    const d = await boot();
    await on(d); // the other session attaches at its open: that read of the broken folder reloads it
    const s = await d.open();
    await until(() => !!s.find("commands"));
    await d.fake("/__break", { directory: d.project });
    await d.fake("/__emit", { directory: d.project, events: [{ type: "session.status", properties: { sessionID: "ses_other", status: { type: "busy" } } }] });
    await s.prompt("hi");
    await until(() => abortNotices(s).some((n) => /reloads the folder when the turn running in it ends/.test(n.text)));
    await d.fake("/__emit", { directory: d.project, events: [{ type: "session.status", properties: { sessionID: "ses_other", status: { type: "idle" } } }] });
    const other = await d.open();
    await until(() => !!other.find("commands"));
    await until(() => abortNotices(s).some((n) => /reloaded the folder in OpenCode\. Send the prompt again/.test(n.text)));
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(1);
  });

  it("a busy broken folder that is healthy again when the turn ends: the notice says it works again, nothing is disposed", async () => {
    const d = await boot({ script: ["question"] });
    const busy = await d.open();
    await busy.prompt("ask me");
    await until(() => !!busy.find("question"));
    const s = await d.open();
    await until(() => !!s.find("commands"));
    await d.fake("/__break", { directory: d.project });
    await s.prompt("hi");
    await until(() => abortNotices(s).some((n) => /reloads the folder when the turn running in it ends/.test(n.text)));
    await d.fake("/__heal", { directory: d.project });
    await d.ok({ type: "session.interrupt", sessionId: busy.id });
    await until(() => abortNotices(s).some((n) => /work again\. Send the prompt again/.test(n.text)), 10_000);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });
});

describe("OpenCode model list: provider reads are never cut off and a broken provider state is repaired (GH-679)", { timeout: 40_000 }, () => {
  const models = (d: Boot, cwd?: string) => d.request({ type: "models.list", engine: "opencode", ...(cwd && { cwd }) });
  const values = (r: Awaited<ReturnType<typeof models>>) => (r.type === "reply" ? (r.result.models as { value: string; group?: string }[]) : []);
  const providerReads = (d: Boot) => d.requests("GET", "/config/providers");
  /** The fake's start markers: one per OpenCode process. */
  const starts = (d: Boot) => d.log().filter((l) => l.type === "start").length;

  it("models.list waits for a slow provider load (4 s): nothing is cut off, later reads answer and no instance is disposed", async () => {
    const d = await boot({ env: { FAKE_OPENCODE_PROVIDERS_MS: "4000" } });
    const r = await models(d);
    expect(values(r).map((m) => m.value)).toEqual(expect.arrayContaining(["default", "opencode/big-pickle", "acme/x/y"]));
    expect(values(await models(d)).length).toBeGreaterThan(2);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  it("models.list reads the given folder's OpenCode instance; a folder outside the roots is refused", async () => {
    const d = await boot();
    const local = join(d.root, "with-local-provider");
    mkdirSync(local);
    const r = await models(d, realpathSync(local));
    expect(values(r).find((m) => m.value === "local/m")).toMatchObject({ group: "Local" });
    expect(providerReads(d).at(-1)!.query.directory).toBe(realpathSync(local));
    expect(await models(d, join(tmpdir(), "elsewhere-gh679"))).toMatchObject({ type: "error", code: "cwd_not_allowed" });
  });

  it("a folder whose provider state is broken is reloaded once and the list comes back", async () => {
    const d = await boot();
    await models(d); // starts the fake OpenCode
    await d.fake("/__break_providers", { directory: d.project });
    expect(values(await models(d, d.project)).map((m) => m.value)).toContain("opencode/big-pickle");
    expect(d.requests("POST", "/instance/dispose").map((r) => r.query.directory)).toEqual([d.project]);
    await models(d, d.project);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(1);
  });

  it("a broken folder with a running OpenCode turn is not disposed: models.list fails with the error and keeps the turn", async () => {
    const d = await boot({ script: ["question"] });
    const s = await d.open();
    await s.prompt("ask");
    await until(() => !!s.find("question"));
    await d.fake("/__break_providers", { directory: d.project });
    expect(await models(d, d.project)).toMatchObject({ type: "error", code: "models_failed", message: expect.stringMatching(/provider list is broken.*no OpenCode turn runs/) });
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
    expect(s.states().at(-1)).not.toBe("idle");
  });

  it("a server-wide broken provider state restarts OpenCode's server when no OpenCode session is busy; the list comes back", async () => {
    const d = await boot();
    await models(d);
    await d.fake("/__break_providers", { global: true });
    expect(starts(d)).toBe(1);
    expect(values(await models(d, d.project)).map((m) => m.value)).toContain("opencode/big-pickle");
    expect(starts(d)).toBe(2);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(1);
    // Other folders and clients hold lists of the old server.
    expect(d.inbox.filter((m) => m.type === "opencode.providersChanged")).toHaveLength(1);
  });

  it("a server-wide broken provider state with a busy OpenCode session does not restart the server", async () => {
    const d = await boot({ script: ["question"] });
    const s = await d.open();
    await s.prompt("ask");
    await until(() => !!s.find("question"));
    await d.fake("/__break_providers", { global: true });
    const r = await models(d);
    expect(r).toMatchObject({ type: "error", code: "models_failed", message: expect.stringMatching(/provider list is broken.*no OpenCode turn runs/) });
    expect(starts(d)).toBe(1);
  });

  it("after a login the list is read again for every folder", async () => {
    const d = await boot();
    const other = join(d.root, "other");
    mkdirSync(other);
    await models(d, d.project);
    await models(d, realpathSync(other));
    await models(d, d.project);
    expect(providerReads(d)).toHaveLength(2);
    await d.ok({ type: "opencode.login", provider: "groq", method: 0, key: "k" });
    await until(() => d.inbox.some((m) => m.type === "opencode.providersChanged"));
    await models(d, d.project);
    await models(d, realpathSync(other));
    expect(providerReads(d)).toHaveLength(4);
  });

  it("one broken folder whose repair is refused (busy in OpenCode) does not restart OpenCode's server (review of GH-679)", async () => {
    const d = await boot();
    await models(d);
    await d.fake("/__emit", { directory: d.project, events: [{ type: "session.status", properties: { sessionID: "ses_other", status: { type: "busy" } } }] });
    await d.fake("/__break_providers", { directory: d.project });
    expect(await models(d, d.project)).toMatchObject({ type: "error", code: "models_failed", message: expect.stringMatching(/provider list is broken/) });
    expect(starts(d)).toBe(1);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });

  it("a server-wide broken provider state does not restart OpenCode's server while an OAuth login waits", async () => {
    const d = await boot();
    await models(d);
    await d.ok({ type: "opencode.login", provider: "fakeprov", method: 0 });
    d.ws.send(JSON.stringify({ type: "opencode.loginFinish", provider: "fakeprov", method: 0, reqId: "fin" }));
    await until(() => d.requests("POST", "/provider/fakeprov/oauth/callback").length === 1);
    await d.fake("/__break_providers", { global: true });
    expect(await models(d, d.project)).toMatchObject({ type: "error", code: "models_failed", message: expect.stringMatching(/provider list is broken/) });
    expect(starts(d)).toBe(1);
    await d.fake("/__oauth", { result: "success" });
  });

  it("a server-wide broken provider state does not restart OpenCode's server while a session is being created", async () => {
    const d = await boot({ env: { FAKE_OPENCODE_SESSION_DELAY_MS: "3000" } });
    await models(d);
    const creating = d.open();
    await until(() => d.requests("POST", "/session").length === 1);
    await d.fake("/__break_providers", { global: true });
    expect(await models(d, d.project)).toMatchObject({ type: "error", code: "models_failed", message: expect.stringMatching(/provider list is broken/) });
    expect(starts(d)).toBe(1);
    await creating;
  });

  it("a session creation that fails before OpenCode is asked (the mode's rules cannot be read) does not block a later restart", async () => {
    const d = await boot();
    await models(d);
    await d.ok({ type: "settings.set", patch: { sessions: { defaultMode: "plan" } } });
    await d.fake("/__fail", { path: "/agent" });
    expect(await d.request({ type: "session.create", cwd: d.project, engine: "opencode" })).toMatchObject({ type: "error" });
    await d.fake("/__break_providers", { global: true });
    expect(values(await models(d, d.project)).length).toBeGreaterThan(2);
    expect(starts(d)).toBe(2);
  });

  it("two clients that hit a server-wide broken provider state share one restart", async () => {
    const d = await boot();
    await models(d);
    await d.fake("/__break_providers", { global: true });
    const [a, b] = await Promise.all([models(d, d.project), models(d, d.project)]);
    expect(values(a).length).toBeGreaterThan(2);
    expect(values(b).length).toBeGreaterThan(2);
    expect(starts(d)).toBe(2);
  });

  it("a failed provider read is reported as models_failed, is not cached, and Retry (the next models.list) reads again and answers", async () => {
    const d = await boot();
    await models(d); // starts the fake OpenCode
    await d.fake("/__fail", { path: "/config/providers" });
    const failed = await models(d, d.project);
    expect(failed).toMatchObject({ type: "error", code: "models_failed", message: expect.stringContaining("failed on purpose") });
    const reads = providerReads(d).length;
    expect(values(await models(d, d.project)).map((m) => m.value)).toContain("opencode/big-pickle");
    expect(providerReads(d)).toHaveLength(reads + 1);
  });

  it("context usage after a slow provider load (4 s): the context_usage part arrives and the folder is not broken", async () => {
    const d = await boot({ script: ["text"], env: { FAKE_OPENCODE_PROVIDERS_MS: "4000" } });
    const s = await d.open();
    await s.prompt("hi");
    await until(() => !!s.find("context_usage"), 12_000);
    expect(providerReads(d).at(-1)!.query.directory).toBe(d.project);
    expect(values(await models(d, d.project)).length).toBeGreaterThan(2);
    expect(d.requests("POST", "/instance/dispose")).toHaveLength(0);
  });
});

/** The retry states of a session in order (`null` = cleared). */
const retries = (s: { parts: () => Part[] }) => s.parts().filter((p) => p.type === "model_retry").map((p) => (p as Extract<Part, { type: "model_retry" }>).retry);
const errorNotices = (s: { parts: () => Part[] }) => s.parts().filter((p) => p.type === "notice" && p.id.startsWith("error:")) as Extract<Part, { type: "notice" }>[];
const status = (id: string, status: object) => ({ type: "session.status", properties: { sessionID: id, status } });
const RETRY_3 = { type: "retry", attempt: 3, message: "Rate limit reached", next: 4102444800000 };

describe("OpenCode retry and model errors (GH-683)", { timeout: 30_000 }, () => {
  it("a retry shows model_retry with attempt, reason and next, plus an OpenCode action's https link as retry.action; the next busy clears it; the reply ends the turn without a warning", async () => {
    const d = await boot({ script: ["retry"] });
    const s = await d.open();
    await s.prompt("hi");
    await until(() => !!s.find("turn_result") && s.states().at(-1) === "idle");
    expect(retries(s)).toEqual([{ attempt: 1, message: "Rate limit reached for m1", next: 4102444800000 }, null]);
    expect(s.parts().some((p) => p.type === "notice")).toBe(false);
    expect(s.find("turn_result")).toMatchObject({ isError: false });

    const d2 = await boot({ script: ["retry-action"] });
    const s2 = await d2.open();
    await s2.prompt("hi");
    await until(() => !!s2.find("turn_result") && s2.states().at(-1) === "idle");
    expect(retries(s2)[0]).toEqual({ attempt: 1, message: "Free usage exceeded, subscribe to Go", next: 4102444800000, action: { label: "subscribe", link: "https://opencode.ai/go", title: "Free limit reached" } });
  });

  it("the Go action drops the trailing link of the reason; an action without an https link is dropped", async () => {
    const d = await boot();
    const s = await d.open();
    const go = "https://opencode.ai/workspace/wrk_test/go";
    const msg = `5-hour usage limit reached. It will reset in 1 minute - ${go}`;
    await d.fake("/__emit", { events: [status(s.id, { type: "busy" }), status(s.id, { ...RETRY_3, message: msg, action: { title: "Go limit reached", label: "open settings", link: go } })] });
    await until(() => !!retries(s).at(-1));
    expect(retries(s).at(-1)).toMatchObject({ message: "5-hour usage limit reached. It will reset in 1 minute", action: { label: "open settings", link: go, title: "Go limit reached" } });
    const bad: { label: string; link?: string }[] = [{ label: "x", link: "javascript:alert(1)" }, { label: "x", link: "http://opencode.ai/go" }, { label: "x" }];
    for (const [i, action] of bad.entries()) {
      const attempt = 4 + i;
      await d.fake("/__emit", { events: [status(s.id, { ...RETRY_3, attempt, message: `Limit - ${action.link ?? ""}`, action })] });
      await until(() => retries(s).at(-1)?.attempt === attempt);
      expect(retries(s).at(-1)).toMatchObject({ message: `Limit - ${action.link ?? ""}`.trim() });
      expect(retries(s).at(-1)).not.toHaveProperty("action");
    }
  });

  it("a turn that fails after its retries ends with one error notice of its own, after its prompt; a second failing turn has its own; retry state cleared", async () => {
    const d = await boot({ script: ["retry-fail", "retry-fail"] });
    const s = await d.open();
    await s.prompt("first");
    await until(() => s.parts().filter((p) => p.type === "turn_result").length === 1 && s.states().at(-1) === "idle");
    await s.prompt("second");
    await until(() => s.parts().filter((p) => p.type === "turn_result").length === 2 && s.states().at(-1) === "idle");
    const order = s.parts().map((p) => p.id);
    const users = s.parts().filter((p) => p.type === "user_text").map((p) => p.id);
    const [a, b] = errorNotices(s);
    expect(errorNotices(s).map((n) => n.id).filter((id, i, all) => all.indexOf(id) === i)).toHaveLength(2);
    expect(a!.id).not.toBe(b!.id);
    expect(order.indexOf(users[0]!)).toBeLessThan(order.indexOf(a!.id));
    expect(order.indexOf(a!.id)).toBeLessThan(order.indexOf(users[1]!));
    expect(order.indexOf(users[1]!)).toBeLessThan(order.lastIndexOf(b!.id));
    for (const n of [a!, b!]) expect(n.text).toMatch(/HTTP 429.*gave up after 2 retries/);
    expect(retries(s).at(-1)).toBeNull();
    expect(s.parts().filter((p) => p.type === "turn_result").every((p) => (p as { isError: boolean }).isError)).toBe(true);
  });

  it("a retry in a later turn shows model_retry again and clears it at the reply", async () => {
    const d = await boot({ script: ["retry-fail", "retry"] });
    const s = await d.open();
    await s.prompt("first");
    await until(() => s.parts().filter((p) => p.type === "turn_result").length === 1 && s.states().at(-1) === "idle");
    await s.prompt("second");
    await until(() => s.parts().filter((p) => p.type === "turn_result").length === 2 && s.states().at(-1) === "idle");
    expect(retries(s).map((r) => r?.attempt ?? null)).toEqual([1, null, 2, null, 1, null]);
    expect(new Set(errorNotices(s).map((n) => n.id)).size).toBe(1);
  });

  it("an unknown model ends the turn with one notice naming the model; the second error with the stack does not replace it", async () => {
    const d = await boot({ script: ["model-missing"] });
    const s = await d.open();
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    await new Promise((r) => setTimeout(r, 300)); // the second session.error comes after idle
    expect(errorNotices(s)).toHaveLength(1);
    const text = errorNotices(s)[0]!.text;
    expect(text).toContain("stub/nope");
    expect(text).toContain("Settings › Engines › OpenCode");
    expect(text).not.toContain("    at ");
    expect(s.parts().filter((p) => p.type === "notice")).toHaveLength(1);
    expect(s.find("turn_result")).toMatchObject({ isError: true });
  });

  it("a provider 404 model_not_found names the model the session uses", async () => {
    const d = await boot({ script: ["model-404"] });
    const s = await d.open({ model: "stub/m1" });
    await s.prompt("hi");
    await until(() => s.states().at(-1) === "idle" && !!s.find("turn_result"));
    await new Promise((r) => setTimeout(r, 200));
    expect(new Set(errorNotices(s).map((n) => n.id)).size).toBe(1);
    expect(errorNotices(s).at(-1)!.text).toMatch(/stub\/m1.*not available.*HTTP 404/);
  });

  it("Stop during the retry wait ends interrupted (one marker, no result) although OpenCode sends no abort error", async () => {
    const d = await boot();
    const s = await d.open();
    await d.fake("/__emit", { events: [status(s.id, { type: "busy" }), status(s.id, RETRY_3)] });
    await d.fake("/__status", { sessionId: s.id, status: RETRY_3 });
    await until(() => !!retries(s).at(-1));
    expect(s.states().at(-1)).toBe("running");
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => s.states().at(-1) === "idle");
    await new Promise((r) => setTimeout(r, 300));
    expect(s.parts().filter((p) => p.type === "turn_interrupted")).toHaveLength(1);
    expect(s.parts().some((p) => p.type === "turn_result")).toBe(false);
    expect(retries(s).at(-1)).toBeNull();
  });

  it("a stream drop during a retry keeps the turn running and its retry state", async () => {
    const d = await boot();
    const s = await d.open();
    await d.fake("/__emit", { events: [status(s.id, { type: "busy" }), status(s.id, RETRY_3)] });
    await until(() => !!retries(s).at(-1));
    await d.fake("/__status", { sessionId: s.id, status: RETRY_3 });
    const before = d.requests("GET", `/session/${s.id}/message`).length;
    await d.fake("/__drop");
    await until(() => d.requests("GET", "/global/event").length === 2 && d.requests("GET", `/session/${s.id}/message`).length > before, 12000);
    await new Promise((r) => setTimeout(r, 3300)); // past the 3 s a resync waits before it may end a turn
    await d.fake("/__drop");
    await until(() => d.requests("GET", "/global/event").length === 3 && d.requests("GET", `/session/${s.id}/message`).length > before + 1, 12000);
    expect(s.parts().some((p) => p.type === "turn_result")).toBe(false);
    expect(s.states().at(-1)).toBe("running");
    expect(retries(s).at(-1)).toMatchObject({ attempt: 3 });
  });

  it.each([
    ["with its retry state", { type: "retry", attempt: 2, message: "Rate limit reached", next: 4102444800000 }, { attempt: 2, message: "Rate limit reached" }],
    [
      "with an action shows the action link",
      { type: "retry", attempt: 1, message: "Free usage exceeded, subscribe to Go", next: 4102444800000, action: { reason: "free_tier_limit", title: "Free limit reached", label: "subscribe", link: "https://opencode.ai/go" } },
      { action: { label: "subscribe", link: "https://opencode.ai/go", title: "Free limit reached" } },
    ],
  ])("a session restored while OpenCode retries is running %s", async (_name, retryStatus, expectedRetry) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ocp-")));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const row = { id: "ses_retry", slug: "r", projectID: "global", directory: project, title: "Retrying", version: "1.19.5", time: { created: 1, updated: 2 } };
    const d = await boot({ root, data: { sessions: [row], messages: { ses_retry: [] }, statuses: { ses_retry: retryStatus } } });
    await d.ok({ type: "settings.set", patch: { sessions: { engine: "opencode" } } });
    await d.ok({ type: "session.list" });
    const sub = await d.ok({ type: "session.subscribe", sessionId: "ses_retry", sinceSeq: 0 });
    expect(sub.session.state).toBe("running");
    await until(() => d.inbox.some((m) => m.type === "event" && m.part.type === "model_retry"));
    const last = d.inbox.filter((m): m is Extract<ServerMessage, { type: "event" }> => m.type === "event" && m.part.type === "model_retry").at(-1)!.part;
    expect(last).toMatchObject({ retry: expectedRetry });
  });

  it("a failed prompt has a notice id per turn, so a second failure does not update the first", async () => {
    const d = await boot();
    const s = await d.open();
    for (const n of [1, 2]) {
      await d.fake("/__fail", { path: `/session/${s.id}/prompt_async` });
      await s.prompt(`hello ${n}`);
      await until(() => new Set(s.parts().filter((p) => p.type === "notice").map((p) => p.id)).size === n);
      await until(() => s.states().at(-1) === "idle");
    }
  });
});

describe("OpenCode auto-continue after a provider limit (GH-973)", { timeout: 30_000 }, () => {
  const prompts = (d: Boot, id: string) => d.requests("POST", `/session/${id}/prompt_async`).map((r) => (r.body.parts as { text?: string }[])?.[0]?.text);
  const stops = (s: { parts: () => Part[] }) => s.parts().filter((p) => p.type === "limit_stop") as Extract<Part, { type: "limit_stop" }>[];
  const acs = (s: { parts: () => Part[] }) => s.parts().filter((p) => p.type === "auto_continue") as Extract<Part, { type: "auto_continue" }>[];
  const idle = (s: { find: (t: "turn_result") => unknown; states: () => string[] }) => until(() => !!s.find("turn_result") && s.states().at(-1) === "idle");

  it("a 429 that ends the turn with a retry-after is a limit stop with the reset time, schedules a continue and sends it after the reset", async () => {
    const d = await boot({ script: ["limit-fail", "text"], autoContinue: { graceMs: 0, gapMs: 100 } });
    const s = await d.open();
    const before = Date.now();
    await s.prompt("hi");
    await idle(s);
    await until(() => stops(s).length > 0 && acs(s).some((a) => typeof a.at === "number"));
    expect(stops(s)[0]).toMatchObject({ stopped: true, resetsAt: expect.any(Number) });
    expect(stops(s)[0]!.resetsAt!).toBeGreaterThanOrEqual(before + 2000);
    expect(stops(s)[0]!.resetsAt!).toBeLessThan(before + 10_000);
    await until(() => prompts(d, s.id).length === 2, 12_000);
    expect(prompts(d, s.id)).toEqual(["hi", "continue"]);
  });

  it("a usage limit without a reset time stops the turn for good: limit stop without resetsAt, nothing scheduled", async () => {
    const d = await boot({ script: ["limit-free"] });
    const s = await d.open();
    await s.prompt("hi");
    await idle(s);
    await until(() => stops(s).length > 0);
    expect(stops(s).at(-1)!.stopped).toBe(true);
    expect(stops(s).at(-1)!.resetsAt).toBeUndefined();
    await new Promise((r) => setTimeout(r, 300));
    expect(acs(s).some((a) => typeof a.at === "number")).toBe(false);
  });

  it("Stop during the retry wait never schedules a continue", async () => {
    const d = await boot({ autoContinue: { graceMs: 0, gapMs: 100 } });
    const s = await d.open();
    await d.fake("/__emit", { events: [status(s.id, { type: "busy" }), status(s.id, RETRY_3)] });
    await d.fake("/__status", { sessionId: s.id, status: RETRY_3 });
    await until(() => !!retries(s).at(-1));
    await d.ok({ type: "session.interrupt", sessionId: s.id });
    await until(() => s.states().at(-1) === "idle");
    await new Promise((r) => setTimeout(r, 300));
    expect(stops(s)).toEqual([]);
  });
});
