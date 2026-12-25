// The OpenCode server of this daemon (docs/spec.md "OpenCode engine"): one `opencode serve` child, started on first use, stopped with the daemon.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { Readable } from "node:stream";
import { homedir, release, tmpdir } from "node:os";
import { dirname, join, posix, win32 } from "node:path";
import { OPENCODE_MIN, OPENCODE2_MIN, type OpenCodeStatus } from "@claude-ui/protocol";
import { SERVE_WATCHER } from "./tailscale.ts";
import { winQuote } from "./update.ts";

export type OpenCodeErrorCode = "opencode_missing" | "opencode_old" | "opencode_failed" | "opencode_v2_unsupported";
/** A non-2xx answer: `status` and the parsed `body` let callers map OpenCode's error `name`. */
export class OpenCodeHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
  }
}
/** A start problem the user can act on; `code` goes to the wire as the error code. */
export class OpenCodeError extends Error {
  constructor(
    readonly code: OpenCodeErrorCode,
    message: string,
    /** The major version of the binary, when it was read. */
    readonly major?: 1 | 2,
  ) {
    super(message);
  }
}

const START_TIMEOUT_MS = 20_000;
const REQUEST_TIMEOUT_MS = 3_000;
/** Crash loop guard: this many exits, each within FAST_MS of its start, stop restarts for GUARD_MS. */
const FAST_EXITS = 3;
const FAST_MS = 30_000;
/** What OpenCode 1 prints when `opencode.db` was created by OpenCode 2. */
const DB_V2 = /Database is not empty and has no session table/;
const GUARD_MS = 5 * 60_000;
/** A failed `debug paths` read is kept this long; then the next call runs it again. */
const PATHS_RETRY_MS = 60_000;
/** Every fetch to the server goes through here: a new connection each time (`connection: close`), so a dead server only fails the connect, which proves the
 * request never reached it (see request()). A pooled connection of a dead server can still look open (Windows: the pid is gone before its sockets close) and
 * takes the request. One fetch to the server without the header puts a socket in the pool that the next request may reuse. */
/* node:http with `agent: false` (a new connection, `Connection: close`), not fetch: undici (6.29 in Node 22, 7.30 too) dies on an uncatchable
 * `assert(!this.paused)` when the server closes a `connection: close` response while the body read is paused, e.g. GET /provider (7 MB). */
