import { dateFormat } from "./i18n.ts";

// numberFormat/dateFormat build a formatter once per language: with options it costs ~1 ms, and every render of a meter formats.
const TIME = { format: (d: Date) => dateFormat({ hour: "numeric", minute: "2-digit" }).format(d) };
const DAY = { format: (d: Date) => dateFormat({ weekday: "short", month: "short", day: "numeric" }).format(d) };

/** "13:40", with weekday and date unless it is today. */
export function clockText(at: number, now = Date.now()) {
  const d = new Date(at);
  const day = d.toDateString() === new Date(now).toDateString() ? "" : `${DAY.format(d)} `;
  return `${day}${TIME.format(d)}`;
}
