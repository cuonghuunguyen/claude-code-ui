// @module-tag user-visible
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { Discussion, Part, ServerMessage } from "@claude-ui/protocol";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL } from "@claude-ui/protocol";
import { createDaemon } from "../src/server.ts";
import { createSettings } from "../src/settings.ts";
import { fakeQuery, permissionQuery } from "./fake-query.ts";

const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const servers: { close(): unknown }[] = [];
afterAll(() => servers.forEach((s) => s.close()));
vi.spyOn(console, "log").mockImplementation(() => {});

async function harness(query: unknown, extra: Partial<Parameters<typeof createDaemon>[0]> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "back-"));
  const appSettings = createSettings({ file: join(dir, "settings.json") });
  const http = createDaemon({ webRoot: dir, roots: [dir], query: query as never, token, appSettings, ...extra });
  servers.push(http);
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const port = (http.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once("open", r));
  const request = async (msg: object) => {
    const reqId = Math.random().toString(36);
    ws.send(JSON.stringify({ ...msg, reqId }));
    return vi.waitFor(() => inbox.find((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId) ?? Promise.reject(new Error("no reply")), { timeout: 5000 }) as unknown as Promise<{ type: string; result?: any; code?: string }>;
  };
  const session = async () => {
    const id = ((await request({ type: "session.create", cwd: dir })).result as any).session.id as string;
    await request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    return id;
  };
  const points = (owner: string) => appSettings.get().discussion.byOwner[owner]?.[0]?.points ?? [];
  /** An owner with a Discussion holding one Point whose Aside session is a second session (seeded: the fork itself is covered by aside-server.test.ts). */
  const seed = async (status: Discussion["points"][number]["status"] = "open") => {
    const owner = await session();
    const point = await session();
    appSettings.changeDiscussions((all) => void (all[owner] = [{ id: "d1", partId: "m:0", at: 1, title: "Reply", state: "active", points: [{ id: "p1", at: 1, sessionId: point, title: "q", status }] }]));
    return { owner, point };
  };
  const parts = (id: string) => inbox.filter((m: any) => m.type === "event" && m.sessionId === id).map((m: any) => m.part as Part);
  return { dir, appSettings, request, session, points, seed, parts, inbox };
}

const done = (owner: string, extra: object = {}) => ({ type: "discussion.done", sessionId: owner, id: "d1", pointId: "p1", ...extra });

describe("Point outcome turn in the daemon", { timeout: 20_000 }, () => {
  it("Done sends a tagged outcome turn to the Point session and stores its answer as the outcome", async () => {
    const h = await harness(fakeQuery);
    const { owner, point } = await h.seed();
    expect((await h.request(done(owner))).type).toBe("reply");
    await vi.waitFor(() => expect(h.points(owner)[0]?.status).toBe("done"), { timeout: 5000 });
    const p = h.points(owner)[0]!;
    expect(p.outcome).toBeTruthy();
    expect(p.error).toBeUndefined();
    const user = h.parts(point).filter((x: any) => x.type === "user_text").map((x: any) => x.text as string);
    expect(user[0]!.split("\n")[0]).toBe('<claude-ui-outcome point="p1"/>');
    // The owner session got nothing.
    expect(h.parts(owner).filter((x: any) => x.type === "user_text")).toEqual([]);
  });
  it("on a running Point session the outcome is queued, Done again while summarizing is refused, and a deleted queue item fails the Point", async () => {
    const h = await harness(permissionQuery);
    const { owner, point } = await h.seed();
    await h.request({ type: "session.subscribe", sessionId: point, sinceSeq: 0 });
    await h.request({ type: "session.prompt", sessionId: point, text: "first" });
    await vi.waitFor(() => expect(h.inbox.some((m: any) => m.type === "event" && m.sessionId === point && m.part.type === "permission_request")).toBe(true), { timeout: 5000 });
    await h.request(done(owner));
    expect(h.points(owner)[0]!.status).toBe("summarizing");
    const q = h.parts(point).filter((x: any) => x.type === "prompt_queue").at(-1) as any;
    expect(q.items).toMatchObject([{ outcome: true }]);
    expect((await h.request(done(owner))).code).toBe("discussion_busy");
    await h.request({ type: "session.dequeue", sessionId: point, itemId: q.items[0].id });
    expect(h.points(owner)[0]).toMatchObject({ status: "failed", error: "Removed from queue" });
    // Retry = Done again.
    expect((await h.request(done(owner))).type).toBe("reply");
    expect(h.points(owner)[0]!.status).toBe("summarizing");
  });
  it("a restart turns a summarizing Point into failed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "back-"));
    const s = createSettings({ file: join(dir, "settings.json") });
    s.changeDiscussions((all) => void (all.sess = [{ id: "d1", partId: "m:0", at: 1, title: "t", state: "active", points: [{ id: "p1", at: 1, sessionId: "x", title: "q", status: "summarizing" }] }]));
    await harness(fakeQuery, { appSettings: s });
    expect(s.get().discussion.byOwner.sess![0]!.points[0]).toMatchObject({ status: "failed", error: "Interrupted by a restart" });
  });
  it("a Side refuses discussion.*; settings.set refuses the discussion section; unknown discussion and point are named", async () => {
    const side = await harness(fakeQuery, { attached: true });
    const id = await side.session();
    expect((await side.request({ type: "discussion.point", sessionId: id, partId: "m:0", title: "t", text: "q" })).code).toBe("discussion_unsupported");
    const h = await harness(fakeQuery);
    const { owner } = await h.seed();
    expect((await h.request({ type: "settings.set", patch: { discussion: { byOwner: {} } } })).code).toBe("bad_settings");
    expect((await h.request(done(owner, { id: "zz" }))).code).toBe("unknown_discussion");
    expect((await h.request(done(owner, { pointId: "zz" }))).code).toBe("unknown_point");
  });
});

