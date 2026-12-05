// Pure helpers of the plan meter (no React); plan-meter.tsx and the Svelte port import them.
import type { PlanUsage, PlanWindow } from "@claude-ui/protocol";
import { t } from "./i18n.ts";
import { clockText } from "./plan-meter-clock.ts";

/** A window at or past this percent shows the warning state, also when the server still grades it normal. */
export const WARN_PERCENT = 80;

/** Daemon login CLAUDE_CODE_OAUTH_TOKEN (claude setup-token): plan usage is not readable (GH-261). */

export type PlanLevel = "ok" | "warning" | "limit";
const RANK: PlanLevel[] = ["ok", "warning", "limit"];

export const windowLevel = (w: PlanWindow): PlanLevel => (w.percent >= 100 ? "limit" : w.percent >= WARN_PERCENT || w.severity !== "normal" ? "warning" : "ok");

/** The worst window, raised by the last rate_limit_event (rejected = a limit is hit). */
export function planLevel(u: PlanUsage): PlanLevel {
  const status: PlanLevel = u.status === "rejected" ? "limit" : u.status === "allowed_warning" ? "warning" : "ok";
  return [status, ...u.windows.map(windowLevel)].reduce((a, b) => (RANK.indexOf(b) > RANK.indexOf(a) ? b : a));
}

export const STROKE: Record<PlanLevel, string> = { ok: "stroke-ring-progress", warning: "stroke-warning", limit: "stroke-destructive" };
export const FILL: Record<PlanLevel, string> = { ok: "bg-ring-progress", warning: "bg-warning", limit: "bg-destructive" };
export const TEXT: Record<PlanLevel, string> = { ok: "", warning: "text-warning", limit: "text-destructive" };

export function duration(ms: number) {
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${Math.floor(m / 1440)}d ${Math.floor(m / 60) % 24}h`;
}

export { clockText };

/** "Resets 13:40 (in 2h 5m)": time only today, weekday and date otherwise. */
export function resetText(at: number, now = Date.now()) {
  if (at <= now) return t("app.plan.resetsNow");
  return t("app.plan.resets", { time: clockText(at, now), duration: duration(at - now) });
}

/** "Limit reached" plus the window when the server named it. */
export const limitText = (u: PlanUsage) => (u.statusLimit ? t("app.plan.limitReachedWindow", { window: u.statusLimit }) : t("app.plan.limitReached"));

export const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);

export const NAME: Record<PlanLevel, () => string> = { ok: () => t("app.plan.name"), warning: () => t("app.plan.nameWarning"), limit: () => t("app.plan.nameLimit") };

/** The server's headline window; in a warning or limit state the highest window in that state, so the number matches the icon. */
export function headline(windows: PlanWindow[], level: PlanLevel) {
  const worst = level === "ok" ? [] : windows.filter((w) => windowLevel(w) === level);
  return worst.reduce((a, w) => (w.percent > a.percent ? w : a), worst[0]!) ?? windows.find((w) => w.active) ?? windows[0];
}

/** The id of the "Global (name)" row of a Project scope switcher (the palette page uses it too): it unsets the Project's account. */
export const GLOBAL_ROW = "\0global";
export const rowClass = "flex h-8 items-center gap-2 rounded-md px-2 text-left text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 pointer-coarse:h-11";
export const linkClass = "h-8 rounded-md px-2 text-muted-foreground text-xs underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 pointer-coarse:h-11";

