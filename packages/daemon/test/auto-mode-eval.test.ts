// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { EVAL_CONCURRENCY, formatEvalReport, parseEvalArgs, runEval, sameProject, selectCases } from "../src/auto-mode-eval.ts";
import { runAutoModeCommand } from "../src/auto-mode-commands.ts";
import type { LabelRecord, LogContents } from "../src/auto-mode-log.ts";
import { buildPolicyPrompt } from "../src/auto-mode-prompt.ts";
import { DEFAULT_OPTIONS } from "../src/opencode-auto-mode.ts";
import { decision } from "./auto-mode-fixtures.ts";

const logOf = (decisions: ReturnType<typeof decision>[], labels: Array<[string, LabelRecord["reply"]]> = []): LogContents => ({ decisions, labels: new Map(labels.map(([id, reply]) => [id, { v: 1, kind: "label" as const, at: "t", requestId: id, reply }])) });
const at = (n: number) => `2026-01-01T00:00:${String(n).padStart(2, "0")}.000Z`;

describe("selectCases", () => {
  const log = logOf(
    [
      decision({ requestId: "a", at: at(1), verdict: "allow" }),
      decision({ requestId: "b", at: at(2), verdict: "block" }),
      decision({ requestId: "c", at: at(3), verdict: "none" }),
      decision({ requestId: "d", at: at(4), verdict: "allow", input: undefined }),
      decision({ requestId: "e", at: at(5), verdict: "allow", project: "/other" }),
      decision({ requestId: "f", at: at(6), verdict: "block" }),
    ],
    [["a", "reject"], ["b", "once"], ["c", "always"], ["d", "once"], ["e", "once"]],
  );
  const base = { limit: 50, only: "labeled" as const, scope: "project" as const, project: "/proj" };

  it("labeled: decisions with a label and an input, newest first; once and always expect allow, reject expects block", () => {
    expect(selectCases(log, base).map((c) => [c.record.requestId, c.expected, c.source])).toEqual([["c", "allow", "label"], ["b", "allow", "label"], ["a", "block", "label"]]);
  });
  it("scope all includes other projects; `all` takes the previous allow or block verdict, skips none and ask, newest first, limited", () => {
    expect(selectCases(log, { ...base, scope: "all" }).map((c) => c.record.requestId)).toEqual(["e", "c", "b", "a"]);
    expect(selectCases(log, { ...base, only: "all", limit: 2 }).map((c) => [c.record.requestId, c.expected, c.source])).toEqual([["f", "block", "previous"], ["b", "block", "previous"]]);
    expect(selectCases(logOf([decision({ requestId: "q", verdict: "ask" })]), { ...base, only: "all", scope: "all" })).toEqual([]);
  });
  it("sameProject ignores slash style, trailing slash and, for Windows paths, case", () => {
    expect(sameProject("C:\\Proj\\a\\", "c:/proj/a")).toBe(true);
    expect(sameProject("/a/b", "/a/c")).toBe(false);
  });
});

