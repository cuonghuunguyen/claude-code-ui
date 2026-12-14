// The daemon's side of the CLI holder (docs/spec.md "CLI holder", ADR 0017): starts the holder, spawns Claude CLIs through it, reattaches to the
// CLIs a previous daemon left there, and ends them on quit. Without a working holder a CLI starts as the daemon's own child, as before.
import { spawn as spawnChild, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, statSync, truncateSync } from "node:fs";
import { connect as netConnect, type Socket } from "node:net";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import type { SpawnedProcess, SpawnOptions } from "@anthropic-ai/claude-agent-sdk";
import { EOF_LINE, EXIT_PREFIX, HOLDER_FILE, HOLDER_SCHEMA, holderFile, killLine, rekeyLine, type HeldEntry, type HolderOp, type HolderRecord, type Ready } from "./cli-holder-proto.ts";

/** The tool result of a daemon tool call the CLI sent before the daemon restarted: its result is lost, and it is not run again (no second worker, no second inline run). */
export const LOST_CALL = "claude-ui restarted while this call ran; its result is lost. Check the state and call again if still needed.";
const HOLDER_START_MS = 5000;
/** The holder's log in the config dir (Grace ends, spawn and listen errors); cut to nothing at a holder start once over this size. */
export const HOLDER_LOG_MAX = 1024 * 1024;
/** How long a quit waits for the holder's closeAll answer. */
export const CLOSE_ALL_WAIT_MS = 500;

const pidAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

const readRecord = (file: string): HolderRecord | undefined => {
  try {
    const r = JSON.parse(readFileSync(file, "utf8"));
    return r && typeof r.socket === "string" && typeof r.token === "string" && Number.isInteger(r.pid) ? r : undefined;
  } catch {
    return undefined;
  }
};

/** The command line that starts the holder: dist/cli-holder.js next to the bundle, else the source entry under type stripping. */
export function holderCommand(): string[] {
  const built = fileURLToPath(new URL("./cli-holder.js", import.meta.url));
  if (existsSync(built)) return [built];
  return ["--experimental-strip-types", "--no-warnings", fileURLToPath(new URL("./cli-holder-main.ts", import.meta.url))];
}

type Conn = { sock: Socket; ready: Ready; rest: string };

/**
 * The daemon process is exiting (an update restart, a crash path): the SDK's own process 'exit' hook then ends every process it spawned, with
 * kill() on POSIX and stdin.end() on Windows. Neither may reach the holder: the CLIs stay for the next daemon. Prepended, so it runs before the SDK's hook.
 */
let exiting = false;
let exitHooked = false;
const hookExit = () => {
  if (exitHooked) return;
  exitHooked = true;
  process.prependListener("exit", () => (exiting = true));
};

/** Opens a connection to the holder of `rec` with `op`; resolves with its answer line and what came after it. */
function open(rec: HolderRecord, op: HolderOp, connect: (p: string) => Socket): Promise<Conn> {
  return new Promise((resolve, reject) => {
    const sock = connect(rec.socket);
    let buf = "";
    const fail = (e: Error) => (sock.destroy(), reject(e));
    const onData = (d: Buffer) => {
      buf += d.toString("utf8");
      const i = buf.indexOf("\n");
      if (i < 0) return;
      sock.off("data", onData);
      sock.off("error", fail);
      sock.off("close", closed);
      sock.pause();
      try {
        resolve({ sock, ready: JSON.parse(buf.slice(0, i)), rest: buf.slice(i + 1) });
      } catch (e) {
        fail(e as Error);
      }
    };
    const closed = () => reject(new Error("holder closed the connection"));
    sock.on("data", onData);
    sock.once("error", fail);
    sock.once("close", closed);
    sock.once("connect", () => sock.write(`${JSON.stringify({ hello: { schema: HOLDER_SCHEMA, token: rec.token }, ...op })}\n`));
  });
}

export type HolderClientOpts = {
  dir: string;
  build: string;
  /** Daemon Idle close (minutes, 0 = never): an unattached CLI's Grace. */
  idleCloseMinutes: number;
  log?: (line: string) => void;
  /** Tests: the holder's command line (default holderCommand()) and its extra env. */
  command?: string[];
  env?: NodeJS.ProcessEnv;
  connect?: (path: string) => Socket;
};

export type HolderClient = ReturnType<typeof createHolderClient>;

