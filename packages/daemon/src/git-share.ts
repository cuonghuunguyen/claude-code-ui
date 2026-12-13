// In-flight git reads shared by identical requests (same type, folder and arguments). Kept apart from git.ts so git.ts can drop shares without an import cycle.
type Entry = { top: string | null; read: Promise<unknown> };
const running = new Map<string, Entry>();

/** One read per `key` while `fn` runs: later callers get the same promise. `top` is the repository top of the folder (null when unknown), used by `dropShares`. */
export function shareRead<T>(key: string, top: string | null, fn: () => Promise<T>): Promise<T> {
  const hit = running.get(key);
  if (hit) return hit.read as Promise<T>;
  const entry: Entry = {
    top,
    read: fn().finally(() => {
      // A dropped entry must not delete its successor.
      if (running.get(key) === entry) running.delete(key);
    }),
  };
  running.set(key, entry);
  return entry.read as Promise<T>;
}

/** Forgets the running read of `key` only (a request that must not join it). */
export const forgetShare = (key: string) => void running.delete(key);

/** Forgets the running reads that match (all without argument): their current waiters still get the result, a new request starts a new read. */
export function dropShares(match?: (top: string | null) => boolean) {
  for (const [key, entry] of running) if (!match || match(entry.top)) running.delete(key);
}
