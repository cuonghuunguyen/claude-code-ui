// Tool knowledge for tool cards (docs/spec.md "Session view UX").
import type { TodoItem } from "@claude-ui/protocol";
import { lineStats } from "./diff-stats.ts";
import type { ToolCall } from "./store.ts";
import { isWinPath, relPath } from "./paths.ts";
import { t } from "./i18n.ts";

/** Read/search tools; consecutive calls merge into one context group. */
export const CONTEXT_TOOLS = new Set(["Read", "Grep", "Glob"]);

// Input fields that best describe a call, most telling first.
const SUMMARY_KEYS = ["file_path", "notebook_path", "pattern", "command", "path", "url", "query", "description", "prompt"];

export type TerminalTool = "terminal_list" | "terminal_read" | "terminal_run" | "terminal_open" | "terminal_close";
const TERMINAL_TOOL = /^mcp__claude-ui__(terminal_(?:list|read|run|open|close))$/;
/** The claude-ui terminal tool (GH-709) a call is, else undefined. OpenCode's keys are mapped to the same names by the daemon. */
export const terminalTool = (tool: string) => TERMINAL_TOOL.exec(tool)?.[1] as TerminalTool | undefined;

/** The JSON a terminal tool returned (its result text), else undefined (an error text, a result still missing). */
export function terminalResult(output: unknown): Record<string, unknown> | unknown[] | undefined {
  const raw = typeof output === "string" ? output : Array.isArray(output) ? output.map((b) => (typeof b === "string" ? b : ((b as { text?: unknown } | null)?.text ?? ""))).join("") : "";
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" ? (v as Record<string, unknown> | unknown[]) : undefined;
  } catch {
    return undefined;
  }
}

/** Header summary of a terminal call: run `<terminal> $ <command>`, read and close `<terminal>`, open the title it got (else the one asked for), list none. The terminal's title comes from the result once it is there. */
export function terminalSummary(tool: TerminalTool, input: unknown, output?: unknown): string {
  if (tool === "terminal_list") return "";
  const i = (input ?? {}) as Record<string, unknown>;
  const r = terminalResult(output);
  const title = !Array.isArray(r) && typeof r?.title === "string" ? r.title : typeof i.terminal === "string" ? i.terminal : typeof i.title === "string" ? i.title : "";
  return tool === "terminal_run" && typeof i.command === "string" ? `${title} $ ${i.command.split("\n")[0]}` : title;
}

/** One-line summary of a tool input for the card header. */
export function toolSummary(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const fields = input as Record<string, unknown>;
  const key = SUMMARY_KEYS.find((k) => typeof fields[k] === "string");
  const value = key ? fields[key] : Object.values(fields).find((v) => typeof v === "string");
  return typeof value === "string" ? (value.split("\n")[0] ?? "") : "";
}

/** The todos of a TodoWrite input; items with an unknown shape are dropped, none while the input is still streaming in. */
export function todoItems(input: unknown): TodoItem[] {
  const todos = (input as { todos?: unknown } | null)?.todos;
  if (!Array.isArray(todos)) return [];
  return todos.filter(
    (t): t is TodoItem =>
      typeof t?.content === "string" && (t.status === "pending" || t.status === "in_progress" || t.status === "completed"),
  );
}

/** "3 of 10 todos completed", shared by the todo dock and the TodoWrite card. */
export const todoSummary = (items: TodoItem[]) => t("session.tools.todoSummary", { done: items.filter((i) => i.status === "completed").length, total: items.length });

/** File name and directory for a card header; the directory relative to `cwd` when the file is inside it. */
export function filePath(path: string, cwd: string) {
  const rel = relPath(path, cwd);
  const i = isWinPath(path) ? Math.max(rel.lastIndexOf("/"), rel.lastIndexOf("\\")) : rel.lastIndexOf("/");
  return { name: rel.slice(i + 1), dir: i < 0 ? "" : rel.slice(0, i) || "/" };
}

/** Line range of a Read call, from the numbered result lines if any, else from offset/limit. */
export function readRange(input: unknown, output?: unknown): string {
  const nums = typeof output === "string" ? [...output.matchAll(/^\s*(\d+)[\t→]/gm)].map((m) => Number(m[1])) : [];
  if (nums.length > 0) return t("session.tools.lines", { from: nums[0]!, to: nums.at(-1)! });
  const { offset, limit } = (input ?? {}) as { offset?: unknown; limit?: unknown };
  const start = typeof offset === "number" ? offset : 1;
  if (typeof limit === "number") return t("session.tools.lines", { from: start, to: start + limit - 1 });
  return typeof offset === "number" ? t("session.tools.fromLine", { line: start }) : "";
}

