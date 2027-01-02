// @module-tag user-visible
// GH-1466: Scheduled tasks of a project on a Side. The Side stores and runs them; the Hub forwards the requests and merges the lists.
import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { PassThrough } from "node:stream";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScheduledTaskRow, ScheduleListResult } from "@claude-ui/protocol";
import { scheduleTools } from "../src/assistant/schedule.ts";
import { createSideSchedules } from "../src/side-schedules.ts";
import { createAttachServer } from "../src/side-daemon.ts";
import type { SideProcess } from "../src/sides.ts";
import { fakeQuery, permissionQuery } from "./fake-query.ts";
import { claudeUi, connect, LABEL, ok, SIDE, sideWorld, START, task, tmp, type Client } from "./side-hub-harness.ts";
import { fakeSessions } from "./fake-sessions.ts";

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

describe("the scheduled task tools of a session on a Side", () => {
  it("creates and manages a task of its own project, which the Side stores", async () => {
    const clis: Options[] = [];
    world = sideWorld({ side: { query: ((a: Parameters<typeof fakeQuery>[0]) => (clis.push(a.options!), fakeQuery(a))) as never } });
    const h = await attached();
    const other = join(world.root, "other");
    mkdirSync(other);
    const foreign: ScheduledTaskRow = (await ok(h.client, { type: "schedule.create", side: SIDE, task: task(other) })).task;
    const id = (await ok(h.client, { type: "session.create", cwd: world.app })).session.id;
    await ok(h.client, { type: "session.prompt", sessionId: id, text: "hi", images: [] });
    const cli = await claudeUi(await vi.waitFor(() => clis.find((o) => o.sessionId === id) ?? Promise.reject(new Error("no CLI"))));
    expect([cli.scheduleTools.length, cli.plugin]).toEqual([7, true]);
    const made = JSON.parse(await cli.call("schedule_create", { name: "From the Side", prompt: "p", schedule: { kind: "manual" } }));
    const taskId: string = made.taskId ?? made.task?.taskId ?? made.id;
    expect(sideStore().map((t) => t.id)).toContain(taskId);
    expect(stored(join(h.dir, "schedules"))).toEqual([]);
    expect(await rowOf(h.client, taskId)).toMatchObject({ side: SIDE, cwd: world.app });
    await cli.call("schedule_update", { taskId, name: "Renamed" });
    await cli.call("schedule_pause", { taskId, paused: true });
    expect(await rowOf(h.client, taskId)).toMatchObject({ name: "Renamed", enabled: false });
    expect(await cli.call("schedule_read", { taskId: foreign.id })).not.toContain(foreign.name + '"');
    expect(await cli.call("schedules_list", {})).not.toContain(foreign.id);
    await cli.call("schedule_delete", { taskId });
    expect(sideStore().map((t) => t.id)).toEqual([foreign.id]);
  });
});

describe("the Assistant's scheduled task tools", () => {
  /** The Assistant's tools on the Hub `h`, with full access to the Side's project; `run` answers "ok" or the error. */
  function assistant(h: Awaited<ReturnType<typeof attached>>) {
    const deps = {
      sides: h.sides,
      sideSchedules: () => ({ list: () => list(h.client), refuse: () => undefined, ownerOf: () => undefined }),
      sessions: fakeSessions(new Map([["a", { info: () => ({ permissionMode: "default" }) }]]), {
        list: async () => ({ projects: [], worktrees: {} }),
      }),
      real: (p: string) => p,
      sideOf: () => undefined,
      models: () => [],
      catalogues: { byName: () => ({}) },
      appSettings: { get: () => ({ sessions: {}, projects: { overrides: {} } }) },
      scheduler: () => ({ list: () => ({ tasks: [], features: [] }) }),
    };
    const access = { sideLevelOf: () => "full", grantedOn: () => [world.app], levelOf: () => "none", need: () => {}, storedHasAccess: () => false };
    const tools = scheduleTools(deps as never, access as never);
    return (name: string, args: object) => tools.find((t) => t.name === name)!.run({ sessionId: "a", cwd: h.root } as never, args as never).then(() => "ok", (e: Error) => e.message);
  }
  const fromTheAssistant = { name: "From the Assistant", prompt: "p", project: "app", schedule: { kind: "manual" } };

  it("create a task on a real Side", async () => {
    world = sideWorld();
    const run = assistant(await attached());
    expect(await run("schedule_create", fromTheAssistant)).toBe("ok");
    expect(sideStore()).toEqual([expect.objectContaining({ name: "From the Assistant", cwd: world.app })]);
  });

  it("reads, pauses and deletes a task whose folder on the Side is gone", { tags: ["regression"] }, async () => {
    world = sideWorld();
    const run = assistant(await attached());
    await run("schedule_create", fromTheAssistant);
    const taskId = sideStore()[0]!.id;
    rmSync(world.app, { recursive: true });
    expect([await run("schedule_read", { taskId }), await run("schedule_pause", { taskId, paused: true }), await run("schedule_delete", { taskId })]).toEqual(["ok", "ok", "ok"]);
    expect(sideStore()).toEqual([]);
  });
});

