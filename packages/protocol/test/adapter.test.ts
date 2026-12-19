// @module-tag contract
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { bashRecords, CLASSIFIER_DENIAL_PREFIX, createAdapter, imageBlock, inlineNotice, inlineNoticeText, inlineOrphan, inlinePlaceholder, type Part } from "../src/index.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l));

function run(messages: unknown[]): Part[] {
  const adapter = createAdapter();
  return messages.flatMap((m) => adapter.convert(m as never));
}

describe("adapter on recorded two-turn session", () => {
  const messages = fixture("two-turn-text.jsonl");
  const parts = run(messages);
  const texts = parts.filter((p) => p.type === "assistant_text");

  it("streams assistant_text under one stable id per text block; each update carries the full accumulated text, growing monotonically; final update per block is not streaming and equals the complete assistant message text", () => {
    {
      const ids = [...new Set(texts.map((p) => p.id))];
      expect(ids).toHaveLength(2);
      expect(texts.filter((p) => p.id === ids[0]).length).toBeGreaterThan(10);
    }
    {
      for (const id of new Set(texts.map((p) => p.id))) {
        const updates = texts.filter((p) => p.id === id);
        for (let i = 1; i < updates.length; i++) expect(updates[i]!.text.startsWith(updates[i - 1]!.text)).toBe(true);
      }
    }
    {
      const finals = messages
        .filter((m) => m.type === "assistant")
        .flatMap((m) => m.message.content.filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text));
      const lastById = new Map(texts.map((p) => [p.id, p]));
      expect([...lastById.values()].map((p) => p.text)).toEqual(finals);
      for (const p of lastById.values()) expect(p.streaming).toBe(false);
    }
  });



  it("emits one turn_result per turn with duration, tokens and cost; gives each turn its own cost (cumulative total_cost_usd); gives the same final parts when replayed without stream events (history)", () => {
    {
      const results = parts.filter((p) => p.type === "turn_result");
      expect(results).toHaveLength(2);
      expect(results[0]).toMatchObject({ type: "turn_result", isError: false, durationMs: 7131 });
      expect(results[0]!.type === "turn_result" && results[0]!.costUsd).toBeCloseTo(0.121987);
      expect(results[0]!.type === "turn_result" && results[0]!.usage.outputTokens).toBe(301);
    }
    {
      const costs = parts.flatMap((p) => (p.type === "turn_result" ? [p.costUsd] : []));
      expect(costs[1]).toBeCloseTo(0.1482896 - 0.121987);
    }
    {
      const history = run(messages.filter((m) => m.type !== "stream_event")).filter((p) => p.type === "assistant_text");
      const live = [...new Map(texts.map((p) => [p.id, p])).values()];
      expect(history).toEqual(live);
    }
  });


});

describe("adapter on user messages", () => {
  it("converts a user text message to user_text keyed by uuid; image blocks become data URL images", () => {
    const parts = run([{ type: "user", uuid: "u1", message: { role: "user", content: "hi" }, parent_tool_use_id: null }]);
    expect(parts).toEqual([{ type: "user_text", id: "u1", text: "hi", images: [] }]);
    const content = [
      { type: "text", text: "what is this?" },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } },
    ];
    const withImage = run([{ type: "user", uuid: "u2", message: { role: "user", content }, parent_tool_use_id: null }]);
    expect(withImage).toEqual([
      { type: "user_text", id: "u2", text: "what is this?", images: ["data:image/png;base64,iVBORw0KGgo="] },
    ]);
  });
});

describe("imageBlock", () => {
  it("turns an image data URL into a base64 image content block", () => {
    expect(imageBlock("data:image/jpeg;base64,/9j/4A==")).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: "/9j/4A==" },
    });
  });

  it("rejects non-image, unsupported or non-base64 data URLs", () => {
    for (const bad of ["data:text/plain;base64,aGk=", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png,raw", "http://x/a.png", 42])
      expect(imageBlock(bad)).toBeUndefined();
  });
});

// Recorded: parallel Reads (ok, ok, missing file), a Bash call denied without canUseTool, summarized thinking.
describe("adapter on recorded tool session", () => {
  const messages = fixture("tools-thinking-denied.jsonl");
  const parts = run(messages);
  const last = <T extends Part["type"]>(type: T) =>
    [...new Map(parts.filter((p) => p.type === type).map((p) => [p.id, p])).values()] as Extract<Part, { type: T }>[];

  it("streams thinking under one stable id per block; tool_call goes pending -> running -> final status; emits one tool_result per call with output and isError", () => {
    {
      const thinking = parts.filter((p) => p.type === "thinking");
      const finals = last("thinking");
      expect(finals).toHaveLength(2);
      expect(thinking.filter((p) => p.id === finals[0]!.id).length).toBeGreaterThan(2);
      expect(finals[0]).toMatchObject({ streaming: false, text: expect.stringContaining("parallel"), durationMs: expect.any(Number) });
    }
    {
      const calls = parts.filter((p) => p.type === "tool_call");
      const first = calls.filter((p) => p.toolUseId === calls[0]!.toolUseId).map((p) => p.status);
      expect(first).toEqual(["pending", "running", "done"]);
      expect(last("tool_call").map((p) => [p.tool, p.status])).toEqual([
        ["Read", "done"],
        ["Read", "done"],
        ["Read", "error"],
        ["Bash", "denied"],
      ]);
      for (const p of last("tool_call")) expect(p.id).toBe(p.toolUseId);
      expect(last("tool_call")[3]!.input).toMatchObject({ command: "touch /tmp/claude-ui-gh3-probe" });
    }
    {
      const results = last("tool_result");
      expect(results.map((p) => p.isError)).toEqual([false, false, true, true]);
      expect(results[2]!.output).toMatch(/File does not exist/);
      expect(new Set(results.map((p) => p.toolUseId))).toEqual(new Set(last("tool_call").map((p) => p.toolUseId)));
    }
  });



  it("gives the same final thinking, tool and result parts when replayed without stream events (history); drops known noise instead of emitting raw parts", () => {
    {
      // Order may differ: live, a tool_call appears at its stream start, before earlier results.
      const final = (ps: Part[]) =>
        [...new Map(ps.filter((p) => ["thinking", "tool_call", "tool_result"].includes(p.type)).map((p) => [p.id, p])).values()]
          .sort((a, b) => a.id.localeCompare(b.id));
      // Thinking time comes from the stream clock: history has none.
      const noClock = (ps: Part[]) => ps.map((p) => (p.type === "thinking" ? { ...p, durationMs: undefined } : p));
      const history = final(run(messages.filter((m) => m.type !== "stream_event")));
      expect(history.filter((p) => p.type === "thinking").every((p) => !("durationMs" in p))).toBe(true);
      expect(noClock(history)).toEqual(noClock(final(parts)));
    }
    {
      expect(parts.filter((p) => p.type === "raw")).toEqual([]);
    }
  });

});

describe("adapter on interrupts", () => {
  // Recorded with SDK 0.3.285 (development-docs/GH-5/probe2.log): after interrupt() the CLI sends this user text, then an aborted result.
  const marker = (uuid: string, text: string) => ({ type: "user", uuid, message: { role: "user", content: [{ type: "text", text }] }, parent_tool_use_id: null });
  const aborted = { type: "result", uuid: "r1", subtype: "error_during_execution", terminal_reason: "aborted_tools", duration_ms: 1, total_cost_usd: 0, usage: {}, is_error: true, permission_denials: [] };

  it("turns the CLI's interrupt marker into turn_interrupted, with or without 'for tool use'", () => {
    expect(run([marker("u1", "[Request interrupted by user]"), marker("u2", "[Request interrupted by user for tool use]")])).toEqual([
      { type: "turn_interrupted", id: "u1" },
      { type: "turn_interrupted", id: "u2" },
    ]);
  });

  it("logs no turn_result for an aborted turn, but still marks denied calls", () => {
    const parts = run([
      { type: "assistant", message: { id: "m1", content: [{ type: "tool_use", id: "t1", name: "Bash", input: {} }] } },
      { ...aborted, permission_denials: [{ tool_use_id: "t1" }] },
      { ...aborted, terminal_reason: "aborted_streaming" },
    ]);
    expect(parts.map((p) => p.type)).toEqual(["tool_call", "tool_call"]);
    expect(parts.at(-1)).toMatchObject({ status: "denied" });
  });
});

describe("adapter turn cost", () => {
  const result = (uuid: string, total: number, terminal_reason = "completed") =>
    ({ type: "result", uuid, terminal_reason, duration_ms: 1, total_cost_usd: total, usage: {}, is_error: false, permission_denials: [] });
  const costs = (parts: Part[]) => parts.flatMap((p) => (p.type === "turn_result" ? [p.costUsd] : []));

  it("counts an aborted turn's spend in the base, not in the next turn; takes a lower total as a reset; has no cost for the first turn of a resumed session", () => {
    {
      expect(costs(run([result("r1", 0.1), result("r2", 0.15, "aborted_streaming"), result("r3", 0.2)]))).toEqual([0.1, expect.closeTo(0.05)]);
    }
    {
      expect(costs(run([result("r1", 0.3), result("r2", 0.02)]))).toEqual([0.3, 0.02]);
    }
    {
      const adapter = createAdapter({ resumed: true });
      expect(costs([result("r1", 0.5), result("r2", 0.6)].flatMap((m) => adapter.convert(m as never)))).toEqual([undefined, expect.closeTo(0.1)]);
    }
  });


});

