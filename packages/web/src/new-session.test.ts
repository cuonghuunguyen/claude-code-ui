// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { assistantPick, defaultDraftCwd } from "./new-session.ts";

const A = "/cfg/assistant";
const startable = ["/p/x", "/p/y", A];

describe("defaultDraftCwd (generic New session never starts in the Assistant folder)", () => {
  it("an explicit folder wins, also the Assistant folder from its own + button", () => {
    expect(defaultDraftCwd({ cwd: A, startable, assistantCwd: A })).toBe(A);
    expect(defaultDraftCwd({ cwd: "/p/y", activeCwd: "/p/x", startable, assistantCwd: A })).toBe("/p/y");
  });
  it("an active Assistant session is no default; the draft's previous Assistant folder is dropped", () => {
    expect(defaultDraftCwd({ activeCwd: A, startable, assistantCwd: A })).toBeUndefined();
    expect(defaultDraftCwd({ startable, assistantCwd: A, current: A })).toBeUndefined();
    expect(defaultDraftCwd({ activeCwd: A, startable, assistantCwd: A, current: "/p/x" })).toBe("/p/x");
  });
  it("the active project session's folder is the default, else the current one", () => {
    expect(defaultDraftCwd({ activeCwd: "/p/y", startable, assistantCwd: A, current: "/p/x" })).toBe("/p/y");
    expect(defaultDraftCwd({ startable, assistantCwd: A, current: "/p/x" })).toBe("/p/x");
  });
});

describe("assistantPick (the Assistant runs on Claude only)", () => {
  it("forces Claude and drops a model and effort picked for another Engine", () => {
    expect(assistantPick({ engine: "opencode", model: "deepseek/deepseek-v4-flash", effort: "high", mode: "default" })).toEqual({ engine: "claude", model: undefined, effort: undefined, mode: "default" });
  });
  it("keeps the model and effort picked on Claude or not picked at all", () => {
    expect(assistantPick({ model: "sonnet", effort: "low" })).toEqual({ engine: "claude", model: "sonnet", effort: "low" });
    expect(assistantPick({ engine: "claude", model: "opus" })).toEqual({ engine: "claude", model: "opus" });
  });
});
