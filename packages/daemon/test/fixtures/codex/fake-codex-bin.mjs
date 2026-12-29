// The fake `codex` binary of the daemon tests: `--version` and `app-server`, which answers with the results recorded in rec-plain.jsonl.
// Env: FAKE_CODEX_VERSION, FAKE_CODEX_LOG (appends {pid, argv}, each message and {pid, done} for a finished `thread/delete`), FAKE_CODEX_EXIT_ON=<method> (a stderr line, exit 1),
// FAKE_CODEX_HANG_ON=<method> (no answer), FAKE_CODEX_HOLD_PIPES (a child of the app-server keeps its pipes open for 2 s after it).
// `thread/goal/*` keep one goal per thread and tell it as the real one; a `thread/goal/set` that leaves the goal active plays the next recording when that one starts with a
// `thread/goal/set` (the turns Codex starts itself). FAKE_CODEX_GOAL=<objective>: every thread has that active goal, and `thread/resume` tells it and starts a turn for it.
// A review is stopped by the id of its `turn/started` only, as the real one.
// FAKE_CODEX_SCRIPT=<rec,rec>: each `turn/start`, `thread/shellCommand`, `thread/compact/start` or `review/start` plays the next recording (a name of this folder, or a path) from that request on, up to
// the next one. It holds at a recorded server request until the client answers it (another decision ends the process with a stderr line), and at a recorded client
// request until the same method comes. A `turn/interrupt` the recording does not have ends the turn as interrupted.
// FAKE_CODEX_RESUME_ERROR: `thread/resume` fails with this message. FAKE_CODEX_RESUME_MS: how long it takes. A `/work/proj` of a recording is the cwd of the thread.
// FAKE_CODEX_DELETE_ERROR: `thread/delete` fails with this message. FAKE_CODEX_DELETE_MS: how long it takes (default 200).
// FAKE_CODEX_DATA=<file>: the stored threads as JSON (in memory without it), read again for each request, so a test can write what another Codex does. A thread:
// {id, cwd, name, preview, source, updatedAt, archived, parentThreadId, turns, locked, modelProvider}; `locked`: another Codex has it open. One with a
// `modelProvider` is of another provider than the configured one. A fork has `forkedFromId`, and its copied turns name their thread in `of`: that one is not deleted.
// An attached fork has `attachedToThreadId` and only its own turns; it is listed only by that field, and its source is not deleted before it.
// FAKE_CODEX_FORK_START_MS: how long after the answer to its `turn/start` an attached fork, or the thread of an inline task (started with `baseInstructions`), reports that the turn began; until then it takes no interrupt, as the real one.
// FAKE_CODEX_FAIL_ON=<method>: that request is refused.
// FAKE_CODEX_REVERT_ERROR: it fails with this message, after 300 ms.
// A `turn/steer` during a turn is accepted; the recording's own one, when it has one, gives the rest (its message is read later). Without a running turn it is refused as by the real one.
// FAKE_CODEX_STEER=late|closed: every `turn/steer` is refused because the turn ended; late: after `turn/completed`, closed: before it. Another value: refused with it as the message.
// FAKE_CODEX_START_MS: how long each `thread/start` after the first one takes.
// FAKE_CODEX_EFFORT: the configured `model_reasoning_effort` (default "high"). FAKE_CODEX_INSTRUCTIONS: the configured `developer_instructions`.
// The account requests follow the schema of Codex 0.179.0; they are not recorded: no login was ever run.
// FAKE_CODEX_ACCOUNT: the first `account/read` answer as JSON (default: signed out). FAKE_CODEX_PROVIDER: the model provider of new and resumed threads (default "mock").
// FAKE_CODEX_LOGINS: a JSON list, one entry per `account/login/start`, the last one for all after it: {error} it fails with this text ("{URL}", "{CODE}" and "{KEY}" are
// filled in), {ms} how long it takes (default 50), {hold: true} it never completes, {early: true} it completes before the answer of the start, {url} the address, {quiet: true} no `account/updated` follows.
// FAKE_CODEX_LIMITS: a JSON list with the `rateLimits` of each `account/rateLimits/read`, the last one for all after it; {error} = it fails with this text.
// FAKE_CODEX_LOGOUT_MS: how long `account/logout` takes. FAKE_CODEX_CONFIG: a JSON object added to the config of `config/read`, or "error": the second read fails (the first one is of the new thread).
// FAKE_CODEX_STDERR: printed before the exit of FAKE_CODEX_EXIT_ON. FAKE_CODEX_VERSION_ERROR: `--version` prints it on stderr and fails.
// MCP servers and skills: see fake-codex-config.mjs; plugins: fake-codex-plugins.mjs.
// A server request of a script with `open: true` next to `msg` is not waited for: the lines after it come at once.
import { existsSync, appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { createConfig } from "./fake-codex-config.mjs";

const env = process.env;
const log = (entry) => env.FAKE_CODEX_LOG && appendFileSync(env.FAKE_CODEX_LOG, `${JSON.stringify(entry)}\n`);
const argv = process.argv.slice(2);
log({ pid: process.pid, argv });

if (argv.includes("--version")) {
  if (env.FAKE_CODEX_VERSION_ERROR) {
    console.error(env.FAKE_CODEX_VERSION_ERROR);
    process.exit(1);
  }
  console.log(`codex-cli ${env.FAKE_CODEX_VERSION ?? "0.179.0"}`);
  process.exit(0);
}

const recorded = readFileSync(new URL("./rec-plain.jsonl", import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l));
/** The result the real app-server gave for `method` in the recording. */
const resultOf = (method) => {
  const request = recorded.find((l) => l.from === "client" && l.msg.method === method);
  return recorded.find((l) => l.from === "server" && l.msg.id === request.msg.id && "result" in l.msg).msg.result;
};
const v7 = () => {
  const hex = `${Date.now().toString(16).padStart(12, "0")}7${randomBytes(2).toString("hex").slice(1)}8${randomBytes(8).toString("hex").slice(1)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

if (env.FAKE_CODEX_HOLD_PIPES) spawn(process.execPath, ["-e", "setTimeout(() => {}, 2000)"], { stdio: ["ignore", "inherit", "inherit"], detached: true }).unref();

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
const load = (name) => readFileSync(name.includes("/") ? name : new URL(`./rec-${name}.jsonl`, import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.msg);
const scripts = env.FAKE_CODEX_SCRIPT ? env.FAKE_CODEX_SCRIPT.split(",") : [];
const isTurn = (m) => m.method === "turn/start" || m.method === "thread/shellCommand" || m.method === "thread/compact/start" || m.method === "review/start" || m.method === "thread/goal/set";
/** The recording being played: its remaining lines, what it waits for and the ids to put in. */
let play;
/** The last one of each thread: turns of two threads run at the same time. `base` keeps the ids of their requests apart. */
const plays = new Map();
/** Threads without a client: as the real one, a turn needs a `thread/resume` first. */
const released = new Set();
let turns = 0;
let threads = 0;
/** The folder of the last thread. */
let cwd;
const answerKeys = (r) => JSON.stringify([r?.decision, r?.action, r?.answers, r?.success]);

function start(method, id, params) {
  const all = load(scripts.shift() ?? "plain");
  const at = all.findIndex((l) => l.from === "client" && l.msg.method === method);
  if (at < 0) return send({ id, error: { code: -32600, message: `the script has no ${method}` } });
  const request = all[at].msg;
  const rest = all.slice(at + 1);
  const end = rest.findIndex((l) => l.from === "client" && isTurn(l.msg));
  const lines = end < 0 ? rest : rest.slice(0, end);
  const answered = rest.find((l) => l.from === "server" && !l.msg.method && l.msg.id === request.id)?.msg.result;
  const turnId = v7();
  const ids = [];
  if (request.params.threadId) ids.push([request.params.threadId, params.threadId]);
  if (answered?.turn) ids.push([answered.turn.id, turnId]);
  if (request.params.clientUserMessageId) ids.push([request.params.clientUserMessageId, params.clientUserMessageId]);
  // A `thread/shellCommand` recording names no turn in its result.
  const started = lines.find((l) => l.msg.method === "turn/started")?.msg.params.turn.id;
  if (!answered?.turn && started && method !== "thread/goal/set") ids.push([started, turnId]);
  turns++;
  // Codex's own turns: the recording names them.
  const own = method === "thread/goal/set";
  let t = db.find((x) => x.id === params.threadId);
  if (!t && cwds.has(params.threadId) && !ephemeral.has(params.threadId)) db.push((t = { id: params.threadId, cwd: cwds.get(params.threadId), preview: params.input?.[0]?.text ?? "", updatedAt: 1, turns: [], ...(env.FAKE_CODEX_PROVIDER && { modelProvider: env.FAKE_CODEX_PROVIDER }) }));
  // A turn without an end reads as interrupted.
  if (!own) t?.turns.push({ id: turnId, status: "interrupted", error: null, completedAt: null, items: params.input ? [{ type: "userMessage", id: v7(), clientId: params.clientUserMessageId, content: params.input }] : [] });
  writeDb();
  const base = [...plays.values()].some((p) => p.threadId !== params.threadId && !p.ended) ? turns * 1000 : 0;
  play = { lines, ids, quiet: params.quiet, request: request.id, id, turnId, review: method === "review/start", threadId: params.threadId, waits: undefined, base, cwd: cwds.get(params.threadId) ?? cwd };
  plays.set(params.threadId, play);
  step();
}

/** The stored threads. A thread is stored with its first turn. */
let db = [];
const readDb = () => {
  try {
    if (env.FAKE_CODEX_DATA) db = JSON.parse(readFileSync(env.FAKE_CODEX_DATA, "utf8"));
  } catch {}
};
/** By rename: a test that reads the file meanwhile gets it whole. */
const writeDb = () => {
  if (!env.FAKE_CODEX_DATA) return;
  const next = `${env.FAKE_CODEX_DATA}.${process.pid}`;
  writeFileSync(next, JSON.stringify(db));
  renameSync(next, env.FAKE_CODEX_DATA);
};
const cwds = new Map();
/** Threads that are in no list and no file. */
const ephemeral = new Set();
const inlines = new Set();
/** Keeps what a played message says about the thread; a played `account/updated` signs out. */
function store({ method, params }) {
  if (method === "account/updated") account = { ...account, account: null };
  const item = params?.item;
  const made = item?.tool === "spawnAgent" ? (item.receiverThreadIds ?? []) : item?.type === "subAgentActivity" && item.kind === "started" ? [item.agentThreadId] : [];
  for (const id of made) if (!db.some((t) => t.id === id)) db.push({ id, cwd, parentThreadId: item.senderThreadId ?? params.threadId, updatedAt: 1, turns: [] });
  const sub = method === "turn/started" && db.find((t) => t.id === params.threadId && t.parentThreadId);
  if (sub && !sub.turns.some((t) => t.id === params.turn.id)) sub.turns.push({ id: params.turn.id, status: "completed", items: [] });
  if (made.length || sub) writeDb();
  const turn = db.find((t) => t.id === params?.threadId)?.turns.at(-1);
  if (!turn) return;
  // Its own prompt is stored at the start.
  if (method === "item/completed" && !(params.item.type === "userMessage" && params.item.clientId === turn.items[0]?.clientId)) turn.items.push(params.item);
  else if (method === "turn/completed") Object.assign(turn, { status: params.turn.status, error: params.turn.error, completedAt: 1 });
  else return;
  writeDb();
}
const page = (rows, { limit = 25, cursor }) => {
  const at = Number(cursor ?? 0);
  return { data: rows.slice(at, at + limit), nextCursor: rows.length > at + limit ? String(at + limit) : null };
};
const under = (t, ancestor) => !!t?.parentThreadId && (t.parentThreadId === ancestor || under(db.find((x) => x.id === t.parentThreadId), ancestor));
/** The first `at` turns of a thread for a fork. A turn stays with the thread that made it, but all that `t` inherited itself are read from `t`. */
const inherited = (t, at) => {
  const edge = t.turns.findLastIndex((x) => x.of);
  return structuredClone(t.turns.slice(0, at)).map((x, i) => (i === edge ? { ...x, of: t.id } : { of: t.id, ...x }));
};
/** The answer of the real one to a request about a stored thread; undefined: not such a request. */
function stored(method, params) {
  const t = db.find((x) => x.id === params.threadId);
  const row = ({ turns: _, locked: __, archived: ___, ...x }) => ({ forkedFromId: null, name: null, preview: "", source: "vscode", updatedAt: 1, parentThreadId: null, ...x, turns: [] });
  const missing = { error: `no rollout found for thread id ${params.threadId}` };
  const locked = { error: `thread ${params.threadId} already has an active writer` };
  switch (method) {
    case "thread/list": {
      const kind = (x) => (x.parentThreadId ? "subAgent" : (x.source ?? "vscode"));
      const rows = db.filter((x) => !!x.archived === !!params.archived && (params.attachedToThreadId ?? undefined) === x.attachedToThreadId && (!x.modelProvider || params.modelProviders?.length === 0) && (!params.cwd || params.cwd.includes(x.cwd)) && (!params.sourceKinds || params.sourceKinds.includes(kind(x))) && (!params.ancestorThreadId || under(x, params.ancestorThreadId)));
      // Only a read names the source of a fork.
      return { result: page(rows.map((x) => ({ ...row(x), forkedFromId: null })), params) };
    }
    case "thread/read":
      return t ? { result: { thread: row(t) } } : { error: `thread not loaded: ${params.threadId}` };
    case "thread/turns/list":
    {
      if (!t) return { error: cwds.has(params.threadId) ? `thread ${params.threadId} is not materialized yet; thread/turns/list is unavailable before first user message` : `thread not loaded: ${params.threadId}` };
      const rows = t.turns.map((x) => (play && !play.ended && x.id === play.turnId ? { ...x, status: "inProgress" } : x));
      return { result: page(params.sortDirection === "desc" ? rows.reverse() : rows, params) };
    }
    case "thread/fork": {
      if (!t?.turns.length) return missing;
      const at = params.beforeTurnId ? t.turns.findIndex((x) => x.id === params.beforeTurnId) : t.turns.length;
      if (at < 0) return { error: `turn not found: ${params.beforeTurnId}` };
      const fork = { id: v7(), cwd: params.cwd ?? t.cwd, name: t.name, preview: at ? t.preview : "", updatedAt: 1, forkedFromId: t.id, ...(t.modelProvider && { modelProvider: t.modelProvider }), turns: params.attachToSource ? [] : inherited(t, at), ...(params.attachToSource && { attachedToThreadId: t.id }) };
      db.push(fork);
      return { result: { thread: row(fork) }, notes: [] };
    }
    case "thread/name/set":
      if (!t || t.archived) return missing;
      t.name = params.name;
      return { result: {}, notes: [["thread/name/updated", { threadId: t.id, threadName: t.name }]] };
    case "thread/archive":
    case "thread/unarchive": {
      const archived = method === "thread/archive";
      if (!t || !!t.archived === archived) return missing;
      if (t.locked) return locked;
      t.archived = archived;
      return { result: {}, notes: [...(archived ? [["thread/status/changed", { threadId: t.id, status: { type: "notLoaded" } }]] : []), [archived ? "thread/archived" : "thread/unarchived", { threadId: t.id }]] };
    }
    case "thread/resume":
      if (t?.archived) return { error: `session ${t.id} is archived. Run \`codex unarchive ${t.id}\` to unarchive it first.` };
      return t?.locked ? locked : undefined;
    case "thread/delete":
      const attached = db.find((x) => x.attachedToThreadId === params.threadId);
      if (attached) return { error: `cannot delete thread while attached thread ${attached.id} exists; delete the attached thread first` };
      if (t?.locked) return locked;
      if (db.some((x) => x.id !== params.threadId && !under(x, params.threadId) && x.turns.some((turn) => turn.of === params.threadId || under(db.find((y) => y.id === turn.of), params.threadId)))) return { error: `cannot delete thread ${params.threadId}: forked history still references it` };
      db = db.filter((x) => x.id !== params.threadId && !under(x, params.threadId));
  }
}