const end = (owner: string, extra: object = {}) => ({ type: "discussion.end", sessionId: owner, id: "d1", ...extra });
const userTexts = (h: Awaited<ReturnType<typeof harness>>, id: string) => h.parts(id).filter((x: any) => x.type === "user_text").map((x: any) => x.text as string);

const deferred = () => {
  let open!: () => void;
  const p = new Promise<void>((r) => (open = r));
  return { p, open };
};
/** fakeQuery whose outcome turns wait for `gate`: an outcome that is being written for as long as the test wants. */
function gatedQuery(gate: { p: Promise<void> }) {
  return ({ prompt, options }: Parameters<typeof fakeQuery>[0]) => {
    const it = prompt[Symbol.asyncIterator]();
    const wrapped = {
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          const r = await it.next();
          if (!r.done && String(r.value.message.content).startsWith("<claude-ui-outcome")) await gate.p;
          return r;
        },
        return: async () => ({ done: true as const, value: undefined as never }),
      }),
    };
    return fakeQuery({ prompt: wrapped as never, options });
  };
}
/** A Point session that is busy with a permission request: its outcome turn stays queued. */
async function busyPoint(h: Awaited<ReturnType<typeof harness>>) {
  const s = await h.seed();
  await h.request({ type: "session.subscribe", sessionId: s.point, sinceSeq: 0 });
  await h.request({ type: "session.prompt", sessionId: s.point, text: "first" });
  await vi.waitFor(() => expect(h.inbox.some((m: any) => m.type === "event" && m.sessionId === s.point && m.part.type === "permission_request")).toBe(true), { timeout: 5000 });
  await h.request({ type: "session.subscribe", sessionId: s.owner, sinceSeq: 0 });
  return s;
}
const stateOf = (h: Awaited<ReturnType<typeof harness>>, owner: string) => h.appSettings.get().discussion.byOwner[owner]?.[0];

