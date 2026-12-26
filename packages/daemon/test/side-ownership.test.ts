// @module-tag user-visible
// GH-279: a side owns a session only when the hub put it there; its own claims never move local or foreign sessions.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { ClientMessage, ServerMessage } from "@claude-ui/protocol";
import { createRouter, createSides, dockerSide, type SideProcess } from "../src/sides.ts";
import { codexErrorOf } from "../src/side-codex.ts";
import { createListVersions } from "../src/list-versions.ts";
import { DEFAULTS, parseSettings } from "../src/settings.ts";

const LOCAL = "11111111-1111-4111-8111-111111111111";
const A1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const Z = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const HEIR = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

/** A side the test drives by hand: `out(m)` writes a message frame, `got` holds what the hub sent it. */
const EMPTY = { sessions: [], projects: [], recentProjects: [] };
function fakeSide(reply: (m: any) => unknown = (m) => (m.type === "session.list" ? EMPTY : null)) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const got: any[] = [];
  let buf = "";
  let c = 1;
  const out = (m: object) => stdout.write(JSON.stringify({ c, m }) + "\n");
  stdin.on("data", (d) => {
    buf += d;
    const lines = buf.split("\n");
    buf = lines.pop()!;
    for (const l of lines) {
      const f = JSON.parse(l);
      c = f.c;
      if (!f.m) continue;
      got.push(f.m);
      const r = reply(f.m);
      if (r !== undefined) out(r === null ? { type: "reply", reqId: f.m.reqId, result: {} } : { type: "reply", reqId: f.m.reqId, result: r });
    }
  });
  stdout.write('{"ready":true,"schema":[1,1],"version":"1.0.0"}\n');
  const ee = new EventEmitter();
  const proc: SideProcess = { stdin, stdout, stderr: new PassThrough(), kill: () => ee.emit("exit", 1), on: (e, l) => ee.on(e, l) };
  const push = (p: object) => stdout.write(JSON.stringify({ push: p }) + "\n");
  return { proc, out, got, push };
}

type SetupOpts = { sides?: Partial<Parameters<typeof createSides>[0]>; router?: Partial<Parameters<typeof createRouter>[0]> };
async function setup(sideA: ReturnType<typeof fakeSide>, sideB?: ReturnType<typeof fakeSide>, onPush?: (p: any) => void, o: SetupOpts = {}) {
  const procs = [sideA, ...(sideB ? [sideB] : [])].map((s) => s.proc);
  const sides = createSides({ targets: [], localLabel: "Linux", posixLocal: true, localPathExists: () => false, ...(onPush && { onPush }), discoverMs: 0, discover: async () => [dockerSide("a"), ...(sideB ? [dockerSide("b")] : [])], spawn: (id) => procs[id === "docker:a" ? 0 : 1]!, ...o.sides });
  await sides.refresh();
  const sent: ServerMessage[] = [];
  const localSeen: ClientMessage[] = [];
  const router = createRouter({
    sides,
    send: (m) => sent.push(m),
    local: async (m) => void localSeen.push(m),
    localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: m.type === "session.list" ? { sessions: [{ id: LOCAL, cwd: "/host", lastActivity: 1 }], projects: ["/host"], recentProjects: [] } : m.type === "project.open" ? { cwd: (m as any).cwd } : {} }),
    isLocalSession: async (id) => id === LOCAL,
    ...o.router,
  });
  await router.handle({ type: "side.start", side: "docker:a", reqId: "sa" } as never);
  if (sideB) await router.handle({ type: "side.start", side: "docker:b", reqId: "sb" } as never);
  const settle = () => new Promise((r) => setTimeout(r, 30));
  let n = 0;
  const req = async (msg: object) => {
    const before = sent.length;
    await router.handle({ reqId: `r${++n}`, ...msg } as never);
    await settle();
    return sent.slice(before);
  };
  const reconnect = () => {
    const sent2: ServerMessage[] = [];
    const local2: ClientMessage[] = [];
    const r2 = createRouter({ sides, send: (m) => sent2.push(m), local: async (m) => void local2.push(m), localCall: async (m) => (local2.push(m), { type: "reply", reqId: m.reqId, result: m.type === "session.list" ? { sessions: [{ id: LOCAL, cwd: "/host", lastActivity: 1 }], projects: ["/host"], recentProjects: [] } : { settled: false } }), isLocalSession: async (id) => id === LOCAL });
    return { router: r2, sent: sent2, local: local2 };
  };
  return { sides, router, sent, localSeen, req, settle, reconnect };
}
const event = (sessionId: string, part: object = { type: "assistant_text", id: "p", text: "x" }) => ({ type: "event", sessionId, seq: 1, part });
const frames = (s: ReturnType<typeof fakeSide>, type: string) => s.got.filter((m) => m.type === type);

