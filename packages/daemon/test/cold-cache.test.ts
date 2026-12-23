// @module-tag user-visible
import { describe, expect, it, vi } from "vitest";
import { coldDecide, coldOffer, skipsColdCheck, type ColdBase, type ColdFacts } from "../src/cold-cache.ts";

const HOUR = 3_600_000;
const now = 10 * HOUR;
const cold: ColdFacts = { inPlace: true, idleSince: now - HOUR - 1, lifetimeMs: HOUR, usage: { totalTokens: 150_000, maxTokens: 200_000, percentage: 75 }, window: 200_000, boundary: false, coordinator: false };

describe("coldOffer", () => {
  it("offers with the tokens and the digest cap when every condition holds", () => {
    expect(coldOffer(cold, now)).toEqual({ tokens: 150_000, cap: 60_000 });
  });
  it.each([
    ["no in place", { inPlace: false }],
    ["busy", { block: "Turn running" }],
    ["warm cache", { idleSince: now - HOUR }],
    ["unknown idle time", { idleSince: undefined }],
    ["unknown lifetime", { lifetimeMs: undefined }],
    ["a boundary since the last prompt", { boundary: true }],
    ["a coordinator with workers", { coordinator: true }],
  ] as [string, Partial<ColdFacts>][])("no offer: %s", (_n, patch) => {
    expect(coldOffer({ ...cold, ...patch }, now)).toHaveProperty("no");
  });
  it("a context under 70 % is offered too", () => {
    expect(coldOffer({ ...cold, usage: { totalTokens: 10_000, maxTokens: 200_000, percentage: 5 } }, now)).toEqual({ tokens: 10_000, cap: 10_000 });
  });
  it("the estimate never exceeds the context now", () => {
    expect(coldOffer({ ...cold, usage: { totalTokens: 20_000, maxTokens: 200_000, percentage: 75 } }, now)).toEqual({ tokens: 20_000, cap: 20_000 });
  });
  it("a 5-minute account is cold after 5 minutes", () => {
    const f = { ...cold, lifetimeMs: 300_000, idleSince: now - 300_001 };
    expect(coldOffer(f, now)).toHaveProperty("tokens");
  });
  it("force skips the cold time and the usage checks, not the busy ones", () => {
    const warm = { ...cold, idleSince: now, usage: { totalTokens: 10, maxTokens: 200_000, percentage: 1 } };
    expect(coldOffer(warm, now, true)).toHaveProperty("tokens");
    expect(coldOffer({ ...warm, block: "Turn running" }, now, true)).toHaveProperty("no");
  });
});

describe("coldDecide", () => {
  const { inPlace, lifetimeMs: _l, window: _w, ...rest } = cold;
  const base: ColdBase = { ...rest, canInPlace: inPlace };
  const engineOf = (lifetimeMs = HOUR) => vi.fn(async () => ({ lifetimeMs, window: 200_000 }));
  it("a warm session never asks the Engine", async () => {
    const engine = engineOf();
    expect(await coldDecide({ ...base, idleSince: now - 60_000 }, engine, now, false, undefined)).toHaveProperty("no");
    expect(engine).not.toHaveBeenCalled();
  });
  it("busy, no usage or a boundary never ask the Engine", async () => {
    const engine = engineOf();
    expect(await coldDecide({ ...base, block: "Turn running" }, engine, now, false, undefined)).toEqual({ no: "Turn running" });
    expect(await coldDecide({ ...base, usage: undefined }, engine, now, false, undefined)).toEqual({ no: "no context usage" });
    expect(await coldDecide({ ...base, boundary: true }, engine, now, false, undefined)).toHaveProperty("no");
    expect(engine).not.toHaveBeenCalled();
  });
  it("past the shortest lifetime the Engine decides: a 1 hour lifetime keeps a 10-minute idle session warm", async () => {
    const engine = engineOf();
    expect(await coldDecide({ ...base, idleSince: now - 600_000 }, engine, now, false, undefined)).toEqual({ no: "cache warm" });
    expect(engine).toHaveBeenCalledTimes(1);
  });
  it("cold under the Engine's lifetime offers with its window", async () => {
    expect(await coldDecide({ ...base, idleSince: now - HOUR - 1 }, engineOf(), now, false, undefined)).toEqual({ tokens: 150_000, cap: 60_000 });
  });
  it("no Engine info: not in place", async () => {
    expect(await coldDecide(base, async () => undefined, now, false, undefined)).toEqual({ no: "not in place" });
  });
});

describe("skipsColdCheck", { tags: ["regression"] }, () => {
  it.each(["/compact", "/compact keep the API notes", " /clear", "/summarize", "/model opus", "/undo"])("skipped: %s", (text) => {
    expect(skipsColdCheck(text)).toBe(true);
  });
  it.each(["fix the bug", "/my-skill run", "/compactor", "please /compact", "/review-pr 12"])("checked: %s", (text) => {
    expect(skipsColdCheck(text)).toBe(false);
  });
});
