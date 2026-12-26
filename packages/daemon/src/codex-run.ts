// A thread that Codex runs for one tool call of a session (docs/spec.md "Codex engine", "Fork run"): started, watched and stopped here; the session shows its events.
import type { Part, PermissionMode } from "@claude-ui/protocol";
import type { CodexServer } from "./codex-server.ts";
import { policyOf, START_POLICY, stricterOf, THREAD_CONFIG } from "./codex-modes.ts";
import { FORK_PREAMBLE } from "./opencode-fork.ts";
import { clip } from "./opencode-inline.ts";
import { Denials, INLINE_BACKGROUND_TIMEOUT_MS, INLINE_TIMEOUT_MS, stepLine, type ForkResult, type ForkSpec, type InlineHooks, type InlineResult } from "./inline-types.ts";

/** Of a thread that only does one small job (an inline task, a commit message): no subagents, no web, no apps or plugins (they bring MCP servers), no questions, no instructions of the user. */
export const SMALL_CONFIG = {
  "agents.enabled": false,
  "features.multi_agent": false,
  "features.multi_agent_v2": false,
  "features.goals": false,
  "features.memories": false,
  "features.image_generation": false,
  "features.view_image": false,
  "features.apps": false,
  "features.plugins": false,
  "features.default_mode_request_user_input": false,
  web_search: "disabled",
  include_permissions_instructions: false,
  project_doc_max_bytes: 0,
  "skills.include_instructions": false,
  suppress_unstable_features_warning: true,
};

type Json = Record<string, any>;

/** Codex answered with an error: it did nothing. */
const REFUSED = /^Codex refused the request/;
const NO_TURN = /no active turn/i;

/** `mode`: whose policy its turn has. */
export type ThreadRun = { threadId: string; cardId: string; mode: PermissionMode; signal: AbortSignal; timeoutMs: number };
export type RunEnd = { status: "done" | "limit" | "stopped" | "error"; limit?: InlineResult["limit"]; error?: string };
/** What the daemon answers to a request of Codex. */
export type Verdict = "ask" | "decline" | "accept";
/** What makes a run an inline task. `judge`: the verdict for what its grant decides; undefined: judged as a request of the session. */
export type InlineRun = { title: string; /** It goes on after its call and the turn of it. */ background?: true; maxTurns?: number; maxOutput: number; judge: (kind: "command" | "file" | "mcp", now: PermissionMode, paths: readonly string[]) => Verdict | undefined };
/** Items of a step that call no tool. */
const TALK = new Set(["userMessage", "agentMessage", "plan", "reasoning", "contextCompaction", "hookPrompt"]);

/** What the result of a run needs of its thread's events. */
export class RunCollector {
  private last = "";
  private readonly files = new Set<string>();
  /** Model steps, and what they took. */
  turns = 0;
  tokens: InlineResult["tokens"] = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  private total = 0;
  /** The step that runs called a tool: another step follows. */
  private called = false;
  private full: InlineResult["limit"];
  private readonly calls = new Map<string, { line: string; failed: boolean }>();
  readonly denials = new Denials();

  /** The parts that the session shows of the run. */
  saw(parts: readonly Part[]) {
    for (const p of parts) {
      if (p.type !== "tool_call") continue;
      const line = stepLine(p.tool, p.input as Json | undefined);
      this.calls.set(p.id, { line, failed: p.status === "error" });
      if (p.status === "denied") this.denials.add(p.id, line);
    }
  }
  steps = () => [...this.calls.values()].slice(-5).map((c) => `${c.line}${c.failed ? " (failed)" : ""}`);

  /**
   * The limit that the run is over, after a message of it. Codex tells the usage of a step after its items. A step without a tool can be the answer: the
   * run is over the limit only when it goes on after that one.
   */
  cap(method: string, p: Json, { maxTurns = Infinity, maxOutput }: Pick<InlineRun, "maxTurns" | "maxOutput">): InlineResult["limit"] {
    if (method === "item/started" && !TALK.has(p.item.type)) {
      this.called = true;
      return this.full;
    }
    // Told again when only the rate limits changed.
    const total = method === "thread/tokenUsage/updated" ? p.tokenUsage.total : undefined;
    if (!total || total.totalTokens <= this.total) return undefined;
    this.total = total.totalTokens;
    this.turns++;
    this.tokens = { input: total.inputTokens - total.cachedInputTokens, output: total.outputTokens, cacheRead: total.cachedInputTokens, cacheWrite: total.cacheWriteInputTokens ?? 0 };
    if (this.full) return this.full;
    const { called } = this;
    this.called = false;
    this.full = this.turns >= maxTurns ? "turns" : this.tokens.output >= maxOutput ? "tokens" : undefined;
    return called ? this.full : undefined;
  }

