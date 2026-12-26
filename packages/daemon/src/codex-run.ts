// A thread that Codex runs for one tool call of a session (docs/spec.md "Codex engine", "Fork run"): started, watched and stopped here; the session shows its events.
import type { PermissionMode } from "@claude-ui/protocol";
import type { CodexServer } from "./codex-server.ts";
import { isStricter, policyOf, START_POLICY, THREAD_CONFIG } from "./codex-modes.ts";
import { FORK_PREAMBLE } from "./opencode-fork.ts";
import { clip } from "./opencode-inline.ts";
import { INLINE_TIMEOUT_MS, type ForkResult, type ForkSpec, type InlineHooks } from "./inline-types.ts";

type Json = Record<string, any>;

/** `mode`: whose policy its turn has. */
export type ThreadRun = { threadId: string; cardId: string; kind: "fork"; mode: PermissionMode; signal: AbortSignal; timeoutMs: number };
export type RunEnd = { status: "done" | "limit" | "stopped" | "error"; limit?: "time"; error?: string };

/** What the result of a run needs of its thread's events. */
export class RunCollector {
  private last = "";
  private readonly files = new Set<string>();

  feed(method: string, p: Json) {
    if (method !== "item/completed") return;
    if (p.item.type === "agentMessage" && p.item.text) this.last = p.item.text;
    if (p.item.type === "fileChange" && p.item.status === "completed") for (const c of p.item.changes ?? []) this.files.add(c.kind?.move_path ?? c.path);
  }
  text = () => this.last;
  filesChanged = () => [...this.files];
}

/** A run from its call to its end; the thread comes later. */
export class Run {
  readonly collector = new RunCollector();
  readonly end: Promise<RunEnd>;
  /** The first end counts. */
  readonly settle: (end: RunEnd) => void;
  over = false;
  turnId?: string;

  constructor(
    readonly kind: ThreadRun["kind"],
    readonly mode: PermissionMode,
  ) {
    let resolve!: (end: RunEnd) => void;
    this.end = new Promise((r) => (resolve = r));
    this.settle = (end) => ((this.over = true), resolve(end));
  }

  /** A message of its thread; false: of a turn that is not the one of the run. */
  feed(method: string, p: Json): boolean {
    const id: string | undefined = p.turn?.id ?? p.turnId;
    if (method === "turn/started") this.turnId ??= id;
    if (id && id !== this.turnId) return false;
    this.collector.feed(method, p);
    if (method === "turn/completed") this.settle(p.turn.status === "completed" ? { status: "done" } : p.turn.status === "failed" ? { status: "error", error: p.turn.error?.message ?? "The turn failed." } : { status: "stopped" });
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
  /** The thread is gone: nothing is kept of it. */
  drop: (threadId: string) => void;
  links: Pick<ForkStore, "get" | "set">;
};

/** Runs one turn, started by `start`, and waits for its end. Nothing of the thread runs after it. */
export async function runThread(host: RunHost, o: ThreadRun, run: Run, start: () => Promise<{ turn: { id: string } }>): Promise<RunEnd> {
  const stop = () => run.settle({ status: "stopped" });
  const timer = setTimeout(() => run.settle({ status: "limit", limit: "time" }), o.timeoutMs);
  o.signal.addEventListener("abort", stop, { once: true });
  host.open(o, run);
  try {
    if (o.signal.aborted) stop();
    if (!run.over) run.turnId ??= (await start()).turn.id;
    return await run.end;
  } finally {
    clearTimeout(timer);
    o.signal.removeEventListener("abort", stop);
    run.settle({ status: "stopped" });
    // A process that ended runs nothing, and a request would start the next one.
    if (host.server.running()) {
      await host.stop(o.threadId);
      await host.server.request("thread/unsubscribe", { threadId: o.threadId }).catch(() => {});
    }
  }
}

/** The thread of a Fork run made here: the call it ran for, and the turns it was given. Codex keeps the threads of other clients in the same list. */
export type ForkLink = { callId: string; turns: string[] };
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

export const FORK_PREAMBLE_CODEX = `${FORK_PREAMBLE} The conversation above ends with an aborted call and a note about an interruption. That is only the point where you were copied: the user did not interrupt anything.`;

/**
 * The `fork` tool: an attached fork of the running session does the task, and its last message is the result. Codex keeps an attached fork out of every list
 * and stores only its own turns. It stays, for its steps after a restart, until its session is deleted.
 */
export async function forkRun(host: RunHost, spec: ForkSpec, hooks: InlineHooks): Promise<ForkResult> {
  const at = Date.now();
  const { server, sessionId, links } = host;
  const modes = host.modes();
  const cardId = hooks.toolUseId;
  const result = (end: RunEnd, run?: Run): ForkResult => ({ ...clip(run?.collector.text() ?? ""), filesChanged: run?.collector.filesChanged() ?? [], durationMs: Date.now() - at, ...end });
  if (!modes || !cardId) return result({ status: "error", error: "A fork needs a message in this session first" });
  const run = new Run("fork", isStricter(modes.now, modes.turn) ? modes.now : modes.turn);
  const { mode } = run;
  const link = (threadId: string, value?: ForkLink) => {
    const { [threadId]: _, ...others } = links.get(sessionId) ?? {};
    links.set(sessionId, { ...others, ...(value && { [threadId]: value }) });
  };
  let threadId: string | undefined;
  host.runs.set(cardId, run);
  try {
    await host.ready();
    const { model, effort } = await host.model();
    if (hooks.signal.aborted) run.settle({ status: "stopped" });
    if (run.over) return result(await run.end);
    // It is not told when a subagent of it ends: nothing of it runs after its turn.
    const config = { ...THREAD_CONFIG, "features.wake_on_agent_messages": false };
    const { thread } = await server.request<{ thread: { id: string } }>("thread/fork", { threadId: sessionId, cwd: host.cwd, attachToSource: true, excludeTurns: true, ...START_POLICY, config });
    threadId = thread.id;
    link(threadId, { callId: cardId, turns: [] });
    const input = [{ type: "text", text: `${FORK_PREAMBLE_CODEX}\n\n${spec.prompt}` }];
    const end = await runThread(host, { threadId, cardId, kind: "fork", mode, signal: hooks.signal, timeoutMs: INLINE_TIMEOUT_MS }, run, async () => {
      const r = await server.request<{ turn: { id: string } }>("turn/start", { threadId, input, ...policyOf(mode, model, effort) });
      // Now: a daemon that is killed must know the turn, else the fork counts as one of another Codex.
      link(thread.id, { callId: cardId, turns: [r.turn.id] });
      return r;
    });
    return result(end, run);
  } catch (err) {
    return result({ status: "error", error: (err as Error).message }, run);
  } finally {
    host.runs.delete(cardId);
    // Also when only the answer to its start was lost.
    if (threadId && run.turnId) link(threadId, { callId: cardId, turns: [run.turnId] });
    else if (threadId && server.running()) {
      // It ran nothing: there is nothing to show. A link that stays deletes it with the session.
      const fork = threadId;
      await server.request("thread/delete", { threadId: fork }).then(() => (link(fork), host.drop(fork)), () => {});
    }
  }
}
