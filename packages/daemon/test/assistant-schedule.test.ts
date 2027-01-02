// @module-tag user-visible
// The Assistant's Scheduled task tools (docs/spec.md "Assistant: scheduled tasks"): what it may see and change, what the card says, which Permission mode a task gets.
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ListResult } from "@claude-ui/protocol";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ToolError } from "../src/daemon-mcp.ts";
import type { AccessLevel } from "../src/assistant/access.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { scheduleWords } from "../src/schedule-words.ts";
import { scheduleTools } from "../src/assistant/schedule.ts";
import { showDaemonCard } from "../src/opencode-shared.ts";
import { createScheduleStore } from "../src/schedule-store.ts";
import { createScheduler } from "../src/scheduler.ts";
import { fakeSessions } from "./fake-sessions.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "asst-sched-")));
afterAll(() => (rmSync(root, { recursive: true, force: true }), vi.useRealTimers()));
const dir = (name: string) => {
  const p = join(root, name);
  mkdirSync(p, { recursive: true });
  return p;
};
const FULL = dir("shop-web");
const NONE = dir("billing");
const HOME = join(root, "assistant");
const ME = "assistant-1";
const ZONE = "Europe/Prague";
// Monday 10:00 in Europe/Prague.
const NOW = Date.parse("2026-12-28T09:00:00Z");
beforeEach(() => void (vi.useFakeTimers({ toFake: ["Date"] }), vi.setSystemTime(NOW)));

function setup(o: { mode?: string; full?: string[]; far?: ReturnType<typeof farSide>; noLocal?: boolean; info?: object; scheduled?: boolean } = {}) {
  const levels: Record<string, AccessLevel> = Object.fromEntries([...(o.noLocal ? [] : [FULL]), ...(o.full ?? [])].map((p) => [p, "full" as const]));
  const levelOf = (cwd: string): AccessLevel => levels[cwd] ?? "none";
  const access = {
    levelOf,
    storedHasAccess: (p: string) => levelOf(p) === "full",
    grantedOn: () => o.far?.granted ?? [],
    sideLevelOf: (_side: string, path: string): AccessLevel => (o.far?.granted.includes(path) ? "full" : "none"),
    need(cwd: string, project = cwd) {
      if (levelOf(cwd) !== "full") throw new ToolError(`No access to ${project}: call request_access and wait for the user's answer.`);
    },
  };
  let mode = o.mode ?? "default";
  const settings: { sessions: { engine?: string }; projects: { overrides: object } } = { sessions: {}, projects: { overrides: {} } };
  const store = createScheduleStore(undefined);
  const started: unknown[] = [];
  const scheduler = createScheduler({
    store,
    start: async (task) => (started.push(task), { sessionId: "run-1", local: false }),
    allowed: (p) => p as string,
    visible: () => true,
    sideOf: () => undefined,
    isAssistantDir: (p) => p === HOME,
    isRepo: () => true,
    sessionState: () => undefined,
    sessions: { has: () => true, stored: async () => ({ cwd: FULL, archived: false }) },
    changed: () => {},
    requests: () => [],
    expire: () => false,
    limit: () => undefined,
    archive: () => {},
    notify: () => {},
    targetable: () => undefined,
    inTurn: () => false,
    allowBypass: true,
    everyMs: 0,
  });
  const deps = {
    assistantDir: HOME,
    inheritSchedule: () => (o.scheduled ? { fromScheduled: true } : {}),
    sessions: fakeSessions(new Map([[ME, { info: () => ({ permissionMode: mode, ...o.info }) }]]), {
      list: async (): Promise<ListResult> => ({ sessions: [], projects: [FULL, NONE], worktrees: {}, recentProjects: [], permissionModes: [] }) as unknown as ListResult,
    }),
    real: (p: string) => p,
    models: () => [
      { value: "default", supportsAutoMode: true },
      { value: "sonnet", supportsAutoMode: true },
      { value: "haiku", supportsAutoMode: false },
    ],
    catalogues: { byName: () => ({}) },
    appSettings: { get: () => settings },
    scheduler: () => scheduler,
    sideOf: () => undefined,
    sides: o.far && { list: () => [{ id: "ssh:dev", label: "SSH: dev", state: o.far!.state === "offline" ? "off" : "ready" }], call: o.far.call },
    sideSchedules: o.far && (() => o.far!.schedules),
  } as unknown as AssistantDeps;
  const tools = scheduleTools(deps, access as never);
  const tool = (name: string) => tools.find((t) => t.name === name)!;
  const ctx = { sessionId: ME, cwd: join(root, "assistant") };
  // As daemon-mcp does: the parsed input.
  const call = async (name: string, args: Record<string, unknown> = {}) => (await tool(name).run(ctx, z.object(tool(name).shape).parse(args) as never)) as any;
  // A card stays unanswered (or is denied) until `allow`.
  const card = async (name: string, args: Record<string, unknown>) => {
    const title = await tool(name).title!(ctx, args);
    const c = (await tool(name).details!(ctx, args))!;
    return { title, rows: Object.fromEntries(c.details.map((r) => [r.label, r.value])), allow: () => c.onAllow?.() };
  };
  return { call, card, tool, settings, scheduler, store, started, setMode: (m: string) => void (mode = m), tasks: () => scheduler.list().tasks };
}

