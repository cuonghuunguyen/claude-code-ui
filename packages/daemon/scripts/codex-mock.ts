// A mock model for the real `codex app-server`: no login, no account, no network. Codex runs with a throwaway CODEX_HOME whose config names a custom model provider
// (`requires_openai_auth` unset, so Codex sends no credentials); its base URL is the Responses API server below. Protocol, threads, approvals, sandbox and files are real; only the model is fake.
// Used by record-codex.ts. Standalone (UI checks by hand): npm run codex-mock -w @claude-ui/daemon -- --home <dir> [--port 8899] writes <dir>/config.toml and serves until it is stopped.
//
// The model does what the prompt says. A directive is a line `mock: <verb> <argument>`:
//   mock: think <text>     a reasoning summary
//   mock: say <text>       answer text (`\n` in the text of say and slow is a line break)
//   mock: slow <text>      answer text, word by word with a pause (for interrupt)
//   mock: shell <command>  a shell call in the sandbox
//   mock: shell! <command> a shell call that asks to run outside the sandbox
//   mock: write <file> <text>  a new file through apply_patch
//   mock: tool <name> <json>   any other function tool; `ns/name` for a tool of a namespace
//   mock: fail <code> <text>   the response fails with this error code
//   mock: js <source>      a call of the code mode tool `exec` (model `mock-code` only)
// One response holds the directives up to and with the next tool call; the tool's output starts the next response. A prompt without a directive is answered with one sentence.
// The server keeps no state: the position is the number of tool outputs after the prompt, so threads, subagents and forks do not disturb each other.
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

type Json = Record<string, any>;
type Step = { verb: string; arg: string };

/** A subagent of multi-agent v2 gets its task as an `agent_message` with an `encrypted_content` part; from the mock model it is the plain text the parent sent. */
const textOf = (item: Json): string => (typeof item.content === "string" ? item.content : (item.content ?? []).map((c: Json) => c.text ?? c.encrypted_content ?? "").join("\n"));
const TEXT_VERBS = new Set(["say", "slow"]);
const stepsOf = (text: string): Step[] => [...text.matchAll(/^\s*mock: (\S+) ?(.*)$/gm)].map((m) => ({ verb: m[1]!, arg: TEXT_VERBS.has(m[1]!) ? m[2]!.replaceAll("\\n", "\n") : m[2]! }));
const TOOL_VERBS = new Set(["shell", "shell!", "write", "tool", "js"]);

/** The verdict of Codex's own approval reviewer (`approvalsReviewer: "auto_review"`, a second request with an output schema): deny a command that names `mock-deny`, allow the rest. */
function review(request: Json): Step[] | undefined {
  if (!request.text?.format?.schema?.properties?.outcome) return undefined;
  const deny = textOf(request.input.at(-1)).includes("mock-deny");
  return [{ verb: "say", arg: JSON.stringify({ outcome: deny ? "deny" : "allow", risk_level: deny ? "high" : "low", user_authorization: "low", rationale: "The mock reviewer decided." }) }];
}

/** The steps of the next response: those after as many tool calls as the prompt already has outputs. */
export function nextSteps(input: Json[]): Step[] {
  const goal = goalSteps(input);
  if (goal) return goal;
  const at = input.map((i) => (i.role === "user" || i.type === "agent_message") && stepsOf(textOf(i)).length > 0).lastIndexOf(true);
  if (at < 0) return [{ verb: "say", arg: "The mock model has no directive." }];
  // A turn that is over (its answer is in the history) followed by a prompt without a directive.
  const later = input.slice(at + 1);
  const newUser = later.filter((i) => i.role === "user" && !/^\s*</.test(textOf(i))).map(textOf);
  if (newUser.length && later.some((i) => i.role === "assistant" && i.phase === "final_answer")) return [{ verb: "say", arg: `The mock model read: ${newUser.at(-1)}` }];
  const steps = stepsOf(textOf(input[at]!));
  let skip = later.filter((i) => /_call_output$/.test(i.type ?? "")).length;
  let from = 0;
  while (skip > 0 && from < steps.length) if (TOOL_VERBS.has(steps[from++]!.verb)) skip--;
  const end = steps.findIndex((s, i) => i >= from && TOOL_VERBS.has(s.verb));
  const out = steps.slice(from, end < 0 ? undefined : end + 1);
  // A steering message came in while the turn ran: the answer names it.
  if (end < 0 && newUser.length) out.push({ verb: "say", arg: `Steered: ${newUser.join(" ")}` });
  return out.length ? out : [{ verb: "say", arg: "Done." }];
}

/**
 * A turn that Codex starts for a goal: its user message has `source="goal"` (no directive of its own), and the objective is the output of its
 * `goal_objective` call. Each goal turn runs the directives of the objective; `mock: tool goals/update_goal {"status":"complete"}` ends the goal.
 */