type FileContents = { name: string; contents: string };

/** Old and new file for an Edit/Write diff, built from the tool input alone; undefined until the input is complete. */
export function editFiles(tool: string, input: unknown): { oldFile: FileContents; newFile: FileContents } | undefined {
  const i = (input ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const name = str(i.file_path);
  // Edit strings are fragments, not whole files: end them with a newline, else the diff marks "No newline at end of file".
  const line = (v: unknown) => (typeof v === "string" && v && !v.endsWith("\n") ? `${v}\n` : str(v));
  const [before, after] = tool === "Edit" ? [line(i.old_string), line(i.new_string)] : tool === "Write" ? ["", str(i.content)] : [];
  if (name === undefined || before === undefined || after === undefined) return undefined;
  return { oldFile: { name, contents: before }, newFile: { name, contents: after } };
}

/** Added and removed line counts of an Edit/Write call, for the collapsed card header; undefined until the input is complete. */
export function diffStats(tool: string, input: unknown): { added: number; removed: number } | undefined {
  const files = editFiles(tool, input);
  if (!files) return undefined;
  return lineStats(files.newFile.name, files.oldFile.contents, files.newFile.contents);
}

/** The Artifact tools (publish, read and comment on claude.ai artifacts, artifact database); each has a card body of its own. */
export const ARTIFACT_TOOLS = new Set(["Artifact", "ArtifactComments", "ArtifactData"]);

const CLAUDE_URL = /^https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9_-]+$/;

/** True for an artifact link that may be rendered as an anchor: https://claude.ai/artifact/<id> or /code/artifact/<id>, nothing else. */
export const isClaudeUrl = (url: unknown): url is string => typeof url === "string" && CLAUDE_URL.test(url);

/** First claude.ai artifact URL in a text (a tool result); undefined when there is none. */
export function claudeUrl(text: unknown): string | undefined {
  if (typeof text !== "string") return undefined;
  for (const m of text.matchAll(/https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9_-]+/g)) {
    if (isClaudeUrl(m[0])) return m[0];
  }
  return undefined;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Header summary of an Artifact* call: the title (or file name) of a publish, else `<Action> <target>`; never the long file path. */
export function artifactSummary(tool: string, input: unknown): string {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof i[k] === "string" ? (i[k] as string) : "");
  const action = str("action");
  if (tool === "Artifact" && (action === "" || action === "publish")) {
    const title = str("title");
    if (title) return title.split("\n")[0]!;
    const file = str("file_path");
    if (file) return file.slice(Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\")) + 1);
    if (Array.isArray(i.file_paths)) return t("session.tools.artifactUpload", { count: i.file_paths.length });
    if (str("from_url")) return t("session.tools.artifactCopy");
    if (str("type_url")) return t("session.tools.artifactFromType");
    return "";
  }
  const verb = cap(action.replace(/_/g, " "));
  if (tool === "ArtifactData") {
    const target = [str("collection"), str("doc_id")].filter(Boolean).join("/");
    return [verb, target].filter(Boolean).join(" ");
  }
  if (tool === "Artifact" && action === "quickstart") return str("intent") ? `${verb}: ${str("intent")}` : verb;
  return [verb, str("url")].filter(Boolean).join(" ");
}

/** True for a done Artifact publish of an HTML file: its card can show the local preview (GH-175). Mirrors the daemon's artifactFileOf. */
export function artifactPreviewable(call: Pick<ToolCall, "tool" | "input" | "status">): boolean {
  if (call.tool !== "Artifact" || call.status !== "done") return false;
  const i = call.input as { action?: unknown; asset?: unknown; file_path?: unknown } | null;
  if (typeof i !== "object" || i === null) return false;
  if ((i.action !== undefined && i.action !== "publish") || i.asset === true) return false;
  return typeof i.file_path === "string" && /\.html?$/i.test(i.file_path);
}

