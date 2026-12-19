// @module-tag contract
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alwaysOf, modeBlock, modeOf, modelsFrom, splitLabels } from "../src/opencode-engine.ts";
import { mapTool, OpenCodeMapper, openCodeParts, type OpenCodeMessage } from "../src/opencode-parts.ts";
import { olderThan, parseVersion } from "../src/opencode-server.ts";

const history = JSON.parse(readFileSync(new URL("./fixtures/opencode/history.json", import.meta.url), "utf8")) as OpenCodeMessage[];

describe("openCodeParts", () => {
  it("maps a user message to one user_text with the message id, text, reasoning and tool parts with Claude card names; skips the other part types", () => {
    expect(openCodeParts(history)).toEqual([
      { type: "user_text", id: "msg_u1", text: "list the files", images: [], at: 1 },
      { type: "thinking", id: "prt_a1", text: "I should run ls", streaming: false },
      { type: "tool_call", id: "call_1", toolUseId: "call_1", tool: "Bash", input: { command: "ls" }, status: "done", startedAt: 1, endedAt: 2 },
      { type: "tool_result", id: "call_1:result", toolUseId: "call_1", output: "a.txt\nb.txt", isError: false },
      { type: "tool_call", id: "call_2", toolUseId: "call_2", tool: "Read", input: { file_path: "/nope" }, status: "error", startedAt: 1, endedAt: 2 },
      { type: "tool_result", id: "call_2:result", toolUseId: "call_2", output: "file not found", isError: true },
      { type: "tool_call", id: "call_3", toolUseId: "call_3", tool: "Bash", input: { command: "sleep 9" }, status: "running", startedAt: 1 },
      { type: "assistant_text", id: "prt_a6", text: "There are two files.", streaming: false },
    ]);
  });
});

describe("openCodeParts: a failed assistant message (GH-683)", () => {
  const assistant = (id: string, error?: { name: string; data?: object }): OpenCodeMessage => ({
    info: { id, role: "assistant", parentID: "msg_u", providerID: "stub", modelID: "m1", time: { completed: 2 }, ...(error && { error }) },
    parts: [{ id: `prt_${id}`, type: "text", text: "partial", messageID: id }],
  });
  const user: OpenCodeMessage = { info: { id: "msg_u", role: "user" }, parts: [{ id: "prt_u", type: "text", text: "hi", messageID: "msg_u" }] };

  it("a stored assistant message with an API error shows its error notice after its parts; an aborted one shows none", () => {
    const failed = openCodeParts([user, assistant("msg_a", { name: "APIError", data: { message: "Rate limit reached for m1", statusCode: 429 } })]);
    expect(failed.map((p) => p.type)).toEqual(["user_text", "assistant_text", "notice"]);
    expect(failed[2]).toMatchObject({ type: "notice", id: "error:msg_a", level: "warning", text: "Rate limit reached for m1 (HTTP 429)" });
    expect(openCodeParts([user, assistant("msg_b", { name: "MessageAbortedError", data: { message: "Aborted" } })]).map((p) => p.type)).toEqual(["user_text", "assistant_text"]);
    expect(openCodeParts([user, assistant("msg_c")]).map((p) => p.type)).toEqual(["user_text", "assistant_text"]);
  });
});

describe("mapTool", () => {
  it("renames the tools and their inputs to the Claude cards; other tools stay as sent", () => {
    expect(mapTool("edit", { filePath: "/a", oldString: "x", newString: "y", replaceAll: true })).toEqual({ tool: "Edit", input: { file_path: "/a", old_string: "x", new_string: "y", replace_all: true } });
    expect(mapTool("grep", { pattern: "p", include: "*.ts" })).toEqual({ tool: "Grep", input: { pattern: "p", glob: "*.ts" } });
    expect(mapTool("question", { questions: [{ question: "q", multiple: true }, { question: "r" }] }).input).toEqual({ questions: [{ question: "q", multiSelect: true }, { question: "r", multiSelect: false }] });
    expect(mapTool("apply_patch", { patchText: "x" })).toEqual({ tool: "apply_patch", input: { patchText: "x" } });
  });
});

