// @module-tag contract
// @module-tag slow
// What a Codex session may do without asking (docs/spec.md "Codex engine"): a real daemon, the fake `codex` binary replaying recordings, and the wire to it.
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCodexEngine } from "../src/codex-engine.ts";
import { CodexError, type ThreadHandler } from "../src/codex-server.ts";
import { ORCHESTRATION_NOTICE } from "@claude-ui/protocol";
import { Session } from "../src/session.ts";
import { boot, script, until } from "./codex-boot.ts";

const workspace = { type: "workspaceWrite", writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false };
const START = { sandbox: "read-only", approvalPolicy: "on-request", approvalsReviewer: "user" };

const command = (params: object = {}) => ({ method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "touch x", ...params } });

const STRICTER = "Permission mode changed: it applies from the next turn. A message you send now waits for that turn. Stop the turn to apply it now.";
const WIDER = "Permission mode changed: it applies from the next turn. A message you send now joins the running turn, with its mode.";

const denied = (parts: any[]) => parts.filter((p) => p.type === "tool_call" && p.status === "denied");

describe("Codex permissions", () => {
  it("thread start and turn carry the whole policy; default asks for a command and an edit, allow sends accept", async () => {
    const d = await boot({ script: "allow" });
    const id = await d.session();
    expect(d.sent("thread/start")[0]).toMatchObject(START);
    await d.prompt(id);
    const bash = await d.card(id);
    expect(bash).toMatchObject({ tool: "Bash", input: { command: "touch conformance.txt" }, suggestions: [], noEdit: true, settled: false });
    expect(d.state(id)).toBe("needs_input");
    await d.respond(bash, "allow");
    const write = await d.card(id, 2);
    expect(write).toMatchObject({ tool: "Write", input: { content: "hello\n" } });
    await d.respond(write, "allow");
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "accept" }, { decision: "accept" }]);
    expect(d.sent("turn/start")[0]).toMatchObject({ approvalPolicy: "untrusted", sandboxPolicy: workspace, approvalsReviewer: "user", model: "mock-model", collaborationMode: { mode: "default", settings: { model: "mock-model", reasoning_effort: "high" } } });
  });

  it("No sends decline and shows a denied card", async () => {
    const d = await boot({ script: "deny" });
    const id = await d.session();
    await d.prompt(id);
    await d.respond(await d.card(id), "deny");
    await d.respond(await d.card(id, 2), "deny");
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "decline" }, { decision: "decline" }]);
    expect(denied(d.parts(id)).map((p) => p.tool)).toEqual(["Bash", "Write"]);
  });

  it("accept edits: an edit in the folder shows no card", async () => {
    const d = await boot({ script: "edit" });
    const id = await d.session("acceptEdits");
    await d.prompt(id);
    await d.idle(id);
    expect(d.parts(id).filter((p) => p.type === "permission_request")).toEqual([]);
    expect(d.sent("turn/start")[0]).toMatchObject({ approvalPolicy: "on-request", sandboxPolicy: workspace, approvalsReviewer: "user" });
  });

  it.each(["plan", "dontAsk"])("%s: a file change is declined without a card and shows as denied", async (mode) => {
    const item = { type: "fileChange", id: "f1", status: "inProgress", changes: [{ path: "/p/a", kind: { type: "add" }, diff: "x\n" }] };
    const file = [
      { notify: true as const, method: "item/started", params: { item } },
      { method: "item/fileChange/requestApproval", params: { itemId: "f1" } },
    ];
    const d = await boot({ script: script(file) });
    const id = await d.session(mode);
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "decline" }]);
    expect(d.events(id).filter((p) => p.type === "permission_request")).toEqual([]);
    expect(denied(d.parts(id)).map((p) => p.tool)).toEqual(["Write"]);
    expect(d.sent("turn/start")[0].sandboxPolicy).toEqual({ type: "readOnly", networkAccess: false });
  });

  it("plan: the plan shows as answer text", async () => {
    const d = await boot({ script: "plan" });
    const id = await d.session("plan");
    await d.prompt(id);
    await d.idle(id);
    expect(d.parts(id).filter((p) => p.type === "assistant_text").map((p) => p.text)).toEqual(["Intro.\n", "# Plan\n- do it\n"]);
    expect(d.sent("turn/start")[0].collaborationMode.mode).toBe("plan");
  });

  it("don't ask: every request is declined, nothing waits, each refusal is a denied card", async () => {
    const d = await boot({ script: "deny" });
    const id = await d.session("dontAsk");
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "decline" }, { decision: "decline" }]);
    expect(d.events(id).filter((p) => p.type === "permission_request")).toEqual([]);
    expect(d.events(id).some((p) => p.type === "session_state" && p.state === "needs_input")).toBe(false);
    expect(denied(d.parts(id)).map((p) => p.tool)).toEqual(["Bash", "Write"]);
    expect(d.sent("turn/start")[0]).toMatchObject({ approvalPolicy: "on-request" });
  });

  it("auto: Codex's reviewer decides; a denied call shows its reason", async () => {
    const d = await boot({ script: "auto-review" });
    const id = await d.session("auto");
    await d.prompt(id);
    await d.idle(id);
    expect(d.sent("turn/start")[0]).toMatchObject({ approvalsReviewer: "auto_review", sandboxPolicy: workspace });
    expect(denied(d.parts(id))[0]).toMatchObject({ tool: "Bash", denial: { by: "classifier", reason: "The mock reviewer decided." } });
  });

  it("bypass is refused without allowBypass", async () => {
    const d = await boot();
    const id = await d.session();
    expect(await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "bypassPermissions" })).toMatchObject({ type: "error" });
    const made = await d.request({ type: "session.create", cwd: d.project, engine: "codex", permissionMode: "bypassPermissions" });
    expect(made.result.session).toMatchObject({ permissionMode: "default", permissionModes: ["default", "acceptEdits", "plan", "auto", "dontAsk"] });
  });

  it("bypass: what Codex still asks for shows a card, an MCP tool does not; the next turn sends the new mode's full policy", async () => {
    const d = await boot({ script: "permission,mcp,plain", allowBypass: true });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.respond(await d.card(id), "allow");
    await d.idle(id);
    await d.prompt(id);
    await until(() => d.answers().length === 2);
    await until(() => d.state(id) === "idle");
    expect(d.answers()[1]).toMatchObject({ action: "accept" });
    expect(d.parts(id).filter((p) => p.type === "permission_request")).toHaveLength(1);
    expect(d.sent("turn/start")[0]).toMatchObject({ approvalPolicy: "on-request", sandboxPolicy: { type: "dangerFullAccess" }, approvalsReviewer: "user" });
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" });
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 3);
    expect(d.sent("turn/start")[2]).toMatchObject({ approvalPolicy: "untrusted", sandboxPolicy: workspace, approvalsReviewer: "user" });
  });

  it("a mode change during a turn shows a notice; don't ask applies to what comes after it", async () => {
    const d = await boot({ script: script([command(), command({ itemId: "c2" })]) });
    const id = await d.session();
    await d.prompt(id);
    const first = await d.card(id);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "dontAsk" });
    expect(d.parts(id).find((p) => p.type === "notice")?.text).toBe(STRICTER);
    expect(d.sent("thread/settings/update")).toEqual([]);
    await d.respond(first, "allow");
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "accept" }, { decision: "decline" }]);
    expect(d.parts(id).filter((p) => p.type === "permission_request")).toHaveLength(1);
  });

  it("allow always is sent as a plain accept", async () => {
    // The second one leaves the sandbox: accepted for the session, Codex runs it unasked in plan and dontAsk too.
    const d = await boot({ script: script([command(), command({ itemId: "c2", command: "touch ../x", reason: "It writes outside the folder." })]) });
    const id = await d.session();
    await d.prompt(id);
    await d.respond(await d.card(id), "allow_always");
    await d.respond(await d.card(id, 2), "allow_always");
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "accept" }, { decision: "accept" }]);
  });

  it.each([
    ["bypassPermissions", "default", { type: "dangerFullAccess" }],
    ["bypassPermissions", "plan", { type: "dangerFullAccess" }],
    ["bypassPermissions", "dontAsk", { type: "dangerFullAccess" }],
    ["acceptEdits", "default", workspace],
  ])("a message sent after a change from %s to %s does not join the running turn; it starts the next one in the new mode", async (from, to, sandbox) => {
    const d = await boot({ script: `${script([command()])},plain`, allowBypass: true });
    const id = await d.session(from);
    await d.prompt(id, "first");
    const card = await d.card(id);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: to });
    await d.prompt(id, "second");
    expect(d.parts(id).filter((p) => p.type === "notice").map((p) => p.text)).toEqual([STRICTER]);
    await d.respond(card, "allow");
    await until(() => d.sent("turn/start").length === 2);
    const [first, second] = d.sent("turn/start");
    expect(first).toMatchObject({ sandboxPolicy: sandbox, input: [{ text: "first" }] });
    expect(second).toMatchObject({ approvalPolicy: to === "default" ? "untrusted" : "on-request", sandboxPolicy: to === "default" ? workspace : { type: "readOnly", networkAccess: false }, input: [{ text: "second" }] });
    expect(d.sent("turn/steer")).toEqual([]);
  });

  it("Stop applies a stricter mode at once: the message that waited for it runs in the new mode", async () => {
    const d = await boot({ script: `${script([command()])},plain`, allowBypass: true });
    const id = await d.session("bypassPermissions");
    await d.prompt(id, "first");
    await d.card(id);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" });
    await d.prompt(id, "second");
    await d.request({ type: "session.interrupt", sessionId: id });
    await until(() => d.parts(id).some((p) => p.type === "assistant_text"));
    expect(d.sent("turn/start")[1]).toMatchObject({ approvalPolicy: "untrusted", sandboxPolicy: workspace, input: [{ text: "second" }] });
    expect(d.sent("turn/steer")).toEqual([]);
    expect(d.parts(id).filter((p) => p.type === "notice").map((p) => p.text)).toEqual([STRICTER]);
  });

  it("a message that waited for a stricter mode joins the turn when the mode is set back", async () => {
    const d = await boot({ script: script([command()]) });
    const id = await d.session("acceptEdits");
    await d.prompt(id, "first");
    await d.card(id);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" });
    await d.prompt(id, "second");
    expect(d.sent("turn/steer")).toEqual([]);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "acceptEdits" });
    await until(() => d.sent("turn/steer").length === 1);
    expect(d.sent("turn/start")).toHaveLength(1);
  });

  it("a message sent after a change to a wider mode joins the turn and changes no policy", async () => {
    const d = await boot({ script: script([command(), command({ itemId: "c2" })]), allowBypass: true });
    const id = await d.session();
    await d.prompt(id, "first");
    const card = await d.card(id);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "bypassPermissions" });
    await d.prompt(id, "second");
    await until(() => d.sent("turn/steer").length === 1);
    expect(Object.keys(d.sent("turn/steer")[0]).sort()).toEqual(["clientUserMessageId", "expectedTurnId", "input", "threadId"]);
    expect(d.parts(id).filter((p) => p.type === "notice").map((p) => p.text)).toEqual([WIDER]);
    // The turn still asks.
    await d.respond(card, "deny");
    expect(await d.card(id, 2)).toMatchObject({ settled: false });
    expect(d.sent("turn/start")).toHaveLength(1);
    expect(d.sent("thread/settings/update")).toEqual([]);
  });

  it("a retry without sandbox is a second card with Codex's reason", async () => {
    const d = await boot({ script: "retry" });
    const id = await d.session();
    await d.prompt(id);
    await d.respond(await d.card(id), "allow");
    const second = await d.card(id, 2);
    expect(second).toMatchObject({ tool: "Bash", title: "command failed; retry without sandbox?", settled: false });
    await d.respond(second, "allow");
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "accept" }, { decision: "accept" }]);
  });

  it("a child's request shows in the parent session", async () => {
    const d = await boot({ script: "subagent-v1" });
    const id = await d.session();
    await d.prompt(id);
    const asked = await d.card(id);
    expect(asked).toMatchObject({ tool: "Bash", input: { command: "touch child.txt" } });
    await d.respond(asked, "allow");
    await until(() => d.answers().length === 1 && d.state(id) === "idle");
    expect(d.answers()).toEqual([{ decision: "accept" }]);
  });

  it("a request nobody owns is declined, an unknown one and a permission grant are refused", async () => {
    const d = await boot({
      script: script([
        command({ threadId: "00000000-0000-7000-8000-00000000ffff" }),
        { method: "execCommandApproval", params: {} },
        { method: "item/permissions/requestApproval", params: { itemId: "p1" } },
        { method: "item/tool/call", params: { threadId: "00000000-0000-7000-8000-00000000ffff" } },
        { method: "somethingNew", params: {} },
      ]),
    });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "decline" }, { decision: "denied" }, { permissions: {}, scope: "turn" }, expect.objectContaining({ success: false }), expect.objectContaining({ code: -32601 })]);
    expect(d.events(id).filter((p) => p.type === "permission_request")).toEqual([]);
  });

  it("Stop declines the open card; a late answer is not sent", async () => {
    const d = await boot({ script: "deny" });
    const id = await d.session();
    await d.prompt(id);
    const card = await d.card(id);
    await d.request({ type: "session.interrupt", sessionId: id });
    await d.idle(id);
    expect((await d.respond(card, "allow")).result.settled).toBe(false);
    expect(d.answers()).toEqual([{ decision: "decline" }]);
    expect(d.parts(id).find((p) => p.type === "permission_request")).toMatchObject({ settled: true, decision: "deny" });
  });

  it("an MCP server's own question is declined with a notice, a secret question too", async () => {
    const d = await boot({
      script: script([
        { method: "mcpServer/elicitation/request", params: { serverName: "probe", mode: "url", url: "https://example.com", message: "sign in", _meta: null } },
        { method: "item/tool/requestUserInput", params: { itemId: "q1", questions: [{ id: "k", header: "Key", question: "Your API key?", isSecret: true, options: null }] } },
      ]),
    });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toEqual([{ action: "decline", content: null, _meta: null }, { answers: {} }]);
    expect(d.parts(id).filter((p) => p.type === "notice").map((p) => p.text)).toEqual(["The MCP server probe asked for input; claude-ui cannot show it yet.", "Codex asked for a secret; claude-ui does not collect secrets."]);
    expect(d.events(id).filter((p) => p.type === "question")).toEqual([]);
  });
});

