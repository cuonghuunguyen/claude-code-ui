// @module-tag user-visible
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Options, PermissionResult, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Part } from "@claude-ui/protocol";
import { describe, expect, it, vi } from "vitest";
import { ToolError } from "../src/daemon-mcp.ts";
import { inlineClaudeOptions, runInlineClaude, type InlineClaudeDeps } from "../src/inline-claude.ts";
import { sharedFixture } from "./shared-dirs-fixture.ts";
import { canSymlink } from "./symlink-support.ts";
import { INLINE_OUTPUT_TOKENS, type InlineSpec } from "../src/inline-types.ts";

const SPEC: InlineSpec = { text: "Find foo", title: "Find foo", tools: ["Read", "Grep", "Glob"], mcp: [], maxTurns: 10 };
const usage = (o: Partial<Record<"input_tokens" | "output_tokens" | "cache_read_input_tokens" | "cache_creation_input_tokens", number>> = {}) => ({ input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...o });
const assistant = (id: string, content: unknown[], u = usage(), model = "claude-haiku-4-5-20251001") =>
  ({ type: "assistant", uuid: `u-${id}-${Math.random()}`, session_id: "x", parent_tool_use_id: null, message: { id, model, role: "assistant", content, usage: u, stop_reason: "end_turn" } }) as unknown as SDKMessage;
const text = (t: string) => ({ type: "text", text: t });
const toolUse = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });
const toolResult = (id: string, content = "ok", isError = false) =>
  ({ type: "user", uuid: `r-${id}`, session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }] } }) as unknown as SDKMessage;
const result = (o: Record<string, unknown> = {}) =>
  ({ type: "result", subtype: "success", is_error: false, result: "final", num_turns: 2, total_cost_usd: 0.002, duration_ms: 5, duration_api_ms: 4, session_id: "x", uuid: "res", usage: usage({ input_tokens: 30, output_tokens: 12, cache_read_input_tokens: 7, cache_creation_input_tokens: 3 }), ...o }) as unknown as SDKMessage;

const HOOKS = [{ matcher: "Bash", hooks: [{ type: "command", command: "deny.sh" }] }];
type Setup = {
  messages?: (SDKMessage | (() => Promise<void>))[];
  throwAfter?: Error;
  status?: unknown[];
  settings?: unknown;
  settingsError?: boolean;
  noParent?: boolean;
  dirty?: (Map<string, string> | undefined)[];
  ask?: InlineClaudeDeps["canUseTool"];
  limits?: InlineClaudeDeps["limits"];
  onTimeLimit?: InlineClaudeDeps["onTimeLimit"];
  mode?: "default" | "bypassPermissions" | "auto";
  supportsAuto?: (model: string) => boolean;
};
function setup(s: Setup = {}) {
  const emitted: Part[] = [];
  const optionsSeen: Options[] = [];
  const runs = new Map<string, () => void>();
  const dirty = [...(s.dirty ?? [])];
  const deps: InlineClaudeDeps = {
    query: (({ options }: { prompt: string; options: Options }) => {
      optionsSeen.push(options);
      const gen = (async function* () {
        for (const m of s.messages ?? []) {
          if (options.abortController?.signal.aborted) return;
          if (typeof m === "function") await m();
          else yield m;
        }
        if (s.throwAfter) throw s.throwAfter;
        // A run without messages left waits for the abort, like a CLI in a long tool.
        if (!(s.messages ?? []).some((m) => typeof m !== "function" && m.type === "result")) await new Promise<void>((r) => (options.abortController?.signal.aborted ? r() : options.abortController?.signal.addEventListener("abort", () => r())));
      })();
      return Object.assign(gen, { close: vi.fn() });
    }) as unknown as InlineClaudeDeps["query"],
    parent: () => ({ cwd: "/proj", permissionMode: s.mode ?? "default", allowBypass: true, additionalDirectories: ["/extra"], allowedTools: ["Bash(git status:*)"] }),
    parentQuery: () =>
      s.noParent
        ? undefined
        : ({
            mcpServerStatus: async () => s.status ?? [],
            getSettings: async () => {
              if (s.settingsError) throw new Error("no settings");
              return s.settings ?? { effective: { permissions: { allow: ["Read(*)"], deny: ["Bash(rm:*)"], ask: ["Edit"], defaultMode: "plan", additionalDirectories: ["/x"] }, hooks: { PreToolUse: HOOKS, SessionStart: [{ hooks: [{ type: "command", command: "echo hi" }] }] } } };
            },
          } as never),
    defaultModel: () => "haiku",
    ...(s.supportsAuto && { supportsAuto: s.supportsAuto }),
    emit: (p) => emitted.push(p),
    canUseTool: s.ask ?? (async () => ({ behavior: "allow", updatedInput: {} })),
    gitDirty: async () => dirty.shift(),
    env: () => ({ PATH: "/bin", ANTHROPIC_API_KEY: "sk-secret", ANTHROPIC_AUTH_TOKEN: "t", CLAUDE_CODE_OAUTH_TOKEN: "oauth" }),
    runs,
    limits: s.limits,
    ...(s.onTimeLimit && { onTimeLimit: s.onTimeLimit }),
  };
  return { deps, emitted, optionsSeen, runs };
}
const run = (s: Setup = {}, spec: Partial<InlineSpec> = {}, hooks: { signal?: AbortSignal; toolUseId?: string } = {}) => {
  const x = setup(s);
  return { ...x, done: runInlineClaude(x.deps, { ...SPEC, ...spec }, { signal: hooks.signal ?? new AbortController().signal, toolUseId: "toolu_main", ...hooks }) };
};
const connected = (name: string, source: string, tools: string[] = [], status = "connected") => ({ name, status, source, config: { type: "stdio", command: name }, tools: tools.map((n) => ({ name: n })) });