describe("OpenCodeMapper (live)", () => {
  const tool = (state: object, extra = {}) => ({ id: "prt_t", messageID: "msg_a", sessionID: "ses_1", type: "tool", tool: "bash", callID: "call_x", state, ...extra }) as never;
  const ready = () => {
    const m = new OpenCodeMapper();
    m.message({ id: "msg_a", role: "assistant" });
    return m;
  };

  it("a reasoning part carries its duration once it has ended (start to end time)", () => {
    const m = ready();
    expect(m.part({ id: "prt_r", messageID: "msg_a", type: "reasoning", text: "", time: { start: 1000 } })).toEqual([{ type: "thinking", id: "prt_r", text: "", streaming: true }]);
    expect(m.part({ id: "prt_r", messageID: "msg_a", type: "reasoning", text: "hm", time: { start: 1000, end: 5000 } })).toEqual([{ type: "thinking", id: "prt_r", text: "hm", streaming: false, durationMs: 4000 }]);
  });

  it("a text part streams: deltas extend it, its end time finishes it", () => {
    const m = ready();
    expect(m.part({ id: "prt_x", messageID: "msg_a", type: "text", text: "", time: { start: 1 } })).toEqual([{ type: "assistant_text", id: "prt_x", text: "", streaming: true }]);
    expect(m.delta("prt_x", "Hel")).toEqual([{ type: "assistant_text", id: "prt_x", text: "Hel", streaming: true }]);
    expect(m.part({ id: "prt_x", messageID: "msg_a", type: "text", text: "Hello", time: { start: 1, end: 2 } })).toEqual([{ type: "assistant_text", id: "prt_x", text: "Hello", streaming: false }]);
    expect(m.delta("prt_unknown", "x")).toEqual([]);
  });

  it("a streaming text of a child session keeps its call id in every delta (a Fork run's reply streams inside its card)", { tags: ["regression"] }, () => {
    const m = ready();
    m.adopt("ses_fork", "call_fork");
    m.message({ id: "msg_f", role: "assistant" });
    m.part({ id: "prt_f", messageID: "msg_f", sessionID: "ses_fork", type: "text", text: "", time: { start: 1 } });
    expect(m.delta("prt_f", "Hel")).toEqual([{ type: "assistant_text", id: "prt_f", text: "Hel", streaming: true, parentId: "call_fork" }]);
  });

  it("a denied call stays denied when its error update comes", () => {
    const m = ready();
    m.part(tool({ status: "running", input: { command: "pwd" } }));
    expect(m.deny("call_x")).toMatchObject({ tool: "Bash", status: "denied" });
    expect(m.part(tool({ status: "error", input: { command: "pwd" }, error: "rejected" }))).toEqual([
      expect.objectContaining({ type: "tool_call", status: "denied" }),
      { type: "tool_result", id: "call_x:result", toolUseId: "call_x", output: "rejected", isError: true },
    ]);
  });

  it("a stored tool error with OpenCode's rejection text is denied, also in a restored history; another error stays an error", () => {
    const rejected = tool({ status: "error", input: { command: "rm x" }, error: "The user rejected permission to use this specific tool call." });
    expect(ready().part(rejected)[0]).toMatchObject({ type: "tool_call", status: "denied" });
    expect(ready().part(tool({ status: "error", input: { command: "rm x" }, error: "command not found" }))[0]).toMatchObject({ type: "tool_call", status: "error" });
  });

  it("a task call is a subagent part; the parts of its child session carry its call id; todo status cancelled counts as completed", () => {
    const m = ready();
    const [sub] = m.part(tool({ status: "running", input: { description: "dig" }, metadata: { sessionId: "ses_kid" }, time: { start: 7 } }, { tool: "task", callID: "call_task" }));
    expect(sub).toEqual({ type: "subagent", id: "call_task", toolUseId: "call_task", description: "dig", status: "running", startedAt: 7 });
    m.message({ id: "msg_k", role: "assistant" });
    expect(m.part({ id: "prt_k", messageID: "msg_k", sessionID: "ses_kid", type: "text", text: "hi", time: { start: 1, end: 2 } })).toEqual([{ type: "assistant_text", id: "prt_k", text: "hi", streaming: false, parentId: "call_task" }]);
    expect(m.todos("ses_1", [{ content: "a", status: "cancelled" }, { content: "b", status: "in_progress" }])).toEqual({ type: "todo_update", id: "ses_1:todos", items: [{ content: "a", status: "completed" }, { content: "b", status: "in_progress" }] });
  });

  describe("a background task call (GH-1014)", () => {
    const call = (extra: Record<string, unknown> = {}) => tool({ status: "completed", input: { description: "dig" }, output: '<task id="ses_kid" state="running">', metadata: { sessionId: "ses_kid", background: true }, time: { start: 7, end: 8 }, ...extra }, { tool: "task", callID: "call_bg" });
    const card = (status: string, endedAt?: number) => ({ type: "subagent", id: "call_bg", toolUseId: "call_bg", description: "dig", status, startedAt: 7, ...(endedAt && { endedAt }) });

    it("the call returns at once but the card runs until the child ends; the end shows how, the first end stays", () => {
      const m = ready();
      expect(m.part(call())).toEqual([card("running")]);
      expect(m.backgroundRunning()).toBe(true);
      expect(m.childEnded("ses_kid", "done", 50)).toEqual([card("done", 50)]);
      expect(m.backgroundRunning()).toBe(false);
      expect(m.childEnded("ses_kid", "error", 60)).toEqual([]);
      // A later update of the call keeps the end.
      expect(m.part(call())).toEqual([card("done", 50)]);
    });

    it("an end that came before the call's update is applied when the call arrives", () => {
      const early = ready();
      expect(early.childEnded("ses_kid", "stopped", 40)).toEqual([]);
      expect(early.part(call())).toEqual([card("stopped", 40)]);
    });

    it("a restored history ends the card from the child's last assistant message: completed = done, aborted = stopped, error = error, unfinished = running", () => {
      const parent: OpenCodeMessage = { info: { id: "msg_p", role: "assistant" }, parts: [{ id: "prt_bg", type: "tool", messageID: "msg_p", callID: "call_bg", tool: "task", state: { status: "completed", input: { description: "dig" }, metadata: { sessionId: "ses_kid", background: true }, time: { start: 7, end: 8 } } }] };
      const kid = (info: Partial<OpenCodeMessage["info"]>): Record<string, OpenCodeMessage[]> => ({ ses_kid: [{ info: { id: "msg_k", role: "assistant", ...info }, parts: [] }] });
      const last = (children: Record<string, OpenCodeMessage[]>) => openCodeParts([parent], children).filter((p) => p.type === "subagent").at(-1);
      expect(last(kid({ time: { completed: 55 } }))).toEqual(card("done", 55));
      expect(last(kid({ time: { completed: 55 }, error: { name: "MessageAbortedError" } }))).toEqual(card("stopped", 55));
      expect(last(kid({ time: { completed: 55 }, error: { name: "APIError" } }))).toEqual(card("error", 55));
      expect(last(kid({ time: {} }))).toEqual(card("running"));
      expect(last(kid({ time: { completed: 55 }, finish: "tool-calls" }))).toEqual(card("running"));
      expect(last(kid({ time: { completed: 55 }, finish: "tool-calls", error: { name: "MessageAbortedError" } }))).toEqual(card("stopped", 55));
    });
  });

  it("the echo of an own user message adds nothing; a user message of OpenCode's own UI is one user_text with its text and images; synthetic parts are left out", () => {
    const m = new OpenCodeMapper();
    m.own.add("msg_own");
    m.message({ id: "msg_own", role: "user" });
    expect(m.part({ id: "prt_1", messageID: "msg_own", type: "text", text: "mine" })).toEqual([]);
    // A part may come before its message.updated: it waits.
    expect(m.part({ id: "prt_2", messageID: "msg_tui", type: "text", text: "from tui" })).toEqual([]);
    expect(m.message({ id: "msg_tui", role: "user" })).toEqual([{ type: "user_text", id: "msg_tui", text: "from tui", images: [] }]);
    expect(m.part({ id: "prt_3", messageID: "msg_tui", type: "file", mime: "image/png", url: "data:image/png;base64,AA" })).toEqual([{ type: "user_text", id: "msg_tui", text: "from tui", images: ["data:image/png;base64,AA"] }]);
    expect(m.part({ id: "prt_4", messageID: "msg_tui", type: "text", text: "hidden", synthetic: true })).toEqual([{ type: "user_text", id: "msg_tui", text: "from tui", images: ["data:image/png;base64,AA"] }]);
  });

  it("a compaction marker of a user message is a compaction part (manual or auto), also when it comes before its message", () => {
    const m = new OpenCodeMapper();
    m.message({ id: "msg_c1", role: "user" });
    expect(m.part({ id: "prt_c1", messageID: "msg_c1", type: "compaction", auto: false })).toEqual([{ type: "compaction", id: "prt_c1", trigger: "manual" }]);
    expect(m.part({ id: "prt_c2", messageID: "msg_c2", type: "compaction", auto: true })).toEqual([]);
    expect(m.message({ id: "msg_c2", role: "user" })).toEqual([{ type: "compaction", id: "prt_c2", trigger: "auto" }]);
  });

  it("a quick compact in place restores as one compaction part with the digest (the card), not as a reply; OpenCode's own summary stays a reply", () => {
    const digest = "[claude-ui quick compact] source=ses_x\nDigest: codeword BETA-9.";
    const msgs = (text: string) => [
      { info: { id: "msg_c", role: "user" as const }, parts: [{ id: "prt_c", type: "compaction", auto: false }] },
      { info: { id: "msg_s", role: "assistant" as const, parentID: "msg_c", summary: true, finish: "stop" }, parts: [{ id: "prt_s", type: "text", text, time: { start: 1, end: 1 } }] },
    ];
    const parts = openCodeParts(msgs(digest));
    expect(parts).toEqual([
      { type: "compaction", id: "prt_c", trigger: "manual" },
      { type: "compaction", id: "prt_c", trigger: "manual", summary: digest },
    ]);
    expect(openCodeParts(msgs("Summary of the conversation"))).toEqual([{ type: "compaction", id: "prt_c", trigger: "manual" }, { type: "assistant_text", id: "prt_s", text: "Summary of the conversation", streaming: false }]);
  });

  it("step-finish tokens and cost are summed per turn", () => {
    const m = ready();
    m.part({ id: "prt_s1", messageID: "msg_a", type: "step-finish", tokens: { input: 10, output: 2, reasoning: 1, cache: { read: 5, write: 3 } }, cost: 0.5 });
    m.part({ id: "prt_s2", messageID: "msg_a", type: "step-finish", tokens: { input: 1, output: 1, cache: { read: 0, write: 0 } }, cost: 0.25 });
    m.part({ id: "prt_s2", messageID: "msg_a", type: "step-finish", tokens: { input: 1, output: 1, cache: { read: 0, write: 0 } }, cost: 0.25 });
    expect(m.turn()).toEqual({ usage: { inputTokens: 11, outputTokens: 4, cacheReadTokens: 5, cacheCreationTokens: 3 }, cost: 0.75 });
    m.resetTurn();
    expect(m.turn().cost).toBe(0);
    // Stored history is not part of the running turn.
    m.part({ id: "prt_old", messageID: "msg_a", type: "step-finish", tokens: { input: 99 }, cost: 9 }, false);
    expect(m.turn().cost).toBe(0);
  });
});

