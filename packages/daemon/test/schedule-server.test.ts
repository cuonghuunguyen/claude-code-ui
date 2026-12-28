// @module-tag user-visible
// GH-1448: a due Scheduled task starts a session in the daemon, with no browser connected.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { ScheduledRun, ScheduledTaskInput, ServerMessage } from "@claude-ui/protocol";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL } from "@claude-ui/protocol";
import { createDaemon } from "../src/server.ts";
import { createSettings } from "../src/settings.ts";
import { calls, fakeQuery, inputs } from "./fake-query.ts";

const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const servers: { close(): unknown }[] = [];
afterAll(() => servers.forEach((s) => s.close()));
vi.spyOn(console, "log").mockImplementation(() => {});
vi.spyOn(console, "warn").mockImplementation(() => {});

async function harness(extra: Partial<Parameters<typeof createDaemon>[0]> = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sched-server-")));
  const appSettings = createSettings({ file: join(dir, "settings.json") });
  const clock = { now: Date.parse("2027-03-01T00:30:00Z") };
  const http = createDaemon({ webRoot: dir, roots: [dir], query: fakeQuery as never, token, appSettings, claudeDir: join(dir, ".claude"), scheduler: { everyMs: 50, now: () => clock.now }, ...extra });
  servers.push(http);
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const port = (http.address() as AddressInfo).port;
  const connect = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
    const inbox: ServerMessage[] = [];
    ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
    await new Promise((r) => ws.once("open", r));
    const request = async (msg: object) => {
      const reqId = Math.random().toString(36);
      ws.send(JSON.stringify({ ...msg, reqId }));
      return vi.waitFor(() => inbox.find((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId) ?? Promise.reject(new Error("no reply")), { timeout: 5000 }) as unknown as Promise<{ type: string; result?: any; code?: string; message?: string }>;
    };
    return { request, inbox, close: () => ws.close() };
  };
  const client = await connect();
  const task = (o: Partial<ScheduledTaskInput> = {}) => ({ name: "Nightly check", prompt: `check ${Math.random()}`, cwd: dir, target: { kind: "main" }, schedule: { kind: "manual" }, timeZone: "UTC", ...o });
  const create = async (o: Partial<ScheduledTaskInput> = {}) => {
    const r = await client.request({ type: "schedule.create", task: task(o) });
    expect(r.type, r.message).toBe("reply");
    return r.result.task;
  };
  const history = async (taskId: string, c = client): Promise<ScheduledRun[]> => (await c.request({ type: "schedule.history", taskId })).result.runs;
  const ended = (taskId: string, n = 1, c = client) =>
    vi.waitFor(async () => {
      const runs = await history(taskId, c);
      expect(runs.filter((r) => r.endedAt)).toHaveLength(n);
      return runs;
    }, { timeout: 5000 });
  const sessions = async (c = client) => (await c.request({ type: "session.list" })).result.sessions as any[];
  return { dir, appSettings, clock, client, connect, task, create, history, ended, sessions };
}
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
const promptsSent = () => inputs.map((m) => JSON.stringify(m.message.content));

describe("scheduled tasks in the daemon", { timeout: 30_000 }, () => {
  it("starts a due task with no client connected, with its prompt, settings and name", async () => {
    const h = await harness();
    const t = await h.create({ schedule: { kind: "cron", expr: "0 * * * *" }, model: "haiku", effort: "low", mode: "plan" });
    h.client.close();
    h.clock.now = Date.parse("2027-03-01T01:00:00Z");
    await vi.waitFor(() => expect(promptsSent().some((p) => p.includes(t.prompt))).toBe(true), { timeout: 5000 });
    expect(calls.find((o) => o.cwd === h.dir && o.title)).toMatchObject({ model: "haiku", effort: "low", permissionMode: "plan", title: "Nightly check" });
    const c = await h.connect();
    const [run] = await h.ended(t.id, 1, c);
    expect(run).toMatchObject({ outcome: "finished", trigger: "schedule", cwd: h.dir });
    expect((await h.sessions(c)).find((s) => s.id === run!.sessionId)).toMatchObject({ scheduledTaskId: t.id });
  });

  it("uses the Project's model, effort and mode when the task sets none", async () => {
    const h = await harness();
    h.appSettings.setProject("local", h.dir, { model: "haiku", effort: "high", mode: "acceptEdits" });
    const t = await h.create();
    await h.client.request({ type: "schedule.run", taskId: t.id });
    await h.ended(t.id);
    expect(calls.find((o) => o.cwd === h.dir && o.title)).toMatchObject({ model: "haiku", effort: "high", permissionMode: "acceptEdits" });
  });

  it("makes a new worktree for each run, and deleting the task keeps the sessions", async () => {
    const h = await harness();
    git(h.dir, "init", "-q", "-b", "main");
    writeFileSync(join(h.dir, "a.txt"), "a");
    git(h.dir, "add", "a.txt");
    git(h.dir, "commit", "-qm", "first");
    const t = await h.create({ target: { kind: "worktree" } });
    for (const n of [1, 2]) {
      await h.client.request({ type: "schedule.run", taskId: t.id });
      await h.ended(t.id, n);
    }
    const runs = await h.history(t.id);
    expect(new Set([h.dir, ...runs.map((r) => r.cwd)]).size).toBe(3);
    expect((await h.client.request({ type: "schedule.delete", taskId: t.id })).type).toBe("reply");
    expect((await h.sessions()).map((s) => s.id)).toEqual(expect.arrayContaining(runs.map((r) => r.sessionId)));
    expect((await h.client.request({ type: "schedule.list" })).result).toEqual({ tasks: [], features: [] });
  });

  it("records a run that cannot start as failed and leaves no session or worktree", async () => {
    const h = await harness();
    const sub = join(h.dir, "gone");
    mkdirSync(sub);
    const t = await h.create({ cwd: sub });
    rmSync(sub, { recursive: true });
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    expect(run).toMatchObject({ outcome: "failed", reason: { code: "folder_gone" } });
    expect(run!.sessionId).toBeUndefined();

  });

  it("removes the new session and worktree when the prompt is not taken", async () => {
    // The CLI of the run cannot start.
    const h = await harness({ query: ((a: Parameters<typeof fakeQuery>[0]) => { if (a.options?.title) throw new Error("no CLI"); return fakeQuery(a); }) as never });
    git(h.dir, "init", "-q", "-b", "main");
    git(h.dir, "commit", "-qm", "first", "--allow-empty");
    const t = await h.create({ target: { kind: "worktree" } });
    await h.client.request({ type: "schedule.run", taskId: t.id });
    const [run] = await h.ended(t.id);
    expect(run).toMatchObject({ outcome: "failed", reason: { code: "prompt_failed" } });
    expect(await h.sessions()).toEqual([]);
    expect(git(h.dir, "worktree", "list").trim().split("\n")).toHaveLength(1);
    expect(git(h.dir, "branch", "--list").trim().split("\n")).toHaveLength(1);
  });

  it("refuses a folder on a Side", async () => {
    const h = await harness({ sides: new Proxy({ pathSide: () => "ubuntu", list: () => [{ id: "ubuntu", label: "Ubuntu" }], ready: () => [] } as Record<string, unknown>, { get: (o, k) => (k === "then" ? undefined : (o[k as string] ?? (() => undefined))) }) as never });
    const r = await h.client.request({ type: "schedule.create", task: h.task() });
    expect(r).toMatchObject({ code: "side_unsupported", message: expect.stringContaining("Ubuntu") });
  });
});
