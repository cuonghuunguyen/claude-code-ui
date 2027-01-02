// @module-tag user-visible
// The permission and Auto mode flow of both OpenCode adapters (GH-1526), without a process: a scripted server whose permission replies finish when the test says so.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Part, PermissionMode } from "@claude-ui/protocol";
import type { EngineSession, Reply } from "../src/engine.ts";
import type { OpenCodeServer } from "../src/opencode-server.ts";
import type { OneShotRequest } from "../src/opencode-oneshot.ts";
import type { Session, SessionOpts } from "../src/session.ts";

type Json = Record<string, any>;
const classifier = vi.hoisted(() => ({ run: undefined as unknown as (r: { text: string; signal: AbortSignal }) => Promise<string> }));
vi.mock("../src/opencode2-oneshot.ts", () => ({ oneShot2: (_c: unknown, r: OneShotRequest) => classifier.run(r) }));
const { createOpenCodeEngine } = await import("../src/opencode-engine.ts");
const { createOpenCode2Engine } = await import("../src/opencode2-engine.ts");

const ALLOW = "<block>no</block>";
const BLOCK = "<block>yes</block><category>secrets</category>";
const UNSURE = "<block>ask</block><reason>both plausible</reason>";
const ID = "ses_root";
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => void vi.stubEnv("XDG_CONFIG_HOME", mkdtempSync(join(tmpdir(), "perm-flow-"))));
afterEach(() => vi.unstubAllEnvs());

function rig(version: 1 | 2) {
  /** The permission replies OpenCode got, in order. `slow`: a reply to these asks finishes at `finish(id)`; `gone`: OpenCode answers 404. */
  const replies: string[] = [];
  const slow = new Map<string, () => void>();
  const gone = new Set<string>();
  const slowIds = new Set<string>();
  const reply = async (id: string, decision: string) => {
    replies.push(`${id} ${decision}`);
    if (gone.has(id)) throw new Error("permission request not found");
    if (slowIds.has(id)) await new Promise<void>((r) => slow.set(id, r));
  };
  /** The asks OpenCode lists at a resync. */
  let listed: Json[] = [];
  const handlers = new Set<{ event: (dir: string | undefined, p: { type: string; properties: Json }) => void; resync: () => void }>();
  const client = {
    agent: { list: async () => ({ data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] }) },
    config: { get: async () => [] },
    command: { list: async () => ({ data: [] }) },
    session: { update: async () => undefined, active: async () => ({ [ID]: {} }), get: async () => ({ id: ID, permissions: [] }), interrupt: async () => ({ interrupted: true }), inbox: { list: async () => [] } },
    form: { list: async () => ({ data: [] }) },
    permission: { reply: (i: Json) => reply(i.requestID, i.decision), request: { list: async () => ({ data: listed }) } },
    message: { list: async () => ({ data: [], cursor: {} }) },
  };
  const server = {
    request: async (path: string, r: Json = {}) => {
      const m = /^\/permission\/(.+)\/reply$/.exec(path);
      if (m) return reply(m[1]!, r.body.reply);
      if (path === "/permission") return listed;
      if (path === "/agent") return [{ name: "build", permission: [] }];
      if (path === "/session/status") return { [ID]: { type: "busy" } };
      if (path === "/question" || path === "/command" || path.endsWith("/message")) return [];
      return {};
    },
    client: async () => client,
    events: (h: never) => (handlers.add(h), () => handlers.delete(h)),
    streamReady: () => new Promise(() => {}),
    running: () => true,
  } as unknown as OpenCodeServer;
  const runs = new Map<string, { answer: (v: string) => void; signal: AbortSignal }>();
  classifier.run = (r) => new Promise<string>((answer) => runs.set(/echo (per_\d)/.exec(r.text.split("## Action")[1]!)![1]!, { answer, signal: r.signal }));

  const emitted: Part[] = [];
  const open = new Map<string, { part: Json; reply: (r: Reply) => void }>();
  let run: EngineSession;
  const session = {
    id: ID,
    cwd: "/p",
    emit: (p: Part) => emitted.push(p),
    currentState: () => "running",
    setState: () => {},
    isLive: () => true,
    transcript: () => [],
    pendingCount: () => open.size,
    info: () => ({ permissionModes: ["config", "default", "acceptEdits", "auto", "dontAsk"] }),
    request: (a: { part: Json; reply: (r: Reply) => void }) => open.set(a.part.id, a),
    pendingRequest: (id: string) => open.get(id)?.part,
    cancel: (id: string, message: string) => (open.get(id)?.reply({ kind: "cancel", message }), open.delete(id)),
    interruptPending: () => [...open].forEach(([id, a]) => (a.reply({ kind: "interrupt" }), open.delete(id))),
  } as unknown as Session;
  const opts = { permissionMode: "auto" } as SessionOpts;
  const o = { autoModel: () => "fake/m" };
  run = version === 1 ? createOpenCodeEngine(server, { ...o, oneShot: (r) => classifier.run(r) }).open(session, opts) : createOpenCode2Engine(server, o).open(session, opts);

  run.begin();

  const asked = (id: string): Json =>
    version === 1
      ? { id, sessionID: ID, permission: "bash", patterns: [`echo ${id}`], always: ["echo *"], metadata: { command: `echo ${id}` }, tool: { callID: `call_${id}` } }
      : { id, sessionID: ID, action: "shell", resources: [`echo ${id}`], save: ["echo *"], source: { type: "tool", id: `call_${id}` } };
  const emit = (type: string, properties: Json) => handlers.forEach((h) => h.event("/p", { type, properties }));
  return {
    run, replies, runs, gone, slowIds,
    finish: (id: string) => slow.get(id)!(),
    /** OpenCode asks; the classifier runs for each. */
    ask: async (...ids: string[]) => {
      for (const id of ids) {
        if (version === 1) emit("message.part.updated", { part: { id: `prt_${id}`, type: "tool", sessionID: ID, messageID: "msg_1", callID: `call_${id}`, tool: "bash", state: { status: "running", input: { command: `echo ${id}` }, time: { start: 1 } } } });
        else (emit("session.tool.input.started", { sessionID: ID, assistantMessageID: "msg_1", id: `call_${id}`, name: "shell" }), emit("session.tool.called", { sessionID: ID, assistantMessageID: "msg_1", id: `call_${id}`, input: { command: `echo ${id}` } }));
        emit("permission.asked", asked(id));
      }
      await vi.waitFor(() => expect(ids.every((id) => runs.has(id))).toBe(true));
    },
    verdict: async (id: string, v: string) => (runs.get(id)!.answer(v), tick()),
    user: async (id: string, r: Reply) => (open.get(id)!.reply(r), open.delete(id), tick()),
    cards: () => [...open.keys()],
    /** The event stream reconnected; OpenCode lists these asks. Ends once the daemon applied the read. */
    resync: async (...ids: string[]) => {
      listed = ids.map(asked);
      handlers.forEach((h) => h.resync());
      await (run as unknown as { resync: () => Promise<void> }).resync(); // the read in flight
      await tick();
    },
    mode: (m: PermissionMode) => run.setPermissionMode(m),
    failures: () => emitted.filter((p) => p.type === "notice" && p.id.includes("answer_failed")),
    denial: (id: string) => emitted.filter((p): p is Extract<Part, { type: "tool_call" }> => p.type === "tool_call" && p.toolUseId === `call_${id}`).at(-1)?.denial,
  };
}

