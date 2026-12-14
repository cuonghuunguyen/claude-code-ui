// @module-tag user-visible
// Discussion mode and Back marks on a Side's sessions (GH-1222): the Side keeps the records of its own sessions and runs their turns; the Hub shows them.
import { EventEmitter } from "node:events";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type ServerMessage, type Settings } from "@claude-ui/protocol";
import { createProjects } from "../src/projects.ts";
import { createSettings } from "../src/settings.ts";
import { createDaemon } from "../src/server.ts";
import { createSides, dockerSide, runSide, wslSide, type SideProcess } from "../src/sides.ts";
import { fakeQuery, history as chain } from "./fake-query.ts";

vi.spyOn(console, "log").mockImplementation(() => {});
const dir = (p: string) => realpathSync(mkdtempSync(join(tmpdir(), p)));
const webRoot = dir("sr-web-");
writeFileSync(join(webRoot, "index.html"), "<h1>app</h1>");
const sideRoot = dir("sr-side-");
const hubRoot = dir("sr-hub-");
const OWNER = "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6";
const HUB_OWNER = "6e2f3a4b-5c6d-4e7f-8a81-92b3c4d5e6f7";
const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const closers: { close(): unknown }[] = [];
afterAll(() => closers.forEach((c) => c.close()));

/** A Side daemon in this process with its own settings file and a fork-safe transcript for OWNER (forkSession copies it). */
function side() {
  const sideSettings = createSettings({ file: join(dir("sr-sideset-"), "settings.json") });
  const transcripts = new Map<string, unknown[]>([[OWNER, chain as unknown[]]]);
  const d = createDaemon({
    webRoot,
    token: "",
    roots: [sideRoot],
    appSettings: sideSettings,
    query: fakeQuery as never,
    projects: createProjects(),
    attached: true,
    projectsDir: dir("sr-proj-"),
    history: {
      listSessions: (async () => [...transcripts.keys()].map((sessionId) => ({ sessionId, cwd: sideRoot, summary: "side work", lastModified: 1000 }))) as never,
      getSessionInfo: (async (id: string) => (transcripts.has(id) ? { sessionId: id, cwd: sideRoot } : undefined)) as never,
      getSessionMessages: (async (id: string) => transcripts.get(id) ?? []) as never,
      forkSession: (async (id: string) => {
        const sessionId = randomUUID();
        transcripts.set(sessionId, transcripts.get(id)!);
        return { sessionId };
      }) as never,
    },
  });
  closers.push(d);
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const exit = new EventEmitter();
  runSide({ ready: { schema: [1, 1], version: "1.0.0", startedBy: "attach" }, input: stdin, output: stdout, accept: d.accept, onEnd: () => exit.emit("exit", 0) });
  const proc: SideProcess = { stdin, stdout, stderr: new PassThrough(), kill: () => stdin.end(), on: (e, l) => exit.on(e, l) };
  return { proc, sideSettings };
}

async function setup() {
  const s = side();
  const sides = createSides({ targets: [wslSide("Ubuntu")], spawn: () => s.proc, posixLocal: true });
  const hubSettings = createSettings({ file: join(dir("sr-hubset-"), "settings.json") });
  const hub = createDaemon({ webRoot, token, roots: [hubRoot], appSettings: hubSettings, query: fakeQuery as never, projects: createProjects(), history: { listSessions: (async () => [{ sessionId: HUB_OWNER, cwd: hubRoot, summary: "hub work", lastModified: 1 }]) as never, getSessionInfo: (async (id: string) => (id === HUB_OWNER ? { sessionId: id, cwd: hubRoot } : undefined)) as never, getSessionMessages: (async () => []) as never }, sides });
  closers.push(hub, sides);
  await new Promise<void>((r) => hub.listen(0, "127.0.0.1", r));
  const port = (hub.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, TOKEN_PROTOCOL_PREFIX + token], { origin: `http://127.0.0.1:${port}` });
  closers.push({ close: () => ws.close() });
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once("open", r));
  const request = (msg: object) => {
    const reqId = Math.random().toString(36);
    ws.send(JSON.stringify({ ...msg, reqId }));
    return vi.waitFor(() => inbox.find((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId) ?? Promise.reject(new Error("no reply")), { timeout: 5000 }) as unknown as Promise<{ type: string; result?: any; code?: string }>;
  };
  await sides.start("wsl:Ubuntu");
  await request({ type: "project.open", cwd: sideRoot, side: "wsl:Ubuntu" });
  // The browser's list claims the Side's sessions for the Hub's router.
  await vi.waitFor(async () => expect(((await request({ type: "session.list" })).result.sessions as { id: string }[]).map((x) => x.id)).toContain(OWNER), { timeout: 5000 });
  const settingsChanged = (from = 0) => inbox.slice(from).filter((m) => m.type === "settings_changed").map((m) => (m as unknown as { settings: Settings }).settings);
  const viewed = async () => ((await request({ type: "settings.get" })).result.settings as Settings);
  return { s, sides, hub, hubSettings, request, inbox, settingsChanged, viewed, sideParts: (id: string) => inbox.filter((m: any) => m.type === "event" && m.sessionId === id).map((m: any) => m.part) };
}

