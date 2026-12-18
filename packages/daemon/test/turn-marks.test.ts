// @module-tag regression
import { describe, expect, it } from "vitest";
import { createSessionSettings } from "../src/session-settings.ts";
import { createTurnMarks } from "../src/turn-marks.ts";

// GH-1287: a turn that ended with its daemon is marked interrupted at the next start.
const make = (live = false) => {
  const settings = createSessionSettings();
  return { settings, marks: createTurnMarks({ settings, live: () => live, pid: 1, now: () => 1000 }) };
};

describe("interrupted turns (GH-1287)", () => {
  it("a busy session whose daemon is gone is marked interrupted at start", () => {
    const { settings, marks } = make();
    marks.busy("s1", true);
    expect(marks.boot(new Set())).toEqual(["s1"]);
    expect(settings.get("s1")).toMatchObject({ interrupted: 1000 });
    expect(settings.get("s1")?.busy).toBeUndefined();
  });

  it("a session the holder keeps is not marked", () => {
    const { settings, marks } = make();
    marks.busy("s1", true);
    expect(marks.boot(new Set(["s1"]))).toEqual([]);
    expect(settings.get("s1")?.interrupted).toBeUndefined();
    expect(settings.get("s1")?.busy).toBeUndefined();
  });

  it("a session that settled is never marked", () => {
    const { settings, marks } = make();
    marks.busy("s1", true);
    marks.busy("s1", false);
    expect(marks.boot(new Set())).toEqual([]);
    expect(settings.get("s1")?.interrupted).toBeUndefined();
  });

  it("a live claim of another daemon is left alone", () => {
    const { settings, marks } = make(true);
    marks.busy("s1", true);
    expect(marks.boot(new Set())).toEqual([]);
    expect(settings.get("s1")?.busy).toBeDefined();
  });

  it("a new turn removes the mark", () => {
    const { settings, marks } = make();
    marks.busy("s1", true);
    marks.boot(new Set());
    expect(marks.busy("s1", true)).toBe(true);
    expect(settings.get("s1")?.interrupted).toBeUndefined();
  });

  it("clear removes the mark", () => {
    const { settings, marks } = make();
    marks.busy("s1", true);
    marks.boot(new Set());
    expect(marks.clear("s1")).toBe(true);
    expect(settings.get("s1")?.interrupted).toBeUndefined();
    expect(marks.clear("s1")).toBe(false);
  });
});
