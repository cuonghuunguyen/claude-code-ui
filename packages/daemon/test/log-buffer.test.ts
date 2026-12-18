// @module-tag contract
// The daemon's log ring buffer (docs/spec.md "Assistant: debug and feedback"): keeps the last N console lines, passes every call through, restores console.
import { afterEach, describe, expect, it, vi } from "vitest";
import { acquireLogBuffer } from "../src/log-buffer.ts";

const original = { log: console.log, warn: console.warn, error: console.error };
afterEach(() => Object.assign(console, original));

describe("log buffer", () => {
  it("keeps the last lines of log, warn and error, still prints them, and restores console on release", () => {
    const out = vi.fn();
    console.log = console.warn = console.error = out;
    const before = { log: console.log, warn: console.warn, error: console.error };
    const buf = acquireLogBuffer(3);
    console.log("one", 1);
    console.warn("two");
    console.error("three", { a: 1 });
    console.log("four");
    expect(out).toHaveBeenCalledTimes(4);
    const lines = buf.lines();
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/warn two$/);
    expect(lines[1]).toMatch(/error three \{ a: 1 \}$/);
    expect(lines[2]).toMatch(/log four$/);
    expect(buf.lines(1)).toEqual([lines[2]]);
    buf.release();
    expect(console.log).toBe(before.log);
    expect(console.warn).toBe(before.warn);
    expect(console.error).toBe(before.error);
  });

  it("keeps a multi-line print as one entry per line and skips blank lines", () => {
    console.log = console.warn = console.error = vi.fn();
    const buf = acquireLogBuffer(10);
    console.log("a\n\nb\r\n\x1b[31mc\x1b[0m");
    expect(buf.lines().map((l) => l.replace(/^\S+ /, ""))).toEqual(["log a", "log b", "log c"]);
    buf.release();
  });

  it("is shared by daemons of one process: console is restored by the last release", () => {
    const a = acquireLogBuffer(5);
    const wrapped = console.log;
    const b = acquireLogBuffer(5);
    expect(console.log).toBe(wrapped);
    a.release();
    expect(console.log).toBe(wrapped);
    b.release();
    expect(console.log).toBe(original.log);
  });
});
