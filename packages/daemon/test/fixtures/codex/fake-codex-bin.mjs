// The fake `codex` binary of the daemon tests: `--version` and `app-server`, which answers with the results recorded in rec-plain.jsonl.
// Env: FAKE_CODEX_VERSION, FAKE_CODEX_LOG (appends {pid, argv} and each message), FAKE_CODEX_EXIT_ON=<method> (a stderr line, exit 1),
// FAKE_CODEX_HANG_ON=<method> (no answer), FAKE_CODEX_HOLD_PIPES (a child of the app-server keeps its pipes open for 2 s after it).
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
let ready = false;
createInterface({ input: process.stdin }).on("line", (line) => {
  const msg = JSON.parse(line);
  log({ pid: process.pid, msg });
  const { id, method, params } = msg;
  if (method === env.FAKE_CODEX_EXIT_ON) {
    process.stderr.write("fake codex: broken config\n", () => process.exit(1));
    return;
  }
  if (method === env.FAKE_CODEX_HANG_ON || id === undefined || !method) return;
  if (method === "initialize") {
    ready = true;
    return send({ id, result: resultOf(method) });
  }
  if (!ready) return send({ id, error: { code: -32600, message: "Not initialized" } });
  if (method === "thread/start") {
    const result = resultOf(method);
    const threadId = v7();
    return send({ id, result: { ...result, cwd: params.cwd, thread: { ...result.thread, id: threadId, sessionId: threadId, cwd: params.cwd } } });
  }
  if (method === "thread/delete") return send({ id, result: {} });
  send({ id, error: { code: -32600, message: `Unknown method ${method}` } });
});
process.stdin.on("end", () => process.exit(0));
