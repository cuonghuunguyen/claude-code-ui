// A lock file between the daemons of one user (docs/adr/0022): `fn` runs while this process alone holds `file`.
import { closeSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { claimLive } from "./coordinator-question.ts";

const RETRY_MS = 25;
const GIVE_UP_MS = 8_000;
/** The same holder this long is stuck or gone (its pid was reused, or it crashed before it wrote the file). */
const STALE_MS = 5_000;
const BREAK_STALE_MS = 60_000;

type Holder = { pid?: number; at?: number; token: string };

/** The holder of the lock; undefined: it is free. An unreadable file of a crashed writer has its mtime as the token. */
function holderOf(file: string): Holder | undefined {
  try {
    const text = readFileSync(file, "utf8");
    try {
      const h = JSON.parse(text) as Holder;
      if (typeof h?.token === "string") return h;
    } catch {}
    return { token: String(statSync(file).mtimeMs) };
  } catch {
    return undefined;
  }
}

/** Creates `file` with `text`; false when it exists. */
function createExclusive(file: string, text: string): boolean {
  let fd: number;
  try {
    fd = openSync(file, "wx", 0o600);
  } catch (e) {
    // Windows: a file being deleted answers EPERM.
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EEXIST" || (code === "EPERM" && process.platform === "win32")) return false;
    throw e;
  }
  try {
    writeSync(fd, text);
  } finally {
    closeSync(fd);
  }
  return true;
}

/** Removes the lock of `token`. Only under `<file>.break`: two waiters must not delete the fresh lock of a third. */
function breakLock(file: string, token: string) {
  const guard = `${file}.break`;
  try {
    if (Date.now() - statSync(guard).mtimeMs > BREAK_STALE_MS) rmSync(guard, { force: true });
  } catch {}
  if (!createExclusive(guard, "")) return;
  try {
    if (holderOf(file)?.token === token) rmSync(file, { force: true });
  } finally {
    rmSync(guard, { force: true });
  }
}

/** Without `file` (tests) `fn` just runs. `fn` is synchronous: nothing awaits while the lock is held. */
export function createFileLock(file: string | undefined): <T>(fn: () => T) => Promise<T> {
  return async (fn) => {
    if (!file) return fn();
    const deadline = Date.now() + GIVE_UP_MS;
    let seen: { token: string; since: number } | undefined;
    const token = `${process.pid}-${Math.random().toString(36).slice(2)}`;
    while (!createExclusive(file, JSON.stringify({ pid: process.pid, at: Date.now(), token }))) {
      const h = holderOf(file);
      if (h) {
        if (seen?.token !== h.token) seen = { token: h.token, since: Date.now() };
        const dead = h.pid !== undefined && h.pid !== process.pid && !claimLive({ pid: h.pid, at: h.at ?? 0 });
        if (dead || Date.now() - seen.since > STALE_MS) breakLock(file, h.token);
      }
      if (Date.now() > deadline) throw new Error(`${file} stays locked`);
      await new Promise((r) => setTimeout(r, RETRY_MS));
    }
    try {
      return fn();
    } finally {
      // A holder stuck for longer than STALE_MS was broken: the lock is another's now.
      if (holderOf(file)?.token === token) rmSync(file, { force: true });
    }
  };
}