describe("Discussion and Back marks on a Side's session", { timeout: 30_000 }, () => {
  it("a Point runs on the Side, its record stays in the Side's settings, and the Hub's browser sees it", async () => {
    const t = await setup();
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    const r = await t.request({ type: "discussion.point", sessionId: OWNER, partId: "msg_1:0", title: "Reply", text: "why this?" });
    expect(r.type).toBe("reply");
    const point = r.result.session.id as string;
    expect(t.s.sideSettings.get().discussion.byOwner[OWNER]).toHaveLength(1);
    expect(t.hubSettings.get().discussion.byOwner).toEqual({});
    await vi.waitFor(async () => expect((await t.viewed()).discussion.byOwner[OWNER]?.[0]?.points[0]).toMatchObject({ sessionId: point, status: "open" }), { timeout: 5000 });
    await vi.waitFor(() => expect(t.settingsChanged().some((s) => s.discussion.byOwner[OWNER])).toBe(true), { timeout: 5000 });
    // Done: the outcome turn runs on the Side; End: the announce turn goes to the owner.
    await t.request({ type: "session.subscribe", sessionId: point, sinceSeq: 0 });
    expect((await t.request({ type: "discussion.done", sessionId: OWNER, id: t.s.sideSettings.get().discussion.byOwner[OWNER]![0]!.id, pointId: r.result.point.id })).type).toBe("reply");
    await vi.waitFor(() => expect(t.s.sideSettings.get().discussion.byOwner[OWNER]![0]!.points[0]!.status).toBe("done"), { timeout: 10_000 });
    const id = t.s.sideSettings.get().discussion.byOwner[OWNER]![0]!.id;
    expect((await t.request({ type: "discussion.end", sessionId: OWNER, id })).type).toBe("reply");
    await vi.waitFor(() => expect(t.s.sideSettings.get().discussion.byOwner[OWNER]![0]!.state).toBe("sent"), { timeout: 10_000 });
    await vi.waitFor(async () => expect((await t.viewed()).discussion.byOwner[OWNER]![0]!.state).toBe("sent"), { timeout: 5000 });
    expect(t.hubSettings.get().discussion.byOwner).toEqual({});
  });

  it("a Back mark on a Side session is kept by the Side and shown by the Hub", async () => {
    const t = await setup();
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    expect((await t.request({ type: "back.set", sessionId: OWNER, partId: "msg_1:0", title: "Reply" })).type).toBe("reply");
    expect(t.s.sideSettings.get().back.marks[OWNER]).toHaveLength(1);
    expect(t.hubSettings.get().back.marks).toEqual({});
    await vi.waitFor(async () => expect((await t.viewed()).back.marks[OWNER]).toHaveLength(1), { timeout: 5000 });
    // The brief turn ran on the Side.
    await vi.waitFor(() => expect(t.s.sideSettings.get().back.marks[OWNER]![0]!.brief).toBeDefined(), { timeout: 10_000 });
  });

  it("regression: a Side's settings never reach the browser raw; the Hub's own marks stay visible", async () => {
    const t = await setup();
    t.hubSettings.changeMarks((m) => void (m[HUB_OWNER] = [{ partId: "p", at: 1, title: "hub mark" }]));
    const from = t.inbox.length;
    await t.request({ type: "settings.set", patch: { chat: { visualize: false } } });
    // A Side change after the Hub's one (the Side's own settings_changed).
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    await t.request({ type: "back.set", sessionId: OWNER, partId: "msg_1:0", title: "Reply" });
    await vi.waitFor(async () => expect((await t.viewed()).back.marks[OWNER]).toHaveLength(1), { timeout: 5000 });
    const all = t.settingsChanged(from);
    expect(all.length).toBeGreaterThan(0);
    for (const s of all) expect(s.back.marks[HUB_OWNER]?.[0]?.title).toBe("hub mark");
    expect((await t.viewed()).back.marks[HUB_OWNER]).toHaveLength(1);
    // The merged view is never written to the Hub's file.
    expect(Object.keys(t.hubSettings.get().back.marks)).toEqual([HUB_OWNER]);
  });

  it("a stopped Side: its records stay in the Hub's view; actions answer side_not_ready", async () => {
    const t = await setup();
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    await t.request({ type: "back.set", sessionId: OWNER, partId: "msg_1:0", title: "Reply" });
    await vi.waitFor(async () => expect((await t.viewed()).back.marks[OWNER]).toHaveLength(1), { timeout: 5000 });
    t.s.proc.kill();
    await vi.waitFor(async () => expect((await t.request({ type: "back.done", sessionId: OWNER, partId: "msg_1:0" })).code).toBe("side_not_ready"), { timeout: 5000 });
    expect((await t.viewed()).back.marks[OWNER]).toHaveLength(1);
  });

  it("a Side that leaves the list drops its records at once and the Hub rebroadcasts", async () => {
    let found = [dockerSide("a")];
    const sides = createSides({ targets: [], posixLocal: true, discoverMs: 0, discover: async () => found, spawn: () => side().proc });
    closers.push(sides);
    await sides.refresh(true);
    const changed = vi.fn();
    sides.onRecords(changed);
    sides.setRecords("docker:a", { back: { marks: { [OWNER]: [{ partId: "p", at: 1, title: "mark" }] } }, discussion: { byOwner: {} } });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(sides.records().map(([id]) => id)).toEqual(["docker:a"]);
    found = [];
    await sides.refresh(true);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(sides.records()).toEqual([]);
  });
});
