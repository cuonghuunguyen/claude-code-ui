// @module-tag user-visible
// OpenCode background subagent (GH-1014, docs/spec.md "Background subagents"): the live card and `working()` against a scripted OpenCode server, no process.
import { describe, expect, it, vi } from "vitest";
import type { Part } from "@claude-ui/protocol";
import { createOpenCodeEngine } from "../src/opencode-engine.ts";
import type { Session, SessionOpts } from "../src/session.ts";
import type { OpenCodeServer } from "../src/opencode-server.ts";
import type { OpenCodeShells, ShellEvent } from "../src/opencode-shells.ts";

type Payload = { type: string; properties: Record<string, any> };

function rig(shells?: OpenCodeShells) {
  const handlers = new Set<{ event: (d: string | undefined, p: Payload) => void; resync: () => void }>();
  const emit = (p: Payload) => handlers.forEach((h) => h.event("/p", p));
  const request = vi.fn(async (path: string, _r?: { body?: unknown }) => (path === "/agent" || path === "/command" || path.endsWith("/message") ? [] : path === "/config" ? {} : undefined));
  const server = {
    request,
    events: (h: never) => (handlers.add(h), () => handlers.delete(h)),
    streamReady: async () => {},
  } as unknown as OpenCodeServer;
  const emitted: Part[] = [];
  const states: string[] = [];
  const asks: Record<string, any>[] = [];
  const cancelled: string[] = [];
  const session = { id: "ses_parent", cwd: "/p", emit: (p: Part) => emitted.push(p), currentState: () => "idle", setState: (s: string) => states.push(s), request: (a: { part: Record<string, any> }) => asks.push(a.part), isLive: () => true, pendingCount: () => 0, pendingRequest: (id: string) => asks.find((a) => a.id === id && !cancelled.includes(id)), cancel: (id: string) => cancelled.push(id) } as unknown as Session;
  const run = createOpenCodeEngine(server, { shells }).open(session, { permissionMode: "default" } as SessionOpts);
  run.begin();
  const call = (status: string, extra: Record<string, unknown> = {}) =>
    emit({ type: "message.part.updated", properties: { part: { id: "prt_t", type: "tool", sessionID: "ses_parent", messageID: "msg_p", callID: "call_bg", tool: "task", state: { status, input: { description: "dig" }, metadata: { sessionId: "ses_kid", ...extra }, time: { start: 1, ...(status === "completed" && { end: 2 }) } } } } });
  const cards = () => emitted.filter((p) => p.type === "subagent").map((p) => (p as { status: string }).status);
  return { run, emit, call, cards, states, asks, cancelled, server: { request }, emitted };
}

describe("OpenCode background subagent", () => {
  it("the card runs and the session is working after the call returns; the child's idle ends the card and clears working", () => {
    const t = rig();
    t.call("running");
    t.call("completed", { background: true });
    expect(t.cards().at(-1)).toBe("running");
    expect(t.run.working()).toBe(true);
    t.emit({ type: "session.idle", properties: { sessionID: "ses_kid" } });
    expect(t.cards().at(-1)).toBe("done");
    expect(t.run.working()).toBe(false);
    expect(t.states).toEqual(["idle"]); // the clients drop `working`
  });

  it("an aborted child ends the card stopped, a failed child error; a foreground task's child changes nothing", () => {
    const stopped = rig();
    stopped.call("completed", { background: true });
    stopped.emit({ type: "session.error", properties: { sessionID: "ses_kid", error: { name: "MessageAbortedError" } } });
    expect(stopped.cards().at(-1)).toBe("stopped");
    const failed = rig();
    failed.call("completed", { background: true });
    failed.emit({ type: "session.error", properties: { sessionID: "ses_kid", error: { name: "APIError", data: { message: "x" } } } });
    expect(failed.cards().at(-1)).toBe("error");
    const fg = rig();
    fg.call("completed");
    fg.emit({ type: "session.idle", properties: { sessionID: "ses_kid" } });
    expect(fg.cards()).toEqual(["done"]);
    expect(fg.run.working()).toBe(false);
    expect(fg.states).toEqual([]);
  });

  it("a permission ask of a background child names the subagent; it is cancelled when the child ends, and a leftover ask of an ended child is not asked again", () => {
    const t = rig();
    t.call("completed", { background: true });
    const ask = (id: string) => t.emit({ type: "permission.asked", properties: { id, sessionID: "ses_kid", permission: "bash", patterns: ["ls"], always: [], metadata: { command: "ls" } } });
    ask("per_1");
    expect(t.asks).toHaveLength(1);
    expect(t.asks[0]!.title).toBe('Background subagent "dig" asks to use Bash');
    t.emit({ type: "session.error", properties: { sessionID: "ses_kid", error: { name: "MessageAbortedError" } } });
    expect(t.cancelled).toEqual(["per_1"]);
    ask("per_2"); // OpenCode keeps listing the aborted child's ask
    expect(t.asks).toHaveLength(1);
  });

  it("Stop on the idle session aborts OpenCode's session while a background subagent runs, and does nothing otherwise", async () => {
    const t = rig();
    await t.run.interrupt();
    const aborts = () => (t.server.request as ReturnType<typeof vi.fn>).mock.calls.filter(([path]) => path === "/session/ses_parent/abort");
    expect(aborts()).toHaveLength(0);
    t.call("completed", { background: true });
    await t.run.interrupt();
    expect(aborts()).toHaveLength(1);
  });
});

