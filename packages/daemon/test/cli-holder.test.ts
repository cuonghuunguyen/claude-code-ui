// @module-tag contract
// The CLI holder (docs/spec.md "CLI holder", ADR 0017): a real holder process and the e2e fake Claude CLI. A CLI outlives its daemon connection,
// a new connection reattaches to it with the turn window, and every end path (eof, closeAll, Grace) ends it.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SpawnedProcess } from "@anthropic-ai/claude-agent-sdk";
import { createHolderClient, lostCall, LOST_CALL, type HolderClient } from "../src/cli-holder-client.ts";
import { HOLDER_SCHEMA, holderFile, type HolderRecord } from "../src/cli-holder-proto.ts";
import { connect } from "node:net";

const FAKE = fileURLToPath(new URL("../../e2e/support/fake-claude-cli.mjs", import.meta.url));
let dir: string;
let gate: string;
const clients: HolderClient[] = [];

const record = (): HolderRecord => JSON.parse(readFileSync(holderFile(dir, "test", HOLDER_SCHEMA[1]), "utf8"));
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0), true;
  } catch {
    return false;
  }
};
const until = async (cond: () => boolean | Promise<boolean>, ms = 8000) => {
  const t0 = Date.now();
  while (!(await cond())) {
    if (Date.now() - t0 > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 25));
  }
};

/** A daemon's client; `env` reaches the holder it starts. */
const client = (idleCloseMinutes = 10, env: NodeJS.ProcessEnv = {}) => {
  const c = createHolderClient({ dir, build: "test", idleCloseMinutes, log: () => {}, env: { CLAUDE_UI_HOLDER_TICK_MS: "50", CLAUDE_UI_HOLDER_LINGER_MS: "300", ...env } });
  clients.push(c);
  return c;
};
const spawnOpts = (key: string) => ({ command: process.execPath, args: [FAKE, "--session-id", key], cwd: dir, env: { ...process.env, CLAUDE_CONFIG_DIR: undefined, FAKE_CLAUDE_GATE: gate }, signal: new AbortController().signal });

/** Lines a process wrote to its stdout, collected. */
const reader = (p: SpawnedProcess) => {
  const lines: Record<string, unknown>[] = [];
  let buf = "";
  p.stdout.on("data", (d: Buffer) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      lines.push(JSON.parse(buf.slice(0, i)));
      buf = buf.slice(i + 1);
    }
  });
  return lines;
};
const prompt = (p: SpawnedProcess, text = "hi", uuid = "u-1") => p.stdin.write(`${JSON.stringify({ type: "user", uuid, message: { role: "user", content: text }, parent_tool_use_id: null })}\n`);
const exitOf = (p: SpawnedProcess) => new Promise<number | null>((r) => p.once("exit", (code) => r(code)));
/** The holder's own `list` (attached CLIs too). */
const rawList = async (): Promise<{ key: string; pid: number; attached: boolean; state: string; uuids: string[] }[]> => {
  let rec: HolderRecord;
  try {
    rec = record();
  } catch {
    return [];
  }
  const answer = await new Promise<string>((res) => {
    const s = connect(rec.socket);
    let buf = "";
    s.on("data", (d) => (buf += d));
    s.on("close", () => res(buf));
    s.on("error", () => res(""));
    s.on("connect", () => s.write(`${JSON.stringify({ hello: { schema: HOLDER_SCHEMA, token: rec.token }, op: "list" })}\n`));
  });
  try {
    return JSON.parse(answer.split("\n")[0]!).list ?? [];
  } catch {
    return [];
  }
};
const cliPid = async (_c: HolderClient, key: string) => (await rawList()).find((x) => x.key === key)?.pid;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "holder-"));
  gate = join(dir, "gate");
  mkdirSync(gate);
});
afterEach(async () => {
  for (const c of clients.splice(0)) await c.closeAll();
  try {
    const pid = record().pid;
    await until(() => !alive(pid), 10_000).catch(() => process.kill(pid, "SIGKILL"));
  } catch {}
  rmSync(dir, { recursive: true, force: true });
});

