// @module-tag user-visible
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { afterAll, describe, expect, it, vi } from "vitest";
import { WebSocketServer, type WebSocket as ServerSocket } from "ws";
import { connect, type ConnectionStatus } from "./client.ts";

const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
await new Promise((r) => wss.on("listening", r));
const HELLO = JSON.stringify({ type: "daemon_hello", daemonId: "d1", logEpoch: "e1" });
wss.on("connection", (s) => s.send(HELLO));
const url = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}`;
afterAll(() => void wss.close());

// Counts the client's dials. Not the server's upgrade requests: Node's WebSocket (undici 8+) sends a
// rejected 401 handshake twice, as fetch's authentication retry; a browser sends it once.
const countDials = () => {
  const n = { dials: 0 };
  const Native = globalThis.WebSocket;
  vi.stubGlobal(
    "WebSocket",
    class extends Native {
      constructor(...args: ConstructorParameters<typeof WebSocket>) {
        super(...args);
        n.dials++;
      }
    },
  );
  return n;
};

/** Resolves when `pred` holds; with `withinMs`, rejects if it does not hold in time. */
const until = (pred: () => boolean, withinMs?: number) =>
  new Promise<void>((resolve, reject) => {
    const t = setInterval(() => pred() && (clearInterval(t), clearTimeout(limit), resolve()), 5);
    const limit = withinMs === undefined ? undefined : setTimeout(() => (clearInterval(t), reject(new Error(`not true within ${withinMs} ms`))), withinMs);
  });

describe("connect", () => {
  it("reconnects after the socket drops, reports status, runs onOpen again, rejects in-flight requests", async () => {
    const statuses: ConnectionStatus[] = [];
    let opens = 0;
    const offered: (string | undefined)[] = [];
    wss.on("connection", (_s, req) => offered.push(req.headers["sec-websocket-protocol"]));
    const c = connect({ url, token: "t0k", onEvent: () => {}, onOpen: () => opens++, onStatus: (s) => statuses.push(s) });
    await until(() => opens === 1);
    const inflight = c.request({ type: "session.subscribe", sessionId: "s", sinceSeq: 0 });
    await until(() => wss.clients.size === 1);
    for (const s of wss.clients) s.terminate();
    await expect(inflight).rejects.toThrow("disconnected");
    await until(() => opens === 2);
    expect(statuses).toEqual(["connected", "reconnecting", "connected"]);
    // Every dial, including the reconnect, offers the pairing token.
    expect(offered).toEqual(["claude-ui, token.t0k", "claude-ui, token.t0k"]);

    // A request sent after reconnecting gets its reply.
    for (const s of wss.clients) s.on("message", (d) => s.send(JSON.stringify({ type: "reply", reqId: JSON.parse(String(d)).reqId, result: 7 })));
    expect(await c.request({ type: "session.subscribe", sessionId: "s", sinceSeq: 0 })).toBe(7);

    // An error reply rejects with the daemon's code, so the app can tell a gone session from other failures.
    for (const s of wss.clients) {
      s.removeAllListeners("message");
      s.on("message", (d) => s.send(JSON.stringify({ type: "error", reqId: JSON.parse(String(d)).reqId, code: "unknown_session", message: "no session s" })));
    }
    await expect(c.request({ type: "session.subscribe", sessionId: "s", sinceSeq: 0 })).rejects.toMatchObject({ code: "unknown_session", message: "no session s" });
    c.close();
  });

  it("codex.account reaches onCodexAccount and answers no request", async () => {
    const got: unknown[] = [];
    const c = connect({ url, token: "t0k", onCodexAccount: (r, side) => got.push([r, side]) });
    await until(() => wss.clients.size === 1);
    for (const s of wss.clients)
      s.on("message", (d) => {
        s.send(JSON.stringify({ type: "side.codex.account", side: "docker:a", account: { state: "signedOut" }, login: { id: "l1", ok: false, error: "expired" } }));
        s.send(JSON.stringify({ type: "reply", reqId: JSON.parse(String(d)).reqId, result: { account: { state: "stopped" } } }));
      });
    expect(await c.request({ type: "codex.account" })).toEqual({ account: { state: "stopped" } });
    expect(got).toEqual([[{ account: { state: "signedOut" }, login: { id: "l1", ok: false, error: "expired" } }, "docker:a"]]);
    c.close();
    await until(() => wss.clients.size === 0);
  });

  it("onOpen waits for daemon_hello and gets it, once per connection", async () => {
    const hellos: unknown[] = [];
    const c = connect({ url, token: "t", onEvent: () => {}, onOpen: (h) => hellos.push(h) });
    await until(() => hellos.length === 1);
    expect(hellos).toEqual([{ daemonId: "d1", logEpoch: "e1" }]);
    await sleep(30);
    expect(hellos).toHaveLength(1);
    c.close();
  });

  it("no daemon_hello within 1 s of the socket open: onOpen(undefined); a later hello does not fire it again", async () => {
    type Listener = (ev: { data?: string; type: string }) => void;
    const made: FakeSocket[] = [];
    class FakeSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = 1;
      listeners = new Map<string, Listener[]>();
      constructor() {
        made.push(this);
      }
      addEventListener(t: string, l: Listener) {
        this.listeners.set(t, [...(this.listeners.get(t) ?? []), l]);
      }
      fire(type: string, ev: object = {}) {
        this.listeners.get(type)?.forEach((l) => l({ type, ...ev }));
      }
      send() {}
      close() {
        this.readyState = 3;
      }
    }
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("MessageChannel", undefined);
    try {
      const hellos: unknown[] = [];
      const c = connect({ url: "ws://fake", token: "t", wakeEvents: () => () => {}, onOpen: (h) => hellos.push(h) });
      made[0]!.fire("open");
      await vi.advanceTimersByTimeAsync(999);
      expect(hellos).toEqual([]);
      await vi.advanceTimersByTimeAsync(2);
      expect(hellos).toEqual([undefined]);
      made[0]!.fire("message", { data: HELLO });
      await vi.advanceTimersByTimeAsync(10);
      expect(hellos).toEqual([undefined]);
      c.close();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("a request with timeoutMs rejects when no reply comes in time, connected or not", async () => {
    let opens = 0;
    const c = connect({ url, token: "t", onEvent: () => {}, onOpen: () => opens++ });
    await until(() => opens === 1);
    await expect(c.request({ type: "fs.search", cwd: "/", query: "" }, { timeoutMs: 20 })).rejects.toThrow("timed out");
    c.close();
    const down = connect({ url: "ws://127.0.0.1:1", token: "t", onEvent: () => {} });
    await expect(down.request({ type: "fs.search", cwd: "/", query: "" }, { timeoutMs: 20 })).rejects.toThrow("timed out");
    down.close();
  });

  it("stops redialing and reports unauthorized when the daemon rejects the token; a down daemon stays reconnecting", async () => {
    // The daemon's answers: every upgrade 401, the /auth probe 401 unless the token is "good".
    const http = createServer((req, res) => res.writeHead(req.headers.authorization === "Bearer good" ? 204 : 401).end());
    http.on("upgrade", (_req, socket) => socket.end("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n"));
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    const port = (http.address() as AddressInfo).port;
    const statuses: ConnectionStatus[] = [];
    const n = countDials();
    const c = connect({ url: `ws://127.0.0.1:${port}/ws`, token: "bad", onEvent: () => {}, onStatus: (s) => statuses.push(s) });
    await until(() => statuses.includes("unauthorized"));
    await new Promise((r) => setTimeout(r, 1500));
    vi.unstubAllGlobals();
    expect(statuses).toEqual(["unauthorized"]);
    expect(n.dials).toBe(1);
    c.close();

    // Token accepted by the probe, upgrade still failing (e.g. daemon restarting): keep reconnecting.
    const statuses2: ConnectionStatus[] = [];
    const c2 = connect({ url: `ws://127.0.0.1:${port}/ws`, token: "good", onEvent: () => {}, onStatus: (s) => statuses2.push(s) });
    await until(() => statuses2.length > 0);
    expect(statuses2[0]).toBe("reconnecting");
    c2.close();
    http.close();
  });

  it("search streams sessions.search.result of its reqId to onResult and resolves on the reply; other reqIds are ignored", async () => {
    let opened = 0;
    const c = connect({ url, token: "t", onEvent: () => {}, onOpen: () => opened++ });
    await until(() => opened === 1);
    const handler = (s: import("ws").WebSocket) => (d: import("ws").RawData) => {
      const { reqId } = JSON.parse(String(d));
      const hit = (id: string, sessionId: string) => s.send(JSON.stringify({ type: "sessions.search.result", reqId: id, sessionId, cwd: "/p", title: "t", hits: [] }));
      hit("other", "ignored");
      hit(reqId, "s1");
      s.send(JSON.stringify({ type: "reply", reqId, result: { scannedFiles: 1, scannedBytes: 1, ms: 1 } }));
    };
    const listeners = [...wss.clients].map((s) => [s, handler(s)] as const);
    listeners.forEach(([s, h]) => s.on("message", h));
    const got: string[] = [];
    const done = await c.search({ type: "sessions.search", query: "zebra" }, (m) => got.push(m.sessionId));
    listeners.forEach(([s, h]) => s.off("message", h));
    expect(got).toEqual(["s1"]);
    expect(done.scannedFiles).toBe(1);
    c.close();
  });
});