describe("End edge cases (review of GH-1117)", { timeout: 20_000 }, () => {
  it("End while the only Point is summarizing and nothing typed waits for the outcome, then sends it when the outcome really arrives", { tags: ["regression"] }, async () => {
    const gate = deferred();
    const h = await harness(gatedQuery(gate));
    const { owner } = await h.seed();
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    await h.request(done(owner));
    expect(h.points(owner)[0]!.status).toBe("summarizing");
    await h.request(end(owner));
    expect(stateOf(h, owner)!.state).toBe("ending");
    await new Promise((r) => setTimeout(r, 200));
    expect(userTexts(h, owner)).toEqual([]);
    gate.open();
    await vi.waitFor(() => expect(stateOf(h, owner)!.state).toBe("sent"), { timeout: 8000 });
    expect(userTexts(h, owner)[0]).toContain("1. On your whole reply");
  });
  it("End where the only open Point's session is gone does not leave the Discussion ending: Cancel send, End and a Point on another reply work", { tags: ["regression"] }, async () => {
    const h = await harness(fakeQuery);
    const { owner, point } = await h.seed();
    await h.request({ type: "session.delete", sessionId: point });
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    expect((await h.request(end(owner))).type).toBe("reply");
    await vi.waitFor(() => expect(stateOf(h, owner)!.state).toBe("active"), { timeout: 5000 });
    expect(stateOf(h, owner)!.notice).toContain("Nothing was sent");
    expect(userTexts(h, owner)).toEqual([]);
    // The failed Point's session is gone: its retry could never work, so the second End finishes instead of looping.
    expect((await h.request(end(owner))).type).toBe("reply");
    await vi.waitFor(() => expect(stateOf(h, owner)!.state).toBe("sent"), { timeout: 5000 });
    expect(stateOf(h, owner)!.sentAt).toBeUndefined();
    expect(h.points(owner)[0]).toMatchObject({ status: "failed", error: "The side session is gone" });
  });
  it("a failed Point whose session is gone is left out of the turn while the others are sent", { tags: ["regression"] }, async () => {
    const h = await harness(fakeQuery);
    const { owner } = await h.seed("done");
    h.appSettings.changeDiscussions((all) => {
      const d = all[owner]![0]!;
      d.points[0]!.outcome = "Use A.";
      d.points.push({ id: "p2", at: 2, sessionId: "gone-session", title: "q2", status: "failed", error: "x" });
    });
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    await h.request(end(owner));
    await vi.waitFor(() => expect(stateOf(h, owner)!.state).toBe("sent"), { timeout: 8000 });
    expect(userTexts(h, owner)[0]).toContain('points="1"');
    expect(stateOf(h, owner)!.sentAt).toBeDefined();
  });
  it("a kept message and a new one that together pass the cap are refused whole, nothing is cut", { tags: ["regression"] }, async () => {
    const h = await harness(fakeQuery);
    const { owner } = await h.seed("done");
    h.appSettings.changeDiscussions((all) => void Object.assign(all[owner]![0]!, { carry: "k".repeat(19_990) }));
    const r = await h.request(end(owner, { carry: { text: "TAIL-OF-NEW-MESSAGE" } }));
    expect(r).toMatchObject({ type: "error", code: "bad_request" });
    expect(stateOf(h, owner)).toMatchObject({ state: "active" });
    expect(stateOf(h, owner)!.carry).toHaveLength(19_990);
  });
  it("the last Point deleted while ending (no message) ends cleanly: the empty Discussion is removed", { tags: ["regression"] }, async () => {
    const h = await harness(permissionQuery);
    const { owner } = await busyPoint(h);
    await h.request(end(owner));
    expect(stateOf(h, owner)!.state).toBe("ending");
    // The reply waits for the busy session's CLI to close (slow in the fake): poll the effect.
    void h.request({ type: "discussion.deletePoint", sessionId: owner, id: "d1", pointId: "p1" }).catch(() => {});
    await vi.waitFor(() => expect(h.appSettings.get().discussion.byOwner[owner]).toBeUndefined(), { timeout: 15_000 });
    expect((await h.request({ type: "discussion.point", sessionId: owner, partId: "m:9", title: "t", text: "q" })).code).not.toBe("discussion_active");
  });
  it("Skip of the only waiting Point while ending sends the held message", { tags: ["regression"] }, async () => {
    const h = await harness(permissionQuery);
    const { owner } = await busyPoint(h);
    await h.request(end(owner, { carry: { text: "go on" } }));
    await h.request({ type: "discussion.skip", sessionId: owner, id: "d1", pointId: "p1", skipped: true });
    await vi.waitFor(() => expect(stateOf(h, owner)!.state).toBe("sent"), { timeout: 5000 });
    expect(userTexts(h, owner)).toEqual(["go on"]);
  });
  it("End with only skipped Points ends without a send: no sentAt, nothing to update", async () => {
    const h = await harness(fakeQuery);
    const { owner } = await h.seed("skipped");
    await h.request(end(owner));
    const d = stateOf(h, owner)!;
    expect(d.state).toBe("sent");
    expect(d.sentAt).toBeUndefined();
    // Nothing was written: nothing to send later either.
    expect((await h.request({ type: "discussion.update", sessionId: owner, id: "d1" })).code).toBe("bad_request");
  });
  it("a restart while ending keeps the whole typed message; Cancel send hands it back", async () => {
    const dir = mkdtempSync(join(tmpdir(), "back-"));
    const s = createSettings({ file: join(dir, "settings.json") });
    const long = "m".repeat(500);
    s.changeDiscussions((all) => void (all.sess = [{ id: "d1", partId: "m:0", at: 1, title: "t", state: "ending", carry: long, points: [{ id: "p1", at: 1, sessionId: "x", title: "q", status: "done", outcome: "o" }] }]));
    const h = await harness(fakeQuery, { appSettings: s });
    expect(s.get().discussion.byOwner.sess![0]).toMatchObject({ state: "active", carry: long });
    const id = await h.session();
    s.changeDiscussions((all) => void (all[id] = all.sess!));
    expect((await h.request({ type: "discussion.cancelSend", sessionId: id, id: "d1" })).result).toEqual({ carry: long });
    expect(s.get().discussion.byOwner[id]![0]!.carry).toBeUndefined();
  });
});