/** A Side with the Project /srv/app (access) and, inside it, /srv/app/secret (none); `sent`: every request it got. */
function farSide(state: "ready" | "old" | "offline" = "ready") {
  const row = (id: string, cwd: string) => ({ id, name: `Far ${id}`, prompt: "p", cwd, side: "ssh:dev", target: { kind: "main" }, schedule: { kind: "manual" }, timeZone: ZONE, enabled: true, createdAt: 0, updatedAt: 0, from: 0, nextRuns: [] });
  const tasks = [row("f1", "/srv/app"), row("f2", "/srv/app/secret")];
  const sent: { type: string; side?: string; author?: string }[] = [];
  const far = {
    state,
    granted: ["/srv/app"],
    sent,
    changes: () => sent.filter((m) => m.type.startsWith("schedule.") && m.type !== "schedule.list"),
    call: async (_id: string, msg: { type: string; side?: string; author?: string; task?: object; taskId?: string; patch?: object }) => {
      sent.push(msg);
      const result =
        msg.type === "session.list"
          ? { sessions: [], projects: ["/srv/app", "/srv/app/secret", "/srv/shop-web"], engines: [{ engine: "claude" }] }
          : msg.type === "settings.get"
            ? { settings: { sessions: {}, projects: { overrides: {} } } }
            : msg.type === "models.list"
              ? { models: [{ value: "default", supportsAutoMode: false }] }
              : msg.type === "schedule.history"
                ? { runs: [] }
                : { task: row("f3", "/srv/app") };
      return { type: "reply", reqId: "", result };
    },
    schedules: {
      list: async () => ({ tasks: tasks as never, features: [], sides: [{ side: "ssh:dev", label: "SSH: dev", state: far.state }] }),
      ownerOf: (id: string) => (tasks.some((t) => t.id === id) ? "ssh:dev" : undefined),
      refuse: () => (far.state === "ready" ? undefined : far.state === "old" ? { code: "side_unsupported", message: "Update Claude UI there" } : { code: "side_not_ready", message: "not running" }),
    },
  };
  return far;
}

const PROMPT = "Triage the new issues.\nLabel each one.";
const weekdays = { name: "Triage", prompt: PROMPT, project: "shop-web", schedule: { kind: "cron", expr: "0 9 * * 1-5" }, timeZone: ZONE };