describe("redial on wake", () => {
  /** A daemon on its own port: `refuse` makes the upgrade fail like a down daemon (the page sees an error, no open); `/auth` answers 204. */
  async function daemon(onSocket: (s: ServerSocket, n: number) => void = () => {}) {
    const http = createServer((_req, res) => res.writeHead(204).end());
    const w = new WebSocketServer({ noServer: true });
    const state = { refuse: false, hold: false, held: [] as Duplex[], upgrades: 0, sockets: [] as ServerSocket[] };
    http.on("upgrade", (req, socket, head) => {
      state.upgrades++;
      if (state.refuse) return void (state.hold ? state.held.push(socket) : socket.destroy()); // hold: the dial stays in flight
      w.handleUpgrade(req, socket, head, (s) => (state.sockets.push(s), s.send(HELLO), onSocket(s, state.sockets.length), w.emit("connection", s, req)));
    });
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    const stop = () => (w.clients.forEach((c) => c.terminate()), http.close());
    return { http: http as Server, state, url: `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`, stop };
  }

  /** Wake events the test fires by hand. */
  const fakeWake = () => {
    let onWake!: (force?: boolean) => void;
    let onHide!: () => void;
    return { events: (w: typeof onWake, h: typeof onHide) => ((onWake = w), (onHide = h), () => {}), wake: (force?: boolean) => onWake(force), hide: () => onHide() };
  };

  it("a wake skips the backoff: connected within a moment instead of after the pending timer", async () => {
    const d = await daemon();
    d.state.refuse = true;
    const w = fakeWake();
    const statuses: ConnectionStatus[] = [];
    let opens = 0;
    const c = connect({ url: d.url, token: "t", onEvent: () => {}, onOpen: () => opens++, onStatus: (s) => statuses.push(s), wakeEvents: w.events });
    await until(() => statuses.length >= 3); // three refused dials: the retry timer (2 s) is set
    const upgrades = d.state.upgrades;
    d.state.refuse = false;
    w.wake();
    await until(() => opens === 1, 1000); // well before the 2 s timer
    expect(d.state.upgrades).toBe(upgrades + 1);
    expect(statuses.at(-1)).toBe("connected");
    c.close();
    d.stop();
  });

  it("a wake while a dial is still in flight and then fails redials at once instead of sitting out the backoff", { tags: ["regression"] }, async () => {
    const d = await daemon();
    d.state.refuse = true;
    d.state.hold = true;
    const w = fakeWake();
    const statuses: ConnectionStatus[] = [];
    let opens = 0;
    const c = connect({ url: d.url, token: "t", onEvent: () => {}, onOpen: () => opens++, onStatus: (s) => statuses.push(s), wakeEvents: w.events });
    await until(() => d.state.held.length === 1); // the first dial is in flight
    w.wake(); // nothing to redial yet: the dial in flight is the redial
    d.state.refuse = false;
    d.state.hold = false;
    d.state.held.forEach((s) => s.destroy()); // the dial in flight fails
    await until(() => opens === 1, 400); // the wake must not wait for the 500 ms timer
    expect(statuses.at(-1)).toBe("connected");
    c.close();
    d.stop();
  });

  it("wakes fired in a row while a dial is in flight make one connection", async () => {
    const d = await daemon();
    const w = fakeWake();
    const statuses: ConnectionStatus[] = [];
    let opens = 0;
    const c = connect({ url: d.url, token: "t", onEvent: () => {}, onOpen: () => opens++, onStatus: (s) => statuses.push(s), wakeEvents: w.events });
    await until(() => opens === 1);
    d.state.sockets[0]!.terminate();
    await until(() => statuses.includes("reconnecting"));
    w.wake();
    w.wake();
    w.wake();
    await until(() => opens === 2);
    await new Promise((r) => setTimeout(r, 700)); // past the 500 ms timer the wake replaced
    expect(d.state.upgrades).toBe(2);
    expect(opens).toBe(2);
    c.close();
    d.stop();
  });

  it("a wake with the socket open and the page hidden only briefly sends nothing; after a long hide it probes and redials a socket that does not answer", async () => {
    const received: string[] = [];
    const d = await daemon((s, n) => n === 1 && s.on("message", (m) => received.push(String(m)))); // the first socket never replies: half-open
    const w = fakeWake();
    const statuses: ConnectionStatus[] = [];
    let opens = 0;
    const c = connect({ url: d.url, token: "t", onEvent: () => {}, onOpen: () => opens++, onStatus: (s) => statuses.push(s), wakeEvents: w.events, probeAfterMs: 50, probeTimeoutMs: 100 });
    await until(() => opens === 1);
    w.hide();
    w.wake(); // hidden for ~0 ms
    await new Promise((r) => setTimeout(r, 30));
    expect(received).toEqual([]);

    w.hide();
    await new Promise((r) => setTimeout(r, 80));
    w.wake();
    await until(() => received.length === 1);
    expect(JSON.parse(received[0]!)).toMatchObject({ type: "ping" });
    await until(() => opens === 2);
    expect(statuses).toEqual(["connected", "reconnecting", "connected"]);
    expect(d.state.upgrades).toBe(2);

    // The abandoned socket closing later is not news.
    d.state.sockets[0]!.terminate();
    await new Promise((r) => setTimeout(r, 100));
    expect(statuses).toEqual(["connected", "reconnecting", "connected"]);
    c.close();
    d.stop();
  });

  it("keeps a socket that answers the probe, and a wake with force (online, bfcache) probes without a long hide", async () => {
    const d = await daemon((s) => s.on("message", (m) => s.send(JSON.stringify({ type: "reply", reqId: JSON.parse(String(m)).reqId, result: {} }))));
    const w = fakeWake();
    const statuses: ConnectionStatus[] = [];
    let opens = 0;
    const c = connect({ url: d.url, token: "t", onEvent: () => {}, onOpen: () => opens++, onStatus: (s) => statuses.push(s), wakeEvents: w.events, probeAfterMs: 20, probeTimeoutMs: 100 });
    await until(() => opens === 1);
    w.hide();
    await new Promise((r) => setTimeout(r, 40));
    w.wake();
    w.wake(); // one probe at a time
    await new Promise((r) => setTimeout(r, 250));
    expect(d.state.upgrades).toBe(1);
    expect(statuses).toEqual(["connected"]);
    c.close();
    d.stop();

    const z = await daemon((s) => s.on("message", () => {}));
    const w2 = fakeWake();
    let opens2 = 0;
    const c2 = connect({ url: z.url, token: "t", onEvent: () => {}, onOpen: () => opens2++, wakeEvents: w2.events, probeAfterMs: 60_000, probeTimeoutMs: 50 });
    await until(() => opens2 === 1);
    w2.wake(true);
    await until(() => opens2 === 2);
    c2.close();
    z.stop();
  });

  it("does not dial after the daemon rejected the token", async () => {
    const http = createServer((_req, res) => res.writeHead(401).end());
    http.on("upgrade", (_req, socket) => socket.end("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n"));
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    const w = fakeWake();
    const statuses: ConnectionStatus[] = [];
    const n = countDials();
    const c = connect({ url: `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`, token: "bad", onEvent: () => {}, onStatus: (s) => statuses.push(s), wakeEvents: w.events });
    await until(() => statuses.includes("unauthorized"));
    w.wake(true);
    await new Promise((r) => setTimeout(r, 200));
    vi.unstubAllGlobals();
    expect(n.dials).toBe(1);
    expect(statuses).toEqual(["unauthorized"]);
    c.close();
    http.close();
  });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("batched apply of received messages (GH-760)", { tags: ["regression"] }, () => {
  const ev = (seq: number) => ({ type: "event", sessionId: "s", seq, part: { type: "text", id: `p${seq}`, text: "x" } });
  /** A daemon whose first socket runs `onSocket`; every message the client sends is kept. */
  async function daemon(onSocket: (s: ServerSocket) => void) {
    const http = createServer((_req, res) => res.writeHead(204).end());
    const w = new WebSocketServer({ noServer: true });
    const received: { type: string; reqId?: string; note?: string }[] = [];
    http.on("upgrade", (req, socket, head) =>
      w.handleUpgrade(req, socket, head, (s) => {
        s.on("message", (d) => received.push(JSON.parse(String(d))));
        onSocket(s);
      }),
    );
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    return { received, url: `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`, stop: () => (w.clients.forEach((c) => c.terminate()), http.close()) };
  }
  const noWake = () => () => {};

  it("applies a burst of events in order, in batches, through onEvents", async () => {
    const batches: number[][] = [];
    let opens = 0;
    const d = await daemon((s) => {
      for (let i = 1; i <= 500; i++) s.send(JSON.stringify(ev(i)));
    });
    const c = connect({ url: d.url, token: "t", wakeEvents: noWake, onOpen: () => opens++, onEvents: (es) => batches.push(es.map((e) => e.seq)) });
    await until(() => batches.flat().length === 500);
    expect(batches.flat()).toEqual(Array.from({ length: 500 }, (_, i) => i + 1));
    expect(batches.every((b) => b.length > 0)).toBe(true);
    c.close();
    d.stop();
  });

  it("onEvent still gets every event one by one when onEvents is not given", async () => {
    const seen: number[] = [];
    const d = await daemon((s) => [1, 2, 3].forEach((i) => s.send(JSON.stringify(ev(i)))));
    const c = connect({ url: d.url, token: "t", wakeEvents: noWake, onEvent: (e) => seen.push(e.seq) });
    await until(() => seen.length === 3);
    expect(seen).toEqual([1, 2, 3]);
    c.close();
    d.stop();
  });

  it("a reply ends the drain: its continuation runs before the events that follow it", async () => {
    const log: string[] = [];
    let first!: ServerSocket;
    const d = await daemon((s) => (first = s));
    const c = connect({ url: d.url, token: "t", wakeEvents: noWake, onEvents: (es) => log.push(`events ${es.map((e) => e.seq).join(",")}`) });
    const reply = c.request({ type: "ping" }).then(() => log.push("reply continuation"));
    await until(() => d.received.some((m) => m.type === "ping"));
    const reqId = d.received.find((m) => m.type === "ping")!.reqId;
    // One burst: the reply is in the middle of the events.
    [ev(1), ev(2), { type: "reply", reqId, result: {} }, ev(3), ev(4)].forEach((m) => first.send(JSON.stringify(m)));
    await reply;
    // Order only: how the events group into batches depends on the socket reads and the drain budget, both timing (GH-1034).
    const order = () => log.flatMap((l) => (l.startsWith("events ") ? l.slice(7).split(",") : [l]));
    await until(() => order().includes("4"));
    expect(order()).toEqual(["1", "2", "reply continuation", "3", "4"]);
    c.close();
    d.stop();
  });

  it("a non-event message between events flushes the batch first: order kept", async () => {
    const log: string[] = [];
    const d = await daemon((s) => [ev(1), ev(2), { type: "sessions.changed" }, ev(3)].forEach((m) => s.send(JSON.stringify(m))));
    const c = connect({
      url: d.url,
      token: "t",
      wakeEvents: noWake,
      onEvents: (es) => log.push(`events ${es.map((e) => e.seq).join(",")}`),
      onSessionsChanged: () => log.push("changed"),
    });
    // Order only: events 1 and 2 may come in two socket reads and so two batches (GH-1034).
    const order = () => log.flatMap((l) => (l.startsWith("events ") ? l.slice(7).split(",") : [l]));
    await until(() => order().includes("3"));
    expect(order()).toEqual(["1", "2", "changed", "3"]);
    c.close();
    d.stop();
  });

  it("account_usage and engine_usage reach their own callback, in order, and are no unknown reply (GH-900)", async () => {
    const log: string[] = [];
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const usage = { plan: "pro", windows: [], status: "allowed" };
    const d = await daemon((s) => [{ type: "plan_usage", usage }, { type: "account_usage", key: "a1", usage }, { type: "account_usage", key: "cli", usage: null }, { type: "engine_usage", engine: "codex", usage }, { type: "side.engine_usage", engine: "codex", usage: null, side: "docker:a" }].forEach((m) => s.send(JSON.stringify(m))));
    const c = connect({ url: d.url, token: "t", wakeEvents: noWake, onEvents: () => {}, onPlanUsage: () => log.push("plan"), onAccountUsage: (k, u) => log.push(`${k}:${u ? "usage" : "null"}`), onEngineUsage: (e, u, side) => log.push(`${e}:${u ? "usage" : "null"}${side ? `@${side}` : ""}`) });
    await until(() => log.length === 5);
    expect(log).toEqual(["plan", "a1:usage", "cli:null", "codex:usage", "codex:null@docker:a"]);
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
    c.close();
    d.stop();
  });

  it("yields to the page after 8 ms of work, then goes on in the next task", async () => {
    let clock = 0;
    const batches: number[][] = [];
    const d = await daemon((s) => {
      for (let i = 1; i <= 40; i++) s.send(JSON.stringify(ev(i)));
    });
    // Every clock read costs 3 ms: two reads per parsed message, so a drain handles about two messages.
    const c = connect({ url: d.url, token: "t", wakeEvents: noWake, now: () => (clock += 3), onEvents: (es) => batches.push(es.map((e) => e.seq)) });
    await until(() => batches.flat().length === 40);
    expect(batches.length).toBeGreaterThan(5);
    expect(batches.flat()).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    c.close();
    d.stop();
  });

  it("the reconnect note carries the page's lag of the last 30 s and what arrived since open", async () => {
    let opens = 0;
    const d = await daemon((s) => {
      if (++opens === 1) (s.send(JSON.stringify(ev(1))), s.send(JSON.stringify(ev(2))), setTimeout(() => s.terminate(), 50));
    });
    const reported: [number, number][] = [];
    const c = connect({ url: d.url, token: "t", wakeEvents: noWake, onEvents: () => {}, stall: { message: (b, p) => reported.push([b, p]), lag30: () => ({ max: 1900, total: 4200 }) } });
    await until(() => d.received.some((m) => m.type === "ping" && m.note));
    const note = d.received.find((m) => m.type === "ping" && m.note)!.note!;
    expect(note).toContain("page: lag max 1.9s total 4.2s (30s), msgs 2 (");
    expect(note).toMatch(/parse \d+ms since open/);
    expect(reported).toHaveLength(2);
    expect(reported[0][0]).toBeGreaterThan(20);
    c.close();
    d.stop();
  });

  it("messages queued from a socket that closed are not applied, not even after the next socket opened", async () => {
    type Listener = (ev: { data?: string; type: string; code?: number }) => void;
    const made: FakeSocket[] = [];
    class FakeSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = 0;
      listeners = new Map<string, Listener[]>();
      constructor() {
        made.push(this);
      }
      addEventListener(t: string, l: Listener) {
        this.listeners.set(t, [...(this.listeners.get(t) ?? []), l]);
      }
      fire(type: string, ev: object = {}) {
        this.listeners.get(type)?.forEach((l) => l({ type, ...ev }));
      }
      send() {}
      close() {
        this.readyState = 3;
      }
    }
    vi.stubGlobal("WebSocket", FakeSocket);
    try {
      const applied: number[] = [];
      let opens = 0;
      const c = connect({ url: "ws://fake", token: "t", wakeEvents: noWake, onOpen: () => opens++, onEvents: (es) => applied.push(...es.map((e) => e.seq)) });
      const first = made[0]!;
      first.readyState = 1;
      first.fire("open");
      // A burst is queued, then the socket closes before the drain task runs.
      for (let i = 1; i <= 50; i++) first.fire("message", { data: JSON.stringify(ev(i)) });
      first.readyState = 3;
      first.fire("close", { code: 1006 });
      await until(() => made.length === 2);
      const second = made[1]!;
      second.readyState = 1;
      second.fire("open");
      second.fire("message", { data: HELLO });
      second.fire("message", { data: JSON.stringify(ev(51)) });
      await until(() => applied.length > 0);
      await sleep(50);
      // The first socket closed before its queue ran: it never announced (and its hello timer is gone).
      expect(opens).toBe(1);
      expect(applied).toEqual([51]);
      c.close();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("messages queued from a socket that a wake probe replaced are not applied, though it never reported down", async () => {
    type Listener = (ev: { data?: string; type: string }) => void;
    const made: FakeSocket[] = [];
    class FakeSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = 1;
      listeners = new Map<string, Listener[]>();
      constructor() {
        made.push(this);
      }
      addEventListener(t: string, l: Listener) {
        this.listeners.set(t, [...(this.listeners.get(t) ?? []), l]);
      }
      fire(type: string, ev: object = {}) {
        this.listeners.get(type)?.forEach((l) => l({ type, ...ev }));
      }
      send() {}
      close() {
        this.readyState = 3;
      }
    }
    // A MessageChannel the test runs by hand: the drain task waits until the probe has replaced the socket.
    const channels: { port1: { onmessage?: () => void; close: () => void; unref: () => void } }[] = [];
    class ManualChannel {
      port1 = { onmessage: undefined as (() => void) | undefined, close() {}, unref() {} };
      port2 = { postMessage() {} };
      constructor() {
        channels.push(this);
      }
    }
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("MessageChannel", ManualChannel);
    try {
      const applied: number[] = [];
      let wake!: (force?: boolean) => void;
      const c = connect({
        url: "ws://fake",
        token: "t",
        wakeEvents: (w) => ((wake = w), () => {}),
        probeTimeoutMs: 10,
        onEvents: (es) => applied.push(...es.map((e) => e.seq)),
      });
      const first = made[0]!;
      first.fire("open");
      for (let i = 1; i <= 5; i++) first.fire("message", { data: JSON.stringify(ev(i)) });
      // No reply to the ping: the probe abandons the first socket and dials a second one (no close event of the first).
      wake(true);
      await until(() => made.length === 2);
      channels[0]!.port1.onmessage!();
      expect(applied).toEqual([]);
      c.close();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
