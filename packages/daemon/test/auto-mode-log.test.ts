// @module-tag contract
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createDecisionLog, hashPolicy, logDir, readDecisionLog } from "../src/auto-mode-log.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "auto-mode-log-"));
import { decision } from "./auto-mode-fixtures.ts";

describe("decision log file", () => {
  it("lives in auto-mode-log of the config dir, not in auto-mode", () => {
    expect(logDir({ XDG_CONFIG_HOME: "/x" }).replace(/\\/g, "/")).toMatch(/\/x\/.*\/auto-mode-log$/);
  });

  it("appends one JSON line per record, file mode 0600 in a 0700 folder", async () => {
    const dir = join(tmp(), "d");
    const log = createDecisionLog({ dir });
    await log.append(decision());
    await log.append({ v: 1, kind: "label", at: "t", requestId: "r1", reply: "once" });
    const file = join(dir, "decisions.jsonl");
    const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines).toEqual([decision(), { v: 1, kind: "label", at: "t", requestId: "r1", reply: "once" }]);
    if (process.platform !== "win32") {
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(statSync(dir).mode & 0o777).toBe(0o700);
    }
  });

  it("rotates once to decisions.1.jsonl past the limit, replacing the older generation", async () => {
    const dir = tmp();
    const log = createDecisionLog({ dir, maxBytes: () => 1500 });
    for (let i = 0; i < 12; i++) await log.append(decision({ requestId: `r${i}` }));
    expect(existsSync(join(dir, "decisions.1.jsonl"))).toBe(true);
    expect(existsSync(join(dir, "decisions.2.jsonl"))).toBe(false);
    expect(statSync(join(dir, "decisions.jsonl")).size).toBeLessThanOrEqual(1500);
    const { decisions } = await readDecisionLog(dir);
    expect(decisions.length).toBeLessThan(12);
    expect(decisions.at(-1)!.requestId).toBe("r11");
  });

  it("writes nothing while off, and keeps what is there", async () => {
    const dir = tmp();
    let on = true;
    const log = createDecisionLog({ dir, enabled: () => on });
    await log.append(decision());
    on = false;
    await log.append(decision({ requestId: "r2" }));
    expect((await readDecisionLog(dir)).decisions.map((d) => d.requestId)).toEqual(["r1"]);
  });

  it("a write failure never rejects and is reported once an hour", async () => {
    const blocker = join(tmp(), "file");
    writeFileSync(blocker, "x"); // a file where the folder must go
    const onError = vi.fn();
    let now = 1_000_000;
    const log = createDecisionLog({ dir: blocker, onError, now: () => now });
    await expect(log.append(decision())).resolves.toBeUndefined();
    now += 10 * 60_000;
    await log.append(decision());
    expect(onError).toHaveBeenCalledTimes(1);
    now += 61 * 60_000;
    await log.append(decision());
    expect(onError).toHaveBeenCalledTimes(2);
  });
});

describe("readDecisionLog", () => {
  it("reads the rotated file first, skips malformed lines, keeps the latest label per request", async () => {
    expect(await readDecisionLog(join(tmp(), "none"))).toEqual({ decisions: [], labels: new Map() });
    const dir = tmp();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "decisions.1.jsonl"), `${JSON.stringify(decision({ requestId: "old" }))}\n`);
    writeFileSync(
      join(dir, "decisions.jsonl"),
      [JSON.stringify(decision()), "not json", JSON.stringify({ v: 1, kind: "label", at: "1", requestId: "r1", reply: "reject" }), JSON.stringify({ v: 1, kind: "label", at: "2", requestId: "r1", reply: "once" })].join("\n") + "\n",
    );
    const { decisions, labels } = await readDecisionLog(dir);
    expect(decisions.map((d) => d.requestId)).toEqual(["old", "r1"]);
    expect(labels.get("r1")?.reply).toBe("once");
  });

  it("hashes the policy to a stable 12-char hex", () => {
    expect(hashPolicy("a")).toMatch(/^[0-9a-f]{12}$/);
    expect(hashPolicy("a")).not.toBe(hashPolicy("b"));
  });
});