describe("runInlineClaude options", () => {
  it("minimizes the query: no settings files, no skills, only the granted tools, no persistence, fixed short system prompt", async () => {
    const { done, optionsSeen } = run({ messages: [result()] });
    await done;
    const o = optionsSeen[0]!;
    expect(o).toMatchObject({
      model: "haiku",
      settingSources: [],
      skills: [],
      tools: ["Read", "Grep", "Glob"],
      mcpServers: {},
      strictMcpConfig: true,
      maxTurns: 10,
      persistSession: false,
      cwd: "/proj",
      additionalDirectories: ["/extra"],
      permissionMode: "default",
      allowDangerouslySkipPermissions: true,
      allowedTools: ["Bash(git status:*)"],
      includePartialMessages: false,
    });
    expect(typeof o.systemPrompt).toBe("string");
    expect((o.systemPrompt as string).length).toBeLessThanOrEqual(600);
    expect(o.abortController).toBeInstanceOf(AbortController);
    expect(typeof o.canUseTool).toBe("function");
  });
  it("parent mode auto falls back to default when the inline model does not support auto", async () => {
    const no = run({ messages: [result()], mode: "auto", supportsAuto: (m) => m !== "haiku" });
    await no.done;
    expect(no.optionsSeen[0]!.permissionMode).toBe("default");
    const yes = run({ messages: [result()], mode: "auto", supportsAuto: (m) => m !== "haiku" }, { model: "sonnet" });
    await yes.done;
    expect(yes.optionsSeen[0]!.permissionMode).toBe("auto");
    const none = run({ messages: [result()], mode: "auto" });
    await none.done;
    expect(none.optionsSeen[0]!.permissionMode).toBe("default");
  });
  it("stores every streamed step for a restore and waits for the write before it returns", { tags: ["regression"] }, async () => {
    const kept: string[] = [];
    let flushed = false;
    const msgs = [assistant("m1", [toolUse("t1", "Grep", { pattern: "foo" })]), toolResult("t1"), assistant("m2", [text("done")]), result()];
    const x = setup({ messages: msgs });
    x.deps.transcript = (id, title) => (kept.push(`open ${id} ${title}`), { append: (m) => void kept.push(m.type), done: async () => (await Promise.resolve(), void (flushed = true)) });
    await runInlineClaude(x.deps, SPEC, { signal: new AbortController().signal, toolUseId: "toolu_main" });
    expect(kept).toEqual(["open toolu_main Find foo", "assistant", "user", "assistant", "result"]);
    expect(flushed).toBe(true);
  });
  it("model: the input first, then the setting", async () => {
    const a = run({ messages: [result()] }, { model: "sonnet" });
    await a.done;
    expect(a.optionsSeen[0]!.model).toBe("sonnet");
  });
  it("copies only allow, deny and ask of the parent's effective permissions and its PreToolUse hooks; other hook events dropped", { tags: ["regression"] }, async () => {
    const { done, optionsSeen } = run({ messages: [result()] });
    await done;
    expect(optionsSeen[0]!.settings).toEqual({ permissions: { allow: ["Read(*)"], deny: ["Bash(rm:*)"], ask: ["Edit"] }, hooks: { PreToolUse: HOOKS }, disableAllHooks: false });
  });
  it("without usable parent permissions or PreToolUse hooks all hooks are off (grants and mode still pass)", { tags: ["regression"] }, async () => {
    for (const s of [{ settingsError: true }, { settings: {} }, { settings: { effective: { permissions: "x" } } }, { settings: { effective: { hooks: { SessionStart: HOOKS, PreToolUse: [] } } } }, { settings: { effective: { disableAllHooks: true, hooks: { PreToolUse: HOOKS } } } }, { noParent: true }]) {
      const { done, optionsSeen } = run({ messages: [result()], ...s });
      await done;
      expect(optionsSeen[0]!.settings).toEqual({ disableAllHooks: true });
    }
  });
  it("env: no API keys, the account token and the rest of the daemon env stay", async () => {
    const { done, optionsSeen } = run({ messages: [result()] });
    await done;
    expect(optionsSeen[0]!.env).toEqual({ PATH: "/bin", CLAUDE_CODE_OAUTH_TOKEN: "oauth" });
  });
  it("the bypass flag is the parent's (off stays off)", () => {
    const o = inlineClaudeOptions({ cwd: "/p", permissionMode: "default", allowBypass: false }, SPEC, { model: "haiku", mcpServers: {}, disallowedTools: [], abort: new AbortController(), env: {}, canUseTool: async () => ({ behavior: "deny", message: "" }) });
    expect(o.allowDangerouslySkipPermissions).toBe(false);
    expect(o.allowedTools).toBeUndefined();
    expect(o.additionalDirectories).toBeUndefined();
  });
});

describe("runInlineClaude mcp grants", () => {
  const status = [connected("playwright", "project", ["navigate", "screenshot"]), connected("claude-ui", "sdk", ["inline_task"]), connected("down", "user", [], "failed"), connected("git", "user", ["log", "diff", "push"])];
  it("a server name passes its config and no disallowed tools", async () => {
    const { done, optionsSeen } = run({ messages: [result()], status }, { mcp: ["playwright"] });
    await done;
    expect(optionsSeen[0]!.mcpServers).toEqual({ playwright: { type: "stdio", command: "playwright" } });
    expect(optionsSeen[0]!.disallowedTools).toBeUndefined();
  });
  it("one tool grants the server and disallows its other tools", async () => {
    const { done, optionsSeen } = run({ messages: [result()], status }, { mcp: ["mcp__git__log", "mcp__git__diff"] });
    await done;
    expect(Object.keys(optionsSeen[0]!.mcpServers!)).toEqual(["git"]);
    expect(optionsSeen[0]!.disallowedTools).toEqual(["mcp__git__push"]);
  });
  it("a whole server wins over a tool of it", async () => {
    const { done, optionsSeen } = run({ messages: [result()], status }, { mcp: ["git", "mcp__git__log"] });
    await done;
    expect(optionsSeen[0]!.disallowedTools).toBeUndefined();
  });
  it("refuses an sdk server, an unknown server and a failed one, naming the connected servers", async () => {
    for (const mcp of ["claude-ui", "nope", "down"]) {
      const x = run({ messages: [result()], status }, { mcp: [mcp] });
      const err = await x.done.catch((e) => e);
      expect(err).toBeInstanceOf(ToolError);
      expect(err.message).toContain("playwright");
      expect(err.message).toContain("git");
      expect(err.message).not.toMatch(/claude-ui, /);
      expect(x.optionsSeen).toHaveLength(0);
    }
  });
  it("an unknown tool of a granted server is refused", async () => {
    await expect(run({ messages: [result()], status }, { mcp: ["mcp__git__nothing"] }).done).rejects.toThrow(/nothing/);
  });
  it("passes a claudeai-proxy config as it is", async () => {
    const proxy = { name: "Gmail", status: "connected", source: "claudeai", config: { type: "claudeai-proxy", url: "https://x/mcp", id: "mcpsrv_1" }, tools: [{ name: "search" }] };
    const { done, optionsSeen } = run({ messages: [result()], status: [proxy] }, { mcp: ["Gmail"] });
    await done;
    expect(optionsSeen[0]!.mcpServers).toEqual({ Gmail: proxy.config });
  });
  it("a grant without a live parent query is a ToolError", async () => {
    await expect(run({ messages: [result()], noParent: true }, { mcp: ["git"] }).done).rejects.toThrow(ToolError);
  });
});

describe("runInlineClaude steps", () => {
  it("emits text, thinking, tool calls, results with parentId = the call; drops the rest", async () => {
    const { done, emitted } = run({
      messages: [
        assistant("m1", [{ type: "thinking", thinking: "hmm", signature: "s" }, text("looking"), toolUse("t1", "Grep", { pattern: "foo" })]),
        toolResult("t1", "a.ts:1"),
        assistant("m2", [text("done")]),
        result(),
      ],
    });
    await done;
    expect(emitted.length).toBeGreaterThan(0);
    expect(emitted.every((p) => p.parentId === "toolu_main")).toBe(true);
    const types = emitted.map((p) => p.type);
    expect(types).toEqual(expect.arrayContaining(["thinking", "assistant_text", "tool_call", "tool_result"]));
    expect(types.every((t) => ["assistant_text", "thinking", "tool_call", "tool_result", "notice"].includes(t))).toBe(true);
    const call = emitted.filter((p) => p.type === "tool_call").at(-1)!;
    expect(call).toMatchObject({ tool: "Grep", status: "done", toolUseId: "t1" });
  });
  it("without the call's id no step reaches the parent log (permission prompts still work)", async () => {
    const x = setup({ messages: [assistant("m1", [text("hi")]), result()] });
    const r = await runInlineClaude(x.deps, SPEC, { signal: new AbortController().signal });
    expect(r.status).toBe("done");
    expect(x.emitted).toEqual([]);
  });
});

describe("runInlineClaude permissions", () => {
  it("canUseTool goes through the parent's flow with the step's id, a bridge adapter and a tagging emit", async () => {
    const ask = vi.fn<InlineClaudeDeps["canUseTool"]>(async (_t, _i, _o, bridge) => {
      bridge.emit({ type: "notice", id: "n", level: "notice", text: "x" } as Part);
      return { behavior: "deny", message: "no" } as PermissionResult;
    });
    const x = setup({ messages: [assistant("m1", [toolUse("t9", "Bash", { command: "ls" })]), result()], ask });
    const p = runInlineClaude(x.deps, { ...SPEC, tools: ["Bash"] }, { signal: new AbortController().signal, toolUseId: "toolu_main" });
    await p;
    const o = x.optionsSeen[0]!;
    const res = await o.canUseTool!("Bash", { command: "ls" }, { signal: new AbortController().signal, toolUseID: "t9" } as never);
    expect(res).toEqual({ behavior: "deny", message: "no" });
    expect(ask.mock.calls[0]![0]).toBe("Bash");
    expect(ask.mock.calls[0]![2].toolUseID).toBe("t9");
    // The bridge emit tags parts with the run's call id.
    expect(x.emitted.find((e) => e.id === "n")?.parentId).toBe("toolu_main");
  });
});

