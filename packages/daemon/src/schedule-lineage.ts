// Which sessions descend from a Scheduled run (docs/spec.md "Scheduled tasks from any session"): they change no Scheduled task.
import type { Link } from "./session-settings.ts";

export function createScheduleLineage(d: { link(id: string): Link | undefined; /** A run of a Scheduled task is under way in this session. */ runsIn(id: string): boolean }) {
  /** `id` or an ancestor of it (its coordinator, its Aside's owner) matches. */
  const some = (id: string, is: (id: string) => boolean) => {
    const seen = new Set<string>();
    for (let at: string | undefined = id; at !== undefined && !seen.has(at); at = d.link(at)?.coordinatorId ?? d.link(at)?.ownerId) {
      seen.add(at);
      if (is(at)) return true;
    }
    return false;
  };
  const barred = (id: string) => some(id, (i) => !!(d.link(i)?.scheduled || d.link(i)?.fromScheduled));
  const inTurn = (id: string) => some(id, (i) => d.runsIn(i));
  return {
    barred,
    inTurn,
    /** The link fields of a session made from `parent`. `scheduled` itself is never copied: it drives the list marker and the archive. */
    inherit: (parent: string): Pick<Link, "fromScheduled"> => (barred(parent) || inTurn(parent) ? { fromScheduled: true } : {}),
  };
}
export type ScheduleLineage = ReturnType<typeof createScheduleLineage>;
