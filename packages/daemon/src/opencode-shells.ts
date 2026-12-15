// Run in background for the Bash calls of the model on OpenCode 1 (GH-1242). OpenCode 1 runs a model command in the foreground and has no way to move it, so the daemon
// puts a relay between OpenCode and the command: an OpenCode plugin (`shell.env` hook, injected with OPENCODE_CONFIG_CONTENT) gives the shell a `BASH_ENV` / `ZDOTDIR`
// startup file that replaces `<shell> -c "<command>"` by `node relay.mjs <shell> "<command>"`. The relay runs the command in its own process group, writes its output
// to a file and relays it to OpenCode while the call is in the foreground. SIGUSR1 to the relay ends OpenCode's call with a placeholder result and leaves the command
// running; the daemon then reads the output file, the exit file and the process group (Shells list, Kill, the end notice). The command, its permission pattern and the
// card's input are never changed. Only bash and zsh run the startup file; other shells, and Windows, never register (no button, the command runs as before).
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The most of a moved shell's output the Shells list gets (same as OpenCode 2's). */
const SHELL_TAIL = 30_000;
/** The output tail an end notice carries. */
const NOTICE_TAIL = 4000;
/** How often moved shells are checked for an end the file watch missed. */
const POLL_MS = 2000;
/** The wait between SIGTERM and SIGKILL of a process group. */
const KILL_AFTER_MS = 2000;

const PLUGIN = (dir: string, node: string) => `// claude-ui: Run in background for OpenCode Bash calls (shell.env hook). Generated; do not edit.
import { existsSync } from "node:fs";
const dir = ${JSON.stringify(dir)};
const node = ${JSON.stringify(node)};
const set = (name, value) => ({ [name]: value ?? "", [name + "_SET"]: value === undefined ? "0" : "1" });
export const ClaudeUiShells = async () => ({
  "shell.env": async (input, output) => {
    if (!input.callID || !existsSync(node)) return;
    Object.assign(output.env, {
      CCUI_BG_CALL: input.callID,
      CCUI_BG_DIR: dir,
      CCUI_BG_NODE: node,
      CCUI_BG_RELAY: dir + "/relay.mjs",
      ...set("CCUI_BG_BASH_ENV", process.env.BASH_ENV),
      ...set("CCUI_BG_ZDOTDIR", process.env.ZDOTDIR),
      BASH_ENV: dir + "/wrap.bash",
      ZDOTDIR: dir + "/zdot",
    });
  },
});
`;

/** Sourced by `bash -c` through BASH_ENV: a command of the model is run by the relay (`$BASH_EXECUTION_STRING` is the command). */
const WRAP_BASH = `if [ -n "\${CCUI_BG_CALL-}" ] && [ -n "\${BASH_EXECUTION_STRING+x}" ]; then exec "$CCUI_BG_NODE" "$CCUI_BG_RELAY" "$BASH" "$BASH_EXECUTION_STRING"; fi
if [ "\${CCUI_BG_BASH_ENV_SET-}" = 1 ] && [ -r "\${CCUI_BG_BASH_ENV-}" ]; then . "$CCUI_BG_BASH_ENV"; fi
`;

/** Sourced by `zsh -c` through ZDOTDIR (its .zshenv): the same for zsh (`$ZSH_EXECUTION_STRING`, `$0` the shell). */
const ZSHENV = `if [[ -n \${CCUI_BG_CALL-} && -n \${ZSH_EXECUTION_STRING+x} ]]; then exec "$CCUI_BG_NODE" "$CCUI_BG_RELAY" "$0" "$ZSH_EXECUTION_STRING"; fi
if [[ \${CCUI_BG_ZDOTDIR_SET-} == 1 ]]; then export ZDOTDIR="$CCUI_BG_ZDOTDIR"; else unset ZDOTDIR; fi
[[ -r "\${ZDOTDIR:-$HOME}/.zshenv" ]] && source "\${ZDOTDIR:-$HOME}/.zshenv"
`;

