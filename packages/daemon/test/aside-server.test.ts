// @module-tag user-visible
// Aside (docs/spec.md "Aside"): daemon side of /btw, Keep as session and the cleanup of leftovers.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type ServerMessage } from "@claude-ui/protocol";
import { transcriptFile } from "../src/claude-catalogue.ts";
import { createDaemon } from "../src/server.ts";
import { aborts, calls, closedQueries, fakeQuery, history as chain, inputs, permissionQuery } from "./fake-query.ts";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { vi } from "vitest";
import { createKeepAwake } from "../src/keep-awake.ts";
import { createSettings } from "../src/settings.ts";
import { createSessionSettings } from "../src/session-settings.ts";

const webRoot = realpathSync(mkdtempSync(join(tmpdir(), "as-web-")));
writeFileSync(join(webRoot, "index.html"), "<h1>app</h1>");
const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const OWNER = "00000000-0000-4000-8000-0000000000a1";
const lastAssistant = (chain as { type: string; uuid: string }[]).filter((m) => m.type === "assistant").at(-1)!.uuid;

/** fakeQuery whose close() also ends the wait for the next prompt (else Session.close() waits its 5 s cap). */
function closableQuery({ prompt, options }: Parameters<typeof fakeQuery>[0]) {
  const it = prompt[Symbol.asyncIterator]();
  let stop = () => {};
  const stopped = new Promise<IteratorResult<never>>((r) => (stop = () => r({ done: true, value: undefined as never })));
  const wrapped = { [Symbol.asyncIterator]: () => ({ next: () => Promise.race([it.next(), stopped]), return: async () => ({ done: true as const, value: undefined as never }) }) };
  const q = fakeQuery({ prompt: wrapped as never, options });
  const close = q.close;
  q.close = () => (stop(), close());
  return q;
}

/**
 * permissionQuery whose close() also aborts the open permission wait, as the real SDK does. Without it the query sits in canUseTool
 * and Session.close() waits its 5 s cap for it to end.
 */
function closablePermissionQuery(a: Parameters<typeof permissionQuery>[0]) {
  const q = permissionQuery(a);
  const close = q.close;
  q.close = () => (aborts.forEach((c) => c.abort()), close());
  return q;
}

type Fork = { id: string; upTo?: string; title?: string; dir?: string };
let open: { close(): void }[] = [];
afterEach(() => (open.forEach((o) => o.close()), (open = [])));

