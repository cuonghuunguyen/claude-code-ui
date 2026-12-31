// Pure parts of the Scheduled page (docs/spec.md "Scheduled page"). It imports croner through `protocol/schedule`, so only the lazy page chunk may import it.
import type { Effort, Engine, PermissionMode, ScheduledRun, ScheduledTask, ScheduledTaskInput, ScheduledTaskPatch, ScheduledTaskRow, ScheduleFeature, ScheduleSpec, ScheduleTarget } from "@claude-ui/protocol";
import { hasEnded, nextRuns, scheduleError } from "@claude-ui/protocol/schedule";
import { dateFormat, t, type Key } from "./i18n.ts";

export const PRESETS = ["hourly", "daily", "weekdays", "weekly", "once", "manual", "custom"] as const;
export type Preset = (typeof PRESETS)[number];
/** What the When fields hold; a field that the preset does not show keeps its value. `day`: 0 = Sunday; `at`: YYYY-MM-DDTHH:mm. */
export type When = { preset: Preset; minute: string; time: string; day: number; at: string; expr: string };
export type Form = { name: string; prompt: string; cwd: string; target: ScheduleTarget["kind"]; when: When; timeZone: string; engine?: Engine; model?: string; effort?: Effort; mode?: PermissionMode; checkCommand: string; timeout: string;
  /** Of the target `session`. */
  sessionId?: string;
  /** Of a cron schedule; "" = no end. */
  endAt: string;
  notify: boolean };
export type Field = "name" | "prompt" | "project" | "target" | "schedule" | "engine" | "model" | "effort" | "mode" | "check" | "timeout" | "session" | "end";

export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

const pad = (n: string | number) => String(n).padStart(2, "0");
/** The calendar day of `ms` in `zone`, as YYYY-MM-DD. */
const dayIn = (ms: number, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);

const within = (s: string, max: number) => /^\d+$/.test(s) && Number(s) <= max;

export function whenOf(spec: ScheduleSpec | undefined, now = Date.now(), timeZone = browserZone()): When {
  const base: When = { preset: "daily", minute: "0", time: "09:00", day: 1, at: `${dayIn(now + 86_400_000, timeZone)}T09:00`, expr: "0 9 * * *" };
  if (!spec) return base;
  if (spec.kind === "manual") return { ...base, preset: "manual" };
  if (spec.kind === "once") return { ...base, preset: "once", at: spec.at };
  const expr = spec.kind === "cron" ? spec.expr : "";
  const parts = expr.trim().split(/\s+/);
  const custom: When = { ...base, preset: "custom", expr };
  if (parts.length !== 5) return custom;
  const [m, h, dom, month, dow] = parts as [string, string, string, string, string];
  if (!within(m, 59) || dom !== "*" || month !== "*") return custom;
  if (h === "*") return dow === "*" ? { ...base, preset: "hourly", minute: String(Number(m)), expr } : custom;
  if (!within(h, 23)) return custom;
  const at = { ...base, time: `${pad(h)}:${pad(m)}`, expr };
  if (dow === "*") return { ...at, preset: "daily" };
  if (dow === "1-5") return { ...at, preset: "weekdays" };
  return /^[0-6]$/.test(dow) ? { ...at, preset: "weekly", day: Number(dow) } : custom;
}

export function specOf(w: When): ScheduleSpec {
  if (w.preset === "manual") return { kind: "manual" };
  if (w.preset === "once") return { kind: "once", at: w.at.slice(0, 16) };
  if (w.preset === "custom") return { kind: "cron", expr: w.expr.trim() };
  // An empty field gives an expression that scheduleError refuses, never a silent 0.
  const [h, m] = /^\d{1,2}:\d{2}/.test(w.time) ? w.time.split(":").map(Number) : ["-", "-"];
  const minute = /^\d+$/.test(w.minute) ? Number(w.minute) : "-";
  const expr = w.preset === "hourly" ? `${minute} * * * *` : `${m} ${h} * * ${w.preset === "daily" ? "*" : w.preset === "weekdays" ? "1-5" : w.day}`;
  return { kind: "cron", expr };
}

/** To Custom from a preset: the expression it had, so the user edits a working one. */
export function withPreset(w: When, preset: Preset): When {
  const from = preset === "custom" && w.preset !== "custom" ? specOf(w) : undefined;
  return { ...w, preset, ...(from?.kind === "cron" && { expr: from.expr }) };
}