describe("schedule_create", () => {
  it("shows the schedule in words, the next run, the mode and the whole prompt; only the approved call stores the task", async () => {
    const { call, card, tasks } = setup();
    const { title, rows } = await card("schedule_create", weekdays);
    expect(title).toBe('Create scheduled task "Triage"');
    expect(rows.Project).toContain("shop-web");
    expect(rows.Project).toContain(FULL);
    expect(rows.Schedule).toBe("Weekdays, 09:00 (Europe/Prague)");
    expect(rows["Next run"]).toMatch(/Tue.*29 Dec 2026.*09:00/);
    expect(rows["Permission mode"]).toBe("Ask before edits");
    expect(rows.Prompt).toBe(PROMPT);
    expect(rows.Problem).toBeUndefined();
    expect(tasks()).toEqual([]);
    const r = await call("schedule_create", weekdays);
    expect(r.task).toMatchObject({ when: "Weekdays, 09:00", mode: "default", engine: "claude", state: "active" });
    expect(tasks()).toMatchObject([{ cwd: FULL, schedule: { kind: "cron", expr: "0 9 * * 1-5" }, prompt: PROMPT, mode: "default", target: { kind: "main" } }]);
  });

  it("lowers bypass to auto, auto to default without model support, refuses bypass as a value, leaves an OpenCode config mode unset", async () => {
    const bypass = setup({ mode: "bypassPermissions" });
    expect((await bypass.call("schedule_create", weekdays)).task.mode).toBe("auto");
    const auto = setup({ mode: "auto" });
    const r = await auto.call("schedule_create", { ...weekdays, model: "haiku" });
    expect(r.task.mode).toBe("default");
    expect(r.modeNote).toContain("auto is not available");
    for (const mode of ["bypassPermissions", "dontAsk"]) expect(z.object(auto.tool("schedule_create").shape).safeParse({ ...weekdays, mode }).success).toBe(false);
    const oc = setup({ mode: "config" });
    await oc.call("schedule_create", { ...weekdays, engine: "opencode" });
    expect(oc.tasks()[0]!.mode).toBeUndefined();
  });

  it("is refused when the Assistant's mode changed while the card was open", async () => {
    const { call, card, setMode, tasks } = setup();
    (await card("schedule_create", weekdays)).allow();
    setMode("acceptEdits");
    await expect(call("schedule_create", weekdays)).rejects.toThrow("permission mode changed");
    expect(tasks()).toEqual([]);
  });

  it("a denied card leaves nothing behind: the same call later runs", async () => {
    const { call, card, setMode } = setup();
    await card("schedule_create", weekdays);
    setMode("bypassPermissions");
    await expect(call("schedule_create", weekdays)).resolves.toBeTruthy();
  });

  it("a blank prompt is refused before the card", () => {
    const { tool } = setup();
    expect(z.object(tool("schedule_create").shape).safeParse({ ...weekdays, prompt: "  " }).success).toBe(false);
  });

  it("says on the card that a one-time task in the past will fail", async () => {
    const { call, card, tasks } = setup();
    const past = { ...weekdays, schedule: { kind: "once", at: "2026-12-01T09:00" } };
    expect((await card("schedule_create", past)).rows.Problem).toBe("The time is in the past. The call will fail.");
    await expect(call("schedule_create", past)).rejects.toThrow("The time is in the past");
    expect(tasks()).toEqual([]);
  });
});

describe("a task that runs in the Assistant", () => {
  const { project: _, ...rest } = weekdays;
  const across = { ...rest, assistant: true };

  it("is made after approval without a project, on the Assistant's own engine and model, never above its mode", async () => {
    const { call, card, tasks } = setup({ mode: "acceptEdits", info: { engine: "opencode", model: "acme/large" } });
    const { rows } = await card("schedule_create", across);
    expect(rows).toMatchObject({ "Run in": "New Assistant session", Engine: "OpenCode, model acme/large", "Permission mode": "Edit automatically" });
    expect(rows.Project).toContain("the Assistant");
    expect(rows.Problem).toBeUndefined();
    expect(tasks()).toEqual([]);
    expect((await call("schedule_create", across)).task).toMatchObject({ project: "Assistant", runIn: "assistant" });
    expect(tasks()).toMatchObject([{ cwd: HOME, target: { kind: "main" }, engine: "opencode", model: "acme/large", mode: "acceptEdits" }]);
    expect((await call("schedules_list")).tasks).toHaveLength(1);
    expect((await setup({ mode: "bypassPermissions" }).call("schedule_create", across)).task.mode).toBe("auto");
  });

  it("moves between a project and the Assistant", async () => {
    const { call, scheduler, tasks } = setup();
    const { id: taskId } = (await scheduler.create({ name: "n", prompt: "p", cwd: FULL, target: { kind: "worktree" }, schedule: { kind: "manual" }, mode: "default" })) as { id: string };
    await call("schedule_update", { taskId, assistant: true });
    expect(tasks()[0]).toMatchObject({ cwd: HOME, target: { kind: "main" } });
    await call("schedule_update", { taskId, project: "shop-web" });
    expect(tasks()[0]).toMatchObject({ cwd: FULL });
  });

  it("refuses a project next to it, no place at all, a worktree and Codex before the card", async () => {
    const { card } = setup();
    for (const [args, why] of [[{ ...across, project: "shop-web" }, "either"], [rest, "Give `project` or"], [{ ...across, newWorktree: true }, "no worktrees"], [{ ...across, engine: "codex" }, "Claude or OpenCode only"]] as const)
      expect((await card("schedule_create", args)).rows.Problem).toContain(why);
  });

  it("cannot change tasks from its own run", () => {
    const { tool } = setup({ scheduled: true });
    const refused = (name: string) => tool(name).refuse?.({ sessionId: ME, cwd: HOME });
    for (const name of ["schedule_create", "schedule_update", "schedule_pause", "schedule_run", "schedule_delete"]) expect(refused(name), name).toContain("cannot change scheduled tasks");
    expect(refused("schedules_list")).toBeUndefined();
  });
});

