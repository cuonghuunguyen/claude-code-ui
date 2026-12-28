// @module-tag user-visible
// Scheduled tasks (GH-1448): the due times the daemon runs a task at and the editor shows.
import { describe, expect, it } from "vitest";
import { latestDue, nextRuns, scheduleError } from "../src/schedule.ts";
import type { ScheduleSpec } from "../src/schedule-types.ts";

const zone = "Europe/Prague";
const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString();
const cron = (expr: string): ScheduleSpec => ({ kind: "cron", expr });

describe("schedule times", () => {
  it("keeps a daily time at the same local time over both clock changes", () => {
    const daily = (from: string) => nextRuns(cron("0 9 * * *"), zone, at(from), 2).map(iso);
    expect(daily("2027-03-27T00:00:00Z")).toEqual(["2027-03-27T08:00:00.000Z", "2027-03-28T07:00:00.000Z"]);
    expect(daily("2027-10-30T00:00:00Z")).toEqual(["2027-10-30T07:00:00.000Z", "2027-10-31T08:00:00.000Z"]);
  });

  it("runs a listed time once when the clock repeats the hour", () => {
    expect(nextRuns(cron("30 2,14 * * *"), zone, at("2027-10-30T22:00:00Z"), 3).map(iso)).toEqual([
      "2027-10-31T00:30:00.000Z",
      "2027-10-31T13:30:00.000Z",
      "2027-11-01T01:30:00.000Z",
    ]);
  });

  it.each([
    ["4 fields", cron("0 9 * *")],
    ["6 fields", cron("0 0 9 * * *")],
    ["a minute out of range", cron("99 * * * *")],
    ["a nickname", cron("@daily")],
    ["a date as expression", cron("2027-01-01T09:00:00")],
    ["a date that never comes", cron("0 0 31 2 *")],
    ["a date that does not exist", { kind: "once", at: "2027-02-31T09:00" } as ScheduleSpec],
    ["a one-time value in another format", { kind: "once", at: "2027-02-01 09:00" } as ScheduleSpec],
    ["an unknown kind", { kind: "sometime" } as unknown as ScheduleSpec],
  ])("refuses %s", (_, spec) => {
    expect(scheduleError(spec, zone)).toEqual(expect.any(String));
  });

  it("refuses an unknown time zone and a one-time value in the past", () => {
    expect(scheduleError(cron("0 9 * * *"), "Mars/X")).toEqual(expect.any(String));
    expect(scheduleError({ kind: "once", at: "2026-01-01T09:00" }, zone, at("2027-01-01T00:00:00Z"))).toBe("The time is in the past");
    expect(scheduleError({ kind: "once", at: "2027-06-01T09:00" }, zone, at("2027-01-01T00:00:00Z"))).toBeUndefined();
    expect(scheduleError({ kind: "manual" }, zone)).toBeUndefined();
  });

  it("finds the latest due time after `after` up to and including `until`", () => {
    const nine = at("2027-01-05T08:00:00Z");
    expect(latestDue(cron("0 9 * * *"), zone, at("2027-01-01T00:00:00Z"), nine)).toBe(nine);
    expect(latestDue(cron("0 9 * * *"), zone, nine, nine + 3_600_000)).toBeUndefined();
    const once: ScheduleSpec = { kind: "once", at: "2027-01-05T09:00" };
    expect(latestDue(once, zone, nine - 1, nine)).toBe(nine);
    expect(latestDue(once, zone, nine, nine + 1)).toBeUndefined();
    expect(latestDue({ kind: "manual" }, zone, 0, nine)).toBeUndefined();
  });
});
