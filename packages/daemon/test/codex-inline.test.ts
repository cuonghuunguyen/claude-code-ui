// @module-tag user-visible
// @module-tag slow
// The `inline_task` tool of a Codex session (docs/spec.md "Codex engine", "Inline task"): what a run may do, its result and its steps, and what happens to its thread, with a real daemon and the fake `codex` binary.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { inWorkspace, mcpGrants } from "../src/codex-inline.ts";
import { inlinePlaceholder } from "@claude-ui/protocol";
import { boot, script, THREAD, toolCall, TURN, until, type Line } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const CHILD = "00000000-0000-7000-8000-0000000000c1";
const KEY = "sk-test-canary-0123456789abcdef";
const NOTHING = { status: "stopped", text: "", filesChanged: [] };
const note = (method: string, params: object): Line => ({ notify: true, method, params });
const say = (text: string) => note("item/completed", { item: { type: "agentMessage", id: `say-${text}`, text } });
const ls = (method: string, id = "ls") => note(method, { item: { type: "commandExecution", id, status: method === "item/started" ? "inProgress" : "completed", source: "unifiedExecStartup", command: "/bin/zsh -lc 'ls'", aggregatedOutput: "a.txt", exitCode: 0 } });
/** The usage of model step `n`, as Codex tells it after the items of the step. */
const usage = (n: number) => note("thread/tokenUsage/updated", { tokenUsage: { total: { totalTokens: 110 * n, inputTokens: 100 * n, cachedInputTokens: 40 * n, cacheWriteInputTokens: 0, outputTokens: 10 * n }, last: { totalTokens: 110, inputTokens: 100, cachedInputTokens: 40, outputTokens: 10 }, modelContextWindow: 1000 } });
const command = { method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "/bin/zsh -lc 'touch a'" } };
const commandItem = note("item/started", { item: { type: "commandExecution", id: "c1", status: "inProgress", command: "/bin/zsh -lc 'touch a'" } });
const change = (path: string, id = "p1"): Line[] => [note("item/started", { item: { type: "fileChange", id, status: "inProgress", changes: [{ path, kind: { type: "add" }, diff: "x" }] } }), { method: "item/fileChange/requestApproval", params: { itemId: id } }];

/** The parent calls the tool and goes on after its answer; Codex stores `answer`. */
const callInline = (args: object = {}, o: { answer?: object | string; success?: boolean } = {}): Line[] => {
  const all = { prompt: "List the files", ...args };
  return [
    ...toolCall("claude_ui", "inline_task", all, "i1"),
    note("item/completed", { item: { type: "dynamicToolCall", id: "i1", namespace: "claude_ui", tool: "inline_task", arguments: all, status: o.success === false ? "failed" : "completed", success: o.success ?? true, contentItems: [{ type: "inputText", text: typeof o.answer === "string" ? o.answer : JSON.stringify(o.answer ?? { status: "done", text: "a.txt", filesChanged: [] }) }] } }),
    say("parent goes on"),
  ];
};
const works = script([say("Looking."), ls("item/started"), ls("item/completed"), usage(1), say("a.txt"), usage(2)]);
const hangs = script([say("Looking.")], { open: true });

async function start(run: string, o: Parameters<typeof boot>[0] & { mode?: string; args?: object; call?: string } = {}) {
  const { mode, args, call = script(callInline(args)), ...rest } = o;
  const d = await boot({ allowBypass: true, ...rest, script: [call, run, "plain"].join() });
  const id = await d.session(mode);
  await d.prompt(id);
  // Plan asks for the call itself.
  if (mode === "plan") await d.respond(await d.card(id), "allow");
  return { d, id };
}
const threads = (d: Daemon): any[] => JSON.parse(readFileSync(join(d.root, "threads.json"), "utf8"));
const answer = (d: Daemon) => {
  const a = d.answers().filter((r) => r.contentItems).at(-1);
  return a && { success: a.success, ...(a.contentItems[0].text.startsWith("{") ? JSON.parse(a.contentItems[0].text) : { text: a.contentItems[0].text }) };
};
/** The `thread/start` and the `turn/start` of the run. */
const thread = (d: Daemon) => d.sent("thread/start").find((p) => p.baseInstructions);
const inlineId = (d: Daemon, id: string) => threads(d).find((t) => t.id !== id)?.id as string;
const turn = async (d: Daemon) => {
  await until(() => d.sent("turn/start").length === 2);
  return d.sent("turn/start")[1];
};
const output = (d: Daemon, id: string) => d.parts(id).find((p) => p.type === "tool_result" && p.toolUseId === "i1")?.output;
const steps = (d: Daemon, id: string) => d.parts(id).filter((p) => p.parentId === "i1").map((p) => [p.type, p.status ?? "", p.text ?? p.output ?? p.tool]).sort();
const del = (d: Daemon, id: string) => d.request({ type: "session.delete", sessionId: id });
/** The daemon after a restart; `fn`: what another Codex did meanwhile. */
async function again(first: Daemon, id: string, fn: (rows: any[]) => void = () => {}) {
  first.close();
  const rows = threads(first);
  fn(rows);
  writeFileSync(join(first.root, "threads.json"), JSON.stringify(rows));
  const d = await boot({ root: first.root, script: "plain" });
  expect(await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).toMatchObject({ type: "reply" });
  return d;
}

