// @module-tag contract
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCompactArchive, type CompactSource } from "./compact-archive.ts";
import { createSessionSettings } from "./session-settings.ts";

const setup = (archive = vi.fn(async () => {})) => {
  const settings = createSessionSettings();
  settings.set("src", { model: "m", permissionMode: "default", effort: "high" });
  const broadcast = vi.fn();
  const ca = createCompactArchive({ settings, saveSettings: (f) => f(), archive, broadcast, graceMs: 50 });
  const source = (working: boolean, state = "idle"): CompactSource => ({ id: "src", cwd: "/p", working: () => working, info: () => ({ state }) });
  /** A source whose state and background work the test changes. */
  const live = () => {
    const st = { working: true, state: "idle" };
    return { st, s: { id: "src", cwd: "/p", working: () => st.working, info: () => ({ state: st.state }) } as CompactSource };
  };
  const flagged = () => !!settings.get("src")?.archiveWhenIdle;
  const flush = () => vi.advanceTimersByTimeAsync(0);
  return { ca, archive, broadcast, source, live, flagged, flush };
};
const idle = (working?: true) => ({ part: { type: "session_state", state: "idle", ...(working && { working }) } });

describe("quick compact source session archive", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  it("archives an idle source without background work at once", async () => {
    const t = setup();
    expect(await t.ca.settle(t.source(false))).toBe("archived");
    expect(t.archive).toHaveBeenCalledTimes(1);
    expect(t.flagged()).toBe(false);
  });

  // GH-1449: a scheduled run without findings.
  it("later() archives after the grace period, unless the user sends a prompt first", async () => {
    const t = setup();
    t.ca.later(t.source(false));
    await vi.advanceTimersByTimeAsync(49);
    expect(t.archive).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(t.archive).toHaveBeenCalledTimes(1);
    t.ca.later(t.source(false));
    t.ca.cancel("src");
    await vi.advanceTimersByTimeAsync(50);
    expect(t.archive).toHaveBeenCalledTimes(1);
  });

  it("waits while a background task runs, archives once on the final idle", async () => {
    const t = setup();
    const { st, s } = t.live();
    expect(await t.ca.settle(s)).toBe("waiting");
    expect(t.flagged()).toBe(true);
    t.ca.observe(s, idle(true));
    t.ca.observe(s, { part: { type: "session_state", state: "running" } });
    await t.flush();
    expect(t.archive).not.toHaveBeenCalled();
    st.working = false;
    t.ca.observe(s, idle());
    t.ca.observe(s, idle());
    await t.flush();
    expect(t.archive).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(50);
    expect(t.archive).toHaveBeenCalledTimes(1);
    expect(t.flagged()).toBe(false);
    expect(t.broadcast).toHaveBeenCalledWith({ type: "sessions.changed" });
  });

  it("an inline task's report turn that starts right after its idle keeps the source until the final idle", async () => {
    const t = setup();
    const { st, s } = t.live();
    await t.ca.settle(s);
    // The inline run ended: idle without background work, then its notice starts the report turn.
    st.working = false;
    t.ca.observe(s, idle());
    await vi.advanceTimersByTimeAsync(2);
    st.state = "running";
    t.ca.observe(s, { part: { type: "session_state", state: "running" } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.archive).not.toHaveBeenCalled();
    expect(t.flagged()).toBe(true);
    // The report turn ends: the final idle archives after the grace period.
    st.state = "idle";
    t.ca.observe(s, idle());
    await vi.advanceTimersByTimeAsync(49);
    expect(t.archive).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(t.archive).toHaveBeenCalledTimes(1);
    expect(t.flagged()).toBe(false);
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
