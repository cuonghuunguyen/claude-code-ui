// @module-tag user-visible
// The permission gate of both OpenCode adapters (GH-1526): auto mode's decisions, the order of the replies, Stop, resync and the end of a run.
import { describe, expect, it } from "vitest";
import type { Part, PermissionMode } from "@claude-ui/protocol";
import type { Reply } from "../src/engine.ts";
import { blockCategory } from "../src/auto-mode-prompt.ts";
import type { AutoVerdict } from "../src/opencode-auto-mode.ts";
import { ANSWERED, createPermissionGate, type GateRef } from "../src/opencode-permission-gate.ts";
import type { Session, SessionOpts } from "../src/session.ts";

const allow: AutoVerdict = { kind: "allow" };
const block: AutoVerdict = { kind: "block", category: blockCategory("secrets")! };
const unsure: AutoVerdict = { kind: "ask", title: "Auto mode is unsure" };
const tick = () => new Promise((r) => setTimeout(r));

function rig() {
  /** What OpenCode got, and the notes and denials of the calls. */
  const log: string[] = [];
  const notices: string[] = [];
  const sends = new Map<string, { resolve: () => void; reject: (e: Error) => void }>();
  const runs = new Map<string, { verdict: (v: AutoVerdict) => void; signal: AbortSignal }>();
  const cards = new Map<string, (r: Reply) => unknown>();
  let mode: PermissionMode = "auto";
  let blocks = 0;
  const session = {
    id: "s",
    request: (a: { part: { id: string }; reply: (r: Reply) => unknown }) => cards.set(a.part.id, a.reply),
    pendingRequest: (id: string) => cards.get(id) && {},
    cancel: (id: string, message: string) => (cards.get(id)?.({ kind: "cancel", message }), cards.delete(id)),
  } as unknown as Session;
  const gate = createPermissionGate<GateRef>({
    session,
    opts: {} as SessionOpts,
    auto: {
      decide: (a, signal) => new Promise((verdict) => runs.set(a.requestId, { verdict, signal: signal! })),
      decides: () => true,
      stopped: () => false,
      blocked: () => void blocks++,
      label: () => {},
    },
    mode: () => mode,
    notice: (t) => notices.push(t),
    wire: {
      send: (a, decision) => {
        log.push(`${a.id} ${decision}`);
        return new Promise<void>((resolve, reject) => sends.set(a.id, { resolve, reject }));
      },
      note: (a) => log.push(`${a.id} note`),
      denied: (a) => log.push(`${a.id} denied`),
    },
  });
  const ref = (id: string, ocSession = "a"): GateRef => ({ id, ocSession, permission: "bash" });
  return {
    gate, log, notices, sends, runs, cards, ref,
    ask: (id: string, ocSession?: string) => gate.ask({ ...ref(id, ocSession), patterns: [], part: { type: "permission_request", id, requestId: id, toolUseId: id, tool: "Bash", input: {}, settled: false, at: 0 } as Part & { type: "permission_request" } }),
    verdict: async (id: string, v: AutoVerdict) => (runs.get(id)!.verdict(v), tick()),
    user: async (id: string, r: Reply) => (cards.get(id)!(r), cards.delete(id), tick()),
    ok: async (id: string) => (sends.get(id)!.resolve(), tick()),
    mode: (m: PermissionMode) => (mode = m),
    blocks: () => blocks,
  };
}

