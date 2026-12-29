// @module-tag contract
// The permission modes of a Codex session as Codex parameters (docs/spec.md "Codex engine"): what a mode allows is decided only here.
import { describe, expect, it } from "vitest";
import type { PermissionMode } from "@claude-ui/protocol";
import { CODEX_MODES, policyOf, START_POLICY, toolVerdict, verdictOf } from "../src/codex-modes.ts";

const workspace = { type: "workspaceWrite", writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false };
const readOnly = { type: "readOnly", networkAccess: false };

describe("Codex permission modes", () => {
  it.each([
    ["default", "untrusted", workspace, "user", "default"],
    ["acceptEdits", "on-request", workspace, "user", "default"],
    ["plan", "on-request", readOnly, "user", "plan"],
    ["dontAsk", "on-request", readOnly, "user", "default"],
    ["auto", "on-request", workspace, "auto_review", "default"],
    ["bypassPermissions", "on-request", { type: "dangerFullAccess" }, "user", "default"],
  ])("%s sends the complete policy", (mode, approvalPolicy, sandboxPolicy, approvalsReviewer, collaboration) => {
    expect(policyOf(mode as PermissionMode, "m", "high")).toEqual({
      approvalPolicy,
      sandboxPolicy,
      approvalsReviewer,
      model: "m",
      collaborationMode: { mode: collaboration, settings: { model: "m", reasoning_effort: "high", developer_instructions: null } },
    });
  });

  it("no mode uses approval policy never, and a thread starts read-only and asks the user", () => {
    for (const mode of CODEX_MODES) expect(policyOf(mode, "m", null).approvalPolicy).not.toBe("never");
    expect(START_POLICY).toEqual({ sandbox: "read-only", approvalPolicy: "on-request", approvalsReviewer: "user" });
  });

  it("an unknown mode throws", () => {
    expect(() => policyOf("config", "m", null)).toThrow("config");
    expect(() => policyOf("yolo" as PermissionMode, "m", null)).toThrow("yolo");
  });

  it("a daemon tool runs, asks or is declined by the stricter of both modes", () => {
    const width = ["accept", "ask", "decline"];
    const table = { read: {}, act: { plan: "ask", dontAsk: "decline" }, ask: { default: "ask", acceptEdits: "ask", auto: "ask", plan: "ask", dontAsk: "decline" }, always: { default: "ask", acceptEdits: "ask", auto: "ask", plan: "ask", dontAsk: "decline", bypassPermissions: "ask" } } as const;
    for (const [cls, row] of Object.entries(table) as [keyof typeof table, Partial<Record<PermissionMode, string>>][])
      for (const turn of CODEX_MODES)
        for (const now of CODEX_MODES) expect(toolVerdict(cls, turn, now), `${cls} ${turn}/${now}`).toBe(width[Math.max(...[turn, now].map((m) => width.indexOf(row[m] ?? "accept")))]);
    expect(toolVerdict("act", "yolo" as PermissionMode, "default")).toBe("ask");
  });

  it("the stricter of the turn's mode and the current mode decides", () => {
    for (const turn of CODEX_MODES)
      for (const now of CODEX_MODES) {
        const either = (m: PermissionMode) => turn === m || now === m;
        const both = turn === "bypassPermissions" && now === "bypassPermissions";
        expect(verdictOf("command", turn, now), `command ${turn}/${now}`).toBe(either("dontAsk") ? "decline" : "ask");
        expect(verdictOf("file", turn, now), `file ${turn}/${now}`).toBe(either("dontAsk") || either("plan") ? "decline" : "ask");
        expect(verdictOf("mcp", turn, now), `mcp ${turn}/${now}`).toBe(either("dontAsk") ? "decline" : both ? "accept" : "ask");
      }
  });
});
