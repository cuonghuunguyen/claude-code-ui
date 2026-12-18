// The daemon's log ring buffer (docs/spec.md "Assistant: debug and feedback"): there is no daemon log file, so the Assistant's
// logs_read and feedback_draft read the last console lines kept here. One buffer per process, shared by every daemon in it.
import { format } from "node:util";

export type LogBuffer = {
  /** The last `n` lines (all kept lines without `n`), oldest first: `<ISO time> <level> <text>`, one per output line. */
  lines(n?: number): string[];
  /** Stops using the buffer; console is restored when the last user released it. */
  release(): void;
};

/** `t` without lone surrogates (they make encodeURIComponent throw). */
export const wellFormed = (t: string) => t.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");
/** The first `n` chars of `t` (never half of a surrogate pair), then `…` when cut. */
export const cutText = (t: string, n: number) => (t.length > n ? `${wellFormed(t.slice(0, n)).replace(/\uFFFD$/, "")}…` : t);

const LEVELS = ["log", "warn", "error"] as const;
const LINE_MAX = 2000;
let shared: { ring: string[]; max: number; users: number; originals: Record<(typeof LEVELS)[number], (...a: unknown[]) => void> } | undefined;

/** Wraps console.log/warn/error to keep the last `max` lines (default 2000; the first user of a process decides). Output still goes where it went. */
export function acquireLogBuffer(max = 2000): LogBuffer {
  if (!shared) {
    const s = (shared = { ring: [] as string[], max, users: 0, originals: { log: console.log, warn: console.warn, error: console.error } });
    for (const level of LEVELS) {
      const original = s.originals[level];
      console[level] = (...args: unknown[]) => {
        try {
          const at = new Date().toISOString();
          // One entry per output line: a multi-line print (stack, banner) must not count as one line or hide behind a cut.
          for (const text of format(...args).replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/)) if (text.trim()) s.ring.push(`${at} ${level} ${cutText(text, LINE_MAX)}`);
          if (s.ring.length > s.max) s.ring.splice(0, s.ring.length - s.max);
        } catch {}
        original.apply(console, args);
      };
    }
  }
  const s = shared;
  s.users++;
  let released = false;
  return {
    lines: (n) => (n === undefined ? s.ring.slice() : n > 0 ? s.ring.slice(-n) : []),
    release() {
      if (released) return;
      released = true;
      if (--s.users > 0) return;
      Object.assign(console, s.originals);
      if (shared === s) shared = undefined;
    },
  };
}