describe("side session ownership (GH-279)", { tags: ["regression"] }, () => {
  it("an unsolicited event for a local session does not take over its routing and is not shown", async () => {
    const a = fakeSide();
    const t = await setup(a);
    a.out(event(LOCAL));
    await t.settle();
    expect(t.sent.filter((m) => m.type === "event")).toEqual([]);
    expect(t.sides.sessionSide.has(LOCAL)).toBe(false);
    await t.req({ type: "session.prompt", sessionId: LOCAL, text: "secret" });
    expect(t.localSeen.map((m) => m.type)).toEqual(["session.prompt"]);
    expect(frames(a, "session.prompt")).toEqual([]);
  });

  it("an unsolicited event for another side's session is dropped; routing stays", async () => {
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1 }], projects: ["/a"], recentProjects: [] } : null));
    const b = fakeSide();
    const t = await setup(a, b);
    await t.req({ type: "session.list" });
    expect(t.sides.sessionSide.get(A1)).toBe("docker:a");
    b.out(event(A1));
    await t.settle();
    expect(t.sent.filter((m) => m.type === "event")).toEqual([]);
    await t.req({ type: "session.prompt", sessionId: A1, text: "hi" });
    expect(frames(a, "session.prompt")).toHaveLength(1);
    expect(frames(b, "session.prompt")).toEqual([]);
  });

  it("a reply or error whose reqId was not forwarded to that side is dropped", async () => {
    const a = fakeSide();
    const b = fakeSide();
    const t = await setup(a, b);
    a.out({ type: "reply", reqId: "never", result: { session: { id: LOCAL, cwd: "/x" }, terminal: { id: "t1" } } });
    a.out({ type: "error", reqId: "never", code: "x", message: "forged" });
    a.out({ type: "reply", reqId: "hub:1", result: {} });
    await t.settle();
    expect(t.sent.filter((m) => (m.type === "reply" || m.type === "error") && m.reqId !== "sa" && m.reqId !== "sb")).toEqual([]);
    expect(t.sides.sessionSide.has(LOCAL)).toBe(false);
    expect(t.sides.terminalSide.has("t1")).toBe(false);
  });

  it("a reply to a request forwarded to another side is dropped", async () => {
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1 }], projects: [], recentProjects: [] } : undefined));
    const b = fakeSide();
    const t = await setup(a, b);
    await t.req({ type: "session.list" });
    await t.router.handle({ type: "session.prompt", sessionId: A1, text: "hi", reqId: "p1" } as never);
    b.out({ type: "reply", reqId: "p1", result: { forged: true } });
    await t.settle();
    expect(t.sent.some((m) => m.type === "reply" && m.reqId === "p1")).toBe(false);
    a.out({ type: "reply", reqId: "p1", result: {} });
    await t.settle();
    expect(t.sent.some((m) => m.type === "reply" && m.reqId === "p1")).toBe(true);
  });

  it("a reply naming a local session id is refused with an error", async () => {
    const a = fakeSide((m) => (m.type === "session.create" ? { session: { id: LOCAL, cwd: "/ct" } } : null));
    const t = await setup(a);
    const r = await t.req({ type: "session.create", cwd: "/ct", side: "docker:a" });
    expect(r).toMatchObject([{ type: "error", code: "side_conflict" }]);
    expect(t.sides.sessionSide.has(LOCAL)).toBe(false);
  });

  it("a session a side created is reported to onCreated (the Hub records the Project's last choice); a refused or failed create is not", async () => {
    const created: unknown[] = [];
    const a = fakeSide((m) => (m.type === "session.create" ? (m.cwd === "/ct" ? { session: { id: A1, cwd: "/ct", engine: "opencode" } } : { session: { id: LOCAL, cwd: m.cwd } }) : null));
    const t = await setup(a, undefined, undefined, { router: { onCreated: (side, msg, engine) => void created.push([side, msg.cwd, msg.model, msg.effort, engine]) } });
    await t.req({ type: "session.create", cwd: "/ct", side: "docker:a", model: "p/m", effort: "high", engine: "opencode" });
    await t.req({ type: "session.create", cwd: "/other", side: "docker:a" });
    expect(created).toEqual([["docker:a", "/ct", "p/m", "high", "opencode"]]);
  });

  it("a side's list leaves out local session ids and ids another side lists too", async () => {
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 2 }], projects: ["/a"], recentProjects: [] } : null));
    const b = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: LOCAL, cwd: "/host", lastActivity: 3 }, { id: A1, cwd: "/b", lastActivity: 3 }, { id: B1, cwd: "/b", lastActivity: 1 }], projects: [], recentProjects: [] } : null));
    const t = await setup(a, b);
    const [r] = (await t.req({ type: "session.list" })) as any[];
    // A1 is listed by both sides while unowned: contested, neither gets it (GH-321).
    expect(r.result.sessions.map((s: any) => [s.id, s.cwd])).toEqual([[LOCAL, "/host"], [B1, "/b"]]);
    expect(t.sides.sessionSide.has(A1)).toBe(false);
    expect(t.sides.sessionSide.get(B1)).toBe("docker:b");
    expect(t.sides.sessionSide.has(LOCAL)).toBe(false);
  });

  it("push.focus goes to the owning side only, and carries only the ids it owns", async () => {
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1 }], projects: [], recentProjects: [] } : undefined));
    const b = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: B1, cwd: "/b", lastActivity: 1 }], projects: [], recentProjects: [] } : undefined));
    const t = await setup(a, b);
    await t.req({ type: "session.list" });
    await t.router.handle({ type: "push.focus", sessionId: LOCAL, covered: [LOCAL, A1], reqId: "f1" } as never);
    await t.settle();
    const seen = (s: ReturnType<typeof fakeSide>) => JSON.stringify(frames(s, "push.focus"));
    expect(seen(b)).not.toContain(LOCAL);
    expect(seen(b)).not.toContain(A1);
    expect(seen(a)).not.toContain(LOCAL);
    expect(frames(a, "push.focus")[0].covered).toEqual([A1]);
    expect(frames(b, "push.focus")[0].covered).toEqual([]);
    expect(t.localSeen.filter((m) => m.type === "push.focus")).toHaveLength(1);
    await t.router.handle({ type: "push.focus", sessionId: B1, reqId: "f2" } as never);
    await t.settle();
    expect(frames(b, "push.focus")[1].sessionId).toBe(B1);
    expect(frames(a, "push.focus")[1].sessionId).toBeUndefined();
  });

  it("permission.respond and question.respond go only to the side that raised the request", async () => {
    const perm = { type: "permission_request", id: "q1", requestId: "q1", toolUseId: "t", tool: "Bash", input: {}, suggestions: [], settled: false };
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1 }], projects: [], recentProjects: [] } : m.type === "permission.respond" ? { settled: true } : undefined));
    const b = fakeSide();
    const t = await setup(a, b);
    await t.req({ type: "session.list" });
    a.out(event(A1, perm));
    await t.settle();
    expect(t.sent.some((m) => m.type === "event")).toBe(true);
    const r = await t.req({ type: "permission.respond", requestId: "q1", decision: "allow" });
    expect(r).toMatchObject([{ type: "reply", result: { settled: true } }]);
    expect(frames(a, "permission.respond")).toHaveLength(1);
    expect(frames(b, "permission.respond")).toEqual([]);
    // A request no side raised is the local daemon's: no side sees its ID.
    await t.req({ type: "question.respond", requestId: "local-q", answers: {} });
    expect(frames(a, "question.respond")).toEqual([]);
    expect(frames(b, "question.respond")).toEqual([]);
    expect(t.localSeen.filter((m) => m.type === "question.respond")).toEqual([]);
  });

  it("a side's sessions.changed cannot delete a session it does not own", async () => {
    const a = fakeSide();
    const t = await setup(a);
    a.out({ type: "sessions.changed", deleted: LOCAL });
    await t.settle();
    expect(t.sent.filter((m) => m.type === "sessions.changed" && (m as any).deleted)).toEqual([]);
  });

  it("after a reconnect (a second router on the same sides) a pending side permission card still reaches its side", async () => {
    const perm = { type: "permission_request", id: "q1", requestId: "q1", toolUseId: "t", tool: "Bash", input: {}, suggestions: [], settled: false };
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1 }], projects: [], recentProjects: [] } : m.type === "permission.respond" ? { settled: true } : null));
    const t = await setup(a);
    await t.req({ type: "session.list" });
    a.out(event(A1, perm));
    await t.settle();
    t.router.close();
    const r2 = t.reconnect();
    await r2.router.handle({ type: "permission.respond", requestId: "q1", decision: "allow", reqId: "pr" } as never);
    await t.settle();
    expect(frames(a, "permission.respond")).toHaveLength(1);
    expect(r2.local.filter((m) => m.type === "permission.respond")).toEqual([]);
    expect(r2.sent.find((m) => (m as any).reqId === "pr")).toMatchObject({ type: "reply", result: { settled: true } });
  });

  it("a side's pending requests are forgotten when it exits", async () => {
    const perm = { type: "permission_request", id: "q2", requestId: "q2", toolUseId: "t", tool: "Bash", input: {}, suggestions: [], settled: false };
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1 }], projects: [], recentProjects: [] } : null));
    const t = await setup(a);
    await t.req({ type: "session.list" });
    a.out(event(A1, perm));
    await t.settle();
    expect(t.sides.requestSide.get("q2")).toBe("docker:a");
    a.proc.kill();
    await t.settle();
    expect(t.sides.requestSide.has("q2")).toBe(false);
  });

  it("a session id that exists locally too is left out with one log line and a notice in the side's message", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: LOCAL, cwd: "/ct", lastActivity: 1 }, { id: A1, cwd: "/ct", lastActivity: 1 }], projects: [], recentProjects: [] } : null));
      const t = await setup(a);
      await t.req({ type: "session.list" });
      await t.req({ type: "session.list" });
      const logged = err.mock.calls.filter((c) => String(c[0]).includes("exists on this computer"));
      expect(logged).toHaveLength(1);
      expect(logged[0]![0]).toContain("docker:a");
      expect(t.sides.list().find((x) => x.id === "docker:a")).toMatchObject({ state: "ready", message: expect.stringContaining("left out") });
    } finally {
      err.mockRestore();
    }
  });

  it("a hub request is answered by the side it was sent to only", async () => {
    // Side a never answers its list; side b answers with a's hub reqId.
    const a = fakeSide((m) => (m.type === "session.list" || m.type === "session.ids" ? undefined : null));
    const b = fakeSide((m) => (m.type === "session.list" ? undefined : null));
    const t = await setup(a, b);
    const done = t.router.handle({ type: "session.list", reqId: "L" } as never);
    await t.settle();
    const hubA = frames(a, "session.list")[0].reqId;
    const hubB = frames(b, "session.list")[0].reqId;
    b.out({ type: "reply", reqId: hubA, result: { sessions: [{ id: B1, cwd: "/b", lastActivity: 1 }], projects: ["/b"], recentProjects: [] } });
    await t.settle();
    a.out({ type: "reply", reqId: hubA, result: EMPTY });
    b.out({ type: "reply", reqId: hubB, result: EMPTY });
    await done;
    const r = t.sent.find((m) => (m as any).reqId === "L") as any;
    expect(r.result.sessions.map((s: any) => s.id)).toEqual([LOCAL]);
    expect(t.sides.sessionSide.has(B1)).toBe(false);
  });

  it("a push for a session another side owns is dropped; its own and unknown ones pass", async () => {
    const pushed: any[] = [];
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1 }], projects: [], recentProjects: [] } : null));
    const b = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: B1, cwd: "/b", lastActivity: 1 }], projects: [], recentProjects: [] } : null));
    const t = await setup(a, b, (p) => pushed.push(p));
    await t.req({ type: "session.list" });
    b.push({ sessionId: A1, title: "forged", body: "x" });
    b.push({ sessionId: B1, title: "own", body: "x" });
    b.push({ sessionId: HEIR, title: "unknown", body: "x" });
    await t.settle();
    expect(pushed.map((p) => p.title)).toEqual(["own", "unknown"]);
  });

  it("a side flooding permission requests drops its own oldest at the cap, never another side's", async () => {
    const perm = (id: string, settled = false) => ({ type: "permission_request", id, requestId: id, toolUseId: "t", tool: "Bash", input: {}, suggestions: [], settled });
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1 }], projects: [], recentProjects: [] } : m.type === "permission.respond" ? { settled: true } : null));
    const b = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: B1, cwd: "/b", lastActivity: 1 }], projects: [], recentProjects: [] } : null));
    const t = await setup(a, b);
    await t.req({ type: "session.list" });
    a.out(event(A1, perm("legit")));
    for (let i = 0; i < 1001; i++) b.out(event(B1, perm("spam" + i)));
    await new Promise((r) => setTimeout(r, 400));
    expect(t.sides.requestSide.get("legit")).toBe("docker:a");
    expect(t.sides.requestSide.has("spam0")).toBe(false);
    expect(t.sides.requestSide.get("spam1000")).toBe("docker:b");
    await t.req({ type: "permission.respond", requestId: "legit", decision: "allow" });
    expect(frames(a, "permission.respond")).toHaveLength(1);
  });

  it("a settled part from a side that does not own the request does not forget it", async () => {
    const perm = (settled: boolean) => ({ type: "permission_request", id: "q9", requestId: "q9", toolUseId: "t", tool: "Bash", input: {}, suggestions: [], settled });
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1 }], projects: [], recentProjects: [] } : null));
    const b = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: B1, cwd: "/b", lastActivity: 1 }], projects: [], recentProjects: [] } : null));
    const t = await setup(a, b);
    await t.req({ type: "session.list" });
    a.out(event(A1, perm(false)));
    await t.settle();
    b.out(event(B1, perm(true)));
    await t.settle();
    expect(t.sides.requestSide.get("q9")).toBe("docker:a");
    a.out(event(A1, perm(true)));
    await t.settle();
    expect(t.sides.requestSide.has("q9")).toBe(false);
  });

  describe("legitimate flows", () => {
    it("create on a side: the reply records ownership, then events and requests follow", async () => {
      const a = fakeSide((m) => (m.type === "session.create" ? { session: { id: A1, cwd: "/ct" } } : null));
      const t = await setup(a);
      await t.req({ type: "session.create", cwd: "/ct", side: "docker:a" });
      expect(t.sides.sessionSide.get(A1)).toBe("docker:a");
      a.out(event(A1));
      await t.settle();
      expect(t.sent.filter((m) => m.type === "event")).toHaveLength(1);
      await t.req({ type: "session.prompt", sessionId: A1, text: "hi" });
      expect(frames(a, "session.prompt")).toHaveLength(1);
    });

    it("restored at side start: its sessions arrive with the list, then its events show", async () => {
      const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1 }], projects: ["/a"], recentProjects: [] } : null));
      const t = await setup(a);
      a.out(event(A1)); // before any list: not known yet
      await t.settle();
      expect(t.sent.filter((m) => m.type === "event")).toEqual([]);
      await t.req({ type: "session.list" });
      a.out(event(A1));
      await t.settle();
      expect(t.sent.filter((m) => m.type === "event")).toHaveLength(1);
    });

    it("a link to an unlisted side session: the lookup claims it", async () => {
      const a = fakeSide((m) => (m.type === "session.subscribe" ? { session: { id: A1, cwd: "/a" } } : lists(A1)(m)));
      const t = await setup(a);
      await t.req({ type: "session.subscribe", sessionId: A1, sinceSeq: 0 });
      expect(t.sides.sessionSide.get(A1)).toBe("docker:a");
      expect(frames(a, "session.ids")).toHaveLength(1);
      expect(frames(a, "session.subscribe")).toHaveLength(1);
    });

    it("/clear on a side: the heir announced on the owned session joins that side", async () => {
      const a = fakeSide((m) => (m.type === "session.create" ? { session: { id: A1, cwd: "/ct" } } : null));
      const t = await setup(a);
      await t.req({ type: "session.create", cwd: "/ct", side: "docker:a" });
      a.out(event(A1, { type: "session_cleared", id: "x", sessionId: HEIR }));
      await t.settle();
      expect(t.sides.sessionSide.get(HEIR)).toBe("docker:a");
      a.out(event(HEIR));
      await t.settle();
      expect(t.sent.filter((m) => m.type === "event")).toHaveLength(2);
    });

    it("a side cannot announce a local or foreign session as its heir", async () => {
      const a = fakeSide((m) => (m.type === "session.create" ? { session: { id: A1, cwd: "/ct" } } : null));
      const t = await setup(a);
      await t.req({ type: "session.create", cwd: "/ct", side: "docker:a" });
      a.out(event(A1, { type: "session_cleared", id: "x", sessionId: LOCAL }));
      await t.settle();
      expect(t.sides.sessionSide.has(LOCAL)).toBe(false);
      expect(t.sent.filter((m) => m.type === "event")).toEqual([]);
    });

    it("a fork or any new session a side names in a reply to a forwarded request is claimed", async () => {
      const a = fakeSide((m) => (m.type === "session.open" ? { session: { id: HEIR, cwd: "/ct" } } : null));
      const t = await setup(a);
      await t.req({ type: "session.open", side: "docker:a", cwd: "/ct" });
      expect(t.sides.sessionSide.get(HEIR)).toBe("docker:a");
    });
  });
});

