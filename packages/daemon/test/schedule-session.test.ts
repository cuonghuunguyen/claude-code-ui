// @module-tag user-visible
// The Scheduled task tools of a normal session (docs/spec.md "Scheduled tasks from any session"): own project only, never a mode above the session's, a card for every change.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ScheduledTaskInput } from "@claude-ui/protocol";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createSessionScheduleGroups } from "../src/schedule-session.ts";
import { createScheduleStore } from "../src/schedule-store.ts";
import { createScheduler } from "../src/scheduler.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sess-sched-")));
afterAll(() => (rmSync(root, { recursive: true, force: true }), vi.useRealTimers()));
const dir = (name: string) => {
  const p = join(root, name);
  mkdirSync(p, { recursive: true });
  return p;
};
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=alice", "-c", "user.email=alice@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, stdio: "pipe" });
const SHOP = dir("shop-web");
const OTHER = dir("billing");
git(SHOP, "init", "-q", "-b", "main");
git(SHOP, "commit", "-q", "--allow-empty", "-m", "init");
const TREE = join(root, "shop-web-feature");
git(SHOP, "worktree", "add", "-q", TREE, "-b", "feature");

const ZONE = "Europe/Prague";
// Monday 10:00 in Europe/Prague.
const NOW = Date.parse("2026-12-28T09:00:00Z");
beforeEach(() => void (vi.useFakeTimers({ toFake: ["Date"] }), vi.setSystemTime(NOW)));

/** The config folder can lie inside an added project. */
const ASSISTANT = join(SHOP, "config", "assistant");

type O = { mode?: string; agent?: string; engine?: string; cwd?: string; barred?: boolean; inTurn?: boolean };
function setup(o: O = {}) {
  const info = { permissionMode: o.mode ?? "default", agent: o.agent, engine: o.engine ?? "claude" };
  const scheduler = createScheduler({
    store: createScheduleStore(undefined),
    start: async () => ({ sessionId: "run-1", local: false }),
    allowed: (p) => p as string,
    visible: () => true,
    sideOf: () => undefined,
    isAssistantDir: () => false,
    isRepo: () => true,
    sessionState: () => undefined,
    hasSession: () => true,
    changed: () => {},
    requests: () => [],
    expire: () => false,
    limit: () => undefined,
    archive: () => {},
    notify: () => {},
    storedSession: async () => ({ cwd: SHOP, archived: false }),
    targetable: () => undefined,
    inTurn: () => false,
    allowBypass: true,
    everyMs: 0,
  });
  const lineage = { barred: () => !!o.barred, inTurn: () => !!o.inTurn };
  const groups = createSessionScheduleGroups(
    {
      scheduler: () => scheduler,
      appSettings: { get: () => ({ sessions: {}, projects: { overrides: {} } }) },
      sessions: new Map([["s1", { info: () => info }]]),
      models: () => [
        { value: "default", supportsAutoMode: true },
        { value: "haiku", supportsAutoMode: false },
      ],
      catalogues: { byName: () => ({}) },
      projects: { list: () => [SHOP, OTHER] },
      real: (p: string) => p,
      allowed: (p: string) => p,
      isAssistantDir: (p: string) => p === ASSISTANT,
    } as never,
    { lineage, isAssistant: () => false, pluginDir: undefined },
  );
  const tools = groups[0]!.tools;
  const tool = (name: string) => tools.find((t) => t.name === name)!;
  const ctx = { sessionId: "s1", cwd: o.cwd ?? SHOP };
  // As daemon-mcp does: the refusal, then the parsed input.
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const no = tool(name).refuse?.(ctx);
    if (no) throw new Error(no);
    return (await tool(name).run(ctx, z.object(tool(name).shape).parse(args) as never)) as any;
  };
  const card = async (name: string, args: Record<string, unknown>) => {
    const title = await tool(name).title!(ctx, args);
    const c = (await tool(name).details!(ctx, args))!;
    return { title, rows: Object.fromEntries(c.details.map((r) => [r.label, r.value])), allow: () => c.onAllow?.() };
  };
  const stored = async (input: Partial<ScheduledTaskInput> = {}) => {
    const t = await scheduler.create({ name: "Nightly", prompt: "Check.", cwd: SHOP, target: { kind: "main" }, schedule: { kind: "manual" }, timeZone: ZONE, ...input }, "user");
    if ("code" in t) throw new Error(t.message);
    return t.id;
  };
  return { groups, tool, call, card, stored, scheduler, tasks: () => scheduler.list().tasks };
}

const weekdays = { name: "Triage", prompt: "Triage the new issues.\nLabel each one.", schedule: { kind: "cron", expr: "0 9 * * 1-5" }, timeZone: ZONE };
const CHANGING = ["schedule_create", "schedule_update", "schedule_pause", "schedule_run", "schedule_delete"];

