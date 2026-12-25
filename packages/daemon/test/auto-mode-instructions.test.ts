// @module-tag regression
// An instruction file swapped between the "inside the project" check and the read (GH-1246): neither a file outside the project nor a FIFO is read.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/** `run`: called once, right before AGENTS.md is opened. `blocks`: a FIFO was about to be opened with flags that wait for a writer (thrown instead: the run would hang). */
const swap = vi.hoisted(() => ({ run: undefined as (() => void) | undefined, blocks: false }));
vi.mock("node:fs", async (orig) => {
  const fs = await orig<typeof import("node:fs")>();
  const openSync: typeof fs.openSync = (path, flags, mode) => {
    if (basename(String(path)) === "AGENTS.md") {
      const run = swap.run;
      swap.run = undefined;
      run?.();
      if (fs.lstatSync(path).isFIFO() && !(Number(flags) & fs.constants.O_NONBLOCK)) {
        swap.blocks = true;
        throw new Error("would block");
      }
    }
    return fs.openSync(path, flags, mode);
  };
  return { ...fs, openSync, default: { ...fs, openSync } };
});
const { readProjectInstructions } = await import("../src/auto-mode-instructions.ts");

const base = mkdtempSync(join(tmpdir(), "auto-swap-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));
beforeEach(() => Object.assign(swap, { run: undefined, blocks: false }));
const proj = (name: string) => {
  const d = join(base, name);
  mkdirSync(join(d, ".git"), { recursive: true });
  writeFileSync(join(d, "AGENTS.md"), "inside");
  return d;
};

describe.skipIf(process.platform === "win32")("an instruction file swapped after the check", () => {
  it("for a symlink out of the project is not read", () => {
    const d = proj("link");
    const file = join(d, "AGENTS.md");
    writeFileSync(join(base, "secret.txt"), "TOP-SECRET");
    const run = vi.fn(() => (rmSync(file), symlinkSync(join(base, "secret.txt"), file)));
    swap.run = run;
    expect(readProjectInstructions(d)).toBe("");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("for a FIFO is neither waited for nor read", () => {
    const d = proj("fifo");
    const run = vi.fn(() => (execFileSync("mkfifo", [join(base, "f")]), renameSync(join(base, "f"), join(d, "AGENTS.md"))));
    swap.run = run;
    expect(readProjectInstructions(d)).toBe("");
    expect(run).toHaveBeenCalledTimes(1);
    expect(swap.blocks).toBe(false);
  });
});
