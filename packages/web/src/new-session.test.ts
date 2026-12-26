// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { defaultDraftCwd, isEngineStartError } from "./new-session.ts";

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

it("a Codex start error is an engine start error", () => {
  for (const code of ["codex_missing", "codex_old", "codex_failed", "codex_signed_out"]) expect(isEngineStartError(code)).toBe(true);
  expect(isEngineStartError("other")).toBe(false);
});