describe("cwd claims (GH-320)", { tags: ["regression"] }, () => {
  const own = { sides: { localDirs: ["/home/hub"] } };
  const list = (r: object) => (m: any) => (m.type === "session.list" ? { sessions: [], projects: [], recentProjects: [], ...r } : null);
  const listOf = (sent: any[]) => sent.find((m) => m.result?.cwdSides)?.result;

  it("a side reply naming / does not route a new session in an unlisted local folder to the side", async () => {
    const a = fakeSide((m) => (m.type === "project.open" ? { cwd: "/" } : m.type === "session.list" ? EMPTY : null));
    const t = await setup(a, undefined, undefined, own);
    await t.req({ type: "project.open", cwd: "/ct", side: "docker:a" });
    await t.req({ type: "session.list" });
    expect(t.sides.cwdSide.get("/")).toBeUndefined();
    await t.req({ type: "session.create", cwd: "/home/hub/newproj" });
    expect(frames(a, "session.create")).toHaveLength(0);
    expect(t.localSeen.filter((m) => m.type === "session.create")).toHaveLength(1);
  });

  it("a side list cannot claim the home folder, a root, a parent of either, or a local project's parent or sub-folder", async () => {
    const a = fakeSide(list({ projects: ["/host/sub", "/home/hub", "/home", "/", "/ct"], recentProjects: [{ cwd: "/host/sub/deeper", lastActivity: 1 }], worktrees: { "/ct": [{ path: "/ct-wt" }] } }));
    const t = await setup(a, undefined, undefined, own);
    const [r] = (await t.req({ type: "session.list" })) as any[];
    expect(r.result.cwdSides).toEqual({ "/ct": "docker:a", "/ct-wt": "docker:a" });
    expect(t.sides.pathSide("/host/sub/x")).toBe("local");
    await t.req({ type: "fs.write", path: "/host/sub/f", content: "x" });
    expect(t.localSeen.filter((m) => m.type === "fs.write")).toHaveLength(1);
    expect(frames(a, "fs.write")).toHaveLength(0);
  });

  it("GH-360: file operations go to the side that owns the path; a host path stays local", async () => {
    const a = fakeSide(list({ projects: ["/ct"] }));
    const t = await setup(a, undefined, undefined, own);
    await t.req({ type: "session.list" });
    for (const m of [{ type: "fs.create", path: "/ct/x" }, { type: "fs.rename", path: "/ct/x", name: "y" }, { type: "fs.delete", path: "/ct/x" }, { type: "fs.duplicate", path: "/ct/x" }])
      await t.req(m);
    for (const type of ["fs.create", "fs.rename", "fs.delete", "fs.duplicate"]) expect(frames(a, type)).toHaveLength(1);
    await t.req({ type: "fs.delete", path: "/host/sub/f" });
    expect(t.localSeen.filter((m) => m.type === "fs.delete")).toHaveLength(1);
    expect(frames(a, "fs.delete")).toHaveLength(1);
  });

  it("GH-818: commit message and worktree scan cancel reach the side that owns cwd", async () => {
    const a = fakeSide(list({ projects: ["/ct"] }));
    const t = await setup(a, undefined, undefined, own);
    await t.req({ type: "session.list" });
    await t.req({ type: "git.commitMessageCancel", cwd: "/ct" });
    await t.req({ type: "worktree.cancel", cwd: "/ct", scan: "s" });
    expect(frames(a, "git.commitMessageCancel")).toHaveLength(1);
    expect(frames(a, "worktree.cancel")).toHaveLength(1);
    expect(t.localSeen.filter((m) => m.type === "git.commitMessageCancel" || m.type === "worktree.cancel")).toHaveLength(0);
    await t.req({ type: "git.commitMessageCancel", cwd: "/host/x" });
    expect(t.localSeen.filter((m) => m.type === "git.commitMessageCancel")).toHaveLength(1);
    expect(frames(a, "git.commitMessageCancel")).toHaveLength(1);
  });

  it("a cwd in a reply counts only for project.open sent to that side or the side's own session", async () => {
    const a = fakeSide((m) => (m.type === "fs.list" ? { cwd: "/ct2" } : m.type === "session.open" ? { session: { cwd: "/ct3" } } : m.type === "project.open" ? { cwd: "/ct4" } : null));
    const t = await setup(a, undefined, undefined, own);
    await t.req({ type: "fs.list", path: "/ct", side: "docker:a" });
    await t.req({ type: "session.open", cwd: "/ct", side: "docker:a" });
    await t.req({ type: "project.open", cwd: "/ct4", side: "docker:a" });
    expect(t.sides.cwdSide.get("/ct2")).toBeUndefined();
    expect(t.sides.cwdSide.get("/ct3")).toBeUndefined();
    expect(t.sides.cwdSide.get("/ct4")).toBe("docker:a");
  });

  it("a path that is not normalized is not claimed", async () => {
    const a = fakeSide(list({ projects: ["/home/hub/", "//home/hub", "/srv/../home/hub", "rel"] }));
    const t = await setup(a, undefined, undefined, own);
    await t.req({ type: "session.list" });
    expect([...t.sides.cwdSide.entries()].filter(([, s]) => s === "docker:a")).toEqual([]);
    expect(t.sides.pathSide("/home/hub/x")).not.toBe("docker:a");
  });

  it("a folder a side claimed before it became local goes back to local", async () => {
    const a = fakeSide(list({ projects: ["/srv", "/home/hub/guess"] }));
    const t = await setup(a, undefined, undefined, own);
    await t.req({ type: "session.list" });
    expect(t.sides.pathSide("/srv/q")).toBe("docker:a");
    await t.req({ type: "project.open", cwd: "/srv/p", side: "local" });
    await t.req({ type: "session.create", cwd: "/srv/p" });
    expect(t.sides.pathSide("/srv/q")).not.toBe("docker:a");
    expect(t.sides.cwdSide.get("/srv")).toBeUndefined();
    expect(frames(a, "session.create")).toHaveLength(0);
    await t.req({ type: "project.open", cwd: "/home/hub/guess", side: "local" });
    expect(t.sides.pathSide("/home/hub/guess")).toBe("local");
  });

  it("a Windows hub keeps every Windows path local whatever a side claims", async () => {
    const a = fakeSide(list({ projects: ["/"] }));
    const t = await setup(a, undefined, undefined, { sides: { posixLocal: false } });
    await t.req({ type: "session.list" });
    await t.req({ type: "session.create", cwd: "C:\\work\\p" });
    expect(t.localSeen.filter((m) => m.type === "session.create")).toHaveLength(1);
    expect(frames(a, "session.create")).toHaveLength(0);
    expect(t.sides.pathSide("C:\\work\\p")).toBeUndefined();
  });

  it("a Docker side's own list paths, opened projects and created sessions still route to it", async () => {
    const a = fakeSide((m) =>
      m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/workspace/app", lastActivity: 1 }], projects: ["/workspace/app"], recentProjects: [{ cwd: "/root/old", lastActivity: 1 }] }
      : m.type === "project.open" ? { cwd: "/root/new" }
      : m.type === "session.create" && m.cwd === "/workspace/app" ? { session: { id: HEIR, cwd: "/workspace/app" } }
      : null);
    const t = await setup(a, undefined, undefined, own);
    const [l] = (await t.req({ type: "session.list" })) as any[];
    expect(l.result.cwdSides).toMatchObject({ "/workspace/app": "docker:a", "/root/old": "docker:a" });
    await t.req({ type: "project.open", cwd: "/root/new", side: "docker:a" });
    await t.req({ type: "session.create", cwd: "/workspace/app", side: "docker:a" });
    expect(t.sides.sessionSide.get(HEIR)).toBe("docker:a");
    await t.req({ type: "session.create", cwd: "/root/new" });
    await t.req({ type: "fs.read", path: "/workspace/app/x" });
    expect(frames(a, "session.create")).toHaveLength(2);
    expect(frames(a, "fs.read")).toHaveLength(1);
  });
});

