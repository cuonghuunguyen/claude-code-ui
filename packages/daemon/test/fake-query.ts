// Fake SDK query(): answers each input message with the next turn of a recorded fixture.
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { taskDirs } from "../src/shell-output.ts";
import type { ModelInfo, Options, PermissionResult, PermissionUpdate, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

const lines: SDKMessage[] = readFileSync(
  new URL("../../protocol/test/fixtures/two-turn-text.jsonl", import.meta.url),
  "utf8",
).trim().split("\n").map((l) => JSON.parse(l));

const turns: SDKMessage[][] = [[]];
for (const m of lines) {
  turns.at(-1)!.push(m);
  if (m.type === "result") turns.push([]);
}

export const calls: Options[] = [];
export const setModelCalls: (string | undefined)[] = [];
/** setPermissionMode() and applyFlagSettings() calls. */
export const controlCalls: unknown[] = [];
export const models: ModelInfo[] = [
  { value: "default", resolvedModel: "claude-opus-5-5", displayName: "Default (recommended)", description: "" },
  { value: "haiku", resolvedModel: "claude-haiku-4-5-20251001", displayName: "Haiku 4.5", description: "" },
  { value: "sonnet", resolvedModel: "claude-sonnet-5-5", displayName: "Sonnet 5.5", description: "", supportsAutoMode: true },
];
export const inputs: SDKUserMessage[] = [];
/** rewindFiles() calls, and the files each dry run reports (set per test). */
export const rewinds: { id: string; dryRun?: boolean }[] = [];
export const checkpointFiles: { files: string[] } = { files: ["/repo/a.ts"] };
export let closed = 0;
/** Options of each fakeQuery that was closed. */
export const closedQueries: Options[] = [];
/** getContextUsage() answer, shaped like the real one (trimmed; probe in development-docs/GH-27/probe.log). */
export const fakeUsage = {
  totalTokens: 25815,
  maxTokens: 1000000,
  rawMaxTokens: 1000000,
  percentage: 3,
  model: "claude-opus-5-5",
  categories: [
    { name: "System tools", tokens: 5161, color: "inactive", kind: "used" },
    // Deferred by kind only: classify on kind, never on the English name or the optional isDeferred.
    { name: "MCP tools", tokens: 22172, color: "inactive", kind: "deferred" },
    { name: "Messages", tokens: 20654, color: "purple", kind: "used" },
    { name: "Autocompact buffer", tokens: 33000, color: "inactive", kind: "buffer" },
    { name: "Free space", tokens: 941185, color: "promptBorder", kind: "free" },
  ],
};
/** Options of the query each getContextUsage() call went to, and the call's own options. */
export const usageCalls: { options: Options; opts?: object }[] = [];

/** usage_EXPERIMENTAL...() answer, shaped like the real one (trimmed; probe in development-docs/GH-26/probe.log). */
export const fakePlanUsage = {
  session: { total_cost_usd: 0, total_api_duration_ms: 0, total_duration_ms: 1, total_lines_added: 0, total_lines_removed: 0, model_usage: {} },
  subscription_type: "team",
  rate_limits_available: true,
  rate_limits: {
    five_hour: { utilization: 55, resets_at: "2026-10-01T11:40:00.938490+00:00" },
    seven_day: { utilization: 44, resets_at: "2026-10-03T17:00:00.938512+00:00" },
    seven_day_opus: null,
    seven_day_sonnet: null,
    // Untyped in SDK 0.3.285's get_usage reply, present in the real one (typed on SDKUsageReport).
    limits: [
      { kind: "session", group: "session", percent: 55, severity: "normal", resets_at: "2026-10-01T11:40:00.938490+00:00", scope: null, is_active: true },
      { kind: "weekly_all", group: "weekly", percent: 44, severity: "normal", resets_at: "2026-10-03T17:00:00.938512+00:00", scope: null, is_active: false },
      { kind: "weekly_scoped", group: "weekly", percent: 2, severity: "normal", resets_at: "2026-10-03T16:59:59.938700+00:00", scope: { model: { id: null, display_name: "Fable" }, surface: null }, is_active: false },
    ],
  },
};
/** Options of the query each usage_EXPERIMENTAL...() call went to. */
export const planCalls: Options[] = [];

export const fakeCommands = [{ name: "review", description: "Review a PR", argumentHint: "<pr>" }];

export function fakeQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  const q = (async function* () {
    let turn = 0;
    for await (const m of prompt) {
      inputs.push(m);
      if (m.shouldQuery === false) {
        // A transcript append (F5 of GH-97): init, a replay echo, then an empty result; no turn.
        yield { type: "system", subtype: "init", uuid: randomUUID(), session_id: "x" } as never;
        yield { ...m, session_id: "x", isReplay: true } as never;
        yield { type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] } as never;
        continue;
      }
      yield* turns[turn++ % 2]!;
    }
  })();
  return Object.assign(q, {
    setModel: async (m?: string) => void setModelCalls.push(m),
    setPermissionMode: async (mode: string) => void controlCalls.push({ setPermissionMode: mode }),
    applyFlagSettings: async (settings: object) => void controlCalls.push({ applyFlagSettings: settings }),
    supportedModels: async () => models,
    supportedCommands: async () => fakeCommands,
    getContextUsage: async (opts?: object) => (usageCalls.push({ options: options ?? {}, opts }), fakeUsage),
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => (planCalls.push(options ?? {}), fakePlanUsage),
    async rewindFiles(id: string, o?: { dryRun?: boolean }) {
      rewinds.push({ id, ...o });
      return { canRewind: true, filesChanged: checkpointFiles.files, insertions: 1, deletions: 1 };
    },
    close: () => void (closed++, closedQueries.push(options ?? {}), q.return(undefined)),
  });
}

