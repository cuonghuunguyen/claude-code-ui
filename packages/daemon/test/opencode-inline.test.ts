// @module-tag user-visible
// OpenCode inline task (GH-734, docs/spec.md "Inline tasks"): OpenCodeSession.inlineTask against a scripted OpenCode server (request + event stream), no process.
import { wild } from "../src/opencode-shared.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Part } from "@claude-ui/protocol";
import { createOpenCodeEngine } from "../src/opencode-engine.ts";
import type { InlineSpec } from "../src/inline-types.ts";
import type { Reply } from "../src/engine.ts";
import type { Session, SessionOpts } from "../src/session.ts";
import type { OpenCodeServer } from "../src/opencode-server.ts";

type Payload = { type: string; properties: Record<string, any> };
type Call = { method: string; path: string; body?: any };
const TOOL = "claude-ui-parentxxxx_inline_task";
const INPUT = { prompt: "find foo", tools: ["Grep"] };
const spec = (o: Partial<InlineSpec> = {}): InlineSpec => ({ text: "find foo", title: "find foo", tools: ["Grep"], mcp: [], maxTurns: 10, ...o });

const step = (id: string, extra: Record<string, unknown> = {}) => ({ id, type: "step-finish", sessionID: "ses_child", messageID: "msg_a1", reason: "tool-calls", tokens: { input: 100, output: 10, reasoning: 0, cache: { read: 5, write: 1 } }, cost: 0.001, ...extra });
const text = (id: string, t: string, messageID = "msg_a1") => ({ id, type: "text", sessionID: "ses_child", messageID, text: t, time: { start: 1, end: 2 } });
const toolPart = (id: string, tool: string, input: Record<string, unknown>) => ({ id, type: "tool", sessionID: "ses_child", messageID: "msg_a1", callID: `c_${id}`, tool, state: { status: "completed", input, output: "ok", time: { start: 1, end: 2 } } });

function rig(o: { agent?: unknown[]; history?: unknown[]; state?: string; smallModel?: string; script?: (path: string, body: any, emit: (p: Payload) => void) => void; hooks?: Partial<SessionOpts> } = {}) {
  const calls: Call[] = [];
  let abortHook: (() => void) | undefined;
  const handlers = new Set<{ event: (d: string | undefined, p: Payload) => void; resync: () => void }>();
  const emit = (p: Payload) => handlers.forEach((h) => h.event("/p", p));
  const server = {
    request: vi.fn(async (path: string, r: { method?: string; body?: any } = {}) => {
      const method = r.method ?? "GET";
      calls.push({ method, path, body: r.body });
      if (method === "POST" && path === "/session") return { id: "ses_child" };
      if (method === "POST" && path.endsWith("/abort")) return abortHook?.(), true;
      if (method === "POST" && path.endsWith("/prompt_async")) return o.script?.(path, r.body, emit), undefined;
      if (path === "/config") return o.smallModel ? { small_model: o.smallModel } : {};
      if (path === "/agent") return [{ name: "build", permission: o.agent ?? [] }];
      if (path === "/command") return [];
      if (path.endsWith("/message")) return [];
      return undefined;
    }),
    events: (h: never) => (handlers.add(h), () => handlers.delete(h)),
    streamReady: async () => {},
    running: () => true,
  } as unknown as OpenCodeServer;
  const emitted: Part[] = [];
  const asks: { part: Record<string, any>; reply: (r: Reply) => void }[] = [];
  const cancels: [string, string][] = [];
  let state = o.state ?? "running";
  let pending = 0;
  const states: string[] = [];
  const session = { id: "ses_parent", cwd: "/p", emit: (p: Part) => emitted.push(p), currentState: () => state, setState: (s: string) => (states.push((state = s)), s === "idle" && run.idle()), isLive: () => true, pendingCount: () => pending, request: (a: (typeof asks)[number]) => asks.push(a), pendingRequest: (id: string) => asks.find((a) => a.part.id === id), cancel: (id: string, why: string) => void cancels.push([id, why]) } as unknown as Session;
  const links: [string, { sessionId: string; callId: string }][] = [];
  const restored = o.history && { id: "ses_parent", history: { messages: o.history, children: {}, forks: [], inlines: [], busy: false, permission: [], permissions: [], questions: [] } };
  const run = createOpenCodeEngine(server, { onInline: (id, l) => links.push([id, l]) }).open(session, { permissionMode: "default", ...o.hooks } as SessionOpts, restored as never);
  run.begin();
  /** The running inline_task call of the parent, as OpenCode reports it. */
  const callRunning = (id = "call_1", input: Record<string, unknown> = INPUT) =>
    emit({ type: "message.part.updated", properties: { part: { id: `prt_${id}`, type: "tool", sessionID: "ses_parent", messageID: "msg_p", callID: id, tool: TOOL, state: { status: "running", input, time: { start: 1 } } } } });
  /** The inline_task call of a background run: already completed with the placeholder result (the call returned at once). */
  const callDone = (id = "call_1", taskId = "inl_a", input: Record<string, unknown> = INPUT) =>
    emit({ type: "message.part.updated", properties: { part: { id: `prt_${id}`, type: "tool", sessionID: "ses_parent", messageID: "msg_p", callID: id, tool: TOOL, state: { status: "completed", input, output: JSON.stringify({ status: "running", background: true, id: taskId, title: "find foo", note: "n" }), time: { start: 1, end: 2 } } } } });
  return { run, calls, emit, emitted, asks, cancels, links, states, setState: (v: string) => (state = v), setPending: (n: number) => (pending = n), callRunning, callDone, onAbort: (f: () => void) => (abortHook = f), sent: (suffix: string) => calls.filter((c) => c.method === "POST" && c.path.endsWith(suffix)) };
}
const asst = (emit: (p: Payload) => void, id = "msg_a1", extra: Record<string, unknown> = {}) => emit({ type: "message.updated", properties: { info: { id, sessionID: "ses_child", role: "assistant", providerID: "acme", modelID: "small", ...extra } } });
const part = (emit: (p: Payload) => void, p: object) => emit({ type: "message.part.updated", properties: { part: p } });
const idle = (emit: (p: Payload) => void) => emit({ type: "session.idle", properties: { sessionID: "ses_child" } });
const hooks = (signal = new AbortController().signal) => ({ signal, input: INPUT });