describe("what the Hub keeps of a Side that is away", () => {
  /** A Side that the Hub cannot reach again after `gone()`. */
  async function reachable() {
    let up = true;
    const dir = tmp("ss-hub-");
    const copy = join(dir, "side-schedules.json");
    const store = { read: () => (existsSync(copy) ? JSON.parse(readFileSync(copy, "utf8")) : undefined), write: (d: object) => writeFileSync(copy, JSON.stringify(d)) };
    const hubWith = async (start = true) => {
      const pipes: SideProcess[] = [];
      const h = await world.hub({ dir, start: false, options: { sideSchedulesStore: store }, spawn: async () => (up ? world.pipe(pipes) : Promise.reject(new Error("unreachable"))) });
      if (start) await h.sides.start(SIDE);
      return { ...h, pipes };
    };
    return { dir, copy, hubWith, drop: (h: { pipes: SideProcess[] }) => ((up = false), h.pipes.at(-1)!.stdin.end()), back: () => (up = true) };
  }
  const offline = async (c: Client) => vi.waitFor(async () => expect((await list(c)).sides).toEqual([expect.objectContaining({ state: "offline", asOf: expect.any(Number) })]), { timeout: 8000 });
  const ready = async (c: Client) => vi.waitFor(async () => expect((await list(c)).sides).toEqual([expect.objectContaining({ state: "ready" })]), { timeout: 8000 });

  it("a disconnected Side keeps its last list, also after a Hub restart, and starts nothing on the Hub", async () => {
    world = sideWorld();
    const r = await reachable();
    const h = await r.hubWith();
    await ready(h.client);
    const t = (await ok(h.client, { type: "schedule.create", side: SIDE, task: task(world.app, { schedule: { kind: "cron", expr: "0 * * * *" } }) })).task;
    await ready(h.client);
    r.drop(h);
    await offline(h.client);
    h.daemon.close();
    const again = await r.hubWith(false);
    world.clock.now = START + 31 * 60_000;
    await new Promise((x) => setTimeout(x, 300));
    await offline(again.client);
    expect(await rowOf(again.client, t.id)).toMatchObject({ side: SIDE, name: t.name, nextRuns: [] });
    expect(await again.client.request({ type: "schedule.update", taskId: t.id, patch: { enabled: false } })).toMatchObject({ code: "side_not_ready" });
    expect(stored(join(r.dir, "schedules"))).toEqual([]);
    expect(existsSync(join(r.dir, "schedules", "scheduled-runs.json"))).toBe(false);
  });

  it("a Side that is gone from the Hub drops the copy; its tasks stay there", async () => {
    world = sideWorld();
    const r = await reachable();
    writeFileSync(r.copy, JSON.stringify({ v: 1, sides: { "ssh:removed": { label: "SSH: removed", asOf: 1, features: [], tasks: [] } } }));
    const h = await r.hubWith();
    await ready(h.client);
    await ok(h.client, { type: "schedule.create", side: SIDE, task: task(world.app) });
    await vi.waitFor(() => expect(Object.keys(JSON.parse(readFileSync(r.copy, "utf8")).sides)).toEqual([SIDE]));
    expect(sideStore()).toHaveLength(1);
  });

  it("after a reconnect: finished runs send nothing, a failed run one, a second reconnect none", async () => {
    world = sideWorld();
    const r = await reachable();
    const h = await r.hubWith();
    await ready(h.client);
    const make = async (o: object) => (await ok(h.client, { type: "schedule.create", side: SIDE, task: task(world.app, { schedule: { kind: "cron", expr: "0 * * * *" }, ...o }) })).task;
    await make({ name: "fine" });
    await make({ name: "broken", checkCommand: "no_such_command_xyz" });
    await ready(h.client);
    r.drop(h);
    await offline(h.client);
    h.pushes.length = 0;
    const runsOfSide = () => Object.values(JSON.parse(readFileSync(join(world.cfg, "side-schedules", "scheduled-runs.json"), "utf8")).tasks as Record<string, { runs: { endedAt?: number }[] }>).flatMap((x) => x.runs).filter((x) => x.endedAt);
    for (const [hour, n] of [[1, 2], [2, 4]] as const) {
      world.clock.now = START + hour * 3_600_000;
      await vi.waitFor(() => expect(runsOfSide()).toHaveLength(n), { timeout: 8000 });
    }
    r.back();
    await h.sides.start(SIDE);
    await vi.waitFor(() => expect(h.pushes).toEqual([expect.objectContaining({ title: "broken", body: expect.stringContaining("2 runs failed · "), always: true })]), { timeout: 8000 });
    r.drop(h);
    await offline(h.client);
    r.back();
    await h.sides.start(SIDE);
    await ready(h.client);
    h.daemon.close();
    const again = await r.hubWith();
    await ready(again.client);
    await new Promise((x) => setTimeout(x, 500));
    expect(h.pushes).toHaveLength(1);
    expect(again.pushes).toEqual([]);
  });

  it("after a reconnect: a daemon-paused task and a waiting session send one each; a request pushed before the drop sends none", async () => {
    world = sideWorld({ side: { query: permissionQuery as never } });
    world.clock.now = Date.now();
    const r = await reachable();
    const h = await r.hubWith();
    await ready(h.client);
    const make = async (o: object) => (await ok(h.client, { type: "schedule.create", side: SIDE, task: task(world.app, { mode: "default", permissionTimeoutMinutes: 0, ...o }) })).task;
    const seen = await make({ name: "seen" });
    await ok(h.client, { type: "schedule.run", taskId: seen.id });
    await vi.waitFor(async () => expect((await rowOf(h.client, seen.id))?.waiting).toBeDefined(), { timeout: 8000 });
    const later = await make({ name: "later" });
    const paused = await make({ name: "paused", checkCommand: "no_such_command_xyz", schedule: { kind: "cron", expr: "0 * * * *" } });
    await ready(h.client);
    r.drop(h);
    await offline(h.client);
    h.pushes.length = 0;
    const direct = await connect(world.side);
    await ok(direct, { type: "schedule.run", taskId: later.id });
    for (let i = 1; i <= 3; i++) {
      await ok(direct, { type: "schedule.run", taskId: paused.id });
      await ended(direct, paused.id, i);
    }
    await vi.waitFor(async () => expect((await rowOf(direct, later.id))?.waiting).toBeDefined(), { timeout: 8000 });
    r.back();
    await h.sides.start(SIDE);
    await vi.waitFor(() => expect(h.pushes.map((p) => `${p.title}: ${p.body.split(" · ")[0]}`).sort()).toEqual(["later: Needs input", "paused: Paused"]), { timeout: 8000 });
  });

  it("the first connection sends nothing", async () => {
    world = sideWorld();
    const r = await reachable();
    const first = await r.hubWith();
    await ready(first.client);
    const t = (await ok(first.client, { type: "schedule.create", side: SIDE, task: task(world.app, { checkCommand: "no_such_command_xyz" }) })).task;
    await ok(first.client, { type: "schedule.run", taskId: t.id });
    await ended(first.client, t.id);
    const second = await world.hub();
    await ready(second.client);
    await new Promise((x) => setTimeout(x, 500));
    expect(second.pushes.filter((p) => p.title === t.name)).toEqual([]);
  });
});

