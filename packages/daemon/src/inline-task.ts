// The `inline` tool group of the claude-ui MCP server (docs/spec.md "Inline tasks (GH-734)"): the agent runs a mid-size task as one
// `inline_task` call on a small model with minimized context. The engine's `EngineSession.inlineTask` runs it; this group checks the input.
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { inlinePlaceholder } from "@claude-ui/protocol";
import { DAEMON_SERVER, ToolError, type DaemonTool, type DaemonToolCtx, type DaemonToolGroup } from "./daemon-mcp.ts";
import { INLINE_BUILTINS, INLINE_DEFAULT_TOOLS, INLINE_MAX_PER_SESSION, INLINE_TIMEOUT_MS, type InlineBuiltin, type InlineResult, type InlineSpec } from "./inline-types.ts";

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

Set run_in_background when the run takes minutes (full test suite, build, e2e) and you have other work; its result arrives as a notice; end your turn or go on, do not poll.`;

/** Bytes of `files` appended to the prompt. Assumption: the smallest default run context is 200k tokens; minus output, system and tools, and at 2-3 bytes per token for dense input (minified JSON, base64), 250,000 bytes stay inside it. A file that does not fit is not appended; the run reads it with Read or Grep. */
export const INLINE_FILES_BUDGET_BYTES = 250_000;
export const PROMPT_MAX = 20_000;
const REFUSED_SERVERS = [DAEMON_SERVER, "orchestration"];
const TITLE_CHARS = 60;

export type InlineTaskDeps = {
  /** Setting `inlineTask.enabled`. */
  enabled: () => boolean;
  /** Setting `inlineTask`: the default `maxTurns` (read at each call). */
  settings: () => { maxTurns: number };
  /** Runs the task in the session's engine; throws a ToolError when the engine cannot. */
  run: (sessionId: string, spec: InlineSpec, signal: AbortSignal, toolUseId: string | undefined, input: Record<string, unknown>) => Promise<InlineResult>;
  /**
   * Starts a background run (GH-1075, `run_in_background`): throws a ToolError at once when the engine cannot; the promise settles at the run's
   * end, after the engine delivered its result (card update, notice). The run has its own abort: the call's signal ends with the call.
   */
  start: (sessionId: string, spec: InlineSpec, toolUseId: string | undefined, input: Record<string, unknown>) => Promise<InlineResult>;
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
  maxTurns: z.number().int().min(1).max(30).optional().describe("Most model turns. Default: the Inline tasks setting."),
  run_in_background: z.boolean().optional().describe("Run without blocking; the result arrives later as a notice. Use for runs over ~2 minutes. Claude sessions only."),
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

export function createInlineTask(deps: InlineTaskDeps): DaemonToolGroup {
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
        maxTurns: a.maxTurns ?? deps.settings().maxTurns,
      };
      const free = () => {
        const n = (running.get(sessionId) ?? 1) - 1;
        if (n > 0) running.set(sessionId, n);
        else running.delete(sessionId);
      };
      if (a.run_in_background) {
        // Throws at once when the engine cannot: no slot taken. The slot frees at the run's end, not at this call's return.
        const done = deps.start(sessionId, spec, toolUseId, a as Record<string, unknown>);
        running.set(sessionId, (running.get(sessionId) ?? 0) + 1);
        void done.then(free, free);
        return inlinePlaceholder(toolUseId ?? `inl_${randomBytes(6).toString("hex")}`, spec.title);
      }
      running.set(sessionId, (running.get(sessionId) ?? 0) + 1);
      try {
        return await deps.run(sessionId, spec, signal ?? new AbortController().signal, toolUseId, a as Record<string, unknown>);
      } finally {
        free();
      }
    },
  } satisfies DaemonTool<typeof shape>;

  return { id: "inline", enabled: deps.enabled, instructions: INLINE_INSTRUCTIONS, tools: [inlineTask], timeoutMs: INLINE_TIMEOUT_MS + 60_000 };
}