describe("a task of a project without access", () => {
  it("is not listed and reads as an unknown task everywhere; no task moves there", async () => {
    const { call, card, scheduler, tasks } = setup();
    const hidden = (await scheduler.create({ name: "Invoices", prompt: "secret prompt", cwd: NONE, target: { kind: "main" }, schedule: { kind: "manual" } })) as { id: string };
    const before = JSON.stringify(tasks());
    expect((await call("schedules_list")).tasks).toEqual([]);
    for (const [name, extra] of [["schedule_read", {}], ["schedule_update", { name: "x" }], ["schedule_pause", { paused: true }], ["schedule_run", {}], ["schedule_delete", {}]] as const)
      for (const taskId of [hidden.id, "made-up"]) {
        await expect(call(name, { taskId, ...extra }), name).rejects.toThrow(new RegExp(`^unknown scheduled task ${taskId}$`));
        if (name === "schedule_read") continue;
        const { title, rows } = await card(name, { taskId, ...extra });
        expect(title).not.toContain("Invoices");
        expect(rows.Problem).toBe(`unknown scheduled task ${taskId}. The call will fail.`);
        expect(JSON.stringify(rows)).not.toContain("secret");
      }
    await expect(call("schedules_list", { project: "billing" })).rejects.toThrow("call request_access");
    const own = (await call("schedule_create", weekdays)).task;
    await expect(call("schedule_update", { taskId: own.taskId, project: "billing" })).rejects.toThrow("call request_access");
    await expect(call("schedule_create", { ...weekdays, project: "billing" })).rejects.toThrow("call request_access");
    await call("schedule_delete", { taskId: own.taskId });
    expect(JSON.stringify(tasks())).toBe(before);
  });
});

