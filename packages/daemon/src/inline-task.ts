// The `inline` tool group of the claude-ui MCP server (docs/spec.md "Inline tasks (GH-734)"): the agent runs a mid-size task as one
// `inline_task` call on a small model with minimized context. The engine's `EngineSession.inlineTask` runs it; this group checks the input.
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { inlinePlaceholder } from "@claude-ui/protocol";
import { ASSISTANT_SERVER, DAEMON_SERVER, ToolError, type DaemonTool, type DaemonToolCtx, type DaemonToolGroup } from "./daemon-mcp.ts";
import { INLINE_BUILTINS, INLINE_DEFAULT_TOOLS, INLINE_MAX_PER_SESSION, INLINE_TIMEOUT_MS, type InlineBuiltin, type InlineResult, type InlineSpec, type InlineTaskOutput } from "./inline-types.ts";

export const INLINE_INSTRUCTIONS = `inline_task is a filter: raw input and output stay in the run, the part matching your criterion comes back. Reach for it before Agent (Explore, haiku, general-purpose) when you can name the criterion.

Prompt: goal, where to look, criterion, reply format. Over ~250 KB: tell the run to grep or script it.

Use cases and their criterion:
- Test, typecheck, lint, build: failing items with message and file:line.
- Long shell or CI output (git log, npm ls, gh): lines or fields you name.
- Playwright UI steps (grant mcp "playwright" or Bash): steps in the user's words, about 10 per call; pass/fail per step and screenshot paths. View the screenshots before declaring a pass.
- Big log, trace, HAR, changelog, .d.ts, bundle: entries matching your keyword.
- Many files (transcripts, LICENSE, locale, coverage): the count or list asked.
- Large diff or history (lockfile, blame, git log -p): matching changes or commits.
- Symbol, string or file search: file:line list.
- Edit whose exact content is in the prompt (rename, version, config key): files changed, typecheck result.
- Download or format conversion: path and size, or the data.

Keep for yourself or a subagent the tasks where choosing what matters is the work. Act directly when 1-2 tool calls suffice or the next step needs the raw output.

Set run_in_background for runs of minutes (tests, build, e2e) when you have other work: the result arrives as a notice, do not poll. inline_task_output reads progress, inline_task_stop stops it.`;

/** Codex sessions: a run has no background, and commands are its only way to read. */
export const INLINE_INSTRUCTIONS_CODEX = INLINE_INSTRUCTIONS.replace(/\n\nSet run_in_background[^]*$/, `

A run gets no instructions of the project and nothing of this conversation: put what it needs into the prompt. Read, Grep and Glob let it run commands in a read-only sandbox without network. Bash lets it run commands with the rights of this session, also ones that change files. Write or Edit let it change files. The call waits for the result; there is no run_in_background.`);

/** Bytes of `files` appended to the prompt. Assumption: the smallest default run context is 200k tokens; minus output, system and tools, and at 2-3 bytes per token for dense input (minified JSON, base64), 250,000 bytes stay inside it. A file that does not fit is not appended; the run reads it with Read or Grep. */
export const INLINE_FILES_BUDGET_BYTES = 250_000;
export const PROMPT_MAX = 20_000;
const REFUSED_SERVERS = [DAEMON_SERVER, "orchestration", ASSISTANT_SERVER];
const TITLE_CHARS = 60;

export type InlineTaskDeps = {
  /** Setting `inlineTask.enabled`. */
  enabled: () => boolean;
  /**
   * Runs the task in the session's engine; throws a ToolError when the engine cannot. `moved` (GH-1075, move to background): the engine calls it once
   * when it moved the run to the background (button, or the foreground time limit): the call then returns its placeholder and the run goes on.
   */
  run: (sessionId: string, spec: InlineSpec, signal: AbortSignal, toolUseId: string | undefined, input: Record<string, unknown>, moved: () => void) => Promise<InlineResult>;
  /**
   * Starts a background run (GH-1075, `run_in_background`): throws a ToolError at once when the engine cannot; the promise settles at the run's
   * end, after the engine delivered its result (card update, notice). The run has its own abort: the call's signal ends with the call.
   */
  start: (sessionId: string, spec: InlineSpec, toolUseId: string | undefined, input: Record<string, unknown>, taskId: string) => Promise<InlineResult>;
  /** `inline_task_output`: the progress or result of run `id` of this session; undefined when the session knows no such run (never another session's). */
  output: (sessionId: string, id: string) => InlineTaskOutput | undefined;
  /** `inline_task_stop`: stops run `id` of this session. `ended`: it had ended already (its status is returned). Undefined: unknown id. */
  stop: (sessionId: string, id: string) => { status: string; ended?: true } | undefined;
  /** The canonical form of a path (symlinks resolved); the path itself when it does not exist. */
  real?: (path: string) => string;
};