describe("late notifications when a request to the Side fails", { tags: ["regression"] }, () => {
  const run = (id: string) => ({ id, due: 100, at: 100, trigger: "schedule", outcome: "failed", endedAt: 101, reason: { code: "x", message: "boom" } });
  const row = (id: string, o: object = {}) => ({ id, name: id, prompt: "p", cwd: "/s/app", target: { kind: "main" }, schedule: { kind: "manual" }, timeZone: "UTC", enabled: true, nextRuns: [], ...o });
  const tasks = [row("a", { last: run("ra") }), row("b", { last: run("rb") })];
  const history = (m: { taskId: string }) => ({ runs: [run(m.taskId === "a" ? "ra" : "rb")] });
  async function reconnect(call: (m: any) => unknown) {
    world = sideWorld();
    const told: string[] = [];
    const s = createSideSchedules({
      sides: { list: () => [{ id: "ssh:dev", label: "dev" }], attachStarted: () => false, onGone: () => () => {}, refresh: async () => {} } as never,
      call: (async (_: string, m: any) => call(m)) as never,
      local: () => ({ tasks: [], features: [] }),
      changed: () => {},
      store: { read: () => ({ v: 1, sides: { "ssh:dev": { label: "dev", asOf: 1, features: [], tasks: [row("a"), row("b")] } } }), write: () => {} },
      push: (p) => void told.push(p.title),
    });
    s.up("ssh:dev", ["schedules"]);
    return { s, told };
  }

  it("a history that fails does not silence the other tasks", async () => {
    const { told } = await reconnect((m) => {
      if (m.type === "schedule.list") return { tasks, features: [] };
      if (m.taskId === "a") throw new Error("no scheduled task a");
      return history(m);
    });
    await vi.waitFor(() => expect(told).toEqual(["a", "b"]));
  });

  it("a first list that times out: the failures are told with the next one", async () => {
    let n = 0;
    const { s, told } = await reconnect((m) => {
      if (m.type !== "schedule.list") return history(m);
      if (!n++) throw new Error("did not answer in 5 s");
      return { tasks, features: [] };
    });
    await new Promise((r) => setTimeout(r, 50));
    await s.list();
    await s.list();
    expect(told).toEqual(["a", "b"]);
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
