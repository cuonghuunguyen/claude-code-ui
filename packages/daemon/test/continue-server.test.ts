// @module-tag user-visible
import { mkdtempSync, realpathSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { Part, ServerMessage, SessionListItem } from "@claude-ui/protocol";
import { HANDOFF_TAG, TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL } from "@claude-ui/protocol";
import { createDaemon } from "../src/server.ts";
import { createSettings } from "../src/settings.ts";
import { createUploads } from "../src/uploads.ts";
import { HANDOFF_SECTIONS } from "../src/handoff.ts";
import { createSessionSettings } from "../src/session-settings.ts";
import { fakeQuery, interruptQuery } from "./fake-query.ts";

const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const servers: { close(): unknown }[] = [];
afterAll(() => servers.forEach((s) => s.close()));
vi.spyOn(console, "log").mockImplementation(() => {});

async function harness(query: unknown, dir = realpathSync(mkdtempSync(join(tmpdir(), "cont-")))) {
  const settingsFile = join(dir, "sessions.json");
  const uploadDir = join(dir, "uploads");
  const uploads = createUploads({ dir: uploadDir });
  const http = createDaemon({ webRoot: dir, roots: [dir], query: query as never, token, appSettings: createSettings({ file: join(dir, "settings.json") }), uploadDir, settingsFile });
  servers.push(http);
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const port = (http.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once("open", r));
  const request = async (msg: object) => {
    const reqId = Math.random().toString(36);
    ws.send(JSON.stringify({ ...msg, reqId }));
    return vi.waitFor(() => inbox.find((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId) ?? Promise.reject(new Error("no reply")), { timeout: 5000 }) as unknown as Promise<{ type: string; result?: any; code?: string }>;
  };
  const session = async () => {
    const id = ((await request({ type: "session.create", cwd: dir })).result as any).session.id as string;
    await request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    return id;
  };
  const userTexts = (id: string) => inbox.filter((m: any) => m.type === "event" && m.sessionId === id).map((m: any) => m.part as Part).filter((p) => p.type === "user_text").map((p: any) => p.text as string);
  const listed = async (id: string) => ((await request({ type: "session.list" })).result as { sessions: SessionListItem[] }).sessions.find((s) => s.id === id);
  return { dir, uploads, request, session, userTexts, listed, settingsFile };
}

describe("Continue on another Side in the daemon", { timeout: 20_000 }, () => {
  it("handoff turn, busy refusal, link and export", async () => {
    const h = await harness(fakeQuery);
    const id = await h.session();
    const res = await h.request({ type: "session.handoff", sessionId: id, to: "SSH: box" });
    expect(res.type, "handoff reply").toBe("reply");
    const hid = res.result.id as string;
    await vi.waitFor(() => expect(h.userTexts(id).length).toBeGreaterThan(0), { timeout: 5000 });
    const text = h.userTexts(id)[0]!;
    const lines = text.split("\n");
    expect.soft(HANDOFF_TAG.exec(lines[0]!)?.[1], "tag line carries the id").toBe(hid);
    expect.soft(lines.filter((l) => l.startsWith("## ")), "fixed sections in order").toEqual(HANDOFF_SECTIONS.map((x) => `## ${x}`));
    expect.soft(text, "target named").toContain("SSH: box");

    // The link survives a re-read of the settings file and shows in session.list.
    const to = { sessionId: "abc", side: "ssh:box", sideLabel: "SSH: box", cwd: "/w", title: "T", at: 5 };
    expect.soft((await h.request({ type: "session.continued", sessionId: id, handoffId: hid, to })).type, "link saved").toBe("reply");
    expect.soft((await h.listed(id))?.continuedTo?.[hid], "list shows link").toEqual(to);
    expect.soft(createSessionSettings({ file: h.settingsFile }).get(id)?.continuedTo?.[hid], "link persisted").toEqual(to);
    expect.soft((await h.request({ type: "session.continued", sessionId: id, handoffId: "nope", to })).code, "bad id refused").toBe("bad_request");

    // uploads.export: inside the session folder only.
    const inside = h.uploads.store(id, "a.txt", Buffer.from("hello"));
    const outside = join(h.dir, "secret.txt");
    writeFileSync(outside, "x");
    const link = join(h.uploads.parent, id, "link.txt");
    symlinkSync(outside, link);
    const ex = await h.request({ type: "uploads.export", sessionId: id, paths: [inside, outside, link, join(h.uploads.parent, id, "gone.txt")] });
    expect.soft(ex.result.files.map((f: any) => [f.name, Buffer.from(f.data, "base64").toString()]), "inside file exported").toEqual([["a.txt", "hello"]]);
    expect.soft(ex.result.skipped.map((s: any) => s.why), "others skipped").toEqual(["outside", "outside", "missing"]);
  });

  it("session.handoff on a running session fails with session_busy", async () => {
    const h = await harness(interruptQuery);
    const id = await h.session();
    await h.request({ type: "session.prompt", sessionId: id, text: "work" });
    await vi.waitFor(async () => expect(((await h.request({ type: "session.list" })).result as any).sessions.find((s: any) => s.id === id).state).toBe("running"), { timeout: 5000 });
    const res = await h.request({ type: "session.handoff", sessionId: id });
    expect(res.code).toBe("session_busy");
  });
});
