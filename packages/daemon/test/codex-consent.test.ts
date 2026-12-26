// @module-tag contract
// @module-tag slow
// What the user consents to in a Codex session (docs/spec.md "Codex engine"): a card shows exactly what runs, and Stop and a stricter mode reach everything that runs.
import { describe, expect, it } from "vitest";
import { boot, script, THREAD, TURN, until } from "./codex-boot.ts";

const CHILD = "00000000-0000-7000-8000-0000000000c1";
const note = (method: string, params: object) => ({ notify: true as const, method, params });
const started = (item: object, threadId = THREAD) => note("item/started", { threadId, item: { status: "inProgress", ...item } });
const spawned = note("item/completed", { item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", status: "completed", senderThreadId: THREAD, receiverThreadIds: [CHILD] } });
const childTurn = note("turn/started", { threadId: CHILD, turn: { id: "child-turn" } });
const ask = (params: object) => ({ method: "item/commandExecution/requestApproval", params: { itemId: "c1", ...params } });
const askFile = (params: object = {}) => ({ method: "item/fileChange/requestApproval", params: { itemId: "f1", ...params } });
const change = (changes: object[], threadId?: string) => started({ type: "fileChange", id: "f1", changes }, threadId);
const terminal = (threadId?: string) => started({ type: "commandExecution", id: "t1", source: "unifiedExecStartup", command: "/bin/zsh -lc 'bash --norc'" }, threadId);
const childDone = note("turn/completed", { threadId: CHILD, turn: { id: "child-turn", status: "completed", items: [], error: null } });
const unloaded = note("thread/status/changed", { threadId: CHILD, status: { type: "notLoaded" } });
const mcp = (meta: object, threadId?: string) => ({ method: "mcpServer/elicitation/request", params: { ...(threadId && { threadId }), serverName: "probe", mode: "form", message: "Allow?", _meta: { codex_approval_kind: "mcp_tool_call", tool_name: "hello", ...meta } } });
const zsh = (s: string) => `/bin/zsh -lc '${s}'`;
const add = (path: string, diff = "hello\n") => ({ path, kind: { type: "add" }, diff });
const TYPED = "write_stdin --session-id 7 'touch ../x\n'";

describe("a Codex card shows what runs", () => {
  it.each([
    ["a pipe", [ask({ command: zsh("cat a | tee b"), commandActions: [{ command: "cat a" }] })], { tool: "Bash", input: { command: "cat a | tee b" } }],
    ["a cd", [ask({ command: zsh("cd /tmp && cat a"), cwd: "/elsewhere", commandActions: [{ command: "cat a" }] })], { tool: "Bash", input: { command: "cd /tmp && cat a", cwd: "/elsewhere" }, title: "Runs in /elsewhere" }],
    ["typed input", [terminal(), ask({ itemId: "t1", kind: "writeStdin", command: TYPED })], { tool: "Bash", input: { command: TYPED }, title: "Codex types into a running terminal" }],
    ["a retry", [started({ type: "commandExecution", id: "c1", command: zsh("echo old") }), ask({ command: zsh("touch ../x"), approvalId: "sandbox-retry:1", reason: "retry without sandbox?" })], { tool: "Bash", input: { command: "touch ../x" }, title: "retry without sandbox?" }],
    ["a subagent's command", [spawned, childTurn, ask({ threadId: CHILD, command: zsh("touch child") })], { tool: "Bash", input: { command: "touch child" }, title: "A subagent asks" }],
    ["a subagent's file change", [spawned, childTurn, change([add("/p/child.txt")], CHILD), askFile({ threadId: CHILD })], { tool: "Write", input: { file_path: "/p/child.txt", content: "hello\n" }, title: "A subagent asks" }],
    ["a move", [change([{ path: "/p/old", kind: { type: "update", move_path: "/p/new" }, diff: "@@ -1 +1 @@\n-1\n+2\n\n\nMoved to: /p/new" }]), askFile()], { tool: "ApplyPatch", input: { command: "*** Move: /p/old -> /p/new\n@@ -1 +1 @@\n-1\n+2\n" }, title: "Move /p/old to /p/new" }],
    ["several files", [change([add("/p/a", "A\n"), { path: "/p/b", kind: { type: "delete" }, diff: "B\n" }]), askFile()], { tool: "ApplyPatch", input: { command: "*** Add: /p/a\nA\n\n*** Delete: /p/b\nB\n" }, title: "Codex asks to change 2 files: /p/a, /p/b" }],
    ["several hunks of one file", [change([{ path: "/p/a", kind: { type: "update" }, diff: "@@ -1 +1 @@\n-1\n+2\n@@ -9 +9 @@\n-8\n+9\n" }]), askFile()], { tool: "ApplyPatch", input: { command: "*** Update: /p/a\n@@ -1 +1 @@\n-1\n+2\n@@ -9 +9 @@\n-8\n+9\n" } }],
    ["extra permissions", [ask({ command: "x", additionalPermissions: { fileSystem: { write: ["/etc"] } } })], { tool: "Bash", input: { command: "x" }, title: 'Also allows: {"fileSystem":{"write":["/etc"]}}' }],
    ["network access", [ask({ command: "x", networkApprovalContext: { host: "example.com" } })], { tool: "Bash", input: { command: "x" }, title: 'Network access: {"host":"example.com"}' }],
  ])("%s", async (_name, lines, want) => {
    const d = await boot({ script: script(lines as never) });
    const id = await d.session();
    await d.prompt(id);
    const card = await d.card(id);
    expect({ tool: card.tool, input: card.input }).toEqual({ tool: want.tool, input: want.input });
    if ("title" in want) expect(card.title).toContain(want.title);
    else expect(card.title).toBeUndefined();
  });

  it.each([
    ["files Codex did not name", askFile()],
    ["write access to a folder", askFile({ grantRoot: "/p" })],
    ["a command it does not send", ask({ itemId: "none" })],
    ["a kind of approval it does not know", ask({ command: "x", kind: "somethingNew" })],
    ["an MCP call without its arguments", mcp({})],
  ])("what it cannot show it declines, with a notice: %s", async (_name, line) => {
    const d = await boot({ script: script([...(("grantRoot" in line.params ? [change([add("/p/a")])] : []) as never[]), line]) });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toEqual([line.method.startsWith("mcp") ? { action: "decline", content: null, _meta: null } : { decision: "decline" }]);
    expect(d.events(id).filter((p) => p.type === "permission_request")).toEqual([]);
    expect(d.parts(id).some((p) => p.type === "notice")).toBe(true);
  });

  it("an MCP call of a subagent is asked in bypass mode; the session's own is not", async () => {
    const d = await boot({ script: script([spawned, childTurn, mcp({ tool_params: { who: "own" } }), mcp({ tool_params: { who: "child" } }, CHILD)], { open: true }), allowBypass: true });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    expect(await d.card(id)).toMatchObject({ tool: "mcp__probe__hello", input: { who: "child" }, title: "A subagent asks · Allow?" });
    expect(d.answers()).toEqual([{ action: "accept", content: null, _meta: null }]);
  });

  it("No on typed input leaves the terminal's call as it is", async () => {
    const d = await boot({ script: script([terminal(), ask({ itemId: "t1", kind: "writeStdin", command: TYPED })], { open: true }) });
    const id = await d.session();
    await d.prompt(id);
    await d.respond(await d.card(id), "deny");
    await until(() => d.answers().length === 1);
    expect(d.parts(id).find((p) => p.type === "tool_call")).toMatchObject({ id: "t1", status: "running" });
  });

  it("No on a retry keeps the output of the first run and does not say the call was refused", async () => {
    const d = await boot({
      script: script([
        started({ type: "commandExecution", id: "c1", command: zsh("touch in; touch ../x") }),
        note("item/commandExecution/outputDelta", { itemId: "c1", delta: "first run\n" }),
        ask({ command: zsh("touch in; touch ../x"), approvalId: "sandbox-retry:1" }),
        note("item/completed", { item: { type: "commandExecution", id: "c1", status: "declined", command: zsh("touch in; touch ../x"), aggregatedOutput: null } }),
      ]),
    });
    const id = await d.session();
    await d.prompt(id);
    await d.respond(await d.card(id), "deny");
    await d.idle(id);
    expect(d.parts(id).find((p) => p.type === "tool_call")).toMatchObject({ status: "error" });
    expect(d.parts(id).find((p) => p.type === "tool_result").output).toBe("first run\n\nThe retry without sandbox was refused. The first run in the sandbox did execute.");
  });

  it("typed input without a request shows in the transcript", async () => {
    const d = await boot({ script: script([terminal(), note("item/commandExecution/terminalInteraction", { itemId: "t1", processId: "7", stdin: "touch typed\n" }), note("item/commandExecution/terminalInteraction", { itemId: "t1", processId: "7", stdin: "" })]) });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(d.parts(id).filter((p) => p.tool === "TerminalInput").map((p) => p.input)).toEqual([{ terminal: "bash --norc", stdin: "touch typed\n" }]);
  });

  it("text a subagent types names the subagent", async () => {
    const d = await boot({ script: script([spawned, childTurn, terminal(CHILD), note("item/commandExecution/terminalInteraction", { threadId: CHILD, itemId: "t1", processId: "7", stdin: "ls\n" })]) });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(d.parts(id).find((p) => p.tool === "TerminalInput").input).toEqual({ terminal: "bash --norc (of a subagent)", stdin: "ls\n" });
  });

  it("the message typed with No is not silently lost", async () => {
    const d = await boot({ script: script([ask({ command: "x" })]) });
    const id = await d.session();
    await d.prompt(id);
    const card = await d.card(id);
    await d.request({ type: "permission.respond", requestId: card.requestId, decision: "deny", message: "use y" });
    await d.idle(id);
    expect(d.parts(id).find((p) => p.type === "notice").text).toContain("your message was not sent");
  });

  it("No marks the MCP call with the same arguments", async () => {
    const call = (id: string, who: string) => started({ type: "mcpToolCall", id, server: "probe", tool: "hello", arguments: { who } });
    const d = await boot({ script: script([call("m1", "a"), call("m2", "b"), mcp({ tool_params: { who: "b" } })], { open: true }) });
    const id = await d.session();
    await d.prompt(id);
    const card = await d.card(id);
    expect(card.toolUseId).toBe("m2");
  });

  it("don't ask answers a question itself, with a notice", async () => {
    const d = await boot({ script: script([{ method: "item/tool/requestUserInput", params: { itemId: "q", questions: [{ id: "c", header: "C", question: "Red?", options: [{ label: "Red", description: "" }] }] } }]) });
    const id = await d.session("dontAsk");
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toEqual([{ answers: {} }]);
    expect(d.events(id).some((p) => p.type === "question")).toBe(false);
    expect(d.parts(id).some((p) => p.type === "notice")).toBe(true);
  });
});

describe("Stop and a stricter mode reach what runs", () => {
  const lastState = (d: Awaited<ReturnType<typeof boot>>, id: string) => d.events(id).filter((p) => p.type === "session_state").at(-1);
  const running = script([spawned, childTurn]);

  it("the session works while a subagent runs; Stop interrupts it, also when the session's own turn is over", async () => {
    const d = await boot({ script: running });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(lastState(d, id)).toMatchObject({ state: "idle", working: true });
    await d.request({ type: "session.interrupt", sessionId: id });
    await until(() => d.sent("turn/interrupt").length === 1);
    expect(d.sent("turn/interrupt")).toEqual([{ threadId: CHILD, turnId: "child-turn" }]);
    await until(() => d.sent("thread/backgroundTerminals/clean").length === 1);
    expect(d.sent("thread/backgroundTerminals/clean")).toEqual([{ threadId: CHILD }]);
  });

  it("Stop reaches a subagent that its own subagent gave a task", async () => {
    const inner = CHILD.replace("c1", "c2");
    const activity = (threadId: string, agentThreadId: string, kind: string) => note("item/completed", { threadId, item: { type: "subAgentActivity", id: `${threadId}${kind}`, kind, agentThreadId } });
    const d = await boot({ script: script([activity(THREAD, CHILD, "started"), activity(CHILD, inner, "started"), activity(inner, CHILD, "interacted"), childTurn]) });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    await d.request({ type: "session.interrupt", sessionId: id });
    await until(() => d.sent("turn/interrupt").length === 1);
    expect(d.sent("turn/interrupt")).toEqual([{ threadId: CHILD, turnId: "child-turn" }]);
  });

  it("a subagent that starts after Stop is interrupted", async () => {
    const d = await boot({ script: script([spawned, ask({ command: "x" }), childTurn], { open: true }) });
    const id = await d.session();
    await d.prompt(id);
    await d.card(id);
    await d.request({ type: "session.interrupt", sessionId: id });
    await until(() => d.sent("turn/interrupt").some((p) => p.threadId === CHILD));
  });

  it("a subagent nothing but its turn names is interrupted after Stop", async () => {
    // Codex sends no item about a spawn that a Stop cut.
    const d = await boot({ script: script([ask({ command: "x" }), note("turn/started", { threadId: CHILD, turn: { id: "child-turn", rootTurnId: TURN } })], { open: true }) });
    const id = await d.session();
    await d.prompt(id);
    await d.card(id);
    await d.request({ type: "session.interrupt", sessionId: id });
    await until(() => d.sent("turn/interrupt").some((p) => p.threadId === CHILD));
    expect(d.sent("turn/interrupt")).toContainEqual({ threadId: CHILD, turnId: "child-turn" });
  });

  it.each([undefined, "a-turn-of-nobody"])("a subagent whose turn names no known turn (%s) belongs to no session until its parent names it", async (rootTurnId) => {
    const turn = note("turn/started", { threadId: CHILD, turn: { id: "child-turn", ...(rootTurnId && { rootTurnId }) } });
    const d = await boot({ script: [script([turn]), script([spawned])].join() });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(lastState(d, id).working).toBeUndefined();
    await d.prompt(id);
    await until(() => d.parts(id).filter((p) => p.type === "turn_result").length === 2);
    expect(lastState(d, id)).toMatchObject({ state: "idle", working: true });
  });

  it("a subagent's turn that comes before the parent names the subagent counts", async () => {
    const d = await boot({ script: script([childTurn, spawned]) });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(lastState(d, id)).toMatchObject({ state: "idle", working: true });
  });

  it("close reaches a running subagent", async () => {
    const d = await boot({ script: running });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    await d.request({ type: "session.delete", sessionId: id });
    expect(d.sent("turn/interrupt")).toEqual([{ threadId: CHILD, turnId: "child-turn" }]);
  });

  it("a change to a stricter mode interrupts a subagent that runs wider, with a notice", async () => {
    const d = await boot({ script: running, allowBypass: true });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "plan" });
    await until(() => d.sent("turn/interrupt").length === 1);
    expect(d.parts(id).some((p) => p.type === "notice" && p.text.includes("subagent"))).toBe(true);
    await until(() => !lastState(d, id).working);
  });

  const setMode = (d: Awaited<ReturnType<typeof boot>>, id: string, mode: string) => d.request({ type: "session.setPermissionMode", sessionId: id, mode });

  it("a change to a stricter mode deletes a finished subagent of a wider one before the next prompt; what the session shows of it stays", async () => {
    const d = await boot({ script: [script([spawned, childTurn, childDone]), script([spawned, childTurn, childDone])].join(), allowBypass: true });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    // The prompt comes while Codex still deletes it.
    const changed = setMode(d, id, "auto");
    await d.prompt(id);
    await changed;
    await until(() => d.sent("turn/start").length === 2);
    const order = d.log().map((l) => l.done ?? l.msg?.method).filter((m) => m === "thread/delete" || m === "turn/start");
    expect(order).toEqual(["turn/start", "thread/delete", "thread/delete", "turn/start"]);
    expect(d.sent("thread/delete")).toEqual([{ threadId: CHILD }]);
    await until(() => d.parts(id).filter((p) => p.type === "turn_result").length === 2);
    expect(d.sent("turn/interrupt")).toEqual([]);
    expect(d.parts(id).filter((p) => p.type === "notice").map((p) => p.text)).toEqual(["Codex deleted 1 subagent that ran, or may have run, with a wider permission mode, with its history. What this session shows stays."]);
    expect(d.parts(id).filter((p) => p.type === "tool_call").map((p) => p.id)).toEqual(["spawn"]);
  });

  it("a subagent Codex unloaded by itself is deleted too: loaded again it can have its old mode", async () => {
    const d = await boot({ script: script([spawned, childTurn, childDone, unloaded]), allowBypass: true });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    await setMode(d, id, "default");
    expect(d.sent("thread/delete")).toEqual([{ threadId: CHILD }]);
  });

  it("a subagent loaded again in a wider mode counts as wider than the mode of its spawn", async () => {
    const d = await boot({ script: [script([spawned, childTurn, childDone, unloaded]), script([childTurn, childDone])].join(), allowBypass: true });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    await setMode(d, id, "bypassPermissions");
    await d.prompt(id);
    await until(() => d.parts(id).filter((p) => p.type === "turn_result").length === 2);
    expect(d.sent("thread/delete")).toEqual([]);
    await setMode(d, id, "default");
    expect(d.sent("thread/delete")).toEqual([{ threadId: CHILD }]);
  });

  it("a Codex that does not answer holds the next prompt for one limit, not one per subagent", async () => {
    const other = CHILD.replace("c1", "c2");
    const ids = note("item/completed", { item: { type: "collabAgentToolCall", id: "spawn2", tool: "spawnAgent", status: "completed", senderThreadId: THREAD, receiverThreadIds: [other] } });
    const d = await boot({ script: [script([spawned, ids, childTurn, childDone, note("turn/started", { threadId: other, turn: { id: "o" } }), note("turn/completed", { threadId: other, turn: { id: "o", status: "completed" } })]), script([])].join(), allowBypass: true, env: { FAKE_CODEX_HANG_ON: "thread/delete" } });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    const at = Date.now();
    await setMode(d, id, "default");
    expect(Date.now() - at).toBeLessThan(5_000);
    expect(d.sent("thread/delete")).toHaveLength(2);
  });

  it("several mode changes hold the next prompt for one limit together; a delete that ends later still gets its notice", async () => {
    const d = await boot({ script: [script([spawned, childTurn, childDone]), script([])].join(), allowBypass: true, env: { FAKE_CODEX_DELETE_MS: "5000" } });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    const at = Date.now();
    const changes = ["auto", "acceptEdits", "default"].map((mode) => setMode(d, id, mode));
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2, 20_000);
    expect(Date.now() - at).toBeLessThan(4_500);
    await Promise.all(changes);
    const deleted = () => d.parts(id).filter((p) => p.type === "notice" && p.text.startsWith("Codex deleted 1 subagent"));
    expect(deleted()).toEqual([]);
    await until(() => deleted().length > 0, 10_000);
    expect(deleted()).toHaveLength(1);
    expect(d.sent("thread/delete")).toEqual([{ threadId: CHILD }]);
  }, 30_000);

  it("mode changes that wait for a Codex that does not answer share one more try", async () => {
    const d = await boot({ script: [script([spawned, childTurn]), script([], { open: true })].join(), allowBypass: true, env: { FAKE_CODEX_HANG_ON: "turn/interrupt" } });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    const at = Date.now();
    const first = setMode(d, id, "auto");
    await until(() => d.sent("turn/interrupt").length === 1);
    const changes = [first, ...["acceptEdits", "default"].map((mode) => setMode(d, id, mode))];
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2, 20_000);
    expect(Date.now() - at).toBeLessThan(4_500);
    await Promise.all(changes);
    await new Promise((r) => setTimeout(r, 3_500));
    expect(d.sent("turn/interrupt")).toHaveLength(2);
  }, 30_000);

  it("a subagent Codex could not delete is interrupted when it is used again, with a notice", async () => {
    const d = await boot({ script: [script([spawned, childTurn, childDone]), script([childTurn], { open: true })].join(), allowBypass: true, env: { FAKE_CODEX_DELETE_ERROR: "disk full" } });
    const id = await d.session("bypassPermissions");
    await d.prompt(id);
    await d.idle(id);
    await setMode(d, id, "default");
    await d.prompt(id);
    await until(() => d.sent("turn/interrupt").some((p) => p.threadId === CHILD));
    const notices = d.parts(id).filter((p) => p.type === "notice").map((p) => p.text);
    expect(notices).toContainEqual(expect.stringContaining("disk full"));
    expect(notices).toContainEqual("A subagent that ran, or may have run, with a wider permission mode was stopped.");
  });

  it("a stricter mode chosen during a turn leaves the turn's command and subagent alone and ends them when they outlive it", async () => {
    const d = await boot({ script: script([spawned, childTurn, terminal(), ask({ command: "x" })]) });
    const id = await d.session("acceptEdits");
    await d.prompt(id);
    const card = await d.card(id);
    await setMode(d, id, "default");
    await setMode(d, id, "plan");
    expect(d.sent("turn/interrupt")).toEqual([]);
    expect(d.sent("thread/delete")).toEqual([]);
    expect(d.sent("thread/backgroundTerminals/clean")).toEqual([]);
    await d.respond(card, "allow");
    await d.idle(id);
    await until(() => d.sent("thread/delete").length === 1 && d.sent("thread/backgroundTerminals/clean").some((p) => p.threadId === id));
    expect(d.sent("turn/interrupt")).toEqual([{ threadId: CHILD, turnId: "child-turn" }]);
  });

  it("a change to a stricter mode ends the background terminals, a wider one does not", async () => {
    const d = await boot({ script: script([terminal()]) });
    const id = await d.session("acceptEdits");
    await d.prompt(id);
    await d.idle(id);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "auto" });
    expect(d.sent("thread/backgroundTerminals/clean")).toEqual([]);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" });
    await until(() => d.sent("thread/backgroundTerminals/clean").length === 1);
    expect(d.sent("thread/backgroundTerminals/clean")).toEqual([{ threadId: id }]);
    expect(d.parts(id).some((p) => p.type === "notice" && p.text.includes("terminals"))).toBe(true);
  });

  it("a session without a turn that Codex lost says to create it again", async () => {
    const d = await boot({ script: "plain", env: { FAKE_CODEX_RESUME_ERROR: "no rollout found for thread id x" } });
    const id = await d.session();
    process.kill(d.servers()[0]!, "SIGKILL");
    await new Promise((r) => setTimeout(r, 700));
    await d.prompt(id);
    await until(() => d.parts(id).some((p) => p.type === "notice"));
    expect(d.parts(id).find((p) => p.type === "notice").text).toContain("Create a new session");
  });

  it("counts only the turn's own token usage", async () => {
    const usage = (turnId: string) => note("thread/tokenUsage/updated", { turnId, tokenUsage: { last: { totalTokens: 10, inputTokens: 10, cachedInputTokens: 0, outputTokens: 1 }, modelContextWindow: 100 } });
    const d = await boot({ script: script([usage("an-older-turn"), usage(TURN)]) });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(d.parts(id).find((p) => p.type === "turn_result").usage.inputTokens).toBe(10);
  });
});