/** `session`: the form for a task in that session. */
export function emptyForm(o: { cwd: string; timeZone: string; now: number; session?: { id: string; cwd: string } }): Form {
  return {
    name: "",
    prompt: "",
    cwd: o.session?.cwd ?? o.cwd,
    target: o.session ? "session" : "main",
    ...(o.session && { sessionId: o.session.id }),
    when: whenOf(undefined, o.now, o.timeZone),
    timeZone: o.timeZone,
    checkCommand: "",
    timeout: "",
    endAt: "",
    notify: true,
  };
}

export function formOf(task: ScheduledTask): Form {
  const { name, prompt, cwd, timeZone, engine, model, effort, mode } = task;
  return {
    name,
    prompt,
    cwd,
    timeZone,
    engine,
    model,
    effort,
    mode,
    target: task.target.kind,
    ...(task.target.kind === "session" && { sessionId: task.target.sessionId }),
    endAt: task.endAt ?? "",
    notify: task.notify !== false,
    when: whenOf(task.schedule, Date.now(), timeZone),
    checkCommand: task.checkCommand ?? "",
    timeout: task.permissionTimeoutMinutes === undefined ? "" : String(task.permissionTimeoutMinutes),
  };
}

export function inputOf(f: Form, features: readonly ScheduleFeature[]): ScheduledTaskInput {
  // An existing session keeps its own settings.
  const own = f.target === "session";
  return {
    name: f.name.trim(),
    prompt: f.prompt,
    cwd: f.cwd,
    target: f.target === "session" ? { kind: "session", sessionId: f.sessionId ?? "" } : { kind: f.target },
    schedule: specOf(f.when),
    timeZone: f.timeZone,
    ...(!own && f.engine && { engine: f.engine }),
    ...(!own && f.model && { model: f.model }),
    ...(!own && f.effort && { effort: f.effort }),
    ...(!own && f.mode && { mode: f.mode }),
    ...(features.includes("endTime") && specOf(f.when).kind === "cron" && f.endAt && { endAt: f.endAt.slice(0, 16) }),
    ...(features.includes("checkCommand") && f.checkCommand.trim() && { checkCommand: f.checkCommand.trim() }),
    ...(features.includes("permissionTimeout") && f.timeout.trim() && { permissionTimeoutMinutes: Number(f.timeout) }),
    ...(features.includes("notify") && !f.notify && { notify: false }),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Compared as built values: `30  7 * * *` is not a change of the schedule. */
const unchanged = (task: ScheduledTask, f: Form) => same(specOf(formOf(task).when), specOf(f.when));
const isDone = (task: ScheduledTask, now: number) =>
  !task.enabled && ((task.schedule.kind === "once" && !nextRuns(task.schedule, task.timeZone, now, 1).length) || hasEnded(task.schedule, task.timeZone, task.endAt, now));

/** Only the changed fields; null unsets one. `task`: as it was when the form opened; `current`: as it is now (a one-time task can fire while its form is open). */
export function patchOf(task: ScheduledTask, f: Form, features: readonly ScheduleFeature[], now = Date.now(), current: ScheduledTask = task): ScheduledTaskPatch {
  const before = inputOf(formOf(task), features) as Record<string, unknown>;
  const after = inputOf(f, features) as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) if (!same(before[k], after[k])) patch[k] = after[k] ?? null;
  // An unchanged schedule must not be sent: the daemon would count due times from now.
  if (unchanged(task, f)) delete patch.schedule;
  // A new time or end makes a finished task run again.
  if ((!unchanged(task, f) || "endAt" in patch) && isDone(current, now)) patch.enabled = true;
  return patch as ScheduledTaskPatch;
}

const NAME_MAX = 200;
const PROMPT_MAX = 100_000;
/** The daemon's limit of `permissionTimeoutMinutes` (a week). */
const TIMEOUT_MINUTES_MAX = 10_080;

/** A preset field that is empty or out of range: told in our words, not the parser's. */
function emptyField(w: When): Key | undefined {
  if (w.preset === "hourly") return within(w.minute, 59) ? undefined : "schedule.error.minute";
  if (w.preset === "daily" || w.preset === "weekdays" || w.preset === "weekly") return w.time ? undefined : "schedule.error.time";
  return w.preset === "once" && !w.at ? "schedule.error.at" : undefined;
}

export function formErrors(f: Form, now: number, task?: ScheduledTask): Partial<Record<Field, string>> {
  const errors: Partial<Record<Field, string>> = {};
  const text = (field: "name" | "prompt", max: number) => {
    if (!f[field].trim()) errors[field] = t(`schedule.error.${field}`);
    else if (f[field].length > max) errors[field] = t("schedule.error.long", { max });
  };
  text("name", NAME_MAX);
  text("prompt", PROMPT_MAX);
  if (!f.cwd) errors.project = t("schedule.error.project");
  if (f.target === "session" && !f.sessionId) errors.session = t("schedule.error.session");
  if (f.timeout.trim() && !within(f.timeout.trim(), TIMEOUT_MINUTES_MAX)) errors.timeout = t("schedule.error.timeout", { max: TIMEOUT_MINUTES_MAX });
  if (!task || !unchanged(task, f)) {
    const spec = specOf(f.when);
    const empty = emptyField(f.when);
    if (empty) errors.schedule = t(empty);
    else if (f.when.preset === "custom" && f.when.expr.trim().split(/\s+/).length !== 5) errors.schedule = t("schedule.error.cronFields");
    else {
      const message = scheduleError(spec, f.timeZone);
      if (message) errors.schedule = t("schedule.error.schedule", { message });
      else if (spec.kind === "once" && !nextRuns(spec, f.timeZone, now, 1).length) errors.schedule = t("schedule.error.past");
    }
  }
  const end = endError(f, now, task);
  if (end) errors.end = end;
  return errors;
}

/** A new end time, or an end time of a new schedule, that lets nothing run. */
function endError(f: Form, now: number, task?: ScheduledTask): string | undefined {
  const spec = specOf(f.when);
  if (spec.kind !== "cron" || !f.endAt || (task && unchanged(task, f) && f.endAt === (task.endAt ?? ""))) return undefined;
  if (emptyField(f.when) || scheduleError(spec, f.timeZone)) return undefined;
  const endAt = f.endAt.slice(0, 16);
  if (hasEnded(spec, f.timeZone, endAt, now)) return t("schedule.error.endPast");
  return scheduleError(spec, f.timeZone, now, endAt) ? t("schedule.error.endNoRun") : undefined;
}

/** The field a refusal of the daemon belongs to; undefined: the top of the form. */
export function fieldOfError(code: string | undefined): Field | undefined {
  if (code === "bad_schedule") return "schedule";
  if (code === "unknown_session" || code === "session_archived") return "session";
  if (code === "not_git") return "target";
  return code === "side_unsupported" || code === "cwd_not_allowed" ? "project" : undefined;
}

const clock = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return dateFormat({ hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(Date.UTC(2023, 0, 1, h, m));
};
/** 2023-01-01 is a Sunday. */
export const weekdayName = (day: number) => dateFormat({ weekday: "long", timeZone: "UTC" }).format(Date.UTC(2023, 0, 1 + day));

/** A wall time (YYYY-MM-DDTHH:mm) as written, in the app language. */
export function dateText(wall: string): string | undefined {
  const at = Date.parse(`${wall}:00Z`);
  return Number.isNaN(at) ? undefined : dateFormat({ day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(at);
}

export function scheduleText(spec: ScheduleSpec): string {
  if (spec.kind === "manual") return t("schedule.when.manual");
  if (spec.kind === "once") {
    const time = dateText(spec.at);
    return time === undefined ? t("schedule.when.unknown") : t("schedule.when.once", { time });
  }
  if (spec.kind !== "cron" || typeof spec.expr !== "string") return t("schedule.when.unknown");
  const w = whenOf(spec);
  if (w.preset === "hourly") return t("schedule.when.hourly", { minute: pad(w.minute) });
  if (w.preset === "daily") return t("schedule.when.daily", { time: clock(w.time) });
  if (w.preset === "weekdays") return t("schedule.when.weekdays", { time: clock(w.time) });
  if (w.preset === "weekly") return t("schedule.when.weekly", { days: weekdayName(w.day), time: clock(w.time) });
  const expr = spec.expr.trim();
  const [m = "", h = "", dom = "", month = "", dow = "", ...rest] = expr.split(/\s+/);
  const cronText = t("schedule.when.cron", { expr });
  if (rest.length || month !== "*") return cronText;
  const every = (part: string, of: number) => {
    const n = part === "*" ? 1 : Number(/^\*\/(\d+)$/.exec(part)?.[1]);
    return n > 0 && of % n === 0 ? n : undefined;
  };
  if (dom === "*" && dow === "*") {
    const minutes = h === "*" ? every(m, 60) : undefined;
    if (minutes) return t("schedule.when.everyMinutes", { count: minutes });
    const hours = m === "0" ? every(h, 24) : undefined;
    if (hours) return t("schedule.when.everyHours", { count: hours });
  }
  if (!within(m, 59) || !within(h, 23)) return cronText;
  const time = clock(`${h}:${m}`);
  if (dom === "*" && /^[0-6](,[0-6])+$/.test(dow)) return t("schedule.when.weekly", { days: dow.split(",").map((d) => weekdayName(Number(d))).join(", "), time });
  return within(dom, 31) && Number(dom) > 0 && dow === "*" ? t("schedule.when.monthly", { day: Number(dom), time }) : cronText;
}

/** A moment of a task, told in its time zone; the zone is named when the browser has another. */
export function timeText(ms: number, timeZone: string, now: number, local = browserZone()): string {
  const day = dayIn(ms, timeZone);
  const today = dayIn(now, timeZone);
  const days = Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
  const rel = days === 0 ? "schedule.time.today" : days === 1 ? "schedule.time.tomorrow" : days === -1 ? "schedule.time.yesterday" : undefined;
  const clockOf = dateFormat({ hour: "2-digit", minute: "2-digit", timeZone }).format(ms);
  const text = rel
    ? t(rel, { time: clockOf })
    : dateFormat({ weekday: "short", day: "numeric", month: "short", ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }), hour: "2-digit", minute: "2-digit", timeZone }).format(ms);
  return timeZone === local ? text : `${text} (${timeZone})`;
}

export type TaskStateName = "needs_you" | "running" | "done" | "paused" | "active";

export function taskState(row: ScheduledTaskRow, needsYou: boolean, now: number): TaskStateName {
  if (row.active) return needsYou ? "needs_you" : "running";
  if (isDone(row, now)) return "done";
  return row.enabled ? "active" : "paused";
}

/** Needs you, running, then by the next run, then by name. */
export function sortTasks(rows: readonly ScheduledTaskRow[], state: (row: ScheduledTaskRow) => TaskStateName): ScheduledTaskRow[] {
  const rank = (r: ScheduledTaskRow) => ({ needs_you: 0, running: 1, done: 2, paused: 2, active: 2 })[state(r)];
  const next = (r: ScheduledTaskRow) => r.nextRuns[0] ?? Number.MAX_SAFE_INTEGER;
  return [...rows].sort((a, b) => rank(a) - rank(b) || next(a) - next(b) || a.name.localeCompare(b.name));
}

export type Tone = "success" | "warning" | "destructive" | "info" | "muted";
export type OutcomeIcon = "starting" | "check" | "failed" | "skipped" | "stopped" | "nothing" | "unknown";
// Keyed by string, not by the protocol's union: a newer daemon has more outcomes.
export const OUTCOMES: Record<string, { label: Key; tone: Tone; icon: OutcomeIcon }> = {
  starting: { label: "schedule.outcome.starting", tone: "info", icon: "starting" },
  running: { label: "schedule.outcome.running", tone: "info", icon: "starting" },
  finished: { label: "schedule.outcome.finished", tone: "success", icon: "check" },
  failed: { label: "schedule.outcome.failed", tone: "destructive", icon: "failed" },
  skipped: { label: "schedule.outcome.skipped", tone: "warning", icon: "skipped" },
  stopped: { label: "schedule.outcome.stopped", tone: "muted", icon: "stopped" },
  nothing_to_report: { label: "schedule.outcome.nothing_to_report", tone: "muted", icon: "nothing" },
  nothing_to_do: { label: "schedule.outcome.nothing_to_do", tone: "muted", icon: "nothing" },
};
export const outcomeOf = (outcome: string) => (Object.hasOwn(OUTCOMES, outcome) ? OUTCOMES[outcome]! : undefined);
export function outcomeText(run: ScheduledRun): string {
  const known = outcomeOf(run.outcome);
  return known ? t(known.label) : (run.reason?.message ?? run.outcome);
}

// Other codes name the folder or the cause in their message.
const REASONS: Record<string, Key> = {
  missed: "schedule.reason.missed",
  missed_too_old: "schedule.reason.missed_too_old",
  run_active: "schedule.reason.run_active",
  daemon_stopped: "schedule.reason.daemon_stopped",
  session_deleted: "schedule.reason.session_deleted",
  session_archived: "schedule.reason.session_archived",
};
export function reasonText(run: ScheduledRun): string | undefined {
  if (!run.reason) return undefined;
  const key = Object.hasOwn(REASONS, run.reason.code) ? REASONS[run.reason.code] : undefined;
  return key ? t(key) : run.reason.message;
}
