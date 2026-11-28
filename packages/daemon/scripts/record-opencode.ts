// Records the event stream of a real OpenCode server running one scenario, into <out>/<scenario>.events.jsonl (cut it with scripts/cut-turn.ts).
// Usage: npm run record-opencode -w @claude-ui/daemon -- --v1|--v2 --bin <opencode binary> --scenario plain|permission|question|interrupt|subagent|subagent-bg|inline|steer --out <dir>
//          [--model deepseek/deepseek-flash] [--auth <auth.json>]
// The server is started by the daemon's own code (opencode-server.ts), in a scratch folder with its own XDG dirs. The OpenCode login is not copied: <out>/data/opencode/auth.json
// is a symlink to the original (--auth, default ~/.local/share/opencode/auth.json). Sessions are created and answered the way the engines do (rules of the "default" mode).
// Log lines: {t, kind: "event", directory, type, properties} for every payload of the stream, {t, kind: "action", action, ...} for what the recorder did.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createOpenCodeEngine } from "../src/opencode-engine.ts";
import { createOpenCode2Engine } from "../src/opencode2-engine.ts";
import { createOpenCodeServer } from "../src/opencode-server.ts";
import { STEER_PROMPT, STEER_TEXT } from "../test/conformance/steer.ts";

export type Entry = { t: number; kind: "event"; directory?: string; type: string; properties: Record<string, any> } | { t: number; kind: "action"; action: string; [k: string]: unknown };

const SCENARIOS = {
  plain: { prompt: "Reply with one short sentence about rivers. Do not use tools." },
  permission: { prompt: "Run the shell command `touch conformance.txt` with the bash tool, then confirm in one short sentence. Use no other tool." },
  question: { prompt: "Use the question tool to ask me whether I prefer red or blue (those two options). After my answer reply with one short sentence. Use no other tool." },
  interrupt: { prompt: "Write a 600 word essay about rivers. Do not use tools." },
  // A subagent that reads a file of the scratch folder (a read in the folder asks for no permission). OpenCode 1 names the tool `task`, OpenCode 2 `subagent`.
  subagent: { prompt: "Start one subagent (the task or subagent tool, agent general) that reads the file notes.txt with its read tool and reports the first line. After it reported, reply with one short sentence. Use no other tool." },
  // A background subagent: OpenCode 1 `task` with its `background` option (the call returns at once, the parent reports when the child ended); OpenCode 2's `subagent` is background-only (as `subagent`).
  "subagent-bg": { prompt: "Start one subagent in the background (the task tool with background true, or the subagent tool, agent general) that reads the file notes.txt with its read tool and reports the first line. When it reported back, reply with one short sentence. Use no other tool." },
  // What an inline task run does: a plain session turn with one read tool call (the engine's inline run creates such a session). Cut like any turn.
  inline: { prompt: "Use the read tool to read the file notes.txt, then reply with the first line of it in one short sentence. Use no other tool." },
  // Steering: the Bash call asks; the recorder sends a second prompt while the turn waits for the answer, then allows once.
  steer: { prompt: STEER_PROMPT },
} as const;
type Name = keyof typeof SCENARIOS;

const argv = process.argv.slice(2);
const arg = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const major = argv.includes("--v2") ? 2 : argv.includes("--v1") ? 1 : undefined;
const bin = arg("--bin");
const scenarioName = arg("--scenario") as Name | undefined;
const outDir = arg("--out");
const modelArg = arg("--model") ?? "deepseek/deepseek-flash";
const auth = resolve(arg("--auth") ?? join(homedir(), ".local/share/opencode/auth.json"));
if (!major || !bin || !scenarioName || !SCENARIOS[scenarioName] || !outDir) (console.error("usage: record-opencode --v1|--v2 --bin <opencode> --scenario plain|permission|question|interrupt|subagent|subagent-bg|inline|steer --out <dir> [--model p/m] [--auth file]"), process.exit(2));
// ADR 0002 and the owner's rule: the paid DeepSeek model, never a free one.
if (modelArg !== "deepseek/deepseek-flash") (console.error(`refusing the model ${modelArg}: recordings use deepseek/deepseek-flash (DeepSeek V4.1 Flash)`), process.exit(2));
if (!existsSync(auth)) (console.error(`no OpenCode login at ${auth}`), process.exit(2));
const [providerID, ...rest] = modelArg.split("/");
const modelID = rest.join("/");
const scenario = SCENARIOS[scenarioName];