export function createHolderClient(o: HolderClientOpts) {
  hookExit();
  const log = o.log ?? console.error;
  const connect = o.connect ?? ((p: string) => netConnect(p));
  let starting: Promise<HolderRecord> | undefined;
  /** CLIs the previous daemon left, from the boot `list`, by session id; taken by the session's restore. */
  const left = new Map<string, HeldEntry & { rec: HolderRecord }>();
  let warned = false;
  /** The CLIs this daemon drives through a holder, by session id: a quit ends these, never another daemon's. */
  const procs = new Map<string, HeldProcess>();

  const reachable = async (rec: HolderRecord) => {
    if (!pidAlive(rec.pid)) return false;
    try {
      const c = await open(rec, { op: "list" }, connect);
      c.sock.destroy();
      return !!c.ready.list;
    } catch {
      return false;
    }
  };

  /** The holder of this build and schema: the running one, else a new one (detached, outlives this daemon). */
  const holder = (): Promise<HolderRecord> =>
    (starting ??= (async () => {
      const file = holderFile(o.dir, o.build, HOLDER_SCHEMA[1]);
      const cur = readRecord(file);
      if (cur && (await reachable(cur))) return cur;
      const token = randomBytes(32).toString("base64url");
      const logFile = join(o.dir, "holder.log");
      let fd: number | "ignore" = "ignore";
      try {
        if ((statSync(logFile, { throwIfNoEntry: false })?.size ?? 0) > HOLDER_LOG_MAX) truncateSync(logFile);
        fd = openSync(logFile, "a", 0o600);
      } catch {}
      const child = spawnChild(process.execPath, [...(o.command ?? holderCommand()), o.dir, o.build], { detached: true, stdio: ["ignore", "ignore", fd], windowsHide: true, env: { ...process.env, ...o.env, CLAUDE_UI_HOLDER_TOKEN: token } });
      if (typeof fd === "number") closeSync(fd);
      child.on("error", () => {});
      child.unref();
      const t0 = Date.now();
      while (Date.now() - t0 < HOLDER_START_MS) {
        await new Promise((r) => setTimeout(r, 50));
        const rec = readRecord(file);
        if (rec?.token === token && (await reachable(rec))) return rec;
        // Another daemon's holder won the socket (it wrote its own record): use it.
        if (rec && rec.token !== token && (await reachable(rec))) return rec;
      }
      throw new Error(`the CLI holder did not start within ${HOLDER_START_MS} ms`);
    })()).catch((e) => {
      starting = undefined;
      throw e;
    }).then((rec) => {
      // A holder exits when it holds nothing: the next spawn checks again.
      starting = undefined;
      return rec;
    });

  /** Every holder record in the config dir (any schema). */
  const records = () => {
    let names: string[] = [];
    try {
      names = readdirSync(o.dir);
    } catch {}
    return names.flatMap((n) => (HOLDER_FILE.test(n) ? [readRecord(join(o.dir, n))].filter((r): r is HolderRecord => !!r && pidAlive(r.pid)) : []));
  };

  /** Boot: the CLIs the holders here keep. A holder whose schema this daemon cannot drive gets closeAll (its turns end; the transcripts resume them). */
  const list = async (): Promise<HeldEntry[]> => {
    const out: HeldEntry[] = [];
    for (const rec of records()) {
      try {
        const c = await open(rec, { op: "list" }, connect);
        c.sock.destroy();
        if (!c.ready.list) {
          log(`CLI holder ${rec.pid} speaks schema ${JSON.stringify(c.ready.ready?.schema)}: its CLIs are ended`);
          await closeOne(rec);
          continue;
        }
        // A CLI another live daemon drives (attached) is that daemon's: never taken over.
        for (const e of c.ready.list.filter((x) => !x.attached)) {
          left.set(e.key, { ...e, rec });
          out.push(e);
        }
      } catch (e) {
        log(`CLI holder ${rec.pid}: list failed: ${(e as Error).message}`);
      }
    }
    return out;
  };
  const listed = list();

  const closeOne = (rec: HolderRecord) =>
    Promise.race([open(rec, { op: "closeAll" }, connect).then((c) => void c.sock.destroy(), () => {}), new Promise<void>((r) => setTimeout(r, CLOSE_ALL_WAIT_MS).unref())]);

  return {
    /** Resolves once the boot list is read: a restore waits for it, so a session the holder keeps is reattached, never started twice. */
    ready: listed.then(() => {}, () => {}),
    /** The CLIs the boot list found. */
    left: async () => (await listed.catch(() => [])),
    /** The held CLI of session `id` (once): its restore reattaches to it. */
    take(id: string): HeldEntry | undefined {
      const e = left.get(id);
      left.delete(id);
      return e;
    },
    /** The CLI of session `key` runs in the holder and its connection is up: it outlives this daemon (an update restart does not end it). */
    isHeld: (key: string) => procs.get(key)?.held ?? false,
    /** `spawnClaudeCodeProcess` of a session's query. `attach`: the CLI the holder keeps for `key` (a reattach); else a new CLI. */
    spawner(key: string, attach?: HeldEntry & { rec?: HolderRecord }, attached?: (state: HeldEntry["state"]) => void) {
      return (s: SpawnOptions): SpawnedProcess => {
        const rec = attach && "rec" in attach ? attach.rec : undefined;
        const op: HolderOp = attach ? { op: "attach", key } : { op: "spawn", key, command: s.command, args: s.args, cwd: s.cwd, env: s.env, idleCloseMinutes: o.idleCloseMinutes };
        const p = new HeldProcess(!!attach, attached);
        procs.set(key, p);
        p.once("exit", () => {
          for (const [k, v] of procs) if (v === p) procs.delete(k);
        });
        (rec ? Promise.resolve(rec) : holder())
          .then((r) => open(r, op, connect))
          .then(
            (c) => {
              if (c.ready.ok) return p.bind(c);
              c.sock.destroy();
              // Another daemon drives the CLI of this session: no second CLI on its transcript.
              if (attach || c.ready.error === "held") {
                if (c.ready.error === "held") log(`session ${key}: another daemon runs its CLI`);
                return p.gone();
              }
              throw new Error(c.ready.error ?? "the CLI holder speaks another schema");
            },
            (e: Error) => {
              if (attach) return p.gone();
              throw e;
            },
          )
          .catch((e: Error) => {
            if (!warned) (warned = true), log(`CLI holder unavailable (${e.message}): Claude CLIs run as children of the daemon and end with it`);
            p.local(s);
          });
        return p;
      };
    },
    /** A /clear handed the CLI of `from` to the session `to`: the holder keys it by `to` (a later spawn of `from` starts its own CLI). */
    rekey(from: string, to: string) {
      const p = procs.get(from);
      if (!p) return;
      procs.delete(from);
      procs.set(to, p);
      p.rekey(to);
    },
    /** Quit: the holder ends this daemon's CLIs (stdin EOF); another daemon's stay. Waits for the writes, at most CLOSE_ALL_WAIT_MS. */
    closeOwn: () => {
      // The CLIs the boot list found that no restore took yet are this daemon's too: an attach with the eof line ends them.
      const untaken = [...left].map(([key, e]) =>
        open(e.rec, { op: "attach", key }, connect).then(
          (c) =>
            new Promise<void>((r) => {
              if (!c.ready.ok) return void (c.sock.destroy(), r());
              // A destroy with the replay lines still unread resets the connection, and the holder drops the eof line with it (the CLI
              // stays): read and discard them, half-close after the line, and let the holder close its side.
              c.sock.on("error", () => {}).resume();
              c.sock.end(`${EOF_LINE}\n`, () => r());
            }),
          () => {},
        ),
      );
      left.clear();
      return Promise.race([Promise.all([...[...procs.values()].map((p) => p.eof()), ...untaken]).then(() => {}), new Promise<void>((r) => setTimeout(r, CLOSE_ALL_WAIT_MS).unref())]);
    },
    /** Every holder here ends all its CLIs (a holder whose schema cannot be driven). */
    closeAll: () => Promise.all(records().map(closeOne)).then(() => {}),
    /** Builds a live holder runs (an update keeps its install). */
    liveBuilds: () => records().map((r) => r.build),
  };
}