describe("End: the announce turn", { timeout: 20_000 }, () => {
  it("End with a done Point and a carried message sends one tagged turn to the owner, then the Discussion is sent", async () => {
    const h = await harness(fakeQuery);
    const { owner } = await h.seed();
    await h.request({ type: "discussion.outcome", sessionId: owner, id: "d1", pointId: "p1", outcome: "Use A." });
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    expect((await h.request(end(owner, { carry: { text: "Go on" } }))).type).toBe("reply");
    await vi.waitFor(() => expect(h.appSettings.get().discussion.byOwner[owner]![0]!.state).toBe("sent"), { timeout: 5000 });
    const user = userTexts(h, owner);
    expect(user).toHaveLength(1);
    expect(user[0]!.split("\n")[0]).toBe('<claude-ui-discussion id="d1" points="1"/>');
    expect(user[0]).toContain("Outcome: Use A.");
    expect(user[0]!.endsWith("User message:\nGo on")).toBe(true);
    expect(h.points(owner)[0]).toMatchObject({ sentOutcome: "Use A." });
  });
  it("End writes the outcome of an open Point first, then sends; a skipped Point is left out", async () => {
    const h = await harness(fakeQuery);
    const { owner, point } = await h.seed();
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    await h.request(end(owner));
    await vi.waitFor(() => expect(h.appSettings.get().discussion.byOwner[owner]![0]!.state).toBe("sent"), { timeout: 8000 });
    expect(userTexts(h, point)[0]!.split("\n")[0]).toBe('<claude-ui-outcome point="p1"/>');
    const user = userTexts(h, owner);
    expect(user).toHaveLength(1);
    expect(user[0]).toContain("1. On your whole reply");
  });
  it("End with nothing to say sends nothing; End twice is refused", async () => {
    const h = await harness(fakeQuery);
    const { owner } = await h.seed("skipped");
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    expect((await h.request(end(owner))).type).toBe("reply");
    expect(h.appSettings.get().discussion.byOwner[owner]![0]!.state).toBe("sent");
    expect(userTexts(h, owner)).toEqual([]);
    expect((await h.request(end(owner))).code).toBe("discussion_busy");
  });
  it("End while the owner is busy queues a Discussion chip; Cancel send takes it back with the carried text; Cancel sends nothing", async () => {
    const h = await harness(permissionQuery);
    const { owner } = await h.seed("done");
    await h.request({ type: "discussion.outcome", sessionId: owner, id: "d1", pointId: "p1", outcome: "Use A." });
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    await h.request({ type: "session.prompt", sessionId: owner, text: "first" });
    await vi.waitFor(() => expect(h.inbox.some((m: any) => m.type === "event" && m.sessionId === owner && m.part.type === "permission_request")).toBe(true), { timeout: 5000 });
    await h.request(end(owner, { carry: { text: "typed" } }));
    expect(h.appSettings.get().discussion.byOwner[owner]![0]!.state).toBe("ending");
    const chip = () => (h.parts(owner).filter((x: any) => x.type === "prompt_queue").at(-1) as any).items;
    expect(chip()).toMatchObject([{ discussion: { points: 1, waiting: false } }]);
    const r = await h.request({ type: "discussion.cancelSend", sessionId: owner, id: "d1" });
    expect(r.result).toEqual({ carry: "typed" });
    expect(h.appSettings.get().discussion.byOwner[owner]![0]!.state).toBe("active");
    expect(chip()).toEqual([]);
    expect((await h.request({ type: "discussion.cancelSend", sessionId: owner, id: "d1" })).code).toBe("discussion_busy");
    await h.request(end(owner));
    expect(chip()).toHaveLength(1);
    await h.request({ type: "discussion.cancel", sessionId: owner, id: "d1" });
    expect(chip()).toEqual([]);
    expect(h.appSettings.get().discussion.byOwner[owner]).toBeUndefined();
  });
  it("Send update after an edit sends one tagged update turn with only the changed Point; nothing changed is refused", async () => {
    const h = await harness(fakeQuery);
    const { owner } = await h.seed("done");
    await h.request({ type: "discussion.outcome", sessionId: owner, id: "d1", pointId: "p1", outcome: "Use A." });
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    await h.request(end(owner));
    await vi.waitFor(() => expect(h.appSettings.get().discussion.byOwner[owner]![0]!.state).toBe("sent"), { timeout: 5000 });
    const upd = (extra: object = {}) => ({ type: "discussion.update", sessionId: owner, id: "d1", ...extra });
    expect((await h.request(upd())).code).toBe("bad_request");
    await h.request({ type: "discussion.outcome", sessionId: owner, id: "d1", pointId: "p1", outcome: "Use B." });
    expect((await h.request(upd())).type).toBe("reply");
    await vi.waitFor(() => expect(h.points(owner)[0]!.sentOutcome).toBe("Use B."), { timeout: 5000 });
    await vi.waitFor(() => expect(userTexts(h, owner)).toHaveLength(2), { timeout: 5000 });
    const user = userTexts(h, owner);
    expect(user[1]!.split("\n")[0]).toBe('<claude-ui-discussion id="d1" points="1" update="1"/>');
    expect(user[1]).toContain("Outcome: Use B.");
    expect(h.appSettings.get().discussion.byOwner[owner]![0]!.updates).toBe(1);
  });
  it("a restart turns an ending Discussion active again with a notice and keeps the typed message", async () => {
    const dir = mkdtempSync(join(tmpdir(), "back-"));
    const s = createSettings({ file: join(dir, "settings.json") });
    s.changeDiscussions((all) => void (all.sess = [{ id: "d1", partId: "m:0", at: 1, title: "t", state: "ending", carry: "my message", points: [{ id: "p1", at: 1, sessionId: "x", title: "q", status: "done", outcome: "o" }] }]));
    await harness(fakeQuery, { appSettings: s });
    expect(s.get().discussion.byOwner.sess![0]).toMatchObject({ state: "active", carry: "my message", notice: expect.stringContaining("interrupted by a restart") });
  });
});