describe("a normal session", () => {
  it("shows the task on the card and stores it only when the call runs: main checkout, also from a worktree", async () => {
    const { call, card, tasks } = setup({ cwd: TREE });
    const { title, rows, allow } = await card("schedule_create", weekdays);
    expect(title).toBe('Create scheduled task "Triage"');
    expect(rows.Project).toBe(`shop-web (${SHOP})`);
    expect(rows.Schedule).toBe("Weekdays, 09:00 (Europe/Prague)");
    expect(rows["Next run"]).toMatch(/Tue.*29 Dec 2026.*09:00/);
    expect(rows["Permission mode"]).toBe("Ask before edits");
    expect(rows.Prompt).toBe(weekdays.prompt);
    // A denied card: nothing calls the tool.
    expect(tasks()).toHaveLength(0);
    allow();
    await call("schedule_create", weekdays);
    expect(tasks()).toMatchObject([{ name: "Triage", cwd: SHOP, engine: "claude", mode: "default" }]);
  });

  it("asks in every mode for the changing tools only", () => {
    const { groups } = setup();
    for (const g of groups) expect(g.tools.filter((t) => t.alwaysAsk).map((t) => t.name)).toEqual(CHANGING);
  });

  it("sees and changes the tasks of its own project only, the same from a worktree", async () => {
    const main = setup();
    const mine = await main.stored();
    const theirs = await main.stored({ name: "Invoices", cwd: OTHER });
    expect((await main.call("schedules_list")).tasks.map((t: { taskId: string }) => t.taskId)).toEqual([mine]);
    const tree = setup({ cwd: TREE });
    const same = await tree.stored();
    expect((await tree.call("schedules_list")).tasks.map((t: { taskId: string }) => t.taskId)).toEqual([same]);
    for (const [name, args] of [["schedule_read", {}], ["schedule_update", { name: "x" }], ["schedule_pause", { paused: true }], ["schedule_run", {}], ["schedule_delete", {}]] as const)
      await expect(main.call(name, { taskId: theirs, ...args })).rejects.toThrow(`unknown scheduled task ${theirs}`);
    await expect(main.call("schedule_create", { ...weekdays, project: OTHER })).rejects.toThrow("Only this project");
    await expect(main.call("schedule_create", { ...weekdays, project: "billing" })).rejects.toThrow("Only this project");
    await main.call("schedule_create", { ...weekdays, project: TREE });
    expect(main.tasks().at(-1)).toMatchObject({ cwd: TREE });
  });

  it.each([
    ["default", undefined, "claude", "auto", "default", true],
    ["plan", undefined, "claude", "default", "plan", true],
    ["acceptEdits", undefined, "claude", "auto", "acceptEdits", true],
    ["auto", undefined, "claude", "acceptEdits", "acceptEdits", false],
    ["bypassPermissions", undefined, "claude", undefined, "auto", false],
    ["default", "plan", "opencode", "default", "plan", true],
  ])("own mode %s (agent %s, %s), asked %s: the task runs in %s", async (mode, agent, engine, asked, stored, lowered) => {
    const { call, card, tasks } = setup({ mode, agent, engine });
    const args = { ...weekdays, ...(asked && { mode: asked }) };
    const { rows } = await card("schedule_create", args);
    expect(rows["Permission mode"]!.includes("above this session's own mode")).toBe(lowered);
    const r = await call("schedule_create", args);
    expect(tasks()[0]!.mode).toBe(stored);
    expect(!!r.modeNote).toBe(lowered);
  });

  it.each(["auto", "bypassPermissions"] as const)("lowers the stored %s mode of a task whose prompt it changes", async (mode) => {
    const { call, stored, tasks } = setup();
    const id = await stored({ mode });
    await call("schedule_update", { taskId: id, prompt: "Something else." });
    expect(tasks()[0]!.mode).toBe("default");
  });

  it("neither sees nor makes a task of the Assistant, also when its folder lies in the project", async () => {
    const { call, stored, tasks } = setup();
    mkdirSync(ASSISTANT, { recursive: true });
    const id = await stored({ cwd: ASSISTANT });
    expect((await call("schedules_list")).tasks).toEqual([]);
    await expect(call("schedule_delete", { taskId: id })).rejects.toThrow("unknown scheduled task");
    await expect(call("schedule_create", { ...weekdays, project: ASSISTANT })).rejects.toThrow("Only this project");
    expect(tasks()).toHaveLength(1);
  });

  it("changes the times of a task in an existing session, not its prompt", async () => {
    const { call, stored, tasks } = setup();
    const id = await stored({ target: { kind: "session", sessionId: "s9" } });
    await call("schedule_update", { taskId: id, schedule: { kind: "cron", expr: "0 10 * * *" } });
    expect(tasks()[0]!.schedule).toEqual({ kind: "cron", expr: "0 10 * * *" });
    await expect(call("schedule_update", { taskId: id, prompt: "x" })).rejects.toThrow("Only the user");
  });

  it.each([
    [{ inTurn: true }, /started by a schedule/],
    [{ barred: true }, /a schedule started/],
  ])("refuses the changes in %o, not the list", async (o, text) => {
    const { call, tool } = setup(o);
    for (const name of CHANGING) expect(tool(name).refuse!({ sessionId: "s1", cwd: SHOP })).toMatch(text);
    await expect(call("schedules_list")).resolves.toMatchObject({ tasks: [] });
  });
});
