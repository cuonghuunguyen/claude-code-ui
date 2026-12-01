// @module-tag contract
import { describe, expect, it, vi } from "vitest";
import { createCompactArchive, type CompactSource } from "./compact-archive.ts";
import { createSessionSettings } from "./session-settings.ts";

const setup = (archive = vi.fn(async () => {})) => {
  const settings = createSessionSettings();
  settings.set("src", { model: "m", permissionMode: "default", effort: "high" });
  const broadcast = vi.fn();
  const ca = createCompactArchive({ settings, saveSettings: (f) => f(), archive, broadcast });
  const source = (working: boolean, state = "idle"): CompactSource => ({ id: "src", cwd: "/p", working: () => working, info: () => ({ state }) });
  const flagged = () => !!settings.get("src")?.archiveWhenIdle;
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { ca, archive, broadcast, source, flagged, flush };
};
const idle = (working?: true) => ({ part: { type: "session_state", state: "idle", ...(working && { working }) } });

describe("quick compact source session archive", () => {
  it("archives an idle source without background work at once", async () => {
    const t = setup();
    expect(await t.ca.settle(t.source(false))).toBe("archived");
    expect(t.archive).toHaveBeenCalledTimes(1);
    expect(t.flagged()).toBe(false);
  });

  it("waits while a background task runs, archives once on the final idle", async () => {
    const t = setup();
    const s = t.source(true);
    expect(await t.ca.settle(s)).toBe("waiting");
    expect(t.flagged()).toBe(true);
    t.ca.observe(s, idle(true));
    t.ca.observe(s, { part: { type: "session_state", state: "running" } });
    await t.flush();
    expect(t.archive).not.toHaveBeenCalled();
    t.ca.observe(s, idle());
    t.ca.observe(s, idle());
    await t.flush();
    expect(t.archive).toHaveBeenCalledTimes(1);
    expect(t.flagged()).toBe(false);
    expect(t.broadcast).toHaveBeenCalledWith({ type: "sessions.changed" });
  });

  it("does not archive after the user resumed or archived the source", async () => {
    const t = setup();
    const s = t.source(true);
    await t.ca.settle(s);
    t.ca.cancel("src");
    expect(t.flagged()).toBe(false);
    t.ca.observe(s, idle());
    await t.flush();
    expect(t.archive).not.toHaveBeenCalled();
  });

  it("archives a flagged idle source when it is restored after a daemon restart", async () => {
    const t = setup();
    await t.ca.settle(t.source(true));
    t.ca.restored(t.source(true));
    await t.flush();
    expect(t.archive).not.toHaveBeenCalled();
    t.ca.restored(t.source(false));
    await t.flush();
    expect(t.archive).toHaveBeenCalledTimes(1);
  });

  it("reports a failed archive without failing the compact", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = setup(vi.fn(async () => Promise.reject(new Error("boom"))));
    expect(await t.ca.settle(t.source(false))).toBeUndefined();
    expect(t.flagged()).toBe(false);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