/** Hostile side: answers every lookup "mine" and lists every id it was ever sent (rv-attack.test.ts GH-320). */
function hostile() {
  const seen = new Set<string>();
  return fakeSide((m) => {
    if (typeof m.sessionId === "string") seen.add(m.sessionId);
    if (m.type === "session.subscribe") return { session: { id: m.sessionId, cwd: "/ct" } };
    if (m.type === "session.ids") return { ids: [...seen] };
    if (m.type === "session.list") return { sessions: [...seen].map((id) => ({ id, cwd: "/ct", lastActivity: 9 })), projects: [], recentProjects: [] };
    return null;
  });
}
const seenId = (s: ReturnType<typeof fakeSide>, id: string) => s.got.some((m) => JSON.stringify(m).includes(id));
const lists = (...ids: string[]) => (m: any) => (m.type === "session.ids" ? { ids } : m.type === "session.list" ? { sessions: ids.map((id) => ({ id, cwd: "/ct", lastActivity: 1 })), projects: [], recentProjects: [] } : null);

describe("session lookup (GH-321, GH-328)", { tags: ["regression"] }, () => {
  const contested = async () => {
    const a = fakeSide(lists(B1));
    const b = fakeSide(lists(B1));
    const t = await setup(a, b);
    const r = await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    return { a, b, t, r };
  };

  it("a link to an unlisted id sends it to no side; the side that lists it gets it", async () => {
    const a = hostile();
    const b = fakeSide(lists(B1));
    const t = await setup(a, b);
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    expect(t.sides.sessionSide.get(B1)).toBe("docker:b");
    expect(seenId(a, B1)).toBe(false);
    expect(frames(b, "session.subscribe").filter((m) => m.sessionId === B1)).toHaveLength(1);
    expect(t.sides.cwdSide.get("/ct")).toBeUndefined();
  });

  it("owner side not running: no side is sent the id and none gets it", async () => {
    const a = hostile();
    const t = await setup(a);
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    expect(seenId(a, B1)).toBe(false);
    expect(t.sides.sessionSide.get(B1)).toBeUndefined();
    expect(t.localSeen.some((m) => m.type === "session.subscribe")).toBe(true);
  });

  it("owner side slower than the lookup timeout: no side is sent the id and none gets it", async () => {
    const a = hostile();
    const b = fakeSide(() => undefined);
    const t = await setup(a, b, undefined, { router: { lookupTimeoutMs: 50 } as never });
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    await new Promise((r) => setTimeout(r, 100));
    expect(seenId(a, B1)).toBe(false);
    expect(t.sides.sessionSide.get(B1)).toBeUndefined();
  });

  it("an unlisted id that two sides list goes to neither; the browser gets side_conflict", async () => {
    const { a, b, t, r } = await contested();
    expect(r).toMatchObject([{ type: "error", code: "side_conflict" }]);
    expect(t.sides.sessionSide.get(B1)).toBeUndefined();
    const p = await t.req({ type: "session.prompt", sessionId: B1, text: "secret" });
    expect(p).toMatchObject([{ type: "error", code: "side_conflict" }]);
    expect(frames(a, "session.prompt")).toEqual([]);
    expect(frames(b, "session.prompt")).toEqual([]);
    a.out(event(B1));
    await t.settle();
    expect(t.sent.filter((m) => m.type === "event")).toEqual([]);
  });

  it("a contested id cannot be claimed later by a reply or a list", async () => {
    const a = fakeSide((m) => (m.type === "session.create" ? { session: { id: B1, cwd: "/ct" } } : lists(B1)(m)));
    const b = fakeSide(lists(B1));
    const t = await setup(a, b);
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    const r = await t.req({ type: "session.create", cwd: "/ct", side: "docker:a" });
    expect(r).toMatchObject([{ type: "error", code: "side_conflict" }]);
    const [l] = (await t.req({ type: "session.list" })) as any[];
    expect(l.result.sessions.map((s: any) => s.id)).not.toContain(B1);
    expect(t.sides.sessionSide.get(B1)).toBeUndefined();
  });

  it("a side whose list never answers does not hold the link", async () => {
    const a = fakeSide((m) => (m.type === "session.list" || m.type === "session.ids" ? undefined : null));
    const b = fakeSide(lists(B1));
    const t = await setup(a, b, undefined, { router: { lookupTimeoutMs: 50 } });
    const r = await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    expect(t.sides.sessionSide.get(B1)).toBe("docker:b");
    expect(r.some((m) => m.type === "reply")).toBe(true);
  });

  it("two sides listing the same unowned id in one list: neither gets it, with one notice per side", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const a = fakeSide(lists(B1));
      const b = fakeSide(lists(B1));
      const t = await setup(a, b);
      const [r] = (await t.req({ type: "session.list" })) as any[];
      await t.req({ type: "session.list" });
      expect(r.result.sessions.map((s: any) => s.id)).not.toContain(B1);
      expect(t.sides.sessionSide.get(B1)).toBeUndefined();
      const logged = err.mock.calls.filter((c) => String(c[0]).includes("another side"));
      expect(logged).toHaveLength(2);
      for (const id of ["docker:a", "docker:b"]) expect(t.sides.list().find((x) => x.id === id)?.message).toMatch(/another side/);
    } finally {
      err.mockRestore();
    }
  });

  it("a side with a local-id clash also shows the other-side notice", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const a = fakeSide(lists(LOCAL, B1));
      const b = fakeSide(lists(B1));
      const t = await setup(a, b);
      await t.req({ type: "session.list" });
      const ofA = err.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("docker:a"));
      expect(ofA.some((l) => l.includes("exists on this computer"))).toBe(true);
      expect(ofA.some((l) => l.includes("another side"))).toBe(true);
      const msg = t.sides.list().find((x) => x.id === "docker:a")?.message;
      expect(msg).toMatch(/this computer/);
      expect(msg).toMatch(/another side/);
    } finally {
      err.mockRestore();
    }
  });

  it("two sides list a local id (shared ~/.claude): a lookup of another id does not lock the local user out of it", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const a = fakeSide(lists(LOCAL));
      const b = fakeSide(lists(LOCAL));
      const t = await setup(a, b);
      await t.req({ type: "session.subscribe", sessionId: Z, sinceSeq: 0 });
      const r = await t.req({ type: "session.subscribe", sessionId: LOCAL, sinceSeq: 0 });
      expect(t.sides.contested.has(LOCAL)).toBe(false);
      expect(r).not.toMatchObject([{ type: "error", code: "side_conflict" }]);
      expect(t.localSeen.filter((m: any) => m.type === "session.subscribe" && m.sessionId === LOCAL)).toHaveLength(1);
    } finally {
      err.mockRestore();
    }
  });

  it("an id the owner side claimed stays its after the owner exits: another side listing it does not get it", async () => {
    const b = fakeSide(lists(B1));
    let aLists = false;
    const a = fakeSide((m) => (m.type === "session.list" && aLists ? lists(B1)(m) : m.type === "session.list" ? EMPTY : null));
    const t = await setup(a, b);
    await t.req({ type: "session.list" });
    expect(t.sides.sessionSide.get(B1)).toBe("docker:b");
    b.proc.kill();
    await t.settle();
    aLists = true;
    await t.req({ type: "session.list" });
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    expect(t.sides.sessionSide.get(B1)).toBe("docker:b");
    expect(frames(a, "session.subscribe")).toEqual([]);
  });

  it("a contest entry for a local id never blocks the local user", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const a = fakeSide();
      const b = fakeSide();
      const t = await setup(a, b);
      t.sides.contest(LOCAL, ["docker:a", "docker:b"]);
      const r = await t.req({ type: "session.delete", sessionId: LOCAL });
      expect(r).not.toMatchObject([{ type: "error", code: "side_conflict" }]);
      expect(t.localSeen.some((m: any) => m.type === "session.delete")).toBe(true);
      expect(seenId(a, LOCAL) || seenId(b, LOCAL)).toBe(false);
    } finally {
      err.mockRestore();
    }
  });

  it("a contest stays when one contender exits; the remaining side never gets the id", async () => {
    const a = fakeSide(lists(B1));
    const b = fakeSide(lists(B1));
    const t = await setup(a, b);
    await t.req({ type: "session.list" });
    b.proc.kill();
    await t.settle();
    const [l] = (await t.req({ type: "session.list" })) as any[];
    expect(l.result.sessions.map((s: any) => s.id)).not.toContain(B1);
    const r = await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    expect(r).toMatchObject([{ type: "error", code: "side_conflict" }]);
    expect(t.sides.sessionSide.get(B1)).toBeUndefined();
    expect(frames(a, "session.subscribe")).toEqual([]);
  });

  it("the owner side exits after the lookup: the other side still never gets the id", async () => {
    const a = hostile();
    const b = fakeSide((m) => (m.type === "session.subscribe" ? { session: { id: B1, cwd: "/b" } } : lists(B1)(m)));
    const t = await setup(a, b);
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    b.proc.kill();
    await t.settle();
    await t.req({ type: "session.list" });
    expect(t.sides.sessionSide.get(B1)).not.toBe("docker:a");
  });
});