/** Transcript as `getSessionMessages()` returns it: the fixture's complete messages plus the user prompts. */
export const history = [
  { type: "user", uuid: "u1", session_id: "x", message: { role: "user", content: "first" }, parent_tool_use_id: null, parent_agent_id: null },
  ...turns[0]!.filter((m) => m.type === "assistant"),
  { type: "user", uuid: "u2", session_id: "x", message: { role: "user", content: "second" }, parent_tool_use_id: null, parent_agent_id: null },
  ...turns[1]!.filter((m) => m.type === "assistant"),
] as never[];

/** SDK uuid of the last assistant message of the fixture's first turn: the fork point before the second prompt. */
export const firstTurnLastAssistant = turns[0]!.filter((m) => m.type === "assistant").at(-1)!.uuid;

/** SDK suggestion for a Bash prompt, as the CLI sends it (destination localSettings = `.claude/settings.local.json`). */
export const bashSuggestion: PermissionUpdate = {
  type: "addRules",
  rules: [{ toolName: "Bash", ruleContent: "npm test:*" }],
  behavior: "allow",
  destination: "localSettings",
};
export const permissionResults: PermissionResult[] = [];
export const aborts: AbortController[] = [];
/** Assistant messages permissionQuery yielded: what its CLI wrote to the transcript. */
export const yielded: SDKMessage[] = [];

/**
 * Fake query(): each prompt starts a Bash tool call, asks canUseTool, records the answer, then ends the turn. A prompt of JSON
 * `{tool, input, ...options}` asks for that tool call instead, with those canUseTool options.
 */
export function permissionQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  // close() must also end the wait for the next prompt: q.return() alone is queued behind it and the daemon's close() runs into its 5 s cap.
  let stop = () => {};
  const stopped = new Promise<IteratorResult<never>>((r) => (stop = () => r({ done: true, value: undefined as never })));
  const it = prompt[Symbol.asyncIterator]();
  const ending = { [Symbol.asyncIterator]: () => ({ next: () => Promise.race([it.next(), stopped]), return: async () => ({ done: true as const, value: undefined as never }) }) };
  const q = (async function* () {
    for await (const m of ending as AsyncIterable<SDKUserMessage>) {
      const text = m.message.content;
      const { tool = "Bash", input = { command: "npm test" }, ...extra } = typeof text === "string" && text.startsWith("{") ? JSON.parse(text) : {};
      const toolUseID = randomUUID();
      const call = {
        type: "assistant",
        uuid: randomUUID(),
        session_id: "x",
        parent_tool_use_id: null,
        message: { id: `msg_${toolUseID}`, content: [{ type: "tool_use", id: toolUseID, name: tool, input }] },
      } as never as SDKMessage;
      yielded.push(call);
      yield call;
      const abort = new AbortController();
      aborts.push(abort);
      const r = await options!.canUseTool!(tool, input, {
        signal: abort.signal,
        suggestions: [bashSuggestion],
        toolUseID,
        requestId: randomUUID(),
        title: "Claude wants to run npm test",
        ...extra,
      });
      permissionResults.push(r!);
      yield turns[0]!.at(-1)!;
    }
  })();
  return Object.assign(q, { supportedCommands: async () => [], close: () => (stop(), void q.return(undefined)) });
}