describe("permission blocks", () => {
  const rule = (permission: string, pattern: string, action = "allow") => ({ permission, pattern, action }) as never;
  it("denials come again after the always rules, behind a denials marker; alwaysOf stops at it (GH-705)", () => {
    const deny = rule("edit", "*", "deny");
    const block = modeBlock("config", [rule("edit", "*")], [deny], { readOnly: true });
    expect(block.slice(-5)).toEqual([rule("claude-ui", "always"), rule("edit", "*"), rule("claude-ui", "denials"), deny, deny]);
    // A block without always rules has nothing to repeat.
    expect(modeBlock("config", [], [deny]).at(-1)).toEqual(rule("claude-ui", "always"));
    // A persisted always rule is written as a fresh always section, followed by the denials again.
    const rules = [...block, rule("claude-ui", "always"), rule("edit", "*"), rule("bash", "ls *"), rule("claude-ui", "denials"), deny];
    expect(alwaysOf(block)).toEqual([rule("edit", "*")]);
    expect(alwaysOf(rules)).toEqual([rule("edit", "*"), rule("bash", "ls *")]);
    // Each save carries only its new rules (GH-714): restore reads the always sections after the last mode block together, without duplicates.
    const saves = [...block, rule("claude-ui", "always"), rule("bash", "ls *"), rule("claude-ui", "denials"), deny, rule("claude-ui", "always"), rule("bash", "cat *"), rule("claude-ui", "denials"), deny];
    expect(alwaysOf(saves)).toEqual([rule("edit", "*"), rule("bash", "ls *"), rule("bash", "cat *")]);
    expect(rules.filter((r: { permission: string }) => r.permission === "edit").at(-1)).toEqual(deny);
  });

  it("a block carries its mode and always marker; alwaysOf and modeOf read the last ones back", () => {
    const block = modeBlock("acceptEdits", [rule("bash", "ls *")], []);
    expect(block[0]).toEqual(rule("claude-ui", "mode:acceptEdits"));
    expect(block).toContainEqual(rule("edit", "*"));
    const rules = [rule("bash", "old *"), ...block, ...modeBlock("default", [rule("bash", "ls *"), rule("bash", "cat *")], [])];
    expect(modeOf(rules)).toBe("default");
    expect(alwaysOf(rules)).toEqual([rule("bash", "ls *"), rule("bash", "cat *")]);
    expect(modeOf([rule("bash", "x")])).toBeUndefined();
    // bypass also allows outside-folder access and repeated calls; other modes do not.
    expect(modeBlock("bypassPermissions", [], [])).toEqual(expect.arrayContaining([rule("external_directory", "*"), rule("doom_loop", "*")]));
    expect(modeBlock("default", [], []).filter((r) => ["external_directory", "doom_loop"].includes(r.permission))).toEqual([]);
    expect(alwaysOf([rule("bash", "x")])).toEqual([]);
    // readOnly: the edit deny comes after the mode's edit rule and before the always marker.
    const ro = modeBlock("bypassPermissions", [], [], { readOnly: true });
    expect(ro.slice(-2)).toEqual([rule("edit", "*", "deny"), rule("claude-ui", "always")]);
  });

  it("config: a new-session block has no tool rules; a later one re-applies the agent's rules after every earlier block", () => {
    expect(modeBlock("config", [], [], { agent: "build" }).map((r) => `${r.permission}:${r.pattern}`)).toEqual(["claude-ui:mode:config", "claude-ui:agent:build", "claude-ui-*:*", "assistant-*:*", "orchestration-*:*", "claude-ui:always"]);
    const last = (rules: { permission: string; pattern: string; action: string }[], perm: string, pat: string) => [...rules].reverse().find((r) => (r.permission === "*" || r.permission === perm) && (r.pattern === "*" || r.pattern === pat))?.action ?? "ask";
    const A = [rule("*", "*"), rule("external_directory", "*", "ask")];
    const after = (earlier: ReturnType<typeof modeBlock>, cfg = A) => [...cfg, ...earlier, ...modeBlock("config", [], [], { agent: "build", config: cfg })];
    for (const earlier of [modeBlock("default", [], []), modeBlock("bypassPermissions", [], [])]) {
      const rules = after(earlier);
      expect(["bash", "edit"].map((p) => last(rules, p, "x"))).toEqual(["allow", "allow"]);
      expect(last(rules, "external_directory", "/x")).toBe("ask");
    }
    expect(last(after(modeBlock("default", [], []), [rule("*", "*"), rule("bash", "*", "ask")]), "bash", "ls")).toBe("ask");
    const denied = [rule("*", "*"), rule("edit", "*", "deny")];
    expect(last([...denied, ...modeBlock("config", [], denied.slice(1), { config: denied })], "edit", "x")).toBe("deny");
    expect(modeBlock("config", [], [], { mcp: "orchestration-abcdefghij" })).toContainEqual(rule("orchestration-abcdefghij_worker_start", "*", "ask"));
  });

  it("orchestration rules: every block hides all orchestration servers; an attached one allows its own tools and asks for worker_start except in bypass", () => {
    expect(modeBlock("default", [], [])).toContainEqual(rule("orchestration-*", "*", "deny"));
    expect(modeBlock("default", [], [], { mcp: "orchestration-abcdefghij" }).slice(-4, -1)).toEqual([rule("orchestration-*", "*", "deny"), rule("orchestration-abcdefghij_*", "*"), rule("orchestration-abcdefghij_worker_start", "*", "ask")]);
    expect(modeBlock("bypassPermissions", [], [], { mcp: "orchestration-abcdefghij" }).slice(-3, -1)).toEqual([rule("orchestration-*", "*", "deny"), rule("orchestration-abcdefghij_*", "*")]);
    expect(mapTool("orchestration-abcdefghij_worker_list", { tree: true })).toEqual({ tool: "mcp__orchestration__worker_list", input: { tree: true } });
  });

  it("claude-ui rules: every block hides all claude-ui servers; an attached one gets its own rules before the orchestration ones", () => {
    expect(modeBlock("default", [], [])).toContainEqual(rule("claude-ui-*", "*", "deny"));
    const own = [rule("claude-ui-abcdefghij_terminal_list", "*"), rule("claude-ui-abcdefghij_terminal_run", "*", "ask")];
    const block = modeBlock("default", [], [], { daemon: own });
    const at = block.findIndex((r) => r.permission === "claude-ui-*");
    expect(block.slice(at, at + 5)).toEqual([rule("claude-ui-*", "*", "deny"), ...own, rule("assistant-*", "*", "deny"), rule("orchestration-*", "*", "deny")]);
    expect(mapTool("claude-ui-abcdefghij_terminal_run", { command: "ls" })).toEqual({ tool: "mcp__claude-ui__terminal_run", input: { command: "ls" } });
    // The Assistant's own tools (GH-1289).
    expect(mapTool("assistant-abcdefghij_projects_list", {})).toEqual({ tool: "mcp__assistant__projects_list", input: {} });
  });
});

