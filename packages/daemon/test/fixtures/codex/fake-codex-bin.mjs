// The fake `codex` binary of the daemon tests: `--version` and `app-server`, which answers with the results recorded in rec-plain.jsonl.
// Env: FAKE_CODEX_VERSION, FAKE_CODEX_LOG (appends {pid, argv}, each message and {pid, done} for a finished `thread/delete`), FAKE_CODEX_EXIT_ON=<method> (a stderr line, exit 1),
// FAKE_CODEX_HANG_ON=<method> (no answer), FAKE_CODEX_HOLD_PIPES (a child of the app-server keeps its pipes open for 2 s after it).
// FAKE_CODEX_SCRIPT=<rec,rec>: each `turn/start`, `thread/shellCommand` or `thread/compact/start` plays the next recording (a name of this folder, or a path) from that request on, up to
// the next one. It holds at a recorded server request until the client answers it (another decision ends the process with a stderr line), and at a recorded client
// request until the same method comes. A `turn/interrupt` the recording does not have ends the turn as interrupted.
// FAKE_CODEX_RESUME_ERROR: `thread/resume` fails with this message. A `/work/proj` of a recording is the cwd of the thread.
// FAKE_CODEX_DELETE_ERROR: `thread/delete` fails with this message. FAKE_CODEX_DELETE_MS: how long it takes (default 200).
// `thread/turns/list` gives the turns played so far; `thread/revert` cuts them. FAKE_CODEX_REVERT_ERROR: it fails with this message, after 300 ms.
// A `turn/steer` during a turn is accepted; the recording's own one, when it has one, gives the rest (its message is read later). Without a running turn it is refused as by the real one.
// FAKE_CODEX_STEER=late|closed: every `turn/steer` is refused because the turn ended; late: after `turn/completed`, closed: before it. Another value: refused with it as the message.
// FAKE_CODEX_START_MS: how long each `thread/start` after the first one takes.
// FAKE_CODEX_EFFORT: the configured `model_reasoning_effort` (default "high").
import { appendFileSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";

const env = process.env;
const log = (entry) => env.FAKE_CODEX_LOG && appendFileSync(env.FAKE_CODEX_LOG, `${JSON.stringify(entry)}\n`);
const argv = process.argv.slice(2);
log({ pid: process.pid, argv });

if (argv.includes("--version")) {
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
const isTurn = (m) => m.method === "turn/start" || m.method === "thread/shellCommand" || m.method === "thread/compact/start";
/** The recording being played: its remaining lines, what it waits for and the ids to put in. */
let play;
let turns = 0;
let threads = 0;
/** Thread id → its turns. */
const history = new Map();
/** The folder of the last thread. */
let cwd;
const answerKeys = (r) => JSON.stringify([r?.decision, r?.action, r?.answers]);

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
  if (!answered?.turn && started) ids.push([started, turnId]);
  turns++;
  const input = params.input && [{ type: "userMessage", id: v7(), clientId: params.clientUserMessageId, content: params.input }];
  history.set(params.threadId, [...(history.get(params.threadId) ?? []), { id: turnId, status: "completed", error: null, items: input ?? [] }]);
  play = { lines, ids, request: request.id, id, turnId, threadId: params.threadId, waits: undefined };
  step();
}

const put = (msg) => {
  let text = JSON.stringify(msg);
  for (const [from, to] of play.ids) if (from && to) text = text.replaceAll(JSON.stringify(from), JSON.stringify(to));
  if (cwd) text = text.replaceAll("/work/proj", JSON.stringify(cwd).slice(1, -1));
  return JSON.parse(text);
};

function step() {
  while (play && !play.waits && play.lines.length) {
    const { from, msg } = play.lines.shift();
    if (from === "client") {
      // Stop sends `clean` without a `list` before it.
      if (msg.method && msg.id !== undefined && msg.method !== "thread/backgroundTerminals/list") play.waits = { method: msg.method, recorded: msg.id, params: msg.params };
      continue;
    }
    if (msg.method) {
      // The daemon's thread config suppresses this warning; the recordings were made without it.
      if (msg.method === "warning" && msg.params.message.startsWith("Under-development features")) continue;
      const out = put(msg);
      const { item, threadId } = out.params;
      // Its own prompt is stored at the start.
      if (msg.method === "item/completed" && !(item.type === "userMessage" && item.clientId === history.get(threadId)?.at(-1).items[0]?.clientId)) history.get(threadId)?.at(-1).items.push(item);
      send(out);
      if (msg.method === "turn/completed" && out.params.turn.id === play.turnId) play.ended = true;
      if (msg.id !== undefined) play.waits = { answer: msg.id };
    } else if (msg.id === play.request) send({ ...put(msg), id: play.id });
  }
}

/** True when the message was for the recording being played. */
function played({ id, method, params, result }) {
  if (!play) return false;
  if (!method) {
    if (play.waits?.answer !== id) return false;
    const want = play.lines.find((l) => l.from === "client" && !l.msg.method && l.msg.id === id)?.msg.result;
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
      setTimeout(step, 100);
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
    send({ id, result: answer ? put(answer.msg).result : {} });
    step();
    return true;
  }
  if (method === "turn/interrupt" && params.threadId === play.threadId) {
    const { threadId, turnId } = play;
    play = undefined;
    send({ id, result: {} });
    send({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "interrupted", items: [], error: null, durationMs: 1 } } });
    return true;
  }
  return false;
}
let ready = false;
createInterface({ input: process.stdin }).on("line", (line) => {
  const msg = JSON.parse(line);
  log({ pid: process.pid, msg });
  const { id, method, params } = msg;
  if (method && method === env.FAKE_CODEX_EXIT_ON) {
    process.stderr.write("fake codex: broken config\n", () => process.exit(1));
    return;
  }
  if (method && method === env.FAKE_CODEX_HANG_ON) return;
  if (ready && played(msg)) return;
  if (id === undefined || !method) return;
  if (method === "initialize") {
    ready = true;
    return send({ id, result: resultOf(method) });
  }
  if (!ready) return send({ id, error: { code: -32600, message: "Not initialized" } });
  if (method === "thread/start") {
    const result = resultOf(method);
    const threadId = v7();
    cwd = params.cwd;
    const answer = { id, result: { ...result, cwd: params.cwd, thread: { ...result.thread, id: threadId, sessionId: threadId, cwd: params.cwd } } };
    if (threads++ && env.FAKE_CODEX_START_MS) return void setTimeout(send, Number(env.FAKE_CODEX_START_MS), answer);
    return send(answer);
  }
  if (method === "thread/unsubscribe" || method === "turn/interrupt" || method === "thread/backgroundTerminals/clean") return send({ id, result: {} });
  // As the real one: the thread is unloaded, then deleted. Slow, and logged when done: a turn must wait for it.
  if (method === "thread/delete") {
    if (env.FAKE_CODEX_DELETE_ERROR) return send({ id, error: { code: -32600, message: env.FAKE_CODEX_DELETE_ERROR } });
    return void setTimeout(() => {
      log({ pid: process.pid, done: method });
      send({ method: "thread/status/changed", params: { threadId: params.threadId, status: { type: "notLoaded" } } });
      send({ id, result: {} });
      send({ method: "thread/deleted", params: { threadId: params.threadId } });
    }, Number(env.FAKE_CODEX_DELETE_MS ?? 200));
  }
  if (method === "thread/turns/list") {
    // Small pages: a reader must follow the cursor.
    const [all, at] = [history.get(params.threadId) ?? [], Number(params.cursor ?? 0)];
    return send({ id, result: { data: all.slice(at, at + 1), nextCursor: at + 1 < all.length ? String(at + 1) : null } });
  }
  if (method === "thread/revert") {
    if (env.FAKE_CODEX_REVERT_ERROR) return void setTimeout(send, 300, { id, error: { code: -32600, message: env.FAKE_CODEX_REVERT_ERROR } });
    const all = history.get(params.threadId) ?? [];
    const at = all.findIndex((t) => t.id === params.beforeTurnId);
    if (at < 0) return send({ id, error: { code: -32600, message: `turn not found: ${params.beforeTurnId}` } });
    history.set(params.threadId, all.slice(0, at));
    for (const type of ["notLoaded", "idle"]) send({ method: "thread/status/changed", params: { threadId: params.threadId, status: { type } } });
    send({ id, result: {} });
    return send({ method: "thread/reverted", params: { threadId: params.threadId } });
  }
  if (method === "turn/steer") return send({ id, error: { code: -32600, message: "no active turn to steer" } });
  if (method === "thread/backgroundTerminals/list") return send({ id, result: { data: [] } });
  if (method === "thread/resume" && env.FAKE_CODEX_RESUME_ERROR) return send({ id, error: { code: -32600, message: env.FAKE_CODEX_RESUME_ERROR } });
  if (method === "thread/resume") { cwd = params.cwd; return send({ id, result: { thread: { id: params.threadId } } }); }
  if (method === "config/read") return send({ id, result: { config: { model: "mock-model", model_reasoning_effort: env.FAKE_CODEX_EFFORT ?? "high" }, origins: {} } });
  if (method === "model/list") {
    const row = (model, efforts, extra) => ({ id: model, model, displayName: model, description: "No real model.", hidden: false, isDefault: false, supportedReasoningEfforts: efforts.map((reasoningEffort) => ({ reasoningEffort, description: reasoningEffort })), defaultReasoningEffort: "medium", inputModalities: ["text", "image"], ...extra });
    return send({ id, result: { data: [row("mock-model", ["low", "medium", "high", "ultra"], { isDefault: true }), row("mock-code", ["low"]), row("mock-hidden", [], { hidden: true })], nextCursor: null } });
  }
  if (isTurn(msg)) return start(method, id, params);
  send({ id, error: { code: -32600, message: `Unknown method ${method}` } });
});
process.stdin.on("end", () => process.exit(0));
