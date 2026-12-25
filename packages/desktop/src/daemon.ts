// Finds the running daemon of this config dir or starts the bundled one, and stops only the one it started (ADR 0019).
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { readDaemonFile, type DaemonInfo } from "../../daemon/src/ctl/daemon-file.ts";
import { APP_FLAG } from "../../daemon/src/desktop-boot.ts";
import { logPath, logText, mark } from "./log.ts";
import type { Env } from "./shell-env.ts";

const START_WAIT = 30_000;
/** The download and the copy of ~230 MB: the download has its own limits; this only stops a hung first start. */
const DOWNLOAD_WAIT = 20 * 60_000;
/** An attached daemon must be gone this long before the app starts its own. */
const LOST_AFTER = 10_000;
const STOP_WAIT = 10_000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type Found = DaemonInfo & { token: string };
export type BootLine = { kind: "download" | "copy" | "start" | "log" } | { kind: "error"; text: string } | { kind: "pid"; pid: number };
/** What desktop-boot.js prints for the app. */
export function parseLine(line: string): BootLine {
  const rest = /^CLAUDE_UI_DESKTOP (.*?)\s*$/.exec(line)?.[1];
  if (rest === "phase=download") return { kind: "download" };
  if (rest === "phase=copy") return { kind: "copy" };
  if (rest === "phase=start") return { kind: "start" };
  const pid = /^pid=(\d+)$/.exec(rest ?? "")?.[1];
  if (pid) return { kind: "pid", pid: Number(pid) };
  return rest?.startsWith("error=") ? { kind: "error", text: rest.slice(6) } : { kind: "log" };
}

export function pidAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}
const reachable = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ port, host: "127.0.0.1", timeout: 500 });
    const done = (ok: boolean) => (socket.destroy(), resolve(ok));
    socket.once("connect", () => done(true)).once("error", () => done(false)).once("timeout", () => done(false));
  });

/** A live daemon: a valid daemon.json, its pid alive, its port reachable, a token. */
export async function find(dir: string): Promise<Found | undefined> {
  const info = readDaemonFile(dir);
  if (!info || !pidAlive(info.pid) || !(await reachable(info.port))) return undefined;
  try {
    const token = readFileSync(join(dir, "token"), "utf8").trim();
    return token ? { ...info, token } : undefined;
  } catch {
    return undefined;
  }
}

/** The daemon this app started. `pid`: the daemon itself, as desktop-boot.js reported it; `child` is desktop-boot.js, its parent. */
type Owned = { child: ChildProcess; pid?: number };
const ended = (o: Owned) => o.child.exitCode !== null || o.child.signalCode !== null || o.child.pid === undefined;

export type KeeperOptions = {
  dir: string;
  env: Env;
  /** The bundled Node.js and desktop-boot.js. */
  node: string;
  boot: string;
  status: (text: string, error?: boolean) => void;
  connected: (found: Found) => void;
};

/** Keeps a daemon: attaches or starts one, reports it, replaces a lost one (at most 3 restarts of its own in 60 s). */
export class DaemonKeeper {
  #owned: Owned | undefined;
  #stopping: Promise<void> | undefined;
  readonly #o: KeeperOptions;
  constructor(o: KeeperOptions) {
    this.#o = o;
  }