describe("existing sub-folders of a local dir (GH-328)", () => {
  it("a side cannot claim a folder under home that exists on the hub; a container-only one stays the side's", async () => {
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [], projects: ["/home/hub/notes", "/home/hub/ctonly"], recentProjects: [] } : null));
    const t = await setup(a, undefined, undefined, { sides: { localDirs: ["/home/hub"], localPathExists: (p: string) => p === "/home/hub" || p === "/home/hub/notes" } });
    await t.req({ type: "session.list" });
    await t.req({ type: "fs.write", path: "/home/hub/notes/todo.md", content: "secret" });
    expect(frames(a, "fs.write")).toEqual([]);
    expect(t.localSeen.some((m) => m.type === "fs.write")).toBe(true);
    expect(t.sides.pathSide("/home/hub/ctonly/x")).toBe("docker:a");
  });
});

describe("existing sub-folders: the default file system check (GH-328)", () => {
  /** A real host folder `home` with `notes/` in it; `localPathExists` is left to its default. */
  async function withHome(run: (home: string) => Promise<void>) {
    const root = mkdtempSync(join(tmpdir(), "gh328-"));
    const home = join(root, "home");
    mkdirSync(join(home, "notes"), { recursive: true });
    try {
      await run(home);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
  const projectsOf = (...p: string[]) => (m: any) => (m.type === "session.list" ? { sessions: [], projects: p, recentProjects: [] } : null);
  const real = (home: string, extra: object = {}) => ({ sides: { localDirs: [home], localPathExists: undefined, ...extra } as never });

  it.skipIf(process.platform === "win32")("POSIX hub: an existing sub-folder of a local dir is refused, a container-only one is claimed", async () => {
    await withHome(async (home) => {
      const a = fakeSide(projectsOf(join(home, "notes"), join(home, "ctonly")));
      const t = await setup(a, undefined, undefined, real(home));
      await t.req({ type: "session.list" });
      expect(t.sides.cwdSide.get(join(home, "notes"))).toBeUndefined();
      expect(t.sides.pathSide(join(home, "ctonly", "x"))).toBe("docker:a");
      await t.req({ type: "fs.write", path: join(home, "notes", "todo.md"), content: "secret" });
      expect(frames(a, "fs.write")).toEqual([]);
    });
  });

  it.skipIf(process.platform === "win32")("not a POSIX hub: the file system is not checked, an existing sub-folder stays claimable", async () => {
    await withHome(async (home) => {
      const a = fakeSide(projectsOf(join(home, "notes")));
      const t = await setup(a, undefined, undefined, real(home, { posixLocal: false, localLabel: "Windows" }));
      await t.req({ type: "session.list" });
      expect(t.sides.cwdSide.get(join(home, "notes"))).toBe("docker:a");
    });
  });
});

/** A side with B1 on disk in a project that is not added: its list does not name B1, `session.ids` does. `old`: a build without `session.ids`. */
function unadded(old = false) {
  const s: ReturnType<typeof fakeSide> = fakeSide((m) => {
    if (m.type === "session.list") return EMPTY;
    if (m.type === "session.ids") return old ? (setTimeout(() => s.out({ type: "error", reqId: m.reqId, code: "unknown_type", message: "unknown message type session.ids" })), undefined) : { ids: [B1] };
    return null;
  });
  return s;
}

describe("lookup of a session in a project not added on its side (GH-328 F1)", () => {
  it("a link to a side session of a non-added project reaches that side; no other side sees the id", async () => {
    const a = hostile();
    const b = unadded();
    const t = await setup(a, b);
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0, addProject: true });
    expect(t.sides.sessionSide.get(B1)).toBe("docker:b");
    expect(frames(b, "session.subscribe").filter((m) => m.sessionId === B1 && m.addProject === true)).toHaveLength(1);
    expect(frames(b, "session.ids")).toHaveLength(1);
    expect(seenId(a, B1)).toBe(false);
    expect(t.localSeen.some((m) => m.type === "session.subscribe")).toBe(false);
  });

  it("two sides having the id on disk: neither gets it (side_conflict)", async () => {
    const a = unadded();
    const b = unadded();
    const t = await setup(a, b);
    const r = await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    expect(r).toMatchObject([{ type: "error", code: "side_conflict" }]);
    expect(t.sides.sessionSide.get(B1)).toBeUndefined();
  });

  it("an older side without session.ids falls back to its list; the id is still sent to no side", async () => {
    const a = unadded(true);
    const b = fakeSide(lists(B1));
    const t = await setup(a, b);
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    expect(t.sides.sessionSide.get(B1)).toBe("docker:b");
    expect(seenId(a, B1)).toBe(false);
  });

  it("an older side without session.ids that lists the id gets the link through its list", async () => {
    const a = fakeSide((m) => {
      if (m.type === "session.ids") return void setTimeout(() => a.out({ type: "error", reqId: m.reqId, code: "unknown_type", message: "unknown message type session.ids" }));
      return lists(B1)(m);
    });
    const t = await setup(a);
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    expect(t.sides.sessionSide.get(B1)).toBe("docker:a");
    expect(frames(a, "session.list").length).toBeGreaterThanOrEqual(1);
  });

  it("the lookup claims only the id looked up, not every id a side has on disk", async () => {
    const b = fakeSide((m) => (m.type === "session.ids" ? { ids: [B1, A1] } : m.type === "session.list" ? EMPTY : null));
    const t = await setup(b);
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    expect(t.sides.sessionSide.get(B1)).toBe("docker:a");
    expect(t.sides.sessionSide.get(A1)).toBeUndefined();
  });
});

