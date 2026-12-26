// One driver per adapter: runs a whole Session on that adapter's Engine, replaying a recorded fixture, and collects the Part events the Session emits.
// The Claude adapter replays an SDK recording (fixture-query.ts); OpenCode 1 and 2 run the fake `opencode` binary of test/fixtures with scripted turns.
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Event, SupportTable } from "@claude-ui/protocol";
import type { Engine } from "../../src/engine.ts";
import type { ForkSpec, InlineResult } from "../../src/inline-types.ts";
import { CLAUDE_SUPPORT, claudeEngine } from "../../src/claude-engine.ts";
import { CODEX_SUPPORT, createCodexEngine } from "../../src/codex-engine.ts";
import { createDaemonMcp } from "../../src/daemon-mcp.ts";
import { createForkGroups } from "../../src/fork-guidance.ts";
import { createInlineTask } from "../../src/inline-task.ts";
import { createCodexServer } from "../../src/codex-server.ts";
import { START_POLICY, THREAD_CONFIG } from "../../src/codex-modes.ts";
import { createOpenCodeEngine, OPENCODE_SUPPORT } from "../../src/opencode-engine.ts";
import { createOpenCode2Engine, OPENCODE2_SUPPORT } from "../../src/opencode2-engine.ts";
import { createOpenCodeServer } from "../../src/opencode-server.ts";
import { Session } from "../../src/session.ts";
import { fixtureQuery } from "./fixture-query.ts";

export type AdapterName = "claude" | "opencode1" | "opencode2" | "codex";

/** A running session of one adapter. */
export type Run = {
  adapter: AdapterName;
  engine: Engine;
  session: Session;
  events: Event[];
  /** Sends a prompt and settles when the turn ended (the session is idle again). */
  prompt(text: string): Promise<void>;
  /** Sends a prompt and returns at once: the scenario answers what the turn asks, then calls `settle`. */
  start(text: string): void;
  /** Settles when the turn started by `start` ended. */
  settle(): Promise<void>;
  /** Settles when a part event satisfies `match`; fails after the timeout. */
  waitFor(what: string, match: (part: Event["part"]) => boolean): Promise<void>;
  /** Settles when `done()` is true; fails after the timeout. */
  waitUntil(what: string, done: () => boolean): Promise<void>;
  /** Bash mode: runs `command` in the session cwd and settles when it ended. */
  bash(command: string): Promise<void>;
  /** Runs an inline task for the running `inline_task` call of the turn (the daemon tool calls the engine this way) and returns its result. */
  inline(text: string): Promise<InlineResult>;
  /** The same as a background run (`run_in_background`, GH-1075): settles when the run ended, the engine having shown the card's final result and sent the end notice. */
  inlineBackground(text: string): Promise<InlineResult>;
  /** The end notices (`<task-notification>` texts) the engine sent into the conversation, in order. */
  notices(): string[];
  /** The bodies of the requests the adapter sent to the OpenCode server (its fake logs them) whose path matches; for Codex the params of those whose method matches; none for Claude. */
  requests(path: RegExp): unknown[];
  /** The ids of the prompts whose files the engine asked its runtime to restore (a rewind that is not dry): Claude's `rewindFiles` calls, OpenCode's reverts that restore files. */
  filesRestored(): string[];
  /** Drives a fork run the way the engine starts it: OpenCode through the daemon `fork` tool's call of the engine, Claude by the CLI itself (settles when the fork card ended). */
  fork(spec: ForkSpec): Promise<void>;
  close(): Promise<void>;
};

/** What a scenario needs from a fixture: one name per adapter; the driver maps it to its own file. `claudeInline`: the query of an inline task run (Claude runs it as a query of its own; OpenCode as the next turn of the script). */
export type Fixtures = { claude?: string; claudeInline?: string; opencode1?: string; opencode2?: string; codex?: string };

/** `manual`: the scenario answers permission requests itself; by default the driver allows each once so a recorded turn that asks (turn-edit) completes. */
/** `changed`: the files a rewind would restore (the runtime reports them; none = the turns changed no file). */
export type OpenOptions = { manual?: boolean; changed?: string[] };

export type Driver = { adapter: AdapterName; label: string; /** The adapter's support table, known before a session opens: it decides which scenarios are skipped. */ support: SupportTable; open(fixtures: Fixtures, options?: OpenOptions): Promise<Run> };