describe("an inline task of a Codex session", () => {
  it("runs in a thread of its own; the result is the answer, its steps are under the call, also after a restart; no list shows the thread", async () => {
    const { d: live, id } = await start(works);
    await live.idle(id);
    const result = { success: true, status: "done", text: "a.txt", model: "mock-model", turns: 2, tokens: { input: 120, output: 20, cacheRead: 80, cacheWrite: 0 }, filesChanged: [], durationMs: expect.any(Number) };
    expect(answer(live)).toEqual(result);
    const all = [["assistant_text", "", "Looking."], ["assistant_text", "", "a.txt"], ["tool_call", "done", "Bash"], ["tool_result", "", "a.txt"]];
    expect(steps(live, id)).toEqual(all);
    expect(live.parts(id).some((p) => p.type === "subagent")).toBe(false);
    const inline = inlineId(live, id);
    expect(thread(live)).not.toHaveProperty("dynamicTools");
    expect(await turn(live)).toMatchObject({ threadId: inline, input: [{ text: "List the files" }], model: "mock-model", collaborationMode: { mode: "default", settings: { reasoning_effort: "high" } } });
    expect(threads(live).find((t) => t.id === inline)).toMatchObject({ archived: true });

    const d = await again(live, id);
    expect(steps(d, id)).toEqual(all);
    expect(d.parts(id).filter((p) => ["i1", "ls"].includes(p.id)).map((p) => p.id)).toEqual(["i1", "ls"]);
    expect((await d.list()).sessions.map((s) => s.id)).toEqual([id]);
    for (const type of ["session.subscribe", "session.delete"]) expect(await d.request({ type, sessionId: inline, sinceSeq: 0 }), type).toMatchObject({ type: "error" });
    expect(threads(d)).toHaveLength(2);

    // The user's fork of the session has the call in its history.
    const copy = (await d.request({ type: "session.fork", sessionId: id })).result.session.id;
    await d.request({ type: "session.subscribe", sessionId: copy, sinceSeq: 0 });
    expect(steps(d, copy)).toEqual(all);
  });

  it.each(["default", "acceptEdits", "plan", "auto", "bypassPermissions"])("without Bash in %s: read-only by a profile that no rule of the user lifts, and no command gets more", async (mode) => {
    const { d, id } = await start(script([commandItem, command, { ...command, params: { ...command.params, kind: "writeStdin" } }, say("No.")]), { mode, args: { tools: ["Read", "Write", "Edit"] } });
    await d.idle(id);
    const [t, u] = [thread(d), await turn(d)];
    for (const p of [t, u]) expect(p).toMatchObject({ permissions: "claude-ui-inline", approvalPolicy: "on-request", approvalsReviewer: "user" });
    expect([t.sandbox, u.sandboxPolicy]).toEqual([undefined, undefined]);
    const { filesystem, network } = t.config.permissions["claude-ui-inline"];
    // Codex runs a command that a rule allows without a sandbox, except when a path is denied to it.
    expect(Object.entries(filesystem)).toEqual([[":root", "read"], [expect.stringMatching(/^\/.*auth\.json$/), "deny"]]);
    expect(network).toEqual({ enabled: false });
    expect(d.answers().filter((a) => a.decision)).toEqual([{ decision: "decline" }, { decision: "decline" }]);
    expect(d.parts(id).filter((p) => p.type === "permission_request" && p.toolUseId !== "i1")).toEqual([]);
    expect(answer(d)).toMatchObject({ status: "done", text: "No.", denied: ["Bash: touch a"] });
  });

  it.each([
    ["default", undefined, "workspaceWrite"],
    ["bypassPermissions", undefined, "dangerFullAccess"],
    ["bypassPermissions", "acceptEdits", "workspaceWrite"],
    ["plan", undefined, "readOnly"],
    ["plan", "bypassPermissions", "readOnly"],
  ])("with Bash: a turn in %s, the session now in %s: the run has the policy of the stricter mode", async (mode, now, sandbox) => {
    const first = { ...command, params: { ...command.params, itemId: "c0" } };
    const { d, id } = await start(works, { mode, args: { tools: ["Bash"] }, call: script([...(mode === "plan" ? [] : [first]), ...callInline({ tools: ["Bash"] })]) });
    if (mode !== "plan") {
      const card = await d.card(id);
      if (now) await d.request({ type: "session.setPermissionMode", sessionId: id, mode: now });
      await d.respond(card, "deny");
    }
    expect(await turn(d)).toMatchObject({ sandboxPolicy: { type: sandbox } });
    expect(thread(d)).toMatchObject({ sandbox: "read-only" });
    await d.idle(id);
  });

  it("with Bash a command asks in the session with the title of the run; a denied one is named in the result", async () => {
    const { d, id } = await start(script([commandItem, command]), { args: { tools: ["Bash"] } });
    const card = await d.card(id);
    expect(card.title).toContain('Inline task "List the files" asks');
    await d.respond(card, "deny");
    await d.idle(id);
    expect(answer(d)).toMatchObject({ status: "denied", denied: ["Bash: touch a"], error: "The user denied Bash: touch a." });
  });

  it("a mode made stricter while it runs holds for its next file change", async () => {
    const { d, id } = await start(script([...change("/work/a.txt"), ...change("/work/proj/b.txt", "p2")]), { mode: "acceptEdits", args: { tools: ["Write"] } });
    const card = await d.card(id);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "plan" });
    await d.respond(card, "allow");
    await d.idle(id);
    expect(d.answers().filter((a) => a.decision)).toEqual([{ decision: "accept" }, { decision: "decline" }]);
  });

  it.each([
    ["default", ["Write"], "/work/proj/a.txt", "ask"],
    ["acceptEdits", ["Write"], "/work/proj/a.txt", "accept"],
    ["auto", ["Edit"], "/work/proj/a.txt", "accept"],
    ["acceptEdits", ["Write"], "/work/proj/.git/hooks/pre-commit", "ask"],
    ["acceptEdits", ["Write"], "/work/proj/../a.txt", "ask"],
    ["bypassPermissions", ["Write"], "/work/a.txt", "accept"],
    ["plan", ["Write"], "/work/proj/a.txt", "decline"],
    ["bypassPermissions", ["Read"], "/work/proj/a.txt", "decline"],
  ])("a file change in %s with %j to %s: %s", async (mode, tools, path, expected) => {
    const { d, id } = await start(script([...change(path), say("ok")]), { mode, args: { tools } });
    if (expected === "ask") {
      await until(() => d.parts(id).some((p) => p.type === "permission_request" && p.toolUseId === "p1"));
      await d.respond(d.parts(id).find((p) => p.toolUseId === "p1" && p.type === "permission_request"), "allow");
    }
    await d.idle(id);
    expect(d.answers().filter((a) => a.decision)).toEqual([{ decision: expected === "decline" ? "decline" : "accept" }]);
    expect(d.parts(id).some((p) => p.type === "permission_request" && p.toolUseId === "p1")).toBe(expected === "ask");
  });

  it("has only the MCP servers of the grant; the credentials of the others are not sent, and one without a read tool has no shell", async () => {
    const env = { FAKE_CODEX_CONFIG: JSON.stringify({ mcp_servers: { docs: { command: "x", env: { K: KEY } }, jira: { command: "y" }, notes: { url: "https://example.com" } } }) };
    const { d, id } = await start(works, { env, args: { tools: [], mcp: ["docs", "mcp__jira__get"] } });
    await d.idle(id);
    expect(thread(d).config).toMatchObject({ mcp_servers: { jira: { enabled_tools: ["get"] }, notes: { enabled: false } }, "features.shell_tool": false, "features.plugins": false, "features.apps": false, "agents.enabled": false });
    expect(Object.keys(thread(d).config.mcp_servers)).toEqual(["jira", "notes"]);
    expect(JSON.stringify(d.sent("thread/start"))).not.toContain(KEY);
  });

  it("starts nothing else: no tool of claude-ui, no question, no subagent", async () => {
    const run = script([
      ...toolCall("claude_ui", "inline_task", { prompt: "again" }, "i2"), ...toolCall("orchestration", "worker_start", {}, "w1"),
      { method: "item/tool/requestUserInput", params: { itemId: "q1", questions: [{ id: "q", header: "Q", question: "Red?", options: [] }] } },
      note("item/completed", { item: { type: "subAgentActivity", id: "spawn", kind: "started", agentThreadId: CHILD, agentPath: "/root/reader", startedAtMs: 1 } }), note("turn/started", { threadId: CHILD, turn: { id: "ct", rootTurnId: TURN } }),
      { client: true, method: "turn/interrupt", params: { threadId: CHILD } }, note("turn/completed", { threadId: CHILD, turn: { id: "ct", status: "interrupted", items: [], error: null } }),
      say("Alone."),
    ]);
    const { d, id } = await start(run, { mode: "bypassPermissions" });
    await d.idle(id);
    const texts = d.answers().flatMap((a) => a.contentItems?.[0].text ?? []);
    expect(texts.slice(0, 2)).toEqual([expect.stringContaining("cannot use the tools of claude-ui"), expect.stringContaining("cannot use the tools of claude-ui")]);
    expect(d.answers()).toContainEqual({ answers: {} });
    expect(d.parts(id).filter((p) => p.type === "question")).toEqual([]);
    expect(answer(d)).toMatchObject({ status: "done", text: "Alone." });
    expect(d.sent("thread/start").filter((p) => p.baseInstructions)).toHaveLength(1);
    // Codex starts no turn of the thread for a subagent, and the session waits for none.
    expect(thread(d).config).toMatchObject({ "features.wake_on_agent_messages": false });
    expect(d.events(id).filter((p) => p.type === "session_state").map((p) => (p.working ? "working" : p.state)).slice(-2)).toEqual(["running", "idle"]);
  });

  it.each([
    ["ends at the limit when the last step called a tool", [ls("item/started"), ls("item/completed"), usage(1), ls("item/started", "l2"), ls("item/completed", "l2"), usage(2)], { status: "limit", limit: "turns", turns: 2, steps: ["Bash: ls", "Bash: ls"] }],
    ["is done when the last step is the answer", [ls("item/started"), ls("item/completed"), usage(1), say("a.txt"), usage(2), usage(2)], { status: "done", text: "a.txt", turns: 2 }],
  ])("maxTurns 2: it %s", async (_, lines, expected) => {
    const { d, id } = await start(script(lines, expected.status === "limit" ? { open: true } : {}), { args: { maxTurns: 2 } });
    await d.idle(id);
    expect(answer(d)).toMatchObject(expected);
    expect(d.sent("turn/interrupt").length).toBe(expected.status === "limit" ? 1 : 0);
  });

  it("the model of the setting, with an effort that it has; an unknown model starts no thread and names the others", async () => {
    const setting = { settings: { inlineTask: { codexModel: "mock-code" } } };
    const { d, id } = await start(works, setting);
    expect(await turn(d)).toMatchObject({ model: "mock-code", collaborationMode: { settings: { model: "mock-code", reasoning_effort: "medium" } } });
    await d.idle(id);
    expect(answer(d)).toMatchObject({ status: "done", model: "mock-code" });

    const other = await start(works, { ...setting, args: { model: "haiku" } });
    await until(() => !!answer(other.d));
    expect(answer(other.d)).toEqual({ success: false, text: "Codex has no model haiku. Available: mock-model, mock-code." });
    expect(thread(other.d)).toBeUndefined();
  });

  it("one that is called after another daemon turned Codex off says that it is off", async () => {
    const d = await boot({ script: [script(callInline()), works].join(), codex: "switch", settings: { codex: { enabled: true } } });
    const id = await d.session("plan");
    await d.prompt(id);
    const card = await d.card(id);
    // Its settings file is shared: this daemon gets no `settings.set`.
    d.appSettings.set({ codex: { enabled: false } });
    await d.respond(card, "allow");
    await until(() => !!answer(d));
    expect(answer(d)).toEqual({ success: false, text: "Codex is turned off in Settings › Engines." });
  });

  it("a turn that Codex refuses says why and leaves no thread and no link", async () => {
    const { d, id } = await start(script([], { method: "thread/compact/start" }));
    await d.idle(id);
    expect(answer(d)).toMatchObject({ success: false, text: expect.stringContaining("the script has no turn/start") });
    expect(threads(d).map((t) => t.id)).toEqual([id]);
    expect(JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"))[id]?.codexForks ?? {}).toEqual({});
  });

  it("Codex crashed while it ran: after a restart the card says why there is no result", async () => {
    const { d: live, id } = await start(works);
    await live.idle(id);
    const d = await again(live, id, (rows) => Object.assign(rows.find((t) => t.id === id).turns[0].items.find((i: any) => i.id === "i1"), { status: "failed", success: false, contentItems: null }));
    expect(JSON.parse(output(d, id))).toMatchObject({ status: "error", error: "Codex ended before it kept the result." });
  });

  it("its error is redacted, live and after a restart", async () => {
    const failed = { message: `bad key ${KEY}`, codexErrorInfo: "other" };
    const { d: live, id } = await start(script([], { failed }), { call: script(callInline({}, { answer: { status: "error", error: `bad key ${KEY}`, text: "" } })) });
    await live.idle(id);
    expect(answer(live)).toMatchObject({ success: true, status: "error", error: "bad key [redacted]" });
    const d = await again(live, id);
    for (const x of [live, d]) {
      expect(JSON.parse(output(x, id))).toMatchObject({ status: "error", error: "bad key [redacted]" });
      expect(JSON.stringify([x.inbox, x.answers()])).not.toContain(KEY);
    }
  });
});

