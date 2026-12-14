// A fake Claude Code CLI for the scenarios that need what the real CLI does only sometimes (the Next for you suggestion): the daemon's Claude
// sessions run it in place of the SDK's bundled CLI when CLAUDE_UI_E2E_CLAUDE_CLI names this file (claude-engine.ts). It speaks the SDK's stream-json
// protocol on stdin/stdout and makes no model call. Run by the SDK as `node <this file> ...` (a .mjs path).
// A prompt: echo (replay-user-messages), system init, then the turn waits until the file FAKE_CLAUDE_GATE/next exists. The scenario writes it: its
// text is the prompt suggestion the CLI sends after the turn (assistant reply "Done.", result). Every control request is answered: initialize with
// empty lists, get_context_usage with an error (the daemon logs it), the rest with success.
// A transcript (GH-1222, Discuss on a Side): with CLAUDE_CONFIG_DIR set (a test-owned folder; unset: nothing is written) every turn appends its user and assistant rows to <config dir>/projects/<project folder>/<session id>.jsonl, so the
// daemon's SDK-side fork (forkSession) and history reads work. `--resume <id> --fork-session` starts a new session id with the history of <id> copied.
// Without FAKE_CLAUDE_GATE a turn does not wait and sends no suggestion.
// WRITE-PROBE in a prompt: a Write call that asks canUseTool first. A repeated initialize (a daemon reattached through the CLI holder) lists the
// unanswered request in pending_permission_requests, as the real CLI does (>= 2.1.268).
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { createInterface } from "node:readline";

