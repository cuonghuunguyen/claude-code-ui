// @module-tag user-visible
// GH-1466: Scheduled tasks of a project on a Side. The Side stores and runs them; the Hub forwards the requests and merges the lists.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { PassThrough } from "node:stream";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScheduledTaskRow, ScheduleListResult } from "@claude-ui/protocol";
import { createAttachServer } from "../src/side-daemon.ts";
import type { SideProcess } from "../src/sides.ts";
import { permissionQuery } from "./fake-query.ts";
import { connect, LABEL, ok, SIDE, sideWorld, START, task, type Client } from "./side-hub-harness.ts";

vi.spyOn(console, "log").mockImplementation(() => {});
vi.spyOn(console, "warn").mockImplementation(() => {});

let world: ReturnType<typeof sideWorld>;
afterEach(() => world.close());

const stored = (dir: string): { id: string; cwd: string }[] => (existsSync(join(dir, "scheduled-tasks.json")) ? Object.values((JSON.parse(readFileSync(join(dir, "scheduled-tasks.json"), "utf8")) as { tasks: Record<string, { id: string; cwd: string }> }).tasks) : []);
const sideStore = () => stored(join(world.cfg, "side-schedules"));
const list = async (c: Client): Promise<ScheduleListResult> => ok(c, { type: "schedule.list" });
const rowOf = async (c: Client, id: string): Promise<ScheduledTaskRow | undefined> => (await list(c)).tasks.find((t) => t.id === id);
const history = async (c: Client, taskId: string) => (await ok(c, { type: "schedule.history", taskId })).runs as { outcome: string; trigger: string; endedAt?: number; sessionId?: string; cwd?: string }[];
const ended = (c: Client, taskId: string, n = 1) =>
  vi.waitFor(async () => {
    const runs = await history(c, taskId);
    expect(runs.filter((r) => r.endedAt)).toHaveLength(n);
    return runs;
  }, { timeout: 8000 });

/** A Hub whose browser has listed the Side's projects, as the project picker does. */
async function attached(o: Parameters<typeof world.hub>[0] = {}) {
  const h = await world.hub(o);
  await vi.waitFor(async () => expect((await ok(h.client, { type: "session.list" })).cwdSides).toMatchObject({ [world.app]: SIDE }), { timeout: 8000 });
  await vi.waitFor(async () => expect((await list(h.client)).sides).toEqual([expect.objectContaining({ side: SIDE, label: LABEL, state: "ready" })]), { timeout: 8000 });
  return h;
}
const create = async (c: Client, o: object = {}): Promise<ScheduledTaskRow> => (await ok(c, { type: "schedule.create", task: task(world.app, o) })).task;