const ocFetch = (url: string | URL, init: { method?: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) =>
  new Promise<Response>((resolve, reject) => {
    const req = httpRequest(url, { method: init.method ?? "GET", headers: init.headers, agent: false, signal: init.signal }, (res) => {
      const status = res.statusCode ?? 500;
      const empty = [101, 204, 205, 304].includes(status);
      if (empty) res.resume();
      resolve(new Response(empty ? null : (Readable.toWeb(res) as ReadableStream), { status, headers: res.headers as Record<string, string> }));
    });
    // fetch's error shape: a failed connect carries `syscall: "connect"` in `cause` (neverArrived).
    req.on("error", (err) => reject(err.name === "AbortError" ? err : new TypeError("fetch failed", { cause: err })));
    req.end(init.body);
  });
const missing = () => new OpenCodeError("opencode_missing", "OpenCode is not installed or not found on PATH. Install it (https://opencode.ai/docs) or set its path in Settings › Engines › OpenCode.");

/** `x.y.z` as numbers; undefined when the text has none. */
export const parseVersion = (text: string) => /(\d+)\.(\d+)\.(\d+)/.exec(text)?.slice(1, 4).map(Number);
/** a < b for `x.y.z` lists. */
export const olderThan = (a: number[], b: number[]) => (a.find((n, i) => n !== b[i]) ?? 0) < (b.find((n, i) => n !== a[i]) ?? 0);

/** A Windows drive mounted in WSL: a binary there is a Windows one (interop), and its `serve` listens on the Windows loopback, which the distro cannot reach. */
const WINDOWS_MOUNT = /^\/mnt\/[a-z]\//i;

export type LookupOpts = { /** The binary's name (default `opencode`; Codex uses this lookup too). */ name?: string; platform?: NodeJS.Platform; wsl?: boolean; home?: string; exists?: (file: string) => boolean };
/**
 * The binary to run when no path is set: `opencode` on PATH (on Windows `opencode.exe`, else `opencode.cmd`, run through cmd.exe, see invocation),
 * else the official installer's `~/.opencode/bin/opencode` (the installer puts that folder on PATH in a shell rc file the daemon may not read).
 * Inside WSL a hit on a Windows drive is skipped; `windows` names the first one, for the error when nothing else is found.
 */
export function lookup(env: NodeJS.ProcessEnv, o: LookupOpts = {}): { cmd?: string[]; windows?: string } {
  const platform = o.platform ?? process.platform;
  const exists = o.exists ?? existsSync;
  const win = platform === "win32";
  const path = win ? win32 : posix;
  const wsl = o.wsl ?? (platform === "linux" && (!!env.WSL_DISTRO_NAME || /microsoft/i.test(release())));
  const binary = o.name ?? "opencode";
  let windows: string | undefined;
  for (const dir of (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean))
    for (const name of win ? [`${binary}.exe`, `${binary}.cmd`] : [binary]) {
      const file = path.join(dir, name);
      if (!exists(file)) continue;
      if (wsl && WINDOWS_MOUNT.test(file)) {
        windows ??= file;
        continue;
      }
      return { cmd: [file] };
    }
  const home = o.home ?? (env.HOME || homedir());
  if (binary === "opencode" && !win && home) {
    const file = posix.join(home, ".opencode", "bin", "opencode");
    if (exists(file)) return { cmd: [file] };
  }
  return windows ? { windows } : {};
}
const windowsOnly = (file: string) =>
  new OpenCodeError(
    "opencode_missing",
    `Only the Windows OpenCode was found (${file}); it cannot serve this WSL distro. Install OpenCode inside the distro (https://opencode.ai/docs) or set its Linux path in Settings › Engines › OpenCode.`,
  );

/** How to run `binary ...args`: a Windows .cmd/.bat goes through cmd.exe as one quoted line (`/s` strips the outer quotes), passed verbatim, so a path with spaces survives. */
export function invocation(binary: string, args: string[], platform: NodeJS.Platform = process.platform): { file: string; args: string[]; verbatim: boolean } {
  if (platform !== "win32" || !/\.(cmd|bat)$/i.test(binary)) return { file: binary, args, verbatim: false };
  return { file: "cmd.exe", args: ["/d", "/s", "/c", `"${[binary, ...args].map(winQuote).join(" ")}"`], verbatim: true };
}

/**
 * The config document of an OpenCode 2 server of this daemon: `experimental.todo` on (the `todowrite` tool; docs/spec.md "OpenCode 2 adapter", Todos). It goes in
 * as `OPENCODE_CONFIG` (checked on 2.3.0: the project's `opencode.json` and later documents beat it, so a user's `false` there wins; the global config and
 * `OPENCODE_CONFIG_CONTENT` do not). Not set when the environment already names an `OPENCODE_CONFIG` file: that is the user's own.
 */
function defaultConfig(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (env.OPENCODE_CONFIG) return {};
  try {
    const file = join(mkdtempSync(join(tmpdir(), "claude-ui-oc2-")), "opencode.json");
    writeFileSync(file, JSON.stringify({ experimental: { todo: true } }));
    return { OPENCODE_CONFIG: file };
  } catch {
    return {};
  }
}

/** A consumer of the server's event stream: `event` per payload of `GET /global/event` (version 2: `GET /api/event`, mapped to the same shape); `resync` after a reconnect (events may be lost). */
export type OpenCodeEvents = { event(directory: string | undefined, payload: { type: string; properties: Record<string, any>; /** Version 2 durable events: `{aggregateID, seq}`. */ durable?: unknown }): void; resync(): void };
const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 10_000;
/** A prompt waits this long for the stream before it is sent anyway. */
const STREAM_WAIT_MS = 5000;

export type OpenCodeServerOpts = {
  /** Settings `opencode.path`: "" = look `opencode` up on PATH. */
  path: () => string;
  /** Test seam: the argv prefix used while `path()` is "" (replaces the PATH lookup). */
  command?: string[];
  /** Test seam: platform, WSL, home and file checks of the PATH lookup. */
  lookup?: LookupOpts;
  /** Test seam: added to the daemon's environment for the child. */
  env?: () => NodeJS.ProcessEnv;
  /** The environment a start adds on top of everything else (OpenCode 1: the Run in background plugin, opencode-shells.ts); `base` is the environment the child would get. */
  startEnv?: (major: 1 | 2, base: NodeJS.ProcessEnv) => NodeJS.ProcessEnv;
  now?: () => number;
  startTimeoutMs?: number;
  /** Test seam: the reconnect delay of the event stream (default 1 s growing to 10 s) and how long a prompt waits for the stream (default 5 s). */
  timing?: { reconnectMinMs?: number; reconnectMaxMs?: number; streamWaitMs?: number };
};

type Up = { url: string; auth: string; version: string; major: 1 | 2 };

/**
 * E2E harness only: when `CLAUDE_UI_E2E_OPENCODE_INFO` names a file, the daemon writes `{url, auth}` of its OpenCode server there (mode 600) each time the
 * server is up, so a test can talk to the same server the app uses. Never logged. Without the variable nothing is written.
 */
function shareWithE2e(up: { url: string; auth: string }) {
  const file = process.env.CLAUDE_UI_E2E_OPENCODE_INFO;
  if (!file) return;
  try {
    writeFileSync(file, JSON.stringify({ url: up.url, auth: up.auth }), { mode: 0o600 });
  } catch {}
}

export function createOpenCodeServer(o: OpenCodeServerOpts) {
  const now = o.now ?? Date.now;
  const reconnectMin = o.timing?.reconnectMinMs ?? RECONNECT_MIN_MS;
  const reconnectMax = o.timing?.reconnectMaxMs ?? RECONNECT_MAX_MS;
  const streamWait = o.timing?.streamWaitMs ?? STREAM_WAIT_MS;
  const env = () => ({ ...process.env, ...o.env?.() });
  let child: ChildProcess | undefined;
  let up: Up | undefined;
  /** The start in flight per major: a call joins only the start of its own major (a version 1 caller must not take the refusal of a version 2 start, nor the other way round). */
  const starting = new Map<1 | 2, Promise<Up>>();
  /** Start times of recent exits that came within FAST_MS of their start. */
  let fastExits: number[] = [];
  let lastError: string | undefined;
  let stderr = "";
  let stopRequested = false;
  /** Major version of the last successful `check()`: known before any server starts. */
  let lastMajor: 1 | 2 | undefined;
  /** Bumped by `reset()` (the path changed): a `--version` of the previous binary that ends later is run again on the current one, its result is never kept. */
  let gen = 0;
  /** `binary debug paths`: one shared run (concurrent callers share it); a success is kept until `reset()`, a failure (no line printed) for PATHS_RETRY_MS, then the next call runs again. */
  let paths: Promise<{ data?: string; state?: string }> | undefined;
  let pathsFailedAt: number | undefined;
  const pathsRead = () => {
    if (paths && (pathsFailedAt === undefined || now() - pathsFailedAt < PATHS_RETRY_MS)) return paths;
    pathsFailedAt = undefined;
    const run: Promise<{ data?: string; state?: string }> = pathsOf(argv, env).then((p) => {
      if (!p.data && !p.state && paths === run) pathsFailedAt = now();
      return p;
    });
    return (paths = run);
  };
  const dataDir = () => pathsRead().then((p) => p.data);
  const upListeners = new Set<() => void>();
  const lostListeners = new Set<() => void>();
  /** A server that was up ended without a stop (crash, killed outside the daemon): its provider state is gone with it. */
  const lost = () => lostListeners.forEach((cb) => cb());
  let clientOf: { up: Up; client: import("@opencode/client").OpenCodeClient } | undefined;
  // The child is SERVE_WATCHER (tailscale.ts): it runs `opencode serve` in its own process group and kills that group when its stdin closes,
  // so the serve ends with the daemon even when the daemon is killed (the pipe closes). Closing stdin is the way to stop it.
  const killSync = () => child?.stdin?.destroy();

  const argv = () => {
    const path = o.path();
    if (path) return existsSync(path) ? [path] : undefined;
    if (o.command) return o.command;
    const found = lookup(env(), o.lookup);
    if (found.windows) throw windowsOnly(found.windows);
    return found.cmd;
  };

  /** Binary and version, never a server: throws OpenCodeError. The bound is the start timeout, not a shorter one of its own: `--version` starts the same binary, so a machine too busy to answer it in 10 s would refuse to start OpenCode although `serve` is given 20 s. */
  async function check(): Promise<{ cmd: string[]; version: string; major: 1 | 2 }> {
    const g = gen;
    const cmd = argv();
    if (!cmd) throw missing();
    const run = invocation(cmd[0]!, [...cmd.slice(1), "--version"]);
    const out = await new Promise<string>((resolve, reject) =>
      execFile(run.file, run.args, { env: env(), timeout: o.startTimeoutMs ?? START_TIMEOUT_MS, windowsHide: true, windowsVerbatimArguments: run.verbatim }, (err, stdout, errout) => (err ? reject(err) : resolve(`${stdout}${errout}`))),
    ).catch((err: NodeJS.ErrnoException) => {
      if (g !== gen) return undefined;
      if (err.code === "ENOENT") throw missing();
      throw new OpenCodeError("opencode_failed", `OpenCode did not answer --version: ${err.message}`);
    });
    if (g !== gen || out === undefined) return check();
    const version = parseVersion(out);
    if (!version) throw new OpenCodeError("opencode_failed", `OpenCode --version printed no version: ${out.trim().slice(0, 200)}`);
    const text = version.join(".");
    const major: 1 | 2 = version[0]! >= 2 ? 2 : 1;
    const min = major === 2 ? OPENCODE2_MIN : OPENCODE_MIN;
    if (olderThan(version, parseVersion(min)!)) throw new OpenCodeError("opencode_old", `OpenCode ${text} is older than the minimum ${min}. Upgrade it with \`opencode upgrade\`.`, major);
    lastMajor = major;
    return { cmd, version: text, major };
  }

  const failed = (why: string) => new OpenCodeError("opencode_failed", `OpenCode server did not start: ${why}`);
  const tail = () => stderr.trim().split("\n").slice(-5).join("\n") || "no output";

  /** The binary is of the other major than the adapter that asked: no `serve` (ADR 0015: only the version 2 adapter starts a version 2 server, whose first start changes `opencode.db`). The OpenCode 1 adapter meets a version 2 binary only when the catalogue switch did not know the version (a failed check). */
  const refusals = new WeakSet<Error>();
  const wrongMajor = (major: 1 | 2) => {
    const err =
      major === 2
        ? new OpenCodeError("opencode_v2_unsupported", "OpenCode is version 2 now, but this session opened with OpenCode 1 (the path changed while it was open, or a version check failed). Restart claude-ui to open it with OpenCode 2.", 2)
        : new OpenCodeError("opencode_failed", "OpenCode is version 1 now, but this session needs an OpenCode 2 binary. Set Settings › Engines › OpenCode › path to one, then restart claude-ui.", 1);;
    refusals.add(err);
    return err;
  };

  /** OpenCode 1 refuses an `opencode.db` that OpenCode 2 created first (ADR 0015): name the cause and the way out instead of the raw exit. */
  const dbOfVersion2 = async () => {
    const dir = await dataDir();
    return new OpenCodeError("opencode_failed", `OpenCode 1 cannot open OpenCode's database: OpenCode 2 created it first (${dir ? `${dir}/opencode.db` : "in OpenCode's data folder"}). Set Settings › Engines › OpenCode › path back to the OpenCode 2 binary, or move that file away to start OpenCode 1 with an empty history.`, 1);
  };

  async function start(want: 1 | 2): Promise<Up> {
    const exits = fastExits.filter((t) => now() - t < GUARD_MS);
    if (exits.length >= FAST_EXITS) throw failed(`it exited ${exits.length} times right after starting. Last output: ${tail()}`);
    const { cmd, version, major } = await check();
    if (major !== want) throw wrongMajor(major);
    const password = randomBytes(32).toString("hex");
    stderr = "";
    stopRequested = false;
    const startedAt = now();
    // A start that fails counts as a quick exit, once (the exit event may count it too).
    let counted = false;
    const count = () => !counted && ((counted = true), fastExits.push(startedAt));
    const run = invocation(cmd[0]!, [...cmd.slice(1), "serve", "--hostname", "127.0.0.1", "--port", "0"]);
    const config = major === 2 ? defaultConfig(env()) : {};
    // The document belongs to this start: removed when the child ends (stop, crash) or never spawned.
    const dropConfig = () => config.OPENCODE_CONFIG && rmSync(dirname(config.OPENCODE_CONFIG), { recursive: true, force: true });
    const base = { ...config, ...(major === 1 && { OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS: "true" }), ...env() };
    const proc = spawn(process.execPath, ["-e", SERVE_WATCHER, run.file, ...run.args], {
      // OpenCode 1: the `task` tool may run a subagent in the background (GH-1014); a value in the user's environment wins.
      env: { ...base, ...o.startEnv?.(major, base), OPENCODE_SERVER_USERNAME: "opencode", OPENCODE_SERVER_PASSWORD: password },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    child = proc;
    const exited = new Promise<never>((_, reject) => {
      proc.once("error", (err) => (dropConfig(), reject(failed(err.message))));
      proc.once("exit", (code, signal) => {
        dropConfig();
        const wasUp = child === proc && !!up && !stopRequested;
        if (child === proc) (child = undefined), (up = undefined);
        if (wasUp) lost();
        if (!stopRequested && now() - startedAt < FAST_MS) count();
        else if (!stopRequested) fastExits = [];
        reject(failed(`the process ended (${signal ?? `exit ${code}`}). Last output: ${tail()}`));
      });
    });
    exited.catch(() => {});
    proc.stderr!.on("data", (d) => (stderr = (stderr + d).slice(-4000)));
    const listening = new Promise<string>((resolve) => {
      let buf = "";
      proc.stdout!.on("data", (d) => {
        buf = (buf + d).slice(-4000);
        const m = /listening on (http:\/\/\S+)/.exec(buf);
        if (m) resolve(m[1]!);
      });
    });
    const auth = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
    let timer: NodeJS.Timeout | undefined;
    try {
      const url = await Promise.race([
        listening,
        exited,
        new Promise<never>((_, reject) => (timer = setTimeout(() => reject(failed(`no answer in ${(o.startTimeoutMs ?? START_TIMEOUT_MS) / 1000} s. Last output: ${tail()}`)), o.startTimeoutMs ?? START_TIMEOUT_MS))),
      ]);
      // Version 1: `GET /global/health` says `healthy`. Version 2 has no such route: `GET /api/info` answers its version.
      const health = await Promise.race([
        ocFetch(`${url}${healthPath(major)}`, { headers: { authorization: auth }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).then((r) => (r.ok ? (r.json() as Promise<{ healthy?: boolean; version?: unknown }>) : Promise.reject(new Error(`health answered ${r.status}`)))),
        exited,
      ]);
      if (major === 2 ? typeof health.version !== "string" : !health.healthy) throw new Error("health says not healthy");
      up = { url: url.replace(/\/$/, ""), auth, version, major };
      shareWithE2e(up);
      lastError = undefined;
      for (const cb of upListeners) queueMicrotask(cb);
      return up;
    } catch (err) {
      // A process that died shows its last output: give its exit event a moment.
      await Promise.race([exited.catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
      count();
      stopRequested = true;
      killSync();
      child = undefined;
      if (major === 1 && DB_V2.test(stderr)) throw await dbOfVersion2();
      throw err instanceof OpenCodeError ? err : failed(`${err instanceof Error ? err.message : String(err)}. Last output: ${tail()}`);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Starts the server of major `want` unless it runs; concurrent calls share one start. A binary or running server of the other major is refused, never started:
   * the OpenCode 1 adapter (every caller but `client()`) can never start an OpenCode 2 server, whatever the catalogue switch believed about the version. */
  const ensure = (want: 1 | 2 = 1): Promise<Up> => {
    if (up && child) return up.major === want ? Promise.resolve(up) : Promise.reject(wrongMajor(up.major));
    let run = starting.get(want);
    if (!run) {
      run = start(want)
        .catch((err) => {
          // A refusal started nothing: it is not a failed start for Settings.
          if (!refusals.has(err)) lastError = err instanceof Error ? err.message : String(err);
          throw err;
        })
        .finally(() => starting.delete(want));
      starting.set(want, run);
    }
    return run.then((u) => (u.major === want ? u : Promise.reject(wrongMajor(u.major))));
  };

  // The event stream (`GET /global/event`, one for every folder): open while a handler exists, reconnected through ensure() with a growing delay.
  /** The consumers of the stream and the major each needs: the stream is the one of the first consumer's major. */
  const handlers = new Map<OpenCodeEvents, 1 | 2>();
  let pumping = false;
  let streamAbort: AbortController | undefined;
  let connected: Promise<void> = Promise.resolve();
  let markConnected = () => {};
  /** Ends the reconnect wait of the pump at once (a consumer of a major nobody used so far came). Called while the pump connects (not waiting), it skips the next wait:
   * the attempt in flight may have been for the other major only. */
  let woken = false;
  const idle = () => (woken = true);
  let wake: () => void = idle;
  const sleep = (ms: number) =>
    new Promise<void>((r) => {
      if (woken) return (woken = false), r();
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        wake = idle;
        r();
      }
      wake = done;
    });

  async function readStream(res: Response, major: 1 | 2) {
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      buf += decoder.decode(value, { stream: true });
      for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const data = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
        if (!data) continue;
        let msg: { directory?: string; payload?: { type: string; properties: Record<string, any> }; type?: string; data?: Record<string, any>; location?: { directory?: string }; durable?: unknown };
        try {
          msg = JSON.parse(data);
        } catch {
          continue;
        }
        // Version 2 sends the event itself (`{type, data, location, durable?}`), version 1 wraps it as `{directory, payload}`.
        const payload = msg.payload ?? (typeof msg.type === "string" ? { type: msg.type, properties: msg.data ?? {}, durable: msg.durable } : undefined);
        if (!payload || payload.type === "sync" || payload.type === "server.heartbeat" || payload.type === "server.connected") continue;
        for (const [h, m] of [...handlers]) if (m === major) h.event(msg.directory ?? msg.location?.directory, payload);
      }
    }
  }

  async function pump() {
    if (pumping) return;
    pumping = true;
    let delay = reconnectMin;
    let again = false;
    connected = new Promise<void>((r) => (markConnected = r));
    while (handlers.size) {
      // This attempt sees every consumer registered so far.
      woken = false;
      try {
        // The stream of the binary in use: the major of the running server, else of the last check, else of the first consumer (a consumer left from before a path change must not keep asking for the old major).
        const mine = new Set(handlers.values());
        const known = up && child ? up.major : lastMajor;
        // Only a major an open consumer needs is asked for: a version 1 consumer on a version 2 binary is refused as before, it never starts a version 2 server.
        const u = await ensure(known && mine.has(known) ? known : (handlers.values().next().value ?? 1));
        if (!handlers.size) break;
        streamAbort = new AbortController();
        const res = await ocFetch(`${u.url}${u.major === 2 ? "/api/event" : "/global/event"}`, { headers: { authorization: u.auth, accept: "text/event-stream" }, signal: streamAbort.signal });
        if (!res.ok || !res.body) throw new Error(`event stream answered ${res.status}`);
        if (again) for (const [h, m] of [...handlers]) if (m === u.major) h.resync();
        again = true;
        delay = reconnectMin;
        markConnected();
        await readStream(res, u.major);
      } catch {
        // Retried below; a start failure shows when the next request needs the server.
      }
      if (!handlers.size) break;
      // Down until the next connect: a prompt waits for it.
      connected = new Promise<void>((r) => (markConnected = r));
      await sleep(delay);
      delay = Math.min(delay * 2, reconnectMax);
    }
    pumping = false;
    markConnected();
  }

  /** Stops the child and its tree; resolves when it is gone. The next `ensure()` starts a new one. */
  const stop = async () => {
    const proc = child;
    streamAbort?.abort();
    stopRequested = true;
    child = undefined;
    up = undefined;
    if (proc?.pid === undefined || proc.exitCode !== null || proc.signalCode !== null) return;
    const gone = new Promise<void>((r) => proc.once("exit", () => r()));
    proc.stdin?.end();
    // The watcher normally ends the server at once; a SIGTERM makes it do the same when stdin did not.
    const timer = setTimeout(() => proc.kill("SIGTERM"), 2000);
    await gone;
    clearTimeout(timer);
  };

  return {
    ensure,
    stop,
    /** The daemon ends: no more event stream, the server stops and stays down. */
    close: () => (handlers.clear(), stop()),
    /** Registers a consumer of the event stream (opened now when it was not); returns its unsubscribe. */
    events(h: OpenCodeEvents, major: 1 | 2 = 1) {
      // The pump may be backing off for a refused major (version 1 consumers on a version 2 binary): a consumer of another major must not wait for that delay,
      // its prompt would be sent with no stream open and lose the first events.
      const fresh = ![...handlers.values()].includes(major);
      handlers.set(h, major);
      if (fresh) wake();
      void pump();
      return () => {
        handlers.delete(h);
        if (!handlers.size) streamAbort?.abort();
      };
    },
    /** Resolves when the event stream is connected (or after a few seconds): a prompt sent before it would lose its first events. */
    streamReady: () => {
      let timer: NodeJS.Timeout;
      return Promise.race([connected, new Promise((r) => (timer = setTimeout(r, streamWait)))]).then(() => clearTimeout(timer));
    },
    /** The path setting changed: stop, and forget crashes (the new binary gets a fresh start). */
    reset: () => ((gen += 1), (fastExits = []), (lastError = undefined), (lastMajor = undefined), (paths = undefined), (pathsFailedAt = undefined), stop()),
    running: () => !!up && !!child,
    /** `cb` runs after each start that came up (the server is usable then). Returns the way to stop listening. */
    /** `cb` runs when a server that was up ended without a stop (crash, killed outside the daemon, found dead by a request). */
    onLost: (cb: () => void) => (lostListeners.add(cb), () => void lostListeners.delete(cb)),
    onUp: (cb: () => void) => (upListeners.add(cb), () => void upListeners.delete(cb)),
    /** Major version of the running server, else of the last successful `check()`; undefined until one of them happened. */
    major: (): 1 | 2 | undefined => (up && child ? up.major : lastMajor),
    /** `OPENCODE_DB` of the server's environment: the database is not the data folder's `opencode.db` then. */
    dbOverride: (): string | undefined => env().OPENCODE_DB || undefined,
    /** Version of the running server (`--version` of the binary it started from); undefined while none runs. */
    version: (): string | undefined => (up && child ? up.version : undefined),
    /** The `@opencode/client` of the running version 2 server (started when it is down), built once per server process. The package is bundled into the published daemon (about +92 KB); it is initialised on first use only, so a Claude-only or OpenCode 1 user pays no runtime cost. */
    async client() {
      const srv = await ensure(2);
      if (clientOf?.up !== srv) {
        const { OpenCode } = await import("@opencode/client");
        clientOf = { up: srv, client: OpenCode.make({ baseUrl: srv.url, headers: { authorization: srv.auth }, fetch: v2Fetch as typeof fetch }) };
      }
      return clientOf.client;
    },
    /**
     * OpenCode's data folder (`binary debug paths`, the `data` line), read once per path setting with the server's environment (a failed read is tried again after 60 s): it holds the snapshot store
     * (opencode-snapshot.ts). Undefined when the binary does not print it; never throws.
     */
    dataDir,
    /** OpenCode's state folder (the `state` line of `binary debug paths`, read like `dataDir`): it holds `model.json`, the recent models OpenCode 1 falls back to. */
    stateDir: () => pathsRead().then((p) => p.state),
    /** `binary --version` only (throws OpenCodeError): makes `major()` known without starting a server. */
    check: async () => (await check()).major,
    /** Binary and version only, never `serve`. */
    async status(): Promise<OpenCodeStatus> {
      const path = o.path() || undefined;
      try {
        const { version, major } = await check();
        if (up && child) return { state: "running", version, major, ...(path && { path }) };
        return lastError ? { state: "failed", version, major, message: lastError, ...(path && { path }) } : { state: "stopped", version, major, ...(path && { path }) };
      } catch (err) {
        if (!(err instanceof OpenCodeError)) throw err;
        return { state: err.code === "opencode_missing" ? "missing" : err.code === "opencode_old" ? "old" : "failed", ...(err.major && { major: err.major }), message: err.message, ...(path && { path }) };
      }
    },
    /** JSON in and out; starts the server when it is down (a crash restarts here); `directory` scopes the request to a project. */
    async request<T>(
      path: string,
      r: {
        method?: string;
        directory?: string;
        body?: unknown;
        timeoutMs?: number;
        signal?: AbortSignal;
        /** Safe to send again when its connection broke before any answer and the server turned out dead (default: GET and HEAD); see below. */
        resend?: boolean;
      } = {},
    ): Promise<T> {
      // The caller's timeout counts from each send (a start or restart of the server is not part of it, as before the merge of GH-685).
      const ms = r.timeoutMs ?? REQUEST_TIMEOUT_MS;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let rejectLate!: (err: Error) => void;
      const late = new Promise<never>((_, reject) => (rejectLate = reject));
      const sending = () => {
        if (r.timeoutMs === 0) return;
        clearTimeout(timer);
        timer = setTimeout(() => rejectLate(Object.assign(new Error(`OpenCode ${r.method ?? "GET"} ${path} did not answer in ${ms} ms`), { name: "TimeoutError" })), ms);
      };
      const work = (async () => {
        // The server died and its exit event has not reached us yet (the pid is gone first, a moment longer on Windows): the connect fails (no pooled connections,
        // ocFetch), or, on Windows, the dead server's listening socket still completes the handshake and then resets the connection before any answer.
        // If the server does not answer a health probe either, drop it and start the next one. The request is sent once more when it cannot have reached the
        // server (a failed connect) or is safe to send again (`resend`): after a reset that came past the connect, OpenCode may have read it before it died.
        // Any other failure is the caller's, and a live server is never restarted.
        // `srv` is the server this request used: only when it is still the current one (`up`) is it dropped; a server another request restarted meanwhile is kept.
        const resend = r.resend ?? ["GET", "HEAD"].includes(r.method ?? "GET");
        let res: Response;
        for (let retry = true; ; retry = false) {
          const srv = await ensure();
          const url = new URL(path, `${srv.url}/`);
          if (r.directory) url.searchParams.set("directory", r.directory);
          sending();
          try {
            res = await ocFetch(url, {
              method: r.method ?? "GET",
              headers: { authorization: srv.auth, ...(r.body !== undefined && { "content-type": "application/json" }) },
              body: r.body === undefined ? undefined : JSON.stringify(r.body),
              // Only the caller's own signal aborts. A timeout never does (below).
              signal: r.signal,
            });
            break;
          } catch (err) {
            const again = neverArrived(err) || (resend && cutBeforeAnswer(err));
            // Nothing reached the server, or it may get the request again: the probe and a restart are not the caller's wait either.
            if (retry && again) clearTimeout(timer);
            if (!retry || !(again || cutBeforeAnswer(err)) || (await alive(srv))) throw err;
            if (up === srv) {
              stopRequested = true;
              killSync();
              child = undefined;
              up = undefined;
              lost();
            }
            if (!again) throw err;
          }
        }
        const text = await res.text();
        if (!res.ok) {
          let body: unknown;
          try {
            body = JSON.parse(text);
          } catch {}
          // The path only, never the request body: a login body holds the key.
          throw new OpenCodeHttpError(`OpenCode ${r.method ?? "GET"} ${path} answered ${res.status}: ${text.slice(0, 300)}`, res.status, body);
        }
        return (text ? JSON.parse(text) : undefined) as T;
      })();
      // `timeoutMs: 0` = wait for as long as it takes (a command answers when its turn ends).
      if (r.timeoutMs === 0) return work;
      // The timeout only stops this caller from waiting: the request keeps running. OpenCode loads a folder's state (MCP servers, providers, agents,
      // commands) on the first request that needs it and caches the result of that load, an interruption included (1.19.5): a request the client
      // cut off during the load would leave the folder broken until its instance is disposed. See `brokenState` (opencode-engine.ts).
      work.catch(() => {});
      late.catch(() => {});
      return Promise.race([work, late]).finally(() => clearTimeout(timer));
    },
  };
}

/** A fetch whose connect failed (any code: ECONNREFUSED, a reset, undici's connect timeout): with a new connection per request (ocFetch) the server read nothing. */
const neverArrived = (err: unknown): boolean => {
  const c = (err as { cause?: { syscall?: string; code?: string } } | undefined)?.cause;
  return c?.syscall === "connect" || c?.code === "UND_ERR_CONNECT_TIMEOUT";
};
/** A connection that broke after the connect and before any answer (ocFetch rejects only until the response head arrives): a reset, a broken pipe, a hang up. */
const cutBeforeAnswer = (err: unknown): boolean => {
  const c = (err as { cause?: { code?: string } } | undefined)?.cause;
  return c?.code === "ECONNRESET" || c?.code === "EPIPE";
};
/** `fetch` for `@opencode/client`: the same node:http transport as every other request to the server (ocFetch), never undici. */
const v2Fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const req = new Request(input, init);
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.text();
  return ocFetch(req.url, { method: req.method, headers: Object.fromEntries(req.headers), body: body || undefined, signal: req.signal });
};
/** The route that answers while the server is healthy (version 2 has no `/global/health`). */
const healthPath = (major: 1 | 2) => (major === 2 ? "/api/info" : "/global/health");
/** Whether the server answers its health check at all. */
const alive = (srv: { url: string; auth: string; major: 1 | 2 }) =>
  ocFetch(`${srv.url}${healthPath(srv.major)}`, { headers: { authorization: srv.auth }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).then(
    () => true,
    () => false,
  );

/** The `data` and `state` lines of `binary debug paths` (`data    /path`); a failed run gives none. */
async function pathsOf(argv: () => string[] | undefined, env: () => NodeJS.ProcessEnv): Promise<{ data?: string; state?: string }> {
  const cmd = argv();
  if (!cmd) return {};
  const run = invocation(cmd[0]!, [...cmd.slice(1), "debug", "paths"]);
  const out = await new Promise<string>((resolve, reject) =>
    execFile(run.file, run.args, { env: env(), timeout: START_TIMEOUT_MS, windowsHide: true, windowsVerbatimArguments: run.verbatim }, (err, stdout) => (err ? reject(err) : resolve(stdout))),
  ).catch(() => "");
  const line = (name: string) => new RegExp(`^${name}\\s+(.+?)\\s*$`, "m").exec(out)?.[1];
  return { data: line("data"), state: line("state") };
}

export type OpenCodeServer = ReturnType<typeof createOpenCodeServer>;