// The SDK's project folder name of a cwd (claude-catalogue.ts projectFolder): non-alphanumerics to "-", over 200 characters cut and hashed.
function projectFolder(cwd) {
  const name = cwd.replace(/[^a-zA-Z0-9]/g, "-");
  if (name.length <= 200) return name;
  let h = 0;
  for (let i = 0; i < cwd.length; i++) h = ((h << 5) - h + cwd.charCodeAt(i)) | 0;
  return `${name.slice(0, 200)}-${Math.abs(h).toString(36)}`;
}
const args = process.argv.slice(2);
// `--flag value` and `--flag=value` (the SDK passes --session-id=<id>).
const arg = (name) => {
  const eq = args.find((a) => a.startsWith(`${name}=`));
  return eq ? eq.slice(name.length + 1) : args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
};
const forking = args.includes("--fork-session") && arg("--resume") !== undefined;
const sessionId = arg("--session-id") ?? (forking ? randomUUID() : arg("--resume")) ?? randomUUID();
const configDir = process.env.CLAUDE_CONFIG_DIR; // test-owned; unset: nothing is written (never the real ~/.claude)
const transcriptDir = join(configDir ?? ".", "projects", projectFolder(process.cwd()));
const transcript = (id) => join(transcriptDir, `${id}.jsonl`);
let lastUuid = null; // the chain tail: the parentUuid of the next row
let mode = arg("--permission-mode") ?? "default";
const gate = process.env.FAKE_CLAUDE_GATE;
// Tool calls and their results go to the transcript too, as the real CLI writes them (a reattached daemon dedupes replayed lines against it).
// The prompt and the final reply are recorded in turn().
const isToolRow = (m) => !m.isReplay && Array.isArray(m.message?.content) && ((m.type === "assistant" && m.message.content.some((b) => b.type === "tool_use")) || (m.type === "user" && m.message.content.some((b) => b.type === "tool_result")));
const out = (m) => (isToolRow(m) && record({ type: m.type, uuid: m.uuid, message: m.message }), process.stdout.write(`${JSON.stringify(m)}\n`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let turns = 0;
let hookId; // hooks.PreToolUse[0].hookCallbackIds[0] of the initialize request (the daemon's one-shot approval hook, GH-711)
const waiting = new Map(); // request_id -> resolve of a control request this CLI sent to the SDK
const DENY = "Permission for this action was denied by the Claude Code auto mode classifier. Reason: [Git Destructive].";
const COMMAND = "git push --force origin main";
// Always allow (GH-756): flag allow rules (the --settings JSON at start, apply_flag_settings later). A retry whose Bash(<command>) is in the list runs without the hook.
let command = COMMAND;
let flagAllow = [];
try {
  flagAllow = JSON.parse(arg("--settings") ?? "{}").permissions?.allow ?? [];
} catch {}
const textOf = (user) => {
  const c = user.message?.content;
  return typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => b.text ?? "").join("\n") : "";
};

const persist = !!configDir && !args.includes("--no-session-persistence");
/** Appends a chain row to the transcript. */
function record(row) {
  if (!persist) return;
  const uuid = row.uuid ?? randomUUID();
  mkdirSync(transcriptDir, { recursive: true });
  appendFileSync(transcript(sessionId), `${JSON.stringify({ parentUuid: lastUuid, isSidechain: false, ...row, uuid, timestamp: new Date().toISOString(), sessionId, cwd: process.cwd(), version: "0.0.0-fake" })}\n`);
  lastUuid = uuid;
}
// --resume <id>: carry on the chain of the transcript; with --fork-session the history is copied to the new id first.
if (persist && arg("--resume") && existsSync(transcript(arg("--resume")))) {
  const rows = readFileSync(transcript(arg("--resume")), "utf8").split("\n").filter(Boolean);
  if (forking) writeFileSync(transcript(sessionId), rows.map((l) => JSON.stringify({ ...JSON.parse(l), sessionId })).join("\n") + "\n");
  for (const l of rows) lastUuid = JSON.parse(l).uuid ?? lastUuid;
}

/** Waits for the scenario's go: the gate file's text is the suggestion. */
async function released() {
  if (!gate) return "";
  const file = join(gate ?? ".", "next");
  for (;;) {
    if (gate && existsSync(file)) {
      const text = readFileSync(file, "utf8").trim();
      rmSync(file, { force: true });
      return text;
    }
    await sleep(50);
  }
}

async function turn(user) {
  const n = ++turns;
  const uuid = user.uuid ?? randomUUID();
  record({ type: "user", uuid, message: user.message });
  out({ ...user, session_id: sessionId, uuid, isReplay: true });
  out({ type: "system", subtype: "init", uuid: randomUUID(), session_id: sessionId, cwd: process.cwd(), model: "claude-haiku-4-5", permissionMode: mode, tools: [], mcp_servers: [], slash_commands: [], terminal_slash_commands: [], agents: [], skills: [], plugins: [], apiKeySource: "none", claude_code_version: "0.0.0-fake", output_style: "default" });
  const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const prompt = textOf(user);
  const retry = prompt.startsWith("Auto mode denied your");
  // DENY-PROBE-IGNORED: its command holds IGNORED-PROBE, the text the fake `list_permission_rules` leaves out (stands in for auto mode dropping a rule).
  if (prompt.includes("DENY-PROBE")) command = prompt.includes("DENY-PROBE-IGNORED") ? `${COMMAND} IGNORED-PROBE` : COMMAND;
  if (prompt.includes("DENY-PROBE") || retry) await bashCall(n, retry, usage);
  if (prompt.includes("WRITE-PROBE")) await writeCall(n, usage);
  const suggestion = await released();
  const reply = { id: `msg_fake_${n}`, type: "message", role: "assistant", model: "claude-haiku-4-5", content: [{ type: "text", text: "Done." }], stop_reason: "end_turn", stop_sequence: null, usage };
  record({ type: "assistant", message: reply });
  out({ type: "assistant", uuid: lastUuid ?? randomUUID(), session_id: sessionId, parent_tool_use_id: null, message: reply });
  out({ type: "result", subtype: "success", uuid: randomUUID(), session_id: sessionId, is_error: false, duration_ms: 5, duration_api_ms: 5, num_turns: 1, result: "Done.", stop_reason: "end_turn", total_cost_usd: 0, usage, modelUsage: {}, permission_denials: [] });
  if (suggestion) out({ type: "prompt_suggestion", suggestion, uuid: randomUUID(), session_id: sessionId });
}

const toolResult = (id, content, isError) => out({ type: "user", uuid: randomUUID(), session_id: sessionId, parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, ...(isError ? { is_error: true } : {}), content }] } });
const denied = (id) => {
  out({ type: "system", subtype: "permission_denied", uuid: randomUUID(), session_id: sessionId, tool_name: "Bash", tool_use_id: id, decision_reason_type: "classifier", decision_reason: "[Git Destructive]", message: "denied" });
  toolResult(id, DENY, true);
};