describe("scheduled tasks of a project on a Side", () => {
  it("a task of a Side project is stored and run there", async () => {
    world = sideWorld();
    const h = await attached();
    const t = await create(h.client, { schedule: { kind: "cron", expr: "0 * * * *" } });
    expect(sideStore()).toEqual([expect.objectContaining({ id: t.id, cwd: world.app })]);
    expect(stored(join(h.dir, "schedules"))).toEqual([]);
    expect(await rowOf(h.client, t.id)).toMatchObject({ side: SIDE, cwd: world.app });
    world.clock.now = START + 31 * 60_000;
    const [run] = await ended(h.client, t.id);
    expect(run).toMatchObject({ outcome: "finished", trigger: "schedule", cwd: world.app });
    expect((await ok(h.client, { type: "session.list" })).sessions.find((s: { id: string }) => s.id === run!.sessionId)).toMatchObject({ scheduledTaskId: t.id });
  });

  it("create, update, pause, resume, run, history, delete through the Hub", async () => {
    world = sideWorld();
    const h = await attached();
    const own = (await ok(h.client, { type: "schedule.create", task: task(h.root) })).task;
    const t = await create(h.client);
    expect.soft((await list(h.client)).tasks.map((x) => [x.id, x.side])).toEqual([[own.id, undefined], [t.id, SIDE]]);
    await ok(h.client, { type: "schedule.update", taskId: t.id, patch: { name: "Renamed" } });
    expect.soft(await rowOf(h.client, t.id)).toMatchObject({ name: "Renamed", enabled: true });
    await ok(h.client, { type: "schedule.update", taskId: t.id, patch: { enabled: false } });
    expect.soft((await rowOf(h.client, t.id))!.enabled).toBe(false);
    await ok(h.client, { type: "schedule.update", taskId: t.id, patch: { enabled: true } });
    expect.soft((await rowOf(h.client, t.id))!.enabled).toBe(true);
    await ok(h.client, { type: "schedule.run", taskId: t.id });
    expect.soft((await ended(h.client, t.id))[0]).toMatchObject({ outcome: "finished", trigger: "manual" });
    await ok(h.client, { type: "schedule.delete", taskId: t.id });
    expect.soft((await list(h.client)).tasks.map((x) => x.id)).toEqual([own.id]);
    expect.soft(sideStore()).toEqual([]);
    // Another machine is another store: a task does not move.
    expect.soft(await h.client.request({ type: "schedule.update", taskId: own.id, patch: { cwd: world.app } })).toMatchObject({ code: "side_unsupported" });
  });

  it("runs at its due time with the Hub disconnected", async () => {
    world = sideWorld();
    const h = await attached();
    const t = await create(h.client, { schedule: { kind: "cron", expr: "0 * * * *" } });
    h.pipes.at(-1)!.stdin.end();
    world.clock.now = START + 31 * 60_000;
    const runs = () => JSON.parse(readFileSync(join(world.cfg, "side-schedules", "scheduled-runs.json"), "utf8")).tasks[t.id]?.runs ?? [];
    await vi.waitFor(() => expect(runs()).toEqual([expect.objectContaining({ outcome: "finished" })]), { timeout: 8000 });
  });

  it("two Hubs see the same tasks and one due time gives one run", async () => {
    world = sideWorld();
    const a = await attached();
    const b = await attached();
    const t = await create(a.client, { schedule: { kind: "cron", expr: "0 * * * *" } });
    expect(await rowOf(b.client, t.id)).toMatchObject({ side: SIDE });
    world.clock.now = START + 31 * 60_000;
    await ended(a.client, t.id);
    await new Promise((r) => setTimeout(r, 200));
    expect(await history(b.client, t.id)).toHaveLength(1);
  });

  it("a time missed while the Side was stopped runs once after the next attach", async () => {
    world = sideWorld();
    const h = await attached();
    const t = await create(h.client, { schedule: { kind: "cron", expr: "0 * * * *" } });
    world.side.close();
    h.pipes.at(-1)!.stdin.end();
    world.clock.now = START + 95 * 60_000;
    world.side = world.makeSide();
    const again = await attached();
    expect((await ended(again.client, t.id))).toEqual([expect.objectContaining({ trigger: "catchup", outcome: "finished" })]);
  });

  it("an existing session and a new worktree work on a Side", async () => {
    // The stored form of a session that a run made on the Side.
    const history = { listSessions: async () => [], getSessionInfo: async (id: string) => ({ sessionId: id, summary: "s", cwd: world.app, lastModified: 0 }), getSessionMessages: async () => [], listSubagents: async () => [] };
    world = sideWorld({ side: { history: history as never } });
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: world.app });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "one"], { cwd: world.app });
    const h = await attached();
    const wt = await create(h.client, { target: { kind: "worktree" } });
    await ok(h.client, { type: "schedule.run", taskId: wt.id });
    expect((await ended(h.client, wt.id))[0]!.cwd).toContain(join(world.app, ".claude", "worktrees"));
    const main = await create(h.client);
    await ok(h.client, { type: "schedule.run", taskId: main.id });
    const [first] = await ended(h.client, main.id);
    const again = await create(h.client, { target: { kind: "session", sessionId: first!.sessionId } });
    await ok(h.client, { type: "schedule.run", taskId: again.id });
    expect((await ended(h.client, again.id))[0]).toMatchObject({ outcome: "finished", sessionId: first!.sessionId });
  });

  it("an older Side refuses with the update text, its session list still works", async () => {
    world = sideWorld();
    const got: string[] = [];
    /** A Side of 1.12: it knows `schedule.*`, its hello names no `schedules`. */
    const old = async (): Promise<SideProcess> => {
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      stdin.on("data", (d) => {
        for (const line of String(d).split("\n").filter(Boolean)) {
          const f = JSON.parse(line) as { c?: number; o?: number; m?: { type: string; reqId: string } };
          if (f.o) stdout.write(JSON.stringify({ c: f.c, m: { type: "daemon_hello", daemonId: "d", logEpoch: "e", caps: ["remoteWorkers"] } }) + "\n");
          if (!f.m) continue;
          got.push(f.m.type);
          const result = f.m.type === "session.list" ? { sessions: [], projects: [world.app], recentProjects: [] } : f.m.type === "settings.get" ? { settings: {} } : {};
          stdout.write(JSON.stringify({ c: f.c, m: { type: "reply", reqId: f.m.reqId, result } }) + "\n");
        }
      });
      stdout.write('{"ready":true,"schema":[1,1],"version":"1.0.0"}\n');
      return { stdin, stdout, stderr: new PassThrough(), kill: () => stdin.end(), on: () => {} };
    };
    const h = await world.hub({ spawn: old });
    await vi.waitFor(async () => expect((await ok(h.client, { type: "session.list" })).projects).toContain(world.app));
    await vi.waitFor(async () => expect((await list(h.client)).sides).toEqual([expect.objectContaining({ side: SIDE, state: "old" })]));
    const r = await h.client.request({ type: "schedule.create", task: task(world.app) });
    expect(r).toMatchObject({ code: "side_unsupported", message: expect.stringContaining("Update Claude UI") });
    expect(got.filter((x) => x.startsWith("schedule."))).toEqual([]);
  });

  it("an unknown or stopped Side is refused, nothing is stored on the Hub", async () => {
    world = sideWorld();
    const h = await world.hub({ start: false });
    expect(await h.client.request({ type: "schedule.create", side: "ssh:nobody", task: task(world.app) })).toMatchObject({ code: "unknown_side" });
    expect(await h.client.request({ type: "schedule.create", side: SIDE, task: task(world.app) })).toMatchObject({ code: "side_not_ready" });
    expect(await list(h.client)).toMatchObject({ tasks: [] });
    expect(stored(join(h.dir, "schedules"))).toEqual([]);
  });

  it("a change on the Side reaches the Hub's browser, not an attached Hub", async () => {
    world = sideWorld();
    const h = await attached();
    // A second Hub that attaches to this Hub.
    const above = await world.hub({ spawn: async () => world.pipe([], [], h.daemon) });
    const direct = await connect(h.daemon);
    const through = await above.client.request({ type: "schedule.list" });
    expect(through.type).toBe("reply");
    await new Promise((r) => setTimeout(r, 300));
    direct.inbox.length = 0;
    const virtual: string[] = [];
    above.pipes.length = 0;
    const tap = world.pipe([], [], h.daemon);
    tap.stdout.on("data", (d) => virtual.push(String(d)));
    tap.stdin.write('{"c":1,"o":1}\n');
    await new Promise((r) => setTimeout(r, 200));
    const hubOfSide = await attached();
    await create(hubOfSide.client);
    await vi.waitFor(() => expect(direct.inbox.map((m) => m.type)).toContain("schedule.changed"), { timeout: 8000 });
    expect(virtual.join("")).toContain("daemon_hello");
    expect(virtual.join("")).not.toContain("schedule.changed");
  });
});

