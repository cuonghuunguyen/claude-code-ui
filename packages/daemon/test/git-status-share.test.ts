// @module-tag user-visible
// @module-tag regression
// GH-1114: git.diff shares the same way, with or without `exact`; a git write request between two reads never lets the later read join the earlier one.
// git.status requests for one folder that arrive while its read runs share that read (one set of git processes, not one per request).
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL } from "@claude-ui/protocol";

let release: () => void = () => {};
const gitStatus = vi.fn(() => new Promise((r) => (release = () => r({ branch: "main", added: 1, removed: 0 }))));
const pendingDiffs: (() => void)[] = [];
const releaseDiff = () => pendingDiffs.splice(0).forEach((f) => f());
const gitDiff = vi.fn(() => new Promise((r) => pendingDiffs.push(() => r({ prefix: "", files: [] }))));
vi.mock("../src/git.ts", async (orig) => ({ ...(await orig<typeof import("../src/git.ts")>()), gitStatus, gitDiff }));
const { createDaemon } = await import("../src/server.ts");
const { fakeQuery } = await import("./fake-query.ts");

const webRoot = mkdtempSync(join(tmpdir(), "web-"));
writeFileSync(join(webRoot, "index.html"), "<h1>app</h1>");
const repo = realpathSync(mkdtempSync(join(tmpdir(), "repo-")));
execFileSync("git", ["init", "-q"], { cwd: repo });
const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const http = createDaemon({ webRoot, roots: [webRoot, repo], query: fakeQuery as never, token, history: { listSessions: (async () => []) as never, getSessionInfo: (async () => undefined) as never, getSessionMessages: (async () => []) as never } });
await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
const { port } = http.address() as AddressInfo;
afterAll(() => void http.close());

it("git.status requests for one folder while its read runs share it; a request after it ends reads again", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
  const replies = new Map<string, unknown>();
  ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    if (m.reqId) replies.set(m.reqId, m);
  });
  await new Promise((r) => ws.once("open", r));
  const ask = (reqId: string) => ws.send(JSON.stringify({ type: "git.status", cwd: webRoot, reqId }));
  const reply = (reqId: string) => vi.waitFor(() => replies.get(reqId) ?? Promise.reject(new Error("no reply")));
  ["a", "b", "c"].forEach(ask);
  await vi.waitFor(() => expect(gitStatus).toHaveBeenCalledTimes(1));
  await new Promise((r) => setTimeout(r, 50));
  expect(gitStatus).toHaveBeenCalledTimes(1);
  release();
  for (const id of ["a", "b", "c"]) expect(await reply(id)).toMatchObject({ type: "reply", result: { status: { branch: "main", added: 1 } } });
  ask("d");
  await vi.waitFor(() => expect(gitStatus).toHaveBeenCalledTimes(2));
  release();
  expect(await reply("d")).toMatchObject({ type: "reply" });
  ws.close();
});

it("git.diff requests for one folder share one read (exact or not); a write request in between, or another base, starts a new read", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
  const replies = new Map<string, unknown>();
  ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    if (m.reqId) replies.set(m.reqId, m);
  });
  await new Promise((r) => ws.once("open", r));
  const ask = (msg: object) => ws.send(JSON.stringify({ cwd: repo, ...msg }));
  const reply = (reqId: string) => vi.waitFor(() => replies.get(reqId) ?? Promise.reject(new Error("no reply")));
  const settle = () => new Promise((r) => setTimeout(r, 50));
  gitDiff.mockClear();
  ask({ type: "git.diff", base: "head", reqId: "a" });
  ask({ type: "git.diff", base: "head", exact: true, reqId: "b" });
  await vi.waitFor(() => expect(gitDiff).toHaveBeenCalledTimes(1));
  await settle();
  expect(gitDiff).toHaveBeenCalledTimes(1);
  // A write request (refused before git runs: bad_request) still drops the share: the next read never joins the pre-write one.
  ask({ type: "git.fetch", defaultRemote: "yes", reqId: "w" });
  expect(await reply("w")).toMatchObject({ type: "error", code: "bad_request" });
  ask({ type: "git.diff", base: "head", reqId: "c" });
  await vi.waitFor(() => expect(gitDiff).toHaveBeenCalledTimes(2));
  ask({ type: "git.diff", base: "branch", reqId: "d" });
  await vi.waitFor(() => expect(gitDiff).toHaveBeenCalledTimes(3));
  releaseDiff();
  for (const id of ["a", "b", "c", "d"]) expect(await reply(id)).toMatchObject({ type: "reply", result: { diff: { files: [] } } });
  ws.close();
});

it("a file write through the daemon, a watched file change or a fresh request means the next git.diff never joins a read that started before", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
  const replies = new Map<string, unknown>();
  ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    replies.set(m.reqId ?? `${m.type}`, m);
  });
  await new Promise((r) => ws.once("open", r));
  const file = join(repo, "f.txt");
  writeFileSync(file, "one");
  const ask = (msg: object) => ws.send(JSON.stringify({ cwd: repo, ...msg }));
  const reply = (reqId: string) => vi.waitFor(() => replies.get(reqId) ?? Promise.reject(new Error("no reply")));
  gitDiff.mockClear();
  ask({ type: "git.diff", base: "head", reqId: "a" });
  await vi.waitFor(() => expect(gitDiff).toHaveBeenCalledTimes(1));
  ask({ type: "fs.write", path: file, content: "two", reqId: "w" });
  expect(await reply("w")).toMatchObject({ type: "reply" });
  ask({ type: "git.diff", base: "head", reqId: "b" });
  await vi.waitFor(() => expect(gitDiff).toHaveBeenCalledTimes(2));
  // The watched file changes outside the daemon: the change event drops the share before the client asks again.
  ask({ type: "fs.watch", paths: [file], reqId: "watch" });
  await reply("watch");
  utimesSync(file, new Date(), new Date(Date.now() + 5000));
  await vi.waitFor(() => expect(replies.get("fs.changed")).toBeDefined(), { timeout: 5000 });
  ask({ type: "git.diff", base: "head", reqId: "c" });
  await vi.waitFor(() => expect(gitDiff).toHaveBeenCalledTimes(3));
  ask({ type: "git.diff", base: "head", fresh: true, reqId: "d" });
  await vi.waitFor(() => expect(gitDiff).toHaveBeenCalledTimes(4));
  releaseDiff();
  for (const id of ["a", "b", "c", "d"]) expect(await reply(id)).toMatchObject({ type: "reply" });
  ws.close();
});