describe("managing a task", () => {
  const user = { name: "Nightly", prompt: "old prompt", cwd: FULL, target: { kind: "main" }, schedule: { kind: "cron", expr: "0 9 * * *" }, timeZone: ZONE, engine: "claude" } as const;

  it("a new prompt lowers a bypass task and a task without a mode, and the card shows it; a new name keeps the mode", async () => {
    for (const [mode, label] of [["bypassPermissions", "Bypass permissions"], [undefined, "Project default"]] as const) {
      const { call, card, scheduler, tasks } = setup();
      const { id } = (await scheduler.create({ ...user, ...(mode && { mode }) })) as { id: string };
      await call("schedule_update", { taskId: id, name: "Renamed" });
      expect(tasks()[0]!.mode).toBe(mode);
      const { rows } = await card("schedule_update", { taskId: id, prompt: "new prompt" });
      expect(rows["Permission mode"]).toBe(`${label} → Ask before edits`);
      expect(rows["New prompt"]).toBe("new prompt");
      await call("schedule_update", { taskId: id, prompt: "new prompt" });
      expect(tasks()[0]).toMatchObject({ prompt: "new prompt", mode: "default", name: "Renamed" });
    }
  });

  it("a new prompt on a task without an engine never stays without both engine and mode", async () => {
    const { call, scheduler, tasks, settings } = setup({ mode: "config" });
    settings.sessions.engine = "opencode";
    const { id } = (await scheduler.create({ name: "n", prompt: "old", cwd: FULL, target: { kind: "main" }, schedule: { kind: "manual" } })) as { id: string };
    await call("schedule_update", { taskId: id, prompt: "model text" });
    // Unset mode means OpenCode's config only while the Engine is pinned: a later Project default could be Claude with bypass.
    expect(tasks()[0]).toMatchObject({ engine: "opencode", prompt: "model text" });
    expect(tasks()[0]!.mode).toBeUndefined();
  });

  it("a task in an existing session: reads its target, takes a new time, refuses a new prompt", async () => {
    const { call, card, scheduler, tasks } = setup();
    const { id } = (await scheduler.create({ name: "n", prompt: "old", cwd: FULL, target: { kind: "session", sessionId: "s-9" }, schedule: { kind: "manual" }, timeZone: ZONE }, "user")) as { id: string };
    expect((await call("schedule_read", { taskId: id })).task).toMatchObject({ runIn: "existing session", targetSessionId: "s-9", mode: "the session's own" });
    const { rows } = await card("schedule_update", { taskId: id, prompt: "model text" });
    expect(rows.Problem).toContain("Only the user can change what runs there.");
    await expect(call("schedule_update", { taskId: id, prompt: "model text" })).rejects.toThrow("Only the user");
    const timed = await card("schedule_update", { taskId: id, schedule: { kind: "cron", expr: "*/10 * * * *" } });
    expect(timed.rows).toMatchObject({ "Run in": "Existing session", "Permission mode": "The session's own", Engine: "The session's own" });
    await call("schedule_update", { taskId: id, schedule: { kind: "cron", expr: "*/10 * * * *" } });
    expect(tasks()[0]).toMatchObject({ prompt: "old", schedule: { expr: "*/10 * * * *" } });
    await call("schedule_pause", { taskId: id, paused: true });
    expect((await card("schedule_pause", { taskId: id, paused: false })).rows.Problem).toBeUndefined();
    expect((await call("schedule_pause", { taskId: id, paused: false })).task.state).toBe("active");
    expect(tasks()[0]!.mode).toBeUndefined();
  });

  // GH-1452: the card was approved and the call then failed.
  it("refuses a move of a task with a check command before the card, and keeps an unchanged project", { tags: ["regression"] }, async () => {
    const { call, card, scheduler, tasks } = setup({ full: [NONE] });
    const { id } = (await scheduler.create({ ...user, mode: "plan", checkCommand: "true" }, "user")) as { id: string };
    expect((await card("schedule_update", { taskId: id, project: "billing" })).rows.Problem).toContain("Only the user can move it");
    const same = await card("schedule_update", { taskId: id, project: "shop-web", name: "Renamed" });
    expect(same.rows.Problem).toBeUndefined();
    same.allow();
    await call("schedule_update", { taskId: id, project: "shop-web", name: "Renamed" });
    expect(tasks()[0]).toMatchObject({ name: "Renamed", checkCommand: "true" });
  });

  it("another engine clears model and effort", async () => {
    const { call, scheduler, tasks } = setup();
    const { id } = (await scheduler.create({ ...user, model: "sonnet", effort: "high" })) as { id: string };
    await call("schedule_update", { taskId: id, engine: "codex" });
    expect(tasks()[0]).toMatchObject({ engine: "codex" });
    expect(tasks()[0]!.model).toBeUndefined();
    expect(tasks()[0]!.effort).toBeUndefined();
  });

  it("pause, resume, run, read and delete reach the scheduler, each with a card that names the task", async () => {
    const { call, card, scheduler, started, tasks } = setup();
    const { id } = (await scheduler.create({ ...user, mode: "plan" })) as { id: string };
    expect((await card("schedule_pause", { taskId: id, paused: true })).title).toBe('Pause scheduled task "Nightly"');
    expect((await call("schedule_pause", { taskId: id, paused: true })).task.state).toBe("paused");
    expect((await card("schedule_pause", { taskId: id, paused: false })).title).toBe('Resume scheduled task "Nightly"');
    expect((await call("schedule_pause", { taskId: id, paused: false })).task.state).toBe("active");
    const run = await card("schedule_run", { taskId: id });
    expect(run.rows).toMatchObject({ Schedule: "Daily, 09:00 (Europe/Prague)", "Next run": "Now", "Permission mode": "Plan mode", Prompt: "old prompt" });
    expect((await call("schedule_run", { taskId: id })).run.trigger).toBe("manual");
    await scheduler.settled();
    expect(started).toHaveLength(1);
    const read = await call("schedule_read", { taskId: id });
    expect(read.task.prompt).toBe("old prompt");
    expect(read.runs).toMatchObject([{ trigger: "manual" }]);
    expect((await card("schedule_delete", { taskId: id })).rows["Next run"]).toBe("None");
    expect(await call("schedule_delete", { taskId: id })).toEqual({ deleted: true });
    expect(tasks()).toEqual([]);
  });
});

