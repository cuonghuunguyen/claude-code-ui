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
const spawnOpts = (key: string) => ({ command: process.execPath, args: [FAKE, "--session-id", key], cwd: dir, env: { ...process.env, FAKE_CLAUDE_GATE: gate }, signal: new AbortController().signal });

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
const cliPid = async (c: HolderClient, key: string) => {
  // The holder's own list, as a reattaching daemon reads it.
  const fresh = client();
  const e = (await fresh.left()).find((x) => x.key === key);
  return e?.pid;
};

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

  it("a second spawn of a held session attaches to its CLI; the newest connection takes over", async () => {
    const a = client();
    const p = a.spawner("s2")(spawnOpts("s2"));
    reader(p);
    prompt(p);
    const pid = await (async () => (await until(async () => !!(await cliPid(a, "s2"))), (await cliPid(a, "s2"))!))();
    const firstExit = exitOf(p);
    const q = client().spawner("s2")(spawnOpts("s2"));
    const out = reader(q);
    // The old connection is cut: its process reports an exit; the CLI runs on.
    await firstExit;
    expect(alive(pid)).toBe(true);
    writeFileSync(join(gate, "next"), "");
    await until(() => out.some((m) => m.type === "result"));
    expect(await cliPid(a, "s2")).toBe(pid);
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

describe("reattach proxy", () => {
  it("answers a replayed daemon tool call with the lost-call error; other MCP messages pass", () => {
    const call = JSON.stringify({ type: "control_request", request_id: "r1", request: { subtype: "mcp_message", server_name: "claude-ui", message: { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "worker_start" } } } });
    expect(JSON.parse(lostCall(call)!)).toEqual({ type: "control_response", response: { subtype: "success", request_id: "r1", response: { mcp_response: { jsonrpc: "2.0", id: 7, result: { content: [{ type: "text", text: LOST_CALL }], isError: true } } } } });
    const list = call.replace("tools/call", "tools/list");
    expect(lostCall(list)).toBeUndefined();
    expect(lostCall(JSON.stringify({ type: "assistant" }))).toBeUndefined();
  });
});
