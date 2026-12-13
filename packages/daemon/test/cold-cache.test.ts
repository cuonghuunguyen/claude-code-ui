// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { coldOffer, type ColdFacts } from "../src/cold-cache.ts";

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