describe("runInlineClaude result", () => {
  it("turns never exceed maxTurns (the SDK counts the turn that hit the limit)", async () => {
    const r = await run({ messages: [assistant("m1", [text("partial")]), result({ subtype: "error_max_turns", is_error: true, num_turns: 2 })] }, { maxTurns: 1 }).done;
    expect(r).toMatchObject({ status: "limit", limit: "turns", turns: 1 });
  });
  it("sums usage, takes the cost and turns from the result and the last assistant text", async () => {
    const { done } = run({
      messages: [
        assistant("m1", [text("first")], usage({ input_tokens: 20, output_tokens: 6, cache_creation_input_tokens: 3 })),
        toolResult("t1"),
        assistant("m2", [text("The answer")], usage({ input_tokens: 10, output_tokens: 6, cache_read_input_tokens: 7 })),
        result(),
      ],
    });
    const r = await done;
    expect(r).toMatchObject({ status: "done", text: "The answer", model: "claude-haiku-4-5-20251001", turns: 2, costUsd: 0.002, filesChanged: [] });
    expect(r.tokens).toEqual({ input: 30, output: 12, cacheRead: 7, cacheWrite: 3 });
    expect(r.durationMs).toBeGreaterThanOrEqual(0);
    expect(r.limit).toBeUndefined();
    expect(r.truncated).toBeUndefined();
  });
  it("a message id streamed in several blocks counts once", async () => {
    const same = usage({ input_tokens: 4, output_tokens: 9 });
    const { done } = run({ messages: [assistant("m1", [text("a")], same), assistant("m1", [toolUse("t1", "Read", {})], same), result({ usage: undefined, num_turns: undefined })] });
    const r = await done;
    expect(r.tokens.input).toBe(4);
    expect(r.tokens.output).toBe(9);
    expect(r.turns).toBe(1);
  });
  it("keeps the tail of a text over 16000 chars and flags it", async () => {
    const long = "a".repeat(10_000) + "b".repeat(10_000);
    const { done } = run({ messages: [assistant("m1", [text(long)]), result()] });
    const r = await done;
    expect(r.text).toBe(long.slice(-16_000));
    expect(r.truncated).toBe(true);
  });
  it("uses the result's text when no assistant text came", async () => {
    const r = await run({ messages: [result({ result: "from result" })] }).done;
    expect(r.text).toBe("from result");
  });
  it("model falls back to the requested one before any reply", async () => {
    const r = await run({ messages: [result()] }, { model: "sonnet" }).done;
    expect(r.model).toBe("sonnet");
  });
});