describe("CLI holder", () => {
  it("a CLI outlives its daemon connection; a new daemon reattaches to the same CLI and gets the turn window", async () => {
    const a = client();
    const p = a.spawner("s1")(spawnOpts("s1"));
    const out = reader(p);
    prompt(p);
    await until(() => out.some((m) => m.type === "system"));
    const pid = (await cliPid(a, "s1"))!;
    expect(pid).toBeGreaterThan(0);
    // The daemon crashes: its connection goes without the eof line.
    (p as unknown as { sock: { destroy(): void } }).sock.destroy();
    await new Promise((r) => setTimeout(r, 200));
    expect(alive(pid)).toBe(true);

    const b = client();
    const held = (await b.left()).find((e) => e.key === "s1")!;
    expect(held).toMatchObject({ pid, state: "running", attached: false });
    expect(held.uuids).toContain("u-1");
    const q = b.spawner("s1", b.take("s1"))(spawnOpts("s1"));
    const out2 = reader(q);
    // Replayed: the echo of the prompt and the kept init line.
    await until(() => out2.some((m) => m.type === "user" && m.uuid === "u-1") && out2.some((m) => m.type === "system"));
    writeFileSync(join(gate, "next"), "");
    await until(() => out2.some((m) => m.type === "result"));
    expect(await cliPid(b, "s1")).toBe(pid);
  });

  it("isHeld: true while the holder keeps the CLI (it survives a restart), false for an unknown session and after the CLI ended", { tags: ["regression"] }, async () => {
    const a = client();
    expect(a.isHeld("s1")).toBe(false);
    const p = a.spawner("s1")(spawnOpts("s1"));
    const out = reader(p);
    prompt(p);
    await until(() => out.some((m) => m.type === "system"));
    expect(a.isHeld("s1")).toBe(true);
    expect(a.isHeld("other")).toBe(false);
    p.stdin.end();
    await exitOf(p);
    expect(a.isHeld("s1")).toBe(false);
  });

  it("an attach to a held session takes over its CLI from the older connection (a restarted daemon)", async () => {
    const a = client();
    const p = a.spawner("s2")(spawnOpts("s2"));
    reader(p);
    prompt(p);
    const pid = await (async () => (await until(async () => !!(await cliPid(a, "s2"))), (await cliPid(a, "s2"))!))();
    const firstExit = exitOf(p);
    const entry = (await rawList()).find((e) => e.key === "s2")!;
    const q = client().spawner("s2", { ...entry, build: "test", background: false, windowStart: 0, truncated: false, state: "running", rec: record() } as never)(spawnOpts("s2"));
    const out = reader(q);
    // The old connection is cut: its process reports an exit; the CLI runs on.
    await firstExit;
    expect(alive(pid)).toBe(true);
    writeFileSync(join(gate, "next"), "");
    await until(() => out.some((m) => m.type === "result"));
    expect(await cliPid(a, "s2")).toBe(pid);
  });

  it.each([["kill (POSIX)", 'p.kill("SIGTERM")'], ["stdin end (Windows)", "p.stdin.end()"]])("a daemon exit (update restart, exit 75) leaves the CLI: the SDK's exit hook (%s) is not forwarded", async (_label, hook) => {
    const script = join(dir, "exit75.ts");
    const clientSrc = fileURLToPath(new URL("../src/cli-holder-client.ts", import.meta.url));
    // As the SDK does: its process 'exit' hook calls kill("SIGTERM") on every process it spawned.
    writeFileSync(script, `import { createHolderClient } from ${JSON.stringify(clientSrc)};
const c = createHolderClient({ dir: ${JSON.stringify(dir)}, build: "test", idleCloseMinutes: 10, log: () => {}, env: { CLAUDE_UI_HOLDER_LINGER_MS: "300" } });
const p = c.spawner("x1")({ command: process.execPath, args: [${JSON.stringify(FAKE)}, "--session-id", "x1"], cwd: ${JSON.stringify(dir)}, env: { ...process.env, FAKE_CLAUDE_GATE: ${JSON.stringify(gate)} } });
process.on("exit", () => ${hook});
p.stdin.write(JSON.stringify({ type: "user", uuid: "u-1", message: { role: "user", content: "hi" }, parent_tool_use_id: null }) + "\\n");
p.stdout.once("data", () => setTimeout(() => process.exit(75), 100));
`);
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync(process.execPath, ["--import", "tsx", script], { timeout: 20_000 });
    expect(r.status).toBe(75);
    await new Promise((res) => setTimeout(res, 500));
    const e = (await rawList()).find((x) => x.key === "x1");
    expect(e && alive(e.pid)).toBe(true);
    // The child's own client is gone: this daemon ends the CLI it left (afterEach waits for the holder).
    await client().closeAll();
  });

  it("quit ends this daemon's CLIs the boot list found but no restore took yet, also with a turn window to replay", { tags: ["regression"] }, async () => {
    const a = client();
    const p = a.spawner("q1")(spawnOpts("q1"));
    const out = reader(p);
    prompt(p);
    // The turn has lines: the quit's attach gets them replayed and must not drop its eof line over them.
    await until(() => out.some((m) => m.type === "system"));
    const pid = (await cliPid(a, "q1"))!;
    (p as unknown as { sock: { destroy(): void } }).sock.destroy();
    await until(async () => (await rawList()).some((e) => e.key === "q1" && !e.attached));
    const b = client();
    expect((await b.left()).map((e) => e.key)).toEqual(["q1"]);
    await b.closeOwn();
    await until(() => !alive(pid));
  });

  it("stdin end (query close) ends the CLI and reports its exit", async () => {
    const p = client().spawner("s3")(spawnOpts("s3"));
    reader(p);
    const exited = exitOf(p);
    p.stdin.end();
    expect(await exited).toBe(0);
  });

  it("closeAll ends every CLI (quit)", async () => {
    const a = client();
    const p = a.spawner("s4")(spawnOpts("s4"));
    reader(p);
    prompt(p);
    await until(async () => !!(await cliPid(a, "s4")));
    const pid = (await cliPid(a, "s4"))!;
    (p as unknown as { sock: { destroy(): void } }).sock.destroy();
    await a.closeAll();
    await until(() => !alive(pid));
  });

  it("Grace: an unattached idle CLI ends after Idle close; a running turn holds it", async () => {
    // 0.01 min = 600 ms.
    const a = client(0.01);
    const run = a.spawner("s5")(spawnOpts("s5"));
    reader(run);
    prompt(run);
    const idle = a.spawner("s6")(spawnOpts("s6"));
    reader(idle);
    await until(async () => !!(await cliPid(a, "s5")) && !!(await cliPid(a, "s6")));
    const [pr, pi] = [(await cliPid(a, "s5"))!, (await cliPid(a, "s6"))!];
    for (const p of [run, idle]) (p as unknown as { sock: { destroy(): void } }).sock.destroy();
    await until(() => !alive(pi), 5000);
    expect(alive(pr)).toBe(true);
  });

  it("a daemon of another schema gets only the ready line; closeAll still works", async () => {
    const a = client();
    reader(a.spawner("s7")(spawnOpts("s7")));
    await until(async () => !!(await cliPid(a, "s7")));
    const rec = record();
    const answer = (op: object, schema: number[]) =>
      new Promise<string>((resolve) => {
        const s = connect(rec.socket);
        let buf = "";
        s.on("data", (d) => (buf += d));
        s.on("close", () => resolve(buf));
        s.on("connect", () => s.write(`${JSON.stringify({ hello: { schema, token: rec.token }, ...op })}\n`));
      });
    const ready = JSON.parse(await answer({ op: "list" }, [99, 99]));
    expect(ready.ready.schema).toEqual([...HOLDER_SCHEMA]);
    expect(ready.list).toBeUndefined();
    expect(JSON.parse(await answer({ op: "closeAll" }, [99, 99])).ok).toBe(true);
  });
});

