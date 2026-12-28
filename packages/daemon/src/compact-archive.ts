// Archives a session once it is idle: a scheduled run without findings, and Quick compact into a new session (docs/spec.md "Quick compact"), whose source is archived, at once when it has no
// background task, else when its last one ends. The pending archive is `archiveWhenIdle` in sessions.json.
import type { createSessionSettings } from "./session-settings.ts";
import type { ServerMessage } from "@claude-ui/protocol";

/** The idle that ends a background task's last turn lasts this long before the source is archived: a report turn that starts after it (inline task notice) keeps the source. */
export const GRACE_MS = 2000;

export type CompactSource = { id: string; cwd: string; working(): boolean; info(): { state: string } };
/** The part of a session event this module reads. */
type Event = { part: { type: string; state?: string; working?: true } };

export function createCompactArchive(o: {
  settings: Pick<ReturnType<typeof createSessionSettings>, "get" | "set">;
  saveSettings: (change: () => void) => void;
  /** Archives the session; throws when the engine cannot. */
  archive: (s: CompactSource) => Promise<void>;
  broadcast: (m: ServerMessage) => void;
  /** How long the idle without background work must last before the archive (default GRACE_MS). */
  graceMs?: number;
}) {
  const grace = o.graceMs ?? GRACE_MS;
  /** The archive armed by an idle without background work, by session id; a turn that starts in the grace period drops it. */
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const disarm = (id: string) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
  };
  const flagged = (id: string) => !!o.settings.get(id)?.archiveWhenIdle;
  const clear = (id: string) => o.saveSettings(() => o.settings.set(id, { archiveWhenIdle: undefined }, ["archiveWhenIdle"]));
  /** The archive call; false (logged) when it failed. */
  const run = async (s: CompactSource) => {
    try {
      await o.archive(s);
      return true;
    } catch (e) {
      console.error(`archiving the session ${s.id} failed: ${(e as Error).message}`);
      return false;
    }
  };
  /** Flag already cleared by the caller: no retry loop after a failure. */
  const fire = (s: CompactSource) => void run(s).then((ok) => ok && o.broadcast({ type: "sessions.changed" }));
  const settled = (s: CompactSource) => s.info().state === "idle" && !s.working();
  /** Archives a flagged, idle session once the idle lasted the grace period. */
  const arm = (s: CompactSource) => {
    if (!flagged(s.id) || timers.has(s.id)) return;
    const t = setTimeout(() => {
      timers.delete(s.id);
      if (!flagged(s.id) || !settled(s)) return;
      clear(s.id);
      fire(s);
    }, grace);
    t.unref?.();
    timers.set(s.id, t);
  };
  return {
    /** After the hand-over: archives `s` now (`"archived"`), or arms the archive for its last background task (`"waiting"`); undefined when the archive failed. Never throws. */
    async settle(s: CompactSource): Promise<"archived" | "waiting" | undefined> {
      if (s.working()) {
        o.saveSettings(() => o.settings.set(s.id, { archiveWhenIdle: true }));
        return flagged(s.id) ? "waiting" : undefined;
      }
      return (await run(s)) ? "archived" : undefined;
    },
    /** A session event: the idle without background work that follows a flagged session's last background task archives it, once it lasted the grace period.
     *  The end of a background inline task sends that idle just before its report turn starts (the notice is posted after it): the turn drops the armed archive, its final idle arms it again. */
    observe(s: CompactSource, e: Event) {
      if (e.part.type !== "session_state") return;
      if (e.part.state !== "idle" || e.part.working) return disarm(s.id);
      arm(s);
    },
    /** Archives an ended session after the grace period (a scheduled run without findings); a prompt or a manual archive cancels it. */
    later(s: CompactSource) {
      o.saveSettings(() => o.settings.set(s.id, { archiveWhenIdle: true }));
      arm(s);
    },
    /** A session was tracked (daemon restart): a flagged one that is already idle without background work is archived. Otherwise `observe` does it later. */
    restored(s: CompactSource) {
      if (!flagged(s.id) || !settled(s)) return;
      clear(s.id);
      fire(s);
    },
    /** The user archived the session or sent it a prompt: no archive later. */
    cancel(id: string) {
      disarm(id);
      if (flagged(id)) clear(id);
    },
  };
}