/** Fake query(): a prompt of JSON `{calls: [{tool, input}, ...]}` makes one assistant message with all those tool calls and asks canUseTool for each at once (parallel tool use). */
export function parallelPermissionQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  const q = (async function* () {
    for await (const m of prompt) {
      const { calls: tools } = JSON.parse(m.message.content as string) as { calls: { tool: string; input: Record<string, unknown> }[] };
      const ids = tools.map(() => randomUUID());
      yield {
        type: "assistant",
        uuid: randomUUID(),
        session_id: "x",
        parent_tool_use_id: null,
        message: { id: `msg_${ids[0]}`, content: tools.map((t, i) => ({ type: "tool_use", id: ids[i], name: t.tool, input: t.input })) },
      } as never as SDKMessage;
      const rs = await Promise.all(
        tools.map((t, i) =>
          options!.canUseTool!(t.tool, t.input, { signal: new AbortController().signal, suggestions: [], toolUseID: ids[i]!, requestId: randomUUID() } as never),
        ),
      );
      permissionResults.push(...(rs as PermissionResult[]));
      yield turns[0]!.at(-1)!;
    }
  })();
  return Object.assign(q, { supportedCommands: async () => [], close: () => void q.return(undefined) });
}

export const askInput = {
  questions: [
    {
      question: "Which package manager?",
      header: "Manager",
      options: [
        { label: "npm", description: "Default" },
        { label: "pnpm", description: "Faster" },
      ],
      multiSelect: false,
    },
  ],
};

/** Fake query(): each prompt starts an AskUserQuestion tool call, asks canUseTool, records the answer, then ends the turn. */
export function questionQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  const q = (async function* () {
    for await (const _ of prompt) {
      const toolUseID = randomUUID();
      yield {
        type: "assistant",
        uuid: randomUUID(),
        session_id: "x",
        parent_tool_use_id: null,
        message: { id: `msg_${toolUseID}`, content: [{ type: "tool_use", id: toolUseID, name: "AskUserQuestion", input: askInput }] },
      } as never as SDKMessage;
      const abort = new AbortController();
      aborts.push(abort);
      permissionResults.push((await options!.canUseTool!("AskUserQuestion", askInput, { signal: abort.signal, suggestions: [], toolUseID, requestId: randomUUID() }))!);
      yield turns[0]!.at(-1)!;
    }
  })();
  return Object.assign(q, { supportedCommands: async () => [], close: () => void q.return(undefined) });
}

export const interrupts: number[] = [];

/** cancelAsyncMessage() calls of interruptQuery, each with whether the turn was interrupted already. */
export const withdrawn: { uuid: string; afterInterrupt: boolean }[] = [];
/**
 * Fake query() for steering and interrupt: echoes every input message at once (replay), also mid-turn (steering).
 * Each turn starts a Bash call that runs until interrupt(); a prompt starting with "ask" (permission) or "question" (AskUserQuestion) waits in canUseTool instead,
 * "hi" runs a complete fixture turn; "late" sent mid-turn is taken only after the turn ended. interrupt() ends the turn like the CLI (recorded in development-docs/GH-5/probe2.log).
 */
