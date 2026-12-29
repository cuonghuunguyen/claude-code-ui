// A Hub daemon and a Side daemon in process, joined by createSides over in-memory pipes (no WSL, Docker or ssh). Each has its own
// schedule store, settings and clock.
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { expect, vi } from "vitest";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { Client as McpClient } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import WebSocket from "ws";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type PushPayload, type ServerMessage } from "@claude-ui/protocol";
import { createProjects } from "../src/projects.ts";
import { createDaemon } from "../src/server.ts";
import { createSettings } from "../src/settings.ts";
import { createSides, forwardSidePush, runSide, wslSide, type SideProcess } from "../src/sides.ts";
import { fakeQuery } from "./fake-query.ts";

export const SIDE = "wsl:Ubuntu";
export const LABEL = wslSide("Ubuntu").label;
export const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
export const START = Date.parse("2027-03-01T00:30:00Z");
const history = { listSessions: (async () => []) as never, getSessionInfo: (async () => undefined) as never, getSessionMessages: (async () => []) as never };
export const tmp = (p: string) => realpathSync(mkdtempSync(join(tmpdir(), p)));
type Reply = { type: string; result?: any; code?: string; message?: string };
type DaemonOptions = Parameters<typeof createDaemon>[0];

export type Client = { request(msg: object): Promise<Reply>; inbox: ServerMessage[]; close(): void };
export async function connect(http: { address(): unknown }): Promise<Client> {
  await vi.waitFor(() => expect(http.address()).not.toBeNull());
  const port = (http.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once("open", r));
  const request = async (msg: object) => {
    const reqId = Math.random().toString(36);
    ws.send(JSON.stringify({ ...msg, reqId }));
    return vi.waitFor(() => inbox.find((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId) ?? Promise.reject(new Error(`no reply to ${(msg as { type: string }).type}`)), { timeout: 8000 }) as unknown as Promise<Reply>;
  };
  return { request, inbox, close: () => ws.close() };
}

/** One Side daemon on a folder of its own, which outlives it (`restart`), and the Hubs that attach to it. */
export function sideWorld(o: { side?: Partial<DaemonOptions> } = {}) {
  const clock = { now: START };
  const root = tmp("ss-side-");
  const cfg = tmp("ss-cfg-");
  const app = join(root, "app");
  mkdirSync(app);
  const webRoot = tmp("ss-web-");
  writeFileSync(join(webRoot, "index.html"), "<h1>app</h1>");
  const settings = createSettings({ file: join(cfg, "side-settings.json") });
  const projects = createProjects();
  projects.open(app);
  mkdirSync(join(cfg, "side-schedules"));
  const closers: (() => unknown)[] = [];
  const makeSide = () => {
    const d = createDaemon({ webRoot, token, roots: [root], appSettings: settings, query: fakeQuery as never, projects, settingsFile: join(cfg, "side-sessions.json"), history, listCache: false, modelListWaitMs: 0, claudeDir: join(cfg, "claude"), scheduler: { dir: join(cfg, "side-schedules"), everyMs: 50, now: () => clock.now }, push: { publicKey: "", subscribe: () => false, send: async (p: PushPayload) => world.sidePush(p) }, ...o.side });
    d.listen(0, "127.0.0.1");
    closers.push(() => d.close());
    return d;
  };

  /** A Hub: its pipes to the Side, its daemon (listening) and one browser. */
  async function hub(h: { dir?: string; options?: Partial<DaemonOptions>; start?: boolean; spawn?: () => Promise<SideProcess> } = {}) {
    const dir = h.dir ?? tmp("ss-hub-");
    const hubRoot = join(dir, "root");
    mkdirSync(hubRoot, { recursive: true });
    mkdirSync(join(dir, "schedules"), { recursive: true });
    const pipes: SideProcess[] = [];
    const pushes: PushPayload[] = [];
    /** Every message the Hub wrote to the Side. */
    const sent: string[] = [];
    const sides = createSides({ targets: [wslSide("Ubuntu")], spawn: h.spawn ?? (async () => pipe(pipes, sent)), onPush: forwardSidePush({ send: async (p) => void pushes.push(p) }), posixLocal: true, reconnectMs: [200], restartMs: [200, 200, 200] });
    const daemon = createDaemon({ webRoot, token, roots: [hubRoot], appSettings: createSettings({ file: join(dir, "settings.json") }), query: fakeQuery as never, projects: createProjects(), settingsFile: join(dir, "sessions.json"), history, listCache: false, modelListWaitMs: 0, claudeDir: join(dir, "claude"), codex: { command: [process.execPath, "no-codex"] }, sides, scheduler: { dir: join(dir, "schedules"), everyMs: 50, now: () => clock.now }, push: { publicKey: "", subscribe: () => false, send: async (p: PushPayload) => void pushes.push(p) }, ...h.options });
    await new Promise<void>((r) => daemon.listen(0, "127.0.0.1", () => r()));
    closers.push(() => (daemon.close(), sides.close()));
    const client = await connect(daemon);
    if (h.start !== false) await sides.start(SIDE);
    return { dir, root: hubRoot, sides, daemon, client, pushes, sent, pipes };
  }

  /** A pipe to the running Side daemon; killing it is a pipe drop. */
  function pipe(pipes: SideProcess[], sent: string[] = [], daemon = world.side): SideProcess {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const exit = new EventEmitter();
    const running = runSide({ ready: { schema: [1, 1], version: "1.0.0" }, input: stdin, output: stdout, accept: daemon.accept, onEnd: () => exit.emit("exit", 0) });
    world.sidePush = running.push;
    stdin.on("data", (d) => sent.push(String(d)));
    const p: SideProcess = { stdin, stdout, stderr: new PassThrough(), kill: () => stdin.end(), on: (e, l) => exit.on(e, l) };
    pipes.push(p);
    return p;
  }

  const world = {
    clock,
    root,
    cfg,
    app,
    webRoot,
    side: undefined as unknown as ReturnType<typeof createDaemon>,
    sidePush: (_p: PushPayload) => {},
    makeSide,
    hub,
    pipe,
    close: async () => {
      for (const c of closers.splice(0).reverse()) await c();
    },
  };
  world.side = makeSide();
  return world;
}

export const task = (cwd: string, o: object = {}) => ({ name: "Nightly check", prompt: `check ${Math.random()}`, cwd, target: { kind: "main" }, schedule: { kind: "manual" }, timeZone: "UTC", ...o });

export async function ok(client: Client, msg: object): Promise<any> {
  const r = await client.request(msg);
  expect(r.type, r.message).toBe("reply");
  return r.result;
}

/** What a session's CLI got from the daemon: its claude-ui tools (called as the CLI calls them) and whether the scheduled-tasks plugin came with them. */
export async function claudeUi(o: Options) {
  const server = (o.mcpServers?.["claude-ui"] as { instance?: { connect(t: never): Promise<void> } } | undefined)?.instance;
  const use = async <T>(fn: (c: McpClient) => Promise<T>): Promise<T | undefined> => {
    if (!server) return undefined;
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a as never);
    const c = new McpClient({ name: "t", version: "1" });
    await c.connect(b);
    try {
      return await fn(c);
    } finally {
      await c.close();
    }
  };
  return {
    scheduleTools: ((await use(async (c) => (await c.listTools()).tools.map((t) => t.name))) ?? []).filter((n) => n.startsWith("schedule")),
    plugin: !!o.plugins?.some((p) => p.path.endsWith("scheduled-tasks")),
    call: async (name: string, args: Record<string, unknown>) => ((await use((c) => c.callTool({ name, arguments: args })))!.content as { text: string }[])[0]!.text,
  };
}
