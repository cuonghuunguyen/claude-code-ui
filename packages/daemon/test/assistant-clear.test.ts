// @module-tag regression
// /clear in an Assistant session hands the conversation to a new session: it must stay an Assistant session (link copied), or it drops out of the list and runs as an ordinary one after a restart.
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import WebSocket from "ws";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type ListResult, type ServerMessage } from "@claude-ui/protocol";
import { createDaemon } from "../src/server.ts";
import { createSessionSettings } from "../src/session-settings.ts";
import { createSettings } from "../src/settings.ts";
import { clearQuery } from "./fake-query.ts";

const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const tmp = (p: string) => realpathSync(mkdtempSync(join(tmpdir(), p)));
const webRoot = tmp("r-web-"); writeFileSync(join(webRoot, "index.html"), "x");
const root = tmp("r-root-");
const assistantDir = join(tmp("r-cfg-"), "assistant");
const claudeDir = tmp("r-claude-"); mkdirSync(join(claudeDir, "sessions"));
const appSettings = createSettings();
const settingsFile = join(tmp("r-links-"), "sessions.json");
const daemon = createDaemon({ webRoot, roots: [root], token, assistantDir, claudeDir, appSettings, query: clearQuery as never,
  settingsFile, listCache: false, modelListWaitMs: 0,
  history: { listSessions: async () => [], getSessionInfo: async () => undefined, getSessionMessages: async () => [] } as never });
await new Promise<void>((r) => daemon.listen(0, "127.0.0.1", r));
const port = (daemon.address() as AddressInfo).port;
afterAll(() => void daemon.close());
const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
const inbox: ServerMessage[] = [];
ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
await new Promise((r) => ws.once("open", r));
afterAll(() => ws.close());
async function request(msg: object) {
  const reqId = randomUUID(); ws.send(JSON.stringify({ ...msg, reqId }));
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((r) => setTimeout(r, 5))) {
    const m = inbox.find((x) => (x.type === "reply" || x.type === "error") && (x as any).reqId === reqId);
    if (m) return m as any;
  }
  throw new Error("timed out");
}
it("/clear in an Assistant session keeps the heir an Assistant session", async () => {
  const c = await request({ type: "session.create", cwd: assistantDir });
  const id = c.result.session.id;
  await request({ type: "session.subscribe", sessionId: id });
  await request({ type: "session.prompt", sessionId: id, text: "hi" });
  await new Promise((r) => setTimeout(r, 300));
  await request({ type: "session.prompt", sessionId: id, text: "/clear" });
  await new Promise((r) => setTimeout(r, 800));
  const l = (await request({ type: "session.list" })).result as ListResult;
    const heirs = l.sessions.filter((s) => s.id !== id);
  expect(heirs.length).toBeGreaterThan(0);
  expect(heirs.every((s) => s.assistant)).toBe(true);
});
it("/clear hands the watch and the origin of a session to its heir", async () => {
  const c = await request({ type: "session.create", cwd: assistantDir });
  const id = c.result.session.id;
  await request({ type: "session.subscribe", sessionId: id });
  await request({ type: "session.prompt", sessionId: id, text: "hi" });
  await new Promise((r) => setTimeout(r, 300));
  // The file is shared by every daemon of the user: the daemon reads this link at its next access.
  createSessionSettings({ file: settingsFile }).set(id, { watchedBy: "some-assistant", assistantId: "some-assistant" });
  await request({ type: "session.prompt", sessionId: id, text: "/clear" });
  await new Promise((r) => setTimeout(r, 800));
  const l = (await request({ type: "session.list" })).result as ListResult;
  const heir = l.sessions.find((s) => s.id !== id && s.assistant && s.watchedBy === "some-assistant");
  expect(heir?.origin).toBe("assistant");
});