/** A CLI the holder runs (or, without a holder, a child of the daemon), as the SDK's SpawnedProcess. */
class HeldProcess extends EventEmitter implements SpawnedProcess {
  readonly stdout = new PassThrough();
  readonly stdin: Writable;
  killed = false;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  private sock?: Socket;
  private child?: ChildProcess;
  private pending: Buffer[] = [];
  private ended = false;
  /** Quit before the connection was there: resolved once bind() wrote the eof line (or the CLI turned out gone or local). */
  private settled?: () => void;
  private eofWait?: Promise<void>;
  private done = false;

  constructor(
    private readonly attach: boolean,
    private readonly attached?: (state: "running" | "waiting" | "idle") => void,
  ) {
    super();
    this.stdin = new Writable({
      write: (chunk: Buffer, _enc, cb) => {
        if (this.sock) return void this.sock.write(chunk, () => cb());
        if (this.child) return void this.child.stdin!.write(chunk, () => cb());
        this.pending.push(Buffer.from(chunk));
        cb();
      },
      final: (cb) => {
        // The SDK's exit hook (Windows) ends stdin while the daemon exits: a detach, not a close.
        if (exiting && !this.child) return cb();
        this.ended = true;
        if (this.sock) this.sock.write(`${EOF_LINE}\n`);
        this.child?.stdin?.end();
        cb();
      },
    });
  }

  /** Connected to the holder (not a daemon child, not ended): the CLI survives a daemon exit. */
  get held() {
    return !!this.sock && !this.sock.destroyed && !this.child && !this.done;
  }