  feed(method: string, p: Json) {
    if (method !== "item/completed") return;
    if (p.item.type === "agentMessage" && p.item.text) this.last = p.item.text;
    if (p.item.type === "fileChange" && p.item.status === "completed") for (const c of p.item.changes ?? []) this.files.add(c.kind?.move_path ?? c.path);
  }
  text = () => this.last;
  filesChanged = () => [...this.files];
}

/** How long the end of a run waits for Codex to say that its turn is over; after that the thread is watched without it. */
export const RUN_STOP_MS = 3_000;

/** One promise with its resolver. */
const signal = <T = void>() => {
  let done!: (value: T) => void;
  const when = new Promise<T>((r) => (done = r));
  return { when, done };
};

/** A run from its call to its end; the thread comes later. */
export class Run {
  readonly collector = new RunCollector();
  private readonly ending = signal<RunEnd>();
  private readonly started = signal();
  private readonly closed = signal();
  private readonly released = signal();
  /** The run has its result; its turn can still work. */
  readonly end = this.ending.when;
  /** Codex told that the turn began, or it never does. Only from then on it takes an interrupt. */
  readonly seen = this.started.when;
  /** Codex told that the turn ended, or there is none. */
  readonly quiet = this.closed.when;
  /** Its session closes and hears nothing of the thread any more. */
  readonly left = this.released.when;
  over = false;
  isQuiet = false;
  turnId?: string;
  /** Called once, with the id of its turn. */
  onTurn?: (turnId: string) => void;

  constructor(
    readonly mode: PermissionMode,
    /** Of an inline task; a Fork run has none. */
    readonly inline?: InlineRun,
  ) {}

  /** The first end counts. */
  settle = (end: RunEnd) => ((this.over = true), this.ending.done(end));
  release = () => this.released.done();

  /** Its turn: named by the answer to its start or by its first message. */
  began(turnId: string) {
    if (this.turnId) return;
    this.turnId = turnId;
    this.onTurn?.(turnId);
  }

  /** No turn of it runs, and none comes. */
  finished() {
    this.isQuiet = true;
    this.started.done();
    this.closed.done();
  }

  /** A message of its thread; false: of a turn that is not the one of the run. */
  feed(method: string, p: Json): boolean {
    const id: string | undefined = p.turn?.id ?? p.turnId;
    if (method === "turn/started" && id) this.began(id);
    if (id && id !== this.turnId) return false;
    this.collector.feed(method, p);
    const limit = this.inline && this.collector.cap(method, p, this.inline);
    if (limit) this.settle({ status: "limit", limit });
    if (method === "turn/started") this.started.done();
    if (method === "turn/completed") {
      this.settle(p.turn.status === "completed" ? { status: "done" } : p.turn.status === "failed" ? { status: "error", error: p.turn.error?.message ?? "The turn failed." } : { status: "stopped" });
      this.finished();
    }
    return true;
  }
}

/** What a run needs of its session. */
export type RunHost = {
  server: CodexServer;
  sessionId: string;
  cwd: string | undefined;
  /** The runs by the card they show on, for Stop agent. */
  runs: Map<string, Run>;
  /** The mode of the running turn, and the session's mode now; undefined: no turn runs. */
  modes: () => { turn: PermissionMode; now: PermissionMode } | undefined;
  /** The session's model and effort. */
  model: () => Promise<{ model: string; effort: string | null }>;
  /** Rejects while Codex has no login. */
  ready: () => Promise<void>;
  /** From now on the events of the thread show on the card. */
  open: (o: ThreadRun, run: Run) => void;
  /** Declines the open requests of the thread and stops all that runs in it and below it. */
  stop: (threadId: string) => Promise<void>;
  /** The run is over: its card ends if it did not yet, and the session shows nothing more of the thread. */
  shut: (threadId: string) => void;
  /** The thread is gone: nothing is kept of it. */
  drop: (threadId: string) => void;
  links: Pick<ForkStore, "get" | "set">;
};

/** Waits for one of them, at most `ms`. */
async function atMost(ms: number, ...work: Promise<unknown>[]) {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([...work, new Promise((r) => (timer = setTimeout(r, ms)))]).finally(() => clearTimeout(timer));
}

/**
 * Runs one turn, started by `start`, and waits for its end. Nothing of the thread runs after it. Codex takes an interrupt only after it told that the turn
 * began, and tells nothing of a thread that was let go: so a stopped run lets go of it only when its turn is over. When that takes longer than RUN_STOP_MS,
 * or the session closes, the caller gets its answer and `stopLater` goes on.
 */