describe("version compare", () => {
  it("reads x.y.z from any text and compares numbers, not strings", () => {
    expect(parseVersion("opencode 1.18.34\n")).toEqual([1, 18, 34]);
    expect(parseVersion("opencode v2.3.0\n")).toEqual([2, 3, 0]);
    expect(parseVersion("dev")).toBeUndefined();
    expect(olderThan([1, 9, 0], [1, 18, 0])).toBe(true);
    expect(olderThan([1, 18, 0], [1, 18, 0])).toBe(false);
    expect(olderThan([2, 0, 0], [1, 18, 0])).toBe(false);
  });
});

describe("splitLabels", () => {
  it("cuts a multi-select answer at the option labels, keeps a label with a comma whole and the rest as one text", () => {
    expect(splitLabels("Red, Blue", ["Red", "Blue"])).toEqual(["Red", "Blue"]);
    expect(splitLabels("Yes, always, Blue", ["Yes", "Yes, always", "Blue"])).toEqual(["Yes, always", "Blue"]);
    expect(splitLabels("Red, my own idea", ["Red", "Blue"])).toEqual(["Red", "my own idea"]);
    expect(splitLabels("", ["Red"])).toEqual([]);
  });
});

describe("openCodeParts: a Fork run (docs/spec.md \"Fork runs\")", () => {
  const user = (id: string, text: string): OpenCodeMessage => ({ info: { id, role: "user" }, parts: [{ id: `prt_${id}`, type: "text", text, messageID: id }] });
  const reply = (id: string, text: string): OpenCodeMessage => ({ info: { id, role: "assistant", time: { completed: 2 } }, parts: [{ id: `prt_${id}`, type: "text", text, messageID: id, time: { start: 1, end: 2 } }] });
  const forkCall: OpenCodeMessage = {
    info: { id: "msg_a2", role: "assistant" },
    parts: [{ id: "prt_c", type: "tool", messageID: "msg_a2", callID: "call_fork", tool: "claude-ui-abcdefghij_fork", state: { status: "completed", input: { description: "map it", prompt: "go" }, output: "{}", time: { start: 5, end: 9 } } }],
  };
  const parent = [user("msg_u1", "hello"), reply("msg_a1", "hi"), user("msg_u2", "dig in"), forkCall];

  it("the fork call is a subagent part with agentType fork", () => {
    expect(openCodeParts(parent).find((p) => p.type === "subagent")).toEqual({ type: "subagent", id: "call_fork", toolUseId: "call_fork", description: "map it", status: "done", startedAt: 5, endedAt: 9, agentType: "fork" });
  });

  it("its fork session shows only the steps after the copied history (prefix), under the call; the fork prompt is no step", () => {
    // the fork copied 3 messages (msg_u1, msg_a1, msg_u2), then ran its prompt
    const fork = [user("msg_f1", "history copy"), reply("msg_f2", "history copy reply"), user("msg_f3", "copy"), user("msg_f4", "You are a fork: go"), reply("msg_f5", "the answer")];
    const parts = openCodeParts(parent, {}, undefined, [{ forkId: "ses_fork", callId: "call_fork", prefix: 3, messages: fork }]);
    expect(parts.filter((p) => p.parentId === "call_fork")).toEqual([{ type: "assistant_text", id: "prt_msg_f5", text: "the answer", streaming: false, parentId: "call_fork" }]);
    expect(parts.some((p) => p.type === "user_text" && p.text.includes("fork"))).toBe(false);
    expect(parts.filter((p) => p.type === "assistant_text").map((p) => (p as { text: string }).text)).toEqual(["hi", "the answer"]);
  });

  it("a linked inline task's session shows its assistant steps under the inline_task call (its prompt is no step)", () => {
    const call: OpenCodeMessage = { info: { id: "msg_a3", role: "assistant" }, parts: [{ id: "prt_i", type: "tool", messageID: "msg_a3", callID: "call_inline", tool: "claude-ui-abcdefghij_inline_task", state: { status: "completed", input: { prompt: "find foo" }, output: "{}", time: { start: 5, end: 9 } } }] };
    const inline = [user("msg_i1", "find foo"), reply("msg_i2", "foo is in a.txt")];
    const parts = openCodeParts([...parent, call], {}, undefined, [], [{ inlineId: "ses_inline", callId: "call_inline", messages: inline }]);
    expect(parts.filter((p) => p.parentId === "call_inline")).toEqual([{ type: "assistant_text", id: "prt_msg_i2", text: "foo is in a.txt", streaming: false, parentId: "call_inline" }]);
    expect(parts.some((p) => p.type === "user_text" && p.text === "find foo")).toBe(false);
  });
});


