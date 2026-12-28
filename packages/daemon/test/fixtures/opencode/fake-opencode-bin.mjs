// A fake `opencode` binary for the OpenCode engine tests: `--version` and `serve` (a small HTTP server with the routes of the OpenCode API the
// daemon uses, hand-built from packages/sdk/openapi.json). Run as `node <this file> ...` (no shebang needed).
// `msg_ASSISTANT` in a script is an assistant message id of its own per played turn. Prompts replay scripted turns (turn-*.json, cut from a real OpenCode 1.18 recording): a node `{events, on?, abort?}`; `events` play on the
// event stream (`ses_ROOT` = the prompted session, the recorded user message id = the posted `messageID`); a node that ends at a
// permission.asked / question.asked waits for its reply, which plays `on[reply]` (`once`, `always`, `reject`, `reject:message`, `answer`).
// Parallel asks (GH-1213, turn-parallel.json): a node with `parallel: true` emits several permission.asked at once and has no per-reply script: POST /permission/:id/reply settles that ask like OpenCode does (`once`: permission.replied + the tool part completed; `reject`: the same ask AND every other pending ask of the session are rejected, each with its permission.replied and an error tool part, as OpenCode 1's `reply` does). A reply to an ask that is no longer pending answers 404 (NotFoundError). When no ask is pending any more the turn goes on with `on.done`, or ends with `on.rejected` when a reject settled siblings (no message, or a sibling cascaded) - a lone reject with a message continues (`on.done`).
// A `{sleep: ms}` element of `events` pauses the turn. `msg_STEER` (steering, turn-rec-steer.json): the message id of the steering prompt. A prompt_async that reaches a busy session while the held turn names `msg_STEER` is that steer: it plays no script and sets the id; a branch that names `msg_STEER` waits until the steer was posted.
// POST /session/:id/summarize plays the next script like a prompt and answers at once.
// POST /session/:id/shell plays turn-shell.json (a bash command run without a model call) and answers when it is done.
// GET /skill lists the built-in `customize-opencode` and the folders with a SKILL.md under <dir>/.opencode/skills, <dir>/.claude/skills, $XDG_CONFIG_HOME/opencode/skills and $HOME/.claude/skills (a denied skill stays listed, like the real server).
// GET /command lists `init`, `review` and `fail`; POST /session/:id/command plays the next script (command `fail` answers 500).
// MCP: GET|POST /mcp and POST /mcp/:name/disconnect keep a status map per directory (POST connects and keeps the config for /auth, disconnect sets `disabled`). FAKE_OPENCODE_AUTH_STATUS: what /auth/callback and /auth/authenticate answer (default connected). FAKE_OPENCODE_CALLBACK_MS: /auth/callback answers that late.
// MCP load and OpenCode 1.19.5's broken state (GH-682): with FAKE_OPENCODE_MCP_LOAD_MS the first GET|POST /mcp or GET /command of a directory starts its "MCP load" (one shared wait per directory); those requests wait for it, and one whose connection closes before the load ends puts the directory into `broken` (OpenCode keeps the interruption as the folder's MCP state). A broken directory answers 499 (empty body) to GET|POST /mcp, GET /command and POST /mcp/:name/disconnect, and its prompt_async plays a turn OpenCode aborts on its own: assistant message `msg_selfabort_<n>` with MessageAbortedError, idle, NO session.error. POST /instance/dispose?directory= (authed) repairs it (and drops the directory's MCP servers and load).
// Fork, DELETE and PATCH {title|time} of a session. Revert: POST /session/:id/revert|unrevert set and clear `revert` of the row (session.updated); the next prompt_async removes the cut messages (message.removed) and clears it.
// Test routes (no auth): POST /__revert {sessionId, messageID} and /__unrevert {sessionId} (an unrevert from OpenCode's own UI), POST /__script {files} queues turns, POST /__emit {directory?, events} sends payloads, POST /__drop closes the event streams, POST /__status {sessionId, status?} sets what GET /session/status answers for a session (a `retry` status; no status clears it; a played session.status clears it too; an abort while it is `retry` ends the session with idle and no session.error, like OpenCode 1.19.5), POST /__agents {agents} sets what GET /agent answers, POST /__config {config} what GET /config answers, POST /__fail {path} makes the next request to that path answer 500 (a path "PATCH /x": only that method), POST /__break {directory} puts a directory into the broken MCP state, POST /__heal {directory} takes it out (OpenCode repaired itself), POST /__zombie stops listening but keeps the open connections and resets every one that sends a request (a server that died while the kernel has not closed its sockets yet), POST /__deaf stops listening and drops every connection while the process stays (a dead server whose exit is not seen), POST /__dying keeps listening but resets every new connection before reading it while the process stays (Windows: the pid of a killed server is gone, its exit not seen yet, and its listening socket still completes the handshake, then resets: read or write ECONNRESET after the connect).
// Env: FAKE_OPENCODE_STORE_TURNS (the messages and parts of a played turn are stored: GET /session/:id/message lists them; FAKE_OPENCODE_USER_DIFF, JSON [{file, additions, deletions}], is the summary every stored user message carries), FAKE_OPENCODE_CONFIG_CACHE (GET /config keeps the project files as read until a dispose), FAKE_OPENCODE_SCRIPT (comma separated turn files), FAKE_OPENCODE_STREAM_DELAY_MS (the event stream answers late), FAKE_OPENCODE_VERSION, FAKE_OPENCODE_VERSION_DELAY_MS (`--version` answers that late), FAKE_OPENCODE_LOG (JSON lines of `--version` runs, starts and requests), FAKE_OPENCODE_DATA (JSON {sessions, messages, busy?, asks?, statuses?: session id -> status}), FAKE_OPENCODE_CRASH=1 (exit right after the listening line), FAKE_OPENCODE_HANG=1 (`serve` prints nothing and stays alive), FAKE_OPENCODE_DB_V2=1 (`serve` exits 1 with OpenCode 1's message about a database OpenCode 2 created), FAKE_OPENCODE_BROKEN (comma separated directories that are broken from the start), FAKE_OPENCODE_MCP_LOAD_MS (see MCP load), FAKE_OPENCODE_PROMPT_DELAY_MS (POST /session/:id/prompt_async plays its turn at once but answers that late), FAKE_OPENCODE_DISCONNECT_DELAY_MS (POST /mcp/:name/disconnect answers that late; a client that leaves meanwhile breaks the directory like any cut-off MCP request), FAKE_OPENCODE_SESSION_DELAY_MS (the first GET /session and the first POST /session of a directory answer that late: a cold folder), FAKE_OPENCODE_MESSAGE_DELAY_MS (GET /session/:id/message answers that late; the session row does not), FAKE_OPENCODE_PROMPT_LATE_MS (prompt_async reaches the session that late: its turn plays after it), FAKE_OPENCODE_ABORT_DELAY_MS (an abort answers at once, the aborted turn ends that late; logged as `aborted`), FAKE_OPENCODE_ABORT_ANSWER_MS (the abort ends the turn at once, or nothing, and answers that late), FAKE_OPENCODE_PROVIDERS_DELAY_MS (GET /config/providers answers that late), FAKE_OPENCODE_PATCH_DELAY_MS (a PATCH of a session's permission block answers that late), FAKE_OPENCODE_SESSION_CREATE_DELAY_MS (every POST /session answers that late), FAKE_OPENCODE_SESSION_FAIL_AFTER (POST /session answers 500 once that many sessions exist).
import { createServer } from "node:http";
import { Server } from "node:net";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";

