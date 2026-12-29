// Shared by the Codex daemon tests: a real daemon and the fake `codex` binary (fixtures/codex/fake-codex-bin.mjs).
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect } from "vitest";
import WebSocket from "ws";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type ServerMessage, type SettingsPatch } from "@claude-ui/protocol";
import { transcriptFile } from "../src/claude-catalogue.ts";
import { LOGIN_ENV } from "../src/codex-account.ts";
import { createProjects } from "../src/projects.ts";
import { createSettings } from "../src/settings.ts";
import { createDaemon } from "../src/server.ts";
import type { Sides } from "../src/sides.ts";
import { fakeQuery } from "./fake-query.ts";

export const BIN = fileURLToPath(new URL("./fixtures/codex/fake-codex-bin.mjs", import.meta.url));
const OPENCODE = fileURLToPath(new URL("./fixtures/opencode/fake-opencode-bin.mjs", import.meta.url));
const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** A name of the daemon for a browser on another machine. */
export const OTHER_HOST = "box.example.com";
export const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
export const until = async (cond: () => boolean, ms = 15_000) => {
  for (let i = 0; i < ms / 25 && !cond(); i++) await new Promise((r) => setTimeout(r, 25));
  expect(cond()).toBe(true);
};

const cleanups: (() => unknown)[] = [];
afterEach(() => Promise.all(cleanups.splice(0).map((c) => c())));