/** argv: shell, command. Runs `shell -c command` in its own process group, output to <dir>/<call>.out, relayed to stdout until SIGUSR1 moves it. */
const RELAY = `import { spawn } from "node:child_process";
import { closeSync, openSync, readSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [shell, command] = process.argv.slice(2);
const env = { ...process.env };
const call = env.CCUI_BG_CALL;
const dir = env.CCUI_BG_DIR;
const back = (name) => (env["CCUI_BG_" + name + "_SET"] === "1" ? (env[name] = env["CCUI_BG_" + name]) : delete env[name]);
back("BASH_ENV");
back("ZDOTDIR");
for (const k of Object.keys(env)) if (k.startsWith("CCUI_BG_")) delete env[k];
const out = join(dir, call + ".out");
const exitFile = join(dir, call + ".exit");
const fd = openSync(out, "a");
const child = spawn("/bin/sh", ["-c", '"$0" -c "$1"; c=$?; echo $c > "$2"; exit $c', shell, command, exitFile], { env, detached: true, stdio: ["ignore", fd, fd] });
closeSync(fd);
process.stdout.on("error", () => {});
const reg = join(dir, call + ".json");
writeFileSync(reg + ".tmp", JSON.stringify({ relay: process.pid, pgid: child.pid, out, shell, command, startedAt: Date.now() }));
renameSync(reg + ".tmp", reg);
const rfd = openSync(out, "r");
let pos = 0;
const buf = Buffer.alloc(65536);
const pump = () => {
  for (;;) {
    const n = readSync(rfd, buf, 0, buf.length, pos);
    if (n <= 0) break;
    pos += n;
    process.stdout.write(Buffer.from(buf.subarray(0, n)));
  }
};
const timer = setInterval(pump, 100);
let moved = false;
process.on("SIGUSR1", () => {
  moved = true;
  clearInterval(timer);
  pump();
  writeFileSync(join(dir, call + ".bg"), "");
  process.stdout.write("\\nCommand running in background with ID: " + call + ". Output is being written to: " + out + "\\n", () => {
    child.unref();
    process.exit(0);
  });
});
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) {
  process.on(sig, () => {
    try { process.kill(-child.pid, sig); } catch {}
    setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }, ${KILL_AFTER_MS}).unref();
  });
}
child.on("exit", (code, signal) => {
  if (moved) return;
  clearInterval(timer);
  pump();
  closeSync(rfd);
  for (const f of [".json", ".out", ".exit"]) rmSync(join(dir, call + f), { force: true });
  process.exit(code ?? 128 + (signal === "SIGKILL" ? 9 : 15));
});
`;

export type ShellEvent = { kind: "ready" } | { kind: "ended"; exit?: number; stopped?: true };

type Registration = { relay: number; pgid: number; out: string; shell: string; command: string; startedAt: number };