const log = (o) => process.env.FAKE_OPENCODE_LOG && appendFileSync(process.env.FAKE_OPENCODE_LOG, `${JSON.stringify(o)}\n`);
const args = process.argv.slice(2);

if (args.includes("--version")) {
  log({ type: "version" });
  // FAKE_OPENCODE_VERSION_DELAY_MS: a slow (or, very long, a hung) `--version`.
  await new Promise((r) => setTimeout(r, Number(process.env.FAKE_OPENCODE_VERSION_DELAY_MS ?? 0)));
  console.log(process.env.FAKE_OPENCODE_VERSION ?? "1.18.34");
  process.exit(0);
}
// `debug paths`: the folders of OpenCode, FAKE_OPENCODE_DATA_DIR the `data` one, FAKE_OPENCODE_STATE_DIR the `state` one (none: the line is left out, as a binary that does not print it).
if (args[0] === "debug" && args[1] === "paths") {
  log({ type: "debug-paths" });
  const line = (name, dir) => (dir ? `${name.padEnd(11)}${dir}\n` : "");
  console.log(`home        /fake/home\n${line("data", process.env.FAKE_OPENCODE_DATA_DIR)}cache       /fake/cache\n${line("state", process.env.FAKE_OPENCODE_STATE_DIR)}`.trimEnd());
  process.exit(0);
}
if (args[0] !== "serve") (console.error(`fake opencode: unknown command ${args[0]}`), process.exit(2));
if (process.env.FAKE_OPENCODE_HANG === "1") (log({ type: "start", pid: process.pid, argv: args, hung: true }), setInterval(() => {}, 1e9), await new Promise(() => {}));
// FAKE_OPENCODE_DB_V2=1: a version 1 `serve` on a database OpenCode 2 created first (stderr text and exit 1 as the real one).
if (process.env.FAKE_OPENCODE_DB_V2 === "1") (console.error("Database is not empty and has no session table"), process.exit(1));
const password = process.env.OPENCODE_SERVER_PASSWORD;
if (!password) (console.error("fake opencode: OPENCODE_SERVER_PASSWORD is not set"), process.exit(3));
const user = process.env.OPENCODE_SERVER_USERNAME ?? "opencode";
const port = Number(args[args.indexOf("--port") + 1] ?? 0);
const hostname = args[args.indexOf("--hostname") + 1] ?? "127.0.0.1";