describe("OpenCode permission gate", () => {
  it("a block's reject waits for the sibling's allow in flight", async () => {
    const r = rig();
    r.ask("p1");
    r.ask("p2");
    await r.verdict("p2", block);
    await r.verdict("p1", allow);
    expect(r.log).toEqual(["p1 once"]);
    await r.ok("p1");
    expect(r.log).toEqual(["p1 once", "p2 note", "p2 denied", "p2 reject"]);
    expect(r.blocks()).toBe(1);
  });

  it("a block whose sibling is a card waits for the user; an ask of another session does not hold it", async () => {
    const r = rig();
    r.ask("p1");
    r.ask("p2");
    r.ask("other", "b");
    await r.verdict("p1", unsure);
    await r.verdict("p2", block);
    expect([r.log, [...r.cards.keys()]]).toEqual([[], ["p1"]]);
    await r.user("p1", { kind: "allow", decision: "allow" });
    await r.ok("p1");
    expect(r.log).toEqual(["p1 once", "p2 note", "p2 denied", "p2 reject"]);
  });

  it("the user's reject settles every held block; only an ordinary answer's failure is shown", async () => {
    const r = rig();
    for (const id of ["p1", "p2", "p3", "p4"]) r.ask(id, id === "p4" ? "b" : "a");
    await r.verdict("p2", block);
    await r.verdict("p3", block);
    await r.verdict("p1", unsure);
    await r.verdict("p4", unsure);
    await r.user("p1", { kind: "deny", message: "no" });
    await r.ok("p1");
    r.sends.get("p2")!.reject(new Error("not found"));
    await tick();
    r.sends.get("p3")!.reject(new Error("not found"));
    await tick();
    expect(r.log.filter((l) => l.endsWith("reject"))).toEqual(["p1 reject", "p2 reject", "p3 reject"]);
    expect(r.notices).toEqual([]);
    await r.user("p4", { kind: "allow", decision: "allow" });
    r.sends.get("p4")!.reject(new Error("boom"));
    await tick();
    expect(r.notices).toEqual(["Could not answer OpenCode: boom"]);
  });

  it("Stop aborts the run, drops the held block and rejects a reserved ask once", async () => {
    const r = rig();
    r.ask("p1");
    r.ask("p2");
    await r.verdict("p2", block);
    r.gate.reserve(r.ref("p3", "b"));
    r.gate.stop();
    expect(r.runs.get("p1")!.signal.aborted).toBe(true);
    await r.verdict("p1", unsure);
    r.gate.stop();
    expect([r.log, [...r.cards.keys()]]).toEqual([["p3 denied", "p3 reject"], []]);
  });

  it.each([["the block first", "p1", "p2"], ["the block last", "p2", "p1"]])("a resync that lists none of them drops the run and the held block (%s)", { tags: ["regression"] }, async (_n, held, other) => {
    const r = rig();
    r.ask("p1");
    r.ask("p2");
    await r.verdict(held, block);
    r.gate.settle(new Set());
    expect(r.runs.get(other)!.signal.aborted).toBe(true);
    await tick();
    expect([r.log, r.blocks()]).toEqual([[], 0]);
  });

  it("a resync keeps a listed ask, and its block still goes after the sibling", async () => {
    const r = rig();
    r.ask("p1");
    r.ask("p2");
    await r.verdict("p2", block);
    r.gate.settle(new Set(["p1", "p2"]));
    await r.verdict("p1", allow);
    await r.ok("p1");
    expect(r.log.at(-1)).toBe("p2 reject");
  });

  it("leaving Auto mode during the run or the hold shows the card: no note, no count", async () => {
    const r = rig();
    r.ask("p1");
    r.ask("p2");
    await r.verdict("p2", block);
    r.mode("default");
    await r.verdict("p1", block);
    expect([...r.cards.keys()]).toEqual(["p1"]);
    await r.user("p1", { kind: "allow", decision: "allow" });
    await r.ok("p1");
    expect([r.log, [...r.cards.keys()], r.blocks()]).toEqual([["p1 once"], ["p2"], 0]);
  });

  it("an ask answered in OpenCode while it is classified releases the held sibling", async () => {
    const r = rig();
    r.ask("p1");
    r.ask("p2");
    await r.verdict("p2", block);
    r.gate.answered("p1");
    await tick();
    expect(r.log).toEqual(["p2 note", "p2 denied", "p2 reject"]);
  });

  it("a reserved ask keeps a block held until it expires", async () => {
    const r = rig();
    r.gate.reserve(r.ref("p0"));
    r.ask("p1");
    await r.verdict("p1", block);
    expect(r.log).toEqual([]);
    r.gate.expire("p0", "no input");
    await r.ok("p0");
    expect(r.log).toEqual(["p0 denied", "p0 reject", "p1 note", "p1 denied", "p1 reject"]);
  });

  it.each([
    ["silent", "The inline task ended", true, []],
    ["with a reject", "The inline task ended", false, ["p1 reject"]],
    ["already answered", ANSWERED, false, []],
  ])("the end of a run voids its cards only (%s)", async (_n, why, silent, sent) => {
    const r = rig();
    r.ask("p1");
    r.ask("p2", "b");
    await r.verdict("p1", unsure);
    await r.verdict("p2", unsure);
    r.gate.endSession("a", why, silent);
    expect([r.log, [...r.cards.keys()]]).toEqual([sent, ["p2"]]);
  });
});
