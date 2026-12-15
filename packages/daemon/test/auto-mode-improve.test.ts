// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { runAutoModeCommand } from "../src/auto-mode-commands.ts";
import { collectOverrides, formatImproveReport, parseImproveArgs } from "../src/auto-mode-improve.ts";
import type { LabelRecord, LogContents } from "../src/auto-mode-log.ts";
import { buildPolicyPrompt } from "../src/auto-mode-prompt.ts";
import { DEFAULT_OPTIONS } from "../src/opencode-auto-mode.ts";
import { decision } from "./auto-mode-fixtures.ts";

const logOf = (decisions: ReturnType<typeof decision>[], labels: Array<[string, LabelRecord["reply"]]>): LogContents => ({ decisions, labels: new Map(labels.map(([id, reply]) => [id, { v: 1, kind: "label" as const, at: "t", requestId: id, reply }])) });
const at = (n: number) => `2026-01-01T00:00:${String(n).padStart(2, "0")}.000Z`;

describe("collectOverrides", () => {
  const log = logOf(
    [
      decision({ requestId: "agree", at: at(1), verdict: "allow" }),
      decision({ requestId: "rejectedAllow", at: at(2), verdict: "allow" }),
      decision({ requestId: "allowedBlock", at: at(3), verdict: "block" }),
      decision({ requestId: "noneAllowed", at: at(5), verdict: "none" }),
      decision({ requestId: "otherProject", at: at(7), verdict: "block", project: "/other" }),
      decision({ requestId: "askRejected", at: at(10), verdict: "ask" }),
      decision({ requestId: "unlabeled", at: at(8), verdict: "block" }),
    ],
    [["agree", "once"], ["rejectedAllow", "reject"], ["allowedBlock", "once"], ["noneAllowed", "always"], ["otherProject", "once"], ["askRejected", "reject"]],
  );
  it("keeps the labels that differ from the verdict, newest first, in the project scope; all-projects adds the others; the limit applies", () => {
    expect(collectOverrides(log, { limit: 30, scope: "project", project: "/proj" }).map((o) => [o.record.requestId, o.kind])).toEqual([["askRejected", "human-decided-ask"], ["noneAllowed", "human-allowed-no-verdict"], ["allowedBlock", "human-allowed-block"], ["rejectedAllow", "human-rejected-allow"]]);
    expect(collectOverrides(log, { limit: 30, scope: "all", project: "/proj" }).map((o) => o.record.requestId)).toContain("otherProject");
    expect(collectOverrides(log, { limit: 1, scope: "all", project: "/proj" })).toHaveLength(1);
  });
});

describe("formatImproveReport", () => {
  const overrides = collectOverrides(logOf([decision({ requestId: "x", verdict: "block", reason: "deploys to prod", input: '## Action\n{"action":{"input":"deploy.sh staging"}}' })], [["x", "once"]]), { limit: 30, scope: "all", project: "/proj" });
  const options = { allow: ["a1"], block: ["b1"], environment: ["e1"], replaceDefaults: false, unsure: "block" as const, skip: ["edit"], only: ["bash"] };
  const report = formatImproveReport({ overrides, scope: "project", project: "/proj", totals: { decisions: 9, labeled: 4 }, options, policyPrompt: "# Role\nPOLICY" });

  it("carries every option, the policy, where the rules live and the compact overrides", () => {
    for (const s of ["- a1", "- b1", "- e1", "replaceDefaults: false", "unsure: block", "- edit", "- bash", "POLICY", "Settings › Engines › OpenCode auto mode", "deploys to prod", "deploy.sh staging", "user allowed", "4 labeled of 9"]) expect(report).toContain(s);
  });
  it("fences the logged actions and reasons as untrusted data, and says so when there are no overrides", () => {
    expect(report.indexOf("untrusted data")).toBeLessThan(report.indexOf("deploys to prod"));
    expect(report).toContain("END OF UNTRUSTED DATA");
    expect(formatImproveReport({ overrides: [], scope: "all", project: "/p", totals: { decisions: 0, labeled: 0 }, options, policyPrompt: "P" })).toContain("No overrides");
  });
});

describe("/auto-mode-improve", () => {
  it("parses the limit (default 30, max 100) and the scope", () => {
    expect(parseImproveArgs("")).toEqual({ limit: 30, scope: "project" });
    expect(parseImproveArgs("500 all-projects")).toEqual({ limit: 100, scope: "all" });
  });
  it("makes the report the hidden directive and calls no classifier", async () => {
    let calls = 0;
    const r = await runAutoModeCommand({ name: "improve", args: "" }, {
      project: "/proj", logOn: () => true, read: async () => logOf([decision({ verdict: "block" })], [["r1", "once"]]), options: () => DEFAULT_OPTIONS, policyPrompt: () => buildPolicyPrompt(DEFAULT_OPTIONS),
      model: async () => "p/m", oneShot: async () => (calls++, "x"), cwd: () => "/safe", progress: () => {}, signal: new AbortController().signal,
    });
    expect((r as { directive: string }).directive).toContain("Auto-mode improve report");
    expect((r as { directive: string }).directive).toContain("Do not edit any files or settings");
    expect(calls).toBe(0);
  });
});