describe("runningCall: the fallback to the only running call", () => {
  const m = new OpenCodeMapper();
  m.part({ id: "prt_i", type: "tool", messageID: "msg_a", callID: "call_i", tool: "claude-ui-abcdefghij_inline_task", state: { status: "running", input: { prompt: "other" } } });
  it("takes the only running call of another input when no other run waits; with one waiting it takes an equal-input call only", () => {
    const tool = "mcp__claude-ui__inline_task";
    expect(m.runningCall(tool, { prompt: "mine" }, new Set())).toBe("call_i");
    expect(m.runningCall(tool, { prompt: "mine" }, new Set(), false)).toBeUndefined();
    expect(m.runningCall(tool, { prompt: "other" }, new Set(), false)).toBe("call_i");
  });
});

describe("openCodeParts: a background inline task (GH-1075)", () => {
  const PLACEHOLDER = JSON.stringify({ status: "running", background: true, id: "inl_a", title: "Run tests", note: "n" });
  const call: OpenCodeMessage = {
    info: { id: "msg_a", role: "assistant", parentID: "msg_u" },
    parts: [{ id: "prt_c", type: "tool", messageID: "msg_a", callID: "call_bg", tool: "claude-ui-abcdefghij_inline_task", state: { status: "completed", input: { prompt: "Run tests" }, output: PLACEHOLDER, time: { start: 1, end: 2 } } }],
  };
  const notice = (status: string, result: object): OpenCodeMessage => ({
    info: { id: "msg_n", role: "user" },
    parts: [{ id: "prt_n", type: "text", messageID: "msg_n", synthetic: true, text: `<task-notification>\n<task-id>inl_a</task-id>\n<tool-use-id>call_bg</tool-use-id>\n<task-type>inline_task</task-type>\n<status>${status}</status>\n<summary>s</summary>\n<result>${JSON.stringify(result)}</result>\n</task-notification>` }],
  });
  const results = (parts: ReturnType<typeof openCodeParts>) => parts.filter((p) => p.type === "tool_result" && p.id === "call_bg:result").map((p) => JSON.parse((p as { output: string }).output));

  it("the stored end notice becomes the call's final result (same part id) and shows no prompt", () => {
    const parts = openCodeParts([call, notice("completed", { status: "done", text: "42 passed", filesChanged: [] })]);
    expect(results(parts)).toEqual([{ status: "running", background: true, id: "inl_a", title: "Run tests", note: "n" }, { status: "done", text: "42 passed", filesChanged: [], background: true }]);
    expect(parts.some((p) => p.type === "user_text")).toBe(false);
  });

  it("a failed and a stopped notice map to their statuses; a notice without a result keeps the status only", () => {
    expect(results(openCodeParts([call, notice("failed", { status: "error", error: "boom", text: "", filesChanged: [] })])).at(-1)).toMatchObject({ status: "error", error: "boom" });
    const bare: OpenCodeMessage = { info: { id: "msg_n", role: "user" }, parts: [{ id: "prt_n", type: "text", messageID: "msg_n", synthetic: true, text: "<task-notification>\n<task-id>inl_a</task-id>\n<tool-use-id>call_bg</tool-use-id>\n<task-type>inline_task</task-type>\n<status>stopped</status>\n</task-notification>" }] };
    expect(results(openCodeParts([call, bare])).at(-1)).toMatchObject({ status: "stopped", background: true });
  });

  it("a placeholder without a notice is an orphan once; a replay after the daemon showed the end keeps the end", () => {
    const m = new OpenCodeMapper();
    openCodeParts([call], {}, m);
    expect(m.inlineTaskCall("inl_a")).toBe("call_bg");
    expect(m.inlineOrphans((id) => id === "inl_live")).toEqual([{ callId: "call_bg", taskId: "inl_a", title: "Run tests" }]);
    expect(m.inlineOrphans(() => false)).toEqual([]);
    const m2 = new OpenCodeMapper();
    openCodeParts([call], {}, m2);
    m2.inlineFinal("call_bg", JSON.stringify({ status: "stopped", background: true }));
    expect(results(openCodeParts([call], {}, m2))).toEqual([{ status: "stopped", background: true }]);
    expect(m2.inlineOrphans(() => false)).toEqual([]);
    // A run this daemon still owns is no orphan.
    const m3 = new OpenCodeMapper();
    openCodeParts([call], {}, m3);
    expect(m3.inlineOrphans((id) => id === "inl_a")).toEqual([]);
  });
});