it("the card's rows reach the request the OpenCode engines show", async () => {
  const shown: unknown[][] = [];
  const details = [{ label: "Prompt", value: "x" }];
  showDaemonCard({ opts: { permissionCard: async () => ({ input: {}, title: "t", details }) } as never, id: "s", tool: "mcp__assistant__schedule_run", input: {}, pending: () => true, show: (...a) => void shown.push(a), allowOnce: () => {} });
  await vi.waitFor(() => expect(shown).toEqual([["t", undefined, details]]));
});

it.each([
  ["5 * * * *", "Hourly at :05"],
  ["*/15 * * * *", "Every 15 minutes"],
  ["0 */6 * * *", "Every 6 hours"],
  ["0 9 * * *", "Daily, 09:00"],
  ["30 8 * * 1-5", "Weekdays, 08:30"],
  ["0 9 * * 1,4", "Monday, Thursday, 09:00"],
  ["0 9 * * 7", "Sunday, 09:00"],
  ["0 9 1 * *", "Monthly on day 1, 09:00"],
  ["60 9 * * *", "Cron: 60 9 * * *"],
  ["*/7 * * * *", "Cron: */7 * * * *"],
  ["0 9 1 * 1", "Cron: 0 9 1 * 1"],
])("scheduleWords(%s) is %s", (expr, words) => expect(scheduleWords({ kind: "cron", expr })).toBe(words));

describe("a task of a project on a Side", () => {
  const there = { ...weekdays, project: "app" };

  it("creates it there after approval, with the Side on the card", async () => {
    const far = farSide();
    const { call, card, tasks } = setup({ far });
    const { rows } = await card("schedule_create", there);
    expect(Object.keys(rows)[0]).toBe("Side");
    expect(rows.Side).toBe("SSH: dev");
    // A denied card sends no change.
    expect(far.changes()).toEqual([]);
    expect((await call("schedule_create", there)).task).toMatchObject({ side: "SSH: dev" });
    expect(far.changes()).toMatchObject([{ type: "schedule.create", side: "local", author: "agent", task: { cwd: "/srv/app" } }]);
    expect(tasks()).toEqual([]);
  });

  it("neither lists nor changes a task of a project without access", async () => {
    const far = farSide();
    const { call } = setup({ far });
    expect((await call("schedules_list")).tasks.map((t: { taskId: string }) => t.taskId)).toEqual(["f1"]);
    for (const [name, extra] of [["schedule_read", {}], ["schedule_update", { name: "x" }], ["schedule_delete", {}]] as const) await expect(call(name, { taskId: "f2", ...extra })).rejects.toThrow(/^unknown scheduled task f2$/);
    expect(far.changes()).toEqual([]);
  });

  it("refuses a project name on two machines with the choices, and a move to another computer", async () => {
    const far = farSide();
    far.granted.push("/srv/shop-web");
    const { call } = setup({ far });
    await expect(call("schedule_create", weekdays)).rejects.toThrow(/Several projects are named shop-web.*this computer.*SSH: dev \/srv\/shop-web/);
    await expect(call("schedule_update", { taskId: "f1", project: FULL })).rejects.toThrow("cannot move to another computer");
    expect(far.changes()).toEqual([]);
  });

  it("gives the choices when the name is here without access and on a Side with access", async () => {
    const far = farSide();
    far.granted.push("/srv/shop-web");
    const { call } = setup({ far, noLocal: true });
    await expect(call("schedule_create", weekdays)).rejects.toThrow(/Several projects are named shop-web.*this computer.*SSH: dev \/srv\/shop-web/);
  });

  it("says why a Side that is not connected or too old takes no task", async () => {
    await expect(setup({ far: farSide("old") }).call("schedule_create", there)).rejects.toThrow("Update Claude UI there");
    const off = setup({ far: farSide("offline") });
    expect((await off.call("schedules_list")).notes).toEqual([expect.stringContaining("side_connect")]);
    await expect(off.call("schedule_read", { taskId: "f1" })).rejects.toThrow("side_connect");
  });
});