function goalSteps(input: Json[]): Step[] | undefined {
  const at = input.map((i) => i.role === "user" && /<codex_internal_context source="(user_)?goal">/.test(textOf(i))).lastIndexOf(true);
  if (at < 0 || input.slice(at + 1).some((i) => i.role === "user" && stepsOf(textOf(i)).length > 0)) return undefined;
  const objective = input.filter((i) => i.type === "function_call_output" && i.name === "goal_objective").at(-1);
  return stepsAfter(stepsOf(String(objective?.output ?? "")), input.slice(at + 1).filter((i) => /_call_output$/.test(i.type ?? "") && i.name !== "goal_objective").length);
}

/** The directives of the response that follows `skip` tool outputs. */
function stepsAfter(steps: Step[], skip: number): Step[] {
  let from = 0;
  while (skip > 0 && from < steps.length) if (TOOL_VERBS.has(steps[from++]!.verb)) skip--;
  const end = steps.findIndex((s, i) => i >= from && TOOL_VERBS.has(s.verb));
  const out = steps.slice(from, end < 0 ? undefined : end + 1);
  return out.length ? out : [{ verb: "say", arg: "Done." }];
}

let serial = 0;
const id = (prefix: string) => `${prefix}_mock${String(++serial).padStart(4, "0")}`;

function toolCall({ verb, arg }: Step): Json {
  const call = { id: id("fc"), call_id: id("call") };
  if (verb === "write") {
    const [, file, text] = /^(\S+) ?(.*)$/.exec(arg)!;
    return { type: "custom_tool_call", ...call, name: "apply_patch", input: `*** Begin Patch\n*** Add File: ${file}\n+${text}\n*** End Patch\n` };
  }
  if (verb === "js") return { type: "custom_tool_call", ...call, name: "exec", input: arg };
  if (verb === "tool") {
    const [, name, args] = /^(\S+) ?(.*)$/.exec(arg)!;
    const [ns, tool] = name!.includes("/") ? name!.split("/") : [undefined, name];
    return { type: "function_call", ...call, ...(ns && { namespace: ns }), name: tool, arguments: args || "{}" };
  }
  return { type: "function_call", ...call, name: "exec_command", arguments: JSON.stringify({ cmd: arg, ...(verb === "shell!" && { sandbox_permissions: "require_escalated", justification: "The mock model asks to run this outside the sandbox." }) }) };
}

const usage = { input_tokens: 1200, input_tokens_details: { cached_tokens: 200 }, output_tokens: 40, output_tokens_details: { reasoning_tokens: 10 }, total_tokens: 1240 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function respond(res: ServerResponse, steps: Step[]): Promise<void> {
  const send = (type: string, data: Json) => void res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  const response = { id: id("resp") };
  res.writeHead(200, { "content-type": "text/event-stream" });
  send("response.created", { response });
  const last = !steps.some((s) => TOOL_VERBS.has(s.verb));
  for (const s of steps) {
    if (res.destroyed) return;
    if (s.verb === "fail") return (send("response.failed", { response: { ...response, status: "failed", error: { code: s.arg.split(" ")[0], message: s.arg.split(" ").slice(1).join(" ") } } }), void res.end());
    if (s.verb === "think") {
      const item = { type: "reasoning", id: id("rs"), summary: [] as Json[] };
      send("response.output_item.added", { item });
      send("response.reasoning_summary_part.added", { item_id: item.id, summary_index: 0 });
      for (const delta of s.arg.split(/(?<= )/)) send("response.reasoning_summary_text.delta", { item_id: item.id, summary_index: 0, delta });
      send("response.output_item.done", { item: { ...item, summary: [{ type: "summary_text", text: s.arg }] } });
    } else if (s.verb === "say" || s.verb === "slow") {
      const item = { type: "message", role: "assistant", id: id("msg"), phase: last ? "final_answer" : "commentary", content: [] as Json[] };
      send("response.output_item.added", { item });
      for (const delta of s.arg.split(/(?<= )/)) {
        if (res.destroyed) return;
        send("response.output_text.delta", { item_id: item.id, delta });
        if (s.verb === "slow") await sleep(400);
      }
      send("response.output_item.done", { item: { ...item, content: [{ type: "output_text", text: s.arg }] } });
    } else send("response.output_item.done", { item: toolCall(s) });
  }
  send("response.completed", { response: { ...response, usage } });
  res.end();
}

/** The Responses API of the mock model. `log`: a file that gets every request body (for a look at what Codex sends; keep it out of git). */
export async function startMockModel({ port = 0, log }: { port?: number; log?: string } = {}): Promise<{ url: string; close: () => Promise<void> }> {
  serial = 0; // so a recording does not depend on the ones before it
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.method !== "POST" || !req.url?.startsWith("/v1/responses")) return void res.writeHead(404).end();
    try {
      const request = JSON.parse(body) as Json;
      if (log) appendFileSync(log, `${JSON.stringify(request)}\n`);
      if (req.url.startsWith("/v1/responses/compact")) return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ output: [] }));
      await respond(res, review(request) ?? nextSteps(request.input ?? []));
    } catch (e) {
      if (!res.headersSent) res.writeHead(500);
      res.end(String(e));
    }
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    close: () => new Promise((r) => (server.closeAllConnections(), server.close(() => r()))),
  };
}