const TIMEOUT_MS = 15_000;
/** The `inline_task` call of the parent turn fixtures (hand-inline-call): its tool_use id and its input. */
export const INLINE_CALL = "toolu_inline";
/** The task id of a background inline run (OpenCode: the daemon's `inl_<random>`). */
export const INLINE_TASK_ID = "inl_conformance";
export const INLINE_PROMPT = "Read notes.txt and reply with its first line.";
/** The input of the `fork` call of the parent turn fixtures (hand-fork-call): the engine finds the call by its input. */
export const FORK_SPEC: ForkSpec = { description: "read the notes", prompt: "Read notes.txt and reply with its first line." };
export { STEER_PROMPT, STEER_TEXT } from "./steer.ts";
const claudeFixture = (name: string) => new URL(`../../../protocol/test/fixtures/${name}.jsonl`, import.meta.url);
const BIN1 = fileURLToPath(new URL("../fixtures/opencode/fake-opencode-bin.mjs", import.meta.url));
const BIN2 = fileURLToPath(new URL("../fixtures/opencode2/fake-opencode2-bin.mjs", import.meta.url));
const turn1 = (name: string) => fileURLToPath(new URL(`../fixtures/opencode/turn-${name}.json`, import.meta.url));
const turn2 = (name: string) => fileURLToPath(new URL(`../fixtures/opencode2/turn-${name}.json`, import.meta.url));

const stateOf = (events: Event[]) => [...events].reverse().find((e) => e.part.type === "session_state")?.part;

const until = async (what: string, done: () => boolean) => {
  const deadline = Date.now() + TIMEOUT_MS;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`${what} did not happen in ${TIMEOUT_MS} ms`);
    await new Promise((r) => setTimeout(r, 10));
  }
};

const idle = (events: Event[]) => {
  const s = stateOf(events);
  return s?.type === "session_state" && s.state === "idle";
};

/** A turn ended: the session went busy after `from` events and is idle again. */
const turnEnded = (events: Event[], from: number) => events.slice(from).some((e) => e.part.type === "session_state" && e.part.state === "running") && idle(events);

/** A bash mode command ended: its `bash` part (Claude, OpenCode 2) or Bash tool call (OpenCode 1) is final. Claude runs it with no busy state. */
const commandEnded = (events: Event[], from: number) =>
  events.slice(from).some((e) => (e.part.type === "bash" && e.part.status !== "running") || (e.part.type === "tool_call" && e.part.tool === "Bash" && (e.part.status === "done" || e.part.status === "error"))) && idle(events);

/** The params of the requests the fake `codex` got whose method matches. */
const codexRequests = (logFile: string, method: RegExp) => readFileSync(logFile, "utf8").trim().split("\n").map((l) => (JSON.parse(l) as { msg?: { method?: string; params?: unknown } }).msg).filter((m) => method.test(m?.method ?? "")).map((m) => m!.params);

function runOf(adapter: AdapterName, engine: Engine, session: Session, cleanup: () => Promise<void>, manual = false, logFile?: string, claudeRestored: string[] = [], sent: string[] = []): Run {
  const events: Event[] = [];
  const asked = new Set<string>();
  let started = 0;
  session.subscribe(0, (e) => {
    events.push(e);
    // A recorded turn that asks for permission (turn-edit) is answered "allow once": the permission scenarios have their own replies.
    const p = e.part;
    if (!manual && p.type === "permission_request" && !p.settled && !asked.has(p.requestId)) {
      asked.add(p.requestId);
      queueMicrotask(() => session.respond(p.requestId, { decision: "allow" }));
    }
  });
  const run: Run = {
    adapter,
    engine,
    session,
    events,
    start(text) {
      started = events.length;
      session.prompt(text);
    },
    settle: () => until("the turn to end", () => turnEnded(events, started)),
    waitFor: (what, match) => until(what, () => events.some((e) => match(e.part))),
    waitUntil: (what, done) => until(what, done),
    async prompt(text) {
      const from = events.length;
      session.prompt(text);
      await until("the turn to end", () => turnEnded(events, from));
    },
    async inline(text) {
      // The call the daemon tool would be serving: Claude names it by its tool_use id, OpenCode finds it by its input.
      return session.run.inlineTask({ text, title: text.slice(0, 60), tools: ["Read"], mcp: [], maxTurns: 5 }, { signal: new AbortController().signal, toolUseId: INLINE_CALL, input: { prompt: INLINE_PROMPT } });
    },
    async inlineBackground(text) {
      return session.run.inlineTask({ text, title: text.slice(0, 60), tools: ["Read"], mcp: [], maxTurns: 5 }, { signal: new AbortController().signal, toolUseId: adapter === "claude" ? INLINE_CALL : undefined, input: { prompt: INLINE_PROMPT }, background: true, taskId: INLINE_TASK_ID });
    },
    notices() {
      if (adapter === "claude") return sent;
      // Codex: a turn, or an item without one.
      if (adapter === "codex") return (run.requests(/^(turn\/start|thread\/inject_items)$/) as { input?: { text?: string }[]; items?: { content: { text: string }[] }[] }[]).map((p) => p.input?.[0]?.text ?? p.items?.[0]?.content[0]?.text ?? "").filter((t) => t.startsWith("<task-notification>"));
      // OpenCode 1 posts a prompt of one hidden part to the parent; OpenCode 2 a synthetic message.
      const bodies = run.requests(adapter === "opencode1" ? /\/prompt_async$/ : /\/synthetic$/) as { text?: string; parts?: { text?: string; synthetic?: boolean }[] }[];
      return bodies.flatMap((b) => (adapter === "opencode1" ? (b.parts ?? []).filter((x) => x.synthetic).map((x) => x.text ?? "") : [b.text ?? ""])).filter((t) => t.startsWith("<task-notification>"));
    },
    requests: (path) => (adapter === "codex" ? codexRequests(logFile!, path) : logFile && existsSync(logFile) ? readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { type: string; method?: string; path?: string; body?: unknown }).filter((r) => r.type === "request" && r.method === "POST" && path.test(r.path ?? "")).map((r) => r.body) : []),
    filesRestored() {
      if (adapter === "claude") return claudeRestored;
      // OpenCode 1's revert restores the files with the conversation; OpenCode 2 says so (`files: true`).
      return run.requests(/\/revert(\/stage)?$/).flatMap((b) => { const r = b as { messageID: string; files?: boolean }; return adapter === "opencode1" || r.files ? [r.messageID] : []; });
    },
    async fork(spec) {
      // Claude's CLI forks by itself: the fork card ends when the recording's fork turn is played. In a Codex session the recorded call of the tool runs it.
      if (adapter === "claude" || adapter === "codex") return until("the fork run to end", () => events.some((e) => e.part.type === "subagent" && e.part.agentType === "fork" && e.part.status === "done"));
      const r = await session.run.forkRun(spec, { signal: new AbortController().signal, input: { description: spec.description, prompt: spec.prompt } });
      if (r.status !== "done") throw new Error(`the fork run ended ${r.status}: ${r.error ?? r.text}`);
    },
    async bash(command) {
      const from = events.length;
      session.bash(command);
      await until("the command to end", () => commandEnded(events, from));
    },
    async close() {
      await session.close();
      await cleanup();
    },
  };
  return run;
}

