// Pure status totals and shell counts (no React); status-bar.tsx re-exports them.
import { isBackgroundShell } from "@claude-ui/protocol";
import { bashShell, inlineTasksOf, isRunningInline, type Shell } from "./shells.ts";
import { inlineTaskTool } from "./tools.ts";
import { wholeParts, type SessionView } from "./store.ts";

/** 453, 241.1k, 54.4M. */
export const tokens = (n: number) => (n < 1000 ? String(n) : n < 1e6 ? `${(n / 1e3).toFixed(1)}k` : `${(n / 1e6).toFixed(1)}M`);

/** `input`: uncached input + cache writes (status line In); `uncached`, `cacheWrite`, `cost` (sum of the known turn costs; `costPartial` when some turn has none): the context breakdown. */
export type Totals = { input: number; output: number; cached: number; uncached: number; cacheWrite: number; cost?: number; costPartial?: boolean };

/** Token totals of the session's turn results; undefined before the first one (also a restored transcript, which has none). */
export function totals(v: SessionView) {
  let t: Totals | undefined;
  for (const p of wholeParts(v)) {
    if (p.type !== "turn_result") continue;
    t ??= { input: 0, output: 0, cached: 0, uncached: 0, cacheWrite: 0 };
    t.input += p.usage.inputTokens + p.usage.cacheCreationTokens;
    t.output += p.usage.outputTokens;
    t.cached += p.usage.cacheReadTokens;
    t.uncached += p.usage.inputTokens;
    t.cacheWrite += p.usage.cacheCreationTokens;
    if (p.costUsd !== undefined) t.cost = (t.cost ?? 0) + p.costUsd;
    else t.costPartial = true;
  }
  if (t?.cost === undefined) delete t?.costPartial;
  return t;
}

/** Bash calls running as background shells (run_in_background or moved there) whose task has not ended (task_notification). */
export const backgroundShells = (v: SessionView): Shell[] =>
  wholeParts(v).flatMap((p) => (p.type === "bash" && p.shell && p.status === "running" ? [bashShell(p)] : p.type === "tool_call" && p.status === "running" && isBackgroundShell(p) ? [p] : []));

/** Running Bash calls the CLI runs as a foreground task, running bash mode commands, and running foreground inline tasks: Run in background applies (GH-440, GH-485, GH-1075). */
export const foregroundShells = (v: SessionView, inline = true): Shell[] =>
  wholeParts(v).flatMap((p) => (p.type === "bash" && p.status === "running" && !p.shell ? [bashShell(p)] : p.type === "tool_call" && p.tool === "Bash" && p.status === "running" && p.shell === "foreground" ? [p] : inline && p.type === "tool_call" && inlineTaskTool(p.tool) && p.status === "running" && !(p.input as { run_in_background?: unknown } | undefined)?.run_in_background ? [p] : []));

/** Running background shells plus running background inline runs (GH-1075): the status bar's count; `inline`: how many of them are inline runs. */
export function backgroundTasks(v: SessionView, inline = inlineTasksOf(v).filter(isRunningInline).length) {
  return backgroundShells(v).length + inline;
}