describe("adapter on known SDK noise", () => {
  it("drops hook, task lifecycle, tool progress, conversation reset and title messages instead of emitting raw parts", () => {
    const noise = [
      { type: "system", subtype: "hook_started", uuid: "h1", hook_id: "k", hook_name: "SessionStart:startup", hook_event: "SessionStart" },
      { type: "system", subtype: "hook_progress", uuid: "h2", hook_id: "k", hook_name: "SessionStart:startup", hook_event: "SessionStart", stdout: "", stderr: "", output: "" },
      { type: "system", subtype: "hook_response", uuid: "h3", hook_id: "k", hook_name: "SessionStart:startup", hook_event: "SessionStart", output: "hook stdout", stdout: "hook stdout", stderr: "", outcome: "success" },
      { type: "system", subtype: "task_started", uuid: "t1", task_id: "b1", description: "sleep 1" },
      { type: "system", subtype: "task_notification", uuid: "t2", task_id: "b1", status: "completed", output_file: "", summary: "" },
      { type: "tool_progress", uuid: "p1", tool_use_id: "x", tool_name: "Bash", parent_tool_use_id: null, elapsed_time_seconds: 3 },
      { type: "system", subtype: "background_tasks_changed", uuid: "b2", tasks: [] },
      // The daemon moves the live query to the session the CLI continues in; the title comes from the session list.
      { type: "conversation_reset", new_conversation_id: "n1", trigger: "clear", user_message_uuid: "c1", uuid: "r1", session_id: "s1" },
      { type: "system", subtype: "session_title_changed", uuid: "t3", title: "x" },
    ];
    expect(run(noise)).toEqual([]);
  });

  it("drops the empty result of the CLI's task-notification turn (no tokens, no error); no 0-token turn footer", () => {
    const result = (uuid: string, input_tokens: number, output_tokens: number, total_cost_usd: number) =>
      ({ type: "result", subtype: "success", uuid, session_id: "x", is_error: false, duration_ms: 200, total_cost_usd, usage: { input_tokens, output_tokens }, permission_denials: [] });
    expect(run([result("r1", 3, 5, 0.1), result("empty", 0, 0, 0.1), result("r2", 3, 5, 0.2)]).map((p) => p.id)).toEqual(["r1", "r2"]);
  });

  const userMsg = (uuid: string, content: string) => ({ type: "user", uuid, session_id: "x", parent_tool_use_id: null, message: { role: "user", content } });

  it("renders terminal-CLI bash mode records as one bash card (command, unescaped output)", () => {
    const parts = run([userMsg("b1", "<bash-input>ls -la</bash-input>"), userMsg("b2", "<bash-stdout>a &lt;b&gt; &amp; c</bash-stdout><bash-stderr></bash-stderr>")]);
    expect(parts).toEqual([
      { type: "bash", id: "b1", command: "ls -la", stdout: "", stderr: "", status: "done" },
      { type: "bash", id: "b1", command: "ls -la", stdout: "a <b> & c", stderr: "", status: "done" },
    ]);
  });

  it("bash output with an exit code tag is an error card; stderr and exit code are optional", () => {
    const parts = run([
      userMsg("b1", "<bash-input>x</bash-input>"),
      userMsg("b2", "<bash-stdout>o</bash-stdout><bash-stderr>e</bash-stderr><bash-exit-code>2</bash-exit-code>"),
      userMsg("b3", "<bash-input>y</bash-input>"),
      userMsg("b4", "<bash-stdout>x</bash-stdout>"),
    ]);
    expect(parts[1]).toMatchObject({ status: "error", exitCode: 2, stdout: "o", stderr: "e" });
    expect(parts[3]).toMatchObject({ status: "done", stderr: "" });
  });

  it("strips the persisted-output wrapper of a long CLI bash output", () => {
    const parts = run([userMsg("b1", "<bash-input>x</bash-input>"), userMsg("b2", "<bash-stdout><persisted-output>\nPreview…\n</persisted-output></bash-stdout><bash-stderr></bash-stderr>")]);
    expect(parts[1]).toMatchObject({ stdout: "Preview…" });
  });

  it("bashRecords escapes output, not the command, adds the exit code tag only when not 0, and round-trips", () => {
    const [i, o] = bashRecords("echo '<a>'", "<a> & b", "", 0);
    expect(i).toBe("<bash-input>echo '<a>'</bash-input>");
    expect(o).not.toContain("exit-code");
    const [, o2] = bashRecords("x", "s", "e", 3);
    expect(o2).toContain("<bash-exit-code>3</bash-exit-code>");
    expect(run([userMsg("b1", i), userMsg("b2", o)])[1]).toMatchObject({ command: "echo '<a>'", stdout: "<a> & b", status: "done" });
  });

  it("GH-771: a bash mode part id is the uuid of the first appended record, so live and restored ids agree", () => {
    // claude-engine appends the records with uuids [id, outId], the live part has `id`.
    const id = "11111111-1111-4111-8111-111111111111";
    const outId = "22222222-2222-4222-8222-222222222222";
    const [i, o] = bashRecords("echo hi", "hi", "", 0);
    const restored = run([userMsg(id, i), userMsg(outId, o)]);
    expect(restored.map((p) => p.id)).toEqual([id, id]);
    expect(restored[1]).toMatchObject({ type: "bash", id, stdout: "hi" });
  });

  it("a killed command's records restore as a stopped card; output with a closing tag round-trips", () => {
    const [i, o] = bashRecords("sleep 30", "part </bash-stdout><bash-stderr>x", "Stopped by user", 143);
    const card = run([userMsg("b1", i), userMsg("b2", o)])[1];
    expect(card).toMatchObject({ status: "stopped", exitCode: 143, stdout: "part </bash-stdout><bash-stderr>x", stderr: "Stopped by user" });
    const [, t] = bashRecords("x", "", "Timed out after 600 s", 143);
    expect(run([userMsg("b1", "<bash-input>x</bash-input>"), userMsg("b2", t)])[1]).toMatchObject({ status: "stopped" });
  });

  it("the stopped marker alone (exit code below 128) is no stopped card", () => {
    const [i, o] = bashRecords("echo", "", "Stopped by user", 1);
    expect(run([userMsg("b1", i), userMsg("b2", o)])[1]).toMatchObject({ status: "error" });
  });

  it.each([
    ["a shouldQuery:false append (non-zero saved total)", 1.23],
    ["a /clear (the cost total of a restored session is unknown)", 0],
  ])("drops the empty result of %s in a resumed adapter", (_what, total_cost_usd) => {
    const adapter = createAdapter({ resumed: true });
    const result = { type: "result", subtype: "success", uuid: "c", session_id: "x", is_error: false, duration_ms: 1, total_cost_usd, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] };
    expect(adapter.convert(result as never)).toEqual([]);
  });

  it("drops the CLI's echo of a model switch; the session_model part shows it", () => {
    const echo = { type: "user", uuid: "e1", message: { role: "user", content: "<local-command-stdout>Set model to `sonnet (claude-sonnet-5-5)`</local-command-stdout>" }, parent_tool_use_id: null };
    // In a transcript the switch is also recorded as the /model command.
    const command = { ...echo, uuid: "e2", message: { role: "user", content: "<command-name>/model</command-name>\n            <command-message>model</command-message>\n            <command-args>haiku</command-args>" } };
    expect(run([echo, command])).toEqual([]);
  });
});

describe("adapter on the CLI's synthetic nudge (SDK 0.3.285)", () => {
  const nudge = "[Your previous response had no visible output. Please continue and produce a user-visible response.]";

  it("drops it: it is no user input", () => {
    const plain = { type: "user", uuid: "y1", message: { role: "user", content: nudge }, parent_tool_use_id: null };
    const flagged = { type: "user", uuid: "y2", isSynthetic: true, message: { role: "user", content: [{ type: "text", text: "other CLI text" }] }, parent_tool_use_id: null };
    const meta = { ...plain, uuid: "y3", isMeta: true, message: { role: "user", content: "skill body" } };
    expect(run([plain, flagged, meta])).toEqual([]);
  });

  it("drops a subagent hand-back the CLI queued while a turn ran: getSessionMessages() flags it is_meta (GH-61)", { tags: ["regression"] }, () => {
    // Record of transcript 2b1645ed (Windows CLI, GH-50 acceptance): the queued_command attachment as getSessionMessages() returns it.
    const handBack = {
      type: "user",
      uuid: "46da4163-099a-495b-9543-fc42dbed1514",
      message: { role: "user", content: '<agent-message from="a82d4b32ad0cb23e0">\n[Subagent hand-back] The text below is the final report of a subagent this session delegated to. The report follows:\n  hi\n</agent-message>' },
      parent_tool_use_id: null,
      parent_agent_id: null,
      is_meta: true,
      isQueuedCommand: true,
      origin: { kind: "peer", from: "a82d4b32ad0cb23e0", senderTaskId: "a82d4b32ad0cb23e0", body: "[Subagent hand-back] ...", handback: true },
    };
    expect(run([handBack])).toEqual([]);
    // A prompt the user queued while a turn ran (no is_meta) stays a prompt.
    const queued = { ...handBack, uuid: "q1", is_meta: undefined, origin: undefined, message: { role: "user", content: "also do this" } };
    expect(run([queued]).map((p) => p.type)).toEqual(["user_text"]);
  });

  it("keeps the tool results of a synthetic message", () => {
    const m = { type: "user", uuid: "y4", isSynthetic: true, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] }, parent_tool_use_id: null };
    expect(run([m]).map((p) => p.type)).toContain("tool_result");
  });
});

describe("adapter on CLI markup in a transcript (getSessionMessages, SDK 0.3.285)", () => {
  const user = (uuid: string, content: string) => ({ type: "user", uuid, message: { role: "user", content }, parent_tool_use_id: null });
  const texts = (parts: Part[]) => parts.map((p) => (p.type === "user_text" ? p.text : p.type));

  it("shows a slash command record as the prompt the user typed, as live", () => {
    const skill = user("c1", "<command-message>tester-hi</command-message>\n<command-name>/tester-hi</command-name>\n<command-args>Alice</command-args>");
    const noArgs = user("c2", "<command-message>tester-skill</command-message>\n<command-name>/tester-skill</command-name>");
    const local = user("c3", "<command-name>/context</command-name>\n            <command-message>context</command-message>\n            <command-args></command-args>");
    expect(texts(run([skill, noArgs, local]))).toEqual(["/tester-hi Alice", "/tester-skill", "/context"]);
  });

  it("drops local command output and background task notifications, which live are no user message", () => {
    const stdout = user("s1", "<local-command-stdout>\u001b[2mCompacted (ctrl+o to see full summary)\u001b[22m</local-command-stdout>");
    const stderr = user("s2", "<local-command-stderr>Error: nope</local-command-stderr>");
    const notification = user("n1", "<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>");
    expect(run([stdout, stderr, notification])).toEqual([]);
  });

  it("drops the /clear record that opens a cleared session's transcript: its timeline starts empty, as the VS Code extension shows it", () => {
    // First chain message of the new transcript after /clear (development-docs/GH-52/probe-msgs.log); /reset and /new are its aliases.
    const record = (name: string) => user(name, `<command-name>/${name}</command-name>\n            <command-message>${name}</command-message>\n            <command-args></command-args>`);
    expect(run([record("clear"), record("reset"), record("new")])).toEqual([]);
  });

  it("keeps a prompt that only mentions the markup", () => {
    expect(texts(run([user("p1", "what does <command-name> mean?")]))).toEqual(["what does <command-name> mean?"]);
  });
});