export type OpenCodeShells = {
  /** The environment OpenCode 1's server is started with: the plugin added to the user's OPENCODE_CONFIG_CONTENT. Empty on Windows or when that value is not a JSON object. */
  serverEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
  /** `ready`: the relay of a call registered (Run in background is possible); `ended`: a moved shell ended (its exit code, or `stopped` when killed or gone). Returns the unsubscribe. */
  watch(cb: (callId: string, e: ShellEvent) => void): () => void;
  /** Signals the relay of a running foreground call: its OpenCode call ends with the placeholder and the command runs on. False when nothing can be moved. */
  move(callId: string): boolean;
  isMoved(callId: string): boolean;
  /** Kills a moved shell's process group. False when it is not a running moved shell. */
  kill(callId: string): boolean;
  /** The tail of a moved shell's output file. */
  output(callId: string): { output: string; truncated: boolean } | undefined;
  /** What the end notice names: the command and the output file. */
  info(callId: string): { command: string; out: string } | undefined;
  /** Kills the moved shells that run and removes the runtime folder. */
  close(): void;
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

export function createOpenCodeShells(): OpenCodeShells {
  let dir: string | undefined;
  let warned = false;
  const regs = new Map<string, Registration>();
  /** Moved shells by call id (running until their end was reported). */
  const moved = new Map<string, Registration>();
  const done = new Set<string>();
  const seen = new Set<string>();
  const subs = new Set<(callId: string, e: ShellEvent) => void>();
  let watcher: FSWatcher | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;

  const emit = (callId: string, e: ShellEvent) => {
    for (const cb of [...subs]) {
      try {
        cb(callId, e);
      } catch (err) {
        console.error("OpenCode shell event failed:", (err as Error).message);
      }
    }
  };
  const read = (callId: string): Registration | undefined => {
    const hit = regs.get(callId);
    if (hit) return hit;
    if (!dir) return undefined;
    try {
      const r = JSON.parse(readFileSync(join(dir, `${callId}.json`), "utf8")) as Registration;
      regs.set(callId, r);
      return r;
    } catch {
      return undefined;
    }
  };
  /** The end of a moved shell, if it came: the exit file's code, or a process group that is gone without one (killed). */
  const check = (callId: string) => {
    const reg = moved.get(callId);
    if (!reg || !dir || done.has(callId)) return;
    let code: number | undefined;
    try {
      const text = readFileSync(join(dir, `${callId}.exit`), "utf8").trim();
      if (text) code = Number(text);
      else return; // the file is created before the code is written: the next event or poll reads it
    } catch {
      if (alive(-reg.pgid)) return;
    }
    done.add(callId);
    moved.delete(callId);
    emit(callId, code !== undefined && Number.isFinite(code) ? { kind: "ended", exit: code } : { kind: "ended", stopped: true });
  };
  const onFile = (name: string | null) => {
    if (!name || !dir) return;
    if (name.endsWith(".json")) {
      const id = name.slice(0, -5);
      // The relay of a command that ended unmoved removed its files: forget it.
      if (!existsSync(join(dir, name))) {
        if (!moved.has(id) && !done.has(id)) (regs.delete(id), seen.delete(id));
        return;
      }
      if (seen.has(id) || !read(id)) return;
      seen.add(id);
      emit(id, { kind: "ready" });
    } else if (name.endsWith(".exit")) check(name.slice(0, -5));
  };
  const start = () => {
    if (!dir || watcher) return;
    try {
      watcher = watch(dir, (_t, name) => onFile(name));
      watcher.on("error", () => undefined);
    } catch (err) {
      console.error("OpenCode shells: watching the runtime folder failed:", (err as Error).message);
    }
    poll = setInterval(() => [...moved.keys()].forEach(check), POLL_MS);
    poll.unref();
  };
  const stop = () => {
    watcher?.close();
    watcher = undefined;
    if (poll) clearInterval(poll);
    poll = undefined;
  };
  const killGroup = (reg: Registration) => {
    try {
      process.kill(-reg.pgid, "SIGTERM");
    } catch {
      return;
    }
    setTimeout(() => {
      try {
        process.kill(-reg.pgid, "SIGKILL");
      } catch {
        // gone
      }
    }, KILL_AFTER_MS).unref();
  };

  return {
    serverEnv(base) {
      if (process.platform === "win32" || !existsSync(process.execPath)) return {};
      let user: Record<string, unknown> = {};
      if (base.OPENCODE_CONFIG_CONTENT) {
        try {
          const v = JSON.parse(base.OPENCODE_CONFIG_CONTENT);
          if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
          user = v;
        } catch {
          if (!warned) (warned = true), console.error("OpenCode: OPENCODE_CONFIG_CONTENT is not a JSON object; Run in background is off for model Bash calls.");
          return {};
        }
      }
      try {
        if (!dir) {
          dir = mkdtempSync(join(tmpdir(), "claude-ui-oc-shells-"));
          mkdirSync(join(dir, "zdot"));
          writeFileSync(join(dir, "plugin.mjs"), PLUGIN(dir, process.execPath));
          writeFileSync(join(dir, "wrap.bash"), WRAP_BASH);
          writeFileSync(join(dir, "zdot", ".zshenv"), ZSHENV);
          writeFileSync(join(dir, "relay.mjs"), RELAY);
        }
      } catch (err) {
        if (!warned) (warned = true), console.error("OpenCode: Run in background for model Bash calls is off:", (err as Error).message);
        return {};
      }
      const plugins = Array.isArray(user.plugin) ? user.plugin : [];
      return { OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...user, plugin: [...plugins, pathToFileURL(join(dir, "plugin.mjs")).href] }) };
    },
    watch(cb) {
      subs.add(cb);
      start();
      return () => {
        subs.delete(cb);
        if (!subs.size) stop();
      };
    },
    move(callId) {
      const reg = read(callId);
      // A relay that ended removed its registration: its pid may belong to another process by now.
      if (!reg || moved.has(callId) || done.has(callId) || !dir || !existsSync(join(dir, `${callId}.json`)) || existsSync(join(dir, `${callId}.bg`)) || existsSync(join(dir, `${callId}.exit`))) return false;
      try {
        process.kill(reg.relay, "SIGUSR1");
      } catch {
        return false;
      }
      moved.set(callId, reg);
      // The command may end right away: the file watch covers an end after this point, one before it is read now.
      setImmediate(() => check(callId));
      return true;
    },
    isMoved: (callId) => moved.has(callId),
    kill(callId) {
      const reg = moved.get(callId);
      if (!reg || done.has(callId)) return false;
      killGroup(reg);
      setTimeout(() => check(callId), 300).unref();
      return true;
    },
    output(callId) {
      const reg = moved.get(callId) ?? (done.has(callId) ? regs.get(callId) : undefined);
      if (!reg) return undefined;
      try {
        const size = statSync(reg.out).size;
        const bytes = Math.min(size, SHELL_TAIL * 4);
        const buf = Buffer.alloc(bytes);
        const fd = openSync(reg.out, "r");
        try {
          readSync(fd, buf, 0, bytes, size - bytes);
        } finally {
          closeSync(fd);
        }
        // The cut may fall inside a multi-byte character: start at the next one.
        let from = 0;
        if (size > bytes) while (from < 4 && (buf[from]! & 0xc0) === 0x80) from++;
        const text = buf.subarray(from).toString("utf8");
        return { output: text.slice(-SHELL_TAIL), truncated: size > bytes || text.length > SHELL_TAIL };
      } catch {
        return undefined;
      }
    },
    info(callId) {
      const reg = moved.get(callId) ?? regs.get(callId);
      return reg && { command: reg.command, out: reg.out };
    },
    close() {
      stop();
      for (const reg of moved.values()) killGroup(reg);
      moved.clear();
      if (dir) rmSync(dir, { recursive: true, force: true });
      dir = undefined;
    },
  };
}

