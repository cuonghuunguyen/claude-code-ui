// The Codex app-server of this daemon (docs/spec.md "Codex engine"): one `codex app-server` child on stdio (one JSON message per line),
// started on first use, started again by the next use after it ended, stopped with the daemon. A killed daemon closes its stdin, so it ends by itself.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { CODEX_MIN, CODEX_OFF, type CodexStatus } from "@claude-ui/protocol";
import { createCodexRedact, type CodexRedact } from "./codex-redact.ts";
import { killProcessTree, trackTree, untrackTree } from "./git-runner.ts";
import { invocation, lookup, olderThan, parseVersion } from "./opencode-server.ts";

export type CodexErrorCode = "engine_off" | "codex_missing" | "codex_old" | "codex_failed";
/** A problem the user can act on; `code` goes to the wire as the error code. */
export class CodexError extends Error {
  constructor(
    readonly code: CodexErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 20_000;
/** They only stop something, or tell the model that something was stopped: a process that still runs takes them also while Codex is off (another daemon on the same config folder turned it off). */
const STOPS = new Set(["turn/interrupt", "thread/backgroundTerminals/list", "thread/backgroundTerminals/clean", "thread/backgroundTerminals/terminate", "thread/inject_items"]);
/** A stop: end of stdin, then SIGTERM after this, then SIGKILL after this again. */
const KILL_AFTER_MS = 2000;
const STDERR_KEPT = 2048;
/** The messages kept of a turn whose session is not known yet. */
const ORPHAN_MAX = 200;
/** The threads without a session whose turn ended, that are kept. */
const ORPHANS_ENDED_MAX = 20;
/** The longest line of stderr that is kept. */
const STDERR_LINE = 64 * 1024;
const INSTALL = `"npm install -g @openai/codex"`;

export type CodexServerOptions = {
  /** Settings `codex.path`: "" = look `codex` up on PATH. */
  path: () => string;
  /** Codex is turned off: no process starts, `--version` included, and every request fails with `engine_off` (but see STOPS). */
  off?: () => boolean;
  /** Test seam: the argv prefix used while `path()` is "" (replaces the PATH lookup). */
  command?: string[];
  /** Test seam: added to the daemon's environment for the child. */
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  /** `clientInfo.version` of `initialize`. */
  version?: string;
  /** A process of `alone`: what it started (git, npm) is killed with it. With plugins on, its start would update every Git marketplace and its plugins (measured); an install, add or update works without. */
  helper?: true;
  /** `-c` values of the process (`key=value`, no quotes: a value that is no TOML is taken as text). */
  config?: string[];
};

type Json = Record<string, any>;
/** What a session does with the messages of its thread and of its child threads; `threadId` names which. */
export type ThreadHandler = {
  notify(method: string, params: Json, threadId: string): void;
  /** A request of the server. False = not handled: it is refused. `reply` answers it, at most once. */
  ask(method: string, params: Json, reply: (result: unknown) => void, threadId: string, requestId: number | string): boolean;
  /** The thread ran, or runs, this turn. */
  ran(turnId: string): boolean;
  /** The process ended or was stopped: a resume is needed before the next turn. */
  ended(err: CodexError): void;
};

export type CodexServer = {
  /** The instruction files Codex told for a thread it loaded (`instructionSources`). */
  readonly instructions: Map<string, string[]>;
  /** The messages of the thread and of its children go to `h`; the returned function ends that. */
  attach(threadId: string, h: ThreadHandler): () => void;
  /** Names the parent of a stored child thread: its messages go to the parent's session. */
  adopt(threadId: string, parentId: string): void;
  /** Starts the process when needed. Rejects with CodexError. */
  request<T>(method: string, params: unknown, /** Default: that of the server. */ timeoutMs?: number): Promise<T>;
  /**
   * As `request`, in a process of its own that ends with the answer: for what can wait for the network. In the process of the sessions such a request holds back every
   * `config/read`, so no turn starts meanwhile (measured), and nothing can cancel it.
   */
  alone<T>(method: string, params: unknown, timeoutMs: number): Promise<T>;
  /** A process of `alone` runs. */
  helping(): boolean;
  /**
   * A process of its own for one MCP sign-in, ended by its `close`: the callback address is a start option, and the sessions stay on the main process.
   * It is not part of `helping`: other work goes on beside it.
   */
  signIn(config: string[]): CodexServer;
  running(): boolean;
  /** Codex is turned off: every request that does not stop something fails. */
  off(): boolean;
  /** The daemon ends. */
  closed(): boolean;
  /** The environment of the process. */
  env(): NodeJS.ProcessEnv;
  /** Each notification `method`, of any thread or none. The returned function ends it. */
  onGlobal(method: string, cb: (params: Json) => void): () => void;
  /** The process ended or was stopped, once per process. */
  onEnd(cb: () => void): () => void;
  /** Every text of Codex that is shown, logged or kept goes through it. */
  readonly redact: CodexRedact;
  /** Binary and version (`codex --version`), never starts the app-server. */
  check(): Promise<CodexStatus>;
  /** Stops the process and forgets the version and the last error (the path changed). */
  reset(): Promise<void>;
  /** `cb` runs each time a process is up. */
  onUp(cb: () => void): void;
  /** Stops the process; later requests fail. Ends its stdin before the first await. Never rejects. */
  close(): Promise<void>;
};

type Proc = {
  child: ChildProcess;
  pending: Map<number, { resolve: (result: unknown) => void; reject: (err: Error) => void }>;
  nextId: number;
  /** Its last complete lines, redacted when they came: a secret that is known now can be forgotten when the process ends. */
  stderr: string;
  /** The line that is not complete; undefined: too long, the rest of it is dropped. */
  stderrLine: string | undefined;
  /** The handshake is done. */
  ready: boolean;
  stopping: boolean;
  /** The sessions were told that it ended. */
  told: boolean;
  ended: Promise<void>;
};

export function createCodexServer(o: CodexServerOptions): CodexServer {
  const timeoutMs = o.timeoutMs ?? TIMEOUT_MS;
  const redact = createCodexRedact();
  const globals = new Map<string, Set<(params: Json) => void>>();
  const enders = new Set<() => void>();
  const env = () => ({ ...process.env, ...o.env });
  let proc: Proc | undefined;
  let starting: Promise<Proc> | undefined;
  /** The running `--version` calls: a stop ends them too. */
  const probes = new Set<ChildProcess>();
  /** The processes of `alone`. */
  const helpers = new Set<CodexServer>();
  /** The processes of `signIn`. */
  const logins = new Set<CodexServer>();
  /** Bumped by reset() and close(): a start of before is dropped. */
  let gen = 0;
  let closed = false;
  let lastError: string | undefined;
  let version: string | undefined;

  const handlers = new Map<string, ThreadHandler>();
  /** Child thread → parent thread. */
  const parents = new Map<string, string>();
  const upListeners: (() => void)[] = [];
  /** The last turn of a thread nobody owns yet, from its `turn/started` on: a child's can come, and end, before the parent names it. */
  const orphans = new Map<string, { method: string; params: Json }[]>();

  function owner(threadId: unknown): ThreadHandler | undefined {
    let id = typeof threadId === "string" ? threadId : undefined;
    for (let i = 0; id && i < 20; i++) {
      const h = handlers.get(id);
      if (h) return h;
      id = parents.get(id);
    }
    return undefined;
  }

  /** A child thread is named by the parent's items or by its own `thread/started`. Returns those that the message names. */
  function learn(method: string, params: Json): string[] {
    const named: string[] = [];
    const child = (id: unknown, parent: unknown) => {
      if (typeof id !== "string" || typeof parent !== "string" || id === parent || handlers.has(id)) return;
      // A child that gives its parent a task names it too: the first parent stays while it leads to a session, else the two form a loop.
      if (!owner(id)) parents.set(id, parent);
      named.push(id);
    };
    if (method === "thread/started") child(params.thread?.id, params.thread?.parentThreadId);
    else if (params.item?.type === "collabAgentToolCall") for (const id of params.item.receiverThreadIds ?? []) child(id, params.item.senderThreadId);
    else if (params.item?.type === "subAgentActivity") child(params.item.agentThreadId, params.threadId);
    return named;
  }

  /** The thread has a session now: it gets what came before, then what its own children sent. */
  function release(threadId: string) {
    const held = orphans.get(threadId);
    const h = held && owner(threadId);
    if (!h) return;
    orphans.delete(threadId);
    for (const { method, params } of held) h.notify(method, params, threadId);
    for (const [child, parent] of [...parents]) if (parent === threadId) release(child);
  }

  /** The end of a turn nobody owns: kept only for a thread that no parent named yet. The others are of a session that closed: it reads them again when it opens. */
  function hold(threadId: string, end: { method: string; params: Json }) {
    if (parents.has(threadId)) return void orphans.delete(threadId);
    orphans.get(threadId)?.push(end);
    const ended = [...orphans].filter(([, held]) => held.some((m) => m.method === "turn/completed"));
    if (ended.length > ORPHANS_ENDED_MAX) orphans.delete(ended[0]![0]);
  }

  /** A child's turn names the turn of the session it works for. After a Stop that is the only thing that ties it: Codex then sends no item about the spawn. */
  function adoptByTurn(threadId: string, rootTurnId: unknown) {
    if (typeof rootTurnId !== "string" || owner(threadId)) return;
    for (const [id, h] of handlers) if (h.ran(rootTurnId)) return void parents.set(threadId, id);
  }

  /** The answer to a request nobody handles: always a no, never an accept. */
  function refuse(p: Proc, id: number | string, method: string) {
    const result =
      method === "item/commandExecution/requestApproval" || method === "item/fileChange/requestApproval"
        ? { decision: "decline" }
        : method === "mcpServer/elicitation/request"
          ? { action: "decline", content: null, _meta: null }
          : method === "applyPatchApproval" || method === "execCommandApproval"
            ? { decision: "denied" }
            : method === "item/permissions/requestApproval"
              ? { permissions: {}, scope: "turn" }
              : method === "item/tool/call"
                ? { contentItems: [{ type: "inputText", text: "The tools of claude-ui are for the main thread of an open session only." }], success: false }
                : undefined;
    send(p, result ? { id, result } : { id, error: { code: -32601, message: "Not supported by this version of claude-ui" } });
  }

  function dispatch(p: Proc, method: string, params: Json, id: number | string | undefined) {
    let handled = false;
    try {
      if (id === undefined) {
        const named = learn(method, params);
        const threadId = params.threadId ?? params.thread?.id;
        for (const cb of globals.get(method) ?? []) cb(params);
        if (method === "turn/started") adoptByTurn(threadId, params.turn?.rootTurnId);
        const h = owner(threadId);
        if (h) h.notify(method, params, threadId);
        else if (method === "turn/started") orphans.set(threadId, [{ method, params }]);
        else if (method === "turn/completed") hold(threadId, { method, params });
        else if ((orphans.get(threadId)?.length ?? ORPHAN_MAX) < ORPHAN_MAX) orphans.get(threadId)!.push({ method, params });
        // After the message that names it: that one tells what it is.
        for (const id of named) release(id);
        return;
      }
      let answered = false;
      const reply = (result: unknown) => {
        if (answered || proc !== p) return;
        answered = true;
        send(p, { id, result });
      };
      handled = !!owner(params.threadId)?.ask(method, params, reply, params.threadId, id);
    } catch (err) {
      console.warn(`codex ${method}: ${redact.text((err as Error).message)}`);
    }
    if (id !== undefined && !handled) refuse(p, id, method);
  }

  /** Once per process, to every session. */
  function ended(p: Proc, err: CodexError) {
    if (p.told) return;
    p.told = true;
    parents.clear();
    orphans.clear();
    for (const h of [...handlers.values()]) h.ended(err);
    for (const cb of [...enders]) cb();
  }

  const stopped = () => new CodexError("codex_failed", "Codex stopped: claude-ui is stopping");

  function argv(): string[] {
    const path = o.path();
    if (path) {
      if (existsSync(path)) return [path];
      throw new CodexError("codex_missing", `No Codex binary at ${path}. Correct the path in Settings › Engines.`);
    }
    if (o.command) return o.command;
    const found = lookup(env(), { name: "codex" });
    if (found.cmd) return found.cmd;
    throw new CodexError(
      "codex_missing",
      found.windows
        ? `Only the Windows Codex was found (${found.windows}); it cannot run for this WSL distro. Install Codex inside the distro with ${INSTALL}, or set its Linux path in Settings › Engines.`
        : `Codex is not installed or not on PATH. Install it with ${INSTALL}, or set its path in Settings › Engines.`,
    );
  }

  /** The binary and its version; throws CodexError. */
  async function probe(): Promise<{ cmd: string[]; version: string }> {
    if (o.off?.()) throw new CodexError("engine_off", CODEX_OFF);
    const cmd = argv();
    const run = invocation(cmd[0]!, [...cmd.slice(1), "--version"]);
    const out = await new Promise<string>((resolve, reject) => {
      const child = execFile(run.file, run.args, { env: env(), timeout: timeoutMs, windowsHide: true, windowsVerbatimArguments: run.verbatim }, (err, stdout, stderr) => {
        probes.delete(child);
        if (err) reject(new CodexError("codex_failed", `Codex did not start: \`--version\` failed: ${redact.text(err.message).trim().replace(/\s+/g, " ").slice(0, 300)}`));
        else resolve(`${stdout}${stderr}`);
      });
      probes.add(child);
    });
    const parts = parseVersion(out);
    if (!parts) throw new CodexError("codex_failed", `Codex did not start: \`--version\` printed no version: ${redact.text(out).trim().slice(0, 200)}`);
    const text = parts.join(".");
    if (olderThan(parts, parseVersion(CODEX_MIN)!)) throw new CodexError("codex_old", `Codex ${text} is too old: claude-ui needs ${CODEX_MIN} or newer. Update it with "npm install -g @openai/codex@latest".`);
    return { cmd, version: text };
  }

  const send = (p: Proc, msg: object) => {
    if (p.child.stdin?.writable) p.child.stdin.write(`${JSON.stringify(msg)}\n`);
  };

  function ask<T>(p: Proc, method: string, params: unknown, waitMs = timeoutMs): Promise<T> {
    const id = ++p.nextId;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        p.pending.delete(id);
        reject(new CodexError("codex_failed", `Codex did not answer ${method} in ${waitMs / 1000} s`));
      }, waitMs);
      p.pending.set(id, {
        resolve: (result) => (clearTimeout(timer), resolve(result as T)),
        reject: (err) => (clearTimeout(timer), reject(err)),
      });
      send(p, { id, method, params });
    });
  }

  function receive(p: Proc, line: string) {
    let msg: { id?: number | string; method?: string; params?: Json; result?: unknown; error?: { message?: string } };
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    if (msg.method !== undefined) {
      // Of a process that was dropped nothing counts.
      if (proc === p) dispatch(p, msg.method, msg.params ?? {}, msg.id);
      return;
    }
    const waiting = p.pending.get(msg.id as number);
    if (!waiting) return;
    p.pending.delete(msg.id as number);
    if (msg.error) waiting.reject(new CodexError("codex_failed", `Codex refused the request: ${redact.text(String(msg.error.message ?? "no reason"))}`));
    else waiting.resolve(msg.result);
  }

  function keepStderr(p: Proc, chunk: string) {
    const lines = chunk.split("\n");
    lines.forEach((part, i) => {
      if (p.stderrLine !== undefined) p.stderrLine += part;
      if (i < lines.length - 1) {
        if (p.stderrLine) p.stderr = `${p.stderr}${redact.text(p.stderrLine)}\n`.slice(-STDERR_KEPT);
        p.stderrLine = "";
      } else if (p.stderrLine && p.stderrLine.length > STDERR_LINE) p.stderrLine = undefined;
    });
  }

  function launch(cmd: string[]): Proc {
    const run = invocation(cmd[0]!, [...cmd.slice(1), "app-server", ...(o.helper ? ["-c", "features.plugins=false"] : []), ...(o.config ?? []).flatMap((c) => ["-c", c])]);
    const child = spawn(run.file, run.args, { env: env(), stdio: ["pipe", "pipe", "pipe"], windowsHide: true, windowsVerbatimArguments: run.verbatim, ...(o.helper && { detached: process.platform !== "win32" }) });
    if (o.helper) trackTree(child.pid);
    let done!: () => void;
    const p: Proc = { child, pending: new Map(), nextId: 0, stderr: "", stderrLine: "", ready: false, stopping: false, told: false, ended: new Promise<void>((r) => (done = r)) };
    let over = false;
    const end = (why?: string) => {
      if (over) return;
      over = true;
      if (o.helper) untrackTree(child.pid);
      child.stdin?.destroy();
      keepStderr(p, "\n");
      const tail = p.stderr.trim().replace(/\s+/g, " ") || why || "no output";
      const err = new CodexError("codex_failed", `${p.ready ? "Codex stopped" : "Codex did not start"}: ${tail}`);
      // The exit of a process a stop or a reset dropped is no failure, nor is one a newer process replaced.
      if (!p.stopping && (!proc || proc === p)) lastError = err.message;
      if (proc === p) proc = undefined;
      for (const w of p.pending.values()) w.reject(err);
      p.pending.clear();
      ended(p, err);
      done();
    };
    // `close` comes after the last stderr; a grandchild that keeps the pipes open must not hold the end back.
    const how = (code: number | null, signal: string | null) => signal ?? `exit code ${code}`;
    child.on("close", (code, signal) => end(how(code, signal)));
    child.on("exit", (code, signal) => {
      // Its Git does not outlive it.
      if (o.helper && child.pid) killProcessTree(child.pid);
      // At once: the next request starts a new process, also before `close`.
      if (proc === p) {
        proc = undefined;
        ended(p, new CodexError("codex_failed", `Codex stopped: ${how(code, signal)}`));
      }
      setTimeout(() => end(how(code, signal)), 500).unref();
    });
    child.on("error", (err) => end(err.message));
    // EPIPE of a write to a process that just ended.
    child.stdin?.on("error", () => {});
    child.stderr?.setEncoding("utf8").on("data", (d: string) => keepStderr(p, d));
    let buffer = "";
    child.stdout?.setEncoding("utf8").on("data", (d: string) => {
      const lines = (buffer + d).split("\n");
      buffer = lines.pop()!;
      for (const line of lines) receive(p, line);
    });
    return p;
  }

  function stop(p: Proc): Promise<void> {
    p.stopping = true;
    p.child.stdin?.end();
    // The group, not only Codex: on Windows nothing finds the Git of a process that is gone.
    const term = setTimeout(() => (o.helper && p.child.pid ? killProcessTree(p.child.pid) : p.child.kill("SIGTERM")), KILL_AFTER_MS);
    const kill = setTimeout(() => p.child.kill("SIGKILL"), 2 * KILL_AFTER_MS);
    return p.ended.finally(() => (clearTimeout(term), clearTimeout(kill)));
  }

  async function start(): Promise<Proc> {
    const g = gen;
    let p: Proc | undefined;
    try {
      const found = await probe();
      if (g !== gen) return await ensure();
      p = proc = launch(found.cmd);
      await ask(p, "initialize", {
        clientInfo: { name: "claude-ui", title: "claude-ui", version: o.version ?? "dev" },
        capabilities: { experimentalApi: true, requestAttestation: false, optOutNotificationMethods: ["remoteControl/status/changed"] },
      });
      send(p, { method: "initialized" });
      if (g !== gen) return await ensure();
      p.ready = true;
      version = found.version;
      lastError = undefined;
      for (const cb of upListeners) cb();
      return p;
    } catch (err) {
      if (p) void stop(p);
      // Dropped by a reset: the current binary is tried instead.
      if (g !== gen) return ensure();
      lastError = (err as Error).message;
      throw err;
    }
  }

  function ensure(): Promise<Proc> {
    if (closed) return Promise.reject(stopped());
    if (o.off?.()) return Promise.reject(new CodexError("engine_off", CODEX_OFF));
    if (proc?.ready) return Promise.resolve(proc);
    if (starting) return starting;
    const run: Promise<Proc> = start().finally(() => {
      if (starting === run) starting = undefined;
    });
    return (starting = run);
  }

  function drop(): Promise<void> {
    gen++;
    const p = proc;
    proc = undefined;
    starting = undefined;
    lastError = undefined;
    version = undefined;
    for (const child of probes) child.kill();
    if (p) ended(p, new CodexError("codex_failed", "Codex was stopped"));
    return p ? stop(p) : Promise.resolve();
  }

  return {
    instructions: new Map(),
    attach(threadId, h) {
      handlers.set(threadId, h);
      return () => void (handlers.get(threadId) === h && handlers.delete(threadId));
    },
    adopt: (threadId, parentId) => void (!owner(threadId) && threadId !== parentId && parents.set(threadId, parentId)),
    request: async <T>(method: string, params: unknown, timeoutMs?: number) => ask<T>(STOPS.has(method) && proc?.ready ? proc : await ensure(), method, params, timeoutMs),
    async alone<T>(method: string, params: unknown, waitMs: number) {
      if (closed) throw stopped();
      const own = createCodexServer({ ...o, helper: true });
      helpers.add(own);
      try {
        return await own.request<T>(method, params, waitMs);
      } catch (err) {
        // After a time limit its Git still runs: the next request must not start beside it.
        await own.close();
        // That process knows none of the credentials of this one.
        throw err instanceof CodexError ? new CodexError(err.code, redact.text(err.message)) : err;
      } finally {
        void own.close().finally(() => helpers.delete(own));
      }
    },
    helping: () => helpers.size > 0,
    signIn(config) {
      if (closed) throw stopped();
      const own = createCodexServer({ ...o, helper: true, config });
      const login: CodexServer = { ...own, close: () => (logins.delete(login), own.close()) };
      logins.add(login);
      return login;
    },
    running: () => !!proc?.ready,
    off: () => !!o.off?.(),
    onUp: (cb) => void upListeners.push(cb),
    env,
    onGlobal(method, cb) {
      const set = globals.get(method) ?? new Set();
      globals.set(method, set.add(cb));
      return () => void set.delete(cb);
    },
    onEnd: (cb) => (enders.add(cb), () => void enders.delete(cb)),
    redact,
    async check() {
      const path = o.path() || undefined;
      const at = path && { path };
      try {
        const found = await probe();
        if (proc?.ready) return { state: "running", version: version!, ...at };
        return lastError ? { state: "failed", version: found.version, message: lastError, ...at } : { state: "stopped", version: found.version, ...at };
      } catch (err) {
        if (!(err instanceof CodexError)) throw err;
        return { state: err.code === "codex_missing" ? "missing" : err.code === "codex_old" ? "old" : "failed", message: err.message, ...at };
      }
    },
    reset: drop,
    closed: () => closed,
    close: async () => {
      closed = true;
      await Promise.all([drop(), ...[...helpers, ...logins].map((h) => h.close())]);
    },
  };
}