describe("a background inline task of a Codex session", () => {
  const args = { run_in_background: true };
  /** The parent's turn: the call with its placeholder, then `more`. */
  const calls = (more: Line[] = [], o: Parameters<typeof script>[1] = {}, extra: object = {}) => script([...callInline({ ...args, ...extra }, { answer: inlinePlaceholder("i1", "List the files") }), ...more], o);
  const held = { method: "item/commandExecution/requestApproval", params: { itemId: "c0", command: "/bin/zsh -lc 'touch b'" } };
  const NOTICE = "inline-notice:i1";
  async function background(run: string, o: Parameters<typeof boot>[0] & { mode?: string; call?: string; next?: string[] } = {}) {
    const { mode, call = calls(), next = ["plain"], ...rest } = o;
    const d = await boot({ allowBypass: true, ...rest, script: [call, run, ...next].join() });
    const id = await d.session(mode);
    await d.prompt(id);
    return { d, id };
  }
  const final = (d: Daemon, id: string) => JSON.parse(output(d, id) ?? "{}");
  const ended = (d: Daemon, id: string, status = "done") => until(() => final(d, id).status === status && final(d, id).background);
  /** The turns of the session itself, by the id of the message that started each. */
  const turns = (d: Daemon, id: string) => d.sent("turn/start").filter((p) => p.threadId === id).map((p) => (p.clientUserMessageId === NOTICE ? "notice" : p.input[0].text));
  const told = (d: Daemon) => d.sent("thread/inject_items").flatMap((p) => p.items.map((i: any) => /<status>(\w+)<\/status>/.exec(i.content[0].text)?.[1]));
  const shown = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "user_text").map((p) => p.text);
  const working = (d: Daemon, id: string) => d.events(id).filter((p) => p.type === "session_state").at(-1);
  const stopAgent = (d: Daemon, id: string) => d.request({ type: "session.stopSubagent", sessionId: id, subagentId: "i1" });

  it("goes on after its turn; its end starts a turn in the mode of then, not shown as a message, also after a restart", async () => {
    const { d: live, id } = await background(script([say("Looking."), command, say("a.txt")]), { mode: "acceptEdits", call: calls([], {}, { tools: ["Bash"] }) });
    const card = await live.card(id);
    expect(card.title).toContain('Background inline task "List the files" asks');
    await until(() => live.parts(id).some((p) => p.type === "turn_result"));
    expect(final(live, id)).toMatchObject({ status: "running", background: true });
    await live.request({ type: "session.setPermissionMode", sessionId: id, mode: "auto" });
    await live.respond(card, "allow");
    await until(() => turns(live, id).length === 2 && !working(live, id).working && live.state(id) === "idle");
    expect(turns(live, id)).toEqual(["go", "notice"]);
    const [text] = live.sent("turn/start").at(-1).input;
    expect(text.text).toMatch(/^<task-notification>[^]*<status>completed<\/status>[^]*a\.txt/);
    expect(live.sent("turn/start").at(-1)).toMatchObject({ approvalsReviewer: "auto_review" });
    const d = await again(live, id);
    await ended(d, id);
    for (const x of [live, d]) {
      expect(final(x, id)).toMatchObject({ status: "done", text: "a.txt", background: true, turns: 0 });
      expect(steps(x, id)).toContainEqual(["assistant_text", "", "Looking."]);
      expect(shown(x, id)).toEqual(["go"]);
    }
    await d.prompt(id, "more");
    await until(() => d.sent("turn/start").length > live.sent("turn/start").length - 1);
    expect(told(d)).toEqual([]);
  });

  it("its end waits for the running turn, and a prompt in the queue goes first; the session works until the turn for the end", async () => {
    const { d, id } = await background(works, { call: calls([held]), next: [script([say("queued one")]), "plain"] });
    const card = await d.card(id);
    await ended(d, id);
    expect(turns(d, id)).toEqual(["go"]);
    await d.request({ type: "session.enqueue", sessionId: id, text: "queued" });
    await d.respond(card, "deny");
    await until(() => turns(d, id).length === 3);
    expect(turns(d, id)).toEqual(["go", "queued", "notice"]);
    expect(d.sent("turn/steer")).toEqual([]);
    await until(() => d.state(id) === "idle" && !working(d, id).working);
    // Between the turns: a worker is not closed then.
    expect(d.events(id).filter((p) => p.type === "session_state" && p.state === "idle").map((p) => !!p.working)).toEqual([true, true, false]);
  });

  it.each([
    ["a `!` command", { type: "session.bash", command: "sleep 1" }, "thread/shellCommand", "session.enqueue"],
    ["a compaction", { type: "session.prompt", text: "/compact" }, "thread/compact/start", "session.prompt"],
  ] as const)("its end waits for %s, and for a prompt that waits too", async (_, request, method, send) => {
    // The run begins, and ends, while the command or the compaction works.
    const { d, id } = await background(works, { env: { FAKE_CODEX_FORK_START_MS: "600" }, next: [script([held], { method }), "plain", "plain"] });
    await d.idle(id);
    expect(await d.request({ ...request, sessionId: id })).toMatchObject({ type: "reply" });
    const card = await d.card(id);
    await ended(d, id);
    expect(await d.request({ type: send, sessionId: id, text: "typed" })).toMatchObject({ type: "reply" });
    expect(turns(d, id)).toEqual(["go"]);
    await d.respond(card, "deny");
    await until(() => turns(d, id).length === 3);
    expect(turns(d, id)).toEqual(["go", "typed", "notice"]);
  });

  it("Stop of the turn leaves it; Stop of the idle session ends it, without a turn, and the model is told once", async () => {
    const { d, id } = await background(hangs, { call: calls([], { open: true }) });
    await until(() => steps(d, id).length === 1);
    await d.request({ type: "session.interrupt", sessionId: id });
    await until(() => d.state(id) === "idle");
    expect(working(d, id)).toMatchObject({ working: true });
    const { threadId: run } = d.sent("turn/start")[1];
    expect(d.sent("turn/interrupt").map((p) => p.threadId)).toEqual([id]);
    await d.request({ type: "session.interrupt", sessionId: id });
    await ended(d, id, "stopped");
    expect(final(d, id)).toMatchObject({ text: "Looking." });
    await until(() => told(d).length === 1 && !working(d, id).working);
    expect(threads(d).find((t) => t.id === run)).toMatchObject({ archived: true });
    await d.prompt(id, "more");
    await until(() => turns(d, id).length === 2);
    expect([turns(d, id), told(d)]).toEqual([["go", "more"], ["stopped"]]);
    await d.idle(id);
    const after = await again(d, id);
    await ended(after, id, "stopped");
    expect(final(after, id)).toMatchObject({ status: "stopped", text: "Looking.", background: true });
    await after.prompt(id, "last");
    await until(() => after.sent("turn/start").some((p) => p.input[0].text === "last"));
    expect(told(after)).toEqual(["stopped"]);
  });

  it("a queued message that Codex refuses does not hold its end", { tags: ["regression"] }, async () => {
    const account = { account: { type: "chatgpt", email: "a@example.com", planType: "plus" }, requiresOpenaiAuth: true };
    const first = { ...held, params: { ...held.params, itemId: "w0" } };
    const signedOut = { notify: true as const, method: "account/updated", params: { authMode: null, planType: null } };
    const { d, id } = await background(works, { env: { FAKE_CODEX_PROVIDER: "openai", FAKE_CODEX_ACCOUNT: JSON.stringify(account) }, call: calls([first, signedOut, held]) });
    const card = await d.card(id);
    await ended(d, id);
    await d.request({ type: "session.enqueue", sessionId: id, text: "queued" });
    await d.respond(card, "deny");
    await d.respond(await d.card(id, 2), "deny");
    await until(() => turns(d, id).length === 2 && !working(d, id).working && d.state(id) === "idle");
    expect(turns(d, id)).toEqual(["go", "notice"]);
  });

  it("a fork keeps the end of a stopped one after its first prompt and a restart", { tags: ["regression"] }, async () => {
    const { d, id } = await background(hangs, { next: ["plain", "plain"] });
    await until(() => steps(d, id).length === 1);
    await d.idle(id);
    await stopAgent(d, id);
    await ended(d, id, "stopped");
    const copy = (await d.request({ type: "session.fork", sessionId: id })).result.session.id;
    await d.request({ type: "session.subscribe", sessionId: copy, sinceSeq: 0 });
    await d.prompt(copy, "more");
    await d.idle(copy);
    const after = await again(d, copy);
    await ended(after, copy, "stopped");
    expect(final(after, copy)).toMatchObject({ text: "Looking.", model: "mock-model" });
    expect(final(after, copy)).not.toHaveProperty("orphan");
  });

  it("Stop of the turn while its end waits: no turn, the model reads it with the next one", async () => {
    const { d, id } = await background(works, { call: calls([], { open: true }) });
    await ended(d, id);
    await d.request({ type: "session.interrupt", sessionId: id });
    await until(() => told(d).length === 1 && d.state(id) === "idle" && !working(d, id).working);
    expect([turns(d, id), told(d)]).toEqual([["go"], ["completed"]]);
  });

  it.each([
    ["while it ran: stopped", hangs, "stopped", { status: "stopped", orphan: true }],
    ["before the model read its end: its result", works, "completed", { status: "done", text: "a.txt", turns: 2 }],
  ])("the daemon ended %s; the model reads it once, with the next prompt", async (_, run, status, expected) => {
    const { d: first, id } = await background(run, { call: calls([], { open: true }) });
    await (run === works ? ended(first, id) : until(() => steps(first, id).length === 1));
    const d = await again(first, id);
    await ended(d, id, expected.status);
    expect(final(d, id)).toMatchObject({ ...expected, background: true });
    expect(told(d)).toEqual([]);
    await d.prompt(id, "more");
    await until(() => told(d).length === 1);
    expect(told(d)).toEqual([status]);
    const order = d.log().map((l) => l.msg?.method).filter((m) => m === "thread/inject_items" || m === "turn/start");
    expect(order.slice(-2)).toEqual(["thread/inject_items", "turn/start"]);
    await d.idle(id);
    const later = await again(d, id);
    await ended(later, id, expected.status);
    expect(final(later, id)).toMatchObject({ ...expected, background: true });
    await later.prompt(id, "last");
    await until(() => later.sent("turn/start").some((p) => p.input[0].text === "last"));
    expect(told(later)).toHaveLength(1);
  });

  it("the model reads its progress and stops it; the stop starts no turn", async () => {
    const more = [held, ...toolCall("claude_ui", "inline_task_output", { id: "i1" }, "o1"), ...toolCall("claude_ui", "inline_task_stop", { id: "i1" }, "s1"), { client: true as const, method: "thread/inject_items", params: {} }, ...toolCall("claude_ui", "inline_task_output", { id: "i1" }, "o2")];
    const { d, id } = await background(hangs, { call: calls(more) });
    await until(() => steps(d, id).length === 1);
    await d.respond(await d.card(id), "deny");
    await d.idle(id);
    const texts = d.answers().flatMap((a) => (a.contentItems ? [JSON.parse(a.contentItems[0].text)] : []));
    expect(texts).toMatchObject([{ status: "running", background: true, id: "i1" }, { status: "running", title: "List the files", model: "mock-model" }, { status: "stopped" }, { status: "stopped", result: { text: "Looking." } }]);
    expect([turns(d, id), told(d)]).toEqual([["go"], ["stopped"]]);
  });

  it.each([
    [["Bash"], "stopped"],
    [["Read"], "running"],
  ])("a mode made stricter while it runs with %j: %s", async (tools, status) => {
    const { d, id } = await background(hangs, { mode: "bypassPermissions", call: calls([], {}, { tools }) });
    await until(() => steps(d, id).length === 1);
    await d.idle(id);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "plan" });
    if (status === "stopped") await ended(d, id, status);
    expect(final(d, id)).toMatchObject({ status });
    expect(d.parts(id).filter((p) => p.type === "notice" && /background inline task "List the files" ran with a wider/.test(p.text))).toHaveLength(status === "stopped" ? 1 : 0);
  });

  it("while it runs Codex stays on, and the session is not rewound, archived or released; Stop on its card ends it", async () => {
    const { d, id } = await background(hangs, { codex: "switch", settings: { codex: { enabled: true } }, idleCloseMs: 100 });
    await until(() => steps(d, id).length === 1);
    await d.idle(id);
    expect(await d.request({ type: "settings.set", patch: { codex: { enabled: false } } })).toMatchObject({ type: "error", code: "codex_busy" });
    const prompt = d.parts(id).find((p) => p.type === "user_text").id;
    expect(await d.request({ type: "session.rewind", sessionId: id, userMessageId: prompt, mode: "conversation" })).toMatchObject({ type: "error", message: expect.stringContaining("inline task") });
    expect(await d.request({ type: "session.archive", sessionId: id, archived: true })).toMatchObject({ type: "error" });
    await d.request({ type: "session.unsubscribe", sessionId: id });
    await new Promise((r) => setTimeout(r, 400));
    expect(d.sent("thread/unsubscribe")).toEqual([]);
    await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    expect(await stopAgent(d, id)).toMatchObject({ type: "reply" });
    await ended(d, id, "stopped");
    await until(() => !working(d, id).working);
    expect(turns(d, id)).toEqual(["go"]);
  });

  it("/clear ends it and tells nobody; the old session shows what it had", async () => {
    const { d, id } = await background(hangs);
    await until(() => steps(d, id).length === 1);
    await d.idle(id);
    await d.prompt(id, "/clear");
    await until(() => d.parts(id).some((p) => p.type === "session_cleared"));
    await ended(d, id, "stopped");
    await until(() => threads(d).some((t) => t.id !== id && t.archived));
    expect([turns(d, id), told(d)]).toEqual([["go"], []]);
  });

  it.each([
    ["runs", { FAKE_CODEX_FORK_START_MS: "200" }, "turn/start"],
    ["gets its thread", { FAKE_CODEX_START_MS: "1500" }, "thread/start"],
  ])("a delete of the session while it %s leaves no thread and no entry", async (_, env, last) => {
    const { d, id } = await background(hangs, { env });
    await until(() => d.sent(last).length === 2);
    await d.idle(id);
    expect(await del(d, id)).toMatchObject({ type: "reply" });
    await new Promise((r) => setTimeout(r, 1_800));
    expect(threads(d)).toEqual([]);
    expect(JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"))).not.toHaveProperty(id);
  });

  it("Codex crashes while it runs: the card says so, nothing starts Codex again, and the next prompt tells the model", async () => {
    const { d, id } = await background(hangs, { next: ["plain"] });
    await until(() => steps(d, id).length === 1);
    await d.idle(id);
    process.kill(d.servers()[0]!, "SIGKILL");
    await ended(d, id, "error");
    await until(() => !working(d, id).working);
    expect(d.servers()).toHaveLength(1);
    await d.prompt(id, "more");
    await until(() => told(d).length === 1);
    expect(told(d)).toEqual(["failed"]);
  });

  it("one that cannot start fails like one that ended: the card and a turn say why", async () => {
    const { d, id } = await background("plain", { call: calls([], {}, { model: "haiku" }), next: [] });
    await until(() => turns(d, id).length === 2);
    expect(final(d, id)).toMatchObject({ status: "error", error: expect.stringContaining("Codex has no model haiku") });
    expect(thread(d)).toBeUndefined();
  });
});

