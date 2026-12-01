// Quick compact into a new session (docs/spec.md "Quick compact"): the source session is archived, at once when it has no
// background task, else when its last one ends. The pending archive is `archiveWhenIdle` in sessions.json.
import type { createSessionSettings } from "./session-settings.ts";
import type { ServerMessage } from "@claude-ui/protocol";

export type CompactSource = { id: string; cwd: string; working(): boolean; info(): { state: string } };
/** The part of a session event this module reads. */
type Event = { part: { type: string; state?: string; working?: true } };

export function createCompactArchive(o: {
  settings: Pick<ReturnType<typeof createSessionSettings>, "get" | "set">;
  saveSettings: (change: () => void) => void;
  /** Archives the session; throws when the engine cannot. */
  archive: (s: CompactSource) => Promise<void>;
  broadcast: (m: ServerMessage) => void;
}) {
  const flagged = (id: string) => !!o.settings.get(id)?.archiveWhenIdle;
  const clear = (id: string) => o.saveSettings(() => o.settings.set(id, { archiveWhenIdle: undefined }, ["archiveWhenIdle"]));
  /** The archive call; false (logged) when it failed. */
  const run = async (s: CompactSource) => {
    try {
      await o.archive(s);
      return true;
    } catch (e) {
      console.error(`quick compact: archiving the source session ${s.id} failed: ${(e as Error).message}`);
      return false;
    }
  };
  /** Flag already cleared by the caller: no retry loop after a failure. */
  const fire = (s: CompactSource) => void run(s).then((ok) => ok && o.broadcast({ type: "sessions.changed" }));
  const settled = (s: CompactSource) => s.info().state === "idle" && !s.working();
  return {
    /** After the hand-over: archives `s` now (`"archived"`), or arms the archive for its last background task (`"waiting"`); undefined when the archive failed. Never throws. */
    async settle(s: CompactSource): Promise<"archived" | "waiting" | undefined> {
      if (s.working()) {
        o.saveSettings(() => o.settings.set(s.id, { archiveWhenIdle: true }));
        return flagged(s.id) ? "waiting" : undefined;
      }
      return (await run(s)) ? "archived" : undefined;
    },
    /** A session event: the idle without background work that follows a flagged session's last background task archives it. */
    observe(s: CompactSource, e: Event) {
      if (e.part.type !== "session_state" || e.part.state !== "idle" || e.part.working || !flagged(s.id)) return;
      clear(s.id);
      fire(s);
    },
    /** A session was tracked (daemon restart): a flagged one that is already idle without background work is archived. Otherwise `observe` does it later. */
    restored(s: CompactSource) {
      if (!flagged(s.id) || !settled(s)) return;
      clear(s.id);
      fire(s);
    },
    /** The user archived the session or sent it a prompt: no archive later. */
    cancel(id: string) {
      if (flagged(id)) clear(id);
    },
  };
}