export async function runThread<O extends Pick<ThreadRun, "threadId" | "signal" | "timeoutMs">>(host: Pick<RunHost, "server" | "stop" | "shut"> & { open: (o: O, run: Run) => void }, o: O, run: Run, start: () => Promise<{ turn: { id: string } }>): Promise<RunEnd> {
  const stop = () => run.settle({ status: "stopped" });
  const timer = setTimeout(() => run.settle({ status: "limit", limit: "time" }), o.timeoutMs);
  o.signal.addEventListener("abort", stop, { once: true });
  host.open(o, run);
  if (o.signal.aborted) stop();
  if (run.over) run.finished();
  else
    void start().then(
      (r) => run.began(r.turn.id),
      (err: Error) => {
        run.settle({ status: "error", error: err.message });
        // Without a refusal the turn can still begin.
        if (REFUSED.test(err.message) && !run.turnId) run.finished();
      },
    );
  const end = await run.end;
  clearTimeout(timer);
  o.signal.removeEventListener("abort", stop);
  // A process that ended runs nothing, and a request would start the next one.
  if (host.server.running()) {
    await atMost(RUN_STOP_MS, host.stop(o.threadId).then(() => run.quiet), run.left);
    if (!run.isQuiet) stopLater(host.server, o.threadId, run);
  }
  host.shut(o.threadId);
  if (run.isQuiet && host.server.running()) await atMost(RUN_STOP_MS, letGo(host.server, o.threadId, run));
  return end;
}

/** The thread of an inline task goes to the archive: the Codex CLI does not list it among the sessions. */
async function letGo(server: CodexServer, threadId: string, run: Run) {
  await server.request("thread/unsubscribe", { threadId }).catch(() => {});
  if (run.inline && run.turnId && server.running()) await server.request("thread/archive", { threadId }).catch(() => {});
}

/** Stops the turn of an over run as soon as Codex tells of it, then lets go of the thread. Needs no session: that one can be closed. */
function stopLater(server: CodexServer, threadId: string, run: Run) {
  const interrupt = (id: string, turnId: string) =>
    server.request("turn/interrupt", { threadId: id, turnId }).catch((err: Error) => {
      // It ended, and the message about it was lost.
      if (id === threadId && NO_TURN.test(err.message)) run.finished();
    });
  const detach = server.attach(threadId, {
    notify(method, p, id) {
      if (id !== threadId) return void (method === "turn/started" && interrupt(id, p.turn.id));
      if (method === "thread/deleted" || method === "thread/closed") return run.finished();
      if (!run.feed(method, p) && method === "turn/started") void interrupt(id, p.turn.id);
    },
    // Refused, as every request that nobody handles.
    ask: () => false,
    ran: (turnId) => turnId === run.turnId,
    ended: () => run.finished(),
  });
  void (async () => {
    await run.seen;
    while (!run.isQuiet && server.running()) {
      await interrupt(threadId, run.turnId!);
      await atMost(RUN_STOP_MS, run.quiet);
    }
    if (server.running()) await server.request("thread/backgroundTerminals/clean", { threadId }).catch(() => {});
    if (server.running()) await letGo(server, threadId, run);
    detach();
  })();
}

/** The thread of a Fork run or of an inline task (`inline`) made here: the call it ran for, and the turns it was given. Codex keeps the threads of other clients in the same list. */
export type ForkLink = { callId: string; turns: string[]; inline?: true };
export type ForkLinks = Record<string, ForkLink>;
export type ForkStore = {
  get(sessionId: string): ForkLinks | undefined;
  set(sessionId: string, links: ForkLinks): void;
  /** Those of every session: a session that was forked has the calls of its source. For what is shown only. */
  all(): ForkLinks;
};
/** The file can be damaged: such a link is none. */
export const validLinks = (links: ForkLinks | undefined): ForkLinks =>
  Object.fromEntries(Object.entries(links ?? {}).filter(([, l]) => typeof l?.callId === "string" && Array.isArray(l.turns) && l.turns.every((t) => typeof t === "string")));

/** What is kept of an ended background inline task until its end stands in the conversation. `end`: its result without what its thread has. `told`: the model read it without a turn; Codex shows no item of that. */
export type BackgroundEnd = { end?: Omit<InlineResult, "text" | "truncated" | "filesChanged">; told?: true };
/** By the id of the call. */
export type BackgroundEnds = Record<string, BackgroundEnd>;
export type BackgroundStore = {
  get(sessionId: string): BackgroundEnds | undefined;
  set(sessionId: string, ends: BackgroundEnds): void;
  /** Those of every session, as `ForkStore.all`. */
  all(): BackgroundEnds;
};