/** Allow and retry (GH-711): the first Bash call is denied by the auto mode classifier; the retry asks the SDK's PreToolUse hook first. */
async function bashCall(n, retry, usage) {
  const id = `dn-${n}`;
  const input = { command, description: retry ? "Retry the force push" : "Force push main" };
  out({ type: "assistant", uuid: randomUUID(), session_id: sessionId, parent_tool_use_id: null, message: { id: `msg_fake_tool_${n}`, type: "message", role: "assistant", model: "claude-haiku-4-5", content: [{ type: "tool_use", id, name: "Bash", input }], stop_reason: "tool_use", stop_sequence: null, usage } });
  let allowed = retry && flagAllow.includes(`Bash(${command})`);
  if (retry && hookId && !allowed) {
    const request_id = randomUUID();
    const answer = new Promise((resolve) => waiting.set(request_id, resolve));
    out({ type: "control_request", request_id, request: { subtype: "hook_callback", callback_id: hookId, tool_use_id: id, input: { hook_event_name: "PreToolUse", session_id: sessionId, transcript_path: "", cwd: process.cwd(), tool_name: "Bash", tool_input: input, tool_use_id: id } } });
    const r = await answer;
    allowed = r?.hookSpecificOutput?.permissionDecision === "allow";
  }
  if (allowed) toolResult(id, "ran", false);
  else denied(id);
}

/** Unanswered can_use_tool requests this CLI sent, by request id (the initialize answer lists them). */
const asking = new Map();

async function writeCall(n, usage) {
  const id = `wr-${n}`;
  const input = { file_path: join(process.cwd(), "probe.txt"), content: "probe" };
  out({ type: "assistant", uuid: randomUUID(), session_id: sessionId, parent_tool_use_id: null, message: { id: `msg_fake_write_${n}`, type: "message", role: "assistant", model: "claude-haiku-4-5", content: [{ type: "tool_use", id, name: "Write", input }], stop_reason: "tool_use", stop_sequence: null, usage } });
  const request_id = randomUUID();
  const request = { type: "control_request", request_id, request: { subtype: "can_use_tool", tool_name: "Write", input, tool_use_id: id, permission_suggestions: [] } };
  asking.set(request_id, request);
  const answer = new Promise((resolve) => waiting.set(request_id, resolve));
  out(request);
  const r = await answer;
  asking.delete(request_id);
  if (r?.behavior === "allow") toolResult(id, "File created successfully", false);
  else toolResult(id, r?.message ?? "denied", true);
}

function control(m) {
  const { subtype } = m.request;
  if (subtype === "set_permission_mode") mode = m.request.mode;
  const ok = (response) => out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  if (subtype === "apply_flag_settings" && m.request.settings?.permissions?.allow) flagAllow = m.request.settings.permissions.allow;
  if (subtype === "list_permission_rules") {
    // Only in auto mode, and the rules auto mode would ignore are left out.
    const rules = mode === "auto" ? flagAllow.filter((r) => !r.includes("IGNORED-PROBE")) : [];
    return ok({ state: { rules: rules.map((rule) => ({ behavior: "allow", source: "flagSettings", rule, editability: "readonly" })), workspaceDirectories: [], originalCwd: process.cwd(), managedOnly: false } });
  }
  if (subtype === "initialize") hookId = m.request.hooks?.PreToolUse?.[0]?.hookCallbackIds?.[0];
  // The pending lists sit next to `response` (the SDK's ControlResponse), not in it.
  if (subtype === "initialize") return out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { commands: [], agents: [], models: [], account: {}, output_style: "default", available_output_styles: ["default"] }, pending_permission_requests: [...asking.values()], pending_user_dialog_requests: [] } });
  if (subtype === "get_context_usage") return out({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error: "the fake CLI has no context usage" } });
  return ok({});
}

// Turns run one after another, like the CLI's own queue.
let queue = Promise.resolve();
createInterface({ input: process.stdin }).on("line", (line) => {
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    return;
  }
  if (m.type === "control_response") waiting.get(m.response?.request_id)?.(m.response?.response);
  else if (m.type === "control_request") control(m);
  else if (m.type === "user") queue = queue.then(() => turn(m));
}).on("close", () => process.exit(0));
