// Records the JSON-RPC messages of the real `codex app-server` running one scenario, into <out>/rec-<scenario>.jsonl. The model is the mock of codex-mock.ts: no login, no account, no network.
// Usage: npm run record-codex -w @claude-ui/daemon -- --work <dir> --out <dir> [--scenario <name>|all] [--bin codex]
// --work: a folder for the throwaway CODEX_HOME and project (removed at the end). Not under /tmp or $TMPDIR: the workspace-write sandbox may write there, and Codex refuses parts of a CODEX_HOME there.
// Lines: {from: "client"|"server", msg} for every message in the order it was sent or read, {action} for what the recorder did outside the protocol.
// Ids, times, process ids and paths are replaced by fixed values, so a second recording differs only where Codex differs. The run fails when a machine path or name is left.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, hostname, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { inlinePlaceholder } from "@claude-ui/protocol";
import { startAppServer, startMockModel, writeCodexHome, type Rpc } from "./codex-mock.ts";

type Json = Record<string, any>;
type Message = { from: "client" | "server"; msg: Rpc };
type Entry = Message | { action: string };

const argv = process.argv.slice(2);
const arg = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const bin = arg("--bin") ?? "codex";
const only = arg("--scenario") ?? "all";
const [workArg, outArg] = [arg("--work"), arg("--out")];

/** A minimal MCP server over stdio with one tool. */
const MCP_SERVER = `import { createInterface } from "node:readline";
const out = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.method === "initialize") out(m.id, { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "probe", version: "1" } });
  else if (m.method === "tools/list") out(m.id, { tools: [{ name: "hello", description: "Says hello.", inputSchema: { type: "object", properties: { who: { type: "string" } } } }] });
  else if (m.method === "tools/call") out(m.id, { content: [{ type: "text", text: "hello " + m.params.arguments.who }] });
  else if (m.id !== undefined) out(m.id, {});
});
`;
const QUESTION = JSON.stringify({ questions: [{ id: "colour", header: "Colour", question: "Red or blue?", options: [{ label: "Red", description: "The colour red." }, { label: "Blue", description: "The colour blue." }] }] });
const spawnV2 = (message: string) => `mock: tool collaboration/spawn_agent ${JSON.stringify({ task_name: "reader", fork_turns: "none", message })}`;

const PROMPT = "Read notes.txt and reply with its first line.";
async function inlineCall(r: Run, args: object, answer: (callId: string) => object, says: string) {
  r.answers["item/tool/call"] = (p) => ({ success: true, contentItems: [{ type: "inputText", text: JSON.stringify(answer(p.callId)) }] });
  const inline = { type: "function", name: "inline_task", description: "Runs a task.", inputSchema: { type: "object", properties: { prompt: { type: "string" }, ...("run_in_background" in args && { run_in_background: { type: "boolean" } }) } } };
  const thread = await r.start({ dynamicTools: [{ type: "namespace", name: "claude_ui", description: "Tools of claude-ui.", tools: [inline] }] });
  await r.turn(thread.id, `mock: tool claude_ui/inline_task ${JSON.stringify({ prompt: PROMPT, ...args })}\nmock: say ${says}`);
}

const work = workArg ? (mkdirSync(resolve(workArg), { recursive: true }), realpathSync(mkdtempSync(join(resolve(workArg), "record-codex-")))) : "";

