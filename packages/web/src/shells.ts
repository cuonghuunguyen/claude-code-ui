// Shells list (GH-442; Claude Code /tasks): the shown session's background shells.
import { isBackgroundShell, type Part, type ToolStatus } from "@claude-ui/protocol";
import { t } from "./i18n.ts";
import { partOf, wholeParts, type SessionView, type ToolCall } from "./store.ts";
import { inlineTaskResult, inlineTaskSummary, inlineTaskTool, type InlineTaskResult } from "./tools.ts";

export const isRunningShell = (c: ToolCall) => c.status === "pending" || c.status === "running";

/** `text`: a bash mode shell (GH-485): its output is the part's own, no file read. */
export type Shell = ToolCall & { text?: string };

export const bashShell = (b: Extract<Part, { type: "bash" }>): Shell => ({
  type: "tool_call", id: b.id, toolUseId: b.id, tool: "Bash", input: { command: b.command }, status: b.status === "running" ? "running" : b.status,
  ...(b.exitCode !== undefined && { exitCode: b.exitCode }), text: [b.stdout, b.stderr].filter(Boolean).join("\n"),
});

/** Background shells of the session (any status, subagent runs and bash mode commands moved to the background included): running first, then the rest; newest first in each group. */
export function shellsOf(v: SessionView): Shell[] {
  const all = wholeParts(v).flatMap((p): Shell[] => (isBackgroundShell(p) ? [p] : p.type === "bash" && p.shell ? [bashShell(p)] : [])).reverse();
  return [...all.filter(isRunningShell), ...all.filter((c) => !isRunningShell(c))];
}

/** Claude Code's task states. */
export const shellStatus = (s: ToolStatus): string => t(s === "pending" || s === "running" ? "files.shell.running" : s === "done" ? "files.shell.completed" : s === "stopped" ? "files.shell.killed" : "files.shell.failed");

export const shellInput = (c: ToolCall) => c.input as { command?: string; description?: string };

/** A background inline run (GH-1075) in the list: `status` is the run's, not the tool call's (a background call ends at once with a placeholder). */
export type InlineTask = { call: ToolCall; title: string; status: InlineTaskResult["status"]; out?: InlineTaskResult };

const callStatus = (c: ToolCall): InlineTaskResult["status"] => (c.status === "pending" || c.status === "running" ? "running" : c.status === "done" ? "done" : c.status === "stopped" ? "stopped" : c.status === "denied" ? "denied" : "error");

/** Background inline runs of the session (any status): running first, then the rest; newest first in each group. A foreground run is not listed. */
export function inlineTasksOf(v: SessionView): InlineTask[] {
  const all = wholeParts(v)
    .flatMap((p): InlineTask[] => {
      if (p.type !== "tool_call" || !inlineTaskTool(p.tool)) return [];
      const r = partOf(v, `${p.toolUseId}:result`);
      const out = r?.type === "tool_result" ? inlineTaskResult(r.output) : undefined;
      if (!(out?.background || (p.input as { run_in_background?: unknown } | null)?.run_in_background === true)) return [];
      return [{ call: p, title: inlineTaskSummary(p.input), status: out?.status ?? callStatus(p), ...(out && { out }) }];
    })
    .reverse();
  const running = (t: InlineTask) => t.status === "running";
  return [...all.filter(running), ...all.filter((t) => !running(t))];
}

export const isRunningInline = (t: InlineTask) => t.status === "running";

/** Task states of an inline run, as the shells' (Claude Code /tasks). */
export const inlineStatus = (s: InlineTaskResult["status"]): string => t(s === "running" ? "files.shell.running" : s === "done" ? "files.shell.completed" : s === "stopped" ? "files.inline.stopped" : s === "limit" ? "files.inline.limit" : s === "denied" ? "files.inline.denied" : "files.shell.failed");
