// The CLI holder (docs/spec.md "CLI holder", ADR 0017): a detached process that owns the stdio of the daemon's Claude CLIs, so a CLI and its turn
// outlive a daemon crash, kill or update restart; the next daemon reattaches to it. One per config dir and schema. Dependency-free, erasable
// TypeScript only: a source checkout runs it with Node's type stripping, a release as dist/cli-holder.js.
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer, type Server, type Socket } from "node:net";
import { dirname } from "node:path";
import { TurnWindow } from "./cli-holder-window.ts";
import { EOF_LINE, REKEY_PREFIX, exitLine, HOLDER_SCHEMA, holderFile, holderSocket, schemaOverlap, type HeldEntry, type Hello, type Ready, type Schema } from "./cli-holder-proto.ts";

/** A CLI the holder ended (Grace, eof, closeAll) that has not exited this long after its stdin closed gets SIGTERM. */
export const TERM_AFTER_MS = 5000;
/** Longest first line of a connection (the spawn op carries the CLI's env). */
const MAX_HELLO = 4 * 1024 * 1024;

type Held = { key: string; child: ChildProcess; window: TurnWindow; conn?: Socket; idleCloseMinutes: number; ending?: NodeJS.Timeout };

export type HolderOpts = {
  dir: string;
  token: string;
  build: string;
  schema?: Schema;
  socket?: string;
  /** Grace check interval. */
  tickMs?: number;
  /** How long the holder waits with no CLI and no connection before it exits. */
  lingerMs?: number;
  log?: (line: string) => void;
  exit?: (code: number) => void;
};