describe("modelsFrom: the Default row with several providers (GH-1212)", { tags: ["regression"] }, () => {
  const providers: Parameters<typeof modelsFrom>[0]["providers"] = [
    { id: "custom", name: "Custom", models: { "my-model": { name: "My Model", variants: { high: {} } } } },
    { id: "deepseek", name: "DeepSeek", models: { "deepseek-v4-pro": { name: "DeepSeek V4 Pro" } } },
  ];
  const def = { deepseek: "deepseek-v4-pro", custom: "my-model" };
  it("names the configured `model`, not the first entry of the per-provider default map", () => {
    expect(modelsFrom({ providers, default: def, model: "custom/my-model" })[0]).toMatchObject({ displayName: "Default (Custom My Model)", supportedEffortLevels: ["high"] });
  });
  it("falls back to the first map entry when no `model` is configured or it names an unknown provider or no model", () => {
    expect(modelsFrom({ providers, default: def })[0]!.displayName).toBe("Default (DeepSeek DeepSeek V4 Pro)");
    expect(modelsFrom({ providers, default: def, model: "gone/x" })[0]!.displayName).toBe("Default (DeepSeek DeepSeek V4 Pro)");
    expect(modelsFrom({ providers, default: def, model: "custom/" })[0]!.displayName).toBe("Default (DeepSeek DeepSeek V4 Pro)");
  });
});

