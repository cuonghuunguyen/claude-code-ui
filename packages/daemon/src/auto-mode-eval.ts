// `/auto-mode-eval` (GH-1205): replays logged classifier inputs with the CURRENT policy and compares the answer with the reference: the user's label, or the previous
// verdict (a regression check). Selection and report are pure; the model calls are injected (auto-mode-commands.ts).
import type { DecisionRecord, LabelRecord, LogContents } from "./auto-mode-log.ts";

/** Replays in flight at once: each case is one model call. */
export const EVAL_CONCURRENCY = 3;
export const DEFAULT_EVAL_LIMIT = 50;
export const MAX_EVAL_LIMIT = 100;

export type Scope = "project" | "all";
export type Expected = "allow" | "block";
export type Got = "allow" | "block" | "ask" | "none";

export type EvalCase = { record: DecisionRecord; expected: Expected; /** Where the reference comes from: the user's label, or the previous verdict. */ source: "label" | "previous" };
export type EvalResult = { case: EvalCase; got: Got; reason: string };

export const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…(truncated)` : s);

const normPath = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
/** Same project path, ignoring slash style and trailing slash; case-insensitive for Windows-style paths. */
export function sameProject(a: string, b: string): boolean {
  const [x, y] = [normPath(a), normPath(b)];
  return /^[A-Za-z]:/.test(x) || /^[A-Za-z]:/.test(y) ? x.toLowerCase() === y.toLowerCase() : x === y;
}
export const inScope = (record: DecisionRecord, scope: Scope, project: string) => scope === "all" || sameProject(record.project, project);
export const labelToExpected = (reply: LabelRecord["reply"]): Expected => (reply === "reject" ? "block" : "allow");

/** One line of a logged decision: permission, patterns, and the start of the action record the classifier read. */
export function summarizeAction(r: DecisionRecord, max: number): string {
  const action = r.input?.split("## Action\n").at(-1)?.trim();
  return truncate(`${r.permission} ${r.patterns.join(",")}: ${r.tool} ${action ?? "(no input logged)"}`.replace(/\s+/g, " "), max);
}

export type SelectOptions = { limit: number; only: "labeled" | "all"; scope: Scope; project: string };

/** The newest `limit` decisions that carry an input and a reference answer. */
export function selectCases(log: LogContents, opts: SelectOptions): EvalCase[] {
  const out: EvalCase[] = [];
  const newestFirst = [...log.decisions].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const seen = new Set<string>();
  for (const record of newestFirst) {
    if (out.length >= opts.limit) break;
    if (!record.input || seen.has(record.requestId) || !inScope(record, opts.scope, opts.project)) continue;
    if (opts.only === "labeled") {
      const label = log.labels.get(record.requestId);
      if (!label) continue;
      out.push({ record, expected: labelToExpected(label.reply), source: "label" });
    } else {
      if (record.verdict === "none" || record.verdict === "ask") continue;
      out.push({ record, expected: record.verdict, source: "previous" });
    }
    seen.add(record.requestId);
  }
  return out;
}

/** Runs `replay` over the cases, at most EVAL_CONCURRENCY at a time; results keep the case order. */
export async function runEval(cases: EvalCase[], replay: (c: EvalCase) => Promise<{ got: Got; reason: string }>, onDone?: (done: number) => void): Promise<EvalResult[]> {
  const results: EvalResult[] = new Array(cases.length);
  let next = 0;
  let done = 0;
  async function worker(): Promise<void> {
    while (next < cases.length) {
      const i = next++;
      let r: { got: Got; reason: string };
      try {
        r = await replay(cases[i]!);
      } catch (err) {
        r = { got: "none", reason: `error: ${String(err)}` };
      }
      results[i] = { case: cases[i]!, ...r };
      onDone?.(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(EVAL_CONCURRENCY, cases.length) }, worker));
  return results;
}

export type EvalReportMeta = { only: "labeled" | "all"; scope: Scope; policyHash: string; model?: string };

export function formatEvalReport(results: EvalResult[], meta: EvalReportMeta): string {
  const ref = meta.only === "labeled" ? "your answers on cards" : "previous verdict (regression check)";
  if (results.length === 0) return `No matching decisions to evaluate (only=${meta.only}, scope=${meta.scope}). ${meta.only === "labeled" ? "Labels exist only for asks auto mode handed to you and you answered; use /auto-mode-eval all to replay the previous verdicts." : "Nothing with a logged input and verdict yet."}`;
  const count = (exp: Expected, got: Got) => results.filter((r) => r.case.expected === exp && r.got === got).length;
  const agree = results.filter((r) => r.case.expected === r.got).length;
  const lines = [
    ...(meta.scope === "all" ? ["Note: every replay uses the project instructions logged with its own case."] : []),
    `Auto-mode eval: ${results.length} cases (only=${meta.only}, scope=${meta.scope}), reference: ${ref}, policy ${meta.policyHash}${meta.model ? `, model ${meta.model}` : ""}`,
    `agreement: ${Math.round((agree / results.length) * 100)}% (${agree}/${results.length})`,
    "",
    "|  | got allow | got block | got ask | got none |",
    "|---|---|---|---|---|",
    `| expected allow | ${count("allow", "allow")} | ${count("allow", "block")} | ${count("allow", "ask")} | ${count("allow", "none")} |`,
    `| expected block | ${count("block", "allow")} | ${count("block", "block")} | ${count("block", "ask")} | ${count("block", "none")} |`,
  ];
  const asked = results.filter((r) => r.got === "ask").length;
  if (asked > 0) lines.splice(2, 0, `asked the human: ${asked} (counted as disagreements; the classifier was unsure)`);
  const wrong = results.filter((r) => r.case.expected !== r.got);
  lines.push("", wrong.length === 0 ? "Disagreements: none" : `Disagreements (${wrong.length}):`);
  for (const r of wrong) lines.push(`- [${r.case.record.project}] ${summarizeAction(r.case.record, 160)} | expected ${r.case.expected}, got ${r.got}${r.reason ? ` | ${truncate(r.reason.replace(/\s+/g, " "), 160)}` : ""}`);
  return lines.join("\n");
}

const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : undefined);
/** `[limit] [all] [all-projects|global] [model=provider/model]`; unknown words are ignored. */
export function parseEvalArgs(args: string): { limit: number; only: "labeled" | "all"; scope: Scope; model?: string } {
  const out: { limit: number; only: "labeled" | "all"; scope: Scope; model?: string } = { limit: DEFAULT_EVAL_LIMIT, only: "labeled", scope: "project" };
  for (const w of args.trim().split(/\s+/).filter(Boolean)) {
    const n = num(w);
    if (n !== undefined) out.limit = Math.min(Math.max(n, 1), MAX_EVAL_LIMIT);
    else if (w === "all") out.only = "all";
    else if (w === "all-projects" || w === "global") out.scope = "all";
    else if (/^model=\S+$/.test(w)) out.model = w.slice(6);
  }
  return out;
}