export function runHolder(o: HolderOpts) {
  const schema = o.schema ?? HOLDER_SCHEMA;
  const socket = o.socket ?? holderSocket(o.dir, o.build, schema[1]);
  const file = holderFile(o.dir, o.build, schema[1]);
  const log = o.log ?? ((l: string) => process.stderr.write(`${l}\n`));
  const held = new Map<string, Held>();
  const conns = new Set<Socket>();
  const ready: Ready["ready"] = { schema, build: o.build, pid: process.pid };
  let lingering: NodeJS.Timeout | undefined;
  let closed = false;
  /** This holder listens on the socket (it won the claim): only then are the socket and the record its own to remove. */
  let owner = false;

  const finish = (code: number) => {
    if (closed) return;
    closed = true;
    server.close();
    clearInterval(tick);
    if (owner) {
      // The record goes only while it is still this holder's (a newer holder of the same build may have written its own).
      if (readToken(file) === o.token) rmSync(file, { force: true });
      if (process.platform !== "win32") rmSync(socket, { force: true });
    }
    (o.exit ?? process.exit)(code);
  };
  const linger = () => {
    clearTimeout(lingering);
    if (held.size || conns.size) return;
    lingering = setTimeout(() => !held.size && !conns.size && finish(0), o.lingerMs ?? 10_000);
  };

  /** Ends a CLI: stdin EOF, SIGTERM if it is still there after TERM_AFTER_MS. */
  const end = (h: Held) => {
    if (h.ending) return;
    h.child.stdin?.end();
    h.ending = setTimeout(() => h.child.kill("SIGTERM"), TERM_AFTER_MS);
    h.ending.unref?.();
  };

  const entry = (h: Held): HeldEntry => {
    const i = h.window.info();
    return { key: h.key, pid: h.child.pid ?? 0, build: o.build, state: i.state, background: i.background, attached: !!h.conn, windowStart: i.windowStart, uuids: i.uuids, truncated: i.truncated };
  };

  /** Makes `conn` the one daemon connection of `h`: the window is replayed, then the CLI's stdout flows. The previous connection is cut (newest attach wins). */
  const bind = (h: Held, conn: Socket, extra: Partial<Ready> = {}) => {
    if (h.conn && h.conn !== conn) h.conn.destroy();
    h.conn = conn;
    h.window.attached();
    const lines = h.window.replay();
    conn.write(`${JSON.stringify({ ready, ok: true, pid: h.child.pid, replay: lines.length, state: h.window.info().state, ...extra })}\n`);
    for (const l of lines) conn.write(`${l}\n`);
    let buf = "";
    let eof = false;
    conn.on("data", (d: Buffer) => {
      buf += d.toString("utf8");
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (h.conn !== conn) return;
        if (line === EOF_LINE) {
          eof = true;
          end(h);
          continue;
        }
        if (line.startsWith(REKEY_PREFIX)) {
          // A /clear handed the CLI to a new session id: the CLI is held under that id from now on.
          try {
            const to = JSON.parse(line).key;
            if (typeof to === "string" && to && !held.has(to) && held.get(h.key) === h) (held.delete(h.key), (h.key = to), held.set(to, h));
          } catch {}
          continue;
        }
        if (line.startsWith('{"type":"holder_kill"')) {
          let sig: NodeJS.Signals = "SIGTERM";
          try {
            sig = JSON.parse(line).signal ?? sig;
          } catch {}
          h.child.kill(sig);
          continue;
        }
        h.window.in(line);
        if (!h.ending) h.child.stdin?.write(`${line}\n`);
      }
    });
    // Closed without the eof line: the daemon crashed, was killed or restarts. The CLI keeps running.
    const gone = () => {
      if (h.conn !== conn) return;
      h.conn = undefined;
      if (!eof) h.window.detached();
    };
    conn.on("close", gone);
    conn.on("error", () => {});
  };

  const startCli = (op: Extract<Hello, { op: "spawn" }>, conn: Socket) => {
    let child: ChildProcess;
    try {
      child = spawn(op.command, op.args, { cwd: op.cwd, env: op.env as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    } catch (e) {
      conn.end(`${JSON.stringify({ ready, error: (e as Error).message })}\n`);
      return;
    }
    const h: Held = { key: op.key, child, window: new TurnWindow(), idleCloseMinutes: op.idleCloseMinutes };
    held.set(op.key, h);
    let buf = "";
    child.stdout!.on("data", (d: Buffer) => {
      buf += d.toString("utf8");
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line) continue;
        h.window.out(line);
        h.conn?.write(`${line}\n`);
      }
    });
    child.stdin!.on("error", () => {});
    let reported = false;
    const exited = (code: number | null, signal: string | null) => {
      if (reported) return;
      reported = true;
      clearTimeout(h.ending);
      if (held.get(h.key) === h) held.delete(h.key);
      h.conn?.end(`${exitLine(code, signal)}\n`);
      h.conn = undefined;
      linger();
    };
    child.on("error", (e) => (log(`cli ${op.key}: ${e.message}`), exited(null, null)));
    child.on("exit", exited);
    bind(h, conn);
  };

  const serve = (conn: Socket) => {
    conns.add(conn);
    clearTimeout(lingering);
    conn.on("close", () => (conns.delete(conn), linger()));
    conn.on("error", () => {});
    let head = "";
    const onData = (d: Buffer) => {
      head += d.toString("utf8");
      const i = head.indexOf("\n");
      if (i < 0) return head.length > MAX_HELLO ? conn.destroy() : undefined;
      conn.off("data", onData);
      const rest = head.slice(i + 1);
      let m: Hello;
      try {
        m = JSON.parse(head.slice(0, i));
      } catch {
        return conn.destroy();
      }
      if (m?.hello?.token !== o.token) return conn.destroy();
      if (m.op === "closeAll") {
        for (const h of held.values()) end(h);
        return void conn.end(`${JSON.stringify({ ready, ok: true })}\n`);
      }
      if (!Array.isArray(m.hello.schema) || !schemaOverlap(m.hello.schema, schema)) return void conn.end(`${JSON.stringify({ ready })}\n`);
      if (m.op === "list") return void conn.end(`${JSON.stringify({ ready, list: [...held.values()].filter((h) => !h.ending).map(entry) })}\n`);
      if (m.op !== "spawn" && m.op !== "attach") return void conn.end(`${JSON.stringify({ ready, error: "unknown op" })}\n`);
      const h = held.get(m.key);
      // A spawn never takes a CLI another daemon connection drives (a second daemon on this config dir); only an attach (a restarted daemon) does.
      if (h && !h.ending && m.op === "spawn" && h.conn && !h.conn.destroyed) return void conn.end(`${JSON.stringify({ ready, error: "held" })}\n`);
      // A CLI already runs for this session: the daemon attaches to it, never a second writer on one transcript.
      if (h && !h.ending) bind(h, conn);
      else if (m.op === "attach") return void conn.end(`${JSON.stringify({ ready, gone: true })}\n`);
      else startCli(m, conn);
      if (rest) conn.emit("data", Buffer.from(rest));
    };
    conn.on("data", onData);
  };

  const tick = setInterval(() => {
    const now = Date.now();
    for (const h of held.values())
      if (!h.ending && h.window.graceDue(now, h.idleCloseMinutes)) {
        log(`cli ${h.key}: no daemon for ${h.idleCloseMinutes} min and no turn, ended`);
        end(h);
      }
  }, o.tickMs ?? 30_000);
  tick.unref?.();

  const server: Server = createServer(serve);
  const listening = () => {
    owner = true;
    const record = { pid: process.pid, build: o.build, socket, token: o.token, schema };
    writeFileSync(file, JSON.stringify(record), { mode: 0o600 });
    chmodSync(file, 0o600);
    linger();
  };
  claim(server, socket, listening, () => finish(0), (e) => (log(`holder: ${e.message}`), finish(1)));
  return { server, held, close: () => finish(0) };
}