const put = (msg) => {
  let text = JSON.stringify(msg);
  for (const [from, to] of play.ids) if (from && to) text = text.replaceAll(JSON.stringify(from), JSON.stringify(to));
  if (play.cwd) text = text.replaceAll("/work/proj", JSON.stringify(play.cwd).slice(1, -1));
  const out = JSON.parse(text);
  return out.method && out.id !== undefined ? { ...out, id: out.id + play.base } : out;
};

function step() {
  while (play && !play.held && !play.waits && play.lines.length) {
    const { from, msg, open } = play.lines.shift();
    if (from === "client") {
      // Stop sends `clean` without a `list` before it.
      if (msg.method && msg.id !== undefined && msg.method !== "thread/backgroundTerminals/list") play.waits = { method: msg.method, recorded: msg.id, params: msg.params };
      continue;
    }
    if (msg.method) {
      // The daemon's thread config suppresses this warning; the recordings were made without it.
      if (msg.method === "warning" && msg.params.message.startsWith("Under-development features")) continue;
      const out = put(msg);
      store(out);
      if (out.method === "turn/started" && out.params.threadId === play.threadId) {
        (play.started ??= []).push(out.params.turn.id);
        if (play.review) play.inner = out.params.turn.id;
      }
      // A client that let go of the thread hears nothing of it.
      if (!released.has(play.threadId)) send(out);
      if (msg.method === "turn/completed" && out.params.turn.id === play.turnId) play.ended = true;
      if (msg.id !== undefined && !open) play.waits = { answer: out.id };
    } else if (msg.id === play.request) {
      if (play.quiet) continue;
      send({ ...put(msg), id: play.id });
      if (env.FAKE_CODEX_FORK_START_MS && (inlines.has(play.threadId) || db.find((t) => t.id === play.threadId)?.attachedToThreadId)) {
        const later = play;
        later.held = true;
        setTimeout(() => ((later.held = false), (play = later), step()), Number(env.FAKE_CODEX_FORK_START_MS));
      }
    }
  }
}