const data = process.env.FAKE_OPENCODE_DATA ? JSON.parse(readFileSync(process.env.FAKE_OPENCODE_DATA, "utf8")) : { sessions: [], messages: {} };
const sessions = data.sessions;
let counter = 0;
const expected = `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

const clients = new Set();
const failNext = new Set(data.fail ?? []);
/** GET /agent answers this when set (POST /__agents {agents}). */
let agents = data.agents;
/** GET /config answers this (data.config, or POST /__config {config}: `default_agent`, `small_model`); a path in data.fail or no route answers as before. */
// The user's global config files ($XDG_CONFIG_HOME/opencode/{config.json,opencode.json,opencode.jsonc}, lowest first) are read ONCE at process start, like OpenCode 1.19.5 (it caches the global
// config for the process life: a hand edit shows only after a restart). Their `mcp` objects and `plugin` lists are merged under data.config.
const globalFile = { mcp: {}, plugin: [] };
for (const n of ["config.json", "opencode.json", "opencode.jsonc"]) {
  const file = join(process.env.XDG_CONFIG_HOME ?? "/nonexistent", "opencode", n);
  if (!existsSync(file)) continue;
  const cfg = JSON.parse(readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""));
  Object.assign(globalFile.mcp, cfg.mcp ?? {});
  globalFile.plugin = [...new Set([...globalFile.plugin, ...(cfg.plugin ?? []).map((x) => (typeof x === "string" ? x : x[0]))])];
}
let config = { ...(data.config ?? {}), ...(Object.keys(globalFile.mcp).length && { mcp: { ...globalFile.mcp, ...(data.config?.mcp ?? {}) } }), ...(globalFile.plugin.length && { plugin: [...new Set([...globalFile.plugin, ...(data.config?.plugin ?? [])])] }) };
/** path -> ms: the next request to that path answers that much later (POST /__delay {path, ms}), like a folder whose state is still loading. */
const delays = new Map(Object.entries(data.delays ?? {}));
const scripts = (process.env.FAKE_OPENCODE_SCRIPT ?? "").split(",").filter(Boolean);
/** The node waiting for a reply or abort, the asks not answered yet, the sessions that are busy. */
let current;
let asks = data.asks ?? [];
const busy = new Set(data.busy ?? []);
/** What POST /__status set: a session's status as GET /session/status answers it (e.g. `retry`), over the busy set. */
const statuses = new Map(Object.entries(data.statuses ?? {}));
let generation = 0;
let stops = 0; // aborts so far: a turn with a pause (`{sleep}`) ends by one, not by another session's prompt
let zombie = false;
let dying = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (directory, payload) => {
  for (const c of clients) c.write(`data: ${JSON.stringify({ directory, payload })}\n\n`);
};
const updated = (s, directory) => send(directory, { type: "session.updated", properties: { sessionID: s.id, info: s } });
const readBody = (req) =>
  new Promise((r) => {
    let t = "";
    req.on("data", (d) => (t += d));
    req.on("end", () => r(t ? JSON.parse(t) : {}));
  });

// Provider login: `auth` is the credential store (provider id -> {type, ...}); an OAuth login waits for POST /__oauth {result}.
const auth = {};
const PROVIDERS = [
  { id: "opencode", name: "OpenCode", source: "custom", env: [], models: { "big-pickle": { name: "Big Pickle", cost: { input: 0 } } } },
  { id: "groq", name: "Groq", source: "env", env: ["GROQ_API_KEY"], models: { llama: { name: "Llama", cost: { input: 1 } } } },
  { id: "envprov", name: "Env Provider", source: "env", env: ["ENVPROV_KEY"], models: {} },
  { id: "cfgprov", name: "Config Provider", source: "config", env: [], models: {} },
  { id: "fakeprov", name: "Fake Provider", source: "custom", env: [], models: {} },
];
const AUTH_METHODS = {
  fakeprov: [
    { type: "oauth", label: "Fake browser login" },
    { type: "oauth", label: "Fake code login", prompts: [{ type: "text", key: "team", message: "Team name" }] },
    { type: "api", label: "API key", prompts: [{ type: "text", key: "region", message: "Region" }] },
  ],
};
const waiting = new Map(); // provider -> resolve of an auto callback
const mcp = {}; // directory -> MCP server name -> {status}
/** `<directory>\0<name>` -> the config of the last POST /mcp (runtime only). */
const runtime = new Map();
const configCache = new Map(); // directory -> the project config GET /config answers (FAKE_OPENCODE_CONFIG_CACHE=1)
// The project config files OpenCode 1.19.5 reads, lowest precedence first (comments allowed); merged one level deep, like the real server for the keys the tests use.
const CONFIG_FILES = ["opencode.json", "opencode.jsonc", ".opencode/opencode.json", ".opencode/opencode.jsonc"];
function projectConfig(dir) {
  const out = {};
  for (const f of CONFIG_FILES) {
    const file = join(dir ?? "", f);
    if (!dir || !existsSync(file)) continue;
    const cfg = JSON.parse(readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""));
    // Like the real server: `plugin` lists of the files are joined (without duplicates), other keys override.
    for (const [k, v] of Object.entries(cfg)) out[k] = k === "plugin" && Array.isArray(v) ? [...new Set([...(out[k] ?? []), ...v.map((x) => (/^\.\.?\//.test(typeof x === "string" ? x : x[0]) ? pathToFileURL(resolve(dirname(file), typeof x === "string" ? x : x[0])).href : x))])] : v && typeof v === "object" && !Array.isArray(v) ? { ...out[k], ...v } : v;
  }
  // Plugin files of .opencode/plugin(s)/ are found by OpenCode and listed as file:// URLs.
  for (const d of ["plugin", "plugins"]) {
    const folder = join(dir ?? "", ".opencode", d);
    if (dir && existsSync(folder)) out.plugin = [...new Set([...(out.plugin ?? []), ...readdirSync(folder).sort().map((f) => pathToFileURL(join(folder, f)).href)])];
  }
  return out;
}
/** What GET /config answers: the global config (data.config / POST /__config) under the project's; the `plugin` lists of both are joined. */
function mergedConfig(dir, project = projectConfig(dir)) {
  const out = { ...config, ...project };
  if (config.plugin || project.plugin) out.plugin = [...new Set([...(config.plugin ?? []), ...(project.plugin ?? [])])];
  return out;
}
/** The status map of a directory, seeded from its config on first use and again after a dispose: enabled false = disabled, a missing binary = failed, a remote server whose url holds "oauth" = needs_auth. */
function mcpMap(dir) {
  const key = dir ?? "";
  if (mcp[key]) return mcp[key];
  const seed = {};
  for (const [name, c] of Object.entries({ ...globalFile.mcp, ...(projectConfig(dir).mcp ?? {}) }))
    seed[name] = c.enabled === false ? { status: "disabled" } : c.type === "remote" && /oauth/.test(c.url ?? "") ? { status: "needs_auth" } : c.type === "local" && /nonexistent/.test(c.command?.[0] ?? "") ? { status: "failed", error: "spawn failed" } : { status: "connected" };
  return (mcp[key] = seed);
}
const broken = new Set((process.env.FAKE_OPENCODE_BROKEN ?? "").split(",").filter(Boolean)); // directories in OpenCode's broken MCP state
const MCP_LOAD_MS = Number(process.env.FAKE_OPENCODE_MCP_LOAD_MS ?? 0);
const loads = new Map(); // directory -> its MCP load (a wait)
// Provider load and the broken provider state (GH-679): with FAKE_OPENCODE_PROVIDERS_MS GET /config/providers and GET /provider answer that late; a request whose connection closes first
// puts its directory (or "*", the whole server, with FAKE_OPENCODE_PROVIDERS_GLOBAL=1) into the broken state: 499 with an empty body. POST /instance/dispose?directory= repairs a directory, only a restart repairs "*".
const PROVIDERS_MS = Number(process.env.FAKE_OPENCODE_PROVIDERS_MS ?? 0);
const provBroken = new Set();
let aborts = 0;
let steerId; // the messageID of the steering prompt (msg_STEER)
const warm = new Set();
let pendingOauth = {}; // provider -> method index of the last authorize

/** FAKE_OPENCODE_STORE_TURNS=1: the messages and parts of a played turn are stored, so GET /session/:id/message lists them (rewind and fork read them). */
function store(e) {
  const p = e.properties;
  const list = (data.messages[p.sessionID] ??= []);
  const entry = (id) => list.find((x) => x.info.id === id) ?? (list.push({ info: { id }, parts: [] }), list.at(-1));
  // FAKE_OPENCODE_USER_DIFF (JSON [{file, additions, deletions}]): every stored user message carries it as its summary, as OpenCode 1 does for the files a turn changed.
  if (e.type === "message.updated") entry(p.info.id).info = p.info.role === "user" && process.env.FAKE_OPENCODE_USER_DIFF ? { ...p.info, summary: { diffs: JSON.parse(process.env.FAKE_OPENCODE_USER_DIFF) } } : p.info;
  else if (e.type === "message.part.updated") {
    const parts = entry(p.part.messageID).parts;
    const at = parts.findIndex((x) => x.id === p.part.id);
    if (at >= 0) parts[at] = p.part;
    else parts.push(p.part);
  }
}

/** Plays a node's events one by one; an abort (or another turn) ends the playback. */
async function play(node, sessionId, directory, messageID, recorded) {
  const mine = ++generation;
  const slow = node.events.some((e) => e.sleep);
  const stopped = stops;
  const ended = () => (slow ? stops !== stopped : generation !== mine);
  const steerable = JSON.stringify(node).includes("msg_STEER");
  const userId = recorded ?? node.events.find((e) => e.type === "message.updated" && e.properties.info.role === "user")?.properties.info.id;
  current = Object.assign(node, { sessionId, directory, messageID, userId, ...(steerable && { steerable }) });
  let text = JSON.stringify(node.events).replaceAll("ses_ROOT", sessionId).replaceAll("ses_CHILD", `${sessionId}_child`);
  // A branch with the steering message waits for it, so a client that never sends it times out instead of passing.
  if (text.includes("msg_STEER")) {
    while (!steerId) {
      if (ended()) return;
      await sleep(10);
    }
    text = text.replaceAll("msg_STEER", steerId);
  }
  if (userId && messageID) text = text.replaceAll(userId, messageID);
  // `msg_ASSISTANT`: an assistant message id of its own per played turn (two turns of one script must not share it).
  text = text.replaceAll("msg_ASSISTANT", `msg_asst${mine}`);
  for (const e of JSON.parse(text)) {
    if (ended()) return;
    // `{sleep: ms}`: a pause of the turn (turn-hand-inline-slow.json).
    if (e.sleep) {
      await sleep(e.sleep);
      continue;
    }
    await sleep(3);
    const p = e.properties;
    if (e.type === "session.status") (statuses.delete(p.sessionID), p.status.type === "idle" ? busy.delete(p.sessionID) : busy.add(p.sessionID));
    if (e.type === "permission.asked" || e.type === "question.asked") asks.push({ type: e.type, ...p });
    if (e.type === "permission.replied" || e.type === "question.replied") asks = asks.filter((a) => a.id !== p.requestID);
    if (process.env.FAKE_OPENCODE_STORE_TURNS === "1") store(e);
    send(directory, e);
  }
}

/** Parallel asks (see the header): settles ask `id` as OpenCode 1's `reply` does. Returns false when `id` is not pending (the route answers 404). */
function parallelReply(id, body) {
  const { sessionId, directory } = current;
  const pending = asks.filter((a) => a.type === "permission.asked" && a.sessionID === sessionId);
  const ask = pending.find((a) => a.id === id);
  if (!ask) return false;
  const running = (callID) => JSON.parse(JSON.stringify(current.events.filter((e) => e.type === "message.part.updated" && e.properties.part.callID === callID).at(-1)).replaceAll("ses_ROOT", sessionId));
  const settle = (a, reply) => {
    asks = asks.filter((x) => x.id !== a.id);
    send(directory, { type: "permission.replied", properties: { sessionID: sessionId, requestID: a.id, reply } });
    const tool = running(a.tool.callID);
    const input = tool.properties.part.state.input;
    tool.properties.part.state = reply === "once" ? { status: "completed", input, output: "ok\n", title: "ok", metadata: {}, time: { start: 1, end: 2 } } : { status: "error", input, error: "The user rejected permission to use this specific tool call.", time: { start: 1, end: 2 } };
    send(directory, tool);
  };
  const turn = current;
  const finish = (node) => node && play({ ...JSON.parse(JSON.stringify(node)), parallel: true }, sessionId, directory, turn.messageID, turn.userId);
  if (body.reply !== "reject") {
    settle(ask, body.reply);
    if (!asks.some((a) => a.type === "permission.asked" && a.sessionID === sessionId)) finish(turn.on.done);
    return true;
  }
  settle(ask, "reject");
  const cascaded = pending.filter((a) => a.id !== id);
  for (const a of cascaded) settle(a, "reject");
  finish(body.message && !cascaded.length ? turn.on.done : turn.on.rejected);
  return true;
}

/** The turn of a broken folder: OpenCode aborts it at tool resolution, before the model call, and sends no session.error. */
const selfAbort = (n) => {
  const id = `msg_selfabort_${n}`;
  const user = { id: "msg_USER", sessionID: "ses_ROOT", role: "user", agent: "build", time: { created: 1 } };
  const assistant = { id, sessionID: "ses_ROOT", role: "assistant", parentID: "msg_USER", agent: "build", providerID: "opencode", modelID: "big-pickle", time: { created: 2 } };
  const event = (type, properties) => ({ type, properties });
  return {
    events: [
      event("message.updated", { sessionID: "ses_ROOT", info: user }),
      event("session.status", { sessionID: "ses_ROOT", status: { type: "busy" } }),
      event("message.updated", { sessionID: "ses_ROOT", info: assistant }),
      event("message.updated", { sessionID: "ses_ROOT", info: { ...assistant, time: { created: 2, completed: 3 }, error: { name: "MessageAbortedError", data: { message: "Aborted" } } } }),
      event("session.status", { sessionID: "ses_ROOT", status: { type: "idle" } }),
      event("session.idle", { sessionID: "ses_ROOT" }),
    ],
  };
};

/** A request that waits for the folder's MCP load. False when it was answered 499 (broken folder) or its client left (that breaks the folder). */
async function mcpGate(dir, res) {
  const key = dir ?? "";
  if (!broken.has(key) && MCP_LOAD_MS) {
    if (!loads.has(key)) loads.set(key, sleep(MCP_LOAD_MS));
    const left = new Promise((r) => res.on("close", () => r(!res.writableEnded)));
    if (await Promise.race([loads.get(key).then(() => false), left])) return (broken.add(key), false);
  }
  if (!broken.has(key)) return true;
  return (res.writeHead(499), res.end(), false);
}

/** A request that waits for the provider load. False when it was answered 499 (broken) or its client left (that breaks the state). */
async function providerGate(dir, res) {
  const key = dir ?? "";
  if (!provBroken.has("*") && !provBroken.has(key) && PROVIDERS_MS) {
    const left = new Promise((r) => res.on("close", () => r(!res.writableEnded)));
    if (await Promise.race([sleep(PROVIDERS_MS).then(() => false), left])) return (provBroken.add(process.env.FAKE_OPENCODE_PROVIDERS_GLOBAL === "1" ? "*" : key), false);
  }
  if (!provBroken.has("*") && !provBroken.has(key)) return true;
  return (res.writeHead(499), res.end(), false);
}

const server = createServer(async (req, res) => {
  // A dying server resets only here, after the request arrived: a reset on accept can reach a busy client before it handled the connect
  // (`connect ECONNRESET`), which means "never sent", so the daemon rightly sends a POST again, to the new server.
  if (zombie || dying) return req.socket.resetAndDestroy();
  const url = new URL(req.url ?? "/", "http://x");
  const json = (code, body) => (res.writeHead(code, { "content-type": "application/json" }), res.end(JSON.stringify(body)));
  if (url.pathname.startsWith("/__")) {
    const body = await readBody(req);
    if (url.pathname === "/__script") scripts.push(...body.files);
    if (url.pathname === "/__emit")
      for (const e of body.events) {
        if (e.type === "session.status") e.properties.status.type === "idle" ? busy.delete(e.properties.sessionID) : busy.add(e.properties.sessionID);
        send(body.directory, e);
      }
    if (url.pathname === "/__oauth") for (const [id, done] of waiting) (waiting.delete(id), done(body.result));
    if (url.pathname === "/__revert") {
      const s = sessions.find((x) => x.id === body.sessionId);
      s.revert = { messageID: body.messageID };
      updated(s);
    }
    if (url.pathname === "/__unrevert") {
      const s = sessions.find((x) => x.id === body.sessionId);
      (delete s.revert, updated(s));
    }
    if (url.pathname === "/__status") body.status ? statuses.set(body.sessionId, body.status) : statuses.delete(body.sessionId);
    if (url.pathname === "/__break") broken.add(body.directory);
    if (url.pathname === "/__heal") broken.delete(body.directory);
    if (url.pathname === "/__break_providers") provBroken.add(body.global ? "*" : (body.directory ?? ""));
    if (url.pathname === "/__fail") failNext.add(body.path);
    if (url.pathname === "/__agents") agents = body.agents;
    if (url.pathname === "/__config") config = body.config;
    if (url.pathname === "/__delay") delays.set(body.path, body.ms);
    // net's close, not http's: http's also ends the idle keep-alive connections.
    if (url.pathname === "/__zombie") (Server.prototype.close.call(server), (zombie = true));
    if (url.pathname === "/__drop") (clients.forEach((c) => c.end()), clients.clear());
    // The process stays, the server is gone (a dead server whose exit the daemon has not seen): no new connection, every open one dropped.
    // `dying` is set before the reply is written: set in the end() callback, a connection that arrives right after the client has the reply (CI load) met the live server.
    if (url.pathname === "/__dying") return void ((dying = true), res.end(JSON.stringify({ ok: true })));
    if (url.pathname === "/__deaf") return void (res.end(), setTimeout(() => (server.close(), sockets.forEach((c) => c.destroy()), setInterval(() => {}, 1e9)), 50));
    return json(200, { ok: true });
  }
  const authed = req.headers.authorization === expected;
  const body = ["POST", "PATCH", "PUT"].includes(req.method) ? await readBody(req) : undefined;
  log({ type: "request", method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), authed, ...(body !== undefined && { body }) });
  if (!authed) return json(401, { error: "unauthorized" });
  if (delays.has(url.pathname)) {
    const ms = delays.get(url.pathname);
    delays.delete(url.pathname);
    await new Promise((r) => setTimeout(r, ms));
  }
  if (failNext.delete(url.pathname) || failNext.delete(`${req.method} ${url.pathname}`)) return json(500, { name: "UnknownError", data: { message: "failed on purpose" } });
  const dir = url.searchParams.get("directory");
  const reply = (key) => {
    const node = current?.on?.[key];
    if (!node) return json(200, true);
    const { sessionId, directory, messageID, userId } = current;
    play(node, sessionId, directory, messageID, userId);
    return json(200, true);
  };
  if (url.pathname === "/global/event") {
    await sleep(Number(process.env.FAKE_OPENCODE_STREAM_DELAY_MS ?? 0));
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ payload: { type: "server.connected", properties: {} } })}\n\n`);
    clients.add(res);
    return res.on("close", () => clients.delete(res));
  }
  if (url.pathname === "/config/providers") await sleep(Number(process.env.FAKE_OPENCODE_PROVIDERS_DELAY_MS ?? 0));
  if (url.pathname === "/config/providers" && !(await providerGate(dir, res))) return;
  if (url.pathname === "/provider" && !(await providerGate(dir, res))) return;
  if (url.pathname === "/config/providers")
    return json(200, { providers: [...(dir?.endsWith("with-local-provider") ? [{ id: "local", name: "Local", models: { m: { name: "Local M" } } }] : []), { id: "opencode", name: "OpenCode", models: { "big-pickle": { name: "Big Pickle", limit: { context: 200000, output: 8000 } }, alpha: { name: "Alpha" }, thinker: { name: "Thinker", variants: { none: {}, low: {}, high: {} } } } }, { id: "acme", name: "Acme", models: { "x/y": { name: "Model X" } } }], default: { opencode: "big-pickle" } });
  if (url.pathname === "/provider")
    return json(200, { all: PROVIDERS.map((p) => ({ ...p, source: auth[p.id] ? (auth[p.id].type === "api" ? "api" : "custom") : p.source })), connected: [...new Set([...PROVIDERS.filter((p) => ["env", "config"].includes(p.source) && p.id !== "groq").map((p) => p.id), ...Object.keys(auth)])], default: {} });
  if (url.pathname === "/provider/auth") return json(200, AUTH_METHODS);
  let m3 = /^\/auth\/([^/]+)$/.exec(url.pathname);
  if (m3 && req.method === "PUT") return ((auth[m3[1]] = body), json(200, true));
  if (m3 && req.method === "DELETE") return (delete auth[m3[1]], json(200, true));
  if (url.pathname === "/global/dispose" && req.method === "POST") return json(200, true);
  m3 = /^\/provider\/([^/]+)\/oauth\/(authorize|callback)$/.exec(url.pathname);
  if (m3 && req.method === "POST") {
    const [, id, step] = m3;
    const method = AUTH_METHODS[id]?.[body.method];
    if (!method) return json(500, { name: "UnknownError", data: { message: "no auth plugin" } });
    if (method.type !== "oauth") return json(200, null);
    const code = body.method === 1;
    if (step === "authorize") {
      if (code && body.inputs?.team === "bad") return json(400, { name: "ProviderAuthValidationFailed", data: { field: "team", message: "Team is not valid" } });
      pendingOauth[id] = body.method;
      return json(200, { url: `http://127.0.0.1/fake-login?provider=${id}`, method: code ? "code" : "auto", instructions: code ? "Paste the code" : "Code: ABCD-1234" });
    }
    if (pendingOauth[id] !== body.method) return json(400, { name: "ProviderAuthOauthMissing", data: { message: "no pending login" } });
    const ok = (type) => ((auth[id] = { type }), json(200, true));
    if (code) {
      if (!body.code) return json(400, { name: "ProviderAuthOauthCodeMissing", data: { message: "code" } });
      return body.code === "good" ? ok("oauth") : json(400, { name: "ProviderAuthOauthCallbackFailed", data: { message: "bad code" } });
    }
    const result = await new Promise((r) => (waiting.set(id, r), res.on("close", () => waiting.get(id) === r && waiting.delete(id))));
    return result === "success" ? ok("oauth") : json(400, { name: "ProviderAuthOauthCallbackFailed", data: { message: "failed" } });
  }
  if (url.pathname === "/instance/dispose" && req.method === "POST") return (broken.delete(dir ?? ""), provBroken.delete(dir ?? ""), loads.delete(dir ?? ""), delete mcp[dir ?? ""], configCache.delete(dir ?? ""), json(200, true));
  if (url.pathname === "/mcp") {
    if (!(await mcpGate(dir, res))) return;
    const map = mcpMap(dir);
    if (req.method === "POST") (map[body.name] = { status: "connected" }), runtime.set(`${dir}\0${body.name}`, body.config);
    return json(200, map);
  }
  // OAuth: /auth gives the page and keeps the flow for /auth/callback {code}; /auth/authenticate answers after FAKE_OPENCODE_AUTH_MS (the redirect reached the listener) with connected; DELETE /auth keeps the status until a dispose.
  const oauth = /^\/mcp\/([^/]+)\/auth(\/authenticate|\/callback)?$/.exec(url.pathname);
  if (oauth) {
    const c = runtime.get(`${dir}\0${oauth[1]}`) ?? (projectConfig(dir).mcp ?? {})[oauth[1]];
    if (req.method === "DELETE") return json(200, { success: true });
    if (!c || c.type !== "remote") return json(400, { name: "UnknownError", data: { message: `MCP server ${oauth[1]} does not support OAuth` } });
    const redirect = c.oauth?.redirectUri ? `&redirect_uri=${encodeURIComponent(c.oauth.redirectUri)}` : "";
    if (!oauth[2]) return json(200, { authorizationUrl: `${c.url}/authorize?state=fake${redirect}`, oauthState: "fake" });
    if (oauth[2] === "/callback") await sleep(Number(process.env.FAKE_OPENCODE_CALLBACK_MS ?? 0));
    if (oauth[2] === "/authenticate") await sleep(Number(process.env.FAKE_OPENCODE_AUTH_MS ?? 0));
    const status = process.env.FAKE_OPENCODE_AUTH_STATUS ?? "connected";
    mcpMap(dir)[oauth[1]] = { status };
    return json(200, { status });
  }
  m3 = /^\/mcp\/([^/]+)\/disconnect$/.exec(url.pathname);
  if (m3 && req.method === "POST" && process.env.FAKE_OPENCODE_DISCONNECT_DELAY_MS && (await mcpGate(dir, res))) {
    const left = new Promise((r) => res.on("close", () => r(!res.writableEnded)));
    if (await Promise.race([sleep(Number(process.env.FAKE_OPENCODE_DISCONNECT_DELAY_MS)).then(() => false), left])) return broken.add(dir ?? "");
  }
  if (m3 && req.method === "POST") return (await mcpGate(dir, res)) ? ((mcpMap(dir)[m3[1]] = { status: "disabled" }), json(200, true)) : undefined;
  m3 = /^\/mcp\/([^/]+)\/connect$/.exec(url.pathname);
  if (m3 && req.method === "POST") {
    if (!(await mcpGate(dir, res))) return;
    if (!(m3[1] in mcpMap(dir))) return json(404, { name: "McpServerNotFoundError", data: { message: m3[1] } });
    return ((mcpMap(dir)[m3[1]] = { status: "connected" }), json(200, true));
  }
  if (url.pathname === "/skill" && req.method === "GET") {
    const roots = [join(dir ?? "", ".opencode/skills"), join(dir ?? "", ".claude/skills"), join(process.env.XDG_CONFIG_HOME ?? "", "opencode/skills"), join(process.env.HOME ?? "", ".claude/skills")];
    const found = roots.flatMap((root) => (existsSync(root) ? readdirSync(root).filter((n) => existsSync(join(root, n, "SKILL.md"))).map((n) => ({ name: n, description: `skill ${n}`, location: join(root, n, "SKILL.md"), content: "" })) : []));
    return json(200, [{ name: "customize-opencode", description: "built-in", location: "<built-in>", content: "" }, ...found]);
  }
  if (url.pathname === "/command" && !(await mcpGate(dir, res))) return;
  if (url.pathname === "/command") return json(200, [{ name: "init", description: "guided AGENTS.md setup", source: "command", template: "t", hints: ["$ARGUMENTS"] }, { name: "review", source: "command", template: "t", hints: [] }, { name: "fail", source: "command", template: "t", hints: [] }, ...(process.env.FAKE_OPENCODE_OWN_VISUALIZE ? [{ name: "visualize", description: "own", source: "command", template: "t", hints: [] }] : [])]);
  // The scripted config (default_agent, small_model) under the project files' keys (mcp).
  // FAKE_OPENCODE_CONFIG_CACHE=1: the project files are read once per directory and again after POST /instance/dispose, like the real server (a hand edit shows only then).
  if (url.pathname === "/config" && req.method === "GET") {
    if (process.env.FAKE_OPENCODE_CONFIG_CACHE !== "1") return json(200, mergedConfig(dir));
    return json(200, mergedConfig(dir, configCache.get(dir ?? "") ?? (configCache.set(dir ?? "", projectConfig(dir)), configCache.get(dir ?? ""))));
  }
  if (url.pathname === "/agent") return json(200, agents ?? [{ name: "build", mode: "primary", permission: [] }, { name: "docs", mode: "primary", description: "Writes docs", permission: [{ permission: "edit", pattern: "*", action: "deny" }] }, { name: "general", mode: "subagent", permission: [] }, { name: "title", mode: "primary", hidden: true, permission: [] }, { name: "plan", mode: "primary", permission: [{ permission: "edit", pattern: "*", action: "deny" }, { permission: "edit", pattern: ".opencode/plans/*.md", action: "allow" }] }]);
  if (url.pathname === "/session/status") return json(200, { ...Object.fromEntries([...busy].map((id) => [id, { type: "busy" }])), ...Object.fromEntries(statuses) });
  if (url.pathname === "/permission") return json(200, asks.filter((a) => a.type === "permission.asked").map(({ type, ...a }) => a));
  if (url.pathname === "/question") return json(200, asks.filter((a) => a.type === "question.asked").map(({ type, ...a }) => a));
  let m2 = /^\/permission\/([^/]+)\/reply$/.exec(url.pathname);
  if (m2 && req.method === "POST" && current?.parallel) return parallelReply(m2[1], body) ? json(200, true) : json(404, { name: "NotFoundError", data: { message: "permission request not found" } });
  if (m2 && req.method === "POST") return reply(body.reply === "reject" && body.message && current?.on?.["reject:message"] ? "reject:message" : body.reply);
  m2 = /^\/question\/([^/]+)\/(reply|reject)$/.exec(url.pathname);
  if (m2 && req.method === "POST") return reply(m2[2] === "reply" ? "answer" : "reject");
  if (url.pathname === "/global/health") return json(200, { healthy: true, version: process.env.FAKE_OPENCODE_VERSION ?? "1.18.34" });
  if (url.pathname === "/event") {
    res.writeHead(200, { "content-type": "text/event-stream" });
    return res.write('data: {"type":"server.connected","properties":{}}\n\n');
  }
  // A cold folder: only its first GET and its first POST /session answer late.
  if (url.pathname === "/session" && !warm.has(`${req.method} ${dir}`)) (warm.add(`${req.method} ${dir}`), await sleep(Number(process.env.FAKE_OPENCODE_SESSION_DELAY_MS ?? 0)));
  if (url.pathname === "/session" && req.method === "GET") {
    const roots = url.searchParams.get("roots") === "true";
    return json(200, sessions.filter((s) => (!dir || s.directory === dir) && (!roots || !s.parentID)));
  }
  if (url.pathname === "/session" && req.method === "POST") {
    await sleep(Number(process.env.FAKE_OPENCODE_SESSION_CREATE_DELAY_MS ?? 0));
    // FAKE_OPENCODE_SESSION_FAIL_AFTER=n: the sessions created after the n-th answer 500.
    if (process.env.FAKE_OPENCODE_SESSION_FAIL_AFTER && counter >= Number(process.env.FAKE_OPENCODE_SESSION_FAIL_AFTER)) return json(500, { name: "UnknownError", data: { message: "create refused" } });
    const now = Date.now();
    const s = { id: `ses_fake${String(++counter).padStart(4, "0")}`, slug: `fake-${counter}`, projectID: "global", directory: dir ?? "/", title: "New session", version: "1.18.34", ...(body?.permission && { permission: body.permission }), time: { created: now, updated: now } };
    sessions.push(s);
    return json(200, s);
  }
  const m = /^\/session\/([^/]+)(\/message|\/command|\/summarize|\/shell|\/prompt_async|\/abort|\/revert|\/unrevert|\/fork|\/share)?$/.exec(url.pathname);
  const s = m && sessions.find((x) => x.id === m[1]);
  if (m && s && m[2] === "/revert" && req.method === "POST") {
    if (busy.has(s.id)) return json(400, { name: "SessionBusyError", data: { message: "busy" } });
    s.revert = { messageID: body.messageID, snapshot: "snap", diff: "" };
    send(dir, { type: "session.diff", properties: { sessionID: s.id, diff: [] } });
    updated(s, dir);
    return json(200, s);
  }
  // Fork: a copy with new ids of the messages before `messageID` (all when absent); the permission is not copied.
  // Share (GH-1310): the link is stored on the session; /__fail makes a POST refuse like OpenCode's "Sharing is disabled in configuration".
  if (m && s && m[2] === "/share" && req.method === "POST") {
    s.share = { url: `https://example.com/s/${s.id}` };
    return json(200, s);
  }
  if (m && s && m[2] === "/share" && req.method === "DELETE") {
    delete s.share;
    return json(200, s);
  }
  if (m && s && m[2] === "/fork" && req.method === "POST") {
    const now = Date.now();
    const f = { id: `ses_fake${String(++counter).padStart(4, "0")}`, slug: `fake-${counter}`, projectID: "global", directory: s.directory, title: `${s.title} (fork #1)`, version: "1.18.34", time: { created: now, updated: now } };
    const list = data.messages[s.id] ?? [];
    const at = body.messageID ? list.findIndex((x) => x.info.id === body.messageID) : -1;
    sessions.push(f);
    data.messages[f.id] = (at < 0 ? list : list.slice(0, at)).map((x, i) => ({ ...x, info: { ...x.info, id: `${x.info.id}_f${counter}`, sessionID: f.id } }));
    return json(200, f);
  }
  if (m && s && !m[2] && req.method === "DELETE") {
    sessions.splice(sessions.indexOf(s), 1);
    delete data.messages[s.id];
    return json(200, true);
  }
  if (m && s && m[2] === "/unrevert" && req.method === "POST") {
    delete s.revert;
    updated(s, dir);
    return json(200, s);
  }
  // Slash commands: a command plays the next script like a prompt and answers at once (the real server answers when the turn ends); `fail` fails it.
  if (m && s && m[2] === "/command" && req.method === "POST") {
    if (body.command === "fail") return json(500, { name: "UnknownError", data: { message: "command failed" } });
    const file = scripts.shift();
    if (file) play(JSON.parse(readFileSync(resolve(file), "utf8")), s.id, dir, body.messageID);
    return json(200, {});
  }
  // POST /session/:id/message with `noReply` stores the user message only (quick compact's digest); the synchronous reply (GH-984, a summary) is the one-shot route below.
  if (m && s && m[2] === "/message" && req.method === "POST" && body.noReply) {
    const id = `msg_posted_${++counter}`;
    const info = { id, sessionID: s.id, role: "user", time: { created: Date.now(), completed: Date.now() } };
    const parts = (body.parts ?? []).map((p, i) => ({ ...p, id: `${id}_p${i}`, sessionID: s.id, messageID: id }));
    (data.messages[s.id] ??= []).push({ info, parts });
    return json(200, { info, parts });
  }
  // Compaction: POST /session/:id/summarize {providerID, modelID} plays the next script (turn-compact.json) and answers at once (the real server answers when the loop ends).
  if (m && s && m[2] === "/summarize" && req.method === "POST") {
    const file = scripts.shift();
    if (file) play(JSON.parse(readFileSync(resolve(file), "utf8")), s.id, dir, undefined);
    return json(200, true);
  }
  // Bash mode: the canned shell run (turn-shell.json: no model call), answered when the command ended; a busy session is refused.
  if (m && s && m[2] === "/shell" && req.method === "POST") {
    if (busy.has(s.id)) return json(400, { name: "SessionBusyError", data: { message: "busy" } });
    await play(JSON.parse(readFileSync(new URL("./turn-shell.json", import.meta.url), "utf8")), s.id, dir, body.messageID, "msg_SHELLUSER");
    return json(200, { info: {}, parts: [] });
  }
  // The synchronous prompt (GH-984, the commit message generator): answers with the finished assistant message. FAKE_OPENCODE_ONESHOT = its text, FAKE_OPENCODE_ONESHOT_ERROR = an error name instead, FAKE_OPENCODE_ONESHOT_MS = answers that late (logged `oneshot-waiting` first).
  if (m && s && m[2] === "/message" && req.method === "POST") {
    log({ type: "oneshot-waiting", sessionId: s.id });
    await sleep(Number(process.env.FAKE_OPENCODE_ONESHOT_MS ?? 0));
    const error = process.env.FAKE_OPENCODE_ONESHOT_ERROR;
    return json(200, { info: { id: "msg_fake", role: "assistant", sessionID: s.id, ...(error && { error: { name: error, data: { message: "refused" } } }) }, parts: error ? [] : [{ type: "text", text: process.env.FAKE_OPENCODE_ONESHOT ?? "feat: from opencode" }] });
  }
  if (m && s && m[2] === "/prompt_async" && req.method === "POST") {
    // The next prompt removes the reverted messages for good.
    if (s.revert) {
      const list = data.messages[s.id] ?? [];
      const at = list.findIndex((x) => x.info.id === s.revert.messageID);
      for (const x of at < 0 ? [] : list.slice(at)) send(dir, { type: "message.removed", properties: { sessionID: s.id, messageID: x.info.id } });
      if (at >= 0) data.messages[s.id] = list.slice(0, at);
      delete s.revert;
      updated(s, dir);
    }
    // The prompt reaches the session that late (a request held before OpenCode's handler, e.g. by the folder's start): an abort sent meanwhile finds nothing to end.
    await sleep(Number(process.env.FAKE_OPENCODE_PROMPT_LATE_MS ?? 0));
    // The steering prompt of a held turn that names msg_STEER: noted, nothing played.
    if (current?.steerable && busy.has(s.id) && !steerId) {
      steerId = body.messageID;
      res.writeHead(204);
      return res.end();
    }
    steerId = undefined;
    const file = broken.has(dir ?? "") ? undefined : scripts.shift();
    if (broken.has(dir ?? "")) play(selfAbort(++aborts), s.id, dir, body.messageID);
    else if (file) play(JSON.parse(readFileSync(resolve(file), "utf8")), s.id, dir, body.messageID);
    await sleep(Number(process.env.FAKE_OPENCODE_PROMPT_DELAY_MS ?? 0));
    res.writeHead(204);
    return res.end();
  }
  if (m && m[2] === "/abort" && req.method === "POST") {
    // Like OpenCode: aborting a session that runs nothing answers true and sends no event.
    // FAKE_OPENCODE_ABORT_ANSWER_MS: the abort's answer comes that late (whatever it ended, the loop ends at once).
    const answer = () => sleep(Number(process.env.FAKE_OPENCODE_ABORT_ANSWER_MS ?? 0)).then(() => json(200, true));
    if (!busy.has(m[1]) && !current?.on) return answer();
    // FAKE_OPENCODE_ABORT_DELAY_MS: the aborted loop ends that late (OpenCode answers the abort first, the loop unwinds after it).
    const end = () => {
      generation++;
      stops++;
      asks = [];
      busy.delete(m[1]);
      // OpenCode 1.19.5 aborting a session that waits to retry (status `retry`, see POST /__status): idle, no session.error.
      const waiting = statuses.get(m[1])?.type === "retry";
      statuses.delete(m[1]);
      const events = waiting ? [{ type: "session.status", properties: { sessionID: "ses_ROOT", status: { type: "idle" } } }, { type: "session.idle", properties: { sessionID: "ses_ROOT" } }] : (current?.abort ?? [{ type: "session.error", properties: { sessionID: "ses_ROOT", error: { name: "MessageAbortedError", data: { message: "Aborted" } } } }, { type: "session.status", properties: { sessionID: "ses_ROOT", status: { type: "idle" } } }, { type: "session.idle", properties: { sessionID: "ses_ROOT" } }]);
      log({ type: "aborted", sessionId: m[1] });
      for (const e of JSON.parse(JSON.stringify(events).replaceAll("ses_ROOT", m[1]))) send(dir, e);
    };
    const late = Number(process.env.FAKE_OPENCODE_ABORT_DELAY_MS ?? 0);
    late ? setTimeout(end, late) : end();
    return answer();
  }
  if (m && s && !m[2] && req.method === "PATCH") {
    if (body.permission) await sleep(Number(process.env.FAKE_OPENCODE_PATCH_DELAY_MS ?? 0));
    s.permission = [...(s.permission ?? []), ...(body.permission ?? [])];
    if (body.title === "fail-title") return json(500, { name: "UnknownError", data: { message: "title refused" } });
    if (body.title) s.title = body.title;
    if (body.time) s.time = { ...s.time, ...body.time };
    return json(200, s);
  }
  if (m && s && m[2] === "/message" && req.method === "GET") await sleep(Number(process.env.FAKE_OPENCODE_MESSAGE_DELAY_MS ?? 0));
  if (m && s && req.method === "GET") return json(200, m[2] ? (data.messages[s.id] ?? []) : s);
  return json(404, { name: "NotFoundError", data: { message: `no route ${req.method} ${url.pathname}` } });
});
const sockets = new Set();
server.on("connection", (c) => (sockets.add(c), c.on("close", () => sockets.delete(c))));
server.listen(port, hostname, () => {
  log({ type: "start", pid: process.pid, argv: args, passwordSet: true, backgroundSubagents: process.env.OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS, hostname, port: server.address().port });
  console.log(`opencode server listening on http://${hostname}:${server.address().port}`);
  // Dies with its parent: a killed test run must not leave fakes behind (they lingered for tens of minutes and loaded the machine).
  const parent = process.ppid;
  setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch {
      process.exit(0);
    }
  }, 2000).unref();
  if (process.env.FAKE_OPENCODE_CRASH === "1") (console.error("fake opencode crashed on purpose"), process.exit(1));
});
