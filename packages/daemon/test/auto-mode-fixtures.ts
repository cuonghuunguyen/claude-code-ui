import type { DecisionRecord } from "../src/auto-mode-log.ts";

export const decision = (over: Partial<DecisionRecord> = {}): DecisionRecord => ({
  v: 1, kind: "decision", at: "2026-01-01T00:00:00.000Z", requestId: "r1", sessionId: "s", ocSession: "o", engine: "opencode", project: "/proj", permission: "bash", patterns: ["ls"], tool: "Bash",
  policyHash: "h", verdict: "allow", reason: "", ms: 5, input: "## Transcript\n{}\n\n## Action\n{}", ...over,
});