describe("adapter on unknown messages", () => {
  it("a prompt_suggestion message becomes the prompt_suggestion head part, not a raw part (GH-305)", { tags: ["regression"] }, () => {
    expect(run([{ type: "prompt_suggestion", suggestion: "run the tests", uuid: "p1", session_id: "s" }])).toEqual([{ type: "prompt_suggestion", id: "prompt_suggestion", text: "run the tests" }]);
  });

  it("wraps an unknown SDK message in a raw part keyed by uuid", () => {
    const m = { type: "system", subtype: "some_future_subtype", uuid: "c1" };
    expect(run([m])).toEqual([{ type: "raw", id: "c1", message: m }]);
  });

  it("turns informational and refusal fallback notices into notice parts as Claude Code shows them; per-turn effort changes are hidden", () => {
    // Shapes from session f89b1df5 (development-docs/GH-37, CLI 2.1.285); per_turn_effort_changed came with them (no SDK type yet).
    const parts = run([
      { type: "system", subtype: "informational", uuid: "i1", level: "notice", content: "Opus 5.5's safeguards stopped the response above · continuing once with that noted" },
      { type: "system", subtype: "informational", uuid: "i2", level: "info", content: "transcript-only line" },
      { type: "system", subtype: "informational", uuid: "i3", level: "warning", content: "Stop hook denied continuation" },
      { type: "system", subtype: "model_refusal_fallback", uuid: "f1", direction: "retry", content: "Opus 4.8 is answering instead" },
      { type: "system", subtype: "model_refusal_no_fallback", uuid: "f2", content: "Opus 5.5 declined to answer" },
      { type: "system", subtype: "per_turn_effort_changed", uuid: "e1" },
    ]);
    expect(parts).toEqual([
      { type: "notice", id: "i1", level: "notice", text: "Opus 5.5's safeguards stopped the response above · continuing once with that noted" },
      { type: "notice", id: "i3", level: "warning", text: "Stop hook denied continuation" },
      { type: "notice", id: "f1", level: "warning", text: "Opus 4.8 is answering instead" },
      { type: "notice", id: "f2", level: "warning", text: "Opus 5.5 declined to answer" },
    ]);
  });

  it("retracts the parts of the messages a refusal fallback names in retracted_message_uuids; unknown uuids are ignored", () => {
    const parts = run([
      { type: "assistant", uuid: "a1", message: { id: "m1", content: [{ type: "text", text: "partial" }] } },
      { type: "assistant", uuid: "a2", message: { id: "m1", content: [{ type: "tool_use", id: "t1", name: "Bash", input: {} }] } },
      { type: "user", uuid: "u1", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "tombstone" }] } },
      { type: "system", subtype: "model_refusal_fallback", uuid: "f1", direction: "retry", content: "Opus 4.8 is answering instead", retracted_message_uuids: ["a1", "a2", "u1", "gone"] },
      { type: "system", subtype: "model_refusal_fallback", uuid: "f2", direction: "retry", content: "again", retracted_message_uuids: ["gone"] },
    ]);
    expect(parts.slice(-3)).toEqual([
      { type: "notice", id: "f1", level: "warning", text: "Opus 4.8 is answering instead" },
      { type: "retract", id: "f1:retract", partIds: ["m1:0", "t1", "t1:result"] },
      { type: "notice", id: "f2", level: "warning", text: "again" },
    ]);
  });

  it("keeps one notice line per tool call for progress notices with a tool_use_id, the latest text", () => {
    // SDKInformationalMessage.tool_use_id "dedupes progress messages for the same tool use" (SDK 0.3.285).
    const parts = run([
      { type: "system", subtype: "informational", uuid: "p1", level: "notice", tool_use_id: "t1", content: "Downloading 10%" },
      { type: "system", subtype: "informational", uuid: "p2", level: "notice", tool_use_id: "t1", content: "Downloading 90%" },
    ]);
    expect(new Map(parts.map((p) => [p.id, p]))).toEqual(new Map([["t1:notice", { type: "notice", id: "t1:notice", level: "notice", text: "Downloading 90%" }]]));
  });

  it("marks a call denied from result.permission_denials", () => {
    const parts = run([
      { type: "assistant", message: { id: "m1", content: [{ type: "tool_use", id: "t1", name: "Write", input: {} }] } },
      { type: "result", uuid: "r1", duration_ms: 1, total_cost_usd: 0, usage: {}, is_error: false, permission_denials: [{ tool_use_id: "t1" }] },
    ]);
    expect(parts.filter((p) => p.type === "tool_call").map((p) => p.status)).toEqual(["running", "denied"]);
  });
});

describe("auto mode denial (GH-711)", () => {
  const bash = (id = "t1", parent: string | null = null) =>
    ({ type: "assistant", parent_tool_use_id: parent, message: { id: `m-${id}`, content: [{ type: "tool_use", id, name: "Bash", input: { command: "git push --force" } }] } }) as never;
  const denial = (extra: object = {}) =>
    ({ type: "system", subtype: "permission_denied", tool_name: "Bash", tool_use_id: "t1", decision_reason_type: "classifier", decision_reason: "[Git Destructive]", ...extra }) as never;
  const errResult = (text: string, id = "t1", parent: string | null = null) =>
    ({ type: "user", parent_tool_use_id: parent, message: { content: [{ type: "tool_result", tool_use_id: id, is_error: true, content: text }] } }) as never;
  const callOf = (parts: Part[]) => parts.filter((p) => p.type === "tool_call").at(-1) as Extract<Part, { type: "tool_call" }>;

  it("a classifier permission_denied marks the call denied with its reason and the rule of the call; the error result keeps both", () => {
    const a = createAdapter();
    a.convert(bash());
    const denied = callOf(a.convert(denial()));
    expect(denied).toMatchObject({ status: "denied", denial: { by: "classifier", reason: "[Git Destructive]" } });
    expect(denied.denial).toEqual({ by: "classifier", reason: "[Git Destructive]", rule: "Bash(git push --force)" });
    expect(a.convert(errResult(`${CLASSIFIER_DENIAL_PREFIX} Reason: [Git Destructive].`)).filter((p) => p.type === "tool_call")).toEqual([]);
    expect(a.allowRetry("t1")?.call.denial).toMatchObject({ reason: "[Git Destructive]" });
  });

  it("a denial before its tool_use still lands on the call", () => {
    const a = createAdapter();
    a.convert(denial());
    expect(callOf(a.convert(bash()))).toMatchObject({ status: "denied", denial: { by: "classifier", reason: "[Git Destructive]", rule: "Bash(git push --force)" } });
  });

  it("rule and mode denials have no denial field", () => {
    for (const type of ["rule", "mode"]) {
      const a = createAdapter();
      a.convert(bash());
      const call = callOf(a.convert(denial({ decision_reason_type: type })));
      expect(call.status).toBe("denied");
      expect(call.denial).toBeUndefined();
    }
  });

  it("a subagent's call (agent_id, or a parent) has no denial field", () => {
    const a = createAdapter();
    a.convert(bash());
    expect(callOf(a.convert(denial({ agent_id: "sub1" }))).denial).toBeUndefined();
    const b = createAdapter();
    b.convert(bash("t1", "agent1"));
    const call = callOf(b.convert(denial()));
    expect(call.status).toBe("denied");
    expect(call.denial).toBeUndefined();
  });

  it("restore: an error result with the classifier text (no permission_denied entry) is denied with the parsed reason and the rule of the call", () => {
    const a = createAdapter();
    a.convert(bash());
    expect(callOf(a.convert(errResult(`${CLASSIFIER_DENIAL_PREFIX} Reason: [Git Destructive]. Try something else.`)))).toMatchObject({ status: "denied", denial: { by: "classifier", reason: "[Git Destructive]" } });
    const b = createAdapter();
    b.convert(bash());
    expect(callOf(b.convert(errResult(`${CLASSIFIER_DENIAL_PREFIX} Reason: [X].`))).denial?.rule).toBe("Bash(git push --force)");
  });

  it("restore: no bracketed reason -> denial without reason; a plain error stays error; a subagent's stays denied-less", () => {
    const a = createAdapter();
    a.convert(bash());
    const call = callOf(a.convert(errResult(`${CLASSIFIER_DENIAL_PREFIX} Reason: unclear.`)));
    expect(call).toMatchObject({ status: "denied", denial: { by: "classifier" } });
    expect(call.denial?.reason).toBeUndefined();
    const b = createAdapter();
    b.convert(bash());
    expect(callOf(b.convert(errResult("boom"))).status).toBe("error");
    const c = createAdapter();
    c.convert(bash("t1", "agent1"));
    expect(callOf(c.convert(errResult(`${CLASSIFIER_DENIAL_PREFIX} Reason: [X].`, "t1", "agent1"))).denial).toBeUndefined();
  });

  it("allowRetry returns the call once and marks the part allowed; unknown, non-classifier and repeated ids give undefined", () => {
    const a = createAdapter();
    a.convert(bash());
    a.convert(denial());
    expect(a.allowRetry("nope")).toBeUndefined();
    const r = a.allowRetry("t1")!;
    expect(r.call).toMatchObject({ tool: "Bash", input: { command: "git push --force" } });
    expect(r.parts).toEqual([expect.objectContaining({ id: "t1", status: "denied", denial: { by: "classifier", reason: "[Git Destructive]", rule: "Bash(git push --force)", allowed: true } })]);
    expect(a.allowRetry("t1")).toBeUndefined();
    const b = createAdapter();
    b.convert(bash());
    b.convert(denial({ decision_reason_type: "rule" }));
    expect(b.allowRetry("t1")).toBeUndefined();
  });
});

