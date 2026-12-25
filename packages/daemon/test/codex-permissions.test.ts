// @module-tag contract
// @module-tag slow
// What a Codex session may do without asking (docs/spec.md "Codex engine"): a real daemon, the fake `codex` binary replaying recordings, and the wire to it.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { boot, until } from "./codex-boot.ts";

const workspace = { type: "workspaceWrite", writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false };
const START = { sandbox: "read-only", approvalPolicy: "on-request", approvalsReviewer: "user" };

/** A script of the fake: a turn that sends `requests` and waits for each answer (of any decision). Thread and turn ids are the recording's placeholders. */
function script(requests: { method: string; params: object }[]): string {
  const thread = "00000000-0000-7000-8000-000000000001";
  const turn = "00000000-0000-7000-8000-000000000002";
  const lines = [
    { from: "client", msg: { id: 3, method: "turn/start", params: { threadId: thread, clientUserMessageId: "client-prompt" } } },
    { from: "server", msg: { id: 3, result: { turn: { id: turn } } } },
    ...requests.map((r, i) => ({ from: "server", msg: { id: i, method: r.method, params: { threadId: thread, turnId: turn, ...r.params } } })),
    { from: "server", msg: { method: "turn/completed", params: { threadId: thread, turn: { id: turn, status: "completed", items: [], error: null, durationMs: 1 } } } },
  ];
  const file = join(mkdtempSync(join(tmpdir(), "cxs-")), "script.jsonl");
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n"));
  return file;
}
const command = (params: object = {}) => ({ method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "touch x", ...params } });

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
    const file = { method: "item/fileChange/requestApproval", params: { itemId: "f1" } };
    const d = await boot({ script: script([file]) });
    const id = await d.session(mode);
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "decline" }]);
    expect(d.events(id).filter((p) => p.type === "permission_request")).toEqual([]);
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
    expect(d.parts(id).find((p) => p.type === "notice")?.text).toBe("Permission mode changed: it applies from the next prompt. Stop the turn to apply it now.");
    expect(d.sent("thread/settings/update")).toEqual([]);
    await d.respond(first, "allow");
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "accept" }, { decision: "decline" }]);
    expect(d.parts(id).filter((p) => p.type === "permission_request")).toHaveLength(1);
  });

  it("allow always is sent as a plain accept", async () => {
    const d = await boot({ script: script([command()]) });
    const id = await d.session();
    await d.prompt(id);
    await d.respond(await d.card(id), "allow_always");
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "accept" }]);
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
        { method: "item/tool/call", params: {} },
      ]),
    });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(d.answers()).toEqual([{ decision: "decline" }, { decision: "denied" }, { permissions: {}, scope: "turn" }, expect.objectContaining({ code: -32601 })]);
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