export async function boot(o: { codex?: false | "switch"; env?: Record<string, string>; transcripts?: string[]; script?: string; allowBypass?: boolean; idleCloseMs?: number; /** How often due reminders are looked for. */ remindMs?: number; /** The uploads folder, cleaned up at once and often. */ uploadDir?: string; settings?: SettingsPatch; /** The Claude SDK; default: fakeQuery. */ query?: unknown; /** The fake `opencode` with these agents (none: its own) and one text turn per prompt; without it OpenCode is missing. */ opencode?: { agents?: object[] }; /** The folder of an earlier boot: the daemon after a restart. */ root?: string; port?: number; /** The machines this daemon is the Hub of. */ sides?: Sides; /** A daemon in a WSL distro: its Hub counts as the same machine. */ wsl?: true; scheduler?: { everyMs: number; now: () => number } } = {}) {
  const root = o.root ?? realpathSync(mkdtempSync(join(tmpdir(), "cx-")));
  const project = join(root, "project");
  const other = join(root, "other");
  mkdirSync(project, { recursive: true });
  mkdirSync(other, { recursive: true });
  const projectsDir = join(root, "claude", "projects");
  for (const id of o.transcripts ?? []) {
    const file = transcriptFile(projectsDir, project, id);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, "");
  }
  const logFile = join(root, "fake.log");
  // The variables of the developer that could give Codex a login are off.
  const env: Record<string, string> = { ...Object.fromEntries(LOGIN_ENV.map((n) => [n, ""])), FAKE_CODEX_LOG: logFile, FAKE_CODEX_DATA: join(root, "threads.json"), ...(o.script && { FAKE_CODEX_SCRIPT: o.script }), ...o.env };
  const appSettings = createSettings();
  if (o.settings) appSettings.set(o.settings);
  /** Claude session ids the daemon asked the SDK about. */
  const asked: string[] = [];
  const projects = createProjects();
  projects.open(project);
  projects.open(other);
  const opencodeData = join(root, "opencode.json");
  if (o.opencode) writeFileSync(opencodeData, JSON.stringify({ sessions: [], messages: {}, ...o.opencode }));
  const http = createDaemon({
    webRoot: root,
    roots: [root],
    query: (o.query ?? fakeQuery) as never,
    token,
    projects,
    appSettings,
    settingsFile: join(root, "sessions.json"),
    claudeDir: join(root, "claude"),
    assistantDir: join(root, "assistant"),
    projectsDir,
    ...(o.uploadDir ? { uploadDir: o.uploadDir, uploadSweepMs: 50, uploadSweepFirstMs: 10 } : { uploadSweepMs: 0 }),
    hostnames: [OTHER_HOST],
    ...(o.sides && { sides: o.sides }),
    ...(o.wsl && { openExternal: { run: async () => {}, editors: () => new Map(), winPath: async (p: string) => p } }),
    idleCloseMs: o.idleCloseMs,
    scheduler: o.scheduler,
    ...(o.remindMs && { backReminders: { everyMs: o.remindMs } }),
    ...(o.allowBypass && { allowBypass: true }),
    history: {
      listSessions: (async () => []) as never,
      getSessionInfo: (async (id: string) => (asked.push(id), o.transcripts?.includes(id) ? { sessionId: id, cwd: project, summary: "From Claude", lastModified: 1 } : undefined)) as never,
      getSessionMessages: (async () => []) as never,
    },
    opencode: o.opencode ? { command: [process.execPath, OPENCODE], env: () => ({ FAKE_OPENCODE_DATA: opencodeData }) } : { command: [process.execPath, join(root, "no-opencode")] },
    ...(o.codex !== false && { codex: { command: [process.execPath, BIN], env, ...(o.codex === "switch" && { switch: true }) } }),
  });
  await new Promise<void>((r) => http.listen(o.port ?? 0, "127.0.0.1", r));
  const port = (http.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
  /** A second connection: `host` = the name its browser uses. */
  const connect = async (host = `127.0.0.1:${port}`, scheme: "http" | "https" = "http") => {
    const other = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { headers: { host, origin: `${scheme}://${host}` } });
    const got: ServerMessage[] = [];
    other.on("message", (d) => got.push(JSON.parse(String(d))));
    await new Promise((r, no) => (other.once("open", r), other.once("error", no)));
    cleanups.push(() => other.close());
    return { got, request: (msg: object) => ask(other, got, msg) };
  };
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once("open", r));
  let n = 0;
  const ask = async (on: WebSocket, got: ServerMessage[], msg: object) => {
    const reqId = `r${++n}`;
    on.send(JSON.stringify({ ...msg, reqId }));
    await until(() => got.some((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId));
    return got.find((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId) as unknown as { type: "reply" | "error"; result: any; code: string; message: string };
  };
  const request = (msg: object) => ask(ws, inbox, msg);
  const log = () => {
    try {
      return readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as { pid: number; argv?: string[]; done?: string; msg?: { id?: number | string; method?: string; params?: any; result?: any; error?: any } });
    } catch {
      return [];
    }
  };
  /** The pids of the app-servers started so far. */
  const servers = () => log().filter((l) => l.argv?.includes("app-server")).map((l) => l.pid);
  const sent = (method: string) => log().filter((l) => l.msg?.method === method).map((l) => l.msg!.params);
  const close = () => (ws.close(), http.close());
  // The daemon logs the end of the connection: after the last test, vitest reports that as an error.
  const closed = new Promise<void>((r) => ws.once("close", () => setTimeout(r, 20)));
  cleanups.push(() => (close(), closed));
  const create = (cwd = project) => request({ type: "session.create", cwd, engine: "codex" });
  const list = async () => (await request({ type: "session.list" })).result as { sessions: any[]; engines: any[]; projects: string[] };
  /** The parts of the session's events so far, the last state of each id, in order of first appearance. */
  const parts = (sessionId: string): any[] => {
    const byId = new Map<string, any>();
    for (const m of inbox as any[]) if (m.type === "event" && m.sessionId === sessionId) byId.set(`${m.part.type}:${m.part.id}`, m.part);
    return [...byId.values()];
  };
  const events = (sessionId: string): any[] => (inbox as any[]).filter((m) => m.type === "event" && m.sessionId === sessionId).map((m) => m.part);
  /** A subscribed Codex session, in `mode`. */
  const session = async (mode?: string) => {
    const id = (await create()).result.session.id as string;
    await request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    if (mode && mode !== "default") expect(await request({ type: "session.setPermissionMode", sessionId: id, mode })).toMatchObject({ type: "reply" });
    return id;
  };
  const state = (id: string) => events(id).filter((p) => p.type === "session_state").at(-1)?.state as string | undefined;
  const prompt = async (id: string, text = "go") => expect(await request({ type: "session.prompt", sessionId: id, text })).toMatchObject({ type: "reply" });
  /** The turn of the last prompt ended. */
  const idle = async (id: string) => until(() => state(id) === "idle" && events(id).some((p) => p.type === "turn_result" || p.type === "turn_interrupted"));
  const card = async (id: string, n = 1, type = "permission_request") => {
    await until(() => parts(id).filter((p) => p.type === type).length >= n);
    return parts(id).filter((p) => p.type === type)[n - 1];
  };
  const respond = (part: { requestId: string }, decision: "allow" | "allow_always" | "deny", message?: string) => request({ type: "permission.respond", requestId: part.requestId, decision, ...(message && { message }) });
  /** The answers the daemon gave to the app-server's requests. */
  const answers = () => log().filter((l) => l.msg && !l.msg.method && l.msg.id !== undefined).map((l) => l.msg!.result ?? l.msg!.error);
  return { daemon: http, root, port, inbox, connect, project, other, env, asked, appSettings, request, create, list, log, servers, sent, close, parts, events, session, state, prompt, idle, card, respond, answers };
}

