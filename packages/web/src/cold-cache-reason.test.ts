// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { COLD_REASON_KEYS, coldReason } from "./cold-cache-reason.ts";
import { LOCALES } from "./i18n.ts";

describe("coldReason", () => {
  it("a known daemon reason maps to its key", () => {
    expect(coldReason("Turn running")).toEqual({ key: "app.quickCompact.turnRunning" });
    expect(coldReason("Open in a terminal CLI")).toEqual({ key: "app.coldCache.reason.terminal" });
  });
  it("In place not possible keeps its detail as a parameter", () => {
    expect(coldReason("In place not possible: old database")).toEqual({ key: "app.coldCache.reason.inPlace", params: { reason: "old database" } });
  });
  it("an unknown reason stays as written", () => {
    expect(coldReason("EIO: read failed")).toBeUndefined();
  });
  it("every mapped key exists in English", () => {
    for (const key of [...Object.values(COLD_REASON_KEYS), "app.coldCache.reason.inPlace"]) expect(Object.hasOwn(LOCALES.en.messages, key), key).toBe(true);
  });
});