/** A daemon over a fake SDK history: `owner` has a transcript (`messages`); forkSession adds a transcript copy. */
async function start({ messages = chain, projectsDir = mkdtempSync(join(tmpdir(), "as-proj-")), settingsFile = join(mkdtempSync(join(tmpdir(), "as-cfg-")), "sessions.json"), idleCloseMs = 0, asideSweepMs = undefined as number | undefined, listen = true, seed = {} as Record<string, object>, extra = {} as Record<string, unknown> } = {}) {
  const forks: Fork[] = [];
  const deleted: string[] = [];
  /** Holds the owner's transcript read: a test keeps a quick compact in its digest phase. */
  const gate: { p?: Promise<void> } = {};
  const transcripts = new Map<string, { messages: unknown[]; summary: string }>([[OWNER, { messages: messages as never[], summary: "owner" }]]);
  if (Object.keys(seed).length) writeFileSync(settingsFile, JSON.stringify(seed));
  for (const id of Object.keys(seed)) transcripts.set(id, { messages: messages as never[], summary: "leftover" });
  const d = createDaemon({
    webRoot,
    token,
    roots: [webRoot],
    query: closableQuery as never,
    settingsFile,
    projectsDir,
    idleCloseMs,
    asideSweepMs,
    listCache: false,
    modelListWaitMs: 0,
    history: {
      listSessions: (async () => [...transcripts].map(([sessionId, t]) => ({ sessionId, cwd: webRoot, summary: t.summary, lastModified: 1 }))) as never,
      getSessionInfo: (async (sid: string) => (transcripts.has(sid) ? { sessionId: sid, cwd: webRoot, summary: transcripts.get(sid)!.summary } : undefined)) as never,
      getSessionMessages: (async (sid: string) => (sid === OWNER && gate.p && (await gate.p), transcripts.get(sid)?.messages ?? [])) as never,
      forkSession: (async (id: string, o: { upToMessageId?: string; title?: string; dir?: string }) => {
        const sessionId = randomUUID();
        forks.push({ id, upTo: o.upToMessageId, title: o.title, dir: o.dir });
        transcripts.set(sessionId, { messages: transcripts.get(id)!.messages, summary: o.title ?? "" });
        return { sessionId };
      }) as never,
      deleteSession: (async (sid: string) => void (deleted.push(sid), transcripts.delete(sid))) as never,
      // Quick compact writes the new transcript itself, then names it: the fake store learns it here.
      renameSession: (async (sid: string, title: string) => void transcripts.set(sid, { messages: messages as never[], summary: title })) as never,
    },
    ...extra,
  });
  open.push(d);
  // listen: false stands for a --side daemon, which has no port of its own.
  if (!listen) return { d, settingsFile, deleted } as never;
  await new Promise<void>((r) => d.listen(0, "127.0.0.1", r));
  const port = (d.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${port}` });
  open.push(ws);
  const inbox: ServerMessage[] = [];
  ws.on("message", (m) => inbox.push(JSON.parse(String(m))));
  await new Promise((r) => ws.once("open", r));
  const request = async (msg: object) => {
    const reqId = randomUUID();
    ws.send(JSON.stringify({ ...msg, reqId }));
    for (;;) {
      const m = inbox.find((x) => (x.type === "reply" || x.type === "error") && (x as { reqId?: string }).reqId === reqId);
      if (m) return m as { type: string; result?: any; code?: string };
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  const ids = async () => ((await request({ type: "session.list" })).result.sessions as { id: string }[]).map((s) => s.id);
  return { d, port, settingsFile, forks, deleted, transcripts, inbox, request, ids, gate };
}
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(ok()).toBe(true);
};
const linkOf = (file: string, id: string) => createSessionSettings({ file }).get(id);

describe("aside.open", () => {
  it("forks at the fork point and links the Aside: read-only, no worker tools, the question is the first input", async () => {
    const t = await start();
    await t.request({ type: "session.create", cwd: webRoot });
    const before = calls.length;
    const r = await t.request({ type: "aside.open", sessionId: OWNER, text: "what is this?\nmore" });
    expect(r.type).toBe("reply");
    const { session, title, from } = r.result;
    expect(title).toBe("what is this?");
    expect(t.forks).toEqual([{ id: OWNER, upTo: lastAssistant, title: "what is this?", dir: webRoot }]);
    expect(linkOf(t.settingsFile, session.id)).toMatchObject({ ownerId: OWNER, readOnly: true, permissionMode: "default", port: t.port });
    const run = calls.slice(before).find((o) => o.resume === session.id && o.canUseTool)!;
    expect(run.disallowedTools).toEqual(["Edit", "Write", "NotebookEdit", "mcp__orchestration"]);
    expect(inputs.at(-1)!.uuid).toBe(from);
    expect(inputs.at(-1)!.message.content).toBe("what is this?\nmore");
  });

  it("without a reply it fails aside_unavailable and creates nothing", async () => {
    const t = await start({ messages: [chain[0]!] });
    const r = await t.request({ type: "aside.open", sessionId: OWNER, text: "q" });
    expect(r).toMatchObject({ type: "error", code: "aside_unavailable" });
    expect(t.forks).toEqual([]);
    expect((await t.request({ type: "aside.open", sessionId: OWNER, text: "  " })).code).toBe("bad_prompt");
  });

  it("leaves the owner untouched: no input on the owner, the owner's transcript only read", async () => {
    const t = await start();
    const before = inputs.length;
    await t.request({ type: "aside.open", sessionId: OWNER, text: "q" });
    // Only the Aside's question reached a CLI.
    expect(inputs.length - before).toBe(1);
    expect(t.deleted).toEqual([]);
    expect(t.transcripts.get(OWNER)!.messages).toBe(chain);
  });

  it("a failing transcript read reports the real error, not 'needs a reply first'", async () => {
    const t = await start();
    // The owner restores once (first read); the fork point read after it fails.
    let reads = 0;
    const orig = t.transcripts.get(OWNER)!;
    Object.defineProperty(orig, "messages", { get: () => { if (++reads > 1) throw new Error("EIO read failed"); return chain; } });
    const r = await t.request({ type: "aside.open", sessionId: OWNER, text: "q" });
    expect(r).toMatchObject({ type: "error", code: "aside_failed" });
    expect((r as { message?: string }).message).toContain("EIO read failed");
    expect(t.forks).toEqual([]);
  });

  it("an unknown owner fails unknown_session", async () => {
    const t = await start();
    t.transcripts.delete(OWNER);
    expect((await t.request({ type: "aside.open", sessionId: OWNER, text: "q" })).code).toBe("unknown_session");
  });
});

describe("session.prompt cold cache (docs/spec.md \"Quick compact\" › \"Cold cache\")", () => {
  /** A session that ran a turn (it has a context usage) and whose cache has expired by the test's lifetime override. */
  async function coldSession(extra: Record<string, unknown> = {}, lifetimeMs = "30", mode?: "ask" | "never") {
    process.env.CLAUDE_UI_CACHE_LIFETIME_MS = lifetimeMs;
    if (mode) {
      const appSettings = createSettings({ file: join(mkdtempSync(join(tmpdir(), "as-set-")), "settings.json") });
      appSettings.set({ sessions: { coldCacheCompact: mode } });
      extra = { appSettings, ...extra };
    }
    const projectsDir = mkdtempSync(join(tmpdir(), "as-proj-"));
    const file = ownerTranscript(projectsDir);
    const t = await start({ projectsDir, extra: { uploadDir: mkdtempSync(join(tmpdir(), "qc-up-")), ...extra } });
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    await t.request({ type: "session.prompt", sessionId: OWNER, text: "hello" });
    await until(() => t.inbox.some((m) => m.type === "event" && m.sessionId === OWNER && m.part.type === "context_usage"));
    await until(() => t.inbox.some((m) => m.type === "event" && m.sessionId === OWNER && m.part.type === "turn_result"));
    await new Promise((r) => setTimeout(r, 60));
    return { t, file };
  }
  const sent = (text: string) => inputs.some((i) => i.message.content === text);
  afterEach(() => {
    delete process.env.CLAUDE_UI_CACHE_LIFETIME_MS;
  });

  it("default (Always): the check compacts in place, then the prompt goes out on the same id, whatever the context size", async () => {
    const { t, file } = await coldSession();
    const before = await t.ids();
    const r = await t.request({ type: "session.prompt", sessionId: OWNER, text: "default always", cold: "check" });
    expect(r).toMatchObject({ type: "reply", result: { compacted: { tokens: expect.any(Number) } } });
    expect(rowsOf(file).some((x) => x.isCompactSummary)).toBe(true);
    await until(() => sent("default always"));
    expect(await t.ids()).toEqual(before);
  });

  it("Ask: the check holds the prompt back and replies the offer; Compact and send compacts in place, then the prompt goes out on the same id", async () => {
    const { t, file } = await coldSession({}, "30", "ask");
    const before = await t.ids();
    const r = await t.request({ type: "session.prompt", sessionId: OWNER, text: "after the pause", cold: "check" });
    expect(r).toMatchObject({ type: "reply", result: { cold: { tokens: expect.any(Number), cap: expect.any(Number) } } });
    expect(sent("after the pause")).toBe(false);
    expect(rowsOf(file).some((x) => x.isCompactSummary)).toBe(false);
    const done = await t.request({ type: "session.prompt", sessionId: OWNER, text: "after the pause", cold: "compact" });
    expect(done).toMatchObject({ type: "reply", result: { compacted: { tokens: expect.any(Number) } } });
    expect(rowsOf(file).some((x) => x.isCompactSummary)).toBe(true);
    await until(() => sent("after the pause"));
    expect(calls.at(-1)!.resume).toBe(OWNER);
    // Same session: no new one was made.
    expect(await t.ids()).toEqual(before);
  });

  it("a resend with the same once key while the compact runs is not sent twice", { tags: ["contract"] }, async () => {
    const { t, file } = await coldSession();
    const [a, b] = await Promise.all([1, 2].map(() => t.request({ type: "session.prompt", sessionId: OWNER, text: "only once", cold: "check", once: "k-cold" })));
    expect(a).toMatchObject({ type: "reply", result: { compacted: { tokens: expect.any(Number) } } });
    expect((b as { result: unknown }).result).toEqual((a as { result: unknown }).result);
    await until(() => sent("only once"));
    await new Promise((r) => setTimeout(r, 60));
    expect(inputs.filter((i) => i.message.content === "only once")).toHaveLength(1);
    expect(rowsOf(file).filter((x) => x.isCompactSummary)).toHaveLength(1);
  });

  it("Send: the prompt goes out unchanged, nothing is compacted", async () => {
    const { t, file } = await coldSession();
    expect(await t.request({ type: "session.prompt", sessionId: OWNER, text: "just send", cold: "send" })).toMatchObject({ type: "reply" });
    await until(() => sent("just send"));
    expect(rowsOf(file).some((x) => x.isCompactSummary)).toBe(false);
  });

  it("Always: /compact is sent as is, no Quick compact first", { tags: ["regression"] }, async () => {
    const { t, file } = await coldSession();
    const r = await t.request({ type: "session.prompt", sessionId: OWNER, text: "/compact", cold: "check" });
    expect((r as { result: object }).result).not.toHaveProperty("compacted");
    await until(() => sent("/compact"));
    expect(rowsOf(file).some((x) => x.isCompactSummary)).toBe(false);
  });

  it("Ask: /clear gets no offer, it is sent at once", { tags: ["regression"] }, async () => {
    const { t } = await coldSession({}, "30", "ask");
    const r = await t.request({ type: "session.prompt", sessionId: OWNER, text: "/clear", cold: "check" });
    expect((r as { result: object }).result).not.toHaveProperty("cold");
    await until(() => sent("/clear"));
  });

  it("a warm session, and a request without the field, are sent at once", async () => {
    const { t } = await coldSession({}, "3600000");
    expect(await t.request({ type: "session.prompt", sessionId: OWNER, text: "warm", cold: "check" })).toMatchObject({ type: "reply", result: {} });
    await until(() => sent("warm"));
    await new Promise((r) => setTimeout(r, 60));
    process.env.CLAUDE_UI_CACHE_LIFETIME_MS = "30";
    const plain = await t.request({ type: "session.prompt", sessionId: OWNER, text: "old client" });
    expect(plain).toMatchObject({ type: "reply" });
    expect((plain as { result: object }).result).not.toHaveProperty("cold");
  });

  it("Compact and send refused before it starts (nothing to compact) still sends and says why", async () => {
    const t = await start({ extra: { uploadDir: mkdtempSync(join(tmpdir(), "qc-up-")) } });
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    const r = await t.request({ type: "session.prompt", sessionId: OWNER, text: "no usage yet", cold: "compact" });
    expect(r).toMatchObject({ type: "reply", result: { compacted: { skipped: expect.any(String) } } });
    await until(() => sent("no usage yet"));
  });

  it("a refused compact still sends the prompt and says why", async () => {
    const claudeDir = mkdtempSync(join(tmpdir(), "qc-claude-"));
    mkdirSync(join(claudeDir, "sessions"));
    const { t } = await coldSession({ claudeDir });
    writeFileSync(join(claudeDir, "sessions", `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: OWNER, status: "idle", entrypoint: "cli" }));
    const r = await t.request({ type: "session.prompt", sessionId: OWNER, text: "still goes", cold: "compact" });
    expect(r).toMatchObject({ type: "reply", result: { compacted: { skipped: "Open in a terminal CLI" } } });
    await until(() => sent("still goes"));
  });
});