export function interruptQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  const out: SDKMessage[] = [];
  let wake = () => {};
  const emit = (m: unknown) => (out.push(m as SDKMessage), wake());
  let stop: (() => void) | undefined;
  let interrupted = false;
  let bg: Promise<void> | undefined;
  const turn = async (text: string) => {
    if (text === "hi") return turns[0]!.forEach(emit);
    const toolUseID = randomUUID();
    emit({ type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: `msg_${toolUseID}`, content: [{ type: "tool_use", id: toolUseID, name: "Bash", input: { command: "sleep 30" } }] } });
    const abort = new AbortController();
    aborts.push(abort);
    const stopped = new Promise<void>((r) => (stop = () => (abort.abort(), r())));
    if (text.startsWith("ask") || text.startsWith("question")) {
      const [tool, input] = text.startsWith("ask") ? ["Bash", { command: "sleep 30" }] : ["AskUserQuestion", askInput];
      void options!.canUseTool!(tool, input, { signal: abort.signal, suggestions: [], toolUseID, requestId: randomUUID() }).then((r) => permissionResults.push(r!));
    }
    await stopped;
    emit({ type: "user", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user for tool use]" }] } });
    emit({ type: "result", subtype: "error_during_execution", terminal_reason: "aborted_tools", uuid: randomUUID(), session_id: "x", is_error: true, duration_ms: 1, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] });
  };
  void (async () => {
    let busy = false;
    const take = (m: SDKUserMessage) => {
      emit({ ...m, session_id: "x", isReplay: true });
      if (busy) return;
      busy = true;
      void turn(m.message.content as string).then(() => {
        busy = false;
        if (late) take(late), (late = undefined);
      });
    };
    let late: SDKUserMessage | undefined;
    for await (const m of prompt) {
      inputs.push(m);
      if (busy && m.message.content === "late") late = m;
      else take(m);
    }
  })();
  const q = (async function* () {
    for (;;) {
      while (out.length) yield out.shift()!;
      await new Promise<void>((r) => (wake = r));
    }
  })();
  return Object.assign(q, {
    supportedCommands: async () => [],
    interrupt: async () => (interrupts.push(1), (interrupted = true), stop?.(), { still_queued: [] }),
    cancelAsyncMessage: async (uuid: string) => (withdrawn.push({ uuid, afterInterrupt: interrupted }), true),
    // After a turn the CLI replays its /model echo (recorded in development-docs/FIX-A/model-probe.log).
    setModel: async (m: string) =>
      emit({ type: "user", isReplay: true, uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: `<local-command-stdout>Set model to \`${m} (claude-${m})\`</local-command-stdout>` } }),
    close: () => void q.return(undefined as never),
  });
}

/** stopTask() calls of subagentQuery. */
export const stopped: string[] = [];

/**
 * Fake query() with a subagent run (shapes of the edit-todo-subagent fixture): each prompt starts Agent call `agent-<n>` (task `task-<n>`),
 * whose child Bash call asks canUseTool; once answered the run waits until stopTask() of its task, which ends it like the CLI
 * (task_notification stopped, then an error tool_result), and the parent turn goes on to its result.
 */
export function subagentQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  const out: SDKMessage[] = [];
  let wake = () => {};
  const emit = (m: unknown) => (out.push(m as SDKMessage), wake());
  const stops = new Map<string, () => void>();
  let n = 0;
  void (async () => {
    for await (const _ of prompt) {
      const agent = `agent-${++n}`;
      const task = `task-${n}`;
      emit({ type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: `msg_${agent}`, content: [{ type: "tool_use", id: agent, name: "Agent", input: { description: "Run tests", prompt: "npm test" } }] } });
      emit({ type: "system", subtype: "task_started", uuid: randomUUID(), session_id: "x", task_id: task, tool_use_id: agent, description: "Run tests", spawn_depth: 1 });
      const bash = randomUUID();
      emit({ type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: agent, message: { id: `msg_${bash}`, content: [{ type: "tool_use", id: bash, name: "Bash", input: { command: "npm test" } }] } });
      const abort = new AbortController();
      permissionResults.push((await options!.canUseTool!("Bash", { command: "npm test" }, { signal: abort.signal, suggestions: [], toolUseID: bash, requestId: randomUUID(), agentID: task }))!);
      await new Promise<void>((r) => stops.set(task, r));
      emit({ type: "system", subtype: "task_notification", uuid: randomUUID(), session_id: "x", task_id: task, tool_use_id: agent, status: "stopped", output_file: "", summary: "" });
      emit({ type: "user", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: agent, content: "Agent stopped", is_error: true }] } });
      emit(turns[0]!.at(-1)!);
    }
  })();
  const q = (async function* () {
    for (;;) {
      while (out.length) yield out.shift()!;
      await new Promise<void>((r) => (wake = r));
    }
  })();
  return Object.assign(q, {
    supportedCommands: async () => [],
    stopTask: async (taskId: string) => {
      stopped.push(taskId);
      const stop = stops.get(taskId);
      if (!stop) throw new Error(`no task ${taskId}`);
      stops.delete(taskId);
      stop();
    },
    close: () => void q.return(undefined as never),
  });
}

/** backgroundTasks() calls of foregroundBashQuery. */
export const backgrounded: string[] = [];

/**
 * Fake query() with foreground Bash calls (shapes of the GH-440 fixture, live SDK 0.3.285): each prompt starts Bash call `fg-<n>`
 * (task `fg-task-<n>`, task_started is_backgrounded false) and waits. backgroundTasks(id) records the id; "disabled" throws; an
 * unknown or already moved call gives false; otherwise task_updated, the placeholder tool_result and a result follow and it gives
 * true. Prompt "notify" ends the moved tasks (task_notification completed) with the CLI's empty result.
 */