describe.each([1, 2] as const)("OpenCode %i permission flow", (version) => {
  it("a block's reject waits until the allow of its sibling has finished", async () => {
    const r = rig(version);
    r.slowIds.add("per_1");
    await r.ask("per_1", "per_2");
    await r.verdict("per_2", BLOCK);
    await r.verdict("per_1", ALLOW);
    expect(r.replies).toEqual(["per_1 once"]);
    r.finish("per_1");
    await tick();
    expect(r.replies).toEqual(["per_1 once", "per_2 reject"]);
  });

  it("the user's reject of a sibling settles every held block of the session without a failure notice", async () => {
    const r = rig(version);
    await r.ask("per_1", "per_2", "per_3");
    await r.verdict("per_2", BLOCK);
    await r.verdict("per_3", BLOCK);
    await r.verdict("per_1", UNSURE);
    (r.gone.add("per_2"), r.gone.add("per_3")); // OpenCode's cascade
    await r.user("per_1", { kind: "deny", message: "no" });
    expect(r.replies).toEqual(["per_1 reject", "per_2 reject", "per_3 reject"]);
    expect(r.denial("per_2")).toMatchObject({ by: "classifier", reason: "[Secrets]" });
    expect(r.failures()).toEqual([]);
  });

  it("Stop drops the running classifier and the held block: no reply, no note, no card", async () => {
    const r = rig(version);
    await r.ask("per_1", "per_2");
    await r.verdict("per_2", BLOCK);
    await r.run.interrupt();
    expect(r.runs.get("per_1")!.signal.aborted).toBe(true);
    await r.verdict("per_1", UNSURE);
    expect([r.replies, r.cards(), r.denial("per_2")]).toEqual([[], [], undefined]);
  });

  it.each([["the block first", "per_1", "per_2"]])("a resync that no longer lists the asks drops the running classifier and the held block (%s)", async (_n, block, other) => {
    const r = rig(version);
    await r.ask("per_1", "per_2");
    await r.verdict(block, BLOCK);
    await r.resync();
    expect(r.runs.get(other)!.signal.aborted).toBe(true);
    await r.verdict(other, UNSURE);
    expect([r.replies, r.cards(), r.denial(block)]).toEqual([[], [], undefined]);
  });

  it("a resync that lists the asks keeps them: the block still goes after its sibling", async () => {
    const r = rig(version);
    await r.ask("per_1", "per_2");
    await r.verdict("per_2", BLOCK);
    await r.resync("per_1", "per_2");
    await r.verdict("per_1", ALLOW);
    expect(r.replies).toEqual(["per_1 once", "per_2 reject"]);
  });

  it("leaving Auto mode during the classifier run shows the card, whatever the verdict", async () => {
    const r = rig(version);
    await r.ask("per_1");
    await r.mode("default");
    await r.verdict("per_1", BLOCK);
    expect([r.replies, r.cards()]).toEqual([[], ["per_1"]]);
  });

  it("leaving Auto mode while a block is held shows its card once its sibling is answered", async () => {
    const r = rig(version);
    await r.ask("per_1", "per_2");
    await r.verdict("per_2", BLOCK);
    await r.verdict("per_1", UNSURE);
    await r.mode("default");
    expect(r.cards()).toEqual(["per_1"]);
    await r.user("per_1", { kind: "allow", decision: "allow" });
    expect([r.replies, r.cards(), r.denial("per_2")]).toEqual([["per_1 once"], ["per_2"], undefined]);
  });
});