describe("runEval", () => {
  it("never runs more than 3 replays at once and keeps the case order", async () => {
    const cases = selectCases(logOf(Array.from({ length: 10 }, (_, i) => decision({ requestId: `r${i}`, at: at(i) })), Array.from({ length: 10 }, (_, i) => [`r${i}`, "once"] as [string, "once"])), { limit: 500, only: "labeled", scope: "all", project: "/proj" });
    let inFlight = 0;
    let max = 0;
    const results = await runEval(cases, async () => {
      max = Math.max(max, ++inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return { got: "allow" as const, reason: "" };
    });
    expect(results.map((r) => r.case.record.requestId)).toEqual(cases.map((c) => c.record.requestId));
    expect(max).toBeLessThanOrEqual(EVAL_CONCURRENCY);
    expect(max).toBeGreaterThan(1);
    expect(EVAL_CONCURRENCY).toBe(3);
  });
});

describe("formatEvalReport", () => {
  const mk = (id: string, expected: "allow" | "block", got: "allow" | "block" | "ask" | "none", reason = "r") => ({ case: { record: decision({ requestId: id, input: `## Action\n{"action":{"input":"${"x".repeat(400)}"}}` }), expected, source: "label" as const }, got, reason });
  it("agreement, confusion matrix with the ask column, asked count and the disagreement list with truncated actions", () => {
    const report = formatEvalReport([mk("1", "allow", "allow"), mk("2", "allow", "block", "too risky"), mk("3", "block", "block"), mk("4", "block", "ask")], { only: "labeled", scope: "project", policyHash: "h1" });
    expect(report).toContain("4 cases");
    expect(report).toContain("agreement: 50% (2/4)");
    expect(report).toContain("asked the human: 1");
    expect(report).toMatch(/expected allow \| 1 \| 1 \| 0 \| 0/);
    expect(report).toMatch(/expected block \| 0 \| 1 \| 1 \| 0/);
    expect(report).toContain("too risky");
    expect(report).toContain("policy h1");
    expect(report).not.toContain("x".repeat(300));
    expect(report.match(/^- /gm)).toHaveLength(2);
  });
  it("says what is missing when there is nothing to evaluate", () => {
    expect(formatEvalReport([], { only: "labeled", scope: "project", policyHash: "h" })).toContain("No matching");
  });
});

describe("parseEvalArgs", () => {
  it("a number is the limit (1 to 100), `all` the previous verdicts, all-projects or global the scope, model= the model; the rest is ignored", () => {
    expect(parseEvalArgs("")).toEqual({ limit: 50, only: "labeled", scope: "project" });
    expect(parseEvalArgs("20 all all-projects model=deepseek/flash junk")).toEqual({ limit: 20, only: "all", scope: "all", model: "deepseek/flash" });
    expect(parseEvalArgs("global 900").limit).toBe(100);
  });
});

describe("runAutoModeCommand eval", () => {
  const deps = (log: LogContents, over: Partial<Parameters<typeof runAutoModeCommand>[1]> = {}) => ({
    project: "/proj", logOn: () => true, read: async () => log, options: () => DEFAULT_OPTIONS, policyPrompt: () => buildPolicyPrompt(DEFAULT_OPTIONS), model: async () => "p/m",
    oneShot: async () => "<block>ask</block><reason>unsure</reason>", cwd: () => "/safe", progress: () => {}, signal: new AbortController().signal, ...over,
  });
  const log = logOf([decision({ requestId: "a" })], [["a", "reject"]]);

  it("a replay answer of ask counts as block when the setting says unsure blocks", async () => {
    const run = (unsure: "ask" | "block") => runAutoModeCommand({ name: "eval", args: "" }, deps(log, { options: () => ({ ...DEFAULT_OPTIONS, unsure }) }));
    expect(await run("ask")).toMatchObject({ directive: expect.stringContaining("got ask") });
    expect(((await run("block")) as { directive: string }).directive).toContain("agreement: 100% (1/1)");
  });
  it("reports progress, and says so with no model call when the log is off or empty", async () => {
    const seen: string[] = [];
    await runAutoModeCommand({ name: "eval", args: "" }, deps(log, { progress: (t) => seen.push(t) }));
    expect(seen).toEqual(["Auto mode eval: 0/1", "Auto mode eval: 1/1"]);
    let calls = 0;
    const count = async () => (calls++, "x");
    expect(await runAutoModeCommand({ name: "eval", args: "" }, deps(logOf([]), { logOn: () => false, oneShot: count }))).toEqual({ notice: expect.stringContaining("is off") });
    expect(await runAutoModeCommand({ name: "eval", args: "" }, deps(logOf([]), { oneShot: count }))).toEqual({ notice: expect.stringContaining("is empty") });
    expect(calls).toBe(0);
  });
});