export function foregroundBashQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  const out: SDKMessage[] = [];
  let wake = () => {};
  const emit = (m: unknown) => (out.push(m as SDKMessage), wake());
  const running = new Set<string>();
  const moved: string[] = [];
  let n = 0;
  void (async () => {
    for await (const input of prompt) {
      const text = JSON.stringify(input.message.content);
      if (text.includes("notify")) {
        for (const id of moved.splice(0)) emit({ type: "system", subtype: "task_notification", uuid: randomUUID(), session_id: "x", task_id: id.replace("fg-", "fg-task-"), tool_use_id: id, status: "completed", output_file: "", summary: "" });
        emit({ ...turns[0]!.at(-1)!, uuid: randomUUID(), usage: { input_tokens: 0, output_tokens: 0 } });
        continue;
      }
      const id = `fg-${++n}`;
      running.add(id);
      emit({ type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: `msg_${id}`, content: [{ type: "tool_use", id, name: "Bash", input: { command: "sleep 60 && echo done" } }] } });
      emit({ type: "system", subtype: "task_started", uuid: randomUUID(), session_id: "x", task_id: `fg-task-${n}`, tool_use_id: id, description: "sleep", is_backgrounded: false, task_type: "local_bash" });
    }
  })();
  const q = (async function* () {
    for (;;) {
      while (out.length) yield out.shift()!;
      await new Promise<void>((r) => (wake = r));
    }
  })();
  return Object.assign(q, {
    supportedCommands: async () => [],
    backgroundTasks: async (toolUseId?: string) => {
      backgrounded.push(toolUseId!);
      if (toolUseId === "disabled") throw new Error("Background tasks are disabled");
      if (!toolUseId || !running.delete(toolUseId)) return false;
      moved.push(toolUseId);
      emit({ type: "system", subtype: "task_updated", uuid: randomUUID(), session_id: "x", task_id: toolUseId.replace("fg-", "fg-task-"), patch: { is_backgrounded: true } });
      emit({ type: "user", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, content: `Command was manually backgrounded by user with ID: ${toolUseId.replace("fg-", "fg-task-")}. Output is being written to: /tmp/${toolUseId.replace("fg-", "fg-task-")}.output.` }] } });
      emit(turns[0]!.at(-1)!);
      return true;
    },
    close: () => void q.return(undefined as never),
  });
}

/**
 * Fake query() with run_in_background Bash calls (shapes of the GH-442 probe, live SDK 0.3.285): each prompt starts Bash call `bs-<n>`
 * (task `bstask<n>`, task_started is_backgrounded true), writes `out-<n>` to the task output file in the CLI's task folder
 * and answers the placeholder tool_result and a result. The prompt "outside" names a file outside that folder instead.
 * stopTask(id) records it; a known running task ends with task_notification stopped and the CLI's empty result; an unknown one resolves (CLI behaviour).
 */