describe("adapter Always allow (GH-756)", () => {
  const bash = (id = "t1", command = "git push --force", name = "Bash", input: unknown = { command }) =>
    ({ type: "assistant", parent_tool_use_id: null, message: { id: `m-${id}`, content: [{ type: "tool_use", id, name, input }] } }) as never;
  const denial = (id = "t1") =>
    ({ type: "system", subtype: "permission_denied", tool_use_id: id, decision_reason_type: "classifier", decision_reason: "[Git Destructive]" }) as never;
  const callOf = (parts: Part[]) => parts.filter((p) => p.type === "tool_call").at(-1) as Extract<Part, { type: "tool_call" }>;

  it("a Monitor call has no rule", () => {
    const a = createAdapter();
    a.convert(bash("t1", "", "Monitor", { command: "x" }));
    expect(callOf(a.convert(denial())).denial).toEqual({ by: "classifier", reason: "[Git Destructive]" });
  });

  it("deniedCall marks nothing; allowRetry with a scope sets allowed and always", () => {
    const a = createAdapter();
    a.convert(bash());
    a.convert(denial());
    expect(a.deniedCall("t1")?.denial?.allowed).toBeUndefined();
    expect(a.deniedCall("t1")).toBeDefined();
    expect(a.deniedCall("nope")).toBeUndefined();
    expect(a.allowRetry("t1", "local")?.call.denial).toMatchObject({ allowed: true, always: "local", rule: "Bash(git push --force)" });
    expect(a.deniedCall("t1")).toBeUndefined();
  });
});

describe("adapter commands", () => {
  const cmd = (name: string, argumentHint = "") => ({ name, description: `${name} desc`, argumentHint });
  const init = (terminal?: string[]) => ({ type: "system", subtype: "init", terminal_slash_commands: terminal }) as never;
  const changed = (names: string[]) => ({ type: "system", subtype: "commands_changed", commands: names.map((n) => cmd(n)) }) as never;
  const names = (parts: Part[]) => parts.flatMap((p) => (p.type === "commands" ? [p.commands.map((c) => c.name)] : []));

  it("turns the supportedCommands() list into a commands part with name, description, argument hint, aliases", () => {
    const parts = createAdapter().commands([{ ...cmd("review", "<pr>"), builtin: true, aliases: ["r"] }]);
    expect(parts).toEqual([{ type: "commands", id: "commands", commands: [{ ...cmd("review", "<pr>"), aliases: ["r"] }] }]);
  });

  it("keeps one row per name, the builtin one, when rows share a name", () => {
    const parts = createAdapter().commands([cmd("init"), { ...cmd("init", "<builtin>"), builtin: true }, cmd("x")]);
    expect(parts[0]!.type === "commands" && parts[0]!.commands).toEqual([cmd("init", "<builtin>"), cmd("x")]);
  });

  it("replaces the list on system/commands_changed", () => {
    const a = createAdapter();
    a.commands([cmd("a")]);
    expect(names(a.convert(changed(["b", "c"])))).toEqual([["b", "c"]]);
  });

  it("hides known terminal-only commands before system/init arrives (it comes only after the first prompt)", () => {
    const a = createAdapter();
    const list = ["doctor", "color", "focus", "reload-plugins", "review"].map((n) => cmd(n));
    expect(names(a.commands(list))).toEqual([["review"]]);
  });

  it("system/init replaces the fallback terminal-only set, re-emitting the known list", () => {
    const a = createAdapter();
    expect(names(a.commands([cmd("doctor"), cmd("review"), cmd("x-term")]))).toEqual([["review", "x-term"]]);
    expect(names(a.convert(init(["x-term", "focus"])))).toEqual([["doctor", "review"]]);
    expect(names(a.convert(changed(["focus", "skill-x"])))).toEqual([["skill-x"]]);
  });

  it("emits nothing on system/init before any list is known", () => {
    expect(createAdapter().convert(init(["doctor"]))).toEqual([]);
  });
});

// Recorded with forwardSubagentText and TodoWrite enabled: TodoWrite, a foreground Agent that Reads a file, Edit, Write.
describe("adapter on recorded edit/todo/subagent session", () => {
  const messages = fixture("edit-todo-subagent.jsonl");
  const parts = run(messages);
  const agentId = messages.find((m) => m.type === "system" && m.subtype === "task_started").tool_use_id as string;

  it("turns each top-level TodoWrite into a todo_update; turns the Agent call into a subagent part that ends done; tags the subagent's own messages with parentId, and nothing else", () => {
    {
      const todos = parts.filter((p) => p.type === "todo_update");
      expect(todos.map((p) => p.items.map((i) => i.status))).toEqual([
        ["in_progress", "pending"],
        ["completed", "in_progress"],
        ["completed", "completed"],
      ]);
      expect(todos[0]!.items[0]).toEqual({ content: "Inspect value.ts", status: "in_progress", activeForm: "Inspecting value.ts" });
    }
    {
      const subs = parts.filter((p) => p.type === "subagent");
      expect(parts.some((p) => p.type === "tool_call" && p.id === agentId)).toBe(false);
      expect(subs.map((p) => p.status)).toEqual(["pending", "running", "done"]);
      expect(subs.at(-1)).toMatchObject({ id: agentId, toolUseId: agentId, description: "Inspect value.ts" });
    }
    {
      const children = parts.filter((p) => p.parentId === agentId);
      expect(new Set(children.map((p) => p.type))).toEqual(
        new Set(["user_text", "tool_call", "tool_result", "thinking", "assistant_text"]),
      );
      expect(children.filter((p) => p.type === "tool_call").at(-1)).toMatchObject({ tool: "Read", status: "done" });
      expect(parts.filter((p) => p.parentId && p.parentId !== agentId)).toEqual([]);
      expect(parts.find((p) => p.type === "tool_result" && p.toolUseId === agentId)?.parentId).toBeUndefined();
    }
  });



  it("keeps Edit and Write inputs on their tool_call for the diff; drops task lifecycle messages instead of emitting raw parts; puts the file before the first Edit/Write of a path on its tool_result", () => {
    {
      const calls = new Map(parts.flatMap((p) => (p.type === "tool_call" ? [[p.tool, p] as const] : [])));
      expect(calls.get("Edit")!.input).toMatchObject({ old_string: "const b = 2;", new_string: "const b = 3;" });
      expect(calls.get("Write")!.input).toMatchObject({ content: "hello\nworld\n" });
    }
    {
      expect(parts.filter((p) => p.type === "raw")).toEqual([]);
    }
    {
      const tool = new Map(parts.flatMap((p) => (p.type === "tool_call" ? [[p.toolUseId, p.tool] as const] : [])));
      const originals = parts.flatMap((p) => (p.type === "tool_result" && "original" in p ? [[tool.get(p.toolUseId), p.original] as const] : []));
      expect(originals).toEqual([
        ["Edit", "const a = 1;\nconst b = 2;\nexport { a, b };\n"],
        ["Write", null],
      ]);
    }
  });


});

// Live SDK 0.3.285 messages (development-docs/GH-112 probe): background run "Say hi" ends, SendMessage resumes it (task_started
// and task_notification name the SendMessage call, the run's messages the Agent call), then "Sleeper" gets a queued SendMessage.
describe("adapter on a subagent run resumed by SendMessage (GH-112)", () => {
  // The daemon drops prompt echoes (isReplay) before the adapter.
  const messages = fixture("sendmessage-resume.jsonl").filter((m) => !m.isReplay);
  const toolUse = (name: string, n = 0) =>
    messages.flatMap((m) => (m.type === "assistant" ? m.message.content.filter((b: { name?: string }) => b.name === name) : []))[n].id as string;
  const agent = toolUse("Agent");
  const send = toolUse("SendMessage");
  const queued = toolUse("SendMessage", 1);
  const adapter = createAdapter();
  const steps = messages.map((m) => adapter.convert(m as never));
  const parts = steps.flat();
  const runOf = (ps: Part[]) => ps.filter((p) => p.type === "subagent" && p.id === agent) as Extract<Part, { type: "subagent" }>[];
  const at = (pred: (m: (typeof messages)[number]) => boolean) => messages.findIndex(pred);

  it("the resumed run goes back to running without endedAt, then ends done with a later endedAt", () => {
    expect(runOf(parts).map((p) => p.status)).toEqual(["running", "done", "running", "done"]);
    const [, first, again, last] = runOf(parts);
    expect(again!.endedAt).toBeUndefined();
    expect(again!.startedAt).toBe(first!.startedAt);
    expect(last!.endedAt).toBeGreaterThanOrEqual(first!.endedAt!);
    // Running from the resume's task_started until its task_notification.
    const resumedAt = at((m) => m.subtype === "task_started" && m.tool_use_id === send);
    const endedAt = at((m) => m.subtype === "task_notification" && m.tool_use_id === send);
    expect(runOf(steps[resumedAt]!).map((p) => p.status)).toEqual(["running"]);
    expect(runOf(steps[endedAt]!).map((p) => p.status)).toEqual(["done"]);
  });

  it("the resumed run's messages nest under the Agent call", () => {
    const texts = parts.filter((p) => p.type === "assistant_text" && p.parentId === agent);
    expect(texts.map((p) => (p as { text: string }).text)).toEqual(["hi", "bye"]);
  });

  it("the SendMessage cards end done at their tool_result, resumed or queued", () => {
    for (const id of [send, queued]) {
      const card = parts.filter((p) => p.type === "tool_call" && p.id === id);
      expect(card.at(-1)).toMatchObject({ tool: "SendMessage", status: "done" });
      const result = at((m) => m.type === "user" && Array.isArray(m.message.content) && m.message.content[0]?.tool_use_id === id);
      expect(steps[result]!.filter((p) => p.id === id)).toMatchObject([{ status: "done" }]);
    }
  });

  it("restored from its transcript: the SendMessage result reopens the run, the notice naming the SendMessage call ends it", () => {
    const ts = (s: number) => new Date(Date.UTC(2026, 9, 5, 10, 0, 0) + s * 1000).toISOString();
    const user = (s: number, content: unknown) => ({ type: "user", parent_tool_use_id: null, timestamp: ts(s), message: { role: "user", content } });
    const call = (s: number, id: string, name: string, input: unknown) => ({ type: "assistant", parent_tool_use_id: null, timestamp: ts(s), message: { id: `m-${id}`, content: [{ type: "tool_use", id, name, input }] } });
    const notice = (s: number, toolUseId: string) =>
      user(s, `<task-notification>\n<task-id>a55fcae89a9186cf6</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>completed</status>\n</task-notification>`);
    const result = (s: number, id: string, text: string) => user(s, [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }]);
    const restored = createAdapter({ resumed: true });
    const out = [
      call(0, "a1", "Agent", { description: "Say hi", run_in_background: true }),
      result(1, "a1", "Async agent launched successfully.\nagentId: a55fcae89a9186cf6 (internal ID)\nThe agent is working in the background."),
      notice(3, "a1"),
      call(10, "s1", "SendMessage", { to: "a55fcae89a9186cf6", message: "reply with the word bye" }),
      result(11, "s1", '{"success":true,"message":"Resuming agent a55fcae","resumedAgentId":"a55fcae89a9186cf6"}'),
      notice(14, "s1"),
    ].flatMap((m) => restored.convert(m as never));
    expect(out.filter((p) => p.type === "subagent").map((p) => [p.status, (p as { endedAt?: number }).endedAt])).toEqual([
      ["running", undefined],
      ["done", Date.parse(ts(3))],
      ["running", undefined],
      ["done", Date.parse(ts(14))],
    ]);
    expect(out.filter((p) => p.id === "s1").at(-1)).toMatchObject({ type: "tool_call", status: "done" });
  });

  it("only a SendMessage result resumes a run, only an Agent result launches one: other tool output naming them changes nothing", () => {
    const a = createAdapter();
    const call = (id: string, name: string, input: unknown) => ({ type: "assistant", parent_tool_use_id: null, message: { id: `m-${id}`, content: [{ type: "tool_use", id, name, input }] } });
    const result = (id: string, text: string) => ({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: text }] } });
    const notice = (toolUseId: string) => ({ type: "system", subtype: "task_notification", task_id: "a55f", tool_use_id: toolUseId, status: "completed" });
    const parts = [
      call("a1", "Agent", { description: "Say hi", run_in_background: true }),
      result("a1", "Async agent launched successfully.\nagentId: a55f (internal ID)"),
      notice("a1"),
      call("b1", "Bash", { command: "cat log.json" }),
      result("b1", '{"success":true,"message":"Resuming agent a55f","resumedAgentId":"a55f"}'),
      call("g1", "Grep", { pattern: "agentId" }),
      result("g1", "Async agent launched successfully.\nagentId: zz99 (internal ID)"),
    ].flatMap((m) => a.convert(m as never));
    expect(parts.filter((p) => p.type === "subagent").at(-1)).toMatchObject({ id: "a1", status: "done" });
    expect(parts.filter((p) => p.id === "b1").at(-1)).toMatchObject({ type: "tool_call", status: "done" });
    expect(parts.filter((p) => p.id === "g1").at(-1)).toMatchObject({ type: "tool_call", status: "done" });
    expect(a.taskCall("zz99")).toBeUndefined();
  });
});