describe("OpenCode 1 Run in background of a Bash call (GH-1242)", () => {
  /** A fake relay side: the engine's `shells` seam, with the events the watch would send. */
  function fakeShells() {
    const subs = new Set<(id: string, e: ShellEvent) => void>();
    const calls: string[] = [];
    const shells = {
      watch: (cb: (id: string, e: ShellEvent) => void) => (subs.add(cb), () => subs.delete(cb)),
      move: (id: string) => (calls.push(`move ${id}`), id === "call_sh"),
      kill: (id: string) => (calls.push(`kill ${id}`), true),
      isMoved: () => false,
      output: () => ({ output: "tick\ndone\n", truncated: false }),
      info: () => ({ command: "sleep 9; echo done", out: "/t/call_sh.out" }),
      close: () => {},
      serverEnv: () => ({}),
    } as unknown as OpenCodeShells;
    return { shells, calls, send: (id: string, e: ShellEvent) => subs.forEach((cb) => cb(id, e)) };
  }
  const bash = (t: ReturnType<typeof rig>, status: string, output?: string) =>
    t.emit({ type: "message.part.updated", properties: { part: { id: "prt_b", type: "tool", sessionID: "ses_parent", messageID: "msg_p", callID: "call_sh", tool: "bash", state: { status, input: { command: "sleep 9; echo done" }, ...(output && { output }), time: { start: 1, ...(status === "completed" && { end: 2 }) } } } } });
  const card = (t: ReturnType<typeof rig>) => t.emitted.filter((p) => p.type === "tool_call").at(-1) as Record<string, unknown>;

  it("Run in background signals the relay; the card becomes a running background shell, its end sets the card and sends a hidden end notice that starts a turn; Kill and output go to the shells", async () => {
    const f = fakeShells();
    const t = rig(f.shells);
    t.emit({ type: "message.updated", properties: { info: { id: "msg_p", role: "assistant", sessionID: "ses_parent" } } });
    bash(t, "running");
    // No relay registered yet: no button, nothing to move.
    expect(card(t)).not.toHaveProperty("shell");
    expect(await t.run.backgroundShell("call_sh")).toBe(false);
    f.send("call_sh", { kind: "ready" });
    expect(card(t)).toMatchObject({ status: "running", shell: "foreground" });
    expect(await t.run.backgroundShell("call_sh")).toBe(true);
    expect(f.calls).toEqual(["move call_sh"]);
    expect(card(t)).toMatchObject({ status: "running", shell: "background" });
    bash(t, "completed", "tick\n\nCommand running in background with ID: call_sh. Output is being written to: /t/call_sh.out\n");
    expect(card(t)).toMatchObject({ status: "running", shell: "background" });
    expect(await t.run.shellOutput("call_sh")).toEqual({ output: "tick\ndone\n", truncated: false });
    expect(await t.run.stopShell("call_sh")).toBe(true);
    expect(f.calls).toContain("kill call_sh");
    t.server.request.mockClear();
    f.send("call_sh", { kind: "ended", exit: 0 });
    expect(card(t)).toMatchObject({ status: "done", exitCode: 0, shell: "background" });
    // The model learns it: one hidden synthetic text part, no user bubble.
    await vi.waitFor(() => expect(t.server.request.mock.calls.some(([path]) => String(path).endsWith("/prompt_async"))).toBe(true));
    const post = t.server.request.mock.calls.find(([path]) => String(path).endsWith("/prompt_async"))![1] as { body: { parts: { type: string; text: string; synthetic?: boolean }[] } };
    expect(post.body.parts).toHaveLength(1);
    expect(post.body.parts[0]).toMatchObject({ type: "text", synthetic: true });
    expect(post.body.parts[0]!.text).toContain("<task-id>call_sh</task-id>");
    expect(post.body.parts[0]!.text).toContain("completed (exit code 0)");
    expect(t.emitted.some((p) => p.type === "user_text")).toBe(false);
    // A shell that is not running any more cannot be moved or killed.
    expect(await t.run.backgroundShell("call_sh")).toBe(false);
    expect(await t.run.stopShell("call_sh")).toBe(false);
  });
});
