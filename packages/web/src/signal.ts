// Signal only (docs/spec.md "Session view UX"): a run of tool cards folds into one line; prompts, text, errors and pending requests stay; thinking rows are dropped.
import type { TimelineItem, ToolCall } from "./store.ts";
import { t } from "./i18n.ts";
import { toolSummary } from "./tools.ts";

/** A folded run of tool items; `items` are what it hides, shown again in place when the row is expanded. */
export type FoldItem = { kind: "fold"; id: string; calls: ToolCall[]; items: TimelineItem[] };
export type SignalItem = TimelineItem | FoldItem;

const toolName = (tool: string) => (tool.startsWith("mcp__") ? (tool.split("__").at(-1) ?? tool) : tool);

/** "4 tool calls · Read 3 · Grep 1": tools by count, then by first appearance. */
export function foldLabel(calls: ToolCall[]) {
  const counts = new Map<string, number>();
  for (const c of calls) counts.set(toolName(c.tool), (counts.get(toolName(c.tool)) ?? 0) + 1);
  const tools = [...counts].sort((a, b) => b[1] - a[1]);
  return [t("session.signal.toolCalls", { count: calls.length }), ...tools.map(([t, n]) => `${t} ${n}`)].join(" · ");
}

const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
const base = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** What a call did in a few words: its description, else the file name, else the input summary. */
export function callDescription(call: ToolCall): string {
  const i = (call.input ?? {}) as Record<string, unknown>;
  if (typeof i.description === "string" && i.description.trim()) return i.description.trim().split("\n")[0]!;
  const file = i.file_path ?? i.notebook_path;
  if (typeof file === "string" && file) return base(file);
  return toolSummary(i);
}

/** A fold as text: the latest two descriptions and "+N more"; the count label when no call has one. */
export function foldDescriptions(calls: ToolCall[]): { lines: string[]; more: number } | undefined {
  const described = calls.map(callDescription).filter(Boolean);
  if (!described.length) return undefined;
  return { lines: described.slice(-2), more: calls.length - Math.min(2, described.length) };
}

/** "Last turn · 4 tool calls · 1 edit (glossary.md) · 3 questions" for the calls since the last prompt. */
export function turnSummary(calls: ToolCall[]): string | undefined {
  if (!calls.length) return undefined;
  const edits = calls.filter((c) => EDIT_TOOLS.has(c.tool));
  const files = [...new Set(edits.map(callDescription).filter(Boolean))];
  const questions = calls.filter((c) => c.tool === "AskUserQuestion").length;
  const named = files.length ? ` (${files.slice(0, 2).join(", ")}${files.length > 2 ? ` +${files.length - 2}` : ""})` : "";
  return [
    t("app.focusPage.turnLabel"),
    t("session.signal.toolCalls", { count: calls.length }),
    edits.length ? t("app.focusPage.turnEdits", { count: edits.length }) + named : "",
    questions ? t("app.focusPage.turnQuestions", { count: questions }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The last paragraph of an assistant text: its current status. */
export function lastParagraph(text: string): string {
  const paras = text.trim().split(/\n\s*\n/);
  return (paras.at(-1) ?? text).trim();
}

/** Folds every run of finished-or-running tool calls that is not an error, a denial or waiting for a permission answer. */
export function signalItems(items: TimelineItem[], awaiting: (call: ToolCall) => boolean): SignalItem[] {
  const quiet = (c: ToolCall) => c.status !== "error" && c.status !== "denied" && !awaiting(c);
  const callsOf = (item: TimelineItem): ToolCall[] | undefined => {
    if (item.kind === "context") return item.calls.every(quiet) ? item.calls : undefined;
    // A sent Peer message is its own row, never folded.
    return item.part.type === "tool_call" && item.part.tool !== "mcp__orchestration__peer_send" && quiet(item.part) ? [item.part] : undefined;
  };
  const out: SignalItem[] = [];
  for (const item of items) {
    // Thinking rows are no signal; between two tool calls one would split the fold.
    if (item.kind === "part" && item.part.type === "thinking") continue;
    const calls = callsOf(item);
    if (!calls) {
      out.push(item);
      continue;
    }
    const prev = out.at(-1);
    if (prev?.kind === "fold") {
      prev.calls.push(...calls);
      prev.items.push(item);
    } else out.push({ kind: "fold", id: `fold:${calls[0]!.id}`, calls: [...calls], items: [item] });
  }
  return out;
}

// One preference for the whole browser (GH-205). The per-session list of GH-159 (`claude-ui.signal-only`) is ignored and left alone.
const KEY = "claude-ui.signalOnly";
const listeners = new Set<() => void>();
// Storage blocked: the choice lasts while the page is open.
let memory = false;

/** Whether this browser folds tool runs in every session. */
export function loadSignalOnly(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return memory;
  }
}

export function saveSignalOnly(on: boolean) {
  memory = on;
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // See `memory`.
  }
  listeners.forEach((l) => l());
}

export function subscribeSignalOnly(l: () => void) {
  listeners.add(l);
  // Another tab of this browser changed it.
  const onStorage = (e: StorageEvent) => (e.key === KEY || e.key === null) && l();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}
