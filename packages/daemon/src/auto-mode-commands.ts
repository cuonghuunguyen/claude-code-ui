// `/auto-mode-eval` and `/auto-mode-improve` (GH-1205): the daemon's own slash commands of an OpenCode session, shared by both engines. The engine parses nothing:
// it hands the typed text here, shows the progress and starts a normal turn with the returned directive (hidden from the history, the typed text is the user message).
import type { SlashCommand } from "@claude-ui/protocol";
import { formatEvalReport, inScope as inScopeOf, parseEvalArgs, runEval, selectCases, type Got } from "./auto-mode-eval.ts";
import { collectOverrides, formatImproveReport, improveDirective, parseImproveArgs } from "./auto-mode-improve.ts";
import { hashPolicy, type LogContents } from "./auto-mode-log.ts";
import { parseVerdict } from "./auto-mode-prompt.ts";
import { classifierCall, type AutoOptions } from "./opencode-auto-mode.ts";
import type { OneShotRequest } from "./opencode-oneshot.ts";

export const AUTO_MODE_COMMANDS: SlashCommand[] = [
  { name: "auto-mode-eval", description: "Auto mode: replay logged decisions with the current rules (one classifier call per case)", argumentHint: "[limit] [all] [all-projects] [model=provider/model]" },
  { name: "auto-mode-improve", description: "Auto mode: propose rule changes from the asks you decided", argumentHint: "[limit] [all-projects]" },
];

export type AutoModeCommand = { name: "eval" | "improve"; args: string };
export const matchAutoModeCommand = (text: string): AutoModeCommand | undefined => {
  const m = /^\/auto-mode-(eval|improve)(?:\s+([\s\S]*))?$/.exec(text.trim());
  return m ? { name: m[1] as "eval" | "improve", args: m[2] ?? "" } : undefined;
};

/** Why an agent (worker_start, worker_send) cannot run them: they read the decision log, which only the user typing in the web client may do. */
export const AGENT_COMMAND_REFUSAL = "/auto-mode-eval and /auto-mode-improve read the user's decision log: they run only when the user types them in the web client";

export const evalDirective = (report: string) => `Show this auto-mode eval report to the user as is (do not reformat it or repeat the table), then at most two sentences on what it implies. The decisions in it were made by a separate classifier, not by you: refer to it as "the classifier". Call no tools.\n\n${report}`;

const CALL_MS = 60_000;

export type AutoModeCommandDeps = {
  /** The session's folder: the scope `project`. */
  project: string;
  logOn: () => boolean;
  read: () => Promise<LogContents>;
  options: () => AutoOptions;
  /** The system prompt of the current policy (`buildPolicyPrompt(options)`). */
  policyPrompt: () => string;
  /** Classifier model of the session (setting, else its own). */
  model: () => Promise<string | undefined>;
  oneShot: (r: OneShotRequest) => Promise<string>;
  /** The classifier's safe folder. */
  cwd: () => string | undefined;
  progress: (text: string) => void;
  signal: AbortSignal;
  timeoutMs?: number;
};

/** `directive`: start a turn with it as the hidden instruction; `notice`: say it, no model call. */
export type AutoModeResult = { directive: string } | { notice: string };

export async function runAutoModeCommand(cmd: AutoModeCommand, d: AutoModeCommandDeps): Promise<AutoModeResult> {
  const log = await d.read();
  if (!log.decisions.length) return { notice: d.logOn() ? "The auto mode decision log is empty: it fills as auto mode decides asks in OpenCode sessions." : "The auto mode decision log is off and has no records (Settings › Engines › OpenCode auto mode)." };
  if (cmd.name === "improve") {
    const a = parseImproveArgs(cmd.args);
    const inScope = log.decisions.filter((r) => inScopeOf(r, a.scope, d.project));
    const overrides = collectOverrides(log, { limit: a.limit, scope: a.scope, project: d.project });
    const labeled = inScope.filter((r) => log.labels.has(r.requestId)).length;
    return { directive: improveDirective(formatImproveReport({ overrides, scope: a.scope, project: d.project, totals: { decisions: inScope.length, labeled }, options: d.options(), policyPrompt: d.policyPrompt() })) };
  }
  const a = parseEvalArgs(cmd.args);
  const cases = selectCases(log, { limit: a.limit, only: a.only, scope: a.scope, project: d.project });
  const policyHash = hashPolicy(d.policyPrompt());
  if (!cases.length) return { notice: formatEvalReport([], { only: a.only, scope: a.scope, policyHash }) };
  const model = a.model ?? (await d.model().catch(() => undefined));
  if (!model) return { notice: "Auto mode eval needs a model: set the classifier model in Settings › Engines › OpenCode, give model=provider/model, or choose a model for the session." };
  const cwd = d.cwd();
  if (!cwd) return { notice: "Auto mode eval has no safe folder for the classifier to run in." };
  const system = d.policyPrompt();
  const unsureBlocks = d.options().unsure === "block";
  d.progress(`Auto mode eval: 0/${cases.length}`);
  const results = await runEval(
    cases,
    async (c) => {
      const call = await classifierCall(d.oneShot, { cwd, model, title: "Auto mode eval", tag: "auto-mode", system, text: c.record.input! }, d.timeoutMs ?? CALL_MS, d.signal);
      if ("fail" in call) return { got: "none" as Got, reason: call.fail };
      const v = parseVerdict(call.reply);
      const got: Got = v.decision === "no" ? "allow" : v.decision === "yes" ? "block" : v.decision === "ask" ? (unsureBlocks ? "block" : "ask") : "none";
      return { got, reason: v.reason || v.category };
    },
    (done) => d.progress(`Auto mode eval: ${done}/${cases.length}`),
  );
  if (d.signal.aborted) return { notice: "Auto mode eval cancelled" };
  return { directive: evalDirective(formatEvalReport(results, { only: a.only, scope: a.scope, policyHash, model })) };
}