const EFFORTS = ["low", "medium", "high"].map((effort) => ({ effort, description: effort }));
/** A model of the catalogue: the fields Codex requires, and the tools its own models have. */
const model = (slug: string, priority: number, extra: Json = {}): Json => ({
  slug, display_name: slug, description: "No real model.", base_instructions: "You are a mock model.", default_reasoning_level: "medium", supported_reasoning_levels: EFFORTS,
  shell_type: "unified_exec", apply_patch_tool_type: "freeform", visibility: "list", supported_in_api: true, priority, support_verbosity: false,
  truncation_policy: { mode: "tokens", limit: 10000 }, experimental_supported_tools: [], context_window: 272000, ...extra,
});

/** Writes the config and the model catalogue of a throwaway CODEX_HOME. `extra`: TOML appended after the tables. Nothing in it is a credential. */
export function writeCodexHome(home: string, url: string, extra = ""): void {
  mkdirSync(home, { recursive: true });
  const catalogue = join(realpathSync(home), "mock-models.json");
  // `mock-model` gets the tools directly (as gpt-5.5); `mock-code` calls them from JavaScript with multi-agent v2, as every newer bundled model of Codex 0.179.0 does.
  writeFileSync(catalogue, JSON.stringify({ models: [model("mock-model", 1), model("mock-code", 2, { tool_mode: "code_mode_only", multi_agent_version: "v2" })] }));
  writeFileSync(
    join(home, "config.toml"),
    `model = "mock-model"
model_provider = "mock"
model_catalog_json = ${JSON.stringify(catalogue)}
check_for_update_on_startup = false
web_search = "disabled"

[analytics]
enabled = false

[features]
apps = false
plugins = false
default_mode_request_user_input = true

[model_providers.mock]
name = "Mock model"
base_url = ${JSON.stringify(url)}
wire_api = "responses"
request_max_retries = 0
stream_max_retries = 0
supports_websockets = false
${extra}`,
  );
}

export type Rpc = { id?: number | string; method?: string; params?: any; result?: any; error?: { code: number; message: string } };
/**
 * The real app-server over stdio (one JSON-RPC message per line, without the `jsonrpc` field). `home` holds the CODEX_HOME, HOME and TMPDIR of the process: nothing of the user's
 * environment or `~/.codex` reaches it. `on` sees every message of both directions.
 */
export function startAppServer({ bin, home, cwd, on }: { bin: string; home: string; cwd: string; on: (from: "client" | "server", msg: Rpc) => void }) {
  for (const d of ["codex", "user", "tmp"]) mkdirSync(join(home, d), { recursive: true });
  const child = spawn(bin, ["app-server"], {
    cwd,
    env: { PATH: process.env.PATH, HOME: join(home, "user"), CODEX_HOME: join(home, "codex"), TMPDIR: join(home, "tmp"), LANG: "en_US.UTF-8" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  let next = 0;
  const pending = new Map<number | string, { ok: (v: any) => void; fail: (e: Error) => void }>();
  const exited = new Promise<void>((r) => child.once("close", () => (pending.forEach((p) => p.fail(new Error(`codex app-server ended: ${stderr.slice(-2000)}`))), pending.clear(), r())));
  const write = (msg: Rpc) => (on("client", msg), void child.stdin.write(`${JSON.stringify(msg)}\n`));
  createInterface({ input: child.stdout }).on("line", (line) => {
    const msg = JSON.parse(line) as Rpc;
    on("server", msg);
    if (msg.method || msg.id === undefined) return;
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) p?.fail(new Error(`${msg.error.code}: ${msg.error.message}`));
    else p?.ok(msg.result);
  });
  return {
    request: (method: string, params: Json = {}): Promise<any> =>
      new Promise((ok, fail) => {
        const rpc = ++next;
        pending.set(rpc, { ok, fail });
        write({ id: rpc, method, params });
      }),
    notify: (method: string) => write({ method }),
    reply: (rpc: number | string, result: Json) => write({ id: rpc, result }),
    stderr: () => stderr,
    /** Closing stdin ends the server; a server that stays is killed by its handle. */
    stop: async () => {
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 5000);
      await exited;
      clearTimeout(timer);
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (n: string) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined);
  const home = arg("--home");
  if (!home) (console.error("usage: codex-mock --home <dir for the throwaway CODEX_HOME> [--port 8899]"), process.exit(2));
  const mock = await startMockModel({ port: Number(arg("--port") ?? 8899) });
  writeCodexHome(resolve(home!), mock.url);
  console.log(`mock model at ${mock.url}\nCODEX_HOME=${resolve(home!)}`);
}
