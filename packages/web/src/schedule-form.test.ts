// @module-tag user-visible
import { describe, expect, it } from "vitest";
import type { ScheduledTaskRow, ScheduleSpec } from "@claude-ui/protocol";
import { emptyForm, formErrors, formOf, inputOf, patchOf, PRESETS, scheduleText, specOf, taskState, timeText, whenOf, withPreset, type Form } from "./schedule-form.ts";

const NOW = Date.parse("2026-03-10T12:00:00Z");
const cron = (expr: string): ScheduleSpec => ({ kind: "cron", expr });
const task = (over: Partial<ScheduledTaskRow> = {}): ScheduledTaskRow => ({
  id: "t1",
  name: "Triage",
  prompt: "Triage new issues",
  cwd: "/w/shop",
  target: { kind: "main" },
  schedule: cron("30 7 * * *"),
  timeZone: "Europe/Prague",
  model: "opus",
  enabled: true,
  createdAt: 0,
  updatedAt: 0,
  from: 0,
  nextRuns: [],
  ...over,
});
const valid = (over: Partial<Form> = {}): Form => ({ ...emptyForm({ cwd: "/w/shop", timeZone: "UTC", now: NOW }), name: "n", prompt: "p", ...over });

describe("schedule presets", () => {
  it.each(PRESETS)("%s: the fields build a schedule that reads back as the same preset", (preset) => {
    const when = withPreset(valid().when, preset);
    // Custom keeps the expression it came with: one that no preset shows.
    const spec = specOf(preset === "custom" ? { ...when, expr: "*/7 * * * *" } : when);
    expect(whenOf(spec).preset).toBe(preset);
    expect(specOf(whenOf(spec))).toEqual(spec);
  });
  it.each([0, 6])("weekly on day %i stays weekly", (day) => {
    expect(whenOf(specOf({ ...valid().when, preset: "weekly", day }))).toMatchObject({ preset: "weekly", day });
  });
  it.each(["0 9 * * 7", "60 9 * * *", "*/7 * * * *", "0 24 * * *"])("%s stays a custom expression", (expr) => {
    expect(whenOf(cron(expr))).toMatchObject({ preset: "custom", expr });
  });
  it("switching to Custom starts from the expression of the preset", () => {
    expect(withPreset({ ...valid().when, preset: "weekdays", time: "08:15" }, "custom")).toMatchObject({ preset: "custom", expr: "15 8 * * 1-5" });
  });
});

describe("schedule in words", () => {
  it.each([
    ["5 * * * *", "Hourly at :05"],
    ["*/15 * * * *", "Every 15 minutes"],
    ["0 */6 * * *", "Every 6 hours"],
    ["30 7 * * *", "Daily, 07:30 AM"],
    ["0 9 * * 1-5", "Weekdays, 09:00 AM"],
    ["0 9 * * 1,3", "Monday, Wednesday, 09:00 AM"],
    ["0 9 3 * *", "Monthly on day 3, 09:00 AM"],
    ["*/7 * * * *", "Cron: */7 * * * *"],
    ["0 */5 * * *", "Cron: 0 */5 * * *"],
  ])("%s → %s", (expr, words) => {
    expect(scheduleText(cron(expr))).toBe(words);
  });
  it("names a one-time and a manual schedule", () => {
    expect(scheduleText({ kind: "once", at: "2026-03-12T07:30" })).toContain("Once,");
    expect(scheduleText({ kind: "manual" })).toBe("Manual");
  });
});

describe("task times", () => {
  it("are told in the task's time zone, with its name when the browser has another", () => {
    // 23:30 UTC on the 10th is the 11th in Tokyo: "tomorrow" there.
    const text = timeText(Date.parse("2026-03-10T23:30:00Z"), "Asia/Tokyo", NOW, "UTC");
    expect(text).toBe("tomorrow 08:30 AM (Asia/Tokyo)");
    expect(timeText(Date.parse("2026-03-10T13:00:00Z"), "UTC", NOW, "UTC")).toBe("today 01:00 PM");
  });
});

describe("saving", () => {
  it("creates with the unset fields left out, and advanced fields only when the daemon has them", () => {
    const form = valid({ name: " n ", checkCommand: "git diff --quiet", timeout: "5" });
    expect(inputOf(form, [])).toEqual({ name: "n", prompt: "p", cwd: "/w/shop", target: { kind: "main" }, schedule: cron("0 9 * * *"), timeZone: "UTC" });
    expect(inputOf(form, ["checkCommand", "permissionTimeout"])).toMatchObject({ checkCommand: "git diff --quiet", permissionTimeoutMinutes: 5 });
  });
  it("notifies by default: only off is stored, and on again unsets it", () => {
    expect(inputOf(valid({}), ["notify"])).not.toHaveProperty("notify");
    expect(inputOf(valid({ notify: false }), ["notify"])).toMatchObject({ notify: false });
    expect(inputOf(valid({ notify: false }), [])).not.toHaveProperty("notify");
    const off = task({ notify: false });
    expect(patchOf(off, { ...formOf(off), notify: true }, ["notify"])).toEqual({ notify: null });
  });
  it("sends only the changed fields, null for a cleared one, and no unchanged schedule", () => {
    const form = formOf(task({ schedule: cron("30  7 * * *") }));
    expect(patchOf(task({ schedule: cron("30  7 * * *") }), form, [])).toEqual({});
    expect(patchOf(task(), { ...formOf(task()), name: "Other", model: undefined }, [])).toEqual({ name: "Other", model: null });
  });
  it("turns a finished one-time task on again when it gets a new time", () => {
    const done = task({ schedule: { kind: "once", at: "2026-03-01T07:00" }, enabled: false });
    const form = formOf(done);
    expect(patchOf(done, { ...form, name: "x" }, [])).toEqual({ name: "x" });
    expect(patchOf(done, { ...form, when: { ...form.when, at: "2026-04-01T07:00" } }, [])).toEqual({ schedule: { kind: "once", at: "2026-04-01T07:00" }, enabled: true });
  });
  it("turns a one-time task on again that fired while its form was open, and leaves a paused one off", { tags: ["regression"] }, () => {
    const open = task({ schedule: { kind: "once", at: "2026-04-01T07:00" } });
    const form = formOf(open);
    const next = { ...form, when: { ...form.when, at: "2026-05-01T07:00" } };
    const fired = task({ schedule: { kind: "once", at: "2026-03-01T07:00" }, enabled: false });
    expect(patchOf(open, next, [], NOW, fired).enabled).toBe(true);
    expect(patchOf(open, next, [], NOW, { ...open, enabled: false }).enabled).toBeUndefined();
  });
});