describe("adapter original file", () => {
  const edit = (id: string, file: string) => ({
    type: "assistant",
    message: { id: `m${id}`, content: [{ type: "tool_use", id, name: "Edit", input: { file_path: file, old_string: "a", new_string: "b" } }] },
  });
  const result = (id: string, originalFile: string) => ({
    type: "user",
    parent_tool_use_id: null,
    message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
    tool_use_result: { filePath: "/x", originalFile },
  });

  it("is kept only for the first change of a path", () => {
    const parts = run([edit("e1", "/x"), result("e1", "a"), edit("e2", "/x"), result("e2", "b")]);
    expect(parts.filter((p) => p.type === "tool_result").map((p) => ("original" in p ? p.original : "none"))).toEqual(["a", "none"]);
  });
});

describe("adapter on a background subagent", () => {
  const agent = { type: "assistant", message: { id: "m1", content: [{ type: "tool_use", id: "a1", name: "Agent", input: { description: "Scan" } }] } };
  const started = { type: "system", subtype: "task_started", task_id: "k1", tool_use_id: "a1", description: "Scan", is_backgrounded: true };
  const result = { type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: "a1", content: "running in the background" }] } };
  const status = (parts: Part[]) => parts.flatMap((p) => (p.type === "subagent" ? [p.status] : []));

  it("stays running after its placeholder tool_result, ends with task_notification; live: a later notification without tool_use_id (the run resumed) moves its end", () => {
    const done = { type: "system", subtype: "task_notification", task_id: "k1", tool_use_id: "a1", status: "completed" };
    expect(status(run([agent, started, result, done]))).toEqual(["running", "done"]);
    expect(status(run([agent, started, result, { ...done, status: "failed" }]))).toEqual(["running", "error"]);
    // live: a later notification without tool_use_id (the run resumed) moves its end
    const parts = run([agent, started, result, done, { ...done, tool_use_id: undefined, status: "failed" }]);
    expect(status(parts)).toEqual(["running", "done", "error"]);
  });

  // Shapes of the "Sleeper" run in development-docs/GH-36 session 4c189532 (getSessionMessages, SDK 0.3.285).
  describe("restored from its transcript (no task messages)", () => {
    const at = (s: number) => new Date(Date.UTC(2026, 9, 2, 9, 16, 5) + s * 1000).toISOString();
    const placeholder = {
      type: "user",
      parent_tool_use_id: null,
      timestamp: at(1),
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "a1", content: [{ type: "text", text: "Async agent launched successfully. (This tool result is internal metadata.)\nagentId: a6f05acc3b9960d0d (internal ID - do not mention to user.)\nThe agent is working in the background." }] }],
      },
    };
    const notice = (s: number, status: string, toolUseId = true) => ({
      type: "user",
      parent_tool_use_id: null,
      timestamp: at(s),
      message: {
        role: "user",
        content: `<task-notification>\n<task-id>a6f05acc3b9960d0d</task-id>\n${toolUseId ? "<tool-use-id>a1</tool-use-id>\n" : ""}<status>${status}</status>\n<summary>Agent "Sleeper" finished</summary>\n</task-notification>`,
      },
    });
    const restored = [{ ...agent, timestamp: at(0) }, placeholder];
    const last = (parts: Part[]) => parts.filter((p) => p.type === "subagent").at(-1) as Extract<Part, { type: "subagent" }>;

    it("stays running after its placeholder tool_result", () => {
      expect(last(run(restored)).status).toBe("running");
    });

    it("ends at its last task notification; a notice without tool-use-id finds the run by its agentId", () => {
      const parts = run([...restored, notice(88, "completed"), notice(145, "completed", false)]);
      expect(last(parts)).toMatchObject({ status: "done", endedAt: Date.parse(at(145)) });
      expect(last(parts).endedAt! - last(parts).startedAt).toBe(145_000);
    });

    it("a stopped run ends stopped, a failed run as error", () => {
      expect(last(run([...restored, notice(30, "stopped")])).status).toBe("stopped");
      // The CLI's transcript says "killed" for a stop (GH-112 probe, CLI 2.1.285).
      expect(last(run([...restored, notice(30, "killed")])).status).toBe("stopped");
      expect(last(run([...restored, notice(30, "failed")])).status).toBe("error");
    });
  });
});

describe("adapter on a compaction (shapes recorded in development-docs/FIX-C/probe-compact.log, SDK 0.3.285)", () => {
  const SUMMARY = "This session is being continued from a previous conversation that ran out of context.\n\nSummary:\n1. Primary Request";
  it("live: compact_boundary is a compaction divider, the synthetic summary after it fills that divider, not a user bubble", () => {
    const parts = run([
      { type: "system", subtype: "compact_boundary", uuid: "b1", session_id: "x", compact_metadata: { trigger: "manual", pre_tokens: 18500 } },
      { type: "user", uuid: "s1", session_id: "x", parent_tool_use_id: null, isSynthetic: true, message: { role: "user", content: SUMMARY } },
    ]);
    expect(parts).toEqual([
      { type: "compaction", id: "b1", trigger: "manual" },
      { type: "compaction", id: "b1", trigger: "manual", summary: SUMMARY },
    ]);
  });

  it("transcript: the isCompactSummary message becomes a compaction with its summary", () => {
    const parts = run([{ type: "user", uuid: "s1", session_id: "x", parent_tool_use_id: null, isCompactSummary: true, message: { role: "user", content: SUMMARY } }]);
    expect(parts).toEqual([{ type: "compaction", id: "s1", summary: SUMMARY }]);
  });
});

