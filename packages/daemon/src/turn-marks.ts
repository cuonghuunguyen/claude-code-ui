// GH-1287: a turn that ended with its daemon is marked interrupted (docs/spec.md "Interrupted turns").
import { claimLive, type QuestionClaim } from "./coordinator-question.ts";
import type { SessionSettingsStore } from "./session-settings.ts";

export function createTurnMarks(deps: {
  settings: Pick<SessionSettingsStore, "get" | "set" | "entries">;
  /** Whether a busy claim's daemon still runs; default `claimLive`. */
  live?: (c: QuestionClaim | undefined) => boolean;
  pid?: number;
  now?: () => number;
  /** The server's saveSettings wrapper (logs, never throws). */
  save?: (fn: () => void) => void;
}) {
  const { settings, live = claimLive, pid = process.pid, now = Date.now, save = (fn) => fn() } = deps;
  return {
    /** The session became busy (true) or settled (false). Busy also removes an interrupted mark (a new turn started). Writes only on a change. Returns true when the list row changed. */
    busy(id: string, on: boolean): boolean {
      const e = settings.get(id);
      if (on) {
        const own = e?.busy?.pid === pid && live(e.busy);
        if (own && e?.interrupted === undefined) return false;
        save(() => settings.set(id, { busy: own ? e!.busy : { pid, at: now() }, interrupted: undefined }, ["busy", "interrupted"]));
        return e?.interrupted !== undefined;
      }
      if (e?.busy) save(() => settings.set(id, { busy: undefined }, ["busy"]));
      return false;
    },
    /** At daemon start: an entry with a dead busy claim whose id is not in `held` gets `interrupted`; held ids lose a dead claim only. Returns the marked ids. */
    boot(held: Set<string>): string[] {
      const marked: string[] = [];
      for (const [id, e] of settings.entries()) {
        if (!e.busy || live(e.busy)) continue;
        if (held.has(id)) save(() => settings.set(id, { busy: undefined }, ["busy"]));
        else {
          marked.push(id);
          save(() => settings.set(id, { busy: undefined, interrupted: now() }, ["busy", "interrupted"]));
        }
      }
      return marked;
    },
    /** Removes the mark; true when there was one. */
    clear(id: string): boolean {
      if (settings.get(id)?.interrupted === undefined) return false;
      save(() => settings.set(id, { interrupted: undefined }, ["interrupted"]));
      return true;
    },
  };
}

export type TurnMarks = ReturnType<typeof createTurnMarks>;
