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
  ])("what it cannot show it declines, with a notice: %s", async (_name, line) => {
    const d = await boot({ script: script([...(("grantRoot" in line.params ? [change([add("/p/a")])] : []) as never[]), line]) });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "decline" }]);
    expect(d.events(id).filter((p) => p.type === "permission_request")).toEqual([]);
    expect(d.parts(id).some((p) => p.type === "notice")).toBe(true);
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
    const d = await boot({ script: script([call("m1", "a"), call("m2", "b"), { method: "mcpServer/elicitation/request", params: { serverName: "probe", mode: "form", message: "Allow?", _meta: { codex_approval_kind: "mcp_tool_call", tool_name: "hello", tool_params: { who: "b" } } } }], { open: true }) });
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

  it("a subagent that starts after Stop is interrupted", async () => {
    const d = await boot({ script: script([spawned, ask({ command: "x" }), childTurn], { open: true }) });
    const id = await d.session();
    await d.prompt(id);
    await d.card(id);
    await d.request({ type: "session.interrupt", sessionId: id });
    await until(() => d.sent("turn/interrupt").some((p) => p.threadId === CHILD));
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