describe("two daemons on one config dir", () => {
  it("a second daemon neither reattaches nor ends the CLIs the first one drives; a spawn of a driven session is refused", async () => {
    const a = client();
    const p = a.spawner("t1")(spawnOpts("t1"));
    reader(p);
    prompt(p);
    await until(async () => !!(await cliPid(a, "t1")));
    const pid = (await cliPid(a, "t1"))!;
    const b = client();
    expect((await b.left()).map((e) => e.key)).not.toContain("t1");
    const q = b.spawner("t1")(spawnOpts("t1"));
    expect(await exitOf(q)).toBe(1);
    await b.closeOwn();
    await new Promise((r) => setTimeout(r, 300));
    expect(alive(pid)).toBe(true);
    await a.closeOwn();
    await until(() => !alive(pid));
  });

  it("/clear rekeys the CLI: the old session's next spawn starts a CLI of its own", async () => {
    const a = client();
    const p = a.spawner("old")(spawnOpts("old"));
    reader(p);
    prompt(p);
    await until(async () => !!(await cliPid(a, "old")));
    const pid = (await cliPid(a, "old"))!;
    a.rekey("old", "heir");
    await until(async () => (await rawList()).some((e) => e.key === "heir" && e.pid === pid));
    const q = a.spawner("old")(spawnOpts("old"));
    reader(q);
    await until(async () => (await rawList()).some((e) => e.key === "old" && e.pid !== pid));
    expect(alive(pid)).toBe(true);
  });

  it("a holder that loses the socket race leaves the live holder's record and socket", async () => {
    const a = client();
    reader(a.spawner("r1")(spawnOpts("r1")));
    await until(async () => !!(await cliPid(a, "r1")));
    const rec = record();
    const { runHolder } = await import("../src/cli-holder.ts");
    let code: number | undefined;
    runHolder({ dir, build: "test", token: "other", log: () => {}, exit: (c) => (code = c) });
    await until(() => code !== undefined);
    expect(code).toBe(0);
    expect(record().token).toBe(rec.token);
    expect(alive(rec.pid)).toBe(true);
  });
});

describe("reattach proxy", () => {
  it("answers a replayed daemon tool call with the lost-call error; other MCP messages pass", () => {
    const call = JSON.stringify({ type: "control_request", request_id: "r1", request: { subtype: "mcp_message", server_name: "claude-ui", message: { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "worker_start" } } } });
    expect(JSON.parse(lostCall(call)!)).toEqual({ type: "control_response", response: { subtype: "success", request_id: "r1", response: { mcp_response: { jsonrpc: "2.0", id: 7, result: { content: [{ type: "text", text: LOST_CALL }], isError: true } } } } });
    const list = call.replace("tools/call", "tools/list");
    expect(lostCall(list)).toBeUndefined();
    expect(lostCall(JSON.stringify({ type: "assistant" }))).toBeUndefined();
  });
});