/** True when the message was for a recording being played: the one of its thread, else (an answer, a subagent) any. */
function played(msg) {
  const own = plays.get(msg.params?.threadId);
  for (const p of own ? [own] : [...plays.values()]) {
    play = p;
    if (playedBy(msg)) return true;
  }
  return false;
}
function playedBy({ id, method, params, result }) {
  if (!method) {
    if (play.waits?.answer !== id) return false;
    const want = play.lines.find((l) => l.from === "client" && !l.msg.method && l.msg.id === id - play.base)?.msg.result;
    if (want && answerKeys(want) !== answerKeys(result)) {
      process.stderr.write(`fake codex: recorded answer ${answerKeys(want)}, got ${answerKeys(result)}\n`, () => process.exit(1));
      return true;
    }
    play.waits = undefined;
    step();
    return true;
  }
  if (method === "turn/steer" && params.threadId === play.threadId && !play.ended) {
    let own = play.waits;
    if (own?.method === method) play.waits = undefined;
    else {
      const at = play.lines.findIndex((l) => l.from === "client" && l.msg.method === method);
      const [line] = at < 0 ? [] : play.lines.splice(at, 1);
      own = line && { recorded: line.msg.id, params: line.msg.params };
    }
    if (own) {
      play.ids.push([own.params.clientUserMessageId, params.clientUserMessageId]);
      play.lines = play.lines.filter((l) => !(l.from === "server" && !l.msg.method && l.msg.id === own.recorded));
    }
    const refused = { id, error: { code: -32600, message: ["late", "closed"].includes(env.FAKE_CODEX_STEER) ? "no active turn to steer" : env.FAKE_CODEX_STEER } };
    if (env.FAKE_CODEX_STEER && env.FAKE_CODEX_STEER !== "late") {
      send(refused);
      const steered = play;
      setTimeout(() => ((play = steered), step()), 100);
      return true;
    }
    if (env.FAKE_CODEX_STEER !== "late") send({ id, result: { turnId: play.turnId } });
    step();
    if (env.FAKE_CODEX_STEER === "late") send(refused);
    return true;
  }
  if (play.waits?.method === method) {
    const recorded = play.waits.recorded;
    play.waits = undefined;
    const answer = play.lines.find((l) => l.from === "server" && !l.msg.method && l.msg.id === recorded);
    if (answer) play.lines.splice(play.lines.indexOf(answer), 1);
    send({ result: {}, ...(answer && put(answer.msg)), id });
    step();
    return true;
  }
  if (method === "turn/interrupt" && params.threadId === play.threadId) {
    const { threadId } = play;
    let { turnId } = play;
    // A review runs in a turn of its own id; only that one is taken. Its items and its end have the id of the answer.
    if (play.review && play.inner && params.turnId !== play.inner) return send({ id, error: { code: -32600, message: `expected active turn id ${params.turnId} but found ${play.inner}` } }), true;
    // A turn of a goal has its own id.
    if (!play.review && params.turnId !== turnId && play.started?.includes(params.turnId)) turnId = params.turnId;
    if (play.held) return send({ id, error: { code: -32600, message: "no active turn to interrupt" } }), true;
    plays.delete(threadId);
    send({ id, result: {} });
    send({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "interrupted", items: [], error: null, durationMs: 1 } } });
    return true;
  }
  return false;
}
/** The account of `account/read`, and the running sign-in. */
let account = env.FAKE_CODEX_ACCOUNT ? JSON.parse(env.FAKE_CODEX_ACCOUNT) : { account: null, requiresOpenaiAuth: true };
const logins = env.FAKE_CODEX_LOGINS ? JSON.parse(env.FAKE_CODEX_LOGINS) : [{}];
const limits = env.FAKE_CODEX_LIMITS ? JSON.parse(env.FAKE_CODEX_LIMITS) : [{ error: "no limits" }];
let login;
const signIn = (next, quiet) => {
  account = { account: next, requiresOpenaiAuth: true };
  if (!quiet) send({ method: "account/updated", params: { authMode: next?.type ?? null, planType: next?.planType ?? null, reason: null } });
};
/** True when it was an account request. */
function accountRequest({ id, method, params }) {
  if (method === "account/read") return send({ id, result: account }), true;
  if (method === "account/rateLimits/read") {
    const next = account.account?.type !== "chatgpt" ? { error: "codex account authentication required to read rate limits" } : limits.length > 1 ? limits.shift() : limits[0];
    return send(next.error ? { id, error: { code: -32600, message: next.error } } : { id, result: { rateLimits: next, rateLimitsByLimitId: null, ordinaryUsageAllowed: null } }), true;
  }
  if (method === "account/logout") return setTimeout(() => (send({ id, result: {} }), signIn(null)), Number(env.FAKE_CODEX_LOGOUT_MS ?? 0)), true;
  if (method === "account/login/cancel") {
    const found = login?.loginId === params.loginId;
    if (found) (clearTimeout(login.timer), (login = undefined));
    send({ id, result: { status: found ? "canceled" : "notFound" } });
    if (found) send({ method: "account/login/completed", params: { loginId: params.loginId, success: false, error: "Login was cancelled" } });
    return true;
  }
  if (method !== "account/login/start") return false;
  const plan = logins.length > 1 ? logins.shift() : logins[0];
  if (params.type === "apiKey") {
    if (plan.error) return send({ id, error: { code: -32600, message: plan.error.replaceAll("{KEY}", params.apiKey) } }), true;
    send({ id, result: { type: "apiKey" } });
    signIn({ type: "apiKey" });
    return true;
  }
  const loginId = randomUUID();
  const code = env.FAKE_CODEX_CODE ?? "ABCD-1234";
  const url = plan.url ?? (params.type === "chatgpt" ? `https://auth.example.com/authorize?state=${env.FAKE_CODEX_STATE ?? "fake-state"}` : "https://auth.example.com/device");
  const complete = () => {
    login = undefined;
    const error = plan.error?.replaceAll("{URL}", url).replaceAll("{CODE}", code) ?? null;
    send({ method: "account/login/completed", params: { loginId, success: !error, error } });
    if (!error) signIn({ type: "chatgpt", email: "alice@example.com", planType: "plus", workspaceName: null }, plan.quiet);
  };
  if (plan.early) complete();
  send({ id, result: params.type === "chatgpt" ? { type: "chatgpt", loginId, authUrl: url } : { type: "chatgptDeviceCode", loginId, verificationUrl: url, userCode: code } });
  if (!plan.early) login = { loginId, timer: plan.hold ? undefined : setTimeout(complete, plan.ms ?? 50) };
  return true;
}
const goals = new Map();
/** The turn a resume started for the goal. */
let resumed;
const goalOf = (threadId) => {
  if (!goals.has(threadId) && env.FAKE_CODEX_GOAL) goals.set(threadId, { threadId, objective: env.FAKE_CODEX_GOAL, status: "active" });
  return goals.get(threadId) ?? null;
};
function goalRequest(id, method, { threadId, objective, status }) {
  const goal = goalOf(threadId);
  if (method === "thread/goal/get") return send({ id, result: { goal } });
  if (method === "thread/goal/clear") {
    goals.set(threadId, null);
    send({ id, result: { cleared: !!goal } });
    return void (goal && send({ method: "thread/goal/cleared", params: { threadId } }));
  }
  if (!goal && !objective) return send({ id, error: { code: -32600, message: "no goal" } });
  const next = { ...goal, threadId, objective: objective ?? goal.objective, status: status ?? goal?.status ?? "active" };
  goals.set(threadId, next);
  send({ id, result: { goal: next } });
  send({ method: "thread/goal/updated", params: { threadId, turnId: null, goal: next } });
  if (next.status === "active" && scripts.length && load(scripts[0]).some((l) => l.from === "client" && l.msg.method === "thread/goal/set")) start("thread/goal/set", id, { threadId, quiet: true });
}
const configRequest = createConfig({ env, send });
let ready = false;
let configs = 0;
createInterface({ input: process.stdin }).on("line", (line) => {
  const msg = JSON.parse(line);
  log({ pid: process.pid, msg });
  const { id, method, params } = msg;
  if (method && method === env.FAKE_CODEX_EXIT_ON) {
    process.stderr.write(env.FAKE_CODEX_STDERR ?? "fake codex: broken config\n", () => process.exit(1));
    return;
  }
  if (method && method === env.FAKE_CODEX_HANG_ON) return;
  // The first `config/read` is the one of `thread/start`.
  if (method === "config/read" && env.FAKE_CODEX_CONFIG === "hang-turn" && ++configs > 1) return;
  if (method && method === env.FAKE_CODEX_FAIL_ON) return send({ id, error: { code: -32600, message: "failed" } });
  if (ready && method === "turn/interrupt" && resumed && params.turnId === resumed.turnId) {
    send({ id, result: {} });
    send({ method: "turn/completed", params: { threadId: resumed.threadId, turn: { id: resumed.turnId, status: "interrupted", items: [], error: null, durationMs: 1 } } });
    return void (resumed = undefined);
  }
  if (ready && played(msg)) return;
  if (id === undefined || !method) return;
  if (method === "initialize") {
    ready = true;
    return send({ id, result: resultOf(method) });
  }
  if (!ready) return send({ id, error: { code: -32600, message: "Not initialized" } });
  if (accountRequest(msg) || configRequest(msg)) return;
  if (method === "thread/start") {
    const result = { ...resultOf(method), ...(env.FAKE_CODEX_PROVIDER && { modelProvider: env.FAKE_CODEX_PROVIDER }) };
    const threadId = v7();
    cwd = params.cwd;
    cwds.set(threadId, cwd);
    if (params.ephemeral) ephemeral.add(threadId);
    if (params.baseInstructions) inlines.add(threadId);
    const rules = `${params.cwd}/AGENTS.md`;
    const answer = { id, result: { ...result, instructionSources: existsSync(rules) ? [rules] : [], cwd: params.cwd, thread: { ...result.thread, id: threadId, sessionId: threadId, cwd: params.cwd } } };
    if (threads++ && env.FAKE_CODEX_START_MS) return void setTimeout(send, Number(env.FAKE_CODEX_START_MS), answer);
    return send(answer);
  }
  if (method.startsWith("thread/goal/")) return goalRequest(id, method, params);
  readDb();
  const s = stored(method, params);
  if (method === "thread/resume" && env.FAKE_CODEX_GOAL && !s?.error) {
    send({ id, result: s?.result ?? resultOf("thread/start") });
    send({ method: "thread/goal/updated", params: { threadId: params.threadId, turnId: null, goal: goalOf(params.threadId) } });
    // As the real one: it goes on with the goal at once.
    resumed = { threadId: params.threadId, turnId: v7() };
    return send({ method: "turn/started", params: { threadId: params.threadId, turn: { id: resumed.turnId, rootTurnId: resumed.turnId } } });
  }
  if (s) {
    if (s.error) return send({ id, error: { code: -32600, message: s.error } });
    if (s.notes) writeDb();
    for (const [m, p] of s.notes ?? []) send({ method: m, params: p });
    return send({ id, result: s.result });
  }
  if (method === "thread/unsubscribe") released.add(params.threadId);
  if (method === "thread/unsubscribe" || method === "thread/settings/update" || method === "turn/interrupt" || method === "thread/backgroundTerminals/clean" || method === "thread/inject_items") return send({ id, result: {} });
  // As the real one: the thread is unloaded, then deleted. Slow, and logged when done: a turn must wait for it.
  if (method === "thread/delete") {
    if (env.FAKE_CODEX_DELETE_ERROR) return send({ id, error: { code: -32600, message: env.FAKE_CODEX_DELETE_ERROR } });
    return void setTimeout(() => {
      // Read again by a request meanwhile.
      stored(method, params);
      writeDb();
      log({ pid: process.pid, done: method });
      send({ method: "thread/status/changed", params: { threadId: params.threadId, status: { type: "notLoaded" } } });
      send({ id, result: {} });
      send({ method: "thread/deleted", params: { threadId: params.threadId } });
    }, Number(env.FAKE_CODEX_DELETE_MS ?? 200));
  }
  if (method === "thread/revert") {
    if (env.FAKE_CODEX_REVERT_ERROR) return void setTimeout(send, 300, { id, error: { code: -32600, message: env.FAKE_CODEX_REVERT_ERROR } });
    const t = db.find((x) => x.id === params.threadId);
    const at = (t?.turns ?? []).findIndex((t) => t.id === params.beforeTurnId);
    if (at < 0) return send({ id, error: { code: -32600, message: `turn not found: ${params.beforeTurnId}` } });
    t.turns = t.turns.slice(0, at);
    writeDb();
    for (const type of ["notLoaded", "idle"]) send({ method: "thread/status/changed", params: { threadId: params.threadId, status: { type } } });
    send({ id, result: {} });
    return send({ method: "thread/reverted", params: { threadId: params.threadId } });
  }
  if (method === "turn/steer") return send({ id, error: { code: -32600, message: "no active turn to steer" } });
  if (method === "thread/backgroundTerminals/list") return send({ id, result: { data: [] } });
  if (method === "thread/resume" && env.FAKE_CODEX_RESUME_ERROR) return send({ id, error: { code: -32600, message: env.FAKE_CODEX_RESUME_ERROR } });
  if (method === "thread/resume") {
    released.delete(params.threadId);
    cwd = params.cwd;
    cwds.set(params.threadId, cwd);
    const answer = { id, result: { thread: { id: params.threadId }, modelProvider: env.FAKE_CODEX_PROVIDER ?? "mock" } };
    return env.FAKE_CODEX_RESUME_MS ? void setTimeout(send, Number(env.FAKE_CODEX_RESUME_MS), answer) : send(answer);
  }
  if (method === "config/read" && env.FAKE_CODEX_CONFIG === "error" && ++configs === 2) return send({ id, error: { code: -32600, message: "no config" } });
  if (method === "config/read") return send({ id, result: { config: { model: "mock-model", model_reasoning_effort: env.FAKE_CODEX_EFFORT ?? "high", developer_instructions: env.FAKE_CODEX_INSTRUCTIONS ?? null, ...(env.FAKE_CODEX_CONFIG?.startsWith("{") && JSON.parse(env.FAKE_CODEX_CONFIG)) }, origins: {} } });
  if (method === "model/list") {
    const row = (model, efforts, extra) => ({ id: model, model, displayName: model, description: "No real model.", hidden: false, isDefault: false, supportedReasoningEfforts: efforts.map((reasoningEffort) => ({ reasoningEffort, description: reasoningEffort })), defaultReasoningEffort: "medium", inputModalities: ["text", "image"], ...extra });
    return send({ id, result: { data: [row("mock-model", ["low", "medium", "high", "ultra"], { isDefault: true }), row("mock-code", ["low"]), row("mock-hidden", [], { hidden: true })], nextCursor: null } });
  }
  if (isTurn(msg) && released.has(params.threadId)) return send({ id, error: { code: -32600, message: `thread not found: ${params.threadId}` } });
  if (isTurn(msg)) return start(method, id, params);
  send({ id, error: { code: -32600, message: `Unknown method ${method}` } });
});
process.stdin.on("end", () => process.exit(0));