describe("runInlineClaude limits and stops", () => {
  it("max turns: limit turns with the partial text", async () => {
    const r = await run({ messages: [assistant("m1", [text("partial")]), result({ subtype: "error_max_turns", is_error: true, num_turns: 3 })] }).done;
    expect(r).toMatchObject({ status: "limit", limit: "turns", text: "partial", turns: 3 });
  });
  it("output tokens over the cap abort the run: limit tokens", async () => {
    const x = setup({ messages: [assistant("m1", [text("big")], usage({ output_tokens: INLINE_OUTPUT_TOKENS - 100 })), assistant("m2", [text("bigger")], usage({ output_tokens: 200 }))] });
    const r = await runInlineClaude(x.deps, SPEC, { signal: new AbortController().signal, toolUseId: "toolu_main" });
    expect(r).toMatchObject({ status: "limit", limit: "tokens", text: "bigger" });
    expect(r.tokens.output).toBe(INLINE_OUTPUT_TOKENS + 100);
    expect(x.optionsSeen[0]!.abortController!.signal.aborted).toBe(true);
  });
  it("wall clock: limit time", async () => {
    const r = await run({ messages: [assistant("m1", [text("slow start")])], limits: { timeoutMs: 20 } }).done;
    expect(r).toMatchObject({ status: "limit", limit: "time", text: "slow start" });
  });
  it("wall clock with a move (GH-1075): the limit hook returns more time instead of the stop; the run then ends limit time after it", async () => {
    vi.useFakeTimers();
    try {
      const onTimeLimit = vi.fn(() => 20 * 60_000);
      const x = run({ messages: [assistant("m1", [text("slow start")])], limits: { timeoutMs: 10 * 60_000 }, onTimeLimit });
      let r: unknown;
      void x.done.then((v) => (r = v));
      await vi.advanceTimersByTimeAsync(10 * 60_000 - 1);
      expect(onTimeLimit).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(onTimeLimit).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(20 * 60_000 - 1);
      expect(r).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(r).toMatchObject({ status: "limit", limit: "time", text: "slow start" });
      expect(onTimeLimit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it("abort signal: stopped, with the partial text", async () => {
    const ctrl = new AbortController();
    const x = run({ messages: [assistant("m1", [text("so far")]), async () => ctrl.abort()] }, {}, { signal: ctrl.signal });
    expect(await x.done).toMatchObject({ status: "stopped", text: "so far" });
  });
  it("an already aborted signal stops without starting the query", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const x = run({ messages: [result()] }, {}, { signal: ctrl.signal });
    expect((await x.done).status).toBe("stopped");
  });
  it("a CLI error result and a thrown error: status error with the message and the partial text", async () => {
    const a = await run({ messages: [assistant("m1", [text("p")]), result({ subtype: "error_during_execution", is_error: true, errors: ["boom"] })] }).done;
    expect(a).toMatchObject({ status: "error", text: "p" });
    expect(a.error).toContain("boom");
    const b = await run({ messages: [assistant("m1", [text("q")])], throwAfter: new Error("CLI died") }).done;
    expect(b).toMatchObject({ status: "error", error: "CLI died", text: "q" });
  });
  it("a run that ends in error after a denied Bash step: status denied naming the step, with the last 5 steps; one that finishes despite the denial stays done", { tags: ["regression"] }, async () => {
    const denials = [{ tool_name: "Bash", tool_use_id: "t6", tool_input: { command: "rm -rf build" } }];
    const calls = [1, 2, 3, 4, 5, 6].map((n) => assistant(`m${n}`, [toolUse(`t${n}`, "Bash", { command: `step ${n}` })]));
    const a = await run({ messages: [...calls, toolResult("t6", "No", true), result({ subtype: "error_during_execution", is_error: true, errors: ["[ede_diagnostic] stop_reason=tool_use"], permission_denials: denials })] }).done;
    expect(a).toMatchObject({ status: "denied", error: "The user denied Bash: rm -rf build.", denied: ["Bash: rm -rf build"] });
    expect(a.steps).toEqual(["Bash: step 2", "Bash: step 3", "Bash: step 4", "Bash: step 5", "Bash: step 6 (failed)"]);
    const c = await run({ messages: [calls[5]!, result({ subtype: "error_during_execution", is_error: true, errors: ["API overloaded"], permission_denials: denials })] }).done;
    expect(c).toMatchObject({ status: "error", error: "API overloaded", denied: ["Bash: rm -rf build"] });
    const b = await run({ messages: [calls[5]!, toolResult("t6", "No", true), assistant("m7", [text("went on")]), result({ permission_denials: denials })] }).done;
    expect(b).toMatchObject({ status: "done", text: "went on", denied: ["Bash: rm -rf build"] });
    expect(b.steps).toBeUndefined();
  });
});

describe("runInlineClaude filesChanged", () => {
  it("unions done Edit/Write/NotebookEdit inputs with the git status delta, relative to the folder", async () => {
    const before = new Map([["/proj/dirty.ts", "M"], ["/proj/same.ts", "M"]]);
    const after = new Map([["/proj/dirty.ts", "MM"], ["/proj/same.ts", "M"], ["/proj/new.txt", "??"], ["/elsewhere/x", "??"]]);
    const { done } = run({
      dirty: [before, after],
      messages: [
        assistant("m1", [toolUse("e1", "Edit", { file_path: "/proj/src/a.ts" }), toolUse("w1", "Write", { file_path: "/proj/b.txt" }), toolUse("n1", "NotebookEdit", { notebook_path: "/proj/n.ipynb" }), toolUse("e2", "Edit", { file_path: "/proj/failed.ts" })]),
        toolResult("e1"),
        toolResult("w1"),
        toolResult("n1"),
        toolResult("e2", "denied", true),
        result(),
      ],
    });
    const r = await done;
    expect(r.filesChanged.sort()).toEqual(["b.txt", "dirty.ts", "n.ipynb", "new.txt", "src/a.ts", "/elsewhere/x"].sort());
  });
  it("outside a repository (no git state) only the tool inputs count", async () => {
    const { done } = run({ dirty: [undefined, undefined], messages: [assistant("m1", [toolUse("w1", "Write", { file_path: "/proj/b.txt" })]), toolResult("w1"), result()] });
    expect((await done).filesChanged).toEqual(["b.txt"]);
  });
});

describe("ClaudeSession inline runs", () => {
  /** A session whose first query (the parent) idles and whose later queries (inline runs) are `inline`. */
  async function parentSession(inline: (o: Options) => unknown) {
    const { Session } = await import("../src/session.ts");
    let n = 0;
    const query = ({ options }: { options: Options }) => {
      if (n++ > 0) return inline(options) as never;
      let end!: () => void;
      return Object.assign(
        (async function* () {
          await new Promise<void>((r) => (end = r));
        })(),
        { supportedCommands: async () => [], mcpServerStatus: async () => [], getSettings: async () => ({ effective: { permissions: { allow: ["Read(*)"] } } }), close: () => end?.() },
      ) as never;
    };
    const s = new Session("/tmp", { query: query as never });
    s.prompt("hi");
    await vi.waitFor(() => expect((s.run as unknown as { liveQuery(): unknown }).liveQuery()).toBeDefined());
    return s;
  }
  const hanging = (o: Options) =>
    Object.assign(
      (async function* () {
        await new Promise<void>((r) => o.abortController?.signal.addEventListener("abort", () => r()));
      })(),
      { close: () => {} },
    );
  const hooks = (toolUseId: string) => ({ signal: new AbortController().signal, toolUseId });

  it("a read-only parent's disallowedTools stay blocked in the inline run: not granted, listed as disallowed", async () => {
    const { Session } = await import("../src/session.ts");
    let n = 0;
    let seen: Options | undefined;
    const query = ({ options }: { options: Options }) => {
      if (n++ > 0) {
        seen = options;
        return Object.assign((async function* () { yield result(); })(), { close: () => {} }) as never;
      }
      let end!: () => void;
      return Object.assign((async function* () { await new Promise<void>((r) => (end = r)); })(), { supportedCommands: async () => [], mcpServerStatus: async () => [], getSettings: async () => ({}), close: () => end?.() }) as never;
    };
    const s = new Session("/tmp", { query: query as never, disallowedTools: () => ["Edit", "Write", "NotebookEdit"] } as never);
    s.prompt("hi");
    await vi.waitFor(() => expect((s.run as unknown as { liveQuery(): unknown }).liveQuery()).toBeDefined());
    await s.run.inlineTask!({ ...SPEC, tools: ["Read", "Write", "Edit"] }, hooks("toolu_x"));
    expect(seen!.tools).toEqual(["Read"]);
    expect(seen!.disallowedTools).toEqual(expect.arrayContaining(["Edit", "Write", "NotebookEdit"]));
    await s.close();
  });
  it.skipIf(!canSymlink)("a worker's inline run gets the worker's shared scratch folder as a working directory (GH-792)", { tags: ["regression"] }, async () => {
    const { Session } = await import("../src/session.ts");
    const { wt, shared } = sharedFixture();
    let n = 0;
    let seen: Options | undefined;
    const query = ({ options }: { options: Options }) => {
      if (n++ > 0) {
        seen = options;
        return Object.assign((async function* () { yield result(); })(), { close: () => {} }) as never;
      }
      let end!: () => void;
      return Object.assign((async function* () { await new Promise<void>((r) => (end = r)); })(), { supportedCommands: async () => [], mcpServerStatus: async () => [], getSettings: async () => ({}), close: () => end?.() }) as never;
    };
    const s = new Session(wt, { query: query as never, worker: () => true, uploadDir: () => "/up/x" } as never);
    s.prompt("hi");
    await vi.waitFor(() => expect((s.run as unknown as { liveQuery(): unknown }).liveQuery()).toBeDefined());
    await s.run.inlineTask!(SPEC, hooks("toolu_x"));
    expect(seen!.additionalDirectories).toEqual(["/up/x", shared]);
    await s.close();
  });
  it("stopSubagent(toolUseId) aborts the inline run: result stopped", async () => {
    const s = await parentSession(hanging);
    const p = s.run.inlineTask!(SPEC, hooks("toolu_a"));
    await vi.waitFor(async () => expect(await s.run.stopSubagent("toolu_a")).toBe(true));
    expect((await p).status).toBe("stopped");
    expect(await s.run.stopSubagent("toolu_a")).toBe(false);
    await s.close();
  });
  it("close() aborts every inline run", async () => {
    const s = await parentSession(hanging);
    const a = s.run.inlineTask!(SPEC, hooks("toolu_a"));
    const b = s.run.inlineTask!(SPEC, hooks("toolu_b"));
    await vi.waitFor(async () => expect(await s.run.stopSubagent("nothing")).toBe(false));
    await new Promise((r) => setTimeout(r, 20));
    await s.close();
    expect([(await a).status, (await b).status]).toEqual(["stopped", "stopped"]);
  });
  it("the inline query carries the parent's mode and settings; a step's permission request goes to the parent as a child of the call and the reply reaches the SDK", async () => {
    let seen!: Options;
    const s = await parentSession((o) => {
      seen = o;
      return Object.assign(
        (async function* () {
          yield assistant("m1", [toolUse("t1", "Bash", { command: "ls" })]);
          const r = (await o.canUseTool!("Bash", { command: "ls" }, { signal: new AbortController().signal, toolUseID: "t1", suggestions: [] } as never))!;
          yield toolResult("t1", r.behavior === "allow" ? "files" : "denied", r.behavior !== "allow");
          yield assistant("m2", [text(r.behavior)]);
          yield result();
        })(),
        { close: () => {} },
      );
    });
    const events: import("@claude-ui/protocol").Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const p = s.run.inlineTask!({ ...SPEC, tools: ["Bash"] }, hooks("toolu_main"));
    await vi.waitFor(() => expect(events.some((e) => e.part.type === "permission_request")).toBe(true));
    const req = events.find((e) => e.part.type === "permission_request")!.part as { requestId: string; toolUseId: string; tool: string };
    expect(req).toMatchObject({ tool: "Bash", toolUseId: "t1" });
    const call = events.filter((e) => e.part.id === "t1" && e.part.type === "tool_call").at(-1)!.part;
    expect(call.parentId).toBe("toolu_main");
    expect(s.info().state).toBe("needs_input");
    s.respond(req.requestId, { decision: "allow" } as never);
    const r = await p;
    expect(r.text).toBe("allow");
    expect(seen.permissionMode).toBe("default");
    expect(seen.settings).toEqual({ permissions: { allow: ["Read(*)"] }, disableAllHooks: true });
    await s.close();
  });
  /** An inline query whose Bash step asks; a deny with `interrupt` ends the query like the CLI does (it stops, no result). */
  const asking = (o: Options) =>
    Object.assign(
      (async function* () {
        yield assistant("m1", [toolUse("t1", "Bash", { command: "ls" })]);
        const r = (await o.canUseTool!("Bash", { command: "ls" }, { signal: new AbortController().signal, toolUseID: "t1", suggestions: [] } as never))!;
        if (r.behavior === "deny" && r.interrupt) throw new Error("interrupted by deny");
        yield toolResult("t1", "denied", true);
        yield assistant("m2", [text("went on")]);
        yield result();
      })(),
      { close: () => {} },
    );
  async function pendingStep() {
    const s = await parentSession(asking);
    const events: import("@claude-ui/protocol").Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const p = s.run.inlineTask!({ ...SPEC, tools: ["Bash"] }, hooks("toolu_main"));
    await vi.waitFor(() => expect(events.some((e) => e.part.type === "permission_request")).toBe(true));
    const req = events.find((e) => e.part.type === "permission_request")!.part as { requestId: string };
    return { s, p, req };
  }
  it("a user Deny (bare No) on a bridged step lets the run finish: done", async () => {
    const { s, p, req } = await pendingStep();
    s.respond(req.requestId, { decision: "deny" } as never);
    const r = await p;
    expect(r.status).toBe("done");
    expect(r.text).toBe("went on");
    await s.close();
  });
  it("Stop (interruptPending) during a pending bridged step ends the run: stopped", async () => {
    const { s, p } = await pendingStep();
    (s.run as unknown as { session: { interruptPending(): void } }).session.interruptPending();
    expect((await p).status).toBe("stopped");
    await s.close();
  });
  it("allow_always on a bridged step request appends the session grant to the parent: the next inline query allows the rule", async () => {
    const suggestion = { type: "addRules", rules: [{ toolName: "Bash", ruleContent: "ls:*" }], behavior: "allow", destination: "session" };
    const seen: Options[] = [];
    const s = await parentSession((o) => {
      seen.push(o);
      return Object.assign(
        (async function* () {
          if (seen.length === 1) await o.canUseTool!("Bash", { command: "ls" }, { signal: new AbortController().signal, toolUseID: "t1", suggestions: [suggestion] } as never);
          yield result();
        })(),
        { close: () => {} },
      );
    });
    const events: import("@claude-ui/protocol").Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    const p = s.run.inlineTask!({ ...SPEC, tools: ["Bash"] }, hooks("toolu_main"));
    await vi.waitFor(() => expect(events.some((e) => e.part.type === "permission_request")).toBe(true));
    const req = events.find((e) => e.part.type === "permission_request")!.part as { requestId: string };
    s.respond(req.requestId, { decision: "allow_always" } as never);
    await p;
    expect(seen[0]!.allowedTools ?? []).not.toContain("Bash(ls:*)");
    await s.run.inlineTask!(SPEC, hooks("toolu_next"));
    expect(seen[1]!.allowedTools).toContain("Bash(ls:*)");
    await s.close();
  });
});

describe("ClaudeSession background inline runs (GH-1075)", () => {
  type Seen = { content: string; shouldQuery?: boolean };
  const end = () => ({ type: "result", subtype: "success", uuid: `res-${Math.random()}`, session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] });
  /** A parent CLI that answers each input with a result (`work` waits for `release`), and later queries are the inline runs. */
  async function idleParent(inline: (o: Options) => unknown, restored?: unknown[], extra: Record<string, unknown> = {}) {
    const { Session } = await import("../src/session.ts");
    const seen: Seen[] = [];
    let send: (m: unknown) => void = () => {};
    let release = () => {};
    const hold = new Promise<void>((r) => (release = r));
    const query = ({ prompt, options }: { prompt: unknown; options: Options }) => {
      if (typeof prompt === "string") return inline(options) as never;
      const out: unknown[] = [];
      let wake = () => {};
      let closed = false;
      const emit = (m: unknown) => (out.push(m), wake());
      send = emit;
      void (async () => {
        for await (const m of prompt as AsyncIterable<{ uuid: string; message: { content: unknown }; shouldQuery?: boolean }>) {
          seen.push({ content: String(m.message.content), shouldQuery: m.shouldQuery });
          if (m.shouldQuery === false) emit({ ...m, session_id: "x", isReplay: true });
          else if (m.message.content === "work") void hold.then(() => emit(end()));
          else emit(end());
        }
      })();
      return Object.assign(
        (async function* () {
          while (!closed) {
            while (out.length) yield out.shift() as never;
            await new Promise<void>((r) => (wake = r));
          }
        })(),
        { supportedCommands: async () => [], mcpServerStatus: async () => [], getSettings: async () => ({}), getContextUsage: async () => ({}), backgroundTasks: async () => false, interrupt: async () => {}, rewindFiles: async () => ({ canRewind: true, filesChanged: [] }), close: () => ((closed = true), wake()) },
      ) as never;
    };
    const s = restored ? Session.restore("restored-1", "/tmp", restored as never, { query: query as never, ...extra }) : new Session("/tmp", { query: query as never, ...extra });
    const events: import("@claude-ui/protocol").Event[] = [];
    s.subscribe(0, (e) => events.push(e));
    if (!restored) {
      s.prompt("hi");
      await vi.waitFor(() => expect(seen).toHaveLength(1));
      await vi.waitFor(() => expect(s.info().state).toBe("idle"));
    }
    return { s, seen, events, release, send: (m: unknown) => send(m), notices: () => seen.filter((m) => m.content.startsWith("<task-notification>")) };
  }
  /** An inline run that waits for `go()`, then answers; aborted it ends. */
  const gated = () => {
    let go = () => {};
    const gate = new Promise<void>((r) => (go = r));
    const inline = (o: Options) =>
      Object.assign(
        (async function* () {
          yield assistant("m1", [text("partial")]);
          await Promise.race([gate, new Promise<void>((r) => o.abortController?.signal.addEventListener("abort", () => r()))]);
          if (o.abortController?.signal.aborted) return;
          yield assistant("m2", [text("2 failing: a.test.ts:3")]);
          yield result();
        })(),
        { close: () => {} },
      );
    return { inline, go: () => go() };
  };
  const bg = (toolUseId = "toolu_bg") => ({ signal: new AbortController().signal, toolUseId, background: true });
  const finalOf = (events: import("@claude-ui/protocol").Event[], id = "toolu_bg") => {
    const r = events.filter((e) => e.part.type === "tool_result" && e.part.id === `${id}:result`).at(-1)?.part as { output: string } | undefined;
    return r && JSON.parse(r.output);
  };

  it("runs on while the parent is idle (working, 30 min limit); its end updates the card (same part id) and a notice starts a turn", async () => {
    const g = gated();
    const t = await idleParent(g.inline);
    const p = t.s.run.inlineTask!(SPEC, bg());
    await vi.waitFor(() => expect(t.events.some((e) => e.part.parentId === "toolu_bg")).toBe(true));
    expect(t.s.info().state).toBe("idle");
    expect(t.s.working()).toBe(true);
    g.go();
    expect((await p).status).toBe("done");
    expect(finalOf(t.events)).toMatchObject({ status: "done", background: true, text: "2 failing: a.test.ts:3" });
    await vi.waitFor(() => expect(t.notices()).toHaveLength(1));
    const n = t.notices()[0]!;
    expect(n.shouldQuery).toBeUndefined();
    expect(n.content).toContain("<task-type>inline_task</task-type>\n<status>completed</status>");
    expect(n.content).toContain("<tool-use-id>toolu_bg</tool-use-id>");
    await vi.waitFor(() => expect(t.s.working()).toBe(false));
    await t.s.close();
  });

  it("a placeholder the CLI streams after the run ended does not replace the final result on the card", async () => {
    const g = gated();
    const t = await idleParent(g.inline);
    g.go();
    await t.s.run.inlineTask!(SPEC, bg());
    t.send(assistant("pm", [toolUse("toolu_bg", "mcp__claude-ui__inline_task", { prompt: "Find foo", run_in_background: true })]));
    t.send(toolResult("toolu_bg", JSON.stringify({ status: "running", background: true, id: "toolu_bg", title: "Find foo", note: "x" })));
    await vi.waitFor(() => expect(t.events.filter((e) => e.part.type === "tool_result" && e.part.id === "toolu_bg:result").length).toBeGreaterThanOrEqual(2));
    expect(finalOf(t.events)).toMatchObject({ status: "done", text: "2 failing: a.test.ts:3" });
    await t.s.close();
  });

  it("a notice that ends while a turn runs waits for the turn's end", async () => {
    const g = gated();
    const t = await idleParent(g.inline);
    const p = t.s.run.inlineTask!(SPEC, bg());
    t.s.prompt("work");
    g.go();
    await p;
    await new Promise((r) => setTimeout(r, 30));
    expect(t.notices()).toHaveLength(0);
    t.release();
    await vi.waitFor(() => expect(t.notices()).toHaveLength(1));
    await t.s.close();
  });

  it("Stop on the card ends it stopped; the notice goes in without a turn", async () => {
    const g = gated();
    const t = await idleParent(g.inline);
    const p = t.s.run.inlineTask!(SPEC, bg());
    await vi.waitFor(async () => expect(await t.s.run.stopSubagent("toolu_bg")).toBe(true));
    expect((await p).status).toBe("stopped");
    await vi.waitFor(() => expect(t.notices()).toHaveLength(1));
    expect(t.notices()[0]).toMatchObject({ shouldQuery: false, content: expect.stringContaining("<status>stopped</status>") });
    expect(finalOf(t.events)).toMatchObject({ status: "stopped" });
    await vi.waitFor(() => expect(t.s.working()).toBe(false));
    expect(t.s.info().state).toBe("idle");
    await t.s.close();
  });

  it("the parent's Stop (interrupt) leaves it running; close() stops it and sends no notice", async () => {
    const g = gated();
    const t = await idleParent(g.inline);
    const p = t.s.run.inlineTask!(SPEC, bg());
    t.s.prompt("work");
    await t.s.interrupt();
    await new Promise((r) => setTimeout(r, 30));
    expect(t.s.working()).toBe(true);
    let settled = false;
    void p.then(() => (settled = true));
    await new Promise((r) => setTimeout(r, 10));
    expect(settled).toBe(false);
    await t.s.close();
    expect((await p).status).toBe("stopped");
    expect(t.notices()).toHaveLength(0);
  });

  describe("move to background (GH-1075 slice 5)", () => {
    const fg = (toolUseId = "toolu_fg") => {
      const ctrl = new AbortController();
      const seen = { moved: 0 };
      return { hooks: { signal: ctrl.signal, toolUseId, moved: () => void seen.moved++ }, seen };
    };

    it("backgroundShell(call id) moves a running foreground run: the call is told, the run goes on through the parent's Stop, its end updates the card and sends a notice", async () => {
      const g = gated();
      const t = await idleParent(g.inline);
      const f = fg();
      const p = t.s.run.inlineTask!(SPEC, f.hooks);
      await vi.waitFor(() => expect(t.events.some((e) => e.part.parentId === "toolu_fg")).toBe(true));
      expect(t.s.working()).toBe(false);
      expect(await t.s.run.backgroundShell("toolu_fg")).toBe(true);
      expect(f.seen.moved).toBe(1);
      expect(await t.s.run.backgroundShell("toolu_fg")).toBe(false);
      expect(t.s.working()).toBe(true);
      t.s.prompt("work");
      await t.s.interrupt();
      await new Promise((r) => setTimeout(r, 20));
      expect(t.s.working()).toBe(true);
      g.go();
      expect((await p).status).toBe("done");
      expect(finalOf(t.events, "toolu_fg")).toMatchObject({ status: "done", background: true, text: "2 failing: a.test.ts:3" });
      t.release();
      await vi.waitFor(() => expect(t.notices()).toHaveLength(1));
      expect(t.notices()[0]!.content).toContain("<tool-use-id>toolu_fg</tool-use-id>");
      await vi.waitFor(() => expect(t.s.working()).toBe(false));
      await t.s.close();
    });

    it("an unmoved foreground run ends with its result only: no card update, no notice; a move after the end is refused", async () => {
      const g = gated();
      const t = await idleParent(g.inline);
      const f = fg();
      const p = t.s.run.inlineTask!(SPEC, f.hooks);
      await vi.waitFor(() => expect(t.events.some((e) => e.part.parentId === "toolu_fg")).toBe(true));
      g.go();
      expect((await p).status).toBe("done");
      expect(await t.s.run.backgroundShell("toolu_fg")).toBe(false);
      expect(f.seen.moved).toBe(0);
      expect(finalOf(t.events, "toolu_fg")).toBeUndefined();
      await new Promise((r) => setTimeout(r, 20));
      expect(t.notices()).toHaveLength(0);
      await t.s.close();
    });

    it("a step's ask open at the move: the parent's Stop denies the step, not the run, which goes on", async () => {
      const t = await idleParent((o) =>
        Object.assign(
          (async function* () {
            yield assistant("m1", [toolUse("t1", "Bash", { command: "npm test" })]);
            const r = (await o.canUseTool!("Bash", { command: "npm test" }, { signal: new AbortController().signal, toolUseID: "t1", suggestions: [] } as never))!;
            yield toolResult("t1", r.behavior === "allow" ? "ok" : "denied", r.behavior !== "allow");
            yield result();
          })(),
          { close: () => {} },
        ),
      );
      const p = t.s.run.inlineTask!({ ...SPEC, title: "Run the tests", tools: ["Bash"] }, fg().hooks);
      await vi.waitFor(() => expect(t.events.some((e) => e.part.type === "permission_request")).toBe(true));
      expect(await t.s.run.backgroundShell("toolu_fg")).toBe(true);
      t.s.prompt("work");
      await t.s.interrupt();
      // The run was not stopped: the denied step lets it finish.
      expect((await p).status).toBe("done");
      await t.s.close();
    });

    it("a step's ask made after the move is titled as the background task's (the web shows part.title in the permission panel)", async () => {
      let ask!: () => void;
      const asked = new Promise<void>((r) => (ask = r));
      const t = await idleParent((o) =>
        Object.assign(
          (async function* () {
            yield assistant("m1", [toolUse("t1", "Bash", { command: "npm test" })]);
            await asked;
            const r = (await o.canUseTool!("Bash", { command: "npm test" }, { signal: new AbortController().signal, toolUseID: "t1", suggestions: [] } as never))!;
            yield toolResult("t1", r.behavior === "allow" ? "ok" : "denied");
            yield result();
          })(),
          { close: () => {} },
        ),
      );
      const p = t.s.run.inlineTask!({ ...SPEC, title: "Run the tests", tools: ["Bash"] }, fg().hooks);
      await vi.waitFor(() => expect(t.events.some((e) => e.part.parentId === "toolu_fg")).toBe(true));
      expect(await t.s.run.backgroundShell("toolu_fg")).toBe(true);
      ask();
      await vi.waitFor(() => expect(t.events.some((e) => e.part.type === "permission_request")).toBe(true));
      const req = t.events.find((e) => e.part.type === "permission_request")!.part as { requestId: string; title?: string };
      expect(req.title).toBe('Background inline task "Run the tests" asks to use Bash');
      t.s.respond(req.requestId, { decision: "allow" } as never);
      expect((await p).status).toBe("done");
      await t.s.close();
    });

    it("a move is refused once the query of the run ended (its result is on the way)", async () => {
      const t = await idleParent(() =>
        Object.assign(
          (async function* () {
            yield assistant("m1", [text("done")]);
            yield result();
          })(),
          { close: () => {} },
        ),
      );
      const f = fg();
      const p = t.s.run.inlineTask!(SPEC, f.hooks);
      await p;
      expect(await t.s.run.backgroundShell("toolu_fg")).toBe(false);
      expect(f.seen.moved).toBe(0);
      await t.s.close();
    });

    it("a moved run can be stopped from its card: stopped notice without a turn; close() stops it silently", async () => {
      const g = gated();
      const t = await idleParent(g.inline);
      const p = t.s.run.inlineTask!(SPEC, fg().hooks);
      await vi.waitFor(() => expect(t.events.some((e) => e.part.parentId === "toolu_fg")).toBe(true));
      await t.s.run.backgroundShell("toolu_fg");
      expect(await t.s.run.stopSubagent("toolu_fg")).toBe(true);
      expect((await p).status).toBe("stopped");
      await vi.waitFor(() => expect(t.notices()).toHaveLength(1));
      expect(t.notices()[0]).toMatchObject({ shouldQuery: false });
      const h = gated();
      const u = await idleParent(h.inline);
      const q = u.s.run.inlineTask!(SPEC, fg("toolu_x").hooks);
      await vi.waitFor(() => expect(u.events.some((e) => e.part.parentId === "toolu_x")).toBe(true));
      await u.s.run.backgroundShell("toolu_x");
      await u.s.close();
      expect((await q).status).toBe("stopped");
      expect(u.notices()).toHaveLength(0);
      await t.s.close();
    });

    it("at the 10 min foreground limit the run moves to the background instead of stopping, and runs on to 30 min in all", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const g = gated();
        const t = await idleParent(g.inline);
        const f = fg();
        let r: unknown;
        void t.s.run.inlineTask!(SPEC, f.hooks).then((v) => (r = v));
        await vi.waitFor(() => expect(t.events.some((e) => e.part.parentId === "toolu_fg")).toBe(true));
        // (waitFor above moved the fake clock a little: margins of minutes, not ms.)
        await vi.advanceTimersByTimeAsync(9 * 60_000);
        expect(f.seen.moved).toBe(0);
        await vi.advanceTimersByTimeAsync(2 * 60_000);
        expect(f.seen.moved).toBe(1);
        expect(r).toBeUndefined();
        expect(t.s.working()).toBe(true);
        await vi.advanceTimersByTimeAsync(18 * 60_000);
        expect(r).toBeUndefined();
        await vi.advanceTimersByTimeAsync(2 * 60_000);
        await vi.waitFor(() => expect(r).toMatchObject({ status: "limit", limit: "time" }));
        expect(finalOf(t.events, "toolu_fg")).toMatchObject({ status: "limit", limit: "time", background: true });
        await t.s.close();
      } finally {
        vi.useRealTimers();
      }
    });

    it("a run moved earlier by the button also gets the 30 min total, not the 10 min stop", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const g = gated();
        const t = await idleParent(g.inline);
        let r: unknown;
        void t.s.run.inlineTask!(SPEC, fg().hooks).then((v) => (r = v));
        await vi.waitFor(() => expect(t.events.some((e) => e.part.parentId === "toolu_fg")).toBe(true));
        await t.s.run.backgroundShell("toolu_fg");
        await vi.advanceTimersByTimeAsync(10 * 60_000 + 5_000);
        expect(r).toBeUndefined();
        await vi.advanceTimersByTimeAsync(20 * 60_000);
        await vi.waitFor(() => expect(r).toMatchObject({ status: "limit", limit: "time" }));
        await t.s.close();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("a step's permission ask while the parent is idle: needs input, titled as the background task's; the answer returns to idle", async () => {
    const t = await idleParent((o) =>
      Object.assign(
        (async function* () {
          yield assistant("m1", [toolUse("t1", "Bash", { command: "npm test" })]);
          const r = (await o.canUseTool!("Bash", { command: "npm test" }, { signal: new AbortController().signal, toolUseID: "t1", suggestions: [] } as never))!;
          yield toolResult("t1", r.behavior === "allow" ? "ok" : "denied", r.behavior !== "allow");
          yield result();
        })(),
        { close: () => {} },
      ),
    );
    const p = t.s.run.inlineTask!({ ...SPEC, title: "Run the tests", tools: ["Bash"] }, bg());
    await vi.waitFor(() => expect(t.events.some((e) => e.part.type === "permission_request")).toBe(true));
    const req = t.events.find((e) => e.part.type === "permission_request")!.part as { requestId: string; title?: string };
    expect(req.title).toBe('Background inline task "Run the tests" asks to use Bash');
    expect(t.s.info().state).toBe("needs_input");
    t.s.respond(req.requestId, { decision: "allow" } as never);
    expect(t.s.info().state).toBe("idle");
    expect((await p).status).toBe("done");
    await t.s.close();
  });

  it("refuses a background run without the call id", async () => {
    const t = await idleParent(gated().inline);
    await expect(t.s.run.inlineTask!(SPEC, { ...bg(), toolUseId: undefined } as never)).rejects.toThrow(ToolError);
    await t.s.close();
  });

  it("restore: a placeholder without its notice shows stopped (daemon stopped); the first prompt tells the model without a turn of its own", async () => {
    const msg = (type: string, uuid: string, content: unknown) => ({ type, uuid, session_id: "x", parent_tool_use_id: null, message: { id: `m-${uuid}`, role: type, content } });
    const history = [
      msg("user", "u1", "run the tests"),
      msg("assistant", "a1", [{ type: "tool_use", id: "toolu_bg", name: "mcp__claude-ui__inline_task", input: { prompt: "Run the tests", run_in_background: true } }]),
      msg("user", "r1", [{ type: "tool_result", tool_use_id: "toolu_bg", content: [{ type: "text", text: JSON.stringify({ status: "running", background: true, id: "toolu_bg", title: "Run the tests", note: "x" }) }] }]),
    ];
    const t = await idleParent(gated().inline, history);
    expect(finalOf(t.s.snapshot().snapshot.page.parts.map((part) => ({ part })) as never)).toMatchObject({ status: "stopped", orphan: true });
    t.s.prompt("next");
    await vi.waitFor(() => expect(t.seen.length).toBeGreaterThanOrEqual(2));
    expect(t.seen[0]).toMatchObject({ shouldQuery: false, content: expect.stringContaining('<summary>Inline task "Run the tests" stopped: the daemon restarted</summary>') });
    expect(t.seen[1]!.content).toBe("next");
    await t.s.close();
  });

  describe("model tools and lows (GH-1075 slice 2)", () => {
    const history = (id = "toolu_bg") => {
      const msg = (type: string, uuid: string, content: unknown) => ({ type, uuid, session_id: "x", parent_tool_use_id: null, message: { id: `m-${uuid}`, role: type, content } });
      return [
        msg("user", "u1", "run the tests"),
        msg("assistant", "a1", [{ type: "tool_use", id, name: "mcp__claude-ui__inline_task", input: { prompt: "Run the tests", run_in_background: true } }]),
        msg("user", "r1", [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: JSON.stringify({ status: "running", background: true, id, title: "Run the tests", note: "x" }) }] }]),
      ];
    };

    it("inlineOutput: progress while it runs (model, turns, tokens, last steps, duration); the result once it ended; unknown id undefined; another session knows nothing", async () => {
      const g = gated();
      const t = await idleParent(g.inline);
      const other = await idleParent(g.inline);
      const p = t.s.run.inlineTask!({ ...SPEC, title: "Run the tests" }, bg());
      await vi.waitFor(() => expect(t.s.run.inlineOutput!("toolu_bg")).toMatchObject({ status: "running", title: "Run the tests", turns: 1 }));
      const live = t.s.run.inlineOutput!("toolu_bg")!;
      expect(live.model).toBe("claude-haiku-4-5-20251001");
      expect(live.tokens.output).toBe(5);
      expect(live.durationMs).toBeGreaterThanOrEqual(0);
      expect(live.result).toBeUndefined();
      expect(t.s.run.inlineOutput!("nope")).toBeUndefined();
      expect(other.s.run.inlineOutput!("toolu_bg")).toBeUndefined();
      g.go();
      await p;
      const done = t.s.run.inlineOutput!("toolu_bg")!;
      expect(done).toMatchObject({ status: "done", title: "Run the tests", result: { status: "done", text: "2 failing: a.test.ts:3" } });
      await t.s.close();
      await other.s.close();
    });

    it("inlineStop: stops a running run (stopped notice without a turn); an ended run reports its status; unknown id undefined", async () => {
      const g = gated();
      const t = await idleParent(g.inline);
      const p = t.s.run.inlineTask!(SPEC, bg());
      await vi.waitFor(() => expect(t.s.working()).toBe(true));
      expect(t.s.run.inlineStop!("toolu_bg")).toEqual({ status: "stopped" });
      expect((await p).status).toBe("stopped");
      await vi.waitFor(() => expect(t.notices()).toHaveLength(1));
      expect(t.notices()[0]).toMatchObject({ shouldQuery: false, content: expect.stringContaining("<status>stopped</status>") });
      expect(t.s.run.inlineStop!("toolu_bg")).toEqual({ status: "stopped", ended: true });
      expect(t.s.run.inlineStop!("nope")).toBeUndefined();
      await t.s.close();
    });

    it("a stop that comes while the run is finishing still ends it stopped (no completed notice with a turn)", async () => {
      let finish = () => {};
      const t = await idleParent(() =>
        Object.assign(
          (async function* () {
            yield assistant("m1", [text("all passed")]);
            yield result();
            // The run's abort is gone once the loop ends; the result is still being collected.
            await new Promise<void>((r) => (finish = r));
          })(),
          { close: () => {} },
        ),
      );
      const p = t.s.run.inlineTask!(SPEC, { ...bg(), });
      await vi.waitFor(() => expect(t.s.run.inlineOutput!("toolu_bg")?.turns).toBe(1));
      // The finishing window: the run's abort is already unregistered (the real window is the git status read after the loop).
      (t.s.run as unknown as { inlineRuns: Map<string, () => void> }).inlineRuns.delete("toolu_bg");
      expect(t.s.run.inlineStop!("toolu_bg")).toEqual({ status: "stopped" });
      finish();
      await p;
      await vi.waitFor(() => expect(t.notices()).toHaveLength(1));
      expect(t.notices()[0]).toMatchObject({ shouldQuery: false, content: expect.stringContaining("<status>stopped</status>") });
      await t.s.close();
    });

    it("ended runs stay readable for 20 runs and 1 hour", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        const t = await idleParent((o) => Object.assign((async function* () { yield assistant("m", [text("x")]); yield result(); })(), { close: () => {} }));
        for (let i = 0; i < 22; i++) await t.s.run.inlineTask!({ ...SPEC, title: `r${i}` }, bg(`toolu_${i}`));
        expect(t.s.run.inlineOutput!("toolu_0")).toBeUndefined();
        expect(t.s.run.inlineOutput!("toolu_1")).toBeUndefined();
        expect(t.s.run.inlineOutput!("toolu_2")).toMatchObject({ status: "done" });
        expect(t.s.run.inlineOutput!("toolu_21")).toMatchObject({ status: "done" });
        vi.setSystemTime(Date.now() + 61 * 60_000);
        expect(t.s.run.inlineOutput!("toolu_21")).toBeUndefined();
        await t.s.close();
      } finally {
        vi.useRealTimers();
      }
    });

    it("close() records why the run stopped: a later restore says the session was closed, not that the daemon restarted", async () => {
      const dir = mkdtempSync(join(tmpdir(), "inline-stop-"));
      const g = gated();
      const first = await idleParent(g.inline, undefined, { subagentsDir: () => dir });
      const p = first.s.run.inlineTask!(SPEC, bg());
      await first.s.close();
      await p;
      const t = await idleParent(gated().inline, history(), { subagentsDir: () => dir });
      expect(finalOf(t.s.snapshot().snapshot.page.parts.map((part) => ({ part })) as never)).toMatchObject({ status: "stopped", orphan: true, reason: "closed" });
      t.s.prompt("next");
      await vi.waitFor(() => expect(t.seen.length).toBeGreaterThanOrEqual(2));
      expect(t.seen[0]!.content).toContain("stopped: the session was closed</summary>");
      await t.s.close();
    });

    it("/clear records why the run stopped: the old transcript restores with 'the conversation was cleared'", async () => {
      const dir = mkdtempSync(join(tmpdir(), "inline-clear-"));
      const g = gated();
      const t = await idleParent(g.inline, undefined, { subagentsDir: () => dir });
      const p = t.s.run.inlineTask!(SPEC, bg());
      await vi.waitFor(() => expect(t.s.working()).toBe(true));
      t.send({ type: "conversation_reset", new_conversation_id: "c2", trigger: "clear", user_message_uuid: "u-clear", uuid: "cr1", session_id: "x" });
      t.send({ type: "system", subtype: "init", uuid: "init2", session_id: "x2" });
      expect((await p).status).toBe("stopped");
      await vi.waitFor(() => expect(readdirSync(dir).some((f) => f.endsWith(".stopped.json"))).toBe(true));
      expect(JSON.parse(readFileSync(join(dir, "inline-toolu_bg.stopped.json"), "utf8"))).toEqual({ reason: "cleared" });
      await t.s.close();
    });

    it("/clear while a background run's ask is pending cancels the ask", async () => {
      const t = await idleParent((o) =>
        Object.assign(
          (async function* () {
            yield assistant("m1", [toolUse("t1", "Bash", { command: "npm test" })]);
            await o.canUseTool!("Bash", { command: "npm test" }, { signal: o.abortController!.signal, toolUseID: "t1", suggestions: [] } as never);
            yield result();
          })(),
          { close: () => {} },
        ),
      );
      const p = t.s.run.inlineTask!({ ...SPEC, tools: ["Bash"] }, bg());
      await vi.waitFor(() => expect(t.s.info().state).toBe("needs_input"));
      t.send({ type: "conversation_reset", new_conversation_id: "c2", trigger: "clear", user_message_uuid: "u-clear", uuid: "cr1", session_id: "x" });
      t.send({ type: "system", subtype: "init", uuid: "init2", session_id: "x2" });
      await p;
      expect(t.s.pendingCount()).toBe(0);
      expect(t.s.info().state).not.toBe("needs_input");
    });

    it("a notice that ended while another run's ask was pending (parent idle) is sent when the last answer lands", async () => {
      const gate = gated();
      let n = 0;
      const t = await idleParent((o) => {
        if (n++ > 0) return Object.assign((async function* () { yield assistant("q", [text("quick")]); yield result(); })(), { close: () => {} });
        return Object.assign(
          (async function* () {
            yield assistant("m1", [toolUse("t1", "Bash", { command: "npm test" })]);
            const r = (await o.canUseTool!("Bash", { command: "npm test" }, { signal: new AbortController().signal, toolUseID: "t1", suggestions: [] } as never))!;
            yield toolResult("t1", r.behavior === "allow" ? "ok" : "denied", r.behavior !== "allow");
            yield result();
          })(),
          { close: () => {} },
        );
      });
      void gate;
      const a = t.s.run.inlineTask!({ ...SPEC, title: "A", tools: ["Bash"] }, bg("toolu_a"));
      await vi.waitFor(() => expect(t.s.info().state).toBe("needs_input"));
      await t.s.run.inlineTask!({ ...SPEC, title: "B" }, bg("toolu_b"));
      expect(t.notices()).toHaveLength(0);
      const req = t.events.find((e) => e.part.type === "permission_request")!.part as { requestId: string };
      t.s.respond(req.requestId, { decision: "allow" } as never);
      await a;
      await vi.waitFor(() => expect(t.notices()).toHaveLength(2));
      expect(t.notices().map((m) => /<task-id>(\w+)/.exec(m.content)?.[1]).sort()).toEqual(["toolu_a", "toolu_b"]);
      await t.s.close();
    });

    it("a rewind is refused while a background inline run runs: stop it first; afterwards it works", async () => {
      const g = gated();
      const t = await idleParent(g.inline, undefined, {});
      const userId = t.events.find((e) => e.part.type === "user_text")!.part.id;
      const p = t.s.run.inlineTask!(SPEC, bg());
      await vi.waitFor(() => expect(t.s.working()).toBe(true));
      await expect(t.s.rewind(userId, "code")).rejects.toThrow(/background inline task is running: stop it first/);
      t.s.run.inlineStop!("toolu_bg");
      await p;
      await expect(t.s.rewind(userId, "code")).resolves.not.toThrow();
      await t.s.close();
    });

    it("after the files of a rewind are restored, a waiting notice is sent", async () => {
      const t = await idleParent(gated().inline);
      const userId = t.events.find((e) => e.part.type === "user_text")!.part.id;
      (t.s.run as unknown as { notices: { turn: boolean; content: string }[] }).notices.push({ turn: false, content: "<task-notification>\n<task-id>toolu_x</task-id>\n<tool-use-id>toolu_x</tool-use-id>\n<task-type>inline_task</task-type>\n<status>stopped</status>\n<summary>s</summary>\n</task-notification>" });
      await t.s.rewind(userId, "code");
      await vi.waitFor(() => expect(t.notices()).toHaveLength(1));
      await t.s.close();
    });
  });
});
