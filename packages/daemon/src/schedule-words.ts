// A Scheduled task's schedule in English, for the approval card and the tool replies. Never guesses: an expression it does not know stays an expression.
import type { ScheduleSpec } from "@claude-ui/protocol";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const timeWords = (ms: number, zone: string): string =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone }).format(ms);

/** A plain number in [min, max]; else undefined. */
const num = (s: string, min: number, max: number) => (/^\d{1,2}$/.test(s) && Number(s) >= min && Number(s) <= max ? Number(s) : undefined);
const two = (n: number) => String(n).padStart(2, "0");

function cronWords(expr: string): string | undefined {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) return undefined;
  const [min, hour, day, month, dow] = f as [string, string, string, string, string];
  if (month !== "*") return undefined;
  const anyDay = day === "*" && dow === "*";
  const every = (s: string, of: number) => {
    const n = num(s.slice(2), 1, of - 1);
    return s.startsWith("*/") && n !== undefined && of % n === 0 ? n : undefined;
  };
  const m = num(min, 0, 59);
  if (hour === "*" && anyDay) {
    if (m !== undefined) return `Hourly at :${two(m)}`;
    const n = every(min, 60);
    return n === undefined ? undefined : `Every ${n} minutes`;
  }
  if (m === 0 && anyDay && every(hour, 24) !== undefined) return `Every ${every(hour, 24)} hours`;
  const h = num(hour, 0, 23);
  if (m === undefined || h === undefined) return undefined;
  const at = `${two(h)}:${two(m)}`;
  if (anyDay) return `Daily, ${at}`;
  if (day !== "*") {
    const d = num(day, 1, 31);
    return dow === "*" && d !== undefined ? `Monthly on day ${d}, ${at}` : undefined;
  }
  if (dow === "1-5") return `Weekdays, ${at}`;
  const days = dow.split(",").map((s) => num(s, 0, 7));
  return days.every((d) => d !== undefined) ? `${days.map((d) => DAYS[d!]).join(", ")}, ${at}` : undefined;
}

export function scheduleWords(spec: ScheduleSpec): string {
  if (spec?.kind === "manual") return "Only with Run now";
  if (spec?.kind === "cron") return cronWords(spec.expr) ?? `Cron: ${spec.expr}`;
  if (spec?.kind === "once") {
    // From the wall time itself: no zone maths.
    const [, y, m, d, at] = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(spec.at) ?? [];
    const month = MONTHS[Number(m) - 1];
    return month ? `Once, ${Number(d)} ${month} ${y}, ${at}` : `Once, ${spec.at}`;
  }
  return "Unknown schedule";
}