  async run() {
    const { dir, status, connected } = this.#o;
    let restarts: number[] = [];
    while (!this.#stopping) {
      let found: Found | undefined;
      try {
        if (restarts.length > 3) {
          restarts = [];
          throw new Error(`The Claude UI daemon stopped again and again.${hint()}`);
        }
        found = await this.#acquire();
      } catch (e) {
        if (this.#stopping) return;
        mark((e as Error).message);
        status(`${(e as Error).message} Quit Claude UI from the menu, or start it with "claude-ui" in a terminal; this window connects by itself.`, true);
        while (!this.#stopping && !(found = await find(dir))) await sleep(2000);
      }
      if (this.#stopping || !found) return;
      connected(found);
      if (await this.#lost(found)) restarts = [...restarts.filter((t) => Date.now() - t < 60_000), Date.now()];
    }
  }

  /** Resolves when the daemon is gone; true: it was the app's own. */
  async #lost(found: Found): Promise<boolean> {
    let since: number | undefined;
    while (!this.#stopping) {
      await sleep(2000);
      const now = await find(this.#o.dir);
      if (now?.port === found.port) {
        since = undefined;
        continue;
      }
      if (this.#owned) {
        if (!ended(this.#owned)) continue;
        this.#owned = undefined;
        return true;
      }
      since ??= Date.now();
      if (now || Date.now() - since > LOST_AFTER) return mark("the attached daemon is gone"), false;
    }
    return false;
  }

  async #acquire(): Promise<Found> {
    const running = await find(this.#o.dir);
    if (running) return mark(`attached to the running daemon ${running.version} (pid ${running.pid})`), running;
    return (await this.#start(false)) ?? (await this.#start(true)) ?? Promise.reject(new Error(`Claude UI found no free port.${hint()}`));
  }

  /** undefined: the saved port is in use by another program. */
  async #start(anyPort: boolean): Promise<Found | undefined> {
    const { dir, env, node, boot, status } = this.#o;
    if (!existsSync(boot) || !existsSync(node)) throw new Error(`The app is incomplete: install it again (${existsSync(boot) ? node : boot} is missing).`);
    // Quit during the lookup before this.
    if (this.#stopping) throw new Error("Claude UI is quitting");
    status("Starting Claude UI…");
    const child = spawn(node, [boot, APP_FLAG, "--no-open", ...(anyPort ? ["--port", "0"] : [])], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const owned: Owned = (this.#owned = { child });
    mark(`started the daemon (pid ${child.pid}${anyPort ? ", any port" : ""})`);
    let deadline = Date.now() + START_WAIT;
    let error: string | undefined;
    let portTaken = false;
    const read = (stream: NodeJS.ReadableStream) => {
      let rest = "";
      stream.setEncoding("utf8").on("data", (text: string) => {
        logText(text);
        const lines = (rest + text).split("\n");
        rest = lines.pop()!.slice(-10_000);
        for (const text of lines) {
          const line = parseLine(text);
          if (line.kind === "download") (status("Downloading Claude Code (first start only)…"), (deadline = Date.now() + DOWNLOAD_WAIT));
          else if (line.kind === "copy") (status("Preparing the new version…"), (deadline = Date.now() + DOWNLOAD_WAIT));
          else if (line.kind === "start") (status("Starting Claude UI…"), (deadline = Date.now() + START_WAIT));
          else if (line.kind === "pid") owned.pid = line.pid;
          else if (line.kind === "error") error = line.text;
          else if (/EADDRINUSE|already in use/.test(text)) portTaken = true;
        }
      });
    };
    read(child.stdout!);
    read(child.stderr!);
    child.on("error", (e) => (error = e.message));
    const closed = new Promise<void>((r) => child.once("close", () => (mark(`the daemon ended (code ${child.exitCode}, signal ${child.signalCode})`), r())));
    while (!this.#stopping) {
      const found = await find(dir);
      if (found) {
        if (found.pid !== owned.pid) {
          // Another one, for example started by the user in a terminal meanwhile: attach to it and end ours.
          this.#owned = undefined;
          await stop(owned);
        }
        return found;
      }
      if (ended(owned)) {
        this.#owned = undefined;
        // The output may still hold the reason.
        await Promise.race([closed, sleep(1000)]);
        if (portTaken && !anyPort) return mark("the saved port is in use: starting again on a free port"), undefined;
        throw new Error(error ? `${error}.` : `The Claude UI daemon stopped (exit code ${child.exitCode}).${hint()}`);
      }
      if (Date.now() > deadline) {
        this.#owned = undefined;
        await stop(owned);
        throw new Error(error ?? `Claude UI did not start in time.${hint()}`);
      }
      await sleep(200);
    }
    throw new Error("Claude UI is quitting");
  }

  /** Quit and update: ends the daemon this app started, an attached one keeps running. Resolves when its processes are gone. */
  stop() {
    return (this.#stopping ??= this.#owned ? stop(this.#owned) : Promise.resolve());
  }
}

const hint = () => (logPath() ? ` Log: ${logPath()}` : "");

/**
 * SIGTERM to the boot script (it passes it on), a kill after 10 s. Windows has no SIGTERM: closing its stdin makes the boot script
 * close the stdin of the daemon, which closes its CLIs and ends; the boot script ends after it. Either way this waits for the daemon itself: an update must not replace files it still runs from.
 */
async function stop(o: Owned) {
  mark("stopping the daemon");
  const alive = () => !ended(o) || (o.pid !== undefined && pidAlive(o.pid));
  const kill = (signal: NodeJS.Signals) => {
    if (!ended(o)) o.child.kill(signal);
    else if (o.pid !== undefined && pidAlive(o.pid)) process.kill(o.pid, signal);
  };
  try {
    o.child.stdin?.on("error", () => {}).end();
    if (process.platform !== "win32") kill("SIGTERM");
    for (const end = Date.now() + STOP_WAIT; alive() && Date.now() < end; ) await sleep(50);
    if (alive()) {
      mark("the daemon did not end in time: killed");
      if (o.pid !== undefined && pidAlive(o.pid)) process.kill(o.pid, "SIGKILL");
      if (!ended(o)) o.child.kill("SIGKILL");
    }
  } catch (e) {
    mark(`stopping the daemon: ${(e as Error).message}`);
  }
  mark("the daemon is stopped");
}