/** The owner's transcript file under `projectsDir`, with two old rows, as the CLI left it. */
function ownerTranscript(projectsDir: string) {
  const file = transcriptFile(projectsDir, webRoot, OWNER);
  mkdirSync(dirname(file), { recursive: true });
  const base = { isSidechain: false, userType: "external", cwd: webRoot, sessionId: OWNER };
  writeFileSync(file, [{ parentUuid: null, ...base, type: "user", uuid: "old-u", message: { role: "user", content: "OLD PROMPT" } }, { parentUuid: "old-u", ...base, type: "assistant", uuid: "old-a", message: { role: "assistant", content: [{ type: "text", text: "OLD" }] } }].map((r) => `${JSON.stringify(r)}\n`).join(""));
  return file;
}
const rowsOf = (file: string) => readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));

describe("session.quickCompact", () => {
  it("compacts in place: same session id, three rows after the old ones, a compaction part, the next prompt resumes the same id", async () => {
    const projectsDir = mkdtempSync(join(tmpdir(), "as-proj-"));
    const file = ownerTranscript(projectsDir);
    const WORKER = "00000000-0000-4000-8000-0000000000b1";
    const t = await start({ projectsDir, seed: { [WORKER]: { coordinatorId: OWNER } }, extra: { uploadDir: mkdtempSync(join(tmpdir(), "qc-up-")) } });
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    await t.request({ type: "session.setModel", sessionId: OWNER, model: "haiku" });
    const before = await t.ids();
    const r = await t.request({ type: "session.quickCompact", sessionId: OWNER });
    expect(r.type).toBe("reply");
    expect(r.result.session.id).toBe(OWNER);
    expect(r.result.tokens).toBeGreaterThan(0);
    expect(await t.ids()).toEqual(before);
    expect(linkOf(t.settingsFile, WORKER)?.coordinatorId).toBe(OWNER);
    const rows = rowsOf(file);
    expect(rows.slice(0, 2).map((x) => x.uuid)).toEqual(["old-u", "old-a"]);
    expect(rows.slice(2).map((x) => x.subtype ?? x.type)).toEqual(["compact_boundary", "user", "assistant"]);
    expect(rows[2]).toMatchObject({ parentUuid: null, logicalParentUuid: "old-a", sessionId: OWNER });
    expect(rows[3]).toMatchObject({ isCompactSummary: true, parentUuid: rows[2].uuid });
    expect(rows[3].message.content).toMatch(/^\[claude-ui quick compact\] source=00000000-0000-4000-8000-0000000000a1/);
    const part = t.inbox.find((m) => m.type === "event" && m.sessionId === OWNER && m.part.type === "compaction") as { part: { id: string; summary: string } };
    expect(part.part).toMatchObject({ id: rows[3].uuid, summary: rows[3].message.content });
    // The next prompt starts a CLI on the same id.
    const calls0 = calls.length;
    await t.request({ type: "session.prompt", sessionId: OWNER, text: "go on" });
    await until(() => calls.length > calls0);
    expect(calls.at(-1)!.resume).toBe(OWNER);
  });

  it("stops the live CLI before it writes, so the CLI's exit metadata does not land after the rows", async () => {
    const projectsDir = mkdtempSync(join(tmpdir(), "as-proj-"));
    const file = ownerTranscript(projectsDir);
    const t = await start({ projectsDir, extra: { uploadDir: mkdtempSync(join(tmpdir(), "qc-up-")) } });
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    await t.request({ type: "session.prompt", sessionId: OWNER, text: "hello" });
    await until(() => t.inbox.some((m) => m.type === "event" && m.sessionId === OWNER && m.part.type === "session_state" && m.part.state === "idle"));
    const closedBefore = closedQueries.length;
    const size = statSync(file).size;
    expect((await t.request({ type: "session.quickCompact", sessionId: OWNER })).type).toBe("reply");
    expect(closedQueries.length).toBeGreaterThan(closedBefore);
    expect(statSync(file).size).toBeGreaterThan(size);
  });

  it("a prompt sent while the digest is built waits in the queue and runs on the same id after the compact", async () => {
    const projectsDir = mkdtempSync(join(tmpdir(), "as-proj-"));
    const file = ownerTranscript(projectsDir);
    const t = await start({ projectsDir, extra: { uploadDir: mkdtempSync(join(tmpdir(), "qc-up-")) } });
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    let release!: () => void;
    t.gate.p = new Promise<void>((r) => (release = r));
    const compact = t.request({ type: "session.quickCompact", sessionId: OWNER });
    await new Promise((r) => setTimeout(r, 50));
    const before = calls.length;
    expect(await t.request({ type: "session.prompt", sessionId: OWNER, text: "direct" })).toMatchObject({ type: "error", code: "session_busy" });
    // Every tab learns of the lock (a second tab queues its message instead of failing the send).
    const locks = () => t.inbox.filter((m) => m.type === "event" && m.sessionId === OWNER && m.part.type === "quick_compact").map((m) => (m as { part: { running: boolean } }).part.running);
    expect(locks()).toEqual([true]);
    expect((await t.request({ type: "session.enqueue", sessionId: OWNER, text: "queued" })).type).toBe("reply");
    expect(calls.length).toBe(before);
    release();
    expect((await compact).type).toBe("reply");
    await until(() => calls.length > before);
    expect(calls.at(-1)!.resume).toBe(OWNER);
    expect(rowsOf(file).some((x) => x.isCompactSummary)).toBe(true);
    await until(() => inputs.some((i) => i.message.content === "queued"));
    expect(locks()).toEqual([true, false]);
  });

  it("refuses while a terminal CLI has the session open, before it builds the digest: quick_compact_busy, the transcript is unchanged", async () => {
    const projectsDir = mkdtempSync(join(tmpdir(), "as-proj-"));
    const file = ownerTranscript(projectsDir);
    const claudeDir = mkdtempSync(join(tmpdir(), "qc-claude-"));
    mkdirSync(join(claudeDir, "sessions"));
    writeFileSync(join(claudeDir, "sessions", `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: OWNER, status: "idle", entrypoint: "cli" }));
    const uploadDir = mkdtempSync(join(tmpdir(), "qc-up-"));
    const t = await start({ projectsDir, extra: { claudeDir, uploadDir } });
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    const size = statSync(file).size;
    // The transcript read of the digest never ends: only a refusal before it answers.
    t.gate.p = new Promise<void>(() => {});
    expect(await t.request({ type: "session.quickCompact", sessionId: OWNER })).toMatchObject({ type: "error", code: "quick_compact_busy", message: "Open in a terminal CLI" });
    expect(statSync(file).size).toBe(size);
    expect(existsSync(join(uploadDir, OWNER, "quick-compact"))).toBe(false);
  });

  it("an own CLI that takes longer than 5 s to exit refuses with 'try again', not as a terminal CLI", { timeout: 20_000 }, async () => {
    const projectsDir = mkdtempSync(join(tmpdir(), "as-proj-"));
    const file = ownerTranscript(projectsDir);
    // A CLI whose process does not end after close: the query's stream stays open.
    const slowExit = (args: Parameters<typeof fakeQuery>[0]) => {
      const inner = fakeQuery(args);
      const q = (async function* () {
        yield* inner;
        await new Promise(() => {});
      })();
      return Object.assign(q, { ...inner, close: () => inner.close() });
    };
    const t = await start({ projectsDir, extra: { query: slowExit, uploadDir: mkdtempSync(join(tmpdir(), "qc-up-")) } });
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    await t.request({ type: "session.prompt", sessionId: OWNER, text: "hello" });
    await until(() => t.inbox.some((m) => m.type === "event" && m.sessionId === OWNER && m.part.type === "session_state" && m.part.state === "idle"));
    const size = statSync(file).size;
    expect(await t.request({ type: "session.quickCompact", sessionId: OWNER })).toMatchObject({ type: "error", code: "quick_compact_busy", message: "Claude Code did not stop in time; try again" });
    expect(statSync(file).size).toBe(size);
  });

  it("refuses while a turn runs: quick_compact_busy, no new session, workers stay", async () => {
    const WORKER = "00000000-0000-4000-8000-0000000000b1";
    const t = await start({ seed: { [WORKER]: { coordinatorId: OWNER } }, extra: { query: permissionQuery, uploadDir: mkdtempSync(join(tmpdir(), "qc-up-")) } });
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    await t.request({ type: "session.prompt", sessionId: OWNER, text: "run it" });
    await until(() => t.inbox.some((m) => m.type === "event" && m.sessionId === OWNER && m.part.type === "permission_request"));
    const before = await t.ids();
    expect(await t.request({ type: "session.quickCompact", sessionId: OWNER })).toMatchObject({ type: "error", code: "quick_compact_busy" });
    expect(await t.ids()).toEqual(before);
    expect(linkOf(t.settingsFile, WORKER)?.coordinatorId).toBe(OWNER);
  });

  it("replies quick_compact_unavailable for a session with no messages", async () => {
    const t = await start({ messages: [], extra: { uploadDir: mkdtempSync(join(tmpdir(), "qc-up-")) } });
    expect(await t.request({ type: "session.quickCompact", sessionId: OWNER })).toMatchObject({ type: "error", code: "quick_compact_unavailable" });
    expect(await t.request({ type: "session.quickCompact", sessionId: "00000000-0000-4000-8000-0000000000ff" })).toMatchObject({ type: "error", code: "unknown_session" });
  });
});

describe("aside.open while the owner waits for permission", () => {
  it("opens the Aside and the owner's pending permission request is still answerable", async () => {
    const t = await start({ extra: { query: permissionQuery } });
    await t.request({ type: "session.subscribe", sessionId: OWNER, sinceSeq: 0 });
    await t.request({ type: "session.prompt", sessionId: OWNER, text: "run it" });
    const ask = () => t.inbox.find((m) => m.type === "event" && m.sessionId === OWNER && m.part.type === "permission_request") as { part: { requestId: string } } | undefined;
    await until(() => !!ask());
    const r = await t.request({ type: "aside.open", sessionId: OWNER, text: "what are you waiting on?" });
    expect(r.type).toBe("reply");
    const settled = await t.request({ type: "permission.respond", requestId: ask()!.part.requestId, decision: "allow" });
    expect(settled).toMatchObject({ type: "reply", result: { settled: true } });
  });
});

describe("listing, close and keep", () => {
  it("session.list never lists an Aside; it is listed after aside.keep, which keeps readOnly", async () => {
    const t = await start();
    await t.request({ type: "session.create", cwd: webRoot });
    const { session } = (await t.request({ type: "aside.open", sessionId: OWNER, text: "q" })).result;
    expect(await t.ids()).not.toContain(session.id);
    expect((await t.request({ type: "aside.keep", sessionId: session.id })).type).toBe("reply");
    expect(await t.ids()).toContain(session.id);
    expect(linkOf(t.settingsFile, session.id)).toMatchObject({ readOnly: true });
    expect(linkOf(t.settingsFile, session.id)?.ownerId).toBeUndefined();
    expect((await t.request({ type: "aside.keep", sessionId: session.id })).code).toBe("not_an_aside");
  });

  it("aside.close deletes transcript and link and broadcasts the deletion; a plain session is refused", async () => {
    const t = await start();
    const { session } = (await t.request({ type: "aside.open", sessionId: OWNER, text: "q" })).result;
    expect((await t.request({ type: "aside.close", sessionId: OWNER })).code).toBe("not_an_aside");
    expect((await t.request({ type: "aside.close", sessionId: session.id })).type).toBe("reply");
    expect(t.deleted).toEqual([session.id]);
    expect(linkOf(t.settingsFile, session.id)).toBeUndefined();
    expect(t.inbox.some((m) => m.type === "sessions.changed" && (m as { deleted?: string }).deleted === session.id)).toBe(true);
  });

  it("a restored session whose transcript is deleted outside the daemon drops out of the next list and is announced as deleted", async () => {
    const t = await start();
    await t.request({ type: "session.create", cwd: webRoot });
    expect((await t.request({ type: "session.subscribe", sessionId: OWNER })).type).toBe("reply");
    expect(await t.ids()).toContain(OWNER);
    t.transcripts.delete(OWNER);
    expect(await t.ids()).not.toContain(OWNER);
    expect(t.inbox.some((m) => m.type === "sessions.changed" && (m as { deleted?: string }).deleted === OWNER)).toBe(true);
  });

  it("setPermissionMode clears readOnly; the next CLI start has no editing tools restriction", async () => {
    const t = await start();
    const { session } = (await t.request({ type: "aside.open", sessionId: OWNER, text: "q" })).result;
    await t.request({ type: "aside.keep", sessionId: session.id });
    await until(() => (inputs.at(-1)!.message.content as string) === "q");
    await t.request({ type: "session.setPermissionMode", sessionId: session.id, mode: "acceptEdits" });
    expect(linkOf(t.settingsFile, session.id)?.readOnly).toBeUndefined();
  });
});

describe("aside and background work", () => {
  it("a mode change while a background task runs keeps the CLI, and replaces it when the task ended (GH-146)", { tags: ["regression"] }, async () => {
    const id = randomUUID;
    let push: ((m: unknown) => void) | undefined;
    const bgQuery = (a: Parameters<typeof closableQuery>[0]) => {
      const out: unknown[] = [];
      let wake = () => {};
      let closed = false;
      const emit = (m: unknown) => (out.push(m), wake());
      void (async () => {
        for await (const m of a.prompt) {
          if ((m.message.content as string) !== "bg") continue;
          push = emit;
          emit({ type: "system", subtype: "task_started", uuid: id(), session_id: "x", task_id: "bg1", tool_use_id: "bgcall", description: "bg" });
          emit({ type: "result", subtype: "success", uuid: id(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] });
        }
      })();
      const q = closableQuery(a);
      const events = (async function* () {
        while (!closed) {
          while (out.length) yield out.shift();
          await new Promise<void>((r) => (wake = r));
        }
      })();
      const close = q.close;
      return Object.assign(events, { ...q, close: () => ((closed = true), wake(), close()) });
    };
    const t = await start({ extra: { query: bgQuery } });
    const { session } = (await t.request({ type: "aside.open", sessionId: OWNER, text: "bg" })).result;
    await t.request({ type: "aside.keep", sessionId: session.id });
    await until(() => !!push);
    const before = closedQueries.length;
    expect((await t.request({ type: "session.setPermissionMode", sessionId: session.id, mode: "acceptEdits" })).type).toBe("reply");
    expect(closedQueries.length).toBe(before);
    push!({ type: "system", subtype: "task_notification", uuid: id(), session_id: "x", task_id: "bg1", tool_use_id: "bgcall", status: "stopped", output_file: "", summary: "" });
    await until(() => closedQueries.length === before + 1);
    const runs = calls.length;
    await t.request({ type: "session.prompt", sessionId: session.id, text: "go" });
    await until(() => calls.length > runs);
    expect(calls.at(-1)!.disallowedTools ?? []).not.toContain("Edit");
  });
});

describe("leftovers", () => {
  /** A server on a free port: stands for a daemon of another port. */
  const foreign = async () => {
    const s = createServer();
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    open.push({ close: () => void s.close() });
    return { port: (s.address() as AddressInfo).port, close: () => new Promise((r) => s.close(r)) };
  };
  const deadPort = async () => {
    const f = await foreign();
    await f.close();
    return f.port;
  };

  it("startup removes leftover Asides of this port, of no port and of a port where nothing listens, not of a live port", { tags: ["regression"] }, async () => {
    const b = "00000000-0000-4000-8000-0000000000b2";
    const c = "00000000-0000-4000-8000-0000000000b3";
    const e = "00000000-0000-4000-8000-0000000000b5";
    const live = await foreign();
    const t = await start({ seed: { [b]: { ownerId: OWNER, readOnly: true }, [c]: { ownerId: OWNER, readOnly: true, port: await deadPort() }, [e]: { ownerId: OWNER, readOnly: true, port: live.port } } });
    await until(() => t.deleted.includes(b) && t.deleted.includes(c));
    expect(t.deleted).not.toContain(e);
  });

  it("a kept Session (no owner) of a dead port is not deleted", { tags: ["regression"] }, async () => {
    const k = "00000000-0000-4000-8000-0000000000b4";
    const t = await start({ seed: { [k]: { port: await deadPort() } } });
    await new Promise((r) => setTimeout(r, 300));
    expect(t.deleted).not.toContain(k);
  });

  it("the periodic pass deletes the Aside of a daemon that stopped while this one runs, also with idle close off", { tags: ["regression"] }, async () => {
    const e = "00000000-0000-4000-8000-0000000000b6";
    const live = await foreign();
    const t = await start({ asideSweepMs: 50, seed: { [e]: { ownerId: OWNER, readOnly: true, port: live.port } } });
    await new Promise((r) => setTimeout(r, 200));
    expect(t.deleted).not.toContain(e);
    await live.close();
    await until(() => t.deleted.includes(e));
    await until(() => linkOf(t.settingsFile, e) === undefined);
  });

  it("the periodic pass leaves a link of its own port", { tags: ["regression"] }, async () => {
    const own = "00000000-0000-4000-8000-0000000000b7";
    const t = await start({ asideSweepMs: 50 });
    writeFileSync(t.settingsFile, JSON.stringify({ [own]: { ownerId: OWNER, readOnly: true, port: t.port } }));
    t.transcripts.set(own, { messages: chain as never[], summary: "own" });
    await new Promise((r) => setTimeout(r, 300));
    expect(t.deleted).not.toContain(own);
  });

  it("a daemon without a port of its own (--side) deletes no link of another port", { tags: ["regression"] }, async () => {
    const e = "00000000-0000-4000-8000-0000000000b8";
    const t = await start({ listen: false, asideSweepMs: 50, seed: { [e]: { ownerId: OWNER, readOnly: true, port: await deadPort() } } });
    await new Promise((r) => setTimeout(r, 300));
    expect(t.deleted).not.toContain(e);
  });

  it("idle close deletes an Aside without a popup", async () => {
    const t = await start({ idleCloseMs: 50 });
    const { session } = (await t.request({ type: "aside.open", sessionId: OWNER, text: "q" })).result;
    await until(() => t.deleted.includes(session.id));
    // The link goes after the transcript delete returns.
    await until(() => linkOf(t.settingsFile, session.id) === undefined);
  });

  it("an Aside followed only by a background subscription (popup open after a reconnect) is not deleted by idle close", async () => {
    // The idle close scan runs only when the test advances it: under load the Aside's turn ended more than idleCloseMs before the subscribe held it,
    // and a real scan in that gap deleted it (GH-1034).
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const t = await start({ idleCloseMs: 50 });
      const { session } = (await t.request({ type: "aside.open", sessionId: OWNER, text: "q" })).result;
      const sub = await t.request({ type: "session.subscribe", sessionId: session.id, sinceSeq: 0, paged: true, background: true });
      // The turn is over (a running Aside is never deleted) and its last event is older than idleCloseMs.
      await until(() => sub.result.session.state === "idle" || t.inbox.some((m) => m.type === "event" && m.sessionId === session.id && m.part.type === "turn_result"));
      await new Promise((r) => setTimeout(r, 100));
      vi.advanceTimersByTime(50);
      // The delete is async: a late one under load must still fail the test, so it waits up to 1 s for it.
      for (let i = 0; i < 50 && !t.deleted.includes(session.id); i++) await new Promise((r) => setTimeout(r, 20));
      expect(t.deleted).not.toContain(session.id);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a kept Session restores after a daemon restart and keeps readOnly", async () => {
    const t = await start();
    const { session } = (await t.request({ type: "aside.open", sessionId: OWNER, text: "q" })).result;
    await t.request({ type: "aside.keep", sessionId: session.id });
    const again = await start({ settingsFile: t.settingsFile });
    again.transcripts.set(session.id, { messages: chain as never[], summary: "kept" });
    const before = calls.length;
    await again.request({ type: "session.prompt", sessionId: session.id, text: "next" });
    const run = calls.slice(before).find((o) => o.resume === session.id && o.canUseTool)!;
    expect(run.disallowedTools).toEqual(["Edit", "Write", "NotebookEdit"]);
  });
});

describe("Aside and keep computer awake (GH-523)", () => {
  it("force-deleting a running Aside (aside.close) releases the inhibitor", async () => {
    let spawned = 0;
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(), unref: () => {} });
    const keepAwake = createKeepAwake({ inhibitor: { cmd: "inh", args: [] }, spawn: (() => (spawned++, child)) as never });
    const appSettings = createSettings({ file: join(mkdtempSync(join(tmpdir(), "as-set-")), "settings.json") });
    appSettings.set({ power: { keepAwake: true } });
    const t = await start({ extra: { query: closablePermissionQuery, keepAwake, appSettings } });
    await t.request({ type: "session.create", cwd: webRoot });
    const { session } = (await t.request({ type: "aside.open", sessionId: OWNER, text: "q" })).result;
    // The Aside's turn waits for permission: running state holds the inhibitor.
    await until(() => spawned === 1);
    expect(child.kill).not.toHaveBeenCalled();
    expect((await t.request({ type: "aside.close", sessionId: session.id })).type).toBe("reply");
    await until(() => child.kill.mock.calls.length === 1);
  });
});

describe("discussion points (docs/spec.md Discussion mode)", () => {
  const settingsOf = () => createSettings({ file: join(mkdtempSync(join(tmpdir(), "dp-cfg-")), "settings.json") });
  const point = (extra: object = {}) => ({ type: "discussion.point", sessionId: OWNER, partId: "msg_1:0", title: "Reply", text: "why this?\nmore", ...extra });

  it("the first Point creates the Discussion and an Aside Point session; the question is framed with the excerpt; a second Point joins; another reply is refused", async () => {
    const appSettings = settingsOf();
    const t = await start({ extra: { appSettings } });
    const before = inputs.length;
    const r = await t.request(point({ anchor: { quote: "the quote", prefix: "a", suffix: "b" } }));
    expect(r.type).toBe("reply");
    const { discussion, point: p, session, from } = r.result;
    expect(discussion).toMatchObject({ partId: "msg_1:0", state: "active", points: [{ id: p.id, sessionId: session.id, status: "open", title: "why this?" }] });
    expect(linkOf(t.settingsFile, session.id)).toMatchObject({ ownerId: OWNER, readOnly: true, pointOf: p.id });
    expect(t.forks).toHaveLength(1);
    const text = String(inputs.at(-1)!.message.content);
    expect(inputs.length - before).toBe(1);
    expect(text.split("\n")[0]).toBe(`<claude-ui-point id="${p.id}"/>`);
    expect(text).toContain("the quote");
    expect(text).toContain("why this?\nmore");
    expect(inputs.at(-1)!.uuid).toBe(from);
    expect(appSettings.get().discussion.byOwner[OWNER]).toHaveLength(1);
    const r2 = await t.request(point({ text: "second" }));
    expect(r2.result.discussion.id).toBe(discussion.id);
    expect(r2.result.discussion.points).toHaveLength(2);
    const r3 = await t.request(point({ partId: "msg_9:0" }));
    expect(r3).toMatchObject({ type: "error", code: "discussion_active" });
    expect((await t.request(point({ text: " " }))).code).toBe("bad_request");
    expect((await t.request({ ...point(), sessionId: "nope" })).code).toBe("unknown_session");
  });

  it("a Discussion that is ending (waiting for its send) does not block a new one on another reply", { tags: ["regression"] }, async () => {
    const t = await start({ extra: { appSettings: settingsOf() } });
    const a = (await t.request(point())).result;
    expect((await t.request({ type: "discussion.end", sessionId: OWNER, id: a.discussion.id })).type).toBe("reply");
    const r = await t.request(point({ partId: "msg_9:0" }));
    expect(r.type).toBe("reply");
    expect(r.result.discussion.id).not.toBe(a.discussion.id);
  });

  it("without a reply to fork at it fails and stores nothing", async () => {
    const appSettings = settingsOf();
    const t = await start({ messages: [chain[0]!], extra: { appSettings } });
    expect((await t.request(point())).code).toBe("aside_unavailable");
    expect(appSettings.get().discussion.byOwner).toEqual({});
  });

  it("skip, edit the outcome and delete Points; the last Point of an active Discussion removes it and its session", async () => {
    const appSettings = settingsOf();
    const t = await start({ extra: { appSettings } });
    const a = (await t.request(point())).result;
    const b = (await t.request(point({ text: "two" }))).result;
    const key = { sessionId: OWNER, id: a.discussion.id };
    const pts = () => appSettings.get().discussion.byOwner[OWNER]![0]!.points;
    await t.request({ type: "discussion.skip", ...key, pointId: a.point.id, skipped: true });
    expect(pts()[0]!.status).toBe("skipped");
    await t.request({ type: "discussion.skip", ...key, pointId: a.point.id, skipped: false });
    expect(pts()[0]!.status).toBe("open");
    await t.request({ type: "discussion.outcome", ...key, pointId: a.point.id, outcome: "  Use A.  " });
    expect(pts()[0]).toMatchObject({ status: "done", outcome: "Use A." });
    expect((await t.request({ type: "discussion.outcome", ...key, pointId: a.point.id, outcome: "x".repeat(1001) })).code).toBe("bad_request");
    expect((await t.request({ type: "discussion.skip", ...key, pointId: "zzz", skipped: true })).code).toBe("unknown_point");
    expect((await t.request({ type: "discussion.skip", ...key, id: "zzz", pointId: a.point.id, skipped: true })).code).toBe("unknown_discussion");
    await t.request({ type: "discussion.deletePoint", ...key, pointId: b.point.id });
    await until(() => t.deleted.includes(b.session.id));
    expect(pts()).toHaveLength(1);
    await t.request({ type: "discussion.deletePoint", ...key, pointId: a.point.id });
    await until(() => t.deleted.includes(a.session.id));
    expect(appSettings.get().discussion.byOwner).toEqual({});
  });

  it("cancel and deleting the owner remove every Point session", async () => {
    const appSettings = settingsOf();
    const t = await start({ extra: { appSettings } });
    const a = (await t.request(point())).result;
    const b = (await t.request(point({ text: "two" }))).result;
    await t.request({ type: "discussion.cancel", sessionId: OWNER, id: a.discussion.id });
    await until(() => t.deleted.includes(a.session.id) && t.deleted.includes(b.session.id));
    expect(appSettings.get().discussion.byOwner).toEqual({});
    const c = (await t.request(point())).result;
    expect((await t.request({ type: "session.delete", sessionId: OWNER })).type).toBe("reply");
    await until(() => t.deleted.includes(c.session.id));
    expect(appSettings.get().discussion.byOwner).toEqual({});
  });

  it("the startup sweep keeps a Point session with a record and deletes one without", { tags: ["regression"] }, async () => {
    const kept = "00000000-0000-4000-8000-0000000000c1";
    const orphan = "00000000-0000-4000-8000-0000000000c2";
    const appSettings = settingsOf();
    appSettings.changeDiscussions((all) => void (all[OWNER] = [{ id: "d1", partId: "m:0", at: 1, title: "t", state: "active", points: [{ id: "p1", at: 1, sessionId: kept, title: "q", status: "open" }] }]));
    const t = await start({ extra: { appSettings }, seed: { [kept]: { ownerId: OWNER, readOnly: true, pointOf: "p1" }, [orphan]: { ownerId: OWNER, readOnly: true, pointOf: "p2" } } });
    await until(() => t.deleted.includes(orphan));
    expect(t.deleted).not.toContain(kept);
  });
});