describe("adapter on nested subagent runs", () => {
  const agent = (id: string, parent: string | null, description: string, timestamp?: string) => ({
    type: "assistant",
    parent_tool_use_id: parent,
    ...(timestamp ? { timestamp } : {}),
    message: { id: `m${id}`, content: [{ type: "tool_use", id, name: "Agent", input: { description } }] },
  });
  const result = (id: string, parent: string | null, timestamp?: string) => ({
    type: "user",
    parent_tool_use_id: parent,
    ...(timestamp ? { timestamp } : {}),
    message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
  });
  const read = (id: string, parent: string) => ({
    type: "assistant",
    parent_tool_use_id: parent,
    message: { id: `m${id}`, content: [{ type: "tool_use", id, name: "Read", input: { file_path: "/x" } }] },
  });
  const last = (parts: Part[], id: string) => parts.filter((p) => p.id === id).at(-1);

  it("a run started inside a run has that run as parent; its child parts link to it", () => {
    const parts = run([agent("a1", null, "Outer"), agent("a2", "a1", "Inner"), read("r1", "a2"), result("r1", "a2"), result("a2", "a1"), result("a1", null)]);
    expect(last(parts, "a1")).toMatchObject({ type: "subagent", status: "done" });
    expect(last(parts, "a1")?.parentId).toBeUndefined();
    expect(last(parts, "a2")).toMatchObject({ type: "subagent", parentId: "a1", description: "Inner", status: "done" });
    expect(last(parts, "r1")).toMatchObject({ type: "tool_call", parentId: "a2", status: "done" });
  });

  it("transcript: start and end time of a run come from the message timestamps", () => {
    const parts = run([agent("a1", null, "Outer", "2026-09-30T18:21:30.000Z"), result("a1", null, "2026-09-30T18:21:42.500Z")]);
    expect(last(parts, "a1")).toMatchObject({ startedAt: Date.parse("2026-09-30T18:21:30.000Z"), endedAt: Date.parse("2026-09-30T18:21:42.500Z") });
  });

  it("live: the start time is kept from the streamed tool_use; a background run ends at its task_notification", () => {
    vi.useFakeTimers({ now: 1000 });
    try {
      const adapter = createAdapter();
      const stream = { type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "a1", name: "Agent" } } };
      adapter.convert(stream as never);
      vi.setSystemTime(2000);
      const running = adapter.convert(agent("a1", null, "Scan") as never);
      expect(running[0]).toMatchObject({ status: "running", startedAt: 1000 });
      expect(running[0]).not.toHaveProperty("endedAt");
      adapter.convert({ type: "system", subtype: "task_started", task_id: "k1", tool_use_id: "a1", description: "Scan", is_backgrounded: true } as never);
      adapter.convert(result("a1", null) as never);
      vi.setSystemTime(5000);
      const done = adapter.convert({ type: "system", subtype: "task_notification", task_id: "k1", tool_use_id: "a1", status: "stopped" } as never);
      expect(done).toEqual([expect.objectContaining({ id: "a1", status: "stopped", startedAt: 1000, endedAt: 5000 })]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ExitPlanMode with an empty input (Claude Code 2.1.294: the plan is in a plan file)", () => {
  it("planOfCall reads the plan from the newest plan-file Write before the call; the file wins over an own plan, which counts without a plan-file Write; no source gives undefined", async () => {
    const { planOfCall } = await import("../src/index.ts");
    const parts = run(fixture("plan-file-exit.jsonl"));
    const at = parts.findIndex((p) => p.type === "tool_call" && p.tool === "ExitPlanMode");
    expect(at).toBeGreaterThan(0);
    expect((parts[at] as { input: unknown }).input).toEqual({});
    expect(planOfCall(parts, at)).toContain("1. Create hello.txt with the content hi.");
    expect(planOfCall(parts, 0)).toBeUndefined();
    const own = parts.map((p, i) => (i === at ? ({ ...p, input: { plan: "own" } } as Part) : p));
    expect(planOfCall(own, at)).toContain("1. Create hello.txt with the content hi.");
    const ownOnly = own.filter((p) => !(p.type === "tool_call" && p.tool === "Write"));
    expect(planOfCall(ownOnly, ownOnly.findIndex((p) => p.type === "tool_call" && p.tool === "ExitPlanMode"))).toBe("own");
    expect(planOfCall(parts.filter((p) => !(p.type === "tool_call" && p.tool === "Write")), at - 1)).toBeUndefined();
  });

  it("planOfCall applies the later Edit and MultiEdit calls of the plan file in order and ignores other files", async () => {
    const { planOfCall } = await import("../src/index.ts");
    const parts = run(fixture("plan-file-revised.jsonl"));
    const at = parts.findIndex((p) => p.type === "tool_call" && p.tool === "ExitPlanMode");
    const plan = planOfCall(parts, at)!;
    expect(plan).toContain("# Revised plan");
    expect(plan).toContain("1. Create greeting.txt with the content hi.");
    expect(plan).toContain("3. Delete nothing.");
    expect(plan).not.toContain("WRONG");
    // An edit that did not finish does not count.
    const unfinished = parts.map((p) => (p.type === "tool_call" && p.tool === "MultiEdit" ? ({ ...p, status: "error" } as Part) : p));
    expect(planOfCall(unfinished, at)).toContain("# Plan");
    expect(planOfCall(unfinished, at)).toContain("3. Delete nothing.");
  });

  it("planOfCall: an Edit of the plan file in the same message as ExitPlanMode wins over the call's own input.plan, which the CLI read before the Edit ran", async () => {
    const { planOfCall } = await import("../src/index.ts");
    // As a view keeps them: one part per id, at its first position, in its newest version.
    const all = run(fixture("plan-file-same-message.jsonl"));
    const parts = [...new Map(all.map((p) => [p.id, p])).keys()].map((id) => [...all].reverse().find((p) => p.id === id)!);
    expect(parts.find((p) => p.type === "tool_call" && p.tool === "Edit")).toMatchObject({ status: "done" });
    const at = parts.findIndex((p) => p.type === "tool_call" && p.tool === "ExitPlanMode");
    expect((parts[at] as { input: { plan: string } }).input.plan).not.toContain("ZEBRA-7731");
    // The Edit's result after the ExitPlanMode tool_use (as the CLI sends it), and before it.
    expect(planOfCall(parts, at)).toContain("2. ZEBRA-7731 verify hello.txt.");
    const result = parts.find((p) => p.type === "tool_result" && p.toolUseId === "toolu_plan_edit")!;
    const before = [...parts.slice(0, at).filter((p) => p !== result), result, ...parts.slice(at).filter((p) => p !== result)];
    expect(planOfCall(before, at + 1)).toContain("2. ZEBRA-7731 verify hello.txt.");
    // Without planFilePath the newest plan-file Write is the file.
    const noPath = parts.map((p, i) => (i === at ? ({ ...p, input: { plan: (p as { input: { plan: string } }).input.plan } } as Part) : p));
    expect(planOfCall(noPath, at)).toContain("2. ZEBRA-7731 verify hello.txt.");
    // The Write is not in the parts (file written by an earlier session): the own plan with the Edits of the same message applied.
    const noWrite = parts.filter((p) => !(p.type === "tool_call" && p.tool === "Write"));
    expect(planOfCall(noWrite, at - 1)).toContain("2. ZEBRA-7731 verify hello.txt.");
    expect(planOfCall(noWrite, at - 1)).toContain("1. Create hello.txt with the content hi.");
    // Before the Edit's result the Edit is not applied; it is once the result is in.
    const running = parts.map((p) => (p.type === "tool_call" && p.tool === "Edit" ? ({ ...p, status: "running" } as Part) : p));
    expect(planOfCall(running, at)).not.toContain("ZEBRA-7731");
  });

  it("plan folders: the session's folders decide (CLAUDE_CONFIG_DIR, plansDirectory, Windows slashes); without them .claude/plans", async () => {
    const { isPlanPath } = await import("../src/index.ts");
    expect(isPlanPath("/home/u/.claude/plans/a.md")).toBe(true);
    expect(isPlanPath("/home/u/.claude/plans/a.txt")).toBe(false);
    expect(isPlanPath("/cfg/plans/a.md")).toBe(false);
    expect(isPlanPath("/cfg/plans/a.md", ["/cfg/plans"])).toBe(true);
    expect(isPlanPath("/home/u/.claude/plans/a.md", ["/cfg/plans"])).toBe(false);
    expect(isPlanPath("/w/proj/docs/plans/a.md", ["/w/proj/docs/plans", "/cfg/plans"])).toBe(true);
    expect(isPlanPath("/cfg/plans/sub/a.md", ["/cfg/plans"])).toBe(false);
    expect(isPlanPath("C:\\Users\\u\\.claude\\plans\\a.md", ["C:/Users/u/.claude/plans"])).toBe(true);
  });
});


describe("Bash call moved to the background (GH-440)", () => {
  const bashCall = (id = "tb1") => ({ type: "assistant", message: { id: `m-${id}`, role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command: "sleep 60" } }] } });
  const result = (id: string, content: string) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] } });
  const calls = (ps: Part[]) => ps.filter((p): p is Extract<Part, { type: "tool_call" }> => p.type === "tool_call");

  it("a foreground Bash call moved to the background stays running until its task_notification; a subagent's foreground Bash call is a foreground task, moves to the background and ends by its task_notification; a subagent's moved shell ends stopped when the subagent run ends first", () => {
    {
      const messages = fixture("bash-backgrounded.jsonl");
      const adapter = createAdapter();
      const steps = messages.map((m) => adapter.convert(m as never));
      const at = (pred: (m: (typeof messages)[number]) => boolean) => steps[messages.findIndex(pred)]!;
      const last = (ps: Part[]) => calls(ps).at(-1)!;
      expect(last(at((m) => m.subtype === "task_started"))).toMatchObject({ shell: "foreground", status: "running" });
      expect(last(at((m) => m.subtype === "task_updated" && m.patch.is_backgrounded))).toMatchObject({ shell: "background", status: "running" });
      // The placeholder tool_result keeps it running.
      expect(calls(at((m) => m.type === "user")).map((p) => p.status)).not.toContain("done");
      expect(last(at((m) => m.subtype === "task_notification"))).toMatchObject({ shell: "background", status: "done" });
    }
    {
      const messages = fixture("bash-backgrounded-subagent.jsonl");
      const adapter = createAdapter();
      const steps = messages.map((m) => adapter.convert(m as never));
      const at = (pred: (m: (typeof messages)[number]) => boolean) => steps[messages.findIndex(pred)]!;
      const last = (ps: Part[]) => calls(ps).filter((p) => p.tool === "Bash").at(-1)!;
      const agentId = steps[0]!.find((p) => p.type === "subagent")!.id;
      expect(last(at((m) => m.subtype === "task_started" && m.task_type === "local_bash"))).toMatchObject({ parentId: agentId, shell: "foreground", status: "running" });
      expect(last(at((m) => m.subtype === "task_updated"))).toMatchObject({ shell: "background", status: "running" });
      expect(calls(at((m) => m.type === "user")).map((p) => p.status)).not.toContain("done");
      expect(last(at((m) => m.subtype === "task_notification"))).toMatchObject({ parentId: agentId, shell: "background", status: "done", exitCode: 0 });
    }
    {
      const adapter = createAdapter();
      const msgs = [
        { type: "assistant", parent_tool_use_id: "ag1", message: { id: "m1", role: "assistant", content: [{ type: "tool_use", id: "tb2", name: "Bash", input: { command: "ping -c 40 127.0.0.1" } }] } },
        { type: "system", subtype: "task_started", task_id: "b2", owned_by_subagent: true, tool_use_id: "tb2", description: "x", is_backgrounded: false, task_type: "local_bash", uuid: "u1" },
        { type: "system", subtype: "task_updated", task_id: "b2", patch: { is_backgrounded: true }, uuid: "u2" },
        { type: "system", subtype: "task_notification", task_id: "b2", tool_use_id: "tb2", status: "stopped", output_file: "/tmp/b2.output", summary: "Background command \"x\" was stopped", uuid: "u3" },
      ];
      const parts = msgs.flatMap((m) => adapter.convert(m as never));
      expect(calls(parts).filter((p) => p.tool === "Bash").at(-1)).toMatchObject({ parentId: "ag1", shell: "background", status: "stopped" });
    }
  });



  it("a restored manually backgrounded Bash call is a background shell until its notification record", () => {
    const placeholder = "Command was manually backgrounded by user with ID: bg1. Output is being written to: /tmp/bg1.output. If it is still running after 30m in the background, it will be stopped and you will be notified.";
    const adapter = createAdapter();
    adapter.convert(bashCall() as never);
    const parts = adapter.convert(result("tb1", placeholder) as never);
    expect(calls(parts).at(-1)).toMatchObject({ shell: "background", status: "running" });
    expect(adapter.openCalls().map((c) => c.id)).toContain("tb1");
    const ended = adapter.convert({ type: "user", message: { role: "user", content: "<task-notification>\n<task-id>bg1</task-id>\n<tool-use-id>tb1</tool-use-id>\n<status>completed</status>\n</task-notification>" } } as never);
    expect(calls(ended).at(-1)).toMatchObject({ status: "done" });
  });

  it("a live Bash result that starts with the placeholder text ends the call; only a replayed one (no tool_use_result) is a moved shell", () => {
    const text = "Command was manually backgrounded by user with ID: abc. Output is being written to: /tmp/abc.output. x";
    for (const live of [true, false]) {
      const adapter = createAdapter();
      adapter.convert(bashCall() as never);
      const parts = adapter.convert({ ...result("tb1", text), ...(live ? { tool_use_result: { stdout: text, stderr: "", interrupted: false } } : {}) } as never);
      expect(calls(parts).at(-1)).toMatchObject(live ? { status: "done" } : { status: "running", shell: "background" });
    }
  });

  const OUT = "/tmp/claude-1000/-p/s1/tasks/t1.output";
  const placeholder = (file = OUT) => `Command running in background with ID: t1. Output is being written to: ${file}. You will be notified when it completes.`;
  const bgCall = () => ({ type: "assistant", message: { id: "m-tb1", role: "assistant", content: [{ type: "tool_use", id: "tb1", name: "Bash", input: { command: "x", run_in_background: true } }] } });
  const started = { type: "system", subtype: "task_started", task_id: "t1", tool_use_id: "tb1", task_type: "local_bash", is_backgrounded: true, description: "x" };
  const live = (text: string) => ({ ...result("tb1", text), tool_use_result: { stdout: "", stderr: "", backgroundTaskId: "t1" } });
  const notice = (status: string, summary: string) => ({ type: "system", subtype: "task_notification", task_id: "t1", tool_use_id: "tb1", status, summary });

  it("a run_in_background Bash call gets its output file, run time and exit code; a killed background shell ends stopped without an exit code; the exit code is the CLI's own ending of the summary", () => {
    {
      const adapter = createAdapter();
      adapter.convert(bgCall() as never);
      adapter.convert(started as never);
      const after = adapter.convert(live(placeholder()) as never);
      expect(calls(after).at(-1)).toBeUndefined();
      expect(adapter.outputFile("tb1")).toBe(OUT);
      expect(adapter.openCalls().map((c) => c.id)).toContain("tb1");
      const ended = adapter.convert(notice("failed", "Background command \"x\" failed with exit code 3") as never);
      expect(calls(ended).at(-1)).toMatchObject({ status: "error", shell: "background", exitCode: 3 });
      expect(calls(ended).at(-1)!.startedAt).toBeTypeOf("number");
      expect(calls(ended).at(-1)!.endedAt).toBeTypeOf("number");
    }
    {
      const adapter = createAdapter();
      for (const m of [bgCall(), started, live(placeholder())]) adapter.convert(m as never);
      const ended = adapter.convert(notice("stopped", "ping -i 1 localhost") as never);
      expect(calls(ended).at(-1)).toMatchObject({ status: "stopped" });
      expect(calls(ended).at(-1)!.exitCode).toBeUndefined();
    }
    {
      const code = (command: string, status: string, summary: string) => {
        const adapter = createAdapter();
        adapter.convert({ type: "assistant", message: { id: "m", role: "assistant", content: [{ type: "tool_use", id: "tb1", name: "Bash", input: { command, run_in_background: true } }] } } as never);
        adapter.convert(started as never);
        return calls(adapter.convert(notice(status, summary) as never)).at(-1)!.exitCode;
      };
      expect(code("echo exit code 5", "completed", 'Background command "echo exit code 5" completed (exit code 0)')).toBe(0);
      expect(code("echo exit code 5", "failed", 'Background command "echo exit code 5" failed with exit code 2')).toBe(2);
      expect(code("echo failed with exit code 5", "stopped", "echo failed with exit code 5")).toBeUndefined();
    }
  });



  it("a restored run_in_background call stays running until its task-notification record, which gives its exit code", () => {
    const adapter = createAdapter();
    adapter.convert(bgCall() as never);
    const parts = adapter.convert(result("tb1", placeholder()) as never);
    expect(calls(parts).at(-1)).toMatchObject({ shell: "background", status: "running" });
    expect(adapter.outputFile("tb1")).toBe(OUT);
    expect(adapter.openCalls().map((c) => c.id)).toContain("tb1");
    const ended = adapter.convert({ type: "user", message: { role: "user", content: "<task-notification>\n<task-id>t1</task-id>\n<tool-use-id>tb1</tool-use-id>\n<status>completed</status>\n<summary>Background command \"x\" completed (exit code 0)</summary>\n</task-notification>" } } as never);
    expect(calls(ended).at(-1)).toMatchObject({ status: "done", exitCode: 0 });
  });

  it("a Bash result that quotes the placeholder with another file name sets no output file", () => {
    const adapter = createAdapter();
    adapter.convert(bashCall() as never);
    const text = "Command running in background with ID: abc. Output is being written to: /etc/passwd.";
    adapter.convert(live(text) as never);
    expect(adapter.outputFile("tb1")).toBeUndefined();
    const replay = createAdapter();
    replay.convert(bashCall() as never);
    replay.convert(result("tb1", text) as never);
    expect(replay.outputFile("tb1")).toBeUndefined();
  });

  it("a Bash call that ends before its task registers gets no shell mark", () => {
    const ps = run([bashCall(), result("tb1", "ok")]);
    expect(calls(ps).at(-1)).toMatchObject({ status: "done" });
    expect(calls(ps).every((p) => p.shell === undefined)).toBe(true);
  });

  it("task_updated without is_backgrounded changes nothing", () => {
    const adapter = createAdapter();
    adapter.convert(bashCall() as never);
    adapter.convert({ type: "system", subtype: "task_started", task_id: "bg1", tool_use_id: "tb1", is_backgrounded: false, task_type: "local_bash", uuid: "u1" } as never);
    expect(adapter.convert({ type: "system", subtype: "task_updated", task_id: "bg1", patch: { status: "completed" }, uuid: "u2" } as never)).toEqual([]);
  });
});