describe("Stop of an inline task", () => {
  /** What the daemon sent about the run, from its turn/start on. */
  const forRun = (d: Daemon, run: string) => d.log().filter((l) => l.msg?.params?.threadId === run && l.msg.method).map((l) => l.msg!.method).filter((m) => m !== "thread/backgroundTerminals/clean");
  const ORDER = ["turn/start", "turn/interrupt", "thread/unsubscribe", "thread/archive"];

  it.each(["0", "400"])("of the turn: the card keeps what the run had, also after a restart; the thread is let go only after its turn (which begins %s ms late)", async (ms) => {
    const { d, id } = await start(ms === "0" ? script([say("Looking."), ls("item/started")], { open: true }) : hangs, { call: script(toolCall("claude_ui", "inline_task", { prompt: "List the files" }, "i1"), { open: true }), ...(ms !== "0" && { env: { FAKE_CODEX_FORK_START_MS: ms } }) });
    const { threadId: run } = await turn(d);
    if (ms === "0") await until(() => steps(d, id).length === 2);
    await d.request({ type: "session.interrupt", sessionId: id });
    await d.idle(id);
    await until(() => forRun(d, run).includes("thread/archive"));
    expect(forRun(d, run)).toEqual(ORDER);
    expect(JSON.parse(output(d, id))).toMatchObject(ms === "0" ? { status: "stopped", text: "Looking.", steps: ["Bash: ls"] } : { status: "stopped" });
    // Codex stored the call without an answer.
    const after = await again(d, id, (rows) => rows.find((t) => t.id === id).turns[0].items.push({ type: "dynamicToolCall", id: "i1", namespace: "claude_ui", tool: "inline_task", arguments: { prompt: "List the files" }, status: "inProgress", contentItems: null, success: null }));
    expect(JSON.parse(output(after, id))).toEqual(NOTHING);
    if (ms === "0") expect(steps(after, id)).toContainEqual(["assistant_text", "", "Looking."]);
  });

  it("on its card: the model gets what the run had, and the turn goes on; until then Codex stays on", async () => {
    const { d, id } = await start(hangs, { codex: "switch", settings: { codex: { enabled: true } } });
    await until(() => steps(d, id).length === 1);
    expect(await d.request({ type: "settings.set", patch: { codex: { enabled: false } } })).toMatchObject({ type: "error", code: "codex_busy" });
    expect(await d.request({ type: "session.stopSubagent", sessionId: id, subagentId: "i1" })).toMatchObject({ type: "reply" });
    await d.idle(id);
    expect(answer(d)).toMatchObject({ success: true, status: "stopped", text: "Looking." });
    expect(d.parts(id).filter((p) => p.type === "assistant_text" && !p.parentId).map((p) => p.text)).toEqual(["parent goes on"]);
  });
});