const out = resolve(outDir);
mkdirSync(join(out, "data/opencode"), { recursive: true });
for (const d of ["config", "cache", "state"]) mkdirSync(join(out, d), { recursive: true });
rmSync(join(out, "data/opencode/auth.json"), { force: true });
symlinkSync(auth, join(out, "data/opencode/auth.json"));
const cwd = realpathSync(mkdtempSync(join(tmpdir(), "record-opencode-")));
// The subagent and inline scenarios read this file.
writeFileSync(join(cwd, "notes.txt"), "first line of the notes\nsecond line\n");
const file = join(out, `${scenarioName}.events.jsonl`);
writeFileSync(file, "");
const t0 = Date.now();
const entries: Entry[] = [];
const log = (e: { kind: "event"; directory?: string; type: string; properties: Record<string, any> } | { kind: "action"; action: string; [k: string]: unknown }) => {
  const entry = { t: Date.now() - t0, ...e } as Entry;
  entries.push(entry);
  appendFileSync(file, `${JSON.stringify(entry)}\n`);
};
const action = (name: string, extra: Record<string, unknown> = {}) => log({ kind: "action", action: name, ...extra });
action("start", { cwd, version: major, model: modelArg });

const env: NodeJS.ProcessEnv = {
  XDG_DATA_HOME: join(out, "data"),
  XDG_CONFIG_HOME: join(out, "config"),
  XDG_CACHE_HOME: join(out, "cache"),
  XDG_STATE_HOME: join(out, "state"),
  // Nothing of the user's config (plugins, MCP servers) may shape a recording.
  OPENCODE_CONFIG: join(out, "config/opencode.json"),
  OPENCODE_DISABLE_AUTOUPDATE: "1",
};
writeFileSync(env.OPENCODE_CONFIG!, JSON.stringify({ $schema: "https://opencode.ai/config.json", model: modelArg, autoupdate: false }));
// Nothing of the shell may shape a recording: no API keys, no OPENCODE_* settings of the user (the recorder sets its own below).
for (const v of Object.keys(process.env)) if (v === "ANTHROPIC_API_KEY" || v === "ANTHROPIC_AUTH_TOKEN" || (v.startsWith("OPENCODE_") && !(v in env))) delete process.env[v];