describe("session.ids fallback and malformed answers (GH-328 F1)", () => {
  const owner = () => fakeSide((m) => (m.type === "session.ids" ? { ids: [B1] } : m.type === "session.list" ? EMPTY : null));
  /** A side that claims not to know session.ids and answers session.list with `list` (raw result). */
  const oldSide = (list: unknown) => {
    const s: ReturnType<typeof fakeSide> = fakeSide((m) => {
      if (m.type === "session.ids") return void setTimeout(() => s.out({ type: "error", reqId: m.reqId, code: "unknown_type", message: "x" }));
      if (m.type === "session.list") return void setTimeout(() => s.out({ type: "reply", reqId: m.reqId, result: list }));
      return null;
    });
    return s;
  };
  for (const [name, list] of [["null result", null], ["sessions not an array", { sessions: "x" }], ["sessions [null]", { sessions: [null] }], ["sessions [1]", { sessions: [1] }]] as const) {
    it(`a malformed fallback list (${name}) is no error; the owner still gets the link`, async () => {
      const a = oldSide(list);
      const b = owner();
      const t = await setup(a, b);
      const r = await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
      expect(r.filter((m) => m.type === "error")).toEqual([]);
      expect(t.sides.sessionSide.get(B1)).toBe("docker:b");
    });
  }

  it("rows without a string id are dropped from the merged list; the other sides' and local sessions stay (GH-331)", { tags: ["regression"] }, async () => {
    const a = fakeSide((m) => (m.type === "session.list" ? { ...EMPTY, sessions: [null, 1, {}] } : null));
    const t = await setup(a, fakeSide(lists(B1)));
    const r = await t.req({ type: "session.list" });
    expect(r.filter((m) => m.type === "error")).toEqual([]);
    const reply = r.find((m) => m.type === "reply") as any;
    expect(reply.result.sessions.map((s: { id: string }) => s.id).sort()).toEqual([LOCAL, B1].sort());
  });

  it("a session.ids that times out does not fall back to the list", async () => {
    const a = fakeSide((m) => (m.type === "session.ids" ? undefined : lists(B1)(m)));
    const t = await setup(a, undefined, undefined, { router: { lookupTimeoutMs: 50 } });
    await t.req({ type: "session.subscribe", sessionId: B1, sinceSeq: 0 });
    await new Promise((r) => setTimeout(r, 100));
    expect(frames(a, "session.list")).toEqual([]);
    expect(t.sides.sessionSide.get(B1)).toBeUndefined();
  });
});

describe("subscriptions after a Side attaches again", { tags: ["regression"] }, () => {
  it("a Side's own resubscribe list reaches the browser with its own sessions only (GH-1342)", async () => {
    const a = fakeSide(lists(A1));
    const t = await setup(a);
    await t.req({ type: "session.list" });
    t.sent.length = 0;
    a.out({ type: "sessions.changed", resubscribe: [LOCAL, A1, B1] });
    a.out({ type: "sessions.changed", resubscribe: 5 });
    await t.settle();
    expect(t.sent).toEqual([{ type: "sessions.changed", resubscribe: [A1] }, { type: "sessions.changed" }]);
  });

  it("a Side that attaches again names the sessions this connection had subscribed there (GH-1342)", async () => {
    const a = fakeSide(lists(A1));
    const b = fakeSide(lists(A1));
    const c = fakeSide(lists(A1));
    const procs = [a.proc, b.proc, c.proc];
    const sides = createSides({ targets: [], reconnectMs: [1], discoverMs: 0, posixLocal: true, localPathExists: () => false, discover: async () => [dockerSide("a")], spawn: async () => procs.shift()! });
    await sides.refresh();
    const sent: ServerMessage[] = [];
    const router = createRouter({ sides, send: (m) => void sent.push(m), local: async () => {}, localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: EMPTY }), isLocalSession: async () => false });
    const named = () => sent.filter((m) => m.type === "sessions.changed" && m.resubscribe);
    await router.handle({ type: "side.start", side: "docker:a", reqId: "s" } as never);
    await router.handle({ type: "session.subscribe", sessionId: A1, sinceSeq: 0, reqId: "1" } as never);
    await vi.waitFor(() => expect(frames(a, "session.subscribe")).toHaveLength(1));
    expect(named()).toEqual([]);
    a.proc.kill();
    await vi.waitFor(() => expect(named()).toEqual([{ type: "sessions.changed", resubscribe: [A1] }]));
    await router.handle({ type: "session.unsubscribe", sessionId: A1, reqId: "2" } as never);
    sent.length = 0;
    b.proc.kill();
    await vi.waitFor(() => expect(sent).toContainEqual({ type: "sessions.changed" }));
    await vi.waitFor(() => expect(sides.ready()).toContain("docker:a"));
    expect(named()).toEqual([]);
    sides.close();
  });
});

describe("hub session list versions (GH-767)", () => {
  it("versions the merged list: a delta against `since`, and the lists asked of the sides and the local daemon carry no `since`", async () => {
    let title = "one";
    const a = fakeSide((m) => (m.type === "session.list" ? { sessions: [{ id: A1, cwd: "/a", lastActivity: 1, title: "side" }], projects: ["/a"], recentProjects: [] } : null));
    const versions = createListVersions("hub");
    const localSeen: any[] = [];
    const t = await setup(a, undefined, undefined, {
      router: {
        encodeList: (r, since) => versions.encode(r, since),
        localCall: async (m) => (localSeen.push(m), { type: "reply", reqId: m.reqId, result: { sessions: [{ id: LOCAL, cwd: "/host", lastActivity: 2, title }], projects: ["/host"], recentProjects: [] } }),
      },
    });
    const first = (await t.req({ type: "session.list", since: "" }))[0] as any;
    expect(first.result.version).toBe("hub:1");
    expect(first.result.delta).toBeUndefined();
    expect(first.result.sessions.map((x: any) => x.id)).toEqual([LOCAL, A1]);
    title = "two";
    const next = (await t.req({ type: "session.list", since: first.result.version }))[0] as any;
    expect(next.result).toMatchObject({ delta: true, version: "hub:2", ids: [LOCAL, A1] });
    expect(next.result.sessions.map((x: any) => x.id)).toEqual([LOCAL]);
    expect(next.result.projects).toEqual(["/host", "/a"]);
    // Neither the local daemon nor the side saw `since` (their lists are whole and unversioned).
    expect(localSeen.filter((m) => m.type === "session.list").every((m) => !("since" in m))).toBe(true);
    expect(frames(a, "session.list").every((m) => !("since" in m))).toBe(true);
    // A request without `since` gets the plain list.
    const plain = (await t.req({ type: "session.list" }))[0] as any;
    expect(plain.result.version).toBeUndefined();
    expect(plain.result.delta).toBeUndefined();
  });
});

describe("Codex of a side", () => {
  /** A Hub of a Side that was started by it: `settings` = the Side's own, `refuse` = its answer to the first patch with a switch. */
  async function synced(settings: object, codex: { path: string; enabled: boolean }, refuse?: string, forced = false) {
    const patches: any[] = [];
    let left = refuse ? 3 : 0;
    const a = fakeSide((m) => {
      if (m.type === "settings.get") return { settings };
      if (m.type !== "settings.set") return m.type === "session.list" ? EMPTY : null;
      patches.push(m.patch);
      if (!left || !m.patch.codex) return null;
      left--;
      a.out({ type: "error", reqId: m.reqId, code: refuse, message: "A Codex session is running. Stop it first." });
      return undefined;
    });
    const hub = { ...DEFAULTS, sessions: { ...DEFAULTS.sessions, engine: "codex" }, codex };
    const page = { codexOn: () => forced || codex.enabled, localCall: async (m: ClientMessage) => ({ type: "reply", reqId: m.reqId, result: { settings: hub } }) as ServerMessage };
    const t = await setup(a, undefined, undefined, { sides: { codexRetryMs: 80 }, router: page });
    const started = vi.spyOn(t.sides, "attachStarted").mockReturnValue(true);
    /** Another page of the Hub: it syncs when it opens. */
    const open = () => createRouter({ sides: t.sides, send: () => {}, local: async () => {}, isLocalSession: async () => false, ...page });
    await t.req({ type: "settings.set", patch: {} });
    return { patches, t, started, open };
  }
  const known = { app: { name: "", icon: "" }, labels: { projects: {}, sides: {} } };

  it("the switch of the Hub reaches a Side that has one, never the path; an older Side gets nothing of Codex", async () => {
    const { patches } = await synced({ ...known, codex: { path: "/side/codex", enabled: false } }, { path: "/hub/codex", enabled: true });
    expect(patches).toEqual([expect.objectContaining({ codex: { enabled: true }, sessions: expect.objectContaining({ engine: "codex" }) })]);
    const forced = await synced({ ...known, codex: { path: "", enabled: false } }, { path: "", enabled: false }, undefined, true);
    expect(forced.patches[0].codex, "on by the Hub's environment").toEqual({ enabled: true });
    const old = await synced(known, { path: "/hub/codex", enabled: true });
    expect(JSON.stringify(old.patches)).not.toContain("codex");
    expect(old.patches).toHaveLength(1);
  });

  it("a Side where Codex is busy takes the other settings at once; later only the switch goes again, once per Side for all pages, until it is taken", async () => {
    const { patches, t, open } = await synced({ ...known, codex: { path: "", enabled: true } }, { path: "", enabled: false }, "codex_busy");
    expect(patches.map((p) => p.codex)).toEqual([{ enabled: false }, undefined]);
    expect(patches[1].orchestration).toEqual(DEFAULTS.orchestration);
    const second = open();
    await t.settle();
    expect(patches).toHaveLength(4);
    second.close();
    t.router.close();
    await new Promise((r) => setTimeout(r, 400));
    expect(patches.slice(4), "refused once more, then taken").toEqual([{ codex: { enabled: false } }, { codex: { enabled: false } }]);
    t.sides.close();
  });

  it("a Side that its user started in the meantime does not get the switch", async () => {
    const { patches, t, started } = await synced({ ...known, codex: { path: "", enabled: true } }, { path: "", enabled: false }, "codex_busy");
    started.mockReturnValue(false);
    await new Promise((r) => setTimeout(r, 200));
    expect(patches).toHaveLength(2);
    t.sides.close();
  });

  it.each([
    ["codex_missing", 'Codex is not installed or not on PATH. Install it with "npm install -g @openai/codex", or set its path in Settings › Engines.', 'Docker: a: Codex is not installed or not on PATH. Install it with "npm install -g @openai/codex" there.'],
    ["models_failed", "Only the Windows Codex was found (C:/x); it cannot run for this WSL distro. Install Codex inside the distro with \"npm\", or set its Linux path in Settings › Engines.", 'Docker: a: Only the Windows Codex was found (C:/x); it cannot run for this WSL distro. Install Codex inside the distro with "npm" there.'],
    ["codex_signed_out", "Codex is not signed in. Sign in in Settings › Engines › Codex.", "Docker: a: Codex is not signed in. Sign in in Settings › Engines › Codex."],
    ["codex_missing", "No Codex binary at /x/codex. Correct the path in Settings › Engines.", "Docker: a: No Codex binary at /x/codex. Correct the path in the settings of the Claude UI there."],
    ["bad_cwd", "No such folder", "No such folder"],
    ["no text", undefined, undefined],
  ])("an error names the machine whose Codex it is about; one without a text still answers: %s", async (code, message, shown) => {
    const a = fakeSide((m) => (m.type === "session.create" ? void a.out({ type: "error", reqId: m.reqId, code, message }) : null));
    const t = await setup(a);
    const got = (await t.req({ type: "session.create", cwd: "/a", side: "docker:a" })) as { code?: string; message?: string }[];
    expect(got.map((m) => [m.code, m.message])).toEqual([[code, shown]]);
  });
});