const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), "conformance-")));

const claude: Driver = {
  adapter: "claude",
  label: "Claude",
  support: CLAUDE_SUPPORT,
  async open(f, o) {
    const cwd = scratch();
    // A scenario without a Claude fixture (bash mode: the daemon runs the shell) still needs a query; the fixture is never replayed because the command makes no turn.
    const restored: string[] = [];
    const turns = fixtureQuery(claudeFixture(f.claude ?? "two-turn-text"), { changed: o?.changed, rewound: (id, dryRun) => dryRun || restored.push(id) });
    const inline = f.claudeInline ? fixtureQuery(claudeFixture(f.claudeInline)) : undefined;
    // An inline task runs its own query with the prompt text; the session's query takes the messages of the user.
    // The end notices the engine pushes into the CLI's input are read here as they pass.
    const sent: string[] = [];
    const tap = async function* (input: AsyncIterable<{ message?: { content?: unknown } }>) {
      for await (const m of input) {
        const c = m.message?.content;
        if (typeof c === "string" && c.startsWith("<task-notification>")) sent.push(c);
        yield m;
      }
    };
    const query: typeof turns = (p) => (typeof p.prompt === "string" && inline ? inline(p) : turns(typeof p.prompt === "string" ? p : { ...p, prompt: tap(p.prompt as never) as never })) as ReturnType<typeof turns>;
    const session = new Session(cwd, { engine: claudeEngine, query: query as never });
    return runOf("claude", claudeEngine, session, async () => rmSync(cwd, { recursive: true, force: true }), o?.manual, undefined, restored, sent);
  },
};