describe("delete of a Codex session with inline tasks", () => {
  it("deletes their threads with it, also after a restart", async () => {
    const { d: live, id } = await start(works);
    await live.idle(id);
    const d = await again(live, id);
    expect(await del(d, id)).toMatchObject({ type: "reply" });
    expect(threads(d)).toEqual([]);
  });

  it.each([
    ["used the thread", (t: any) => void t.turns.push({ id: "cli", status: "completed", items: [] })],
    ["has the thread open", (t: any) => void (t.locked = true)],
  ])("one that another Codex %s stays, and the session is deleted", async (_, other) => {
    const { d: live, id } = await start(works);
    await live.idle(id);
    const run = inlineId(live, id);
    const d = await again(live, id, (rows) => other(rows.find((t) => t.id === run)));
    expect(await del(d, id)).toMatchObject({ type: "reply" });
    expect(threads(d).map((t) => t.id)).toEqual([run]);
  });

  /** The daemon after a restart; another Codex deleted the session meanwhile. */
  async function withoutSession(o: { change?: (run: any) => void; entry?: object; folder?: string } = {}) {
    const { d: live, id } = await start(works);
    await live.idle(id);
    live.close();
    const run = threads(live).find((t) => t.id !== id);
    o.change?.(run);
    writeFileSync(join(live.root, "threads.json"), JSON.stringify([run]));
    const file = join(live.root, "sessions.json");
    const saved = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...saved, [id]: { ...saved[id], ...o.entry } }));
    return { d: await boot({ root: live.root, script: "plain" }), id, run: run.id as string, entry: () => JSON.parse(readFileSync(file, "utf8"))[id] };
  }

  it("the session was deleted by another Codex: the list finds that, and the threads of its tasks go", async () => {
    const { d, id, entry } = await withoutSession();
    await d.list();
    await until(() => !entry());
    expect(threads(d)).toEqual([]);
    expect((await d.list()).sessions.filter((s) => s.id === id)).toEqual([]);
  });

  it("the session was deleted by another Codex, and one used the thread of its task: that one stays and is a session", async () => {
    const { d, run, entry } = await withoutSession({ change: (t) => void t.turns.push({ id: "cli", status: "completed", items: [] }) });
    await d.list();
    await until(() => !entry());
    expect(threads(d).map((t) => t.id)).toEqual([run]);
    expect((await d.list()).sessions.map((s) => s.id)).toEqual([run]);
  });

  it("the session and its threads are not there (another CODEX_HOME): the links stay", async () => {
    const { d, id, run, entry } = await withoutSession();
    const rows = readFileSync(join(d.root, "threads.json"), "utf8");
    writeFileSync(join(d.root, "threads.json"), "[]");
    expect(await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).toMatchObject({ type: "error" });
    expect(entry().codexForks).toHaveProperty(run);
    writeFileSync(join(d.root, "threads.json"), rows);
  });
});