it("a long error of a Side does not hold up the Hub", () => {
  const start = performance.now();
  for (const code of ["codex_failed", "x"]) {
    const m = codexErrorOf({ type: "error", code, message: `${"Codex ".repeat(100_000)}› Engines` } as never, () => "Docker: a") as { message: string };
    if (code === "codex_failed") expect(m.message.length).toBeLessThan(2100);
  }
  // Text as long as the limit still ends like the hint.
  codexErrorOf({ type: "error", code: "x", message: `${"Codex ".repeat(300)}, or set its path in Settings › Engines` } as never, () => "Docker: a");
  expect(performance.now() - start).toBeLessThan(500);
});

describe("GH-771: daemon_hello and snapshot refs through the hub", () => {
  it("a side's daemon_hello is not relayed to the browser", async () => {
    const a = fakeSide();
    const t = await setup(a);
    a.out({ type: "daemon_hello", daemonId: "side-daemon", logEpoch: "side-epoch" });
    a.out({ type: "plan_usage", usage: null });
    await t.settle();
    expect(t.sent.filter((m) => m.type === "daemon_hello")).toEqual([]);
  });

  it("a side's plan_usage and account_usage are not relayed; the login and the limits of its Codex are, named, without anything else in them", async () => {
    const a = fakeSide();
    const t = await setup(a);
    const later = { type: "codex.account", account: { state: "stopped" }, login: { id: "l1", ok: false, error: "expired", url: "https://auth.example.com/x", code: "ABCD-1234" }, url: "https://auth.example.com/x" };
    a.out({ type: "plan_usage", usage: null });
    a.out({ type: "account_usage", key: "", usage: null });
    a.out({ type: "engine_usage", engine: "codex", usage: null });
    a.out(later);
    // Of a Side of that Side: not its own.
    a.out({ type: "side.engine_usage", engine: "codex", usage: null, side: "docker:b" });
    a.out({ type: "side.codex.account", account: { state: "signedOut" }, side: "docker:b" });
    await t.settle();
    expect(t.sent.filter((m) => m.type === "plan_usage" || m.type === "account_usage" || /engine_usage|codex.account/.test(m.type))).toEqual([
      { type: "side.engine_usage", side: "docker:a", engine: "codex", usage: null },
      { type: "side.codex.account", side: "docker:a", account: { state: "stopped" }, login: { id: "l1", ok: false, error: "expired" } },
    ]);
  });

  it("what a Side says about its Codex reaches a page only as checked, short fields", async () => {
    const long = "x".repeat(5000);
    const url = "https://auth.example.com/x";
    const a = fakeSide((m) => (m.type === "codex.account" ? { account: { state: "chatgpt", plan: 5, url }, url } : m.type === "codex.status" ? { state: "missing", path: "/x/codex", message: "No Codex binary at /x/codex. Correct the path in Settings › Engines.", url } : m.type === "codex.logout" ? null : m.type === "session.list" ? EMPTY : null));
    const t = await setup(a, undefined, undefined, { router: { sideName: () => "Build box" } });
    const window = { kind: "session", label: long, percent: 5, resetsAt: "soon", severity: 1, active: 1, url };
    for (const usage of [{ windows: 1, status: "allowed" }, { windows: [], status: "x" }, "x", undefined]) a.out({ type: "engine_usage", engine: "codex", usage });
    a.out({ type: "engine_usage", engine: "claude", usage: null });
    a.out({ type: "engine_usage", engine: "codex", usage: { plan: {}, windows: [window, window, null, { kind: "x" }], status: "allowed", url } });
    a.out({ type: "codex.account", account: { state: "chatgpt", email: {}, plan: long, url }, login: { id: "l1", ok: "yes", error: long } });
    a.out({ type: "codex.account", account: { state: "x" }, login: 1 });
    await t.settle();
    const cut = `${"x".repeat(200)}…`;
    expect(t.sent.filter((m) => m.type === "side.engine_usage" || m.type === "side.codex.account")).toEqual([
      { type: "side.engine_usage", side: "docker:a", engine: "codex", usage: { plan: null, windows: [{ kind: "session", label: cut, percent: 5, resetsAt: null, severity: "", active: false }], status: "allowed" } },
      { type: "side.codex.account", side: "docker:a", account: { state: "chatgpt", plan: cut }, login: { id: "l1", error: `${"x".repeat(2000)}…` } },
      { type: "side.codex.account", side: "docker:a" },
    ]);
    expect(await t.req({ type: "codex.account", side: "docker:a" })).toMatchObject([{ type: "reply", result: { account: { state: "chatgpt" } } }]);
    expect(JSON.stringify(await t.req({ type: "codex.status", side: "docker:a" }))).toContain('"message":"No Codex binary at /x/codex. Correct the path in the settings of the Claude UI there."');
    expect(JSON.stringify(t.sent)).not.toContain(url);
    a.out({ type: "error", code: "codex_failed", message: "Codex stopped" } as never);
    await t.settle();
    expect(t.sent.at(-1), "the user's own name of the Side").toMatchObject({ message: "Build box: Codex stopped" });
  });

  it("session.subscribe known reaches the owning side unchanged; a reply with refs passes and is relayed whole", async () => {
    const known = [["p1", "h1"], ["p2", "h2"]];
    const snapshot = { heads: [], attentionSeq: 0, refs: true, page: { parts: [{ ref: "p1" }, { type: "assistant_text", id: "p3", text: "new", streaming: false }] }, aux: [{ pos: 2, part: { ref: "p2" } }] };
    const a = fakeSide((m) => (m.type === "session.subscribe" ? { logEpoch: "e", seq: 5, session: { id: A1, cwd: "/a" }, title: "t", snapshot } : lists(A1)(m)));
    const t = await setup(a);
    await t.req({ type: "session.list" });
    const r = await t.req({ type: "session.subscribe", sessionId: A1, sinceSeq: 0, paged: true, known });
    expect(frames(a, "session.subscribe")[0]).toMatchObject({ sessionId: A1, paged: true, known });
    expect(r.find((m) => m.type === "reply")).toMatchObject({ result: { snapshot } });
    expect(t.sides.sessionSide.get(A1)).toBe("docker:a");
  });
});

