// @module-tag user-visible
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { getSessionInfo, getSessionMessages } from "@anthropic-ai/claude-agent-sdk";
import { transcriptFile } from "./claude-catalogue.ts";
import type { SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { claudeDigestEvents, inPlaceRows } from "./quick-compact-claude.ts";

const row = (type: "user" | "assistant", content: unknown, more: object = {}) => ({ type, uuid: "u", session_id: "s", parent_tool_use_id: null, parent_agent_id: null, message: { role: type, content }, ...more }) as unknown as SessionMessage;

describe("quick compact, Claude", () => {
  it("digests the SDK main chain: summary as earlier, no meta, no subagent rows", () => {
    const main = [
      row("user", "SUMMARY TEXT", { isCompactSummary: true }),
      row("user", "<system-reminder>x</system-reminder>meta", { is_meta: true }),
      row("user", "do it"),
      row("assistant", [{ type: "text", text: "sure" }, { type: "tool_use", id: "t1", name: "Bash", input: { command: "echo hi" } }]),
      row("assistant", [{ type: "text", text: "SUBAGENT" }], { parent_tool_use_id: "t9" }),
      row("user", [{ type: "tool_result", tool_use_id: "t1", content: "hi", is_error: false }]),
    ];
    const { earlier, events } = claudeDigestEvents(main);
    expect(earlier).toBe("SUMMARY TEXT");
    expect(events).toEqual([{ kind: "user", text: "do it" }, { kind: "assistant", text: "sure" }, { kind: "tool", name: "Bash", input: { command: "echo hi" }, out: "hi", err: false }]);
  });
});

describe("quick compact in place rows", () => {
  it("are the CLI's /compact rows: boundary cut from the chain, summary under it, ack under the summary", () => {
    let n = 0;
    const r = inPlaceRows({ id: "s", cwd: "/p", lastUuid: "last", digest: "DIGEST", preTokens: 1234, now: new Date(0), uuid: () => `id-${++n}` });
    const lines = r.text.trim().split("\n").map((l) => JSON.parse(l));
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ type: "system", subtype: "compact_boundary", parentUuid: null, logicalParentUuid: "last", uuid: r.boundary, sessionId: "s", compactMetadata: { trigger: "manual", preTokens: 1234 } });
    expect(lines[1]).toMatchObject({ type: "user", parentUuid: r.boundary, uuid: r.summary, isCompactSummary: true, isVisibleInTranscriptOnly: true, message: { role: "user", content: "DIGEST" } });
    expect(lines[2]).toMatchObject({ type: "assistant", parentUuid: r.summary, uuid: r.ack, message: { model: "<synthetic>" } });
  });

  it("the SDK reads the session from the summary on, earlier rows cut", async () => {
    const config = mkdtempSync(join(tmpdir(), "qc-place-"));
    const prev = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = config;
    try {
      const cwd = join(config, "proj");
      const id = "11111111-2222-4333-8444-666666666666";
      const file = transcriptFile(join(config, "projects"), cwd, id);
      mkdirSync(dirname(file), { recursive: true });
      const base = { isSidechain: false, userType: "external", cwd, sessionId: id };
      const old = [
        { parentUuid: null, ...base, type: "user", uuid: "u1", timestamp: new Date(0).toISOString(), message: { role: "user", content: "OLD PROMPT" } },
        { parentUuid: "u1", ...base, type: "assistant", uuid: "a1", timestamp: new Date(1).toISOString(), message: { id: "m1", model: "x", role: "assistant", type: "message", content: [{ type: "text", text: "OLD REPLY" }] } },
      ];
      writeFileSync(file, old.map((r) => `${JSON.stringify(r)}\n`).join(""));
      appendFileSync(file, inPlaceRows({ id, cwd, lastUuid: "a1", digest: "DIGEST", preTokens: 5, now: new Date(10) }).text);
      const main = (await getSessionMessages(id, { dir: cwd })) as unknown as { type: string; message: { content: unknown } }[];
      expect(JSON.stringify(main)).not.toContain("OLD");
      expect(main[0]).toMatchObject({ type: "user", isCompactSummary: true, message: { content: "DIGEST" } });
      expect(main.at(-1)?.type).toBe("assistant");
    } finally {
      if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = prev;
    }
  });
});

describe("transcript location of a long project path", () => {
  it("is where the SDK looks for a cwd over 200 encoded characters", async () => {
    const config = mkdtempSync(join(tmpdir(), "qc-long-"));
    const prev = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = config;
    try {
      const cwd = join(config, ...Array.from({ length: 12 }, (_, i) => `a-long-folder-name-${i}-${"x".repeat(12)}`));
      expect(cwd.replace(/[^a-zA-Z0-9]/g, "-").length).toBeGreaterThan(200);
      const id = "11111111-2222-4333-8444-555555555555";
      const file = transcriptFile(join(config, "projects"), cwd, id);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify({ parentUuid: null, isSidechain: false, cwd, sessionId: id, type: "user", uuid: "u1", timestamp: new Date(0).toISOString(), message: { role: "user", content: "hello" } })}\n${inPlaceRows({ id, cwd, lastUuid: "u1", digest: "DIGEST", preTokens: 1, now: new Date(1) }).text}`);
      expect((await getSessionInfo(id, { dir: cwd }))?.sessionId).toBe(id);
    } finally {
      if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = prev;
    }
  });
});