const server = createOpenCodeServer({ path: () => resolve(bin!), env: () => env });
const wait = async (what: string, done: () => boolean, ms = 180_000) => {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) throw new Error(`${what} did not happen in ${ms / 1000} s`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
const seen = (type: string, from = 0) => entries.slice(from).find((e) => e.kind === "event" && e.type === type) as Extract<Entry, { kind: "event" }> | undefined;

server.events(
  {
    event: (directory, p) => (p.type.startsWith("server.") || p.type === "sync" ? undefined : log({ kind: "event", directory, type: p.type, properties: p.properties })),
    resync: () => action("resync"),
  },
  major as 1 | 2,
);

try {
  let id: string;
  let v1: ReturnType<typeof createOpenCodeEngine> | undefined;
  if (major === 2) {
    const engine = createOpenCode2Engine(server);
    const created = await engine.createRules("default", cwd);
    const row = await (await server.client()).session.create({ location: { directory: cwd }, permissions: created.rules, ...(created.agent && { agent: created.agent }) });
    id = row.id;
  } else {
    v1 = createOpenCodeEngine(server);
    const permission = await v1.block("default", cwd);
    id = (await server.request<{ id: string }>("/session", { method: "POST", directory: cwd, timeoutMs: 0, body: { permission } })).id;
  }
  // Let the stream connect before the prompt.
  await new Promise((r) => setTimeout(r, 1500));
  action("prompt", { sessionID: id, text: scenario.prompt, model: modelArg });
  const from = entries.length;
  const messageID = `msg_${Date.now().toString(16).padStart(12, "0")}rec000000000000`.slice(0, 30);
  if (major === 2) {
    await (await server.client()).session.prompt({ sessionID: id, id: messageID, text: scenario.prompt });
  } else {
    await server.request(`/session/${id}/prompt_async`, {
      method: "POST",
      directory: cwd,
      timeoutMs: 0,
      body: { messageID, parts: [{ id: `prt_${messageID.slice(4)}`, type: "text", text: scenario.prompt }], agent: "build", model: { providerID, modelID } },
    });
  }
  // The end of the prompted session's turn (a subagent's own session ends earlier, and its parent can start a second turn when it reports).
  const mine = (e: Extract<Entry, { kind: "event" }>) => (e.properties.sessionID ?? e.properties.info?.sessionID ?? e.properties.part?.sessionID) === id;
  const ended = () => (major === 2 ? entries.slice(from).some((e) => e.kind === "event" && mine(e) && /^session\.execution\.(succeeded|interrupted|failed)$/.test(e.type)) : entries.slice(from).some((e) => e.kind === "event" && mine(e) && (e.type === "session.idle" || (e.type === "session.status" && e.properties.status?.type === "idle"))));

  if (scenarioName === "permission" || scenarioName === "steer") {
    await wait("a permission request", () => ended() || !!seen("permission.asked", from));
    const ask = seen("permission.asked", from);
    if (!ask) throw new Error("the turn ended without a permission request: the model did not call a tool that asks");
    const requestID = (ask.properties.id ?? ask.properties.requestID) as string;
    if (scenarioName === "steer") {
      const steerID = `msg_${(Date.now() + 1).toString(16).padStart(12, "0")}rec000000000000`.slice(0, 30);
      action("steer", { messageID: steerID, text: STEER_TEXT });
      if (major === 2) await (await server.client()).session.prompt({ sessionID: id, id: steerID, text: STEER_TEXT });
      else await server.request(`/session/${id}/prompt_async`, { method: "POST", directory: cwd, timeoutMs: 0, body: { messageID: steerID, parts: [{ id: `prt_${steerID.slice(4)}`, type: "text", text: STEER_TEXT }], agent: "build", model: { providerID, modelID } } });
    }
    action("permission.reply", { requestID, reply: "once" });
    if (major === 2) await (await server.client()).permission.reply({ sessionID: id, requestID, decision: "once" });
    else await server.request(`/permission/${requestID}/reply`, { method: "POST", directory: cwd, body: { reply: "once" } });
  } else if (scenarioName === "question") {
    const asked = () => seen(major === 2 ? "form.created" : "question.asked", from);
    await wait("a question", () => ended() || !!asked());
    const ask = asked();
    if (!ask) throw new Error("the turn ended without a question: the model did not call the question tool");
    if (major === 2) {
      const form = ask.properties.form as { id: string; sessionID: string; fields: { key: string; type: string; options?: { value: unknown }[] }[] };
      const answer = Object.fromEntries(form.fields.map((f) => [f.key, f.type === "multiselect" ? [f.options![0]!.value] : f.options![0]!.value]));
      action("form.reply", { formID: form.id, answer });
      await (await server.client()).session.form.reply({ sessionID: id, formID: form.id, answer: answer as never });
    } else {
      const requestID = ask.properties.id as string;
      const questions = ask.properties.questions as { options: { label: string }[] }[];
      const answers = questions.map((q) => [q.options[0]!.label]);
      action("question.reply", { requestID, answers });
      await server.request(`/question/${requestID}/reply`, { method: "POST", directory: cwd, body: { answers } });
    }
  } else if (scenarioName === "interrupt") {
    // Stop after the first streamed words of the answer.
    // Text of the answer only: not the reasoning, not the echo of the user's own message (OpenCode 1 streams all of them as `message.part.delta`).
    const textParts = () => new Set(entries.slice(from).flatMap((e) => (e.kind === "event" && e.type === "message.part.updated" && e.properties.part?.type === "text" && e.properties.part.messageID !== messageID ? [e.properties.part.id as string] : [])));
    const delta = () => {
      const parts = textParts();
      return entries.slice(from).filter((e) => e.kind === "event" && (e.type === "session.text.delta" || (e.type === "message.part.delta" && parts.has(e.properties.partID)))).length;
    };
    await wait("streamed text", () => ended() || delta() >= 3);
    if (ended()) throw new Error("the turn ended before the interrupt");
    action("interrupt");
    if (major === 2) await (await server.client()).session.interrupt({ sessionID: id });
    else await server.request(`/session/${id}/abort`, { method: "POST", directory: cwd, timeoutMs: 0 });
  }
  await wait("the turn to end", ended);
  // A subagent goes on after the parent's turn ended (OpenCode 2 reports back with a second turn): wait until the stream is quiet.
  if (scenarioName === "subagent" || scenarioName === "subagent-bg") {
    let last = entries.length;
    let quietSince = Date.now();
    await wait("a quiet stream", () => (entries.length !== last ? ((last = entries.length), (quietSince = Date.now()), false) : Date.now() - quietSince > 8000), 300_000);
  }
  // A few late events (session.idle after the status, the last message update).
  await new Promise((r) => setTimeout(r, 1500));
  console.error(`recorded ${entries.length} lines into ${file}`);
} finally {
  await server.close?.();
  rmSync(cwd, { recursive: true, force: true });
}