describe("the Grace period of a Side", () => {
  it("does not end a scheduled run that waits for a permission answer", async () => {
    world = sideWorld({ side: { query: permissionQuery as never } });
    // A request is stamped with the real time: the scheduler's clock must agree, or it is timed out at once.
    world.clock.now = Date.now();
    const h = await attached();
    const exit = vi.fn();
    const t = await create(h.client, { mode: "default" });
    await ok(h.client, { type: "schedule.run", taskId: t.id });
    await vi.waitFor(async () => expect((await history(h.client, t.id))[0]?.sessionId).toBeTruthy(), { timeout: 8000 });
    // No pipe and no browser on this attach server: only the run holds the Grace period.
    const server = createAttachServer({ accept: world.side.accept, busy: world.side.busy, browsers: () => 0, stopIdle: () => {}, exit, version: "1.0.0", startedBy: "attach", graceMs: 200, tickMs: 20 });
    await new Promise((r) => setTimeout(r, 800));
    expect(exit).not.toHaveBeenCalled();
    const sessionId = (await history(h.client, t.id))[0]!.sessionId!;
    await ok(h.client, { type: "session.subscribe", sessionId });
    const request = await vi.waitFor(() => {
      const e = h.client.inbox.find((m) => m.type === "event" && m.part.type === "permission_request") as { part: { requestId: string } } | undefined;
      expect(e).toBeDefined();
      return e!.part.requestId;
    });
    await ok(h.client, { type: "permission.respond", requestId: request, decision: "allow" });
    await ended(h.client, t.id);
    await vi.waitFor(() => expect(exit).toHaveBeenCalled(), { timeout: 8000 });
    server.close();
  });
});