describe("modelsFrom: the Default row without a configured `model` follows OpenCode 1's fallback (GH-1220)", { tags: ["regression"] }, () => {
  const providers: Parameters<typeof modelsFrom>[0]["providers"] = [
    { id: "deepseek", name: "DeepSeek", models: { "deepseek-v4-pro": { name: "DeepSeek V4 Pro" }, flash: { name: "Flash" } } },
    { id: "custom", name: "Custom", models: { "my-model": { name: "My Model" } } },
    { id: "opencode", name: "OpenCode", models: { "big-pickle": { name: "Big Pickle" } } },
  ];
  const def = { deepseek: "deepseek-v4-pro", custom: "my-model", opencode: "big-pickle" };
  const label = (r: Partial<Parameters<typeof modelsFrom>[0]>) => modelsFrom({ providers, default: def, ...r })[0]!.displayName;
  it("takes the first connected provider listed in the config's `provider` block, not the first provider", () => {
    expect(label({ configured: ["custom"] })).toBe("Default (Custom My Model)");
    expect(label({ configured: ["gone", "opencode"] })).toBe("Default (OpenCode Big Pickle)");
  });
  it("takes the first recent model that still exists before the `provider` block; the config `model` beats both", () => {
    expect(label({ configured: ["custom"], recent: [{ providerID: "deepseek", modelID: "gone" }, { providerID: "deepseek", modelID: "flash" }] })).toBe("Default (DeepSeek Flash)");
    expect(label({ model: "opencode/big-pickle", configured: ["custom"], recent: [{ providerID: "deepseek", modelID: "flash" }] })).toBe("Default (OpenCode Big Pickle)");
  });
  it("without a `provider` block or a recent model: the first provider's default", () => {
    expect(label({ configured: [] })).toBe("Default (DeepSeek DeepSeek V4 Pro)");
  });
});