afterEach(() => vi.useRealTimers());

describe("OpenCode inline task", () => {
  it("creates a child session of the parent with only the granted tools and prompts it with model, system and the text", async () => {
    const r = rig({
      smallModel: "acme/small",
      script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, text("prt_t", "found it")), part(emit, step("prt_s1", { reason: "stop" })), idle(emit))),
    });
    r.callRunning();
    const res = await r.run.inlineTask(spec({ tools: ["Grep", "Read"], mcp: ["playwright", "mcp__docs__search"] }), hooks());
    const create = r.sent("/session").find((c) => c.path === "/session")!;
    expect(create.body).toMatchObject({ parentID: "ses_parent", title: "Inline: find foo" });
    expect(create.body.permission).toEqual([{ permission: "*", pattern: "*", action: "deny" }, { permission: "playwright_*", pattern: "*", action: "allow" }, { permission: "docs_search", pattern: "*", action: "allow" }]);
    const prompt = r.sent("/prompt_async")[0]!;
    expect(prompt.path).toBe("/session/ses_child/prompt_async");
    expect(prompt.body.model).toEqual({ providerID: "acme", modelID: "small" });
    expect(prompt.body.parts).toEqual([{ id: expect.stringMatching(/^prt_/), type: "text", text: "find foo" }]);
    expect(prompt.body.system).toEqual(expect.any(String));
    expect(prompt.body).not.toHaveProperty("tools");
    expect(res).toMatchObject({ status: "done", text: "found it", model: "acme/small", turns: 1, tokens: { input: 100, output: 10, cacheRead: 5, cacheWrite: 1 }, filesChanged: [] });
    expect(res.costUsd).toBeCloseTo(0.001);
  });

  it("a granted tool keeps the parent's ask: rules at create, no tools map (GH-1098)", async () => {
    // OpenCode 1 turns a prompt's tools map into allow rules that replace the session's rules: Bash then ran without asking in Ask before edits.
    const agent = [
      { permission: "*", pattern: "*", action: "allow" },
      { permission: "b*", pattern: "rm *", action: "deny" },
      { permission: "ba?h", pattern: "git push *", action: "deny" },
      { permission: "*_delete", pattern: "*", action: "deny" },
      { permission: "*delete*", pattern: "*", action: "ask" },
      { permission: "jira_create_issue", pattern: "*", action: "deny" },
      { permission: "*_get*", pattern: "*", action: "ask" },
      { permission: "*_get*", pattern: "*", action: "deny" },
    ];
    const r = rig({ agent, script: (_p, _b, emit) => queueMicrotask(() => idle(emit)) });
    r.callRunning();
    await r.run.inlineTask(spec({ tools: ["Bash", "Write"], mcp: ["jira", "mcp__gh__get_issue"] }), hooks());
    expect(r.sent("/prompt_async")[0]!.body).not.toHaveProperty("tools");
    const rules: { permission: string; pattern: string; action: string }[] = r.sent("/session").find((c) => c.path === "/session")!.body.permission;
    const last = (tool: string) => [...rules].reverse().find((x) => x.pattern === "*" && (x.permission === "*" || x.permission === tool))?.action;
    expect([last("bash"), last("edit"), last("webfetch"), last("read")]).toEqual(["ask", "ask", "deny", "deny"]);
    // A wildcard rule of the agent holds for the grant it matches (`?` is one character, as in OpenCode).
    expect(rules).toContainEqual({ permission: "bash", pattern: "rm *", action: "deny" });
    expect(rules).toContainEqual({ permission: "bash", pattern: "git push *", action: "deny" });
    // One partly overlapping a granted server: its deny holds as it is, its ask asks for the whole server.
    expect(rules).toContainEqual({ permission: "*_delete", pattern: "*", action: "deny" });
    expect(rules.findIndex((x) => x.permission === "jira_*" && x.action === "ask")).toBeGreaterThan(rules.findIndex((x) => x.permission === "jira_*" && x.action === "allow"));
    // A rule matching one granted tool fully (`*_get*`, `gh_get_issue`) still holds for the server it partly overlaps.
    const decide = (tool: string) => [...rules].reverse().find((x) => x.pattern === "*" && wild(x.permission, tool))?.action;
    expect([decide("jira_get_issue"), decide("gh_get_issue")]).toEqual(["deny", "deny"]);
    // That ask does not undo an earlier deny inside the server.
    expect([...rules].reverse().find((x) => x.pattern === "*" && (x.permission === "jira_create_issue" || x.permission === "jira_*"))?.action).toBe("deny");
  });

  it("model: explicit input wins, then the openCodeModel hook, then small_model, then the parent's model (none when default)", async () => {
    const finish = (_p: string, _b: unknown, emit: (p: Payload) => void) => queueMicrotask(() => (part(emit, text("prt_t", "x")), idle(emit)));
    const modelOf = async (smallModel: string | undefined, s: Partial<InlineSpec>, openCodeModel?: string) => {
      const r = rig({ smallModel, script: finish });
      r.callRunning();
      await r.run.inlineTask(spec(s), { ...hooks(), ...(openCodeModel !== undefined && { settings: { openCodeModel } }) });
      return r.sent("/prompt_async")[0]!.body.model;
    };
    expect(await modelOf("acme/small", { model: "x/y" }, "h/m")).toEqual({ providerID: "x", modelID: "y" });
    expect(await modelOf("acme/small", {}, "h/m")).toEqual({ providerID: "h", modelID: "m" });
    expect(await modelOf("acme/small", {}, "")).toEqual({ providerID: "acme", modelID: "small" });
    expect(await modelOf("acme/small", {})).toEqual({ providerID: "acme", modelID: "small" });
    expect(await modelOf(undefined, {})).toBeUndefined();
  });

  it("child parts reach the parent as steps with parentId = the call; the prompt echo is hidden", async () => {
    const r = rig({
      script: (_p, b, emit) =>
        queueMicrotask(() => {
          emit({ type: "message.updated", properties: { info: { id: b.messageID, sessionID: "ses_child", role: "user" } } });
          part(emit, { id: "prt_u", type: "text", sessionID: "ses_child", messageID: b.messageID, text: "find foo" });
          asst(emit);
          part(emit, toolPart("prt_g", "grep", { pattern: "foo" }));
          part(emit, text("prt_t", "done"));
          idle(emit);
        }),
    });
    r.callRunning();
    await r.run.inlineTask(spec(), hooks());
    const steps = r.emitted.filter((p) => p.parentId === "call_1");
    expect(steps.map((p) => p.type)).toEqual(["tool_call", "tool_result", "assistant_text"]);
    expect(steps[0]).toMatchObject({ tool: "Grep", input: { pattern: "foo" } });
    expect(r.emitted.some((p) => p.type === "user_text")).toBe(false);
  });

  it("without a matching running call it runs with no steps in the parent; a claimed call is not used twice", async () => {
    const script = (_p: string, _b: unknown, emit: (p: Payload) => void) => queueMicrotask(() => (asst(emit), part(emit, toolPart("prt_g", "grep", {})), part(emit, text("prt_t", "ok")), idle(emit)));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const r = rig({ script });
    const none = r.run.inlineTask(spec(), hooks());
    await vi.advanceTimersByTimeAsync(5000);
    expect(await none).toMatchObject({ status: "done", text: "ok" });
    expect(r.emitted.filter((p) => p.parentId)).toEqual([]);
    // two calls with equal input: runs take them newest first, one each
    const r2 = rig({ script });
    r2.callRunning("old");
    r2.callRunning("new");
    await r2.run.inlineTask(spec(), hooks());
    await r2.run.inlineTask(spec(), hooks());
    expect(new Set(r2.emitted.filter((p) => p.parentId).map((p) => p.parentId))).toEqual(new Set(["new", "old"]));
  });

  it("a denied step: Deny on the child's ask marks the step denied under the call and lists it; done with no answer after it is status denied, with an answer stays done", async () => {
    const run = async (answer: string) => {
      const r = rig({
        script: (_p, _b, emit) =>
          queueMicrotask(() => {
            asst(emit);
            part(emit, { id: "prt_b", type: "tool", sessionID: "ses_child", messageID: "msg_a1", callID: "c_b", tool: "bash", state: { status: "running", input: { command: "rm x" }, time: { start: 1 } } });
            emit({ type: "permission.asked", properties: { id: "per_1", sessionID: "ses_child", permission: "bash", patterns: ["rm x"], tool: { callID: "c_b" } } });
          }),
      });
      r.callRunning();
      const done = r.run.inlineTask(spec({ tools: ["Bash"] }), hooks());
      for (let i = 0; i < 200 && !r.asks.length; i++) await new Promise((x) => setTimeout(x, 20));
      r.asks[0]!.reply({ kind: "deny" });
      part(r.emit, { id: "prt_b", type: "tool", sessionID: "ses_child", messageID: "msg_a1", callID: "c_b", tool: "bash", state: { status: "error", input: { command: "rm x" }, error: "tool call aborted", time: { start: 1, end: 2 } } });
      if (answer) part(r.emit, text("prt_t", answer));
      idle(r.emit);
      return { res: await done, emitted: r.emitted };
    };
    const none = await run("");
    expect(none.res).toMatchObject({ status: "denied", denied: ["Bash: rm x"], error: "The user denied Bash: rm x." });
    expect(none.emitted.filter((p) => p.id === "c_b").at(-1)).toMatchObject({ type: "tool_call", status: "denied", parentId: "call_1" });
    expect((await run("worked around it")).res).toMatchObject({ status: "done", text: "worked around it", denied: ["Bash: rm x"] });
  });

  it("a rule denial (OpenCode's stored rejection text) is listed once; the link of the matched call is saved; a call whose input differs still matches when it is the only running one", async () => {
    const rule = { id: "prt_b", type: "tool", sessionID: "ses_child", messageID: "msg_a1", callID: "c_b", tool: "bash", state: { status: "error", input: { command: "rm x" }, error: "The user has specified a rule which prevents you from using this specific tool call. Rules: …", time: { start: 1, end: 2 } } };
    const r = rig({ script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, rule), part(emit, rule), part(emit, text("prt_t", "no")), idle(emit))) });
    r.callRunning("call_1", { ...INPUT, extra: "x", files: [] });
    expect(await r.run.inlineTask(spec(), hooks())).toMatchObject({ status: "done", denied: ["Bash: rm x"] });
    expect(r.emitted.filter((p) => p.id === "c_b").at(-1)).toMatchObject({ type: "tool_call", status: "denied", parentId: "call_1" });
    expect(r.links).toEqual([["ses_child", { sessionId: "ses_parent", callId: "call_1" }]]);
  });

  it("a call that comes after the run started takes the steps seen before it", async () => {
    const r = rig({ script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, toolPart("prt_g", "grep", { pattern: "foo" })), part(emit, text("prt_t", "ok")))) });
    const done = r.run.inlineTask(spec(), hooks());
    // The run looks for its call for a second first.
    for (let i = 0; i < 200 && !r.calls.some((c) => c.path.endsWith("/prompt_async")); i++) await new Promise((x) => setTimeout(x, 20));
    await new Promise((x) => setTimeout(x, 20));
    expect(r.emitted.filter((p) => p.parentId)).toEqual([]);
    r.callRunning();
    expect(r.emitted.filter((p) => p.parentId === "call_1").map((p) => p.type)).toEqual(["tool_call", "tool_result", "assistant_text"]);
    idle(r.emit);
    await done;
    expect(r.links).toEqual([["ses_child", { sessionId: "ses_parent", callId: "call_1" }]]);
  });

  it("filesChanged: edit and write inputs of the child, once each", async () => {
    const r = rig({
      script: (_p, _b, emit) =>
        queueMicrotask(() => {
          asst(emit);
          part(emit, toolPart("prt_1", "edit", { filePath: "/p/a.ts", oldString: "a", newString: "b" }));
          part(emit, toolPart("prt_2", "write", { filePath: "/p/b.ts", content: "x" }));
          part(emit, toolPart("prt_3", "edit", { filePath: "/p/a.ts" }));
          part(emit, toolPart("prt_4", "read", { filePath: "/p/c.ts" }));
          part(emit, text("prt_t", "ok"));
          idle(emit);
        }),
    });
    r.callRunning();
    expect((await r.run.inlineTask(spec({ tools: ["Edit", "Write"] }), hooks())).filesChanged).toEqual(["/p/a.ts", "/p/b.ts"]);
  });

  it("text is the last assistant text, not the prompt echo", async () => {
    const r = rig({
      script: (_p, _b, emit) =>
        queueMicrotask(() => {
          asst(emit, "msg_a1");
          part(emit, text("prt_1", "thinking out loud", "msg_a1"));
          asst(emit, "msg_a2");
          part(emit, text("prt_2", "the answer", "msg_a2"));
          idle(emit);
        }),
    });
    r.callRunning();
    expect((await r.run.inlineTask(spec(), hooks())).text).toBe("the answer");
  });

  it("turn cap: at maxTurns steps that did not stop the model, aborts the child and returns a partial result", async () => {
    const r = rig({
      script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, text("prt_t", "partial")), part(emit, step("prt_s1")), part(emit, step("prt_s2")))),
    });
    r.callRunning();
    const res = await r.run.inlineTask(spec({ maxTurns: 2 }), hooks());
    expect(r.sent("/abort").map((c) => c.path)).toEqual(["/session/ses_child/abort"]);
    expect(res).toMatchObject({ status: "limit", limit: "turns", turns: 2, text: "partial" });
  });

  it("a final step that stopped the model at maxTurns is done, not a limit", async () => {
    const r = rig({ script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, text("prt_t", "all done")), part(emit, step("prt_s1")), part(emit, step("prt_s2", { reason: "stop" })), idle(emit))) });
    r.callRunning();
    expect(await r.run.inlineTask(spec({ maxTurns: 2 }), hooks())).toMatchObject({ status: "done", turns: 2 });
    expect(r.sent("/abort")).toEqual([]);
  });

  it("token cap: output tokens over the cap abort the child with limit tokens", async () => {
    const r = rig({ script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, text("prt_t", "p")), part(emit, step("prt_s1", { tokens: { input: 1, output: 9000, reasoning: 8000, cache: { read: 0, write: 0 } } })))) });
    r.callRunning();
    const res = await r.run.inlineTask(spec(), hooks());
    expect(r.sent("/abort")).toHaveLength(1);
    expect(res).toMatchObject({ status: "limit", limit: "tokens", tokens: { output: 17000 } });
  });

  it("timeout: aborts the child with limit time", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const r = rig({ script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, text("prt_t", "so far")))) });
    r.callRunning();
    const p = r.run.inlineTask(spec(), hooks());
    await vi.advanceTimersByTimeAsync(600_000);
    expect(await p).toMatchObject({ status: "limit", limit: "time", text: "so far" });
    expect(r.sent("/abort")).toHaveLength(1);
  });

  it("abort signal: aborts the child and returns status stopped", async () => {
    const r = rig({ script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, text("prt_t", "half")))) });
    r.callRunning();
    const ac = new AbortController();
    const p = r.run.inlineTask(spec(), hooks(ac.signal));
    await new Promise((x) => setTimeout(x, 20));
    ac.abort();
    expect(await p).toMatchObject({ status: "stopped", text: "half" });
    expect(r.sent("/abort")).toHaveLength(1);
  });

  it("Stop from the card (stopSubagent) ends as stopped with the partial text, even when OpenCode answers the abort with an error and idle", async () => {
    const r = rig({ script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, text("prt_t", "half")))) });
    r.callRunning();
    const p = r.run.inlineTask(spec(), hooks());
    await new Promise((x) => setTimeout(x, 20));
    // OpenCode reports the abort as MessageAbortedError, then idle.
    const abortReply = () => queueMicrotask(() => (r.emit({ type: "session.error", properties: { sessionID: "ses_child", error: { name: "MessageAbortedError", data: { message: "aborted" } } } }), idle(r.emit)));
    r.onAbort(abortReply);
    expect(await r.run.stopSubagent("call_1")).toBe(true);
    expect(await p).toMatchObject({ status: "stopped", text: "half" });
    expect(r.sent("/abort").length).toBeGreaterThanOrEqual(1);
  });

  it("after a finished run stopSubagent is false (no abort POSTed) and the child and message ids are released, and a finished call's claim is dropped", async () => {
    const r = rig({ script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, text("prt_t", "x")), part(emit, step("prt_s1", { reason: "stop" })), idle(emit))) });
    r.callRunning();
    expect(await r.run.inlineTask(spec(), hooks())).toMatchObject({ status: "done" });
    const aborts = r.sent("/abort").length;
    expect(await r.run.stopSubagent("call_1")).toBe(false);
    expect(r.sent("/abort")).toHaveLength(aborts);
    expect(r.run.owns!("ses_child")).toBe(false);
    r.emit({ type: "message.part.updated", properties: { part: { id: "prt_call_1", type: "tool", sessionID: "ses_parent", messageID: "msg_p", callID: "call_1", tool: TOOL, state: { status: "completed", input: INPUT, output: "x", time: { start: 1, end: 2 } } } } });
    expect((r.run as any).inlineClaimed.size).toBe(1); // the call still ran when the run ended
    await r.run.inlineTask(spec(), hooks());
    expect((r.run as any).inlineClaimed.size).toBe(0);
  });

  it("a session error of the child is status error with its text", async () => {
    const r = rig({ script: (_p, _b, emit) => queueMicrotask(() => emit({ type: "session.error", properties: { sessionID: "ses_child", error: { name: "APIError", data: { message: "boom" } } } })) });
    r.callRunning();
    const res = await r.run.inlineTask(spec(), hooks());
    expect(res.status).toBe("error");
    expect(res.error).toContain("boom");
  });

  it("a failing prompt request is status error", async () => {
    const r = rig();
    r.callRunning();
    (r.run as any).server.request.mockImplementation(async (path: string, o: any) => {
      if (path === "/session") return { id: "ses_child" };
      if (path.endsWith("/prompt_async")) throw new Error("down");
      return o?.method ? undefined : path === "/agent" ? [] : {};
    });
    expect(await r.run.inlineTask(spec(), hooks())).toMatchObject({ status: "error", error: expect.stringContaining("down") });
  });

  it("text over 16,000 chars keeps the tail and sets truncated", async () => {
    const long = "a".repeat(10_000) + "b".repeat(10_000);
    const r = rig({ script: (_p, _b, emit) => queueMicrotask(() => (asst(emit), part(emit, text("prt_t", long)), idle(emit))) });
    r.callRunning();
    const res = await r.run.inlineTask(spec(), hooks());
    expect(res.text).toHaveLength(16_000);
    expect(res.text.endsWith("b".repeat(100))).toBe(true);
    expect(res.truncated).toBe(true);
  });
});