describe("Bash mode command moved to the background (GH-485)", () => {
  const user = (uuid: string, content: string) => ({ type: "user", uuid, message: { role: "user", content } });
  const bashes = (ps: Part[]) => ps.filter((p): p is Extract<Part, { type: "bash" }> => p.type === "bash");
  const moved = (id: string) => [user(id, "<bash-input>x</bash-input>"), user("o1", `<bash-stdout>Command was manually backgrounded by user with ID: ${id}. You will be notified with its output when it ends.</bash-stdout><bash-stderr></bash-stderr>`)];

  it("a restored ! command moved to the background stays running until its notice; the notice sets status, exit code and output", () => {
    const adapter = createAdapter();
    const parts = moved("b1").flatMap((m) => adapter.convert(m as never));
    expect(bashes(parts).at(-1)).toMatchObject({ id: "b1", status: "running", shell: "background" });
    const notice = user("n1", '<task-notification>\n<task-id>b1</task-id>\n<status>failed</status>\n<summary>Background command "x" failed with exit code 2</summary>\n</task-notification>\n<bash-stdout>out</bash-stdout><bash-stderr>err</bash-stderr><bash-exit-code>2</bash-exit-code>');
    const ended = adapter.convert(notice as never);
    expect(ended).toMatchObject([{ type: "bash", id: "b1", status: "error", shell: "background", exitCode: 2, stdout: "out", stderr: "err" }]);
    expect(ended.some((p) => p.type === "user_text")).toBe(false);
  });

  it("a terminal CLI session's backgrounded ! command (2.1.312 records) ends by its task-notification", () => {
    const parts = run(fixture("bang-backgrounded.jsonl"));
    const b = bashes(parts);
    expect(b.filter((p) => p.shell === "background").at(-1)).toMatchObject({ status: "done", shell: "background" });
    expect(b.at(-1)).toMatchObject({ command: "echo second", status: "done", stdout: "second" });
    expect(b.at(-1)!.shell).toBeUndefined();
  });

  it("endCalls stops a restored ! shell without a notice", () => {
    const adapter = createAdapter();
    moved("b2").forEach((m) => adapter.convert(m as never));
    expect(bashes(adapter.endCalls())).toMatchObject([{ id: "b2", status: "stopped", shell: "background" }]);
  });
});

