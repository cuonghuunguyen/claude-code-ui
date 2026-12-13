// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { quickCompactOutcome } from "./quick-compact-outcome.ts";

const res = (id: string, more: object = {}) => ({ session: { id } as never, tokens: 1200, ...more });

describe("quick compact outcome", () => {
  it("in place: same tab, tokens toast, ignores source", () => {
    expect(quickCompactOutcome(res("a", { source: "archived" }), "a")).toEqual({ layout: "inPlace", toast: [{ key: "app.quickCompact.done", params: { n: 1200 } }] });
  });
  it("archived source: the new session takes its tab", () => {
    expect(quickCompactOutcome(res("b", { source: "archived" }), "a")).toEqual({ layout: "replace", toast: [{ key: "app.quickCompact.archived" }] });
  });
  it("source with a background task: split beside the new session", () => {
    expect(quickCompactOutcome(res("b", { source: "waiting" }), "a")).toEqual({ layout: "beside", toast: [{ key: "app.quickCompact.waiting" }] });
  });
  it("archive failed: new session opens, source tab stays; fallback reason comes first", () => {
    expect(quickCompactOutcome(res("b", { fallback: "old version" }), "a")).toEqual({ layout: "open", toast: [{ key: "app.quickCompact.fallback", params: { reason: "old version" } }, { key: "app.quickCompact.newSession" }] });
  });
});
