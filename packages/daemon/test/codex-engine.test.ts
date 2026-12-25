// @module-tag user-visible
// @module-tag slow
// The Codex engine over the daemon's WebSocket: a real daemon and the fake `codex` binary (fixtures/codex/fake-codex-bin.mjs).
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { CODEX_MIN, TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type ServerMessage } from "@claude-ui/protocol";
import { transcriptFile } from "../src/claude-catalogue.ts";
import { createProjects } from "../src/projects.ts";
import { createSettings } from "../src/settings.ts";
import { createDaemon } from "../src/server.ts";
import { fakeQuery } from "./fake-query.ts";

const BIN = fileURLToPath(new URL("./fixtures/codex/fake-codex-bin.mjs", import.meta.url));
const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const until = async (cond: () => boolean, ms = 15_000) => {
  for (let i = 0; i < ms / 25 && !cond(); i++) await new Promise((r) => setTimeout(r, 25));
  expect(cond()).toBe(true);
};

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

async function boot(o: { codex?: false; env?: Record<string, string>; transcripts?: string[] } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cx-")));
  const project = join(root, "project");
  const other = join(root, "other");
  mkdirSync(project);
  mkdirSync(other);
  const projectsDir = join(root, "claude", "projects");
  for (const id of o.transcripts ?? []) {
    const file = transcriptFile(projectsDir, project, id);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, "");
  }
  const logFile = join(root, "fake.log");
  const env: Record<string, string> = { FAKE_CODEX_LOG: logFile, ...o.env };
  const appSettings = createSettings();
  /** Claude session ids the daemon asked the SDK about. */
  const asked: string[] = [];
  const projects = createProjects();
  projects.open(project);
  projects.open(other);
  const http = createDaemon({
    webRoot: root,
    roots: [root],
    query: fakeQuery as never,
    token,
    projects,
    appSettings,
    settingsFile: join(root, "sessions.json"),
    claudeDir: join(root, "claude"),
    projectsDir,
    uploadSweepMs: 0,
    history: {
      listSessions: (async () => []) as never,
      getSessionInfo: (async (id: string) => (asked.push(id), o.transcripts?.includes(id) ? { sessionId: id, cwd: project, summary: "From Claude", lastModified: 1 } : undefined)) as never,
      getSessionMessages: (async () => []) as never,
    },
    opencode: { command: [process.execPath, join(root, "no-opencode")] },
    ...(o.codex !== false && { codex: { command: [process.execPath, BIN], env } }),
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const port = (http.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once("open", r));
  let n = 0;
  const request = async (msg: object) => {
    const reqId = `r${++n}`;
    ws.send(JSON.stringify({ ...msg, reqId }));
    await until(() => inbox.some((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId));
    return inbox.find((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId) as unknown as { type: "reply" | "error"; result: any; code: string; message: string };
  };
  const log = () => {
    try {
      return readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as { pid: number; argv?: string[]; msg?: { method?: string; params?: any } });
    } catch {
      return [];
    }
  };
  /** The pids of the app-servers started so far. */
  const servers = () => log().filter((l) => l.argv?.includes("app-server")).map((l) => l.pid);
  const sent = (method: string) => log().filter((l) => l.msg?.method === method).map((l) => l.msg!.params);
  const close = () => (ws.close(), http.close());
  cleanups.push(close);
  const create = (cwd = project) => request({ type: "session.create", cwd, engine: "codex" });
  const list = async () => (await request({ type: "session.list" })).result as { sessions: any[]; engines: any[] };
  return { root, project, other, env, asked, appSettings, request, create, list, log, servers, sent, close };
}

describe("Codex engine", () => {
  it("starts nothing until a Codex session is created", async () => {
    const d = await boot();
    expect((await d.list()).engines.map((e) => e.engine)).toEqual(["claude", "opencode", "codex"]);
    expect(d.log()).toEqual([]);
  });

  it("creates an empty session that is listed with its engine", async () => {
    const d = await boot();
    const created = await d.create();
    const id = created.result.session.id as string;
    expect(id).toMatch(V7);
    expect(created.result.session).toMatchObject({ engine: "codex", state: "idle", permissionMode: "default", permissionModes: ["default"] });
    expect(d.sent("thread/start")).toEqual([{ cwd: d.project, sandbox: "read-only" }]);
    expect((await d.list()).sessions.find((s) => s.id === id)).toMatchObject({ engine: "codex", title: "New session", cwd: d.project });
    expect((await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).type).toBe("reply");
  });

  it("uses one app-server for two folders, also when two creates come at once", async () => {
    const d = await boot();
    const [a, b] = await Promise.all([d.create(), d.create(d.other)]);
    expect([a.type, b.type]).toEqual(["reply", "reply"]);
    expect(d.servers()).toHaveLength(1);
    expect(d.sent("thread/start").map((p) => p.cwd).sort()).toEqual([d.other, d.project].sort());
  });

  it.each([
    ["missing binary", {}, "/nonexistent/codex", "codex_missing", "/nonexistent/codex"],
    ["too old", { FAKE_CODEX_VERSION: "0.100.0" }, "", "codex_old", CODEX_MIN],
    ["exit in the handshake", { FAKE_CODEX_EXIT_ON: "initialize" }, "", "codex_failed", "broken config"],
  ])("%s: an error the user can act on, and the next create works once the cause is gone", async (_name, env, path, code, text) => {
    const d = await boot({ env: env as Record<string, string> });
    d.appSettings.set({ codex: { path } });
    const failed = await d.create();
    expect(failed).toMatchObject({ type: "error", code });
    expect(failed.message).toContain(text);
    expect((await d.request({ type: "codex.status" })).result.state).toBe(code === "codex_missing" ? "missing" : code === "codex_old" ? "old" : "failed");
    for (const k of Object.keys(env)) delete d.env[k];
    await d.request({ type: "settings.set", patch: { codex: { path: "" } } });
    expect((await d.create()).type).toBe("reply");
    expect((await d.request({ type: "codex.status" })).result).toMatchObject({ state: "running", version: "0.179.0" });
  });

  it("restarts after a crash; the first session stays listed", async () => {
    const d = await boot();
    const first = (await d.create()).result.session.id;
    const [pid] = d.servers();
    process.kill(pid!, "SIGKILL");
    await until(() => !alive(pid!));
    const second = await d.create();
    expect(second.type).toBe("reply");
    expect(d.servers()).toHaveLength(2);
    expect((await d.list()).sessions.map((s) => s.id)).toEqual(expect.arrayContaining([first, second.result.session.id]));
  });

  it("a create right after a crash starts a new process, also while the old pipes are still open", { tags: ["regression"] }, async () => {
    // A grandchild keeps the pipes of the first app-server open: its `close` comes later than its `exit`.
    const d = await boot({ env: { FAKE_CODEX_HOLD_PIPES: "1" } });
    await d.create();
    const [pid] = d.servers();
    process.kill(pid!, "SIGKILL");
    await until(() => !alive(pid!));
    delete d.env.FAKE_CODEX_HOLD_PIPES;
    expect((await d.create()).type).toBe("reply");
    expect(d.servers()).toHaveLength(2);
  });

  it("a crash during a create names the signal", { tags: ["regression"] }, async () => {
    const d = await boot({ env: { FAKE_CODEX_HANG_ON: "thread/start" } });
    const creating = d.create();
    await until(() => d.sent("thread/start").length === 1);
    process.kill(d.servers()[0]!, "SIGKILL");
    expect((await creating).message).toBe("Codex stopped: SIGKILL");
  });

  it("ends the app-server with the daemon", async () => {
    const d = await boot();
    await d.create();
    d.close();
    await until(() => !alive(d.servers()[0]!));
  });

  it("ends the app-server with the daemon when it closes during the handshake", async () => {
    const d = await boot({ env: { FAKE_CODEX_HANG_ON: "initialize" } });
    void d.create().catch(() => {});
    await until(() => d.sent("initialize").length === 1);
    d.close();
    await until(() => !alive(d.servers()[0]!));
  });

  it("a changed path stops the running app-server; the next use starts the new binary", async () => {
    const d = await boot();
    await d.create();
    const [pid] = d.servers();
    // The fake as a binary of its own.
    const win = process.platform === "win32";
    const wrapper = join(d.root, win ? "codex.cmd" : "codex");
    writeFileSync(wrapper, win ? `@"${process.execPath}" "${BIN}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${BIN}" "$@"\n`, { mode: 0o755 });
    await d.request({ type: "settings.set", patch: { codex: { path: wrapper } } });
    await until(() => !alive(pid!));
    expect((await d.create()).type).toBe("reply");
    expect(d.servers()).toHaveLength(2);
    expect((await d.request({ type: "codex.status" })).result).toMatchObject({ state: "running", path: wrapper });
  });

  it("refuses a prompt and keeps the session", async () => {
    const d = await boot();
    const id = (await d.create()).result.session.id;
    expect(await d.request({ type: "session.prompt", sessionId: id, text: "hello" })).toMatchObject({ type: "error", code: "prompt_failed", message: "Codex sessions cannot run prompts in this version of claude-ui yet." });
    expect((await d.list()).sessions.some((s) => s.id === id)).toBe(true);
  });

  it("deletes a session; rename and archive are refused", async () => {
    const d = await boot();
    const id = (await d.create()).result.session.id;
    expect(await d.request({ type: "session.rename", sessionId: id, title: "x" })).toMatchObject({ type: "error", message: "Codex sessions cannot be renamed in this version of claude-ui yet." });
    expect(await d.request({ type: "session.archive", sessionId: id, archived: true })).toMatchObject({ type: "error", message: "Codex sessions cannot be archived in this version of claude-ui yet." });
    expect((await d.request({ type: "session.delete", sessionId: id })).type).toBe("reply");
    expect(d.sent("thread/delete")).toEqual([{ threadId: id }]);
    expect((await d.list()).sessions.some((s) => s.id === id)).toBe(false);
  });

  it("a version 7 id with a Claude transcript opens as Claude, an unknown one does not reach Claude, version 4 is unchanged", async () => {
    const claude7 = "01a2ae61-37c6-7953-82d1-6cbd77bf7fea";
    const claude4 = "3f2b8c1a-9d4e-4f6a-8b2c-1e5d7a9c0b3f";
    const d = await boot({ transcripts: [claude7, claude4] });
    for (const id of [claude7, claude4]) expect((await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).result.session.engine).toBe("claude");
    const unknown = "01a2ae61-37c6-7953-82d1-000000000000";
    expect((await d.request({ type: "session.subscribe", sessionId: unknown, sinceSeq: 0 })).type).toBe("error");
    expect(d.asked).not.toContain(unknown);
    expect(d.log()).toEqual([]);
  });

  it("without the engine: no row, no create, no status, and a version 7 Claude id opens as before", async () => {
    const claude7 = "01a2ae61-37c6-7953-82d1-6cbd77bf7fea";
    const d = await boot({ codex: false, transcripts: [claude7] });
    expect((await d.list()).engines.map((e) => e.engine)).toEqual(["claude", "opencode"]);
    expect(await d.create()).toMatchObject({ type: "error", code: "bad_request", message: "no engine codex" });
    expect(await d.request({ type: "codex.status" })).toMatchObject({ type: "error", code: "unknown_type" });
    expect((await d.request({ type: "session.subscribe", sessionId: claude7, sinceSeq: 0 })).result.session.engine).toBe("claude");
  });
});