describe("Codex reports a turn late", () => {
  // `turn/start` during a running turn joins it, with its old rights: a stubbed server, because the order of the messages and the daemon's 10 s count.
  const T = "00000000-0000-7000-8000-000000000001";
  const CHILD = "00000000-0000-7000-8000-0000000000c1";
  function open() {
    let handler!: ThreadHandler;
    const kids: object[] = [];
    const calls: { method: string; params: any; resolve: (v: unknown) => void; reject: (e: Error) => void }[] = [];
    const server = {
      attach: (_: string, h: never) => ((handler = h), () => {}),
      adopt: () => {},
      up: true,
      running: () => server.up,
      off: () => false,
      closed: () => false,
      redact: { text: (t: string) => t },
      env: () => ({}),
      request: (method: string, params: object) =>
        method === "config/read" ? Promise.resolve({ config: { model: "m" } })
        : /\/list$/.test(method) && !(method === "thread/turns/list" && (params as { threadId: string }).threadId === T) ? Promise.resolve({ data: method === "thread/list" && !(params as { archived?: boolean }).archived ? kids : [] }) // no turn of another Codex
        : new Promise((resolve, reject) => void calls.push({ method, params, resolve, reject })),
    };
    const liveChanges: boolean[] = [];
    const session: Session = new Session(tmpdir(), { engine: createCodexEngine(server as never), allowBypass: true, permissionMode: "bypassPermissions", onLiveChange: () => void liveChanges.push(session.live()) }, { id: T });
    const parts: any[] = [];
    session.subscribe(0, (e) => parts.push(e.part));
    const raw = (method: string, p: object, threadId = T) => handler.notify(method, { threadId, ...p }, threadId);
    const notify = (method: string, turnId: string, status?: string) => raw(method, { turn: { id: turnId, status } });
    /** Codex starts the turn `id` itself: a subagent of the turn `root` ended. */
    const report = (id: string, root = "t1") => raw("turn/started", { turn: { id, rootTurnId: root } });
    const child = (rootTurnId: string) => raw("turn/started", { turn: { id: "child-turn", rootTurnId } }, CHILD);
    const spawn = (turnId: string) => {
      kids.push({ id: CHILD, parentThreadId: T });
      raw("item/completed", { turnId, item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", senderThreadId: T, receiverThreadIds: [CHILD] } });
    };
    const childAsks = () => handler.ask("item/commandExecution/requestApproval", { threadId: CHILD, itemId: "i", command: "touch x" }, () => {}, CHILD, 7);
    const interrupted = () => calls.filter((c) => c.method === "turn/interrupt").map((c) => c.params.turnId);
    /** Codex answers what it is asked about the child, one request after the other. */
    const settleChild = async () => {
      for (let i = 0; i < 4; i++) {
        for (const c of calls) if (c.params.threadId === CHILD) c.resolve({});
        await vi.advanceTimersByTimeAsync(0);
      }
    };
    return { server, session, liveChanges, parts, calls, settleChild, raw, notify, crash: () => handler.ended(new CodexError("codex_failed", "Codex stopped")), report, child, spawn, childAsks, interrupted, of: (m: string) => calls.filter((c) => c.method === m), notices: () => parts.filter((p) => p.type === "notice").map((p) => p.text), flush: () => vi.advanceTimersByTimeAsync(0) };
  }
  type Stub = ReturnType<typeof open>;
  /** Turn `id` runs the prompt. */
  async function begin(s: Stub, id: string, text = "first") {
    s.session.prompt(text);
    await s.flush();
    s.notify("turn/started", id);
    s.of("turn/start").at(-1)!.resolve({ turn: { id } });
    await s.flush();
  }
  const texts = (s: Stub) => s.of("turn/start").map((c) => c.params.input[0].text);
  const unread = (text: string) => `Codex did not read "${text}" before the turn ended. Send it again.`;
  const TIMEOUT = new Error("Codex did not answer turn/start in 20 s");
  const AGAIN = "Codex still ran the stopped turn; it was stopped again. Try again.";
  const STILL = "Codex still ran the stopped turn; it was stopped again. Send the prompt again.";
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is stopped again, and the next prompt is not sent into it; once it ended, prompts run", async () => {
    const s = open();
    s.session.prompt("a");
    await s.flush();
    s.notify("turn/started", "old");
    s.of("turn/start")[0]!.resolve({ turn: { id: "old" } });
    void s.session.interrupt();
    await vi.advanceTimersByTimeAsync(10_000);
    await s.session.setPermissionMode("default");
    s.session.prompt("b");
    await s.flush();
    expect(s.of("turn/interrupt").map((c) => c.params.turnId)).toEqual(["old", "old"]);
    s.of("turn/interrupt")[1]!.resolve({});
    await s.flush();
    expect(s.of("turn/start")).toHaveLength(1);
    expect(s.notices().at(-1)).toBe(STILL);
    expect(s.session.currentState()).toBe("idle");
    // Its end comes while the next prompt is prepared: that one goes on.
    s.session.prompt("c");
    s.notify("turn/completed", "old", "interrupted");
    await s.flush();
    expect(s.session.currentState()).toBe("running");
    expect(s.of("turn/start")[1]!.params).toMatchObject({ approvalPolicy: "untrusted", input: [{ text: "c" }] });
  });

  it("does not block prompts when Codex says that no turn runs", async () => {
    const s = open();
    s.session.prompt("a");
    await s.flush();
    s.notify("turn/started", "old");
    s.of("turn/start")[0]!.resolve({ turn: { id: "old" } });
    void s.session.interrupt();
    await vi.advanceTimersByTimeAsync(10_000);
    s.session.prompt("b");
    await s.flush();
    s.of("turn/interrupt")[1]!.reject(new Error("Codex refused the request: no active turn to interrupt"));
    await s.flush();
    expect(s.of("turn/start")).toHaveLength(2);
  });

  it("is stopped when Codex named it too late and the next prompt joined it", async () => {
    const s = open();
    s.session.prompt("a");
    await s.flush();
    void s.session.interrupt();
    await vi.advanceTimersByTimeAsync(10_000);
    s.session.prompt("b");
    await s.flush();
    // Codex answers both only now: the second `turn/start` joined the first turn.
    for (const c of s.of("turn/start")) c.resolve({ turn: { id: "old" } });
    s.notify("turn/started", "old");
    await s.flush();
    expect(s.of("turn/interrupt").map((c) => c.params.turnId)).toContain("old");
    expect(s.notices().at(-1)).toBe(STILL);
    s.notify("turn/completed", "old", "interrupted");
    expect(s.session.currentState()).toBe("idle");
  });

  it("a message Codex refuses after Stop is named in a notice and starts no turn", async () => {
    const s = open();
    await begin(s, "t1");
    s.session.prompt("second");
    void s.session.interrupt();
    s.of("turn/steer")[0]!.reject(new Error("Codex refused the request: no active turn to steer"));
    await s.flush();
    s.notify("turn/completed", "t1", "interrupted");
    await s.flush();
    expect(texts(s)).toEqual(["first"]);
    expect(s.notices()).toEqual([unread("second")]);
    expect(s.session.currentState()).toBe("idle");
  });

  it.each([false, true])("a turn that starts when its prompt was given up is interrupted (Stop pressed: %s)", async (stop) => {
    const s = open();
    s.session.prompt("a");
    await s.flush();
    if (stop) {
      void s.session.interrupt();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    s.of("turn/start")[0]!.reject(TIMEOUT);
    await s.flush();
    expect(s.session.currentState()).toBe("idle");
    s.notify("turn/started", "late");
    expect(s.interrupted()).toEqual(["late"]);
    // So is what it spawned.
    s.child("late");
    await s.flush();
    expect(s.interrupted()).toEqual(["late", "child-turn"]);
  });

  it("a prompt that joined the late turn of the prompt before is seen by that prompt's id, and the turn is stopped", async () => {
    const s = open();
    s.session.prompt("a");
    await s.flush();
    s.of("turn/start")[0]!.reject(TIMEOUT);
    await s.flush();
    await s.session.setPermissionMode("default");
    await begin(s, "late", "b");
    expect(s.interrupted()).toEqual([]);
    const user = (n: number) => s.raw("item/started", { turnId: "late", item: { type: "userMessage", id: `u${n}`, clientId: s.of("turn/start")[n]!.params.clientUserMessageId, content: [] } });
    user(0);
    user(1);
    expect(s.interrupted()).toEqual(["late"]);
    expect(s.notices().at(-1)).toBe(STILL);
    // What it spawned has the wide mode of the first prompt.
    s.spawn("late");
    s.child("late");
    s.notify("turn/completed", "late", "interrupted");
    await s.settleChild();
    expect(s.of("thread/delete").map((c) => c.params.threadId)).toEqual([CHILD]);
    const before = s.interrupted();
    await begin(s, "t3", "c");
    user(2);
    expect(s.interrupted()).toEqual(before);
    expect(s.of("turn/start")[2]!.params).toMatchObject({ approvalPolicy: "untrusted" });
  });

  it("the late error and end of the old turn do not count for the next one, which has no id yet", async () => {
    const s = open();
    await begin(s, "old");
    void s.session.interrupt();
    await vi.advanceTimersByTimeAsync(10_000);
    s.session.prompt("b");
    await s.flush();
    s.of("turn/interrupt")[1]!.reject(new Error("Codex refused the request: no active turn to interrupt"));
    await s.flush();
    const before = s.notices();
    s.raw("error", { turnId: "old", willRetry: false, error: { message: "old failure" } });
    s.notify("turn/completed", "old", "interrupted");
    await s.flush();
    expect(s.session.currentState()).toBe("running");
    s.of("turn/start")[1]!.resolve({ turn: { id: "new" } });
    s.notify("turn/started", "new");
    s.notify("turn/completed", "new", "completed");
    expect(s.session.currentState()).toBe("idle");
    expect(s.notices()).toEqual(before);
  });

  it.each(["default", "bypassPermissions"] as const)("a subagent of the stopped turn that is reported when the next turn runs in %s is interrupted, and deleted when it is wider", async (mode) => {
    const s = open();
    await begin(s, "t1");
    await s.session.setPermissionMode(mode);
    if (mode === "default") s.session.prompt("second");
    void s.session.interrupt();
    await s.flush();
    s.notify("turn/completed", "t1", "interrupted");
    if (mode !== "default") s.session.prompt("second");
    await s.flush();
    expect(texts(s)).toEqual(["first", "second"]);
    s.spawn("t1");
    s.child("t1");
    await s.flush();
    expect(s.interrupted()).toContain("child-turn");
    await s.settleChild();
    expect(s.of("thread/delete").map((c) => c.params.threadId)).toEqual(mode === "default" ? [CHILD] : []);
  });

  it("a subagent of the running turn is not taken for one of the stopped turn", async () => {
    const s = open();
    await begin(s, "t1");
    void s.session.interrupt();
    s.notify("turn/completed", "t1", "interrupted");
    await begin(s, "t2", "second");
    s.child("t2");
    await s.flush();
    expect(s.interrupted()).toEqual(["t1"]);
  });

  it("the waiting message starts the next turn only when the card of a subagent is settled", async () => {
    const s = open();
    await begin(s, "t1");
    s.child("t1");
    s.childAsks();
    await s.session.setPermissionMode("acceptEdits");
    s.session.prompt("second");
    s.notify("turn/completed", "t1", "completed");
    await vi.advanceTimersByTimeAsync(4_000);
    expect(texts(s)).toEqual(["first"]);
    expect(s.session.takesQueued()).toBe(false);
    expect(() => s.session.prompt("third")).toThrow("Answer the open request first");
    s.session.interruptPending();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(texts(s)).toEqual(["first", "second"]);
    expect(s.session.currentState()).toBe("running");
  });

  /** The turn "old" was stopped, Codex did not confirm it, and it still runs. */
  async function unconfirmed() {
    const s = open();
    await begin(s, "old");
    void s.session.interrupt();
    await vi.advanceTimersByTimeAsync(10_000);
    return { ...s, last: () => s.interrupted().slice(1), prompt: s.of("turn/start")[0]!.params.clientUserMessageId as string };
  }

  it("/compact does not start in it: it is stopped again; once it ended, /compact runs", async () => {
    const s = await unconfirmed();
    s.session.prompt("/compact");
    await s.flush();
    expect(s.last()).toEqual(["old"]);
    s.of("turn/interrupt")[1]!.resolve({});
    await s.flush();
    expect(s.of("thread/compact/start")).toEqual([]);
    expect(s.notices().at(-1)).toBe(AGAIN);
    expect(s.session.currentState()).toBe("idle");
    s.notify("turn/completed", "old", "interrupted");
    s.session.prompt("/compact");
    await s.flush();
    expect(s.of("thread/compact/start")).toHaveLength(1);
    s.notify("turn/started", "compact");
    s.notify("turn/completed", "compact", "completed");
    expect(s.last()).toEqual(["old"]);
    expect(s.session.currentState()).toBe("idle");
  });

  it("a rewind does not cut under it: it is stopped again; once Codex runs no turn, the rewind runs", async () => {
    const s = await unconfirmed();
    const rewind = () => s.session.rewind(s.prompt, "conversation").then(() => "ok", (e: Error) => e.message);
    const first = rewind();
    await s.flush();
    expect(s.last()).toEqual(["old"]);
    s.of("turn/interrupt")[1]!.resolve({});
    expect(await first).toBe(AGAIN);
    expect(s.of("thread/revert")).toEqual([]);
    const second = rewind();
    await s.flush();
    s.of("turn/interrupt")[2]!.reject(new Error("Codex refused the request: no active turn to interrupt"));
    await s.flush();
    s.of("thread/turns/list")[0]!.resolve({ data: [{ id: "old", items: [{ type: "userMessage", id: "u", clientId: s.prompt }] }] });
    await s.flush();
    s.of("thread/revert")[0]!.resolve({});
    expect(await second).toBe("ok");
  });

  it("a subagent of a cut turn that is reported after the rewind is interrupted", async () => {
    const s = open();
    await begin(s, "t1");
    s.notify("turn/completed", "t1", "completed");
    await begin(s, "t2", "second");
    s.notify("turn/completed", "t2", "completed");
    const ids = s.of("turn/start").map((c) => c.params.clientUserMessageId);
    const cut = s.session.rewind(ids[0], "conversation");
    await s.flush();
    s.of("thread/turns/list")[0]!.resolve({ data: ["t1", "t2"].map((id, i) => ({ id, items: [{ type: "userMessage", id: `u${i}`, clientId: ids[i] }] })) });
    await s.flush();
    s.of("thread/revert")[0]!.resolve({});
    await cut;
    await begin(s, "t3", "third");
    s.child("t2");
    await s.flush();
    expect(s.interrupted()).toEqual(["child-turn"]);
  });

  it("a message sent during /compact waits for the next turn; a Stop drops it with a notice, as in every turn", async () => {
    const s = open();
    await begin(s, "t1");
    s.notify("turn/completed", "t1", "completed");
    const compact = async (id: string, text: string) => {
      s.session.prompt("/compact");
      await s.flush();
      s.notify("turn/started", id);
      s.session.prompt(text);
      await s.flush();
    };
    await compact("c1", "goes next");
    expect(s.of("turn/start")).toHaveLength(1);
    s.notify("turn/completed", "c1", "completed");
    await s.flush();
    s.notify("turn/started", "t2");
    s.notify("turn/completed", "t2", "completed");
    expect(s.notices()).toEqual([]);
    await compact("c2", "delete everything");
    void s.session.interrupt();
    await s.flush();
    s.notify("turn/completed", "c2", "interrupted");
    await s.flush();
    expect(texts(s)).toEqual(["first", "goes next"]);
    expect(s.of("turn/steer")).toEqual([]);
    expect(s.notices()).toEqual(['Codex did not read "delete everything" before the turn ended. Send it again.']);
    // A queued Peer message of another worker starts no turn either.
    await compact("c3", "[claude-ui peer message] from=A name=a\nwake up");
    void s.session.interrupt();
    await s.flush();
    s.notify("turn/completed", "c3", "interrupted");
    await s.flush();
    expect(texts(s)).toEqual(["first", "goes next"]);
  });

  it("a worker notice waits for the end of /compact, starts no turn after a Stop of it, and is refused during a rewind", async () => {
    const notice = `${ORCHESTRATION_NOTICE} Worker w1: turn end.`;
    const s = await two();
    const compact = async (id: string) => {
      s.session.prompt("/compact");
      await s.flush();
      s.notify("turn/started", id);
      s.session.prompt(notice);
      await s.flush();
    };
    await compact("c1");
    expect(texts(s)).toEqual(["first", "second"]);
    s.notify("turn/completed", "c1", "completed");
    await s.flush();
    expect(texts(s)).toEqual(["first", "second", notice]);
    s.notify("turn/started", "t3");
    s.notify("turn/completed", "t3", "completed");
    await compact("c2");
    // What waits for a stricter mode runs after a Stop, a notice does not.
    await s.session.setPermissionMode("default");
    void s.session.interrupt();
    s.notify("turn/completed", "c2", "interrupted");
    await s.flush();
    expect(texts(s)).toEqual(["first", "second", notice]);
    const cut = s.rewind(1);
    const shown = s.parts.length;
    expect(() => s.session.prompt(notice)).toThrow("Rewinding");
    await s.read();
    s.of("thread/revert")[0]!.resolve({});
    expect(await cut).toBe("ok");
    expect(s.parts.slice(shown).filter((p) => p.type === "user_text")).toEqual([]);
    expect(texts(s)).toEqual(["first", "second", notice]);
  });

  it.each([false, true])("a /compact that Codex starts after it was given up is interrupted (Stop pressed: %s)", async (stop) => {
    const s = open();
    await begin(s, "t1");
    s.notify("turn/completed", "t1", "completed");
    s.session.prompt("/compact");
    await s.flush();
    if (stop) {
      void s.session.interrupt();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    s.of("thread/compact/start")[0]!.reject(TIMEOUT);
    await s.flush();
    expect(s.session.currentState()).toBe("idle");
    s.notify("turn/started", "late");
    expect(s.interrupted()).toEqual(["late"]);
  });

  it("/compact that took the late turn of the prompt before for its own stops that turn and says so", async () => {
    const s = open();
    await begin(s, "t1");
    s.notify("turn/completed", "t1", "completed");
    s.session.prompt("a");
    await s.flush();
    s.of("turn/start")[1]!.reject(TIMEOUT);
    await s.flush();
    s.session.prompt("/compact");
    await s.flush();
    s.notify("turn/started", "late");
    s.raw("item/started", { turnId: "late", item: { type: "userMessage", id: "u", clientId: s.of("turn/start")[1]!.params.clientUserMessageId, content: [] } });
    expect(s.interrupted()).toEqual(["late"]);
    expect(s.notices().at(-1)).toBe(AGAIN);
    s.notify("turn/completed", "late", "interrupted");
    expect(s.session.currentState()).toBe("idle");
  });

  it("/compact is refused while a card of a subagent is open", async () => {
    const s = open();
    await begin(s, "t1");
    s.child("t1");
    s.childAsks();
    s.notify("turn/completed", "t1", "completed");
    s.session.prompt("/compact");
    await vi.advanceTimersByTimeAsync(4_000);
    expect(s.notices()).toEqual(["Stop the turn first"]);
    expect(s.of("thread/compact/start")).toEqual([]);
  });

  const CHANGED = "The turns of this session changed; it shows them now. Check them, then rewind again.";
  /** Two turns that ended, and what Codex has stored: `stored` answers each `thread/turns/list`. */
  async function two() {
    const s = open();
    await begin(s, "t1");
    s.notify("turn/completed", "t1", "completed");
    await begin(s, "t2", "second");
    s.notify("turn/completed", "t2", "completed");
    const ids = s.of("turn/start").map((c) => c.params.clientUserMessageId as string);
    const stored: any[] = ["t1", "t2"].map((id, i) => ({ id, status: "completed", items: [{ type: "userMessage", id: `u${i}`, clientId: ids[i] }] }));
    let answered = 0;
    /** Answers the reads that wait; `error`: as failed. */
    const read = async (error?: Error) => {
      await s.flush();
      for (const c of s.of("thread/turns/list").slice(answered)) (answered++, error ? c.reject(error) : c.resolve({ data: structuredClone(stored) }));
      await s.flush();
    };
    const settled = (p: Promise<unknown>) => p.then(() => "ok", (e: Error) => e.message);
    const rewind = (n: number, lastTurn?: string) => settled(s.session.rewind(ids[n]!, "conversation", lastTurn));
    const preview = (n: number) => settled(s.session.previewRewind(ids[n]!));
    /** The texts on screen. */
    const shown = () => {
      let out: any[] = [];
      for (const p of s.parts) {
        if (p.type === "rewind") out = out.slice(0, out.findIndex((x) => x.id === p.userMessageId));
        else if (p.type === "user_text" || p.type === "assistant_text") out.push(p);
      }
      return out.map((p) => p.text);
    };
    const other = { id: "x1", status: "completed", items: [{ type: "userMessage", id: "xu", content: [{ type: "text", text: "from the CLI" }] }, { type: "agentMessage", id: "xa", text: "answer of the CLI" }] };
    return { ...s, ids, stored, other, read, rewind, preview, shown };
  }

  it("a turn of another Codex is shown before a rewind can cut it: at the preview and at the cut", async () => {
    const s = await two();
    const first = s.preview(1);
    await s.read();
    expect(await first).toBe("ok");
    s.stored.push(s.other);
    const refused = s.rewind(1);
    await s.read();
    expect(await refused).toBe(CHANGED);
    expect(s.of("thread/revert")).toEqual([]);
    expect(s.shown()).toEqual(["first", "second", "from the CLI", "answer of the CLI"]);
    s.stored.push({ ...s.other, id: "x2", items: [{ type: "agentMessage", id: "xb", text: "more" }] });
    const again = s.preview(1);
    await s.read();
    expect(await again).toBe(CHANGED);
    // Shown once, now they can be cut.
    const last = s.rewind(1);
    await s.read();
    s.of("thread/revert")[0]!.resolve({});
    expect(await last).toBe("ok");
    expect(s.shown()).toEqual(["first"]);
  });

  it("a turn made here after the preview is not cut without a new confirm", async () => {
    const s = await two();
    const first = s.session.previewRewind(s.ids[0]!);
    await s.read();
    const { lastTurn } = await first;
    expect(lastTurn).toBe("t2");
    await begin(s, "t3", "third");
    s.notify("turn/completed", "t3", "completed");
    s.stored.push({ id: "t3", status: "completed", items: [{ type: "userMessage", id: "u3", clientId: s.of("turn/start")[2]!.params.clientUserMessageId }] });
    // Another tab asks and gets the new turn: that is no confirm of this one.
    const second = s.preview(0);
    await s.read();
    expect(await second).toBe("ok");
    const cut = s.rewind(0, lastTurn);
    await s.read();
    expect(await cut).toBe(CHANGED);
    expect(s.of("thread/revert")).toEqual([]);
    const again = s.rewind(0, "t3");
    await s.read();
    s.of("thread/revert")[0]!.resolve({});
    expect(await again).toBe("ok");
  });

  it("a preview during a turn shows nothing of it and refuses nothing", async () => {
    const s = await two();
    await begin(s, "t3", "third");
    const item = { type: "agentMessage", id: "a3", text: "half" };
    s.stored.push({ id: "t3", status: "interrupted", completedAt: null, items: [{ type: "userMessage", id: "u3", clientId: s.of("turn/start")[2]!.params.clientUserMessageId }, item] });
    const n = s.parts.length;
    const seen = s.preview(1);
    await s.read();
    expect(await seen).toBe("ok");
    expect(s.parts).toHaveLength(n);
  });

  it("a cut that Codex does late keeps the prompts sent meanwhile that Codex has not stored yet", async () => {
    const s = await two();
    const lost = s.rewind(1);
    await s.read();
    s.of("thread/revert")[0]!.reject(TIMEOUT);
    await s.read();
    expect(await lost).toBe(TIMEOUT.message);
    await begin(s, "t3", "third");
    await s.session.setPermissionMode("default");
    s.session.prompt("waits for the stricter mode");
    s.stored.pop();
    s.raw("thread/reverted", {});
    await s.read();
    s.raw("item/completed", { turnId: "t3", item: { type: "agentMessage", id: "a3", text: "answer 3" } });
    expect(s.shown()).toEqual(["first", "third", "waits for the stricter mode", "answer 3"]);
  });

  it("a cut that Codex does late, during a /compact, keeps the message that waits for its end", async () => {
    const s = await two();
    const lost = s.rewind(1);
    await s.read();
    s.of("thread/revert")[0]!.reject(TIMEOUT);
    await s.read();
    expect(await lost).toBe(TIMEOUT.message);
    s.session.prompt("/compact");
    await s.read();
    expect(s.of("thread/compact/start")).toHaveLength(1);
    s.session.prompt("waits for the compact");
    s.stored.pop();
    s.raw("thread/reverted", {});
    await s.read();
    expect(s.shown()).toEqual(["first", "waits for the compact"]);
  });

  it("a turn that another Codex was killed in can be cut, once it is shown", async () => {
    const s = await two();
    s.stored.push({ ...s.other, status: "interrupted", completedAt: null });
    const first = s.rewind(1);
    await s.read();
    expect(await first).toBe(CHANGED);
    const second = s.preview(1);
    await s.read();
    expect(await second).toBe("ok");
  });

  it("a turn that Codex started late here, and that was stopped, counts as shown", async () => {
    const s = await two();
    s.notify("turn/started", "late");
    s.notify("turn/completed", "late", "interrupted");
    s.stored.push({ id: "late", status: "interrupted", completedAt: 1, items: [] });
    const cut = s.rewind(1);
    await s.read();
    s.of("thread/revert")[0]!.resolve({});
    expect(await cut).toBe("ok");
  });

  it("a cut whose answer is lost is read again: shown when Codex did it, an error when not", async () => {
    const s = await two();
    const undone = s.rewind(1);
    await s.read();
    s.of("thread/revert")[0]!.reject(TIMEOUT);
    await s.read();
    expect(await undone).toBe(TIMEOUT.message);
    expect(s.shown()).toEqual(["first", "second"]);
    const done = s.rewind(1);
    await s.read();
    s.stored.pop();
    s.raw("thread/reverted", {});
    await s.read();
    s.of("thread/revert")[1]!.reject(TIMEOUT);
    await s.read();
    expect(await done).toBe("ok");
    expect(s.shown()).toEqual(["first"]);
  });

  it.each(["thread/reverted", "the next prompt", "the next rewind"])("a cut that nothing could tell is shown with %s", async (how) => {
    const s = await two();
    const lost = s.rewind(1);
    await s.read();
    s.of("thread/revert")[0]!.reject(TIMEOUT);
    await s.read(TIMEOUT);
    expect(await lost).toBe(TIMEOUT.message);
    s.stored.pop();
    if (how === "thread/reverted") s.raw("thread/reverted", {});
    const next = how === "the next prompt" ? s.session.sync() : how === "the next rewind" ? s.rewind(1) : undefined;
    await s.read();
    if (how === "the next rewind") expect(await next).toBe("Codex did the last rewind after all; the session shows it now.");
    expect(s.shown()).toEqual(["first"]);
  });

  it("a cut that Codex does late keeps the turn that was made meanwhile", async () => {
    const s = await two();
    const lost = s.rewind(1);
    await s.read();
    s.of("thread/revert")[0]!.reject(TIMEOUT);
    await s.read();
    expect(await lost).toBe(TIMEOUT.message);
    await begin(s, "t3", "third");
    s.notify("turn/completed", "t3", "completed");
    s.stored.splice(1, 1, { id: "t3", status: "completed", items: [{ type: "userMessage", id: "u3", clientId: s.of("turn/start")[2]!.params.clientUserMessageId }] });
    s.raw("thread/reverted", {});
    await s.read();
    expect(s.shown()).toEqual(["first", "third"]);
    // A coordinator is not told the end of a turn twice.
    expect(s.parts.slice(s.parts.findIndex((p) => p.type === "rewind")).filter((p) => p.type === "turn_result")).toEqual([]);
  });

  it("a subagent of a cut turn that is reported while Codex cuts is interrupted; not after a refused cut", async () => {
    const s = await two();
    const refused = s.rewind(1);
    await s.read();
    s.of("thread/revert")[0]!.reject(new Error("Codex refused the request: disk full"));
    expect(await refused).toContain("disk full");
    s.child("t2");
    expect(s.interrupted()).toEqual([]);
    s.raw("turn/completed", { turn: { id: "child-turn", status: "completed" } }, CHILD);
    const cut = s.rewind(1);
    await s.read();
    s.child("t2");
    await s.flush();
    expect(s.interrupted()).toEqual(["child-turn"]);
    s.of("thread/revert")[1]!.resolve({});
    expect(await cut).toBe("ok");
  });

  it("a rewind of a session that another Codex has open says so", async () => {
    const s = await two();
    s.raw("thread/closed", {});
    const cut = s.rewind(1);
    await s.flush();
    s.of("thread/resume")[0]!.reject(new Error("Codex refused the request: thread x already has an active writer"));
    expect(await cut).toBe("This session is open in another Codex. Close it there and try again.");
  });

  it.each([true, false])("after a Stop a waiting notice of a worker starts no turn, a waiting message of the user does (turn ended before the Stop: %s)", { tags: ["regression"] }, async (ended) => {
    for (const user of [false, true]) {
      const s = open();
      await begin(s, "t1");
      s.child("t1");
      s.childAsks();
      await s.session.setPermissionMode("acceptEdits");
      s.session.prompt(`${ORCHESTRATION_NOTICE} Worker w1: turn end.`);
      if (user) s.session.prompt("mine");
      if (ended) s.notify("turn/completed", "t1", "completed");
      await s.flush();
      void s.session.interrupt();
      await s.flush();
      if (!ended) s.notify("turn/completed", "t1", "interrupted");
      await vi.advanceTimersByTimeAsync(4_000);
      expect(texts(s)).toEqual(user ? ["first", "mine"] : ["first"]);
      expect(s.session.currentState()).toBe(user ? "running" : "idle");
    }
  });

  it("lets go of its thread only when nothing runs and nothing waits; the next prompt waits for that and resumes it", { tags: ["contract"] }, async () => {
    const s = open();
    const refuses = (error: string | RegExp) => {
      expect(s.session.releaseQuery()).toBe(false);
      expect(() => s.session.restartQuery()).toThrow(error);
      expect(s.session.live()).toBe(true);
    };
    // A thread without a turn is not stored: Codex would lose it.
    expect(s.session.live()).toBe(false);
    s.session.restartQuery();
    expect(s.session.releaseQuery()).toBe(false);
    await begin(s, "t1");
    refuses("session is running");
    // Not while the end of the turn is told: a message that waits starts the next turn right after it.
    const during: boolean[] = [];
    const off = s.session.subscribe(s.session.seq(), (e) => void (e.part.type === "session_state" && during.push(s.session.releaseQuery())));
    s.notify("turn/completed", "t1", "completed");
    off();
    expect(during).toEqual([false]);
    // The card of a subagent whose turn Codex did not name.
    s.childAsks();
    refuses("session is busy");
    s.session.interruptPending();
    s.child("t1");
    refuses("Background work");
    s.raw("turn/completed", { turn: { id: "child-turn", status: "completed" } }, CHILD);
    expect(s.session.releaseQuery()).toBe(true);
    expect(s.session.live()).toBe(false);
    expect(s.session.releaseQuery()).toBe(false);
    expect(s.of("thread/unsubscribe").map((c) => c.params)).toEqual([{ threadId: T }]);
    // The turn counts from its prompt on, also while Codex must start first.
    s.server.up = false;
    s.session.prompt("again");
    expect(s.session.live()).toBe(true);
    s.server.up = true;
    await s.flush();
    expect(s.of("thread/resume")).toEqual([]);
    s.of("thread/unsubscribe")[0]!.reject(new Error("gone"));
    await s.flush();
    expect(s.of("thread/resume")).toHaveLength(1);
    s.of("thread/resume")[0]!.resolve({});
    await s.flush();
    expect(texts(s)).toEqual(["first", "again"]);
    expect(s.session.live()).toBe(true);
  });

  it("keeps its thread and counts as live during a rewind, also while the thread is loaded for it", { tags: ["contract"] }, async () => {
    const s = await two();
    expect(s.session.releaseQuery()).toBe(true);
    s.of("thread/unsubscribe")[0]!.resolve({});
    const refuses = () => {
      expect(s.session.live()).toBe(true);
      expect(s.session.releaseQuery()).toBe(false);
      expect(() => s.session.restartQuery()).toThrow("session is busy");
    };
    const cut = s.rewind(1);
    refuses();
    await s.flush();
    s.of("thread/resume")[0]!.resolve({});
    await s.flush();
    refuses();
    await s.read();
    expect(s.of("thread/revert")).toHaveLength(1);
    refuses();
    s.of("thread/revert")[0]!.resolve({});
    expect(await cut).toBe("ok");
    expect(s.session.live()).toBe(true);
    expect(s.session.releaseQuery()).toBe(true);
    // The thread cannot be loaded: nothing is held.
    const failed = s.rewind(0);
    refuses();
    s.of("thread/unsubscribe")[1]!.resolve({});
    await s.flush();
    s.liveChanges.length = 0;
    s.of("thread/resume")[1]!.reject(new Error("disk full"));
    expect(await failed).toBe("disk full");
    expect(s.session.live()).toBe(false);
    expect(s.liveChanges).toEqual([false]);
  });

  it("a session closed while a rewind loads its thread cuts nothing and lets go of the thread", { tags: ["contract"] }, async () => {
    const s = await two();
    s.session.releaseQuery();
    s.of("thread/unsubscribe")[0]!.resolve({});
    const cut = s.rewind(1);
    await s.flush();
    await s.session.close();
    s.of("thread/resume")[0]!.resolve({});
    expect(await cut).toBe("The session was closed");
    expect(s.of("thread/revert")).toEqual([]);
    expect(s.of("thread/unsubscribe")).toHaveLength(2);
    expect(s.session.live()).toBe(false);
  });

  it("keeps its thread while Codex can still do a cut without an answer, for one minute at most", { tags: ["contract"] }, async () => {
    const lose = async (s: Awaited<ReturnType<typeof two>>) => {
      const lost = s.rewind(1);
      await s.read();
      s.of("thread/revert")[0]!.reject(TIMEOUT);
      await s.read();
      expect(await lost).toBe(TIMEOUT.message);
      expect(s.session.live()).toBe(true);
      expect(s.session.releaseQuery()).toBe(false);
      expect(() => s.session.restartQuery()).toThrow("session is busy");
    };
    const done = await two();
    await lose(done);
    done.stored.pop();
    done.raw("thread/reverted", {});
    await done.read();
    expect(done.shown()).toEqual(["first"]);
    expect(done.session.releaseQuery()).toBe(true);
    // Codex says nothing: the thread goes after a minute; the next prompt still finds the cut.
    const silent = await two();
    await lose(silent);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(silent.session.releaseQuery()).toBe(true);
    silent.stored.pop();
    void silent.session.sync();
    await silent.read();
    expect(silent.shown()).toEqual(["first"]);
  });

  it("keeps its thread and counts as live during a /compact, also while the thread is loaded for it", { tags: ["contract"] }, async () => {
    const s = await two();
    s.session.releaseQuery();
    s.of("thread/unsubscribe")[0]!.resolve({});
    const refuses = () => {
      expect(s.session.live()).toBe(true);
      expect(s.session.releaseQuery()).toBe(false);
      expect(() => s.session.restartQuery()).toThrow("session is running");
    };
    s.session.prompt("/compact");
    refuses();
    await s.flush();
    s.of("thread/resume")[0]!.resolve({});
    await s.flush();
    refuses();
    s.of("thread/compact/start")[0]!.resolve({});
    s.notify("turn/started", "compact");
    await s.flush();
    refuses();
    s.notify("turn/completed", "compact", "completed");
    expect(s.session.live()).toBe(true);
    expect(s.session.releaseQuery()).toBe(true);
  });

  describe("a turn that Codex starts for the end of a background subagent", { tags: ["user-visible"] }, () => {
    const REFUSED = "Codex started a turn for the result of a subagent, with a wider permission mode than this session has now. It was stopped. The model gets the result during your next prompt, or only with the one after it.";
    /** Turn t1 ended, its subagent runs. Without a mode: the one of the stub, bypass. */
    async function later(mode?: "default" | "plan") {
      const s = open();
      if (mode) await s.session.setPermissionMode(mode);
      await begin(s, "t1");
      s.raw("item/completed", { turnId: "t1", item: { type: "subAgentActivity", id: "spawn", kind: "started", agentThreadId: CHILD, agentPath: "/root/reader" } });
      s.child("t1");
      s.notify("turn/completed", "t1", "completed");
      const mail = () => s.raw("item/started", { turnId: "t1", item: { type: "subAgentActivity", id: "done", kind: "completed", agentThreadId: CHILD } });
      /** The subagent ends; `id`: Codex starts this turn for it. */
      const ends = (id?: string) => {
        s.raw("turn/completed", { turn: { id: "child-turn", status: "completed" } }, CHILD);
        mail();
        if (id) s.report(id);
      };
      /** Codex takes the mode it was told: `RULES_MS` after its answer it is asked again. */
      const taken = async () => {
        s.of("thread/settings/update").at(-1)!.resolve({});
        // The second request proves the more the later it is asked: a turn of the old mode can be told some ms after the first answer.
        const asked = s.of("thread/settings/update").length;
        await vi.advanceTimersByTimeAsync(499);
        expect(s.of("thread/settings/update")).toHaveLength(asked);
        await vi.advanceTimersByTimeAsync(1);
        s.of("thread/settings/update").at(-1)!.resolve({});
        await s.flush();
      };
      const states = () => s.parts.filter((p) => p.type === "session_state").map((p) => (p.working ? "working" : p.state));
      const results = () => s.parts.filter((p) => p.type === "turn_result" || p.type === "turn_interrupted").map((p) => p.id);
      const say = (turnId: string, text: string) => s.raw("item/completed", { turnId, item: { type: "agentMessage", id: text, text } });
      const updates = () => s.of("thread/settings/update").map((c) => c.params.approvalPolicy);
      return { ...s, mail, ends, taken, states, results, say, updates };
    }

    it("is a turn of the session: it shows its state, answer and end, takes a message and has Stop; the session never looks idle before it", async () => {
      const s = await later();
      expect(s.states().at(-1)).toBe("working");
      s.ends("r1");
      expect(s.states().slice(-2)).toEqual(["working", "running"]);
      s.say("r1", "It ended.");
      s.session.prompt("and now?");
      expect(s.of("turn/steer")[0]!.params).toMatchObject({ expectedTurnId: "r1" });
      s.of("turn/steer")[0]!.resolve({});
      s.raw("item/completed", { turnId: "r1", item: { type: "userMessage", id: "u", clientId: s.of("turn/steer")[0]!.params.clientUserMessageId } });
      s.notify("turn/completed", "r1", "completed");
      expect(s.results()).toEqual(["turn:t1", "turn:r1"]);
      expect(s.states().at(-1)).toBe("idle");
      expect([s.interrupted(), s.notices()]).toEqual([[], []]);

      s.report("r2");
      void s.session.interrupt();
      expect(s.interrupted()).toEqual(["r2"]);
      s.notify("turn/completed", "r2", "interrupted");
      expect(s.results().at(-1)).toBe("interrupted:r2");
      // What comes after the Stop does not run, and says nothing.
      s.report("r3");
      expect(s.interrupted()).toEqual(["r2", "r3"]);
      expect([s.session.currentState(), s.notices()]).toEqual(["idle", []]);
      // Nor a subagent of the stopped turn that Codex tells about only during the next one: it names the first turn as its root.
      await begin(s, "t2", "go on");
      s.raw("turn/started", { turn: { id: "late", rootTurnId: "t1" } }, "00000000-0000-7000-8000-0000000000c3");
      expect(s.interrupted()).toEqual(["r2", "r3", "late"]);
    });

    it("no such turn comes: the session is idle one second after the subagent ended; at once in Plan mode and after a Stop", async () => {
      for (const how of ["none", "plan", "stop"]) {
        const s = await later(how === "plan" ? "plan" : undefined);
        s.ends();
        if (how === "stop") void s.session.interrupt();
        await s.flush();
        expect([how, s.states().at(-1), s.session.releaseQuery()]).toEqual([how, how === "none" ? "working" : "idle", how !== "none"]);
        if (how !== "none") continue;
        await vi.advanceTimersByTimeAsync(1_000);
        expect(s.states().at(-1)).toBe("idle");
        expect(s.session.releaseQuery()).toBe(true);
      }
    });

    it("a subagent that ends during a turn keeps the session at work after it only when the model did not read that", async () => {
      const usage = { turnId: "t2", tokenUsage: { last: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, totalTokens: 2 } } };
      for (const [read, first] of [[true, "end"], [true, "mail"], [false, "end"]] as const) {
        const s = await later();
        await begin(s, "t2", "second");
        s.raw("item/started", { turnId: "t2", item: { type: "reasoning", id: "think" } });
        // Codex tells both in either order.
        if (first === "end") s.ends();
        else s.mail(), s.raw("turn/completed", { turn: { id: "child-turn", status: "completed" } }, CHILD);
        s.raw("item/started", { turnId: "t2", item: { type: "agentMessage", id: "m", text: "" } });
        s.raw("thread/tokenUsage/updated", usage);
        // The next request to the model has it.
        if (read) s.raw("item/started", { turnId: "t2", item: { type: "agentMessage", id: "m2", text: "" } });
        s.notify("turn/completed", "t2", "completed");
        expect([read, s.states().at(-1)]).toEqual([read, read ? "idle" : "working"]);
      }
    });

    it("runs in the session's mode, also after a change while the subagent ran", async () => {
      const s = await later("default");
      await s.session.setPermissionMode("bypassPermissions");
      await s.flush();
      expect(s.of("thread/settings/update")[0]!.params).toMatchObject({ threadId: T, approvalPolicy: "on-request", sandboxPolicy: { type: "dangerFullAccess" }, model: "m", collaborationMode: { mode: "default" } });
      s.of("thread/settings/update")[0]!.resolve({});
      await s.flush();
      await s.session.setModel("default");
      await s.flush();
      expect(s.updates()).toHaveLength(1);
      s.ends("r1");
      s.session.prompt("joins");
      expect(s.of("turn/steer")).toHaveLength(1);
      expect(s.interrupted()).toEqual([]);
    });

    it("never runs in a wider mode: it is stopped while Codex has not taken the stricter one, also shortly after its answer", async () => {
      for (const answer of ["none", "refused", "taken", "not confirmed", "confirmed"]) {
        const s = await later();
        const changed = s.session.setPermissionMode("default");
        await s.settleChild();
        const update = s.of("thread/settings/update")[0]!;
        if (answer === "refused") update.reject(new Error("no"));
        else if (answer === "confirmed") await s.taken();
        else if (answer !== "none") update.resolve({});
        await vi.advanceTimersByTimeAsync(answer === "not confirmed" ? 5_000 : 400);
        await changed;
        const before = s.interrupted().length;
        s.report("r1");
        const runs = answer === "confirmed";
        expect([answer, s.interrupted().slice(before), s.session.currentState()]).toEqual([answer, runs ? [] : ["r1"], runs ? "running" : "idle"]);
        expect(s.notices().includes(REFUSED)).toBe(!runs);
      }
      // An answer that a newer turn made old: Codex has the rules of that turn.
      let s = await later();
      void s.session.setPermissionMode("default");
      await s.settleChild();
      s.of("thread/settings/update")[0]!.resolve({});
      await s.flush();
      void s.session.setPermissionMode("bypassPermissions");
      await begin(s, "t2", "second");
      await vi.advanceTimersByTimeAsync(500);
      void s.session.setPermissionMode("default");
      s.notify("turn/completed", "t2", "completed");
      await vi.advanceTimersByTimeAsync(0);
      s.report("r1", "t2");
      expect(s.interrupted().at(-1)).toBe("r1");
      // Codex let the thread go: its rules are not known.
      s = await later();
      s.raw("thread/closed", {});
      s.report("r1");
      expect([s.interrupted(), s.session.currentState()]).toEqual([["r1"], "idle"]);
      // The notice claims no wider mode.
      expect(s.notices().at(-1)).toMatch(/its permission mode is not known/);
    });

    it("a prompt that is sent when it starts is answered: in that turn, or in the next one", async () => {
      // Not sent yet: it joins.
      let s = await later();
      s.session.prompt("second");
      s.ends("r1");
      await s.flush();
      expect(texts(s)).toEqual(["first"]);
      expect(s.of("turn/steer").map((c) => c.params.input[0].text)).toEqual(["second"]);

      for (const joined of [true, false]) {
        s = await later();
        s.session.prompt("second");
        await s.flush();
        s.ends("r1");
        s.say("r1", "report");
        s.raw("thread/tokenUsage/updated", { turnId: "r1", tokenUsage: { last: { inputTokens: 100, cachedInputTokens: 0, outputTokens: 50, totalTokens: 150 } } });
        if (!joined) {
          s.notify("turn/completed", "r1", "completed");
          expect(s.session.currentState()).toBe("running");
          s.notify("turn/started", "t2");
        }
        s.of("turn/start")[1]!.resolve({ turn: { id: joined ? "r1" : "t2" } });
        await s.flush();
        s.notify("turn/completed", joined ? "r1" : "t2", "completed");
        // Each turn has its own end, with its own tokens.
        expect(s.parts.filter((p) => p.type === "turn_result").map((p) => [p.id, p.usage.inputTokens])).toEqual([["turn:t1", 0], ["turn:r1", 100], ...(joined ? [] : [["turn:t2", 0]])]);
        expect([s.session.currentState(), s.interrupted(), s.notices()]).toEqual(["idle", [], []]);
      }
      // The answer to the request comes last.
      s = await later();
      s.session.prompt("second");
      await s.flush();
      s.ends("r1");
      s.notify("turn/completed", "r1", "completed");
      s.of("turn/start")[1]!.resolve({ turn: { id: "r1" } });
      await s.flush();
      expect(s.results()).toEqual(["turn:t1", "turn:r1"]);
    });

    it("a prompt that Codex refuses in that moment leaves the turn running, and Stop ends it", async () => {
      const s = await later();
      s.session.prompt("second");
      await s.flush();
      s.ends("r1");
      s.of("turn/start")[1]!.reject(new Error("no"));
      await s.flush();
      expect([s.session.currentState(), s.notices()]).toEqual(["running", ["no"]]);
      void s.session.interrupt();
      expect(s.interrupted()).toEqual(["r1"]);
      s.notify("turn/completed", "r1", "interrupted");
      expect([s.results().at(-1), s.session.currentState()]).toEqual(["interrupted:r1", "idle"]);
    });

    it("a ! command that is sent when it starts runs in it: the session ends with it, and Stop stops it", async () => {
      for (const stop of [false, true]) {
        const s = await later();
        s.session.bash("ls");
        await s.flush();
        s.ends("r1");
        s.of("thread/shellCommand")[0]!.resolve({});
        s.raw("item/started", { turnId: "r1", item: { type: "commandExecution", id: "cmd", command: "ls", source: "userShell" } });
        await s.flush();
        expect(s.session.currentState()).toBe("running");
        if (stop) void s.session.interrupt();
        expect(s.interrupted()).toEqual(stop ? ["r1"] : []);
        s.notify("turn/completed", "r1", stop ? "interrupted" : "completed");
        expect([s.results().at(-1), s.session.currentState(), s.notices()]).toEqual([stop ? "interrupted:r1" : "turn:r1", "idle", []]);
      }
      // That turn ended first: the command runs in a turn of its own.
      const s = await later();
      s.session.bash("ls");
      await s.flush();
      s.ends("r1");
      s.notify("turn/completed", "r1", "completed");
      expect([s.results().at(-1), s.session.currentState()]).toEqual(["turn:r1", "running"]);
      s.notify("turn/started", "cmd");
      s.notify("turn/completed", "cmd", "completed");
      expect([s.session.currentState(), s.interrupted()]).toEqual(["idle", []]);
    });

    it("a ! command that joined one which was stopped at its start, or was over by then, ends with it", { tags: ["regression"] }, async () => {
      const shell = (s: Stub, method: string, turnId = "r1") => s.raw(method, { turnId, item: { type: "commandExecution", id: "cmd", command: "ls", source: "userShell", ...(method === "item/completed" && { status: "completed", exitCode: 0 }) } });
      for (const how of ["mode", "stop"]) {
        const s = await later();
        if (how === "mode") {
          void s.session.setPermissionMode("default");
          await s.settleChild();
        }
        s.session.bash("ls");
        await s.flush();
        if (how === "stop") void s.session.interrupt();
        s.report("r1");
        s.of("thread/shellCommand")[0]!.resolve({});
        shell(s, "item/started");
        s.notify("turn/completed", "r1", "interrupted");
        expect([how, s.results(), s.session.currentState(), s.interrupted().at(-1)]).toEqual([how, ["turn:t1", "interrupted:r1"], "idle", "r1"]);
        const told = s.notices();
        expect(told.at(-1)).toBe(how === "mode" ? "Your command ran in that turn and ended with it. Check what it did before you run it again." : undefined);
        // No late word about a Stop that Codex did confirm.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(s.notices()).toEqual(told);
      }
      const s = await later();
      s.session.bash("ls");
      await s.flush();
      s.ends("r1");
      s.notify("turn/completed", "r1", "completed");
      expect(s.session.currentState()).toBe("running");
      shell(s, "item/started");
      expect(s.states().at(-1)).toBe("working");
      // The next command is sent before Codex tells the end of this one.
      s.session.bash("ls");
      await s.flush();
      shell(s, "item/completed");
      expect(s.states().at(-1)).toBe("running");
      s.notify("turn/started", "cmd");
      s.notify("turn/completed", "cmd", "completed");
      expect([s.states().at(-1), s.interrupted()]).toEqual(["idle", []]);
    });

    it.each(["over", "stopped at its start"])("a ! command that joined one which was %s ends, also when the next one already runs", { tags: ["regression"] }, async (how) => {
      const s = await later();
      const refused = how !== "over";
      if (refused) {
        void s.session.setPermissionMode("default");
        await s.settleChild();
      }
      s.session.bash("ls");
      await s.flush();
      s.report("r1");
      s.notify("turn/completed", "r1", refused ? "interrupted" : "completed");
      if (refused) void s.session.setPermissionMode("bypassPermissions");
      s.report("r2");
      s.raw("item/started", { turnId: "r1", item: { type: "commandExecution", id: "cmd", command: "ls", source: "userShell" } });
      expect(s.session.currentState()).toBe("running");
      s.notify("turn/completed", "r2", "completed");
      expect([s.session.currentState(), s.results().at(-1)]).toEqual(["idle", "turn:r2"]);
      expect(s.notices().filter((n) => n.startsWith("Your command ran in that turn"))).toHaveLength(refused ? 1 : 0);
    });

    it("a prompt that was answered in one which is over ends without a second end or a notice, also when the next one was stopped at its start", { tags: ["regression"] }, async () => {
      const s = await later();
      s.session.prompt("second");
      await s.flush();
      s.ends("r1");
      s.say("r1", "Answer of both.");
      s.notify("turn/completed", "r1", "completed");
      void s.session.setPermissionMode("default");
      s.report("r2");
      const told = s.notices();
      s.of("turn/start")[1]!.resolve({ turn: { id: "r1" } });
      await s.flush();
      s.notify("turn/completed", "r2", "interrupted");
      await vi.advanceTimersByTimeAsync(60_000);
      expect([s.session.currentState(), s.results(), s.notices()]).toEqual(["idle", ["turn:t1", "turn:r1"], told]);
    });

    it("two of them before Codex answers a prompt: each turn ends, whichever the prompt joined", { tags: ["regression"] }, async () => {
      for (const at of ["r1", "r2", "t2"]) {
        const s = await later();
        s.session.prompt("second");
        await s.flush();
        s.ends("r1");
        s.notify("turn/completed", "r1", "completed");
        s.report("r2");
        s.of("turn/start")[1]!.resolve({ turn: { id: at } });
        await s.flush();
        s.notify("turn/completed", "r2", "completed");
        if (at === "t2") s.notify("turn/started", "t2"), s.notify("turn/completed", "t2", "completed");
        expect([at, s.results(), s.session.currentState(), s.notices()]).toEqual([at, ["turn:t1", "turn:r1", "turn:r2", ...(at === "t2" ? ["turn:t2"] : [])], "idle", []]);
      }
    });

    it("a prompt that joined one which was stopped at its start is told so, also when the next one already runs", { tags: ["regression"] }, async () => {
      const s = await later();
      void s.session.setPermissionMode("default");
      await s.settleChild();
      s.session.prompt("second");
      await vi.advanceTimersByTimeAsync(3_000);
      s.report("r1");
      s.notify("turn/completed", "r1", "interrupted");
      // Codex took the narrower mode meanwhile.
      await s.taken();
      void s.session.setPermissionMode("bypassPermissions");
      s.report("r2");
      s.of("turn/start")[1]!.resolve({ turn: { id: "r1" } });
      await s.flush();
      s.notify("turn/completed", "r2", "completed");
      expect([s.session.currentState(), s.notices().at(-1)]).toEqual(["idle", "Your prompt joined that turn. Send it again."]);
    });

    it("a session that closes while a prompt waits for it interrupts the turn of the prompt too", { tags: ["regression"] }, async () => {
      const s = await later();
      s.session.prompt("second");
      await s.flush();
      s.ends("r1");
      void s.session.close();
      await s.flush();
      s.of("turn/start")[1]!.resolve({ turn: { id: "t2" } });
      await s.flush();
      expect(s.interrupted()).toEqual(["r1", "t2"]);
    });

    it("a session that closes while a prompt waits for it says nothing when the prompt joined it and Codex ended it already", { tags: ["regression"] }, async () => {
      const s = await later();
      s.session.prompt("second");
      await s.flush();
      s.ends("r1");
      void s.session.close();
      await s.flush();
      s.of("turn/start")[1]!.resolve({ turn: { id: "r1" } });
      await s.flush();
      s.of("turn/interrupt").at(-1)!.reject(new Error("Codex refused the request: no active turn to interrupt"));
      await s.flush();
      expect(s.notices()).toEqual([]);
    });

    it("during a rewind it is stopped, and the notice blames no permission mode", { tags: ["regression"] }, async () => {
      const s = await later();
      s.ends();
      await vi.advanceTimersByTimeAsync(1_100);
      void s.session.rewind(s.parts.find((p) => p.type === "user_text").id, "conversation").catch(() => {});
      s.report("r1");
      expect(s.interrupted()).toEqual(["r1"]);
      expect(s.notices()).toEqual(["Codex started a turn for the result of a subagent during the rewind. It was stopped. The model gets the result during your next prompt, or only with the one after it."]);
    });

    it("runs again after a wider mode that Codex refused was taken back", { tags: ["regression"] }, async () => {
      const s = await later("default");
      void s.session.setPermissionMode("bypassPermissions");
      await s.flush();
      s.of("thread/settings/update")[0]!.reject(new Error("timeout"));
      await s.flush();
      void s.session.setPermissionMode("default");
      await s.flush();
      expect(s.updates()).toHaveLength(2);
      await s.taken();
      s.ends("r1");
      expect([s.interrupted(), s.session.currentState()]).toEqual([[], "running"]);
    });

    it("the session stays at work when a subagent ends just before the turn and Codex tells that only after it", async () => {
      // Without a turn: Codex tells the end on the thread of the subagent first.
      const idle = await later();
      idle.raw("turn/completed", { turn: { id: "child-turn", status: "completed" } }, CHILD);
      expect([idle.states().at(-1), idle.session.releaseQuery()]).toEqual(["working", false]);
      const s = await later();
      await begin(s, "t2", "second");
      s.raw("turn/completed", { turn: { id: "child-turn", status: "completed" } }, CHILD);
      s.notify("turn/completed", "t2", "completed");
      expect([s.states().at(-1), s.session.releaseQuery()]).toEqual(["working", false]);
      s.mail();
      s.report("r1", "t2");
      expect(s.states().slice(-2)).toEqual(["working", "running"]);
    });

    it("a prompt does not run with the wider mode of such a turn: it waits for its end, or is stopped with it when it joined", async () => {
      // The mode is narrower, Codex did not take it yet.
      const narrowed = async () => {
        const s = await later();
        void s.session.setPermissionMode("default");
        await s.settleChild();
        return s;
      };
      let s = await narrowed();
      s.session.prompt("second");
      await s.flush();
      s.report("r1");
      await vi.advanceTimersByTimeAsync(3_100);
      expect(texts(s)).toEqual(["first"]);
      s.notify("turn/completed", "r1", "interrupted");
      await vi.advanceTimersByTimeAsync(20);
      expect(texts(s)).toEqual(["first", "second"]);

      s = await narrowed();
      s.session.prompt("second");
      await vi.advanceTimersByTimeAsync(3_000);
      s.report("r1");
      s.of("turn/start")[1]!.resolve({ turn: { id: "r1" } });
      await s.flush();
      // It takes no message any more.
      s.session.prompt("third");
      await s.flush();
      expect(s.of("turn/steer")).toEqual([]);
      s.notify("turn/completed", "r1", "interrupted");
      expect(s.interrupted()).toEqual(["child-turn", "r1"]);
      expect(s.notices().slice(-2)).toEqual([REFUSED, "Your prompt joined that turn. Send it again."]);
      expect([s.results().at(-1), s.session.currentState()]).toEqual(["interrupted:r1", "running"]);

      // That turn is over when the answer names it.
      s = await narrowed();
      s.session.prompt("second");
      await vi.advanceTimersByTimeAsync(3_000);
      s.report("r1");
      s.notify("turn/completed", "r1", "interrupted");
      s.of("turn/start")[1]!.resolve({ turn: { id: "r1" } });
      await s.flush();
      expect([s.results().at(-1), s.session.currentState()]).toEqual(["interrupted:r1", "idle"]);

      // The answer names that turn before Codex began it.
      s = await narrowed();
      s.session.prompt("second");
      await vi.advanceTimersByTimeAsync(3_000);
      s.of("turn/start")[1]!.resolve({ turn: { id: "r1" } });
      await s.flush();
      s.report("r1");
      expect(s.interrupted()).toEqual(["child-turn", "r1"]);
      expect(s.notices().slice(-2)).toEqual([REFUSED, "Your prompt joined that turn. Send it again."]);
      s.notify("turn/completed", "r1", "interrupted");
      expect([s.results().at(-1), s.session.currentState()]).toEqual(["interrupted:r1", "idle"]);
    });

    it("Stop also ends it while the answer to a prompt is on its way", async () => {
      for (const joined of [true, false]) {
        const s = await later();
        s.session.prompt("second");
        await s.flush();
        s.ends("r1");
        void s.session.interrupt();
        expect(s.interrupted()).toEqual(["r1"]);
        s.notify("turn/completed", "r1", "interrupted");
        if (!joined) s.notify("turn/started", "t2");
        s.of("turn/start")[1]!.resolve({ turn: { id: joined ? "r1" : "t2" } });
        await s.flush();
        expect(s.interrupted()).toEqual(joined ? ["r1"] : ["r1", "t2"]);
        if (!joined) s.notify("turn/completed", "t2", "interrupted");
        expect([s.results().at(-1), s.session.currentState()]).toEqual([`interrupted:${joined ? "r1" : "t2"}`, "idle"]);
      }
    });

    it("a card of another subagent stays open during it; the answer leads back to the turn", async () => {
      const s = await later();
      s.childAsks();
      s.report("r1");
      expect(s.session.currentState()).toBe("needs_input");
      s.session.respond(s.parts.find((p) => p.type === "permission_request").requestId, { decision: "allow" });
      expect(s.session.currentState()).toBe("running");
    });

    it("a subagent that it starts has the mode of that turn, not the one of the first turn", async () => {
      const NEXT = "00000000-0000-7000-8000-0000000000c2";
      const start = (s: Stub, first: "item" | "turn") => {
        const item = () => s.raw("item/completed", { turnId: "r1", item: { type: "subAgentActivity", id: "spawn2", kind: "started", agentThreadId: NEXT, agentPath: "/root/next" } });
        if (first === "item") item();
        // It names the first turn as its root.
        s.raw("turn/started", { turn: { id: "next-turn", rootTurnId: "t1" } }, NEXT);
        if (first === "turn") item();
      };
      const narrower = await later();
      void narrower.session.setPermissionMode("default");
      await narrower.settleChild();
      await narrower.taken();
      await vi.advanceTimersByTimeAsync(4_000);
      narrower.report("r1");
      start(narrower, "item");
      await vi.advanceTimersByTimeAsync(4_000);
      expect(narrower.interrupted()).toEqual(["child-turn"]);

      for (const first of ["item", "turn"] as const) {
        const wider = await later("default");
        void wider.session.setPermissionMode("bypassPermissions");
        await wider.flush();
        wider.of("thread/settings/update")[0]!.resolve({});
        await wider.flush();
        wider.ends("r1");
        start(wider, first);
        wider.notify("turn/completed", "r1", "completed");
        void wider.session.setPermissionMode("default");
        await vi.advanceTimersByTimeAsync(4_000);
        expect([first, wider.interrupted()]).toEqual([first, ["next-turn"]]);
      }
    });

    describe("and the end of a background inline task", () => {
      const isEnd = (s: Stub) => texts(s).map((t) => (/^<task-notification>/.test(t) ? "end" : t));
      /** Turn t2 is over and its inline task still starts; `fails()`: that one ended. */
      async function task() {
        const s = await later();
        await begin(s, "t2", "second");
        void s.session.run.inlineTask({ text: "x", title: "Look", tools: ["Read"], mcp: [] }, { signal: new AbortController().signal, toolUseId: "i1", taskId: "i1", background: true });
        await s.flush();
        s.notify("turn/completed", "t2", "completed");
        const fails = async () => (s.of("thread/start")[0]!.reject(new Error("no thread")), s.flush());
        return { ...s, fails };
      }

      it("the end waits for that turn, also while it can still come, and does not join it", async () => {
        for (const comes of [true, false]) {
          const s = await task();
          s.ends();
          await s.fails();
          expect(isEnd(s)).toEqual(["first", "second"]);
          if (comes) {
            s.report("r1");
            await vi.advanceTimersByTimeAsync(2_000);
            expect(isEnd(s)).toEqual(["first", "second"]);
            s.notify("turn/completed", "r1", "completed");
            await s.flush();
          } else await vi.advanceTimersByTimeAsync(1_100);
          expect([isEnd(s), s.of("turn/steer")]).toEqual([["first", "second", "end"], []]);
        }
      });

      it("an end that joined one which was stopped at its start is sent again by the daemon, not by the user", async () => {
        const s = await task();
        void s.session.setPermissionMode("default");
        await s.settleChild();
        await s.fails();
        await vi.advanceTimersByTimeAsync(3_100);
        expect(isEnd(s)).toEqual(["first", "second", "end"]);
        s.report("r1");
        s.of("turn/start")[2]!.resolve({ turn: { id: "r1" } });
        await s.flush();
        s.notify("turn/completed", "r1", "interrupted");
        await vi.advanceTimersByTimeAsync(3_100);
        expect(isEnd(s)).toEqual(["first", "second", "end", "end"]);
        // The second one has the id of the first; its turn is its own.
        const again = s.of("turn/start")[3]!;
        s.notify("turn/started", "n3");
        again.resolve({ turn: { id: "n3" } });
        await s.flush();
        s.raw("item/started", { turnId: "n3", item: { type: "userMessage", id: "u", clientId: again.params.clientUserMessageId, content: again.params.input } });
        s.notify("turn/completed", "n3", "completed");
        await s.flush();
        expect([s.results().at(-1), s.interrupted().at(-1), s.of("turn/start").length]).toEqual(["turn:n3", "r1", 4]);
        expect(s.notices().filter((t) => /Send it again|still ran/.test(t))).toEqual([]);
      });

      it("an end that was answered in one which is over is not sent or told again", async () => {
        const s = await task();
        await s.fails();
        s.ends("r1");
        s.notify("turn/completed", "r1", "completed");
        void s.session.setPermissionMode("default");
        s.report("r2");
        s.of("turn/start")[2]!.resolve({ turn: { id: "r1" } });
        await s.flush();
        s.notify("turn/completed", "r2", "interrupted");
        await vi.advanceTimersByTimeAsync(60_000);
        expect([s.states().at(-1), s.results(), isEnd(s), s.of("thread/inject_items")]).toEqual(["idle", ["turn:t1", "turn:t2", "turn:r1"], ["first", "second", "end"], []]);
      });

      it("an end that waits is told at the Stop, and once Codex is off: the session is idle then, without a turn", async () => {
        for (const stop of [true, false]) {
          const s = await task();
          (s.session.run as any).opts.promptQueued = () => stop || !s.server.off();
          s.ends();
          await s.fails();
          await vi.advanceTimersByTimeAsync(1_300);
          expect(s.states().at(-1)).toBe("working");
          if (stop) await s.session.interrupt();
          else (s.server.off = () => true), await vi.advanceTimersByTimeAsync(300);
          expect([s.states().at(-1), isEnd(s), s.of("thread/inject_items").length]).toEqual(["idle", ["first", "second"], 1]);
        }
      });

      it("Codex crashes while the request for an end waits for that turn: the next prompt tells the model", async () => {
        const s = await task();
        s.ends();
        await vi.advanceTimersByTimeAsync(1_100);
        await s.fails();
        s.report("r1");
        s.crash();
        await s.flush();
        s.session.prompt("third");
        await s.flush();
        s.of("thread/resume")[0]!.resolve({});
        await vi.advanceTimersByTimeAsync(3_100);
        const told = s.of("thread/inject_items");
        expect(told.map((c) => c.params.items[0].content[0].text)).toEqual([expect.stringContaining("no thread")]);
      });

      it("an end whose turn Codex refuses goes with the next prompt", async () => {
        const s = await task();
        s.ends();
        await vi.advanceTimersByTimeAsync(1_100);
        await s.fails();
        s.of("turn/start")[2]!.reject(new Error("Codex refused the request: busy"));
        await s.flush();
        expect(s.session.currentState()).toBe("idle");
        expect(s.of("thread/inject_items")).toHaveLength(1);
        s.of("thread/inject_items")[0]!.reject(new Error("Codex refused the request: busy"));
        await s.flush();
        s.session.prompt("third");
        await s.flush();
        expect(isEnd(s)).toEqual(["first", "second", "end"]);
        expect(s.of("thread/inject_items").map((c) => c.params.items[0].content[0].text)).toEqual([expect.stringContaining("no thread"), expect.stringContaining("no thread")]);
        s.of("thread/inject_items")[1]!.resolve({});
        await s.flush();
        expect(isEnd(s)).toEqual(["first", "second", "end", "third"]);
      });
    });

    it("a rewind to a prompt that joined it is refused: it would cut the answer before the prompt too", async () => {
      const s = await two();
      Object.assign(s.stored[1], { rootTurnId: "t1" });
      const preview = s.preview(1);
      await s.read();
      expect(await preview).toBe("This message joined a running turn. Codex rewinds whole turns: rewind to the prompt that started it.");
    });
  });
});