const within = (root: string, p: string) => {
  const r = relative(root, p);
  return r === "" || (!r.startsWith("..") && !isAbsolute(r));
};
const slash = (p: string) => p.replace(/\\/g, "/");
const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`);

const shape = {
  prompt: z.string().min(1).max(PROMPT_MAX).describe("The complete task: goal, where to look, and the format of the reply."),
  files: z.array(z.string().min(1)).max(20).optional().describe("Files of the project (relative or absolute) appended to the prompt; one that is too large for the prompt is left out, the run reads it with Read or Grep."),
  tools: z.array(z.enum(INLINE_BUILTINS)).max(INLINE_BUILTINS.length).optional().describe("Built-in tools the run may use. Default: Read, Grep, Glob."),
  mcp: z.array(z.string().min(1)).max(10).optional().describe("MCP servers of this session to grant: a server name (all its tools) or mcp__<server>__<tool> (one tool)."),
  model: z.string().min(1).max(100).optional().describe("Model of the run. Default: the Inline tasks setting."),
  maxTurns: z.number().int().min(1).max(30).optional().describe("Most model turns. Default: no limit."),
  run_in_background: z.boolean().optional().describe("Run without blocking; the result arrives later as a notice. Use for runs over ~2 minutes."),
};
type Args = { prompt: string; files?: string[]; tools?: InlineBuiltin[]; mcp?: string[]; model?: string; maxTurns?: number; run_in_background?: boolean };

/** Reads at most `max` bytes: a file that grew after its stat does not go over the budget. */
function readUpTo(path: string, max: number) {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(max);
    let got = 0;
    while (got < max) {
      const r = readSync(fd, buf, got, max - got, got);
      if (r === 0) break;
      got += r;
    }
    return buf.subarray(0, got);
  } finally {
    closeSync(fd);
  }
}

const withReadGrep = (tools: InlineBuiltin[], left: boolean): InlineBuiltin[] => (left ? [...tools, ...(["Read", "Grep"] as const).filter((t) => !tools.includes(t))] : tools);

/** The group of Claude and OpenCode sessions, or the one of Codex sessions: only the tool itself, without background runs. */
export function createInlineTask(deps: InlineTaskDeps, engine?: "codex"): DaemonToolGroup {
  const real = deps.real ?? ((p: string) => p);
  const running = new Map<string, number>();

  /** Appends files in input order while they fit the budget; the rest are named in a trailer and the run gets Read and Grep for them. */
  function readFiles(cwd: string, files: string[]) {
    const root = real(cwd);
    const found = files.map((f) => {
      const abs = real(resolve(cwd, f));
      if (!within(root, abs)) throw new ToolError(`${f} is outside the project folder.`);
      try {
        const st = statSync(abs);
        if (!st.isFile()) throw new ToolError(`${f} is not a file.`);
        return { abs, size: st.size };
      } catch (e) {
        if (e instanceof ToolError) throw e;
        throw new ToolError(`${f} cannot be read: ${(e as NodeJS.ErrnoException).code === "ENOENT" ? "no such file" : (e as Error).message}`);
      }
    });
    let used = 0;
    let left = false;
    const parts = found.map(({ abs, size: n }, i) => {
      const path = slash(relative(root, abs));
      if (used + n > INLINE_FILES_BUDGET_BYTES) {
        left = true;
        return `<file path="${path}" size="${size(n)}" not-included>Too large to include: read it with Grep or Read.</file>`;
      }
      const buf = readUpTo(abs, n);
      if (buf.includes(0)) throw new ToolError(`${files[i]} is a binary file.`);
      used += n;
      return `<file path="${path}">\n${buf.toString("utf8")}\n</file>`;
    });
    return { parts, left };
  }

  function checkMcp(mcp: string[]) {
    for (const g of mcp) {
      const one = g.startsWith("mcp__") ? g.slice(5).split("__") : undefined;
      if (one && (one.length < 2 || !one[0] || !one.slice(1).join("__"))) throw new ToolError(`${g} is not a server name or mcp__<server>__<tool>.`);
      const server = one ? one[0]! : g;
      if (REFUSED_SERVERS.includes(server)) throw new ToolError(`${server} cannot be granted to an inline task (no recursion).`);
    }
  }

  const inlineTask = {
    name: "inline_task",
    description:
      "Filter: run a task whose raw input or output is large and return only the part matching a criterion you state (errors, failing tests, keyword, pattern, field, file:line). Fits test and build runs, long shell or CI output, Playwright UI steps, big logs, files, diffs and history, symbol search, edits whose exact content you give. A small model does the steps; about 5k tokens to start against 25-30k for a subagent.",
    shape,
    alwaysLoad: true,
    permission: "allow",
    async run({ sessionId, cwd, signal, toolUseId }: DaemonToolCtx, a: Args) {
      if (engine === "codex" && a.run_in_background) throw new ToolError("A Codex session cannot run an inline task in the background. Call inline_task again without run_in_background: the call waits for the result.");
      const mcp = a.mcp ?? [];
      checkMcp(mcp);
      const { parts: files, left } = readFiles(cwd, a.files ?? []);
      if ((running.get(sessionId) ?? 0) >= INLINE_MAX_PER_SESSION) throw new ToolError(`At most ${INLINE_MAX_PER_SESSION} inline tasks run at once in a session: wait for one to finish.`);
      const spec: InlineSpec = {
        text: files.length ? `${a.prompt}\n\n${files.join("\n")}` : a.prompt,
        title: (a.prompt.split("\n")[0] ?? "").trim().slice(0, TITLE_CHARS),
        tools: withReadGrep(a.tools ?? [...INLINE_DEFAULT_TOOLS], left),
        mcp,
        model: a.model,
        ...(a.maxTurns !== undefined && { maxTurns: a.maxTurns }),
      };
      const free = () => {
        const n = (running.get(sessionId) ?? 1) - 1;
        if (n > 0) running.set(sessionId, n);
        else running.delete(sessionId);
      };
      if (a.run_in_background) {
        // Throws at once when the engine cannot: no slot taken. The slot frees at the run's end, not at this call's return.
        // Task id: Claude names the run by its call's tool_use id; OpenCode has none, the daemon makes one (the engine finds the call by it in the placeholder).
        const taskId = toolUseId ?? `inl_${randomBytes(6).toString("hex")}`;
        const done = deps.start(sessionId, spec, toolUseId, a as Record<string, unknown>, taskId);
        running.set(sessionId, (running.get(sessionId) ?? 0) + 1);
        void done.then(free, free);
        return inlinePlaceholder(taskId, spec.title);
      }
      running.set(sessionId, (running.get(sessionId) ?? 0) + 1);
      // The run has its own abort: after a move the call's signal ends with the call, and the run must go on.
      const own = new AbortController();
      const onCall = () => own.abort();
      if (signal?.aborted) own.abort();
      else signal?.addEventListener("abort", onCall, { once: true });
      let move!: () => void;
      const moved = new Promise<"moved">((r) => (move = () => r("moved")));
      const run = deps.run(sessionId, spec, own.signal, toolUseId, a as Record<string, unknown>, () => move());
      let keep = false;
      try {
        const first = await Promise.race([run, moved]);
        if (first !== "moved") return first;
        // Slot frees at the run's end, not at this call's return; the engine delivers the result (card update, notice).
        keep = true;
        signal?.removeEventListener("abort", onCall);
        void run.then(free, free);
        return inlinePlaceholder(toolUseId ?? `inl_${randomBytes(6).toString("hex")}`, spec.title);
      } finally {
        if (!keep) free();
      }
    },
  } satisfies DaemonTool<typeof shape>;

  const idShape = { id: z.string().min(1).max(200).describe("The task id from the placeholder result of the inline_task call (run_in_background).") };
  const unknown = (id: string) => new ToolError(`No inline task ${id} in this session.`);
  // Deferred (not alwaysLoad): the model needs them only after it started a background run.
  const inlineTaskOutput = {
    name: "inline_task_output",
    description: "Reads the progress of a background inline_task of this session (status, model, turns, tokens, last steps; the result once it ended). Does not wait: the result arrives as a notice, so do not poll.",
    shape: idShape,
    permission: "allow",
    async run({ sessionId }: DaemonToolCtx, a: { id: string }) {
      const out = deps.output(sessionId, a.id);
      if (!out) throw unknown(a.id);
      return out;
    },
  } satisfies DaemonTool<typeof idShape>;
  const inlineTaskStop = {
    name: "inline_task_stop",
    description: "Stops a running background inline_task of this session. A stopped notice is then added to the conversation without a new turn.",
    shape: idShape,
    permission: "allow",
    async run({ sessionId }: DaemonToolCtx, a: { id: string }) {
      const r = deps.stop(sessionId, a.id);
      if (!r) throw unknown(a.id);
      return r.ended ? { status: r.status, note: "The task had already ended." } : { status: r.status };
    },
  } satisfies DaemonTool<typeof idShape>;

  if (engine === "codex") {
    // The parameter stays: without it a call with it would wait, untold.
    const codexShape = { ...shape, model: shape.model.describe("Model of the run. Default: the Inline tasks setting, else the model of this session."), run_in_background: shape.run_in_background.describe("Not available in this session: true is refused.") };
    return { id: "inline-codex", engines: ["codex"], enabled: deps.enabled, instructions: INLINE_INSTRUCTIONS_CODEX, tools: [{ ...inlineTask, description: inlineTask.description.replace(/ A small model does the steps;.*$/, " It starts with a small context and returns only the result."), shape: codexShape }], timeoutMs: INLINE_TIMEOUT_MS + 60_000 };
  }
  return { id: "inline", enabled: deps.enabled, instructions: INLINE_INSTRUCTIONS, tools: [inlineTask, inlineTaskOutput, inlineTaskStop], timeoutMs: INLINE_TIMEOUT_MS + 60_000 };
}