const readToken = (file: string) => {
  try {
    return JSON.parse(readFileSync(file, "utf8")).token as unknown;
  } catch {
    return undefined;
  }
};

/** Listens on `path`. A live holder there: `onLive` (this one is not needed). A stale socket file (a dead holder's) is replaced. */
function claim(server: Server, path: string, onListening: () => void, onLive: () => void, onError: (e: Error) => void) {
  if (process.platform !== "win32") {
    try {
      const dir = dirname(path);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const st = lstatSync(dir);
      if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${dir} is not a folder`);
      if (process.getuid && st.uid !== process.getuid()) throw new Error(`${dir} is owned by another user`);
      chmodSync(dir, 0o700);
    } catch (e) {
      return onError(e as Error);
    }
  }
  server.once("listening", onListening);
  server.on("error", (e: NodeJS.ErrnoException) => {
    if (e.code !== "EADDRINUSE") return onError(e);
    const probe = connect(path);
    probe.once("connect", () => (probe.destroy(), onLive()));
    probe.once("error", () => {
      probe.destroy();
      if (process.platform !== "win32") rmSync(path, { force: true });
      listen(server, path);
    });
  });
  listen(server, path);
}

/** Listens with umask 0177 (socket mode 0600), restored once listening. */
function listen(server: Server, path: string) {
  const prev = process.platform === "win32" ? undefined : process.umask(0o177);
  const restore = () => prev !== undefined && process.umask(prev);
  server.once("listening", restore);
  server.once("error", restore);
  server.listen(path);
}

/** Entry: `node cli-holder.js <configDir> <build>`, token in CLAUDE_UI_HOLDER_TOKEN (not on the command line, which other users can read). */
export function holderMain(argv: string[], env: NodeJS.ProcessEnv) {
  const [dir, build] = argv;
  const token = env.CLAUDE_UI_HOLDER_TOKEN;
  if (!dir || !build || !token) {
    process.stderr.write("usage: cli-holder <configDir> <build> (token in CLAUDE_UI_HOLDER_TOKEN)\n");
    process.exit(2);
  }
  // Grace tick override for tests only.
  const tickMs = Number(env.CLAUDE_UI_HOLDER_TICK_MS) || undefined;
  const lingerMs = env.CLAUDE_UI_HOLDER_LINGER_MS ? Number(env.CLAUDE_UI_HOLDER_LINGER_MS) : undefined;
  return runHolder({ dir, build, token, tickMs, lingerMs });
}