function opencode(adapter: "opencode1" | "opencode2"): Driver {
  const v2 = adapter === "opencode2";
  return {
    adapter,
    label: v2 ? "OpenCode 2" : "OpenCode 1",
    support: v2 ? OPENCODE2_SUPPORT : OPENCODE_SUPPORT,
    async open(f, o) {
      const cwd = scratch();
      const script = (v2 ? f.opencode2 : f.opencode1)?.split(",").filter(Boolean).map(v2 ? turn2 : turn1).join(",") ?? "";
      const logDir = scratch();
      const logFile = join(logDir, "requests.jsonl");
      const diff = o?.changed && JSON.stringify(o.changed.map((file) => ({ file, additions: 1, deletions: 0 })));
      const env: Record<string, string> = { FAKE_OPENCODE_LOG: logFile, ...(v2 ? { FAKE_OPENCODE2_SCRIPT: script, ...(diff && { FAKE_OPENCODE2_USER_DIFF: diff }) } : { FAKE_OPENCODE_SCRIPT: script, FAKE_OPENCODE_STORE_TURNS: "1", ...(diff && { FAKE_OPENCODE_USER_DIFF: diff }) }) };
      // OpenCode 2 lists the subagent's session by its parent; the recorded turns name it `ses_child`.
      const dataDir = v2 ? scratch() : undefined;
      if (dataDir) {
        const file = join(dataDir, "data.json");
        // The models: the fake's own two and the one the recordings ran (its window is what the context usage is measured against).
        const model = (providerID: string, id: string) => ({ id, modelID: id, providerID, type: "chat", name: id, capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], enabled: true, status: "active", limit: { context: 1000, output: 100 } });
        writeFileSync(file, JSON.stringify({ sessions: [{ id: "ses_child", directory: cwd, title: "subagent", time: { created: 1, updated: 2 }, parentID: "ses_parent" }], models: [model("fake", "m"), model("fake", "n"), model("deepseek", "deepseek-flash")] }));
        env.FAKE_OPENCODE2_DATA = file;
      }
      const server = createOpenCodeServer({ path: () => "", command: [process.execPath, v2 ? BIN2 : BIN1], env: () => env });
      // A new session as the catalogue makes it: the OpenCode session first (with the rules of its mode), then the Session on its id.
      let engine: Engine;
      let id: string;
      if (v2) {
        const e = createOpenCode2Engine(server);
        const created = await e.createRules("default", cwd);
        const row = await (await server.client()).session.create({ location: { directory: cwd }, permissions: created.rules, ...(created.agent && { agent: created.agent }) });
        e.noteCreated(row.id, created);
        [engine, id] = [e, row.id];
      } else {
        const e = createOpenCodeEngine(server);
        const permission = await e.block("default", cwd);
        const row = await server.request<{ id: string }>("/session", { method: "POST", directory: cwd, timeoutMs: 0, body: { permission } });
        e.noteCreated(row.id, permission);
        [engine, id] = [e, row.id];
      }
      const session = new Session(cwd, { engine, permissionMode: "default" }, { id });
      return runOf(adapter, engine, session, async () => {
        await server.close();
        rmSync(cwd, { recursive: true, force: true });
        rmSync(logDir, { recursive: true, force: true });
        if (dataDir) rmSync(dataDir, { recursive: true, force: true });
      }, o?.manual, logFile);
    },
  };
}

const CODEX_BIN = fileURLToPath(new URL("../fixtures/codex/fake-codex-bin.mjs", import.meta.url));

/** The fake `codex` binary replaying one recording per turn. */
const codex: Driver = {
  adapter: "codex",
  label: "Codex",
  support: CODEX_SUPPORT,
  async open(fixtures, o) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "conf-cx-")));
    const server = createCodexServer({ path: () => "", command: [process.execPath, CODEX_BIN], env: { FAKE_CODEX_SCRIPT: fixtures.codex ?? "plain", FAKE_CODEX_LOG: join(dir, "fake.log") } });
    const engine = createCodexEngine(server);
    const { thread } = await server.request<{ thread: { id: string } }>("thread/start", { cwd: dir, ...START_POLICY, config: THREAD_CONFIG });
    // The daemon's `fork` and `inline_task` tools, as server.ts wires them. The recorded call starts the inline task: `Run.inline` waits for its result.
    let ran!: (r: InlineResult) => void;
    const inline = new Promise<InlineResult>((r) => (ran = r));
    const groups = [
      ...createForkGroups(() => true, (_id, spec, signal, input, toolUseId) => session.run.forkRun(spec, { signal: signal!, input, toolUseId })),
      createInlineTask({ enabled: () => true, run: async (_id, spec, signal, toolUseId, input) => session.run.inlineTask(spec, { signal, toolUseId, input }).then((r) => (ran(r), r)), start: (_id, spec, toolUseId, input, taskId) => session.run.inlineTask(spec, { signal: new AbortController().signal, toolUseId, input, background: true, taskId }).then((r) => (ran(r), r)), output: (_id, id) => session.run.inlineOutput?.(id), stop: (_id, id) => session.run.inlineStop?.(id) }, "codex"),
    ];
    const mcp = createDaemonMcp({ groups, session: () => session });
    const session: Session = new Session(dir, { engine, mcpServers: mcp.mcpServers, toolPolicy: mcp.toolPolicy, daemonTools: { definitions: () => ({}), tools: (id) => mcp.toolsFor(id, "codex") } }, { id: thread.id });
    const run = runOf("codex", engine, session, async () => {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }, o?.manual, join(dir, "fake.log"));
    return Object.assign(run, { inline: () => inline, inlineBackground: () => inline });
  },
};

export const DRIVERS: Driver[] = [claude, opencode("opencode1"), opencode("opencode2"), codex];