export type ShellNotice = { callId: string; status: "completed" | "failed" | "killed"; exit?: number };

/** The end notice of a moved shell (Claude Code's <task-notification> shape) with the output's tail: the model learns the result without reading the file. */
export function shellNoticeText(o: { callId: string; command: string; out: string; exit?: number; stopped?: boolean; tail: string }): string {
  const command = o.command.replace(/\s+/g, " ").slice(0, 200);
  const stopped = o.stopped || o.exit === undefined;
  const status = stopped ? "killed" : o.exit === 0 ? "completed" : "failed";
  const summary = stopped ? `Background command "${command}" was stopped` : o.exit === 0 ? `Background command "${command}" completed (exit code 0)` : `Background command "${command}" failed with exit code ${o.exit}`;
  return `<task-notification>\n<task-id>${o.callId}</task-id>\n<output-file>${o.out}</output-file>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>\nOutput (last ${NOTICE_TAIL} characters):\n${o.tail.slice(-NOTICE_TAIL)}`;
}

/** A moved shell's end notice (`shellNoticeText`); undefined for any other text (an inline task's notice has a `<task-type>`). */
export function shellNoticeOf(text: string): ShellNotice | undefined {
  if (!text.startsWith("<task-notification>\n<task-id>")) return undefined;
  const head = /^<task-notification>\n<task-id>([^<]+)<\/task-id>\n<output-file>[^\n]*<\/output-file>\n<status>(completed|failed|killed)<\/status>\n<summary>/.exec(text);
  if (!head) return undefined;
  const end = /(?:completed \(exit code (\d+)\)|failed with exit code (\d+))<\/summary>\n<\/task-notification>/.exec(text);
  const code = end?.[1] ?? end?.[2];
  return { callId: head[1]!, status: head[2] as ShellNotice["status"], ...(code !== undefined && { exit: Number(code) }) };
}