export const THREAD = "00000000-0000-7000-8000-000000000001";
export const TURN = "00000000-0000-7000-8000-000000000002";
export type Line = { method: string; params: object; /** A notification: no answer is waited for. */ notify?: true; /** The turn waits here until the daemon sends `method`. */ client?: true; /** Codex refuses that request. */ error?: string; /** A request whose answer is not waited for. */ open?: true };

/** A script of the fake: a turn that sends `lines` and waits for the answer to each request (of any decision). Thread and turn ids are the recording's placeholders. `open`: the turn does not complete. `method`: the request that starts it. `failed`: it ends with this error. */
export function script(lines: Line[], o: { open?: true; method?: "thread/compact/start" | "thread/shellCommand" | "review/start"; failed?: object } = {}): string {
  let id = 0;
  const all = [
    { from: "client", msg: { id: 900, method: o.method ?? "turn/start", params: { threadId: THREAD, clientUserMessageId: "client-prompt" } } },
    { from: "server", msg: { id: 900, result: { turn: { id: TURN } } } },
    // A review has no `turn/started` of its own id: the lines tell the one Codex sends.
    ...(o.method === "review/start" ? [] : [{ from: "server", msg: { method: "turn/started", params: { threadId: THREAD, turn: { id: TURN } } } }]),
    ...lines.flatMap((l): object[] => (l.client ? [{ from: "client", msg: { id: 900 + ++id, method: l.method, params: l.params } }, ...(l.error ? [{ from: "server", msg: { id: 900 + id, result: undefined, error: { code: -32600, message: l.error } } }] : [])] : [{ from: "server", ...(l.open && { open: true }), msg: { ...(!l.notify && { id: id++ }), method: l.method, params: { threadId: THREAD, turnId: TURN, ...l.params } } }])),
    ...(o.open ? [] : [{ from: "server", msg: { method: "turn/completed", params: { threadId: THREAD, turn: { id: TURN, status: o.failed ? "failed" : "completed", items: [], error: o.failed ?? null, durationMs: 1 } } } }]),
  ];
  const file = join(mkdtempSync(join(tmpdir(), "cxs-")), "script.jsonl");
  writeFileSync(file, all.map((l) => JSON.stringify(l)).join("\n"));
  return file;
}

/** A script of the fake for a goal: the turns Codex starts itself after `thread/goal/set`, with their own ids. */
export function goalScript(lines: { method: string; params: object; client?: true; notify?: true }[]): string {
  let id = 0;
  const all = [
    { from: "client", msg: { id: 900, method: "thread/goal/set", params: { threadId: THREAD } } },
    ...lines.map((l) => (l.client ? { from: "client", msg: { id: 900 + ++id, method: l.method, params: l.params } } : { from: "server", msg: { ...(!l.notify && { id: id++ }), method: l.method, params: { threadId: THREAD, ...l.params } } })),
  ];
  const file = join(mkdtempSync(join(tmpdir(), "cxg-")), "script.jsonl");
  writeFileSync(file, all.map((l) => JSON.stringify(l)).join("\n"));
  return file;
}

/** A call of a daemon tool: its item and Codex's request. `extra` goes into both, as `threadId` of a subagent. */
export const toolCall = (namespace: string, tool: string, args: unknown, callId: string, extra: object = {}): Line[] => [
  { notify: true, method: "item/started", params: { item: { type: "dynamicToolCall", id: callId, namespace, tool, arguments: args, status: "inProgress", contentItems: null, success: null }, ...extra } },
  { method: "item/tool/call", params: { callId, namespace, tool, arguments: args, ...extra } },
];