describe("OpenCode background inline task (GH-1075)", () => {
  const bg = (taskId = "inl_a", signal = new AbortController().signal) => ({ signal, input: INPUT, background: true, taskId });
  const finishes = (_p: string, _b: unknown, emit: (p: Payload) => void) => queueMicrotask(() => (asst(emit), part(emit, toolPart("prt_g", "grep", { pattern: "foo" })), part(emit, text("prt_t", "found it")), part(emit, step("prt_s1", { reason: "stop" })), idle(emit)));
  const parentPosts = (r: ReturnType<typeof rig>) => r.sent("/prompt_async").filter((c) => c.path === "/session/ses_parent/prompt_async");
  const finals = (r: ReturnType<typeof rig>, id = "call_1") => r.emitted.filter((p) => p.type === "tool_result" && p.id === `${id}:result`).map((p) => JSON.parse((p as { output: string }).output));

  it("finds its call by the task id in the placeholder (the call has completed), shows its steps under it, ends the card with the final result and posts the notice as a hidden turn", async () => {
    const r = rig({ state: "idle", script: finishes });
    r.callDone();
    const res = await r.run.inlineTask(spec(), bg());
    expect(res).toMatchObject({ status: "done", text: "found it" });
    expect(r.emitted.filter((p) => p.parentId === "call_1").map((p) => p.type)).toEqual(["tool_call", "tool_result", "assistant_text"]);
    expect(finals(r).at(-1)).toMatchObject({ status: "done", background: true, text: "found it", turns: 1 });
    await vi.waitFor(() => expect(parentPosts(r)).toHaveLength(1));
    const [post] = parentPosts(r);
    expect(post!.body.parts).toEqual([{ id: expect.stringMatching(/^prt_/), type: "text", text: expect.stringContaining("<tool-use-id>call_1</tool-use-id>"), synthetic: true }]);
    expect(post!.body.parts[0].text).toContain("<task-id>inl_a</task-id>");
    expect(post!.body.parts[0].text).toContain("<status>completed</status>");
    // The posted message starts a turn: the session shows running.
    expect(r.states).toContain("running");
  });

  it("a notice that ends while a turn runs waits for the turn's end, then starts its own turn", async () => {
    const r = rig({ state: "running", script: finishes });
    r.callDone();
    await r.run.inlineTask(spec(), bg());
    expect(parentPosts(r)).toEqual([]);
    r.emit({ type: "session.idle", properties: { sessionID: "ses_parent" } });
    await vi.waitFor(() => expect(parentPosts(r)).toHaveLength(1));
  });

  it("stop (the model's, the card's) ends it stopped with no turn; the notice goes with the next prompt as a hidden part", async () => {
    const r = rig({ state: "idle" });
    r.callDone();
    const done = r.run.inlineTask(spec(), bg());
    await vi.waitFor(() => expect(r.sent("/prompt_async")).toHaveLength(1));
    expect(r.run.inlineStop?.("inl_a")).toEqual({ status: "stopped" });
    expect(await done).toMatchObject({ status: "stopped" });
    expect(finals(r).at(-1)).toMatchObject({ status: "stopped", background: true });
    expect(parentPosts(r)).toEqual([]);
    r.run.prompt("next question");
    await vi.waitFor(() => expect(parentPosts(r)).toHaveLength(1));
    const parts = parentPosts(r)[0]!.body.parts as { text: string; synthetic?: boolean }[];
    expect(parts.map((x) => [x.synthetic === true, x.text.startsWith("<task-notification>") ? "notice" : x.text])).toEqual([[true, "notice"], [false, "next question"]]);
    expect(parts[0]!.text).toContain("<status>stopped</status>");
  });

  it("the parent's Stop leaves it running; the session counts as working until it ends", async () => {
    const r = rig({ state: "idle" });
    r.callDone();
    const done = r.run.inlineTask(spec(), bg());
    await vi.waitFor(() => expect(r.sent("/prompt_async")).toHaveLength(1));
    expect(r.run.working()).toBe(true);
    await r.run.interrupt();
    expect(r.sent("/abort").filter((c) => c.path === "/session/ses_child/abort")).toEqual([]);
    r.emit({ type: "message.updated", properties: { info: { id: "msg_a1", sessionID: "ses_child", role: "assistant" } } });
    idle((p) => r.emit(p));
    expect(await done).toMatchObject({ status: "done" });
    expect(r.run.working()).toBe(false);
  });

  it("close stops the run silently: its child is aborted, no notice is posted", async () => {
    const r = rig({ state: "idle" });
    r.callDone();
    const done = r.run.inlineTask(spec(), bg());
    await vi.waitFor(() => expect(r.sent("/prompt_async")).toHaveLength(1));
    await r.run.close();
    expect(await done).toMatchObject({ status: "stopped" });
    expect(r.sent("/abort").some((c) => c.path === "/session/ses_child/abort")).toBe(true);
    expect(parentPosts(r)).toEqual([]);
  });

  it("inline_task_output reads progress while it runs and the result after it ended", async () => {
    const r = rig({ state: "idle" });
    r.callDone();
    const done = r.run.inlineTask(spec({ title: "find foo" }), bg());
    await vi.waitFor(() => expect(r.sent("/prompt_async")).toHaveLength(1));
    asst((p) => r.emit(p));
    part((p) => r.emit(p), toolPart("prt_g", "grep", { pattern: "foo" }));
    expect(r.run.inlineOutput?.("inl_a")).toMatchObject({ status: "running", title: "find foo", steps: ["Grep: foo"] });
    expect(r.run.inlineOutput?.("nope")).toBeUndefined();
    part((p) => r.emit(p), text("prt_t", "found it"));
    idle((p) => r.emit(p));
    await done;
    expect(r.run.inlineOutput?.("inl_a")).toMatchObject({ status: "done", result: { text: "found it" } });
    expect(r.run.inlineStop?.("inl_a")).toMatchObject({ ended: true });
  });

  it("restore: a placeholder with no end ended with the daemon: the card ends stopped (orphan) and the next prompt carries the stopped notice", async () => {
    const placeholder = JSON.stringify({ status: "running", background: true, id: "inl_old", title: "Run tests", note: "n" });
    const history = [{ info: { id: "msg_a", role: "assistant" }, parts: [{ id: "prt_c", type: "tool", messageID: "msg_a", callID: "call_old", tool: TOOL, state: { status: "completed", input: INPUT, output: placeholder, time: { start: 1, end: 2 } } }] }];
    const r = rig({ state: "idle", history });
    expect(finals(r, "call_old").at(-1)).toMatchObject({ status: "stopped", background: true, orphan: true });
    r.run.prompt("hello");
    await vi.waitFor(() => expect(parentPosts(r)).toHaveLength(1));
    const parts = parentPosts(r)[0]!.body.parts as { text: string; synthetic?: boolean }[];
    expect(parts[0]).toMatchObject({ synthetic: true, text: expect.stringContaining("<tool-use-id>call_old</tool-use-id>") });
    expect(parts[0]!.text).toContain("daemon restarted");
    expect(parts.at(-1)).toMatchObject({ text: "hello" });
  });

  it("an ask of the run while the parent is idle names the background task; it is void when the run ends", async () => {
    const r = rig({ state: "idle" });
    r.callDone();
    const done = r.run.inlineTask(spec(), bg());
    await vi.waitFor(() => expect(r.sent("/prompt_async")).toHaveLength(1));
    r.emit({ type: "permission.asked", properties: { id: "per_1", sessionID: "ses_child", permission: "bash", patterns: ["npm test"] } });
    expect(r.asks[0]!.part).toMatchObject({ title: 'Background inline task "find foo" asks to use Bash' });
    r.run.inlineStop?.("inl_a");
    await done;
    expect(r.cancels).toEqual([["per_1", "The inline task ended"]]);
  });

  it("a notice that waited behind a pending request goes when the request is answered", async () => {
    const r = rig({ state: "idle", script: finishes });
    r.callDone();
    r.setPending(1);
    await r.run.inlineTask(spec(), bg());
    expect(parentPosts(r)).toEqual([]);
    r.setPending(0);
    r.run.idle();
    await vi.waitFor(() => expect(parentPosts(r)).toHaveLength(1));
  });

  it("a turn that ends with a queued notice keeps its own end (limit stop, turn end) before the notice turn begins", async () => {
    const hooks: [string, string][] = [];
    let r!: ReturnType<typeof rig>;
    const state = () => (r.states.at(-1) ?? "running");
    r = rig({ state: "running", script: finishes, hooks: { onLimitStop: () => void hooks.push(["limit", state()]), onTurnEnded: () => void hooks.push(["ended", state()]) } });
    r.callDone();
    await r.run.inlineTask(spec(), bg());
    expect(parentPosts(r)).toEqual([]);
    // The parent turn hits a rate limit, then OpenCode goes idle: Session's setState("idle") calls run.idle() inside toIdle().
    r.emit({ type: "session.error", properties: { sessionID: "ses_parent", error: { name: "APIError", data: { message: "Rate limit reached", statusCode: 429, responseHeaders: { "retry-after": "600" }, responseBody: '{"error":{"type":"rate_limit_error"}}' } } } });
    r.emit({ type: "session.idle", properties: { sessionID: "ses_parent" } });
    expect(hooks).toEqual([["limit", "idle"]]);
    await vi.waitFor(() => expect(parentPosts(r)).toHaveLength(1));
    // The notice turn has its own turn end: a prompt after a Stop waits for it.
    expect(r.states.at(-1)).toBe("running");
    expect((r.run as unknown as { turnEnd?: unknown }).turnEnd).toBeDefined();
  });
});
