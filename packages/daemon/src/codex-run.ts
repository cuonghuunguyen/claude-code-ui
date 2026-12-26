// A thread that Codex runs for one tool call of a session (docs/spec.md "Codex engine", "Fork run"): started, watched and stopped here; the session shows its events.
import type { PermissionMode } from "@claude-ui/protocol";
import type { CodexServer } from "./codex-server.ts";
import { policyOf, START_POLICY, stricterOf, THREAD_CONFIG } from "./codex-modes.ts";
import { FORK_PREAMBLE } from "./opencode-fork.ts";
import { clip } from "./opencode-inline.ts";
import { INLINE_TIMEOUT_MS, type ForkResult, type ForkSpec, type InlineHooks } from "./inline-types.ts";

type Json = Record<string, any>;

/** Codex answered with an error: it did nothing. */
const REFUSED = /^Codex refused the request/;
const NO_TURN = /no active turn/i;

/** `mode`: whose policy its turn has. */
export type ThreadRun = { threadId: string; cardId: string; mode: PermissionMode; signal: AbortSignal; timeoutMs: number };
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

  constructor(readonly mode: PermissionMode) {}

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
  if (run.isQuiet && host.server.running()) await atMost(RUN_STOP_MS, letGo(host.server, o.threadId));
  return end;
}

const letGo = (server: CodexServer, threadId: string) => server.request("thread/unsubscribe", { threadId }).catch(() => {});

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
    if (server.running()) await letGo(server, threadId);
    detach();
  })();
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
  const run = new Run(stricterOf(modes.turn, modes.now));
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
    // At once: a daemon that is killed must know the turn, else the fork counts as one of another Codex.
    run.onTurn = (turnId) => link(thread.id, { callId: cardId, turns: [turnId] });
    const input = [{ type: "text", text: `${FORK_PREAMBLE_CODEX}\n\n${spec.prompt}` }];
    const end = await runThread(host, { threadId, cardId, mode, signal: hooks.signal, timeoutMs: INLINE_TIMEOUT_MS }, run, () =>
      server.request("turn/start", { threadId: thread.id, input, ...policyOf(mode, model, effort) }),
    );
    return result(end, run);
  } catch (err) {
    return result({ status: "error", error: (err as Error).message }, run);
  } finally {
    host.runs.delete(cardId);
    if (threadId && !run.turnId && run.isQuiet && server.running()) {
      // It ran nothing: there is nothing to show. A link that stays deletes it with the session.
      const fork = threadId;
      await server.request("thread/delete", { threadId: fork }).then(() => (link(fork), host.drop(fork)), () => {});
    }
  }
}