/** One run: a mock model, a CODEX_HOME, a project folder and the app-server, with every message in `entries`. */
async function open(name: string) {
  const home = join(work, name);
  const cwd = join(home, "proj");
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(cwd, "notes.txt"), "first line of the notes\nsecond line\n");
  writeFileSync(join(home, "mcp.mjs"), MCP_SERVER);
  const mock = await startMockModel();
  writeCodexHome(join(home, "codex"), mock.url);
  const entries: Entry[] = [];
  /** Answers per server request method; a request without one fails the recording. */
  const answers: Record<string, (params: Json) => Json | Promise<Json>> = {};
  let failed: Error | undefined;
  let server!: ReturnType<typeof startAppServer>;
  const connect = async () => {
    server = startAppServer({
      bin, home, cwd,
      on: (from, msg) => {
        entries.push({ from, msg });
        if (from === "client" || !msg.method || msg.id === undefined) return;
        const answer = answers[msg.method];
        // After the message is logged.
        if (answer) queueMicrotask(async () => server.reply(msg.id!, await answer(msg.params)));
        else failed = new Error(`unexpected request ${msg.method}`);
      },
    });
    await server.request("initialize", {
      clientInfo: { name: "claude-ui", title: "claude-ui", version: "0.0.0" },
      // The remote control status names the machine.
      capabilities: { experimentalApi: true, requestAttestation: false, optOutNotificationMethods: ["remoteControl/status/changed"] },
    });
    server.notify("initialized");
  };
  await connect();
  const until = async (what: string, done: (msg: Rpc) => boolean, from: number): Promise<Rpc> => {
    for (const end = Date.now() + 30_000; ; ) {
      if (failed) throw failed;
      const hit = entries.slice(from).find((e): e is Message => "msg" in e && e.from === "server" && done(e.msg));
      if (hit) return hit.msg;
      if (Date.now() > end) throw new Error(`${what} did not happen in 30 s`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const start = async (o: Json = {}): Promise<Json> => (await server.request("thread/start", { cwd, approvalPolicy: "on-request", sandbox: "workspace-write", ...o })).thread;
  /** Starts a turn; `end()` waits for its end. */
  const begin = async (threadId: string, text: string, o: Json = {}) => {
    const from = entries.length;
    const { turn } = await server.request("turn/start", { threadId, clientUserMessageId: "client-prompt", input: [{ type: "text", text }], ...o });
    return { id: turn.id as string, from, end: () => until("the end of the turn", (m) => m.method === "turn/completed" && m.params.turn.id === turn.id, from) };
  };
  const turn = async (threadId: string, text: string, o: Json = {}) => {
    const t = await begin(threadId, text, o);
    await t.end();
    return t;
  };
  return {
    cwd, home, entries, answers, start, begin, turn, until,
    request: (method: string, params: Json = {}) => server.request(method, params),
    restart: async () => (await server.stop(), entries.push({ action: "restart" }), connect()),
    close: async () => (await server.stop(), await mock.close()),
  };
}
type Run = Awaited<ReturnType<typeof open>>;

const command = (m: Rpc) => m.method === "item/started" && m.params.item.type === "commandExecution";
const accept = () => ({ decision: "accept" });

const SCENARIOS: Record<string, (r: Run) => Promise<unknown>> = {
  plain: async (r) => r.turn((await r.start()).id, "Say something.\nmock: think I look for a short sentence.\nmock: say Rivers carry water to the sea."),
  shell: async (r) => r.turn((await r.start()).id, "mock: say I read the notes.\nmock: shell cat notes.txt\nmock: say The first line is read."),
  edit: async (r) => r.turn((await r.start()).id, "mock: write new.txt hello\nmock: say The file is written."),
  // `untrusted`: every command and edit asks.
  allow: async (r) => {
    r.answers["item/commandExecution/requestApproval"] = accept;
    r.answers["item/fileChange/requestApproval"] = accept;
    await r.turn((await r.start({ approvalPolicy: "untrusted" })).id, "mock: shell touch conformance.txt\nmock: write new.txt hello\nmock: say Both are done.");
  },
  deny: async (r) => {
    r.answers["item/commandExecution/requestApproval"] = () => ({ decision: "decline" });
    r.answers["item/fileChange/requestApproval"] = () => ({ decision: "decline" });
    await r.turn((await r.start({ approvalPolicy: "untrusted" })).id, "mock: shell touch conformance.txt\nmock: write new.txt hello\nmock: say Both were refused.");
  },
  question: async (r) => {
    r.answers["item/tool/requestUserInput"] = () => ({ answers: { colour: { answers: ["Red"] } } });
    await r.turn((await r.start()).id, `mock: tool message_user/request_user_input ${QUESTION}\nmock: say Red it is.`);
  },
  interrupt: async (r) => {
    const thread = await r.start();
    const t = await r.begin(thread.id, "mock: slow one two three four five six seven eight nine ten eleven twelve");
    await r.until("streamed text", (m) => m.method === "item/agentMessage/delta", t.from);
    await r.request("turn/interrupt", { threadId: thread.id, turnId: t.id });
    await t.end();
  },
  // The interrupt ends the turn, not the command: it stays as a background terminal until it is terminated.
  "interrupt-shell": async (r) => {
    const thread = await r.start();
    const t = await r.begin(thread.id, "mock: shell sleep 60");
    await r.until("a running command", command, t.from);
    await r.request("turn/interrupt", { threadId: thread.id, turnId: t.id });
    await t.end();
    await r.request("thread/backgroundTerminals/list", { threadId: thread.id });
    await r.request("thread/backgroundTerminals/clean", { threadId: thread.id });
    await r.until("the end of the command", (m) => m.method === "item/completed" && m.params.item.type === "commandExecution", t.from);
  },
  steer: async (r) => {
    const thread = await r.start();
    const t = await r.begin(thread.id, "mock: shell sleep 1\nmock: say The command ended.");
    await r.until("a running command", command, t.from);
    await r.request("turn/steer", { threadId: thread.id, expectedTurnId: t.id, clientUserMessageId: "client-steer", input: [{ type: "text", text: "Also say the word blue." }] });
    await t.end();
  },
  // A message sent while a permission request is open: the model reads it after the command.
  "steer-ask": async (r) => {
    const thread = await r.start({ approvalPolicy: "untrusted" });
    let turnId = "";
    r.answers["item/commandExecution/requestApproval"] = async () => {
      await r.request("turn/steer", { threadId: thread.id, expectedTurnId: turnId, clientUserMessageId: "client-steer", input: [{ type: "text", text: "Also say the word blue." }] });
      return accept();
    };
    const t = await r.begin(thread.id, "mock: shell touch conformance.txt\nmock: say Done.");
    turnId = t.id;
    await t.end();
  },
  resume: async (r) => {
    const thread = await r.start();
    await r.turn(thread.id, "mock: shell cat notes.txt\nmock: say Before the restart.");
    await r.request("thread/name/set", { threadId: thread.id, name: "A name" });
    await r.restart();
    await r.request("thread/list");
    await r.request("thread/resume", { threadId: thread.id });
    await r.turn(thread.id, "mock: say After the restart.");
  },
  // Multi-agent v2 (every bundled model but gpt-5.5 and gpt-5.6-luna): `subAgentActivity` items; the child runs in its own thread.
  subagent: async (r) => {
    const child = "mock: js text((await tools.exec_command({cmd: 'cat notes.txt'})).output)\nmock: say The child read it.";
    await r.turn((await r.start({ model: "mock-code" })).id, `${spawnV2(child)}\nmock: tool collaboration/wait_agent {"timeout_ms":20000}\nmock: say The child reported.`);
  },
  // The parent ends first. With this flag Codex starts a turn of the parent when the child ends.
  "subagent-bg": async (r) => {
    const child = "mock: js text((await tools.exec_command({cmd: 'sleep 1; cat notes.txt'})).output)\nmock: say The child is late.";
    const { id } = await r.start({ model: "mock-code", config: { "features.wake_on_agent_messages": true } });
    const t = await r.turn(id, `${spawnV2(child)}\nmock: say The parent ends.`);
    await r.until("the end of the report turn", (m) => m.method === "turn/completed" && m.params.threadId === id && m.params.turn.id !== t.id, t.from);
  },
  // Multi-agent v1: `collabAgentToolCall` items. The child asks for a permission.
  "subagent-v1": async (r) => {
    r.answers["item/commandExecution/requestApproval"] = accept;
    const thread = await r.start();
    const t = await r.turn(thread.id, `mock: tool multi_agent_v1/spawn_agent ${JSON.stringify({ message: "mock: shell! touch child.txt\nmock: say The child is done." })}\nmock: say The child runs.`);
    const spawned = await r.until("the child", (m) => m.method === "item/completed" && m.params.item.tool === "spawnAgent", t.from);
    const child = spawned.params.item.receiverThreadIds[0];
    await r.until("the end of the child", (m) => m.method === "turn/completed" && m.params.threadId === child, t.from);
    await r.turn(thread.id, `mock: tool multi_agent_v1/wait_agent ${JSON.stringify({ targets: [child] })}\nmock: say The child reported.`);
    await r.request("thread/list", { parentThreadId: thread.id });
  },
  fork: async (r) => {
    const thread = await r.start();
    await r.turn(thread.id, "mock: say One.");
    const second = await r.turn(thread.id, "mock: say Two.");
    const { thread: fork } = await r.request("thread/fork", { threadId: thread.id, beforeTurnId: second.id });
    await r.turn(fork.id, "mock: say In the fork.");
  },
  // The revert cuts the history only: the file of the reverted turn stays.
  revert: async (r) => {
    const thread = await r.start();
    await r.turn(thread.id, "mock: say One.");
    const second = await r.turn(thread.id, "mock: write two.txt 2\nmock: say Two.");
    await r.request("thread/revert", { threadId: thread.id, beforeTurnId: second.id });
    await r.request("thread/turns/list", { threadId: thread.id, itemsView: "full" });
    await r.turn(thread.id, "mock: shell cat two.txt\nmock: say The file is still there.");
  },
  // The model calls its tools from JavaScript, as every newer bundled model does; the items are the same as with direct calls.
  "code-mode": async (r) => r.turn((await r.start({ model: "mock-code" })).id, "mock: js text((await tools.exec_command({cmd: 'cat notes.txt'})).output)\nmock: say Read from JavaScript."),
  // An MCP server of one thread (`config`): how the daemon's own servers can be attached. Its tool asks through an elicitation.
  mcp: async (r) => {
    r.answers["mcpServer/elicitation/request"] = () => ({ action: "accept", content: {} });
    const thread = await r.start({ config: { mcp_servers: { probe: { command: "node", args: [join(r.home, "mcp.mjs")] } } } });
    await r.turn(thread.id, 'mock: tool mcp__probe/hello {"who":"you"}\nmock: say The tool answered.');
  },
  "dynamic-tool": async (r) => {
    r.answers["item/tool/call"] = () => ({ success: true, contentItems: [{ type: "inputText", text: "the result of the client" }] });
    const thread = await r.start({ dynamicTools: [{ type: "function", name: "inline_task", description: "Runs a task.", inputSchema: { type: "object", properties: { prompt: { type: "string" } } } }] });
    await r.turn(thread.id, 'mock: tool inline_task {"prompt":"do it"}\nmock: say The task ended.');
  },
  // The turn of a session that calls the daemon's `fork` tool; the turn of the fork itself is any other recording.
  "fork-call": async (r) => {
    r.answers["item/tool/call"] = () => ({ success: true, contentItems: [{ type: "inputText", text: JSON.stringify({ status: "done", text: "The first line is read.", filesChanged: [] }) }] });
    const fork = { type: "function", name: "fork", description: "Forks this conversation.", inputSchema: { type: "object", properties: { description: { type: "string" }, prompt: { type: "string" } } } };
    const thread = await r.start({ dynamicTools: [{ type: "namespace", name: "claude_ui", description: "Tools of claude-ui.", tools: [fork] }] });
    await r.turn(thread.id, 'mock: tool claude_ui/fork {"description":"read the notes","prompt":"Read notes.txt and reply with its first line."}\nmock: say The fork read it.');
  },
  // The turn of a session that calls the daemon's `inline_task` tool; the turn of the run itself is any other recording.
  "inline-call": async (r) => {
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    await inlineCall(r, {}, () => ({ status: "done", text: "The first line is read.", model: "mock-model", turns: 2, tokens, filesChanged: [], durationMs: 1 }), "The task read it.");
  },
  // The same with `run_in_background`: the call returns at once.
  "inline-bg-call": (r) => inlineCall(r, { run_in_background: true }, (id) => inlinePlaceholder(id, PROMPT), "The task runs."),
  bash: async (r) => {
    const thread = await r.start();
    await r.request("thread/shellCommand", { threadId: thread.id, command: "echo from the user" });
    await r.until("the end of the command", (m) => m.method === "turn/completed", 0);
  },
  compact: async (r) => {
    const thread = await r.start();
    const t = await r.turn(thread.id, "mock: say One.");
    await r.request("thread/compact/start", { threadId: thread.id });
    await r.until("the end of the compaction", (m) => m.method === "turn/completed" && m.params.turn.id !== t.id, t.from);
  },
  // `/review`: the items and the end carry the id of the answer; `turn/started` names another one, with that id as its root.
  review: async (r) => {
    const thread = await r.start();
    const { turn } = await r.request("review/start", { threadId: thread.id, target: { type: "custom", instructions: "mock: say No findings." } });
    await r.until("the end of the review", (m) => m.method === "turn/completed" && m.params.turn.id === turn.id, 0);
  },
  // `/goal`: Codex starts the turns itself, the next one right after the end of the one before, until the model says that the goal is met.
  goal: async (r) => {
    const thread = await r.start();
    await r.request("thread/goal/set", { threadId: thread.id, origin: "user", objective: 'mock: tool goals/update_goal {"status":"complete"}\nmock: say The goal is met.', status: "active" });
    await r.until("the end of the goal turn", (m) => m.method === "turn/completed", 0);
  },
  // Codex's own reviewer answers the approvals: one allowed, one denied.
  "auto-review": async (r) => r.turn((await r.start({ approvalsReviewer: "auto_review" })).id, "mock: shell! touch allowed.txt\nmock: shell! touch mock-deny.txt\nmock: say The reviewer decided."),
  // The turn parameters of the daemon's modes (codex-modes.ts).
  permission: async (r) => {
    r.answers["item/commandExecution/requestApproval"] = accept;
    await r.turn((await r.start({ approvalPolicy: "untrusted" })).id, "mock: shell touch conformance.txt\nmock: say Done.");
  },
  // Accepted, failed in the sandbox, asked again without it.
  retry: async (r) => {
    r.answers["item/commandExecution/requestApproval"] = accept;
    await r.turn((await r.start({ approvalPolicy: "untrusted" })).id, "mock: shell touch ../outside.txt\nmock: say Done.");
  },
  plan: async (r) => r.turn((await r.start()).id, "mock: say Intro.\\n<proposed_plan>\\n# Plan\\n- do it\\n</proposed_plan>", { collaborationMode: { mode: "plan", settings: { model: "mock-model", reasoning_effort: "medium", developer_instructions: null } } }),
  // A command that outlives its turn.
  "bg-shell": async (r) => {
    const t = await r.turn((await r.start()).id, 'mock: tool exec_command {"cmd":"sleep 2; echo late","yield_time_ms":300}\nmock: say over');
    await r.until("the end of the command", (m) => m.method === "item/completed" && m.params.item.type === "commandExecution", t.from);
  },
  fail: async (r) => r.turn((await r.start()).id, "mock: fail rate_limit_exceeded Too many requests"),
};

/** Fixed values for what changes per run or names the machine. */
function clean(entries: Entry[], run: Run): string {
  const ids = new Map<string, string>();
  const strings = (s: string) =>
    s
      .replaceAll(run.cwd, "/work/proj")
      .replaceAll(join(run.home, "codex"), "/home/user/.codex")
      .replaceAll(run.home, "/home/user/run")
      .replace(/sessions\/\d{4}\/\d\d\/\d\d\/rollout-[\dT-]{19}/g, "sessions/2026/01/01/rollout-2026-01-01T00-00-00")
      // The version digit stays: it tells a Codex thread id (7) from a Claude session id (4).
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-([0-9a-f])[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id, version: string) => {
        if (!ids.has(id)) ids.set(id, `00000000-0000-${version}000-8000-${String(ids.size + 1).padStart(12, "0")}`);
        return ids.get(id)!;
      });
  const FIXED: Record<string, unknown> = { processId: "1000", agentNickname: "Agent", agent_nickname: "Agent" };
  const walk = (v: unknown, key = ""): unknown => {
    // The user agent names the version of the operating system.
    if (typeof v === "string") return key in FIXED ? FIXED[key] : key === "userAgent" ? v.replace(/ .*/, "") : strings(v);
    if (typeof v === "number") return /AtMs$/.test(key) ? 1767225600000 : /At$/.test(key) ? 1767225600 : key === "durationMs" ? 5 : v;
    if (Array.isArray(v)) return v.map((x) => walk(x));
    // A thread id is also a key (`agentsStates`).
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [strings(k), walk(x, k)]));
    return v;
  };
  const text = entries.map((e) => `${JSON.stringify(walk(e))}\n`).join("");
  const left = [work, homedir(), hostname(), hostname().split(".")[0]!, userInfo().username, "/Users/", "/private/"].filter((s) => s && text.toLowerCase().includes(s.toLowerCase()));
  if (left.length) throw new Error(`the recording still names this machine: ${left.join(", ")}`);
  return text;
}

const names = only === "all" ? Object.keys(SCENARIOS) : [only];
if (!work || !outArg || !names.every((n) => SCENARIOS[n])) (console.error(`usage: record-codex --work <dir> --out <dir> [--scenario ${Object.keys(SCENARIOS).join("|")}|all] [--bin codex]`), process.exit(2));
const out = resolve(outArg!);
mkdirSync(out, { recursive: true });
try {
  for (const name of names) {
    const run = await open(name);
    try {
      await SCENARIOS[name]!(run);
      // A few late messages (the thread's status, the last usage).
      await new Promise((r) => setTimeout(r, 300));
    } finally {
      await run.close();
    }
    writeFileSync(join(out, `rec-${name}.jsonl`), clean(run.entries, run));
    console.error(`recorded ${run.entries.length} lines of ${name}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