describe("two Discussions on one session", { timeout: 30_000 }, () => {
  const second = (h: Awaited<ReturnType<typeof harness>>, owner: string) =>
    h.appSettings.changeDiscussions((all) => void all[owner]!.push({ id: "d2", partId: "m:5", at: 2, title: "R2", state: "active", points: [{ id: "p2", at: 2, sessionId: "zz", title: "q2", status: "done", outcome: "B" }] }));
  const ids = (h: Awaited<ReturnType<typeof harness>>, owner: string) => h.appSettings.get().discussion.byOwner[owner]?.map((d) => d.id).sort();
  it("Cancel send of an ending Discussion while another is active keeps both; the ended one hands its message back", { tags: ["regression"] }, async () => {
    const h = await harness(permissionQuery);
    const { owner } = await busyPoint(h);
    await h.request(end(owner, { carry: { text: "typed" } }));
    second(h, owner);
    const r = await h.request({ type: "discussion.cancelSend", sessionId: owner, id: "d1" });
    expect(r.result).toEqual({ carry: "typed" });
    expect(ids(h, owner)).toEqual(["d1", "d2"]);
    const d1 = h.appSettings.get().discussion.byOwner[owner]!.find((d) => d.id === "d1")!;
    expect(d1).toMatchObject({ state: "sent", notice: expect.stringContaining("another reply is active") });
    expect(d1.sentAt).toBeUndefined();
    expect(h.appSettings.get().discussion.byOwner[owner]!.filter((d) => d.state === "active")).toHaveLength(1);
  });
  it("the ending Discussion's outcome fails while another is active: both stay", { tags: ["regression"] }, async () => {
    const h = await harness(permissionQuery);
    const { owner, point } = await busyPoint(h);
    await h.request(end(owner));
    second(h, owner);
    const q = h.parts(point).filter((x: any) => x.type === "prompt_queue").at(-1) as any;
    await h.request({ type: "session.dequeue", sessionId: point, itemId: q.items[0].id });
    await vi.waitFor(() => expect(h.appSettings.get().discussion.byOwner[owner]?.find((d) => d.id === "d1")?.state).toBe("sent"), { timeout: 5000 });
    expect(ids(h, owner)).toEqual(["d1", "d2"]);
  });
  it("a restart with an ending and an active Discussion keeps every Discussion and the typed message", { tags: ["regression"] }, async () => {
    const s = createSettings({ file: join(mkdtempSync(join(tmpdir(), "back-")), "settings.json") });
    const pt = (id: string) => [{ id, at: 1, sessionId: id, title: "q", status: "done" as const, outcome: "o" }];
    s.changeDiscussions((all) => void (all.sess = [{ id: "d1", partId: "m:0", at: 1, title: "t", state: "ending", carry: "msg", points: pt("p1") }]));
    s.changeDiscussions((all) => void all.sess!.push({ id: "d2", partId: "m:5", at: 2, title: "t", state: "active", points: pt("p2") }));
    s.changeDiscussions((all) => void (all.other = [{ id: "d0", partId: "m:7", at: 0, title: "t", state: "sent", sentAt: 1, points: pt("p0") }]));
    await harness(fakeQuery, { appSettings: s });
    expect(Object.keys(s.get().discussion.byOwner).sort()).toEqual(["other", "sess"]);
    expect(s.get().discussion.byOwner.sess!.map((d) => [d.id, d.state, d.carry])).toEqual([["d1", "sent", "msg"], ["d2", "active", undefined]]);
  });
});

