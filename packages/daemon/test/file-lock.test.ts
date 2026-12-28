// @module-tag user-visible
// GH-1448: daemons of one user claim a Scheduled run under this lock; two holders at once = a task runs twice.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { describe, expect, it } from "vitest";
import { createFileLock } from "../src/file-lock.ts";

const lockFile = () => join(mkdtempSync(join(tmpdir(), "lock-")), "a.lock");
/** A thread that takes the lock `n` times and reports whether another holder was inside at the same time. */
const contender = (file: string, n: number) =>
  new Promise<number>((done, fail) => {
    const w = new Worker(
      `const { parentPort, workerData } = require("node:worker_threads");
       const { openSync, closeSync, rmSync } = require("node:fs");
       (async () => {
         const { createFileLock } = await import(workerData.module);
         const lock = createFileLock(workerData.file);
         let overlaps = 0;
         for (let i = 0; i < workerData.n; i++)
           await lock(() => {
             try { closeSync(openSync(workerData.file + ".inside", "wx")); } catch { overlaps++; return; }
             const until = Date.now() + 2;
             while (Date.now() < until);
             rmSync(workerData.file + ".inside");
           });
         parentPort.postMessage(overlaps);
       })();`,
      { eval: true, workerData: { file, n, module: new URL("../src/file-lock.ts", import.meta.url).href } },
    );
    w.once("message", done).once("error", fail);
  });

describe("file lock", { timeout: 30_000 }, () => {
  it("never lets two holders of one file overlap", async () => {
    const file = lockFile();
    expect(await Promise.all([contender(file, 25), contender(file, 25)])).toEqual([0, 0]);
  });

  it("takes over the lock of a process that no longer runs, one waiter at a time", async () => {
    const file = lockFile();
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    writeFileSync(file, JSON.stringify({ pid: dead, at: Date.now(), token: "gone" }));
    expect(await Promise.all([contender(file, 3), contender(file, 3)])).toEqual([0, 0]);
    expect(existsSync(file)).toBe(false);
    expect(existsSync(`${file}.break`)).toBe(false);
  });
});
