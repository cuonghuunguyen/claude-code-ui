// Due times of a Scheduled task, the same in the daemon and in the editor. Not in index.ts: croner stays out of the main web chunk.
// DST (`no-wildcard`): a fixed time in a spring gap runs at the first valid time after it, a repeated one only the first time.
import { Cron } from "croner";
import type { ScheduleSpec } from "./schedule-types.ts";

const once = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const cron = (expr: string, timeZone: string) => new Cron(expr, { timezone: timeZone, mode: "5-part", fixedTimeRule: "no-wildcard", paused: true });
/** The instant of a one-time wall time; throws for a date that does not exist. */
function onceAt(at: string, timeZone: string): number {
  if (!once.test(at)) throw new Error("The time must be YYYY-MM-DDTHH:mm");
  const d = new Cron(`${at}:00`, { timezone: timeZone, paused: true }).getOnce();
  if (!d) throw new Error("Not a valid time");
  return d.getTime();
}

/** Why the schedule cannot be saved; undefined = it can. With `now`, a one-time value that has passed is refused. */
export function scheduleError(spec: ScheduleSpec, timeZone: string, now?: number): string | undefined {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    return `Unknown time zone: ${timeZone}`;
  }
  try {
    if (spec?.kind === "manual") return undefined;
    if (spec?.kind === "once") return now !== undefined && onceAt(spec.at, timeZone) <= now ? "The time is in the past" : (onceAt(spec.at, timeZone), undefined);
    if (spec?.kind !== "cron" || typeof spec.expr !== "string") return "Unknown schedule";
    if (spec.expr.trim().split(/\s+/).length !== 5) return "A cron expression has 5 fields: minute, hour, day of month, month, day of week";
    return cron(spec.expr.trim(), timeZone).nextRun() ? undefined : "This schedule never runs";
  } catch (e) {
    return (e as Error).message.replace(/^CronPattern: /, "");
  }
}

/** The next `n` due times after `from`; [] for a manual or unreadable schedule. */
export function nextRuns(spec: ScheduleSpec, timeZone: string, from: number, n: number): number[] {
  try {
    if (spec.kind === "once") return [onceAt(spec.at, timeZone)].filter((t) => t > from);
    if (spec.kind !== "cron") return [];
    return cron(spec.expr.trim(), timeZone).nextRuns(n, new Date(from)).map((d) => d.getTime());
  } catch {
    return [];
  }
}

/** The latest due time in (after, until]. */
export function latestDue(spec: ScheduleSpec, timeZone: string, after: number, until: number): number | undefined {
  try {
    // previousRuns excludes the reference itself.
    const t = spec.kind === "once" ? onceAt(spec.at, timeZone) : spec.kind === "cron" ? cron(spec.expr.trim(), timeZone).previousRuns(1, new Date(until + 1))[0]?.getTime() : undefined;
    return t !== undefined && t > after && t <= until ? t : undefined;
  } catch {
    return undefined;
  }
}
