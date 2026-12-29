// @module-tag user-visible
// @module-tag slow
// The Codex engine over the daemon's WebSocket: a real daemon and the fake `codex` binary (fixtures/codex/fake-codex-bin.mjs).
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CODEX_MIN } from "@claude-ui/protocol";
import { createCodexEngine } from "../src/codex-engine.ts";
import { Session } from "../src/session.ts";
import { alive, BIN, boot, script, until } from "./codex-boot.ts";

const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("Codex engine", () => {
  it("starts nothing until a Codex session is created", async () => {
    const d = await boot();
    expect((await d.list()).engines.map((e) => e.engine)).toEqual(["claude", "opencode", "codex"]);
    expect(d.log()).toEqual([]);
  });

  it("creates an empty session that is listed with its engine; with the daemon's settings off Codex gets the Scheduled task tools alone", async () => {
    const d = await boot({ settings: { terminalAccess: { enabled: false }, fork: { enabled: false }, inlineTask: { enabled: false }, chat: { visualize: false } } });
    const created = await d.create();
    const id = created.result.session.id as string;
    expect(id).toMatch(V7);
    expect(created.result.session).toMatchObject({ engine: "codex", state: "idle", permissionMode: "default", permissionModes: ["default", "acceptEdits", "plan", "auto", "dontAsk"] });
    const [{ dynamicTools, developerInstructions, ...params }, ...more] = d.sent("thread/start");
    expect([params, more]).toEqual([{ cwd: d.project, sandbox: "read-only", approvalPolicy: "on-request", approvalsReviewer: "user", config: { "features.default_mode_request_user_input": true, "features.wake_on_agent_messages": true, suppress_unstable_features_warning: true } }, []]);
    expect(dynamicTools.flatMap((n: { name: string; tools: { name: string }[] }) => n.tools.map((t) => `${n.name}.${t.name}`))).toEqual(["schedules_list", "schedule_read", "schedule_create", "schedule_update", "schedule_pause", "schedule_run", "schedule_delete"].map((t) => `claude_ui.${t}`));
    expect(developerInstructions).toContain("# Scheduled tasks");
    expect((await d.list()).sessions.find((s) => s.id === id)).toMatchObject({ engine: "codex", title: "New session", cwd: d.project });
    expect((await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).type).toBe("reply");
  });

  it("uses one app-server for two folders, also when two creates come at once", async () => {
    const d = await boot();
    const [a, b] = await Promise.all([d.create(), d.create(d.other)]);
    expect([a.type, b.type]).toEqual(["reply", "reply"]);
    expect(d.servers()).toHaveLength(1);
    expect(d.sent("thread/start").map((p) => p.cwd).sort()).toEqual([d.other, d.project].sort());
  });

  it.each([
    ["missing binary", {}, "/nonexistent/codex", "codex_missing", "/nonexistent/codex"],
    ["too old", { FAKE_CODEX_VERSION: "0.100.0" }, "", "codex_old", CODEX_MIN],
    ["exit in the handshake", { FAKE_CODEX_EXIT_ON: "initialize" }, "", "codex_failed", "broken config"],
  ])("%s: an error the user can act on, and the next create works once the cause is gone", async (_name, env, path, code, text) => {
    const d = await boot({ env: env as Record<string, string> });
    d.appSettings.set({ codex: { path } });
    const failed = await d.create();
    expect(failed).toMatchObject({ type: "error", code });
    expect(failed.message).toContain(text);
    expect((await d.request({ type: "codex.status" })).result.state).toBe(code === "codex_missing" ? "missing" : code === "codex_old" ? "old" : "failed");
    for (const k of Object.keys(env)) delete d.env[k];
    await d.request({ type: "settings.set", patch: { codex: { path: "" } } });
    expect((await d.create()).type).toBe("reply");
    expect((await d.request({ type: "codex.status" })).result).toMatchObject({ state: "running", version: "0.179.0" });
  });

  it("restarts after a crash; the first session stays listed", async () => {
    const d = await boot();
    const first = (await d.create()).result.session.id;
    const [pid] = d.servers();
    process.kill(pid!, "SIGKILL");
    await until(() => !alive(pid!));
    const second = await d.create();
    expect(second.type).toBe("reply");
    expect(d.servers()).toHaveLength(2);
    expect((await d.list()).sessions.map((s) => s.id)).toEqual(expect.arrayContaining([first, second.result.session.id]));
  });

  it("a create right after a crash starts a new process, also while the old pipes are still open", { tags: ["regression"] }, async () => {
    // A grandchild keeps the pipes of the first app-server open: its `close` comes later than its `exit`.
    const d = await boot({ env: { FAKE_CODEX_HOLD_PIPES: "1" } });
    await d.create();
    const [pid] = d.servers();
    process.kill(pid!, "SIGKILL");
    await until(() => !alive(pid!));
    delete d.env.FAKE_CODEX_HOLD_PIPES;
    expect((await d.create()).type).toBe("reply");
    expect(d.servers()).toHaveLength(2);
  });

  it("a crash during a create names the signal", { tags: ["regression"] }, async () => {
    const d = await boot({ env: { FAKE_CODEX_HANG_ON: "thread/start" } });
    const creating = d.create();
    await until(() => d.sent("thread/start").length === 1);
    process.kill(d.servers()[0]!, "SIGKILL");
    expect((await creating).message).toBe("Codex stopped: SIGKILL");
  });

  it("ends the app-server with the daemon", async () => {
    const d = await boot();
    await d.create();
    d.close();
    await until(() => !alive(d.servers()[0]!));
  });

  it("ends the app-server with the daemon when it closes during the handshake", async () => {
    const d = await boot({ env: { FAKE_CODEX_HANG_ON: "initialize" } });
    void d.create().catch(() => {});
    await until(() => d.sent("initialize").length === 1);
    d.close();
    await until(() => !alive(d.servers()[0]!));
  });

  it("a changed path stops the running app-server; the next use starts the new binary", async () => {
    const d = await boot();
    await d.create();
    const [pid] = d.servers();
    // The fake as a binary of its own, with its own version: only that shows the new binary runs.
    const win = process.platform === "win32";
    const wrapper = join(d.root, win ? "codex.cmd" : "codex");
    writeFileSync(wrapper, win ? `@set FAKE_CODEX_VERSION=0.199.0\r\n@"${process.execPath}" "${BIN}" %*\r\n` : `#!/bin/sh\nFAKE_CODEX_VERSION=0.199.0 exec "${process.execPath}" "${BIN}" "$@"\n`, { mode: 0o755 });
    await d.request({ type: "settings.set", patch: { codex: { path: wrapper } } });
    await until(() => !alive(pid!));
    expect((await d.create()).type).toBe("reply");
    expect(d.servers()).toHaveLength(2);
    expect((await d.request({ type: "codex.status" })).result).toMatchObject({ state: "running", path: wrapper, version: "0.199.0" });
  });

  it("streams a prompt: text, thinking, context usage, idle", async () => {
    const d = await boot({ script: "plain" });
    const id = await d.session();
    await d.prompt(id, "Say something.");
    await d.idle(id);
    expect(d.parts(id).map((p) => p.type)).toEqual(expect.arrayContaining(["user_text", "thinking", "assistant_text", "context_usage", "turn_result"]));
    expect(d.parts(id).filter((p) => p.type === "user_text").map((p) => p.text)).toEqual(["Say something."]);
    expect(d.parts(id).find((p) => p.type === "assistant_text")).toMatchObject({ text: "Rivers carry water to the sea.", streaming: false });
    expect(d.events(id).some((p) => p.type === "assistant_text" && p.streaming)).toBe(true);
    expect(d.parts(id).find((p) => p.type === "turn_result")).toMatchObject({ isError: false, usage: { inputTokens: 1000, cacheReadTokens: 200, outputTokens: 40 } });
  });

  it("sends the configured model and effort, lists the models and takes another for the next turn", async () => {
    const d = await boot({ script: "plain,plain", env: { FAKE_CODEX_EFFORT: "low" } });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(d.sent("turn/start")[0]).toMatchObject({ model: "mock-model", collaborationMode: { settings: { model: "mock-model", reasoning_effort: "low" } } });
    // The web asks for the list only when the engine says so.
    expect((await d.list()).engines.find((e) => e.engine === "codex").capabilities.modelList).toBe("onDemand");
    const models = (await d.request({ type: "models.list", engine: "codex" })).result.models;
    expect(models.map((m: { value: string }) => m.value)).toEqual(["default", "mock-model", "mock-code"]);
    await d.request({ type: "session.setModel", sessionId: id, model: "mock-code" });
    expect(await d.request({ type: "session.setModel", sessionId: id, model: "nope" })).toMatchObject({ type: "error" });
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2);
    expect(d.sent("turn/start")[1].model).toBe("mock-code");
  });

  it("a crash during a turn ends it with a notice; the next prompt resumes the thread read-only", async () => {
    const d = await boot({ script: "allow" });
    const id = await d.session();
    await d.prompt(id);
    await d.card(id);
    process.kill(d.servers()[0]!, "SIGKILL");
    await until(() => d.state(id) === "idle");
    expect(d.parts(id).find((p) => p.type === "permission_request")).toMatchObject({ settled: true });
    expect(d.parts(id).find((p) => p.type === "notice")?.text).toContain("Codex stopped");
    await d.prompt(id);
    await until(() => d.sent("turn/start").length === 2);
    expect(d.sent("thread/resume")).toEqual([expect.objectContaining({ threadId: id, sandbox: "read-only", approvalPolicy: "on-request", approvalsReviewer: "user", excludeTurns: true })]);
  });

  it("Stop ends the turn and its command", async () => {
    const d = await boot({ script: "interrupt-shell" });
    const id = await d.session("acceptEdits");
    await d.prompt(id);
    await until(() => d.parts(id).some((p) => p.type === "tool_call" && p.status === "running"));
    await d.request({ type: "session.interrupt", sessionId: id });
    await d.idle(id);
    await until(() => d.parts(id).some((p) => p.type === "tool_call" && p.status === "stopped"));
    expect(d.sent("thread/backgroundTerminals/clean")).toEqual([{ threadId: id }]);
    expect(d.parts(id).some((p) => p.type === "turn_interrupted")).toBe(true);
    expect(d.events(id).some((p) => p.type === "tool_call" && p.shell === "background")).toBe(false);
  });

  it("a command that outlives its turn shows as background work until it ends", async () => {
    const d = await boot({ script: "bg-shell" });
    const id = await d.session("acceptEdits");
    await d.prompt(id);
    await until(() => d.parts(id).some((p) => p.type === "tool_call" && p.status === "done"));
    expect(d.events(id).some((p) => p.type === "tool_call" && p.shell === "background" && p.status === "running")).toBe(true);
    expect(d.events(id).some((p) => p.type === "session_state" && p.working)).toBe(true);
    await until(() => !d.events(id).filter((p) => p.type === "session_state").at(-1).working);
    expect(d.parts(id).find((p) => p.type === "tool_result")).toMatchObject({ output: "late\n", isError: false });
  });

  it("the output of a running command that printed nothing yet is empty, not an error", async () => {
    const d = await boot({ script: script([{ notify: true, method: "item/started", params: { item: { type: "commandExecution", id: "c1", status: "inProgress", command: "sleep 9" } } }]) });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect((await d.request({ type: "session.shellOutput", sessionId: id, toolUseId: "c1" })).result).toEqual({ output: "", truncated: false });
    expect(await d.request({ type: "session.shellOutput", sessionId: id, toolUseId: "other" })).toMatchObject({ type: "error", code: "no_output" });
  });

  it("bash mode runs the command and shows its output", async () => {
    const d = await boot({ script: "bash" });
    const id = await d.session();
    expect((await d.request({ type: "session.bash", sessionId: id, command: "echo from the user" })).type).toBe("reply");
    await until(() => d.parts(id).some((p) => p.type === "bash" && p.status === "done") && d.state(id) === "idle");
    expect(d.parts(id).find((p) => p.type === "bash")).toMatchObject({ command: "echo from the user", stdout: "from the user\n", exitCode: 0 });
  });

  it("a failed turn shows Codex's message and the session takes the next prompt", async () => {
    const d = await boot({ script: "fail,plain" });
    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    expect(d.parts(id).filter((p) => p.type === "notice").map((p) => p.text)).toEqual(["rate limit exceeded: Too many requests"]);
    expect(d.parts(id).find((p) => p.type === "turn_result")).toMatchObject({ isError: true });
    // A usage limit (the recording's) holds the queue.
    expect(d.events(id).some((p) => p.type === "limit_stop" && p.stopped)).toBe(true);
    await d.prompt(id);
    await until(() => d.parts(id).some((p) => p.type === "assistant_text"));
  });

  it("a question of Codex is answered and the turn goes on", async () => {
    const d = await boot({ script: "question" });
    const id = await d.session();
    await d.prompt(id);
    const q = await d.card(id, 1, "question");
    expect(q.questions).toEqual([{ question: "Red or blue?", header: "Colour", options: [{ label: "Red", description: "The colour red." }, { label: "Blue", description: "The colour blue." }], multiSelect: false }]);
    await d.request({ type: "question.respond", requestId: q.requestId, answers: { "Red or blue?": "Red" } });
    await d.idle(id);
    expect(d.answers()).toEqual([{ answers: { colour: { answers: ["Red"] } } }]);
  });

  it("a scheduled run's unanswered question gets the no-user message as the answer after the timeout", async () => {
    const d = await boot({ script: "question", scheduler: { everyMs: 50, now: () => Date.now() + 61_000 } });
    const { task } = (await d.request({ type: "schedule.create", task: { name: "nightly", prompt: "p", cwd: d.project, target: { kind: "main" }, schedule: { kind: "manual" }, engine: "codex", permissionTimeoutMinutes: 1 } })).result;
    await d.request({ type: "schedule.run", taskId: task.id });
    await until(() => d.answers().length > 0);
    expect(d.answers()).toEqual([{ answers: { colour: { answers: [expect.stringContaining("within 1 minute,")] } } }]);
  });

  it("a version 7 id with a Claude transcript opens as Claude, an unknown one does not reach Claude, version 4 is unchanged", async () => {
    const claude7 = "01a2ae61-37c6-7953-82d1-6cbd77bf7fea";
    const claude4 = "3f2b8c1a-9d4e-4f6a-8b2c-1e5d7a9c0b3f";
    const d = await boot({ transcripts: [claude7, claude4] });
    for (const id of [claude7, claude4]) expect((await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).result.session.engine).toBe("claude");
    const unknown = "01a2ae61-37c6-7953-82d1-000000000000";
    expect((await d.request({ type: "session.subscribe", sessionId: unknown, sinceSeq: 0 })).type).toBe("error");
    expect(d.asked).not.toContain(unknown);
    expect(d.log()).toEqual([]);
  });

  it("without the engine: no row, no create, no status, and a version 7 Claude id opens as before", async () => {
    const claude7 = "01a2ae61-37c6-7953-82d1-6cbd77bf7fea";
    const d = await boot({ codex: false, transcripts: [claude7] });
    expect((await d.list()).engines.map((e) => e.engine)).toEqual(["claude", "opencode"]);
    expect(await d.create()).toMatchObject({ type: "error", code: "bad_request", message: "no engine codex" });
    expect(await d.request({ type: "codex.status" })).toMatchObject({ type: "error", code: "unknown_type" });
    expect((await d.request({ type: "session.subscribe", sessionId: claude7, sinceSeq: 0 })).result.session.engine).toBe("claude");
  });
});

describe("Codex session after the process ended", () => {
  // A stubbed server: the answer of a process that is gone must not count.
  it("resumes again when the process ended while a resume was on its way", { tags: ["regression"] }, async () => {
    let handler!: { ended(err: Error): void };
    let release!: (v: unknown) => void;
    const calls: string[] = [];
    const server = {
      attach: (_: string, h: never) => ((handler = h), () => {}),
      running: () => true,
      closed: () => false,
      request: (method: string) => {
        calls.push(method);
        if (method === "thread/resume" && calls.length === 1) return new Promise((r) => (release = r));
        return Promise.resolve(method === "config/read" ? { config: { model: "m" } } : { data: [] });
      },
    };
    const session = new Session(tmpdir(), { engine: createCodexEngine(server as never) }, { id: "00000000-0000-7000-8000-000000000001" });
    const tick = () => new Promise((r) => setTimeout(r, 20));
    handler.ended(new Error("crash"));
    session.prompt("a");
    await tick();
    handler.ended(new Error("Codex was stopped"));
    release({});
    await tick();
    session.prompt("b");
    await tick();
    expect(calls.filter((c) => c !== "thread/list")).toEqual(["thread/resume", "thread/resume", "config/read", "turn/start"]);
  });
});