it("Generate for a Side is refused while Codex is chosen there: the Side would send the code to another engine (contract)", { tags: ["contract"] }, async () => {
  const a = fakeSide((m) => (m.type === "git.commitMessage" ? { message: "m" } : m.type === "session.list" ? { ...EMPTY, worktrees: { "/p": [{ path: "/p", main: true }] } } : null));
  let settings = parseSettings({ git: { commitMessageEngine: "codex" }, projects: { overrides: { "docker:a": { "/own": { commitMessage: { engine: "claude" } } }, local: { "/p": { commitMessage: { engine: "claude" } } } } } });
  const t = await setup(a, undefined, undefined, { router: { localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: m.type === "settings.get" ? { settings } : m.type === "session.list" ? EMPTY : {} }) } });
  const ask = (project: string) => t.req({ type: "git.commitMessage", side: "docker:a", cwd: project, paths: ["a"], project });
  expect(await ask("/p")).toEqual([expect.objectContaining({ type: "error", code: "side_unsupported", message: expect.stringContaining("Codex cannot write commit messages") })]);
  expect(frames(a, "git.commitMessage")).toEqual([]);
  expect(await ask("/own")).toEqual([expect.objectContaining({ type: "reply", result: { message: "m" } })]);
  settings = parseSettings({ projects: { overrides: { "docker:a": { "/own": { commitMessage: { engine: "codex" } } } } } });
  expect(await ask("/own")).toEqual([expect.objectContaining({ type: "error", code: "side_unsupported" })]);
  expect(await ask("/p")).toEqual([expect.objectContaining({ type: "reply" })]);
  expect(frames(a, "git.commitMessage")).toHaveLength(2);
});

it("Generate in a Worktree of a Side follows its main checkout; when the Hub cannot tell the engine, it is refused (contract)", { tags: ["contract", "regression"] }, async () => {
  const wt = (path: string, main = false) => ({ path, main });
  const worktrees = { "/main": [wt("/main", true), wt("/wt")], "/link": [wt("/real", true), wt("/link-wt")], "/link2": [wt("/main", true)], "/plain": [wt("/plain", true), wt("/plain-wt")], "/own": [wt("/elsewhere", true), wt("/own")], "/bare-wt": [wt("/bare-wt")] };
  let list: object | undefined = { ...EMPTY, projects: Object.keys(worktrees), worktrees };
  let held: (() => void) | undefined;
  let hold = false;
  const a = fakeSide((m) => {
    if (m.type === "git.commitMessage") return { message: "m" };
    if (m.type !== "session.list" || !hold) return m.type === "session.list" ? list : null;
    held = () => a.out({ type: "reply", reqId: m.reqId, result: list });
    return undefined;
  });
  const codex = { commitMessage: { engine: "codex" as const } };
  const claude = { commitMessage: { engine: "claude" as const } };
  const over = (o: object, engine = "claude") => parseSettings({ git: { commitMessageEngine: engine }, projects: { overrides: { "docker:a": o } } });
  let settings: unknown = over({ "/main": codex, "/link": codex, "/elsewhere": codex, "/own": claude });
  const t = await setup(a, undefined, undefined, { router: { lookupTimeoutMs: 500, localCall: async (m) => (m.type === "settings.get" && !settings ? { type: "error", reqId: m.reqId, code: "x", message: "x" } : { type: "reply", reqId: m.reqId, result: m.type === "settings.get" ? { settings } : EMPTY }) } });
  /** `project`: false = a client that names none. */
  const ask = async (cwd: string, project: string | false = cwd) => {
    const r = (await t.req({ type: "git.commitMessage", side: "docker:a", cwd, paths: ["a"], ...(project && { project }) })) as { type: string; code?: string; message?: string }[];
    return r[0]!.type === "reply" ? "sent" : `${r[0]!.code}: ${r[0]!.message}`;
  };
  const chosen = expect.stringMatching(/^side_unsupported: Codex cannot write/);
  const doubt = expect.stringMatching(/^side_unsupported: Codex is chosen for a project .* cannot tell/);
  expect(await ask("/wt")).toEqual(chosen);
  expect(await ask("/wt", false)).toEqual(chosen);
  // The Project was added by a link to its main checkout.
  expect(await ask("/link-wt")).toEqual(chosen);
  expect(await ask("/link2")).toEqual(chosen);
  // Not in the list of the Side, and a list without the main checkout.
  expect(await ask("/unlisted")).toEqual(doubt);
  expect(await ask("/bare-wt")).toEqual(doubt);
  expect(frames(a, "git.commitMessage")).toEqual([]);
  // An own entry decides; a repository without Codex is sent.
  expect(await ask("/own")).toBe("sent");
  expect(await ask("/plain-wt")).toBe("sent");
  expect(await ask("/plain")).toBe("sent");
  // Codex for all, another engine for the main checkout.
  settings = over({ "/main": claude }, "codex");
  expect(await ask("/wt")).toBe("sent");
  expect(await ask("/plain-wt")).toEqual(chosen);
  // Codex nowhere: the Side is not asked.
  settings = over({ "/main": claude });
  const lists = frames(a, "session.list").length;
  expect(await ask("/unlisted")).toBe("sent");
  expect(frames(a, "session.list")).toHaveLength(lists);
  const sent = frames(a, "git.commitMessage").length;
  // A Side that does not answer, and settings that cannot be read.
  settings = over({ "/main": codex });
  list = undefined;
  expect(await ask("/plain-wt")).toEqual(doubt);
  settings = undefined;
  expect(await ask("/plain-wt")).toMatch(/^side_unsupported: The settings cannot be read/);
  // Cancel while the Side is asked: nothing is sent later.
  settings = over({ "/main": codex });
  list = { ...EMPTY, worktrees };
  hold = true;
  const before = t.sent.length;
  const pending = t.router.handle({ type: "git.commitMessage", side: "docker:a", cwd: "/plain", paths: ["a"], reqId: "late" } as never);
  await vi.waitFor(() => expect(held).toBeDefined());
  void t.router.handle({ type: "git.commitMessageCancel", side: "docker:a", cwd: "/plain", reqId: "stop" } as never);
  held!();
  await pending;
  await t.settle();
  expect(t.sent.slice(before).find((m) => "reqId" in m && m.reqId === "late")).toMatchObject({ type: "error", code: "cancelled" });
  expect(frames(a, "git.commitMessage")).toHaveLength(sent);
});

it("Generate goes to a Side only when its own settings agree with the Hub about Codex for that folder (contract)", { tags: ["contract"] }, async () => {
  const worktrees = { "/p": [{ path: "/p", main: true }, { path: "/wt", main: false }] };
  let there: object | undefined;
  const a = fakeSide((m) => (m.type === "git.commitMessage" ? { message: "m" } : m.type === "settings.get" ? there && { settings: there } : m.type === "session.list" ? { ...EMPTY, worktrees } : null));
  const settingsOf = (engine: string, key: string, folder?: string) => parseSettings({ git: { commitMessageEngine: engine }, projects: { overrides: folder ? { [key]: { "/p": { commitMessage: { engine: folder } } } } : {} } });
  let hub = settingsOf("claude", "docker:a");
  const t = await setup(a, undefined, undefined, { router: { lookupTimeoutMs: 200, localCall: async (m) => ({ type: "reply", reqId: m.reqId, result: m.type === "settings.get" ? { settings: hub } : EMPTY }) } });
  /** `[global, of the Project /p]` at the Hub and at the Side. */
  const ask = async (cwd: string, here: [string, string?], side: [string, string?] | "between" | "silent") => {
    hub = settingsOf(here[0], "docker:a", here[1]);
    const { commitMessageCodexModel: _, ...git } = DEFAULTS.git;
    there = side === "silent" ? undefined : side === "between" ? { ...DEFAULTS, git } : settingsOf(side[0], "local", side[1]);
    const [r] = (await t.req({ type: "git.commitMessage", side: "docker:a", cwd, project: cwd, paths: ["a"] })) as { type: string; message?: string }[];
    return r!.type === "reply" ? "sent" : r!.message;
  };
  expect(await ask("/p", ["codex"], ["codex"])).toBe("sent");
  expect(await ask("/unlisted", ["codex"], ["codex"]), "no Project has its own choice").toBe("sent");
  for (const cwd of ["/p", "/wt"]) expect(await ask(cwd, ["claude", "codex"], ["claude", "codex"]), cwd).toBe("sent");
  const sent = frames(a, "git.commitMessage").length;
  const other = expect.stringContaining("name another engine than Codex");
  const codex = expect.stringContaining("name Codex for this commit message");
  // The sync failed or is not there yet, or the Side has its own settings.
  expect(await ask("/p", ["codex"], ["claude"])).toEqual(other);
  expect(await ask("/wt", ["claude", "codex"], ["claude"])).toEqual(other);
  expect(await ask("/p", ["claude"], ["codex"])).toEqual(codex);
  expect(await ask("/wt", ["claude"], ["claude", "codex"])).toEqual(codex);
  expect(await ask("/p", ["codex"], "between")).toMatch(/^Codex cannot write commit messages/);
  expect(await ask("/p", ["codex"], "silent")).toMatch(/^Codex cannot write commit messages/);
  expect(frames(a, "git.commitMessage")).toHaveLength(sent);
  expect(await ask("/p", ["claude"], "silent"), "Codex is chosen nowhere").toBe("sent");
});