/** The result of a background run from what is stored. `turns`: those of its thread. Undefined: it was cut off by the end of the daemon. */
export function storedResult({ end }: BackgroundEnd, turns: Json[] = []): (Partial<InlineResult> & Pick<InlineResult, "status" | "text" | "filesChanged">) | undefined {
  const last = turns.at(-1);
  if (!end?.status && last?.status !== "completed") return undefined;
  const collector = new RunCollector();
  for (const item of last?.items ?? []) collector.feed("item/completed", { item });
  return { ...(end?.status ? end : { status: "done" as const }), ...clip(collector.text()), filesChanged: collector.filesChanged() };
}

export const FORK_PREAMBLE_CODEX = `${FORK_PREAMBLE} The conversation above ends with an aborted call and a note about an interruption. That is only the point where you were copied: the user did not interrupt anything.`;

/** What a run needs before its turn. `prepare`: the request that makes its thread, and the fields of its `turn/start`. */
type Preparation = { thread: { method: "thread/fork" | "thread/start"; params: Json }; turn: Json };

/**
 * One tool call as one turn of its own thread. The thread is linked to the call before its turn starts, and the turn at once: a daemon that is killed must
 * know both, else the thread counts as one of another Codex. Rejects when there is no thread.
 */
export async function callRun(host: RunHost, run: Run, cardId: string, signal: AbortSignal, prepare: () => Promise<Preparation>): Promise<RunEnd> {
  const { server, sessionId, links } = host;
  const linkOf = (turns: string[]): ForkLink => ({ callId: cardId, turns, ...(run.inline && { inline: true as const }) });
  const link = (threadId: string, value?: ForkLink) => {
    const { [threadId]: _, ...others } = links.get(sessionId) ?? {};
    links.set(sessionId, { ...others, ...(value && { [threadId]: value }) });
  };
  let threadId: string | undefined;
  host.runs.set(cardId, run);
  try {
    await host.ready();
    const { thread, turn } = await prepare();
    if (signal.aborted) run.settle({ status: "stopped" });
    if (run.over) return await run.end;
    const id = (await server.request<{ thread: { id: string } }>(thread.method, thread.params)).thread.id;
    threadId = id;
    link(id, linkOf([]));
    run.onTurn = (turnId) => link(id, linkOf([turnId]));
    return await runThread(host, { threadId: id, cardId, mode: run.mode, signal, timeoutMs: run.inline?.background ? INLINE_BACKGROUND_TIMEOUT_MS : INLINE_TIMEOUT_MS }, run, () => server.request("turn/start", { threadId: id, ...turn }));
  } finally {
    host.runs.delete(cardId);
    if (threadId && !run.turnId && run.isQuiet && server.running()) {
      // It ran nothing: there is nothing to show. A link that stays deletes it with the session.
      const gone = threadId;
      await server.request("thread/delete", { threadId: gone }).then(() => (link(gone), host.drop(gone)), () => {});
    }
  }
}

/**
 * The `fork` tool: an attached fork of the running session does the task, and its last message is the result. Codex keeps an attached fork out of every list
 * and stores only its own turns. It stays, for its steps after a restart, until its session is deleted.
 */
export async function forkRun(host: RunHost, spec: ForkSpec, hooks: InlineHooks): Promise<ForkResult> {
  const at = Date.now();
  const modes = host.modes();
  const cardId = hooks.toolUseId;
  const result = (end: RunEnd, run?: Run): ForkResult => ({ ...clip(run?.collector.text() ?? ""), filesChanged: run?.collector.filesChanged() ?? [], durationMs: Date.now() - at, ...end });
  if (!modes || !cardId) return result({ status: "error", error: "A fork needs a message in this session first" });
  const run = new Run(stricterOf(modes.turn, modes.now));
  try {
    const end = await callRun(host, run, cardId, hooks.signal, async () => {
      const { model, effort } = await host.model();
      // It is not told when a subagent of it ends: nothing of it runs after its turn.
      const config = { ...THREAD_CONFIG, "features.wake_on_agent_messages": false };
      return {
        thread: { method: "thread/fork", params: { threadId: host.sessionId, cwd: host.cwd, attachToSource: true, excludeTurns: true, ...START_POLICY, config } },
        turn: { input: [{ type: "text", text: `${FORK_PREAMBLE_CODEX}\n\n${spec.prompt}` }], ...policyOf(run.mode, model, effort) },
      };
    });
    return result(end, run);
  } catch (err) {
    return result({ status: "error", error: (err as Error).message }, run);
  }
}