describe("form errors", () => {
  const custom = (expr: string) => valid({ when: { ...valid().when, preset: "custom", expr } });
  it("asks for the required fields", () => {
    expect(Object.keys(formErrors(valid({ name: " ", prompt: "", cwd: "", timeout: "1.5" }), NOW)).sort()).toEqual(["name", "project", "prompt", "timeout"]);
  });
  it.each(["0 9 * *", "99 * * * *", "0 0 31 2 *"])("refuses the expression %s", (expr) => {
    expect(formErrors(custom(expr), NOW).schedule).toBeTruthy();
  });
  it("refuses an empty field of a preset and a time in the past", () => {
    expect(formErrors(valid({ when: { ...valid().when, preset: "hourly", minute: "" } }), NOW).schedule).toBeTruthy();
    expect(formErrors(valid({ when: { ...valid().when, preset: "once", at: "2020-01-01T09:00" } }), NOW).schedule).toBe("Choose a time in the future");
  });
  it.each([
    [{ preset: "daily", time: "" }, "Enter a time"],
    [{ preset: "once", at: "" }, "Enter a date and time"],
  ] as const)("says what an emptied field needs: %j", (when, message) => {
    expect(formErrors(valid({ when: { ...valid().when, ...when } }), NOW).schedule).toBe(message);
  });
  it("refuses a permission timeout above a week", { tags: ["regression"] }, () => {
    expect(formErrors(valid({ timeout: "10080" }), NOW).timeout).toBeUndefined();
    expect(formErrors(valid({ timeout: "10081" }), NOW).timeout).toBe("Enter a whole number from 0 to 10080");
  });
  it("lets another field of a finished one-time task be edited", () => {
    const done = task({ schedule: { kind: "once", at: "2026-03-01T07:00" }, enabled: false });
    expect(formErrors(formOf(done), NOW, done)).toEqual({});
  });
});

describe("task state", () => {
  it("ranks needs you, running, done, paused, active", () => {
    const run = { id: "r", due: 0, at: 0, trigger: "manual" as const, outcome: "running" as const };
    expect(taskState(task({ active: run }), true, NOW)).toBe("needs_you");
    expect(taskState(task({ active: run }), false, NOW)).toBe("running");
    expect(taskState(task({ schedule: { kind: "once", at: "2026-03-01T07:00" }, enabled: false }), false, NOW)).toBe("done");
    expect(taskState(task({ enabled: false }), false, NOW)).toBe("paused");
    expect(taskState(task(), false, NOW)).toBe("active");
  });
});

describe("an existing session and an end time", () => {
  const all = ["sessionTarget", "endTime"] as const;
  const session = { kind: "session", sessionId: "s1" } as const;

  it("sends no engine or mode with a session target, and unsets them on a change to it", () => {
    const form = valid({ target: "session", sessionId: "s1", model: "opus", mode: "plan" });
    expect(inputOf(form, all)).toMatchObject({ target: session });
    expect(Object.keys(inputOf(form, all))).not.toContain("model");
    const before = task({ mode: "plan" });
    expect(patchOf(before, { ...formOf(before), target: "session", sessionId: "s1" }, all, NOW)).toEqual({ target: session, model: null, mode: null });
    expect(formErrors(valid({ target: "session" }), NOW).session).toBe("Choose a session");
  });

  it("is Done after its end, and a later end enables it again", () => {
    const done = task({ enabled: false, endAt: "2026-03-01T00:00" });
    expect(taskState(done, false, NOW)).toBe("done");
    expect(patchOf(done, { ...formOf(done), endAt: "2026-04-01T00:00" }, all, NOW)).toEqual({ endAt: "2026-04-01T00:00", enabled: true });
    expect(patchOf(done, { ...formOf(done), endAt: "" }, all, NOW)).toEqual({ endAt: null, enabled: true });
    // Another field of it can be edited.
    expect(formErrors(formOf(done), NOW, done)).toEqual({});
    expect(formErrors(valid({ endAt: "2026-03-01T00:00" }), NOW).end).toBe("Choose an end time in the future");
  });
});