export function backgroundShellQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  const out: SDKMessage[] = [];
  let wake = () => {};
  const emit = (m: unknown) => (out.push(m as SDKMessage), wake());
  const running = new Set<string>();
  let n = 0;
  void (async () => {
    for await (const input of prompt) {
      const id = `bs-${++n}`;
      const task = `bstask${n}`;
      const dir = JSON.stringify(input.message.content).includes("outside") ? mkdtempSync(join(tmpdir(), "bs-outside-")) : taskDirs(options!.cwd!, (options!.sessionId ?? options!.resume)!)[0]!;
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${task}.output`);
      writeFileSync(file, `out-${n}\n`);
      running.add(task);
      emit({ type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: `msg_${id}`, content: [{ type: "tool_use", id, name: "Bash", input: { command: "ping localhost", run_in_background: true } }] } });
      emit({ type: "system", subtype: "task_started", uuid: randomUUID(), session_id: "x", task_id: task, tool_use_id: id, description: "ping", is_backgrounded: true, task_type: "local_bash" });
      emit({ type: "user", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: `Command running in background with ID: ${task}. Output is being written to: ${file}. You will be notified when it completes.` }] }, tool_use_result: { stdout: "", stderr: "", backgroundTaskId: task } });
      emit(turns[0]!.at(-1)!);
    }
  })();
  const q = (async function* () {
    for (;;) {
      while (out.length) yield out.shift()!;
      await new Promise<void>((r) => (wake = r));
    }
  })();
  return Object.assign(q, {
    supportedCommands: async () => [],
    stopTask: async (taskId: string) => {
      stopped.push(taskId);
      if (!running.delete(taskId)) return;
      emit({ type: "system", subtype: "task_notification", uuid: randomUUID(), session_id: "x", task_id: taskId, tool_use_id: `bs-${taskId.slice(6)}`, status: "stopped", output_file: "", summary: "ping localhost" });
      emit({ ...turns[0]!.at(-1)!, uuid: randomUUID(), usage: { input_tokens: 0, output_tokens: 0 } });
    },
    close: () => void q.return(undefined as never),
  });
}

/**
 * Fake query() for /clear (recorded in development-docs/GH-52/probe-clear.log): replays each input; "/clear" sends
 * conversation_reset, after which the CLI goes on under a new session_id (not new_conversation_id): a hook, init, the
 * /clear echo and a result of cost 0. Any other prompt runs the next fixture turn under the current session_id; "ask" first
 * asks canUseTool. "bg" (or "bgfile", with its output file) starts background Bash call `bg` (task `bg-task`) and ends its turn; a /clear while it runs then
 * waits for stopTask() of it, whose task_notification and the CLI's own turn after it come under the new session_id.
 * "notify" ends the background call with its task_notification.
 */
/** clearQuery waits this long before it answers /clear, so a test can act while the /clear turn runs. */
export const clearState = { delayMs: 0 };
export function clearQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  let sid = options?.sessionId ?? options?.resume ?? "x";
  let stop: (() => void) | undefined;
  let bg: Promise<void> | undefined;
  const empty = { type: "result", subtype: "success", is_error: false, duration_ms: 1, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] };
  const q = (async function* () {
    let turn = 0;
    for await (const m of prompt) {
      inputs.push(m);
      if (m.message.content === "bg" || m.message.content === "bgfile") {
        // "bgfile": the same, and the CLI's output file of the task exists in the task folder of the current session id.
        let result = "Command running in background with ID: bg-task";
        if (m.message.content === "bgfile") {
          const dir = taskDirs(options!.cwd!, sid)[0]!;
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, "bgtask.output"), "out\n");
          // The CLI's task IDs are \w+ (SHELL_PLACEHOLDER): no hyphen.
          result = `Command running in background with ID: bgtask. Output is being written to: ${join(dir, "bgtask.output")}. You will be notified when it completes.`;
        }
        bg = new Promise<void>((r) => (stop = r));
        yield { ...m, isReplay: true, session_id: sid } as SDKMessage;
        yield { type: "assistant", uuid: randomUUID(), session_id: sid, parent_tool_use_id: null, message: { id: "msg_bg", content: [{ type: "tool_use", id: "bg", name: "Bash", input: { command: "sleep 60", run_in_background: true } }] } } as never as SDKMessage;
        yield { type: "system", subtype: "task_started", uuid: randomUUID(), session_id: sid, task_id: "bg-task", tool_use_id: "bg", description: "sleep 60", is_backgrounded: true } as never as SDKMessage;
        yield { type: "user", uuid: randomUUID(), session_id: sid, parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "bg", content: result }] } } as SDKMessage;
        yield { ...empty, uuid: randomUUID(), session_id: sid } as never as SDKMessage;
        continue;
      }
      // "notify": the background call's task_notification and a turn of the CLI's own (as for a subagent's hand-back message).
      if (m.message.content === "notify") {
        bg = undefined;
        yield { ...m, isReplay: true, session_id: sid } as SDKMessage;
        yield { type: "system", subtype: "task_notification", uuid: randomUUID(), session_id: sid, task_id: "bg-task", tool_use_id: "bg", status: "completed", output_file: "", summary: "" } as never as SDKMessage;
        yield { ...empty, uuid: randomUUID(), session_id: sid } as never as SDKMessage;
        continue;
      }
      if (m.message.content === "/clear") {
        if (clearState.delayMs) await new Promise((r) => setTimeout(r, clearState.delayMs));
        yield { type: "conversation_reset", new_conversation_id: randomUUID(), trigger: "clear", user_message_uuid: m.uuid, uuid: randomUUID(), session_id: sid } as SDKMessage;
        sid = randomUUID();
        yield { type: "system", subtype: "hook_started", hook_id: "h", hook_name: "SessionStart:clear", hook_event: "SessionStart", uuid: randomUUID(), session_id: sid } as never as SDKMessage;
        yield { type: "system", subtype: "init", terminal_slash_commands: [], permissionMode: "default", uuid: randomUUID(), session_id: sid } as never as SDKMessage;
        yield { ...m, isReplay: true, session_id: sid, message: { role: "user", content: CLEAR_RECORD } } as SDKMessage;
        yield { ...empty, uuid: randomUUID(), session_id: sid } as never as SDKMessage;
        if (bg) {
          await bg;
          bg = undefined;
          yield { type: "system", subtype: "task_notification", uuid: randomUUID(), session_id: sid, task_id: "bg-task", tool_use_id: "bg", status: "stopped", output_file: "", summary: "" } as never as SDKMessage;
          yield { ...empty, uuid: randomUUID(), session_id: sid } as never as SDKMessage;
        }
        continue;
      }
      yield { ...m, isReplay: true, session_id: sid } as SDKMessage;
      // "ask": a permission request of the running CLI.
      if (m.message.content === "ask") permissionResults.push((await options!.canUseTool!("Bash", { command: "ls" }, { signal: new AbortController().signal, suggestions: [], toolUseID: randomUUID(), requestId: randomUUID() }))!);
      for (const t of turns[turn++ % 2]!) yield { ...t, session_id: sid } as SDKMessage;
    }
  })();
  return Object.assign(q, {
    supportedCommands: async () => fakeCommands,
    getContextUsage: async (opts?: object) => (usageCalls.push({ options: options ?? {}, opts }), fakeUsage),
    rewindFiles: async () => ({ canRewind: true, filesChanged: [], insertions: 0, deletions: 0 }),
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => fakePlanUsage,
    stopTask: async (taskId: string) => void (stopped.push(taskId), stop?.()),
    close: () => void (closed++, closedQueries.push(options ?? {}), q.return(undefined)),
  });
}

/** How the CLI records a typed /clear, live (its echo) and as the first message of the new transcript. */
export const CLEAR_RECORD = "<command-name>/clear</command-name>\n            <command-message>clear</command-message>\n            <command-args></command-args>";

/** Shared reset of the fake account limit (GH-164): `resetsAt` (s) stays until it passes; a new hit then resets `inSeconds` later. */
export const limitState: { resetsAt: number; inSeconds: number; repeatEvent: boolean; continueHits: boolean } = { resetsAt: 0, inSeconds: 60, repeatEvent: true, continueHits: false };

const promptText = (m: SDKUserMessage) => {
  const c = m.message.content;
  return typeof c === "string" ? c : c.map((b) => (b.type === "text" ? b.text : "")).join("");
};

/**
 * Like fakeQuery, but a prompt starting with `limit` hits the plan usage limit: a rejected rate_limit_event (not for `limit-noevent`),
 * the CLI's synthetic assistant message with error rate_limit, and an error result. Other prompts get the fixture's first turn.
 */
export function limitQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  const q = (async function* () {
    for await (const m of prompt) {
      inputs.push(m);
      if (m.shouldQuery === false) continue;
      const text = promptText(m);
      if (!text.startsWith("limit") && !(limitState.continueHits && text === "continue")) {
        yield* turns[0]!;
        continue;
      }
      // Like the CLI, which sends the rejected event once per reset time: `repeatEvent` false leaves a second hit without it.
      const isNew = limitState.resetsAt * 1000 <= Date.now();
      if (isNew) limitState.resetsAt = Math.floor(Date.now() / 1000) + limitState.inSeconds;
      const resetsAt = limitState.resetsAt;
      yield { type: "system", subtype: "init", uuid: randomUUID(), session_id: "x" } as never;
      if (text === "limit-warn")
        yield { type: "rate_limit_event", uuid: randomUUID(), session_id: "x", rate_limit_info: { status: "allowed_warning", resetsAt, rateLimitType: "five_hour" } } as never;
      else if (text !== "limit-noevent" && (isNew || limitState.repeatEvent))
        yield { type: "rate_limit_event", uuid: randomUUID(), session_id: "x", rate_limit_info: { status: "rejected", resetsAt, rateLimitType: "five_hour" } } as never;
      yield {
        type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, error: "rate_limit",
        message: { id: randomUUID(), role: "assistant", model: "<synthetic>", content: [{ type: "text", text: `You've hit your session limit · resets ${new Date(resetsAt * 1000).toLocaleTimeString()}` }], usage: { input_tokens: 0, output_tokens: 0 } },
      } as never;
      yield { type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: true, duration_ms: 1, duration_api_ms: 0, num_turns: 1, total_cost_usd: 0, result: "limit", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] } as never;
    }
  })();
  return Object.assign(q, {
    setModel: async (m?: string) => void setModelCalls.push(m),
    setPermissionMode: async (mode: string) => void controlCalls.push({ setPermissionMode: mode }),
    applyFlagSettings: async (settings: object) => void controlCalls.push({ applyFlagSettings: settings }),
    supportedModels: async () => models,
    supportedCommands: async () => fakeCommands,
    getContextUsage: async (opts?: object) => (usageCalls.push({ options: options ?? {}, opts }), fakeUsage),
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => fakePlanUsage,
    close: () => void (closed++, closedQueries.push(options ?? {}), q.return(undefined)),
  });
}