/** Title of an Artifact publish (the tab and card name): the input `title`, else the file's base name (either separator), else "". */
export function artifactTitle(call: { input: unknown }): string {
  const i = (call.input && typeof call.input === "object" ? call.input : {}) as Record<string, unknown>;
  const title = typeof i.title === "string" ? i.title : "";
  const file = typeof i.file_path === "string" ? i.file_path : "";
  return title || file.split(/[\\/]/).pop() || file;
}

const INLINE_TOOL = "mcp__claude-ui__inline_task";
/** The claude-ui `inline_task` tool (GH-734): its call renders as a run card. */
export const inlineTaskTool = (tool: string) => tool === INLINE_TOOL;

export type InlineTokens = { input: number; output: number; cacheRead: number; cacheWrite: number };
/** The tool result of `inline_task` (daemon InlineResult); every field but `status` may be missing in a result of an older or odd daemon. */
export type InlineTaskResult = {
  /** `running`: the placeholder of a background run (GH-1075); the final result replaces it. */
  status: "running" | "done" | "limit" | "stopped" | "error" | "denied";
  /** Started with run_in_background (GH-1075). */
  background?: boolean;
  /** A background run that ended with the daemon (restore found no notice). */
  orphan?: boolean;
  /** Why an orphan stopped: the session was closed or the conversation cleared (no reason: the daemon stopped). */
  reason?: "closed" | "cleared";
  limit?: "turns" | "tokens" | "time";
  error?: string;
  denied?: string[];
  steps?: string[];
  text: string;
  truncated?: boolean;
  model?: string;
  turns?: number;
  tokens?: InlineTokens;
  costUsd?: number;
  filesChanged: string[];
  durationMs?: number;
};

/** The strings of an array field; undefined when none. */
const strings = (v: unknown) => {
  const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return list.length ? list : undefined;
};
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** The JSON `inline_task` returned (its result text), else undefined (an error text, a result still missing). */
export function inlineTaskResult(output: unknown): InlineTaskResult | undefined {
  const raw = terminalResult(output);
  if (!raw || Array.isArray(raw)) return;
  const status = raw.status;
  if (status !== "running" && status !== "done" && status !== "limit" && status !== "stopped" && status !== "error" && status !== "denied") return;
  const tk = raw.tokens as Record<string, unknown> | null | undefined;
  const parts = tk && typeof tk === "object" ? [num(tk.input), num(tk.output), num(tk.cacheRead), num(tk.cacheWrite)] : [];
  return {
    status,
    ...(raw.background === true ? { background: true } : {}),
    ...(raw.orphan === true ? { orphan: true } : {}),
    ...(raw.reason === "closed" || raw.reason === "cleared" ? { reason: raw.reason } : {}),
    ...(raw.limit === "turns" || raw.limit === "tokens" || raw.limit === "time" ? { limit: raw.limit } : {}),
    ...(typeof raw.error === "string" ? { error: raw.error } : {}),
    ...(strings(raw.denied) ? { denied: strings(raw.denied) } : {}),
    ...(strings(raw.steps) ? { steps: strings(raw.steps) } : {}),
    text: typeof raw.text === "string" ? raw.text : "",
    ...(raw.truncated === true ? { truncated: true } : {}),
    ...(typeof raw.model === "string" ? { model: raw.model } : {}),
    ...(num(raw.turns) !== undefined ? { turns: num(raw.turns) } : {}),
    ...(parts.length === 4 && parts.every((n) => n !== undefined) ? { tokens: { input: parts[0]!, output: parts[1]!, cacheRead: parts[2]!, cacheWrite: parts[3]! } } : {}),
    ...(num(raw.costUsd) !== undefined ? { costUsd: num(raw.costUsd) } : {}),
    filesChanged: Array.isArray(raw.filesChanged) ? raw.filesChanged.filter((f): f is string => typeof f === "string") : [],
    ...(num(raw.durationMs) !== undefined ? { durationMs: num(raw.durationMs) } : {}),
  };
}

/** Header summary of an inline task call: the first line of its prompt (empty while the input streams in). */
export const inlineTaskSummary = (input: unknown) => {
  const p = (input as { prompt?: unknown } | null | undefined)?.prompt;
  return typeof p === "string" ? (p.split("\n")[0] ?? "") : "";
};

/** All tokens of an inline run: input, output and cache. */
export const inlineTokens = (t: InlineTokens) => t.input + t.output + t.cacheRead + t.cacheWrite;