  /** Connected: replay lines (a reattach answers the daemon tool calls in them), then the CLI's stdout. */
  bind(c: Conn) {
    const sock = (this.sock = c.sock);
    let replay = c.ready.replay ?? 0;
    for (const b of this.pending.splice(0)) sock.write(b);
    if (this.ended) sock.write(`${EOF_LINE}\n`, () => this.settled?.());
    if (this.killed && this.ended) sock.write(`${killLine("SIGTERM")}\n`);
    let buf = c.rest;
    let exit: { code: number | null; signal: NodeJS.Signals | null } | undefined;
    const lines = () => {
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line.startsWith(EXIT_PREFIX)) {
          try {
            exit = JSON.parse(line);
          } catch {}
          continue;
        }
        if (replay > 0) {
          replay--;
          const lost = this.attach && lostCall(line);
          if (lost) {
            sock.write(`${lost}\n`);
            continue;
          }
        }
        this.stdout.write(`${line}\n`);
      }
    };
    lines();
    // After the replay lines that came with the answer: the session learns the CLI's state now (a turn may have ended before the attach).
    if (this.attach && c.ready.state) this.attached?.(c.ready.state);
    sock.on("data", (d: Buffer) => ((buf += d.toString("utf8")), lines()));
    sock.on("error", () => {});
    // No exit line: the holder died; the CLI went with its pipes.
    sock.on("close", () => this.exited(exit?.code ?? (exit ? null : 1), exit?.signal ?? null));
    sock.resume();
  }

  /** A /clear moved the CLI to session `key`. */
  rekey(key: string) {
    if (this.sock && !this.sock.destroyed) this.sock.write(`${rekeyLine(key)}\n`);
  }

  /** Quit: the holder ends the CLI (stdin EOF); resolves once the line is written. */
  eof(): Promise<void> {
    // Not bound yet: bind() sends the eof line once connected.
    this.ended = true;
    if (this.child) return Promise.resolve(void this.child.stdin?.end());
    const sock = this.sock;
    // Still connecting (a prompt just started a CLI): wait for bind() to send the line; closeOwn caps the wait.
    if (!sock) return this.done ? Promise.resolve() : (this.eofWait ??= new Promise((r) => (this.settled = r)));
    if (sock.destroyed) return Promise.resolve();
    return new Promise((r) => sock.write(`${EOF_LINE}\n`, () => r()));
  }

  /** The CLI to reattach to ended before the attach: the query ends at once (the transcript has the turn). */
  gone() {
    this.exited(1, null);
  }

  /** No holder: the CLI runs as the daemon's own child, as before the holder. */
  local(s: SpawnOptions) {
    const child = (this.child = spawnChild(s.command, s.args, { cwd: s.cwd, env: s.env as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "ignore"], windowsHide: true }));
    child.stdout!.pipe(this.stdout, { end: false });
    child.stdin!.on("error", () => {});
    for (const b of this.pending.splice(0)) child.stdin!.write(b);
    if (this.ended) child.stdin!.end();
    this.settled?.();
    if (this.killed) child.kill("SIGTERM");
    child.on("error", (e) => this.emit("error", e));
    child.on("exit", (code, signal) => this.exited(code, signal));
  }

  /**
   * The SDK kills after its stdin close (query close, abort), and also from its own process 'exit' hook on every process it spawned. A kill
   * without a stdin close first is that hook: the daemon exits (an update restart, exit 75) and the CLI must stay in the holder for the next one.
   */
  kill(signal: NodeJS.Signals) {
    if ((exiting || !this.ended) && !this.child) return false;
    this.killed = true;
    if (this.sock && !this.sock.destroyed) this.sock.write(`${killLine(signal)}\n`);
    this.child?.kill(signal);
    return true;
  }

  private exited(code: number | null, signal: NodeJS.Signals | null) {
    if (this.done) return;
    this.done = true;
    this.settled?.();
    this.exitCode = code ?? (signal ? null : 0);
    this.signalCode = signal;
    this.stdout.end();
    this.sock?.destroy();
    setImmediate(() => this.emit("exit", this.exitCode, signal));
  }
}

/** The control_response that answers a replayed daemon tool call (`mcp_message` `tools/call`) with LOST_CALL; undefined for any other line. */
export function lostCall(line: string): string | undefined {
  if (!line.includes('"mcp_message"')) return undefined;
  let m: { type?: unknown; request_id?: unknown; request?: { subtype?: unknown; message?: { method?: unknown; id?: unknown } } };
  try {
    m = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (m.type !== "control_request" || m.request?.subtype !== "mcp_message" || m.request.message?.method !== "tools/call") return undefined;
  const result = { content: [{ type: "text", text: LOST_CALL }], isError: true };
  return JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { mcp_response: { jsonrpc: "2.0", id: m.request.message.id, result } } } });
}