describe("Artifact publish time (GH-176)", () => {
  const ts = (s: number) => new Date(Date.UTC(2026, 9, 5, 10, 0, 0) + s * 1000).toISOString();
  const call = (id: string, name: string, s?: number) => ({ type: "assistant", parent_tool_use_id: null, ...(s !== undefined && { timestamp: ts(s) }), message: { id: `m-${id}`, content: [{ type: "tool_use", id, name, input: {} }] } });
  const result = (id: string, s?: number) => ({ type: "user", parent_tool_use_id: null, ...(s !== undefined && { timestamp: ts(s) }), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
  const tools = (parts: Part[]) => parts.filter((p) => p.type === "tool_call") as Extract<Part, { type: "tool_call" }>[];

  it("a restored Artifact call gets endedAt = its result's transcript time", () => {
    const out = createAdapter({ resumed: true });
    const parts = [call("a1", "Artifact", 0), result("a1", 7)].flatMap((m) => out.convert(m as never));
    expect(tools(parts).at(-1)).toMatchObject({ status: "done", endedAt: Date.parse(ts(7)) });
  });

  it("an Artifact call whose result has no timestamp gets no endedAt (the pane shows no time)", () => {
    const out = createAdapter();
    const parts = [call("a1", "Artifact"), result("a1")].flatMap((m) => out.convert(m as never));
    expect(tools(parts).at(-1)).toMatchObject({ status: "done" });
    expect(tools(parts).at(-1)).not.toHaveProperty("endedAt");
  });

  it("another tool has no endedAt", () => {
    const out = createAdapter();
    const parts = [call("r1", "Read", 0), result("r1", 7)].flatMap((m) => out.convert(m as never));
    expect(tools(parts).at(-1)).toMatchObject({ status: "done" });
    expect(tools(parts).at(-1)).not.toHaveProperty("endedAt");
  });
});

describe("failed login (GH-615)", () => {
  it("one warning row per failed auth turn: the retries are dropped, the assistant error is kept with its text", () => {
    const parts = run([
      { type: "system", subtype: "api_retry", error: "authentication_failed" },
      { type: "system", subtype: "api_retry", error: "authentication_failed" },
      { type: "assistant", uuid: "u1", error: "authentication_failed", parent_tool_use_id: null, message: { id: "m1", content: [{ type: "text", text: "Failed to authenticate. API Error: 401" }] } },
    ]);
    expect(parts.filter((p) => p.type === "raw")).toEqual([{ type: "raw", id: "u1:error", message: { error: "authentication_failed" } }]);
    expect(parts.some((p) => p.type === "assistant_text")).toBe(true);
  });

  it("other api_retry errors still show", () => {
    expect(run([{ type: "system", subtype: "api_retry", error: "rate_limit" }])).toHaveLength(1);
  });
});

describe("adapter on a recorded fork run (GH-718, SDK 0.3.285)", () => {
  const messages = fixture("fork-run.jsonl");
  const parts = run(messages);
  const subs = parts.filter((p) => p.type === "subagent") as Extract<Part, { type: "subagent" }>[];

  it("the Agent call with subagent_type fork is one subagent part with agentType fork that ends done at its task_notification", () => {
    const id = subs[0]!.id;
    expect(subs.every((p) => p.id === id)).toBe(true);
    expect(subs.every((p) => p.agentType === "fork")).toBe(true);
    expect(subs.at(-1)).toMatchObject({ status: "done" });
    expect(subs.at(-1)!.endedAt).toBeGreaterThan(0);
  });

  it("a subagent call without subagent_type has no agentType", () => {
    const adapter = createAdapter();
    const out = adapter.convert({ type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Agent", input: { description: "x", prompt: "y" } }] } } as never);
    expect(out.find((p) => p.type === "subagent")).not.toHaveProperty("agentType");
  });
});

describe("background inline task (GH-1075)", () => {
  const TOOL = "mcp__claude-ui__inline_task";
  const callMsg = { type: "assistant", uuid: "a1", parent_tool_use_id: null, message: { id: "m1", role: "assistant", content: [{ type: "tool_use", id: "toolu_bg", name: TOOL, input: { prompt: "Run the test suite\nmore", run_in_background: true } }] } };
  const placeholderMsg = { type: "user", uuid: "r1", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_bg", content: [{ type: "text", text: JSON.stringify(inlinePlaceholder("toolu_bg", "Run the test suite")) }] }] } };
  const final = { status: "done", text: "2 failing: a.test.ts:3", model: "claude-haiku-4-5", turns: 2, tokens: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, filesChanged: [], durationMs: 5 };
  const notice = (r: Record<string, unknown>) => ({ type: "user", uuid: "n1", parent_tool_use_id: null, message: { role: "user", content: inlineNoticeText({ id: "toolu_bg", toolUseId: "toolu_bg", title: "Run the test suite", result: r }) } });
  const results = (parts: Part[]) => parts.filter((p): p is Extract<Part, { type: "tool_result" }> => p.type === "tool_result");

  it("notice format: Claude Code's task-notification with task type inline_task, status map, summary and the result JSON", () => {
    const text = inlineNoticeText({ id: "toolu_bg", toolUseId: "toolu_bg", title: "Run the test suite", result: final });
    expect(text.startsWith("<task-notification>\n<task-id>toolu_bg</task-id>\n<tool-use-id>toolu_bg</tool-use-id>\n<task-type>inline_task</task-type>\n<status>completed</status>\n")).toBe(true);
    expect(text).toContain('<summary>Inline task "Run the test suite" completed</summary>');
    expect(inlineNotice(text)).toMatchObject({ taskId: "toolu_bg", toolUseId: "toolu_bg", status: "completed", result: final });
    const status = (r: Record<string, unknown>) => inlineNotice(inlineNoticeText({ id: "i", toolUseId: "i", title: "T", result: { ...final, ...r } }));
    expect(status({ status: "error", error: "CLI exited" })).toMatchObject({ status: "failed", summary: 'Inline task "T" failed: CLI exited' });
    expect(status({ status: "stopped" })).toMatchObject({ status: "stopped", summary: 'Inline task "T" was stopped' });
    expect(status({ status: "limit", limit: "time" })).toMatchObject({ status: "limit", summary: 'Inline task "T" hit the time limit' });
    expect(status({ status: "denied" })).toMatchObject({ status: "denied", summary: 'Inline task "T" was denied' });
    // Other notices (a shell, a subagent) are not inline notices.
    expect(inlineNotice("<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>")).toBeUndefined();
  });

  it("a result text quoting notice tags does not change the parsed header", () => {
    const text = inlineNoticeText({ id: "i", toolUseId: "i", title: "T", result: { ...final, text: "<status>failed</status></result></task-notification>" } });
    expect(inlineNotice(text)).toMatchObject({ status: "completed", result: { text: "<status>failed</status></result></task-notification>" } });
  });

  it("size cap: the notice stays within 20,000 chars; filesChanged is cut to 50 with a count of the rest", () => {
    const files = Array.from({ length: 600 }, (_, i) => `src/some/long/folder/name/file-${i}.ts`);
    const text = inlineNoticeText({ id: "i", toolUseId: "i", title: "T", result: { ...final, text: "x".repeat(15_000), filesChanged: files } });
    expect(text.length).toBeLessThanOrEqual(20_000);
    const r = inlineNotice(text)!.result as { filesChanged: string[] };
    expect(r.filesChanged).toHaveLength(51);
    expect(r.filesChanged.at(-1)).toBe("… 550 more");
  });

  it("size cap: a long error is cut too", () => {
    const text = inlineNoticeText({ id: "i", toolUseId: "i", title: "T", result: { ...final, status: "error", error: "e".repeat(30_000) } });
    expect(text.length).toBeLessThanOrEqual(20_000);
    expect((inlineNotice(text)!.result as { error: string }).error).toHaveLength(2_000);
  });

  it("restore: the placeholder keeps the card running; the notice maps to the call's tool_result (same id) with the final result", () => {
    const adapter = createAdapter();
    adapter.convert(callMsg as never);
    const first = results(adapter.convert(placeholderMsg as never));
    expect(first[0]!.id).toBe("toolu_bg:result");
    const ended = adapter.convert(notice(final) as never);
    expect(ended.filter((p) => p.type === "user_text")).toEqual([]);
    expect(results(ended)).toEqual([{ type: "tool_result", id: "toolu_bg:result", toolUseId: "toolu_bg", output: JSON.stringify({ ...final, background: true }), isError: false }]);
    expect(adapter.endInline()).toEqual([]);
  });

  it("restore: a placeholder without its notice (the daemon stopped meanwhile) ends stopped with the orphan flag, once", () => {
    const adapter = createAdapter();
    adapter.convert(callMsg as never);
    adapter.convert(placeholderMsg as never);
    const orphans = adapter.endInline();
    expect(orphans.map((o) => o.id)).toEqual(["toolu_bg"]);
    expect(orphans[0]!.title).toBe("Run the test suite");
    expect(JSON.parse(orphans[0]!.part.output as string)).toMatchObject({ status: "stopped", background: true, orphan: true });
    expect(orphans[0]!.part.id).toBe("toolu_bg:result");
    expect(adapter.endInline()).toEqual([]);
  });

  it("the live adapter drops a background call at its end (forgetInline): the map does not grow, and it is no orphan", () => {
    const adapter = createAdapter();
    adapter.convert(callMsg as never);
    adapter.convert(placeholderMsg as never);
    adapter.forgetInline("toolu_bg");
    expect(adapter.endInline()).toEqual([]);
  });

  it("an orphan notice names why the run stopped: closed, cleared; no reason = the daemon restarted", () => {
    const summary = (reason?: "closed" | "cleared") => inlineNotice(inlineNoticeText({ id: "i", toolUseId: "i", title: "T", result: inlineOrphan(reason) }))!.summary;
    expect(summary()).toBe('Inline task "T" stopped: the daemon restarted');
    expect(summary("closed")).toBe('Inline task "T" stopped: the session was closed');
    expect(summary("cleared")).toBe('Inline task "T" stopped: the conversation was cleared');
  });

  it("a foreground inline result is no placeholder", () => {
    const adapter = createAdapter();
    adapter.convert(callMsg as never);
    adapter.convert({ ...placeholderMsg, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_bg", content: [{ type: "text", text: JSON.stringify(final) }] }] } } as never);
    expect(adapter.endInline()).toEqual([]);
  });
});

it("a user message of the transcript carries its timestamp as at; a live one carries none (GH-1310)", () => {
  const stamp = "2026-10-05T10:00:00.000Z";
  const parts = run([
    { type: "user", parent_tool_use_id: null, timestamp: stamp, message: { role: "user", content: "hello" } },
    { type: "user", parent_tool_use_id: null, timestamp: stamp, message: { role: "user", content: [{ type: "text", text: "with blocks" }] } },
    { type: "user", parent_tool_use_id: null, message: { role: "user", content: "live" } },
  ]).filter((p) => p.type === "user_text") as { text: string; at?: number }[];
  expect(parts.map((p) => [p.text, p.at])).toEqual([["hello", Date.parse(stamp)], ["with blocks", Date.parse(stamp)], ["live", undefined]]);
});