/** PreToolUse hook answers of deniedQuery, in call order. */
export const hookResults: unknown[] = [];
/** deniedQuery's listPermissionRules(): `omit` hides the flag rules (auto mode ignores them), `managedOnly`, `fail`; `seen`: the options of each asking query. */
export const ruleCheck = { omit: false, managedOnly: false, fail: false, failApply: false, seen: [] as Options[] };

/**
 * Fake query() for Allow and retry (GH-711), shapes of live SDK 0.3.285: the first prompt makes Bash call `dn-1` that the auto mode
 * classifier denies (`permission_denied`, then the error tool_result and a result). Every later prompt is echoed (isReplay) and
 * runs the same command again as `dn-<n>` with another description: the PreToolUse hook of the query options is asked first
 * (`hookResults`); `allow` -> a done tool_result, else a second denial. A prompt containing "run-ls" runs `ls` instead.
 */
export function deniedQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  calls.push(options ?? {});
  const out: SDKMessage[] = [];
  let wake = () => {};
  const emit = (m: unknown) => (out.push(m as SDKMessage), wake());
  let n = 0;
  const finish = () => emit({ type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: [] });
  const deny = (id: string) => {
    emit({ type: "system", subtype: "permission_denied", uuid: randomUUID(), session_id: "x", tool_name: "Bash", tool_use_id: id, decision_reason_type: "classifier", decision_reason: "[Git Destructive]", message: "denied" });
    emit({ type: "user", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: true, content: "Permission for this action was denied by the Claude Code auto mode classifier. Reason: [Git Destructive]." }] } });
  };
  void (async () => {
    for await (const input of prompt) {
      const first = n === 0;
      const id = `dn-${++n}`;
      const text = JSON.stringify(input.message.content);
      if (!first) emit({ ...input, session_id: "x", isReplay: true });
      const command = text.includes("run-ls") ? "ls" : "git push --force";
      emit({ type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: `msg_${id}`, content: [{ type: "tool_use", id, name: text.includes("run-monitor") ? "Monitor" : "Bash", input: { command, description: `try ${n}` } }] } });
      const hook = options?.hooks?.PreToolUse?.[0]?.hooks[0];
      const r = hook ? await hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command, description: `try ${n}` }, tool_use_id: id } as never, id, { signal: new AbortController().signal }) : {};
      hookResults.push(r);
      if ((r as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput?.permissionDecision === "allow")
        emit({ type: "user", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ran" }] } });
      else deny(id);
      finish();
    }
  })();
  let ended = false;
  const q = (async function* () {
    while (!ended) {
      while (out.length) yield out.shift()!;
      if (ended) return;
      await new Promise<void>((r) => (wake = r));
    }
  })();
  return Object.assign(q, {
    supportedCommands: async () => [],
    getContextUsage: async () => fakeUsage,
    interrupt: async () => {},
    applyFlagSettings: async (settings: object) => {
      if (ruleCheck.failApply) throw new Error("CLI closed");
      controlCalls.push({ applyFlagSettings: settings });
    },
    listPermissionRules: async () => {
      ruleCheck.seen.push(options ?? {});
      if (ruleCheck.fail) throw new Error("CLI did not start");
      const allow = ((options?.settings as { permissions?: { allow?: string[] } } | undefined)?.permissions?.allow ?? []).filter(() => !ruleCheck.omit);
      return { state: { rules: allow.map((rule) => ({ behavior: "allow", source: "flagSettings", rule, editability: "readonly" })), workspaceDirectories: [], originalCwd: "/repo", managedOnly: ruleCheck.managedOnly } };
    },
    close: () => void (closed++, (ended = true), wake()),
  });
}