describe("OpenCodeMapper: Run in background of a Bash call (GH-1242)", () => {
  const bash = (status: string, extra: Record<string, unknown> = {}) => ({ id: "prt_b", type: "tool", sessionID: "ses_1", messageID: "msg_a", callID: "call_sh", tool: "bash", state: { status, input: { command: "sleep 9" }, time: { start: 1, ...(status !== "running" && { end: 2 }) }, ...extra } });
  const PLACEHOLDER = "tick\n\nCommand running in background with ID: call_sh. Output is being written to: /t/call_sh.out\n";
  const notice = (status: string, summary: string) => ({ info: { id: "msg_n", role: "user" as const }, parts: [{ id: "prt_n", type: "text", messageID: "msg_n", synthetic: true, text: `<task-notification>\n<task-id>call_sh</task-id>\n<output-file>/t/call_sh.out</output-file>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>\nOutput (last 4000 characters):\nx` }] });

  it("a Bash call whose relay registered is a foreground shell; its placeholder result makes it a running background shell, live and restored; the end notice in history ends it with its exit code", () => {
    const m = new OpenCodeMapper();
    // No relay (unsupported shell): no button.
    expect(m.part(bash("running") as never)[0]).not.toHaveProperty("shell");
    expect(m.shellReady("call_sh")[0]).toMatchObject({ id: "call_sh", status: "running", shell: "foreground" });
    expect(m.isForegroundShell("call_sh")).toBe(true);
    expect(m.part(bash("running") as never)[0]).toMatchObject({ shell: "foreground" });
    expect(m.shellMoved("call_sh")[0]).toMatchObject({ status: "running", shell: "background" });
    const done = m.part(bash("completed", { output: PLACEHOLDER }) as never);
    expect(done[0]).toMatchObject({ type: "tool_call", status: "running", shell: "background" });
    expect(done[0]).not.toHaveProperty("endedAt");
    expect(m.isMovedShell("call_sh")).toBe(true);
    expect(m.shellEnded("call_sh", { exit: 3 })[0]).toMatchObject({ status: "error", exitCode: 3, shell: "background" });
    expect(m.isMovedShell("call_sh")).toBe(false);
    // Restored: the placeholder alone is a running shell with an orphan to end; the notice that follows ends it.
    const stored = (n?: ReturnType<typeof notice>): OpenCodeMessage[] => [{ info: { id: "msg_a", role: "assistant" }, parts: [bash("completed", { output: PLACEHOLDER }) as never] }, ...(n ? [n] : [])];
    const open = new OpenCodeMapper();
    expect(openCodeParts(stored(), {}, open).find((p) => p.type === "tool_call")).toMatchObject({ status: "running", shell: "background" });
    expect(open.shellOrphans()).toEqual(["call_sh"]);
    const ended = new OpenCodeMapper();
    const parts = openCodeParts(stored(notice("completed", 'Background command "sleep 9" completed (exit code 0)')), {}, ended);
    expect(parts.filter((p) => p.type === "tool_call").at(-1)).toMatchObject({ status: "done", exitCode: 0, shell: "background" });
    expect(parts.filter((p) => p.type === "user_text")).toEqual([]);
    expect(ended.shellOrphans()).toEqual([]);
    const failed = openCodeParts(stored(notice("failed", 'Background command "sleep 9" failed with exit code 7')), {}, new OpenCodeMapper());
    expect(failed.filter((p) => p.type === "tool_call").at(-1)).toMatchObject({ status: "error", exitCode: 7 });
    const killed = openCodeParts(stored(notice("killed", 'Background command "sleep 9" was stopped')), {}, new OpenCodeMapper());
    expect(killed.filter((p) => p.type === "tool_call").at(-1)).toMatchObject({ status: "stopped" });
  });

  it("a Bash call of a child session never gets the button", () => {
    const m = new OpenCodeMapper();
    m.part({ id: "prt_t", type: "tool", sessionID: "ses_1", messageID: "msg_a", callID: "call_task", tool: "task", state: { status: "running", input: { description: "d" }, metadata: { sessionId: "ses_kid" }, time: { start: 1 } } } as never);
    const child = { ...bash("running"), sessionID: "ses_kid", callID: "call_kid" };
    m.part(child as never);
    expect(m.shellReady("call_kid")).toEqual([]);
    expect(m.part(child as never)[0]).not.toHaveProperty("shell");
  });
});