describe("restart while ending, then End again", { timeout: 30_000 }, () => {
  it("End again sends the message kept from the restart (with the retried outcome), joined with a new one", { tags: ["regression"] }, async () => {
    const h = await harness(fakeQuery);
    const { owner } = await h.seed();
    // The state a restart leaves: active, the typed message kept, the Point that was writing failed.
    h.appSettings.changeDiscussions((all) => {
      const d = all[owner]![0]!;
      d.carry = "my long message";
      d.notice = "Sending was interrupted by a restart. Press End again; your message was not sent.";
      Object.assign(d.points[0]!, { status: "failed", error: "Interrupted by a restart" });
    });
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    expect((await h.request(end(owner, { carry: { text: "and more" } }))).type).toBe("reply");
    await vi.waitFor(() => expect(stateOf(h, owner)!.state).toBe("sent"), { timeout: 8000 });
    const text = userTexts(h, owner)[0]!;
    expect(text).toContain("1. On your whole reply");
    expect(text).toContain("my long message\n\nand more");
    expect(stateOf(h, owner)!.carry).toBeUndefined();
  });
  it("End again with only the kept message and nothing else to write still sends it; the banner data (carry) is there until then", { tags: ["regression"] }, async () => {
    const h = await harness(fakeQuery);
    const { owner } = await h.seed("skipped");
    h.appSettings.changeDiscussions((all) => void (all[owner]![0]!.carry = "kept"));
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    await h.request(end(owner));
    await vi.waitFor(() => expect(userTexts(h, owner)).toEqual(["kept"]), { timeout: 8000 });
  });
  it("a Point retried after the Discussion ended without a send reaches the agent with Send update (the announce turn)", { tags: ["regression"] }, async () => {
    const h = await harness(fakeQuery);
    const { owner } = await h.seed("skipped");
    await h.request(end(owner));
    expect(stateOf(h, owner)).toMatchObject({ state: "sent" });
    await h.request({ type: "discussion.skip", sessionId: owner, id: "d1", pointId: "p1", skipped: false });
    await h.request({ type: "discussion.outcome", sessionId: owner, id: "d1", pointId: "p1", outcome: "Use A." });
    await h.request({ type: "session.subscribe", sessionId: owner, sinceSeq: 0 });
    expect((await h.request({ type: "discussion.update", sessionId: owner, id: "d1" })).type).toBe("reply");
    await vi.waitFor(() => expect(stateOf(h, owner)!.sentAt).toBeDefined(), { timeout: 5000 });
    expect(userTexts(h, owner)[0]!.split("\n")[0]).toBe('<claude-ui-discussion id="d1" points="1"/>');
  });
});