describe("the grant of an inline task", () => {
  const servers = { docs: { command: "x" }, docs__v2: {}, "be.ta": {}, off: { enabled: false }, few: { enabled_tools: ["one"] } };
  const all = { docs: { enabled: false }, docs__v2: { enabled: false }, "be.ta": { enabled: false }, off: { enabled: false }, few: { enabled: false } };
  const without = (name: string) => Object.fromEntries(Object.entries(all).filter(([n]) => n !== name));

  it.each([
    [[], all],
    [["docs"], without("docs")],
    [["be_ta"], without("be.ta")],
    [["mcp__docs__v2__read"], { ...all, docs__v2: { enabled_tools: ["read"] } }],
    [["mcp__be_ta__a", "mcp__be.ta__b"], { ...all, "be.ta": { enabled_tools: ["a", "b"] } }],
    [["docs", "mcp__docs__a"], without("docs")],
    [["mcp__few__one"], { ...all, few: { enabled_tools: ["one"] } }],
  ])("%j", (grants, expected) => expect(mcpGrants(grants, servers)).toEqual(expected));

  it.each(["nope", "off", "mcp__nope__a", "mcp__off__a", "mcp__few__two"])("%s is refused", (grant) => expect(() => mcpGrants([grant], servers)).toThrow(/has no MCP server|does not enable/));

  it("a link in the workspace does not widen it", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "cxi-")));
    const cwd = join(root, "proj");
    mkdirSync(join(cwd, "src"), { recursive: true });
    symlinkSync(root, join(cwd, "up"));
    symlinkSync(join(root, "later"), join(cwd, "dangling"));
    symlinkSync(cwd, join(root, "alias"));
    expect(["src/new/a.ts", join(root, "alias", "a.ts")].map((f) => inWorkspace(cwd, f))).toEqual([true, true]);
    expect(["up/a.ts", "dangling", "../a.ts", ".", ".git", "src/.codex/config.toml", ".Agents/x"].map((f) => inWorkspace(cwd, f))).toEqual(Array(7).fill(false));
  });
});
