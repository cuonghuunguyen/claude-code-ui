// Reconnect burst harness (GH-760): a phone that reconnects over a slow link to a daemon with hundreds of sessions and live turns.
// Not part of `npm test` or the Cucumber suite (needs `npm run build` and takes minutes):
//   npx tsx packages/e2e/perf/reconnect-burst.ts [--sessions 300 --live 40 --tabs 8 --cpu 6 --kbps 1000 --reconnects 10 --quiet 0 --reload 0 --stream --port 4321 --label base --report-dir <dir> --ping-ms 15000]
// Starts its own daemon (temp XDG_CONFIG_HOME and CLAUDE_CONFIG_DIR, API key variables unset, fake query) behind a throttling TCP proxy,
// opens a 390x844 Chromium page with CPU throttling, cuts the socket `--reconnects` times and counts what each resync costs.
// Per reconnect: bytes down by message class, live generation rate, time until the shown tab caught up (shownMs) and until the link is idle (settledMs).
// `--stream`: the fake turns emit text deltas (streamed parts). `--quiet N`: after the live reconnects, wait until the turns ended and the page caught up, then N more reconnects (nothing changed).
// `--reload N`: after the quiet rows, N `page.reload()` rows (the socket is closed by the navigation, no proxy cut): WebSocket bytes down and up by class, HTTP bytes (CDP, info only),
//   cachedMs (navigation start until the shown tab's timeline is in the DOM while the connection status is not "connected"; -1 = never, e.g. code without a view cache), shownMs, settledMs.
//   Before each reload row the harness waits until the page link is idle (cap 300 s) plus 7 s, so the page drained its backlog and the view cache saves landed.
// `--web-root <dir>`: serve another web build (default: env CLAUDE_UI_WEB_ROOT, else packages/web/dist), e.g. packages/web-svelte/dist.
// `--metrics`: per row add `metrics` (page main thread, CDP Performance.getMetrics): JS heap, task and script ms per received event, long tasks (>50 ms, PerformanceObserver), ms from a received
//   event to the frame after it (paintMs p50/p95; includes queueing under CPU throttle), FCP (reload rows); after the turns ended: heap after a forced GC (`postStream` in the report).
// `--dom-tree` (with `--metrics`): after the turns ended, print the DOM elements holding >= 300 nodes as an indented tree (where the nodes are).
// Exit code 1 when the daemon logs a "no pong ... dropped" line; 2 when the page's last seq of a followed live session differs from the harness client's after the last reconnect (missed events).
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, connect as tcpConnect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import WebSocket from "ws";

const arg = (name: string, d: string) => process.argv[process.argv.indexOf(`--${name}`) + 1] && process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1]! : d;
const opt = {
  sessions: Number(arg("sessions", "300")),
  live: Number(arg("live", "40")),
  tabs: Number(arg("tabs", "8")),
  cpu: Number(arg("cpu", "6")),
  kbps: Number(arg("kbps", "1000")),
  reconnects: Number(arg("reconnects", "10")),
  port: Number(arg("port", "4321")),
  pingMs: Number(arg("ping-ms", "15000")),
  label: arg("label", "run"),
  reportDir: resolve(arg("report-dir", ".")),
  padKb: Number(arg("pad-kb", "100")),
  quiet: Number(arg("quiet", "0")),
  reload: Number(arg("reload", "0")),
  stream: process.argv.includes("--stream"),
  metrics: process.argv.includes("--metrics"),
  domTree: process.argv.includes("--dom-tree"),
  webRoot: resolve(arg("web-root", process.env.CLAUDE_UI_WEB_ROOT ?? "") || join(fileURLToPath(new URL("../../..", import.meta.url)), "packages/web/dist")),
};
const repo = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

// Isolated config before any daemon module reads the environment.
const run = mkdtempSync(join(tmpdir(), "claude-ui-perf-"));
process.env.XDG_CONFIG_HOME = join(run, "xdg");
process.env.CLAUDE_CONFIG_DIR = join(run, "claude");
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
mkdirSync(process.env.XDG_CONFIG_HOME, { recursive: true });
const root = join(run, "projects");

// Daemon log lines (the daemon runs in this process): drops, kept, closes.
const daemonLog: string[] = [];
for (const level of ["log", "warn"] as const) {
  const orig = console[level].bind(console);
  console[level] = (...a: unknown[]) => {
    const line = a.map(String).join(" ");
    if (/ ws: /.test(line)) daemonLog.push(line);
    orig(...a);
  };
}

const { createDaemon } = await import("../../daemon/src/server.ts");
const { createProjects } = await import("../../daemon/src/projects.ts");
const { loadToken } = await import("../../daemon/src/token.ts");

/** Page script (a string: see the reload init script): the elements with >= 300 nodes in their subtree, indented, with the node count. */
const DOM_TREE = `(() => {
  const size = new Map();
  const count = (n) => { let c = 1; for (const k of n.childNodes) c += count(k); size.set(n, c); return c; };
  count(document.documentElement);
  const label = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.dataset?.testid ? "[" + e.dataset.testid + "]" : "") + (e.hidden ? "[hidden]" : "") + (e.getAttribute?.("inert") !== null ? "[inert]" : "") + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\\s+/).slice(0, 3).join(".") : "");
  const out = [];
  const walk = (e, d) => { out.push("  ".repeat(d) + size.get(e) + " " + label(e) + " (" + e.children.length + " children)"); if (d < 40) for (const k of e.children) if (size.get(k) >= 300) walk(k, d + 1); };
  walk(document.documentElement, 0);
  const kinds = { element: 0, text: 0, blankText: 0, comment: 0, other: 0 };
  const tw = document.createTreeWalker(document, NodeFilter.SHOW_ALL);
  for (let n = tw.currentNode; n; n = tw.nextNode())
    n.nodeType === 1 ? kinds.element++ : n.nodeType === 8 ? kinds.comment++ : n.nodeType === 3 ? (n.data.trim() ? kinds.text++ : kinds.blankText++) : kinds.other++;
  out.push("by kind " + JSON.stringify(kinds));
  return out.join("\\n");
})()`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- sessions: transcripts of ~padKb each, in `projects` project folders so `session.list` has real work ---
const slug = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, "-");
const dirs = Array.from({ length: 10 }, (_, i) => join(root, `p${i}`));
dirs.forEach((d) => mkdirSync(d, { recursive: true }));
const realDirs = dirs.map((d) => resolve(d));
for (let n = 0; n < opt.sessions; n++) {
  const cwd = realDirs[n % realDirs.length]!;
  const dir = join(process.env.CLAUDE_CONFIG_DIR, "projects", slug(cwd));
  mkdirSync(dir, { recursive: true });
  const id = randomUUID();
  const base = { isSidechain: false, userType: "external", cwd, sessionId: id, version: "2.0.0" };
  const rows: object[] = [];
  let parent: string | null = null;
  const t0 = Date.now() - (n + 1) * 60_000;
  const pad = "lorem ipsum dolor sit amet ".repeat(Math.ceil((opt.padKb * 1024) / 20 / 27));
  for (let k = 0; k < 20; k++) {
    const uuid = randomUUID();
    const user = k % 2 === 0;
    rows.push({ ...base, parentUuid: parent, type: user ? "user" : "assistant", uuid, timestamp: new Date(t0 + k * 1000).toISOString(), message: user ? { role: "user", content: k === 0 ? `Session ${n}` : pad } : { id: `msg_${uuid}`, type: "message", role: "assistant", model: "claude-haiku-4-5", content: [{ type: "text", text: pad }] } });
    parent = uuid;
  }
  writeFileSync(join(dir, `${id}.jsonl`), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
}

// --- fake query: a long turn of text and tool calls, so live sessions keep producing events ---
function fakeQuery({ prompt }: { prompt: AsyncIterable<{ message: { content: unknown } }> }) {
  const q = (async function* () {
    for await (const _m of prompt) {
      yield { type: "system", subtype: "init", uuid: randomUUID(), session_id: "x" } as never;
      for (let i = 0; i < 600; i++) {
        const callId = `toolu_${randomUUID()}`;
        const msgId = `msg_${randomUUID()}`;
        if (opt.stream) {
          // SDK includePartialMessages shape: message_start, then text deltas of block 0; the adapter keeps the whole text so far in each streamed part.
          yield { type: "stream_event", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, event: { type: "message_start", message: { id: msgId } } } as never;
          for (let d = 0; d < 10; d++) {
            yield { type: "stream_event", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: `${d === 0 ? `step ${i}: ` : ""}${"working ".repeat(4)}` } } } as never;
            await sleep(8);
          }
        }
        yield { type: "assistant", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { id: msgId, content: [{ type: "text", text: `step ${i}: ${"working ".repeat(40)}` }, { type: "tool_use", id: callId, name: "Read", input: { file_path: `/tmp/f${i}.txt` } }] } } as never;
        yield { type: "user", uuid: randomUUID(), session_id: "x", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: callId, content: "line\n".repeat(30) }] } } as never;
        await sleep(100);
      }
      yield { type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, result: "done", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] } as never;
    }
  })();
  return Object.assign(q, {
    setModel: async () => {},
    setPermissionMode: async () => {},
    applyFlagSettings: async () => {},
    supportedModels: async () => [{ value: "default", resolvedModel: "claude-opus-5-5", displayName: "Default", description: "" }],
    supportedCommands: async () => [],
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => ({ session: {}, subscription_type: "team", rate_limits_available: false }),
    getContextUsage: async () => ({ totalTokens: 1, maxTokens: 1000, rawMaxTokens: 1000, percentage: 0, model: "x", categories: [] }),
    close: () => void q.return(undefined),
  });
}

const token = loadToken();
const projects = createProjects({ file: join(process.env.XDG_CONFIG_HOME, "claude-ui", "projects.json") });
realDirs.forEach((d) => projects.open(d));
const daemonPort = opt.port + 1;
const daemon = createDaemon({
  webRoot: opt.webRoot,
  token,
  roots: [root],
  query: fakeQuery as never,
  projects,
  pingMs: opt.pingMs,
  settingsFile: join(run, "sessions.json"),
  uploadDir: join(run, "uploads"),
  hostnames: ["127.0.0.1"],
} as never);
await new Promise<void>((r) => daemon.listen(daemonPort, "127.0.0.1", r));

// --- throttling TCP proxy: token bucket per direction, cut() destroys every connection ---
const proxy = (() => {
  const conns = new Set<Socket>();
  let kbps = 0; // 0 = unthrottled
  const stats = { down: 0, up: 0, queuedDown: 0, upgrades: 0 };
  /** Like a TCP window: the source is paused while this much is queued for the slow link, so the backlog stays in the daemon's send buffer (`bufferedAmount`). */
  const WINDOW = 128 * 1024;
  const pipe = (from: Socket, to: Socket, dir: "down" | "up") => {
    let free = Date.now();
    let queued = 0;
    const account = (n: number) => {
      queued += n;
      if (dir === "down") stats.queuedDown += n;
      if (queued > WINDOW) from.pause();
      else if (queued < WINDOW / 2) from.resume();
    };
    from.on("data", (chunk: Buffer) => {
      stats[dir] += chunk.length;
      if (!kbps) return void to.write(chunk);
      // bytes/ms = kbps / 8
      for (let o = 0; o < chunk.length; o += 1400) {
        const piece = chunk.subarray(o, o + 1400);
        free = Math.max(free, Date.now()) + piece.length / (kbps / 8);
        account(piece.length);
        setTimeout(() => (account(-piece.length), !to.destroyed && to.write(piece)), free - Date.now());
      }
    });
  };
  const server = createServer((client) => {
    stats.upgrades++;
    const up = tcpConnect(daemonPort, "127.0.0.1");
    conns.add(client).add(up);
    pipe(client, up, "up");
    pipe(up, client, "down");
    const end = (who: string) => (e?: Error) => {
      if (process.env.PERF_DEBUG && conns.has(client)) console.log(`proxy: ${who} ${e ? `error ${e.message}` : "closed"} at ${new Date().toISOString()}`);
      client.destroy();
      up.destroy();
      conns.delete(client);
      conns.delete(up);
    };
    client.on("close", end("client")).on("error", end("client"));
    up.on("close", end("daemon")).on("error", end("daemon"));
  });
  return {
    listen: () => new Promise<void>((r) => server.listen(opt.port, "127.0.0.1", r)),
    close: () => (conns.forEach((c) => c.destroy()), server.close()),
    cut: () => conns.forEach((c) => c.destroy()),
    setKbps: (k: number) => (kbps = k),
    stats,
  };
})();
await proxy.listen();

// --- live sessions through a harness client straight to the daemon ---
const liveIds: string[] = [];
/** Harness client: bytes it received (live generation rate), last seq per session and turn-ended count. */
const gen = { bytes: 0, msgs: 0 };
const daemonSeq = new Map<string, number>();
await (async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${daemonPort}/ws`, ["claude-ui", `token.${token}`], { origin: `http://127.0.0.1:${daemonPort}` });
  await new Promise((r, j) => (ws.once("open", r), ws.once("error", j)));
  const waiting = new Map<string, (m: { result?: { session?: { id: string } } }) => void>();
  ws.on("message", (d) => {
    gen.bytes += (d as Buffer).length;
    gen.msgs++;
    const m = JSON.parse(String(d));
    if (m.reqId) waiting.get(m.reqId)?.(m);
    else if (m.sessionId && typeof m.seq === "number") daemonSeq.set(m.sessionId, Math.max(daemonSeq.get(m.sessionId) ?? 0, m.seq));
  });
  const req = (msg: object) => new Promise<{ result?: { session?: { id: string } } }>((res) => ((msg as { reqId: string }).reqId, ws.send(JSON.stringify(msg)), waiting.set((msg as { reqId: string }).reqId, res)));
  for (let i = 0; i < opt.live; i++) {
    const created = await req({ type: "session.create", cwd: realDirs[i % realDirs.length], reqId: `c${i}` });
    const id = created.result?.session?.id;
    if (!id) throw new Error(`session.create failed: ${JSON.stringify(created)}`);
    liveIds.push(id);
    await req({ type: "session.subscribe", sessionId: id, sinceSeq: 0, reqId: `s${i}` });
    await req({ type: "session.prompt", sessionId: id, text: "go", reqId: `p${i}` });
  }
  // The harness client stays connected: its subscriptions keep the turns going.
})();
console.log(`harness: daemon on ${daemonPort}, proxy on ${opt.port}, ${opt.sessions} transcripts, ${liveIds.length} live`);

// --- browser ---
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
// --metrics: long tasks and event-to-frame latency inside the page (a string for the same reason as the reload init script below).
if (opt.metrics)
  await context.addInitScript(`(() => {
    const p = (window.__perf = { lt: [], paint: [] });
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) p.lt.push(e.duration); }).observe({ type: "longtask", buffered: true }); } catch {}
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(...a) {
        super(...a);
        this.addEventListener("message", (ev) => {
          const t = performance.now();
          if (typeof ev.data === "string" && ev.data.includes('"seq"')) requestAnimationFrame(() => setTimeout(() => p.paint.push(performance.now() - t), 0));
        });
      }
    };
  })();`);
const pageLines: string[] = [];
page.on("console", (m) => {
  const t = m.text();
  if (t.includes("claude-ui:")) pageLines.push(t);
});
// What the page socket carries, by class; the page's last seq per session (events and subscribe replies).
const cls: Record<string, { n: number; b: number }> = {};
const pageSeq = new Map<string, number>();
let listReplyAt = 0;
/** Sessions in the order their first event reached the page after the cut: the daemon's feed order (the shown tab should come first). */
const firstSeen: string[] = [];
const clsUp: Record<string, { n: number; b: number }> = {};
const addUp = (k: string, b: number) => ((clsUp[k] ??= { n: 0, b: 0 }).n++, (clsUp[k].b += b));
const add = (k: string, b: number) => ((cls[k] ??= { n: 0, b: 0 }).n++, (cls[k].b += b));
page.on("websocket", (w) => {
  const reqType = new Map<string, string>();
  const seen = new Map<string, number>();
  w.on("framesent", (f) => {
    try {
      const m = JSON.parse(String(f.payload));
      addUp(`up ${m.type}`, Buffer.byteLength(String(f.payload)));
      if (m.reqId) reqType.set(m.reqId, m.type + (m.type === "session.subscribe" ? `:${m.sessionId}${m.background ? ":bg" : ""}` : ""));
    } catch {
      addUp("up unparsed", Buffer.byteLength(String(f.payload)));
    }
  });
  w.on("framereceived", (f) => {
    const b = Buffer.byteLength(String(f.payload));
    let m: { reqId?: string; type?: string; sessionId?: string; seq?: number; result?: { seq?: number; snapshot?: unknown } };
    try {
      m = JSON.parse(String(f.payload));
    } catch {
      return add("unparsed", b);
    }
    if (m.reqId) {
      const t = reqType.get(m.reqId) ?? "?";
      if (t === "session.list") listReplyAt = Date.now();
      if (t.startsWith("session.subscribe")) {
        const [, id, bg] = t.split(":");
        const seq = m.result?.seq ?? 0;
        pageSeq.set(id!, Math.max(pageSeq.get(id!) ?? 0, seq));
        seen.set(id!, seq);
        return add(`reply session.subscribe${m.result?.snapshot ? " (snapshot)" : ""}${bg ? " bg" : ""}`, b);
      }
      return add(`reply ${t}`, b);
    }
    if (m.sessionId && typeof m.seq === "number") {
      if (!firstSeen.includes(m.sessionId)) firstSeen.push(m.sessionId);
      pageSeq.set(m.sessionId, Math.max(pageSeq.get(m.sessionId) ?? 0, m.seq));
      return add(m.seq <= (seen.get(m.sessionId) ?? 0) ? "event replay" : "event live", b);
    }
    add(`other ${m.type}`, b);
  });
});
await page.goto(`http://127.0.0.1:${opt.port}/#token=${token}`);
await page.waitForSelector('[data-testid="titlebar"]', { timeout: 60_000 });
for (const id of liveIds.slice(0, opt.tabs)) {
  await page.evaluate((h) => (location.hash = h), id);
  await sleep(400);
}
await sleep(3000);
const cdp = await context.newCDPSession(page);
// HTTP bytes (info only): encoded body bytes of every finished non-WebSocket request, from CDP.
const http = { bytes: 0, n: 0 };
cdp.on("Network.loadingFinished", (e: { encodedDataLength: number }) => ((http.bytes += e.encodedDataLength), http.n++));
await cdp.send("Network.enable");
await cdp.send("Performance.enable");
const sample = async () => {
  const m: Record<string, number> = {};
  for (const x of (await cdp.send("Performance.getMetrics")).metrics) m[x.name] = x.value;
  return m;
};
const pct = (a: number[], q: number) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))]! : -1);
const r1 = (n: number) => Math.round(n * 10) / 10;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: opt.cpu });
proxy.setKbps(opt.kbps);

// --- reconnects ---
const settled = async (since: number) => {
  const t0 = Date.now();
  let quiet = 0;
  while (Date.now() - t0 < 90_000) {
    await sleep(500);
    // The new socket is up and the slow link has had nothing queued for two checks in a row (live turns keep a trickle of events coming, so silence never comes).
    quiet = proxy.stats.upgrades > since && proxy.stats.queuedDown < 4096 ? quiet + 1 : 0;
    if (quiet >= 4) return Date.now() - t0;
  }
  return -1;
};
/** Waits until the page link carried less than 2 KB down in the last 3 s (cap 300 s); returns the wait in ms. */
const linkIdle = async () => {
  const t0 = Date.now();
  let last = proxy.stats.down;
  let still = 0;
  while (Date.now() - t0 < 300_000 && still < 6) {
    await sleep(500);
    still = proxy.stats.down - last < 2048 && proxy.stats.queuedDown < 4096 ? still + 1 : 0;
    if (!still) last = proxy.stats.down;
  }
  return Date.now() - t0;
};
/** Longer than the view cache's save debounce (2 s quiet, at most every 5 s per session) so no save is in flight when the page goes. */
const SAVE_SETTLE_MS = 7000;
/** What the page's view cache holds: views, characters, whether the shown session's cached lastSeq matches the daemon's. */
const cacheSummary = () =>
  page
    .evaluate(
      ([shown, target]) =>
        new Promise<string>((resolve) => {
          const r = indexedDB.open("claude-ui-cache");
          r.onerror = () => resolve("cache: open failed");
          r.onsuccess = () => {
            const db = r.result;
            if (!db.objectStoreNames.contains("viewMeta")) return (db.close(), resolve("cache: empty database"));
            const tx = db.transaction(["viewMeta", "viewData", "list"], "readonly");
            const metas = tx.objectStore("viewMeta").getAll();
            const data = tx.objectStore("viewData").get(shown as string);
            const list = tx.objectStore("list").get("list");
            tx.oncomplete = () => {
              const ms = metas.result as { chars: number }[];
              let seq = -1;
              try {
                seq = JSON.parse((data.result as { json: string } | undefined)?.json ?? "null")?.view?.lastSeq ?? -1;
              } catch {}
              db.close();
              resolve(`cache: ${ms.length} views ${(ms.reduce((a, m) => a + m.chars, 0) / 1e6).toFixed(1)} M chars, list ${list.result ? `v${(list.result as { version: unknown }).version}` : "none"}, shown lastSeq ${seq} of ${target}`);
            };
          };
        }),
      [shownId, shownId ? (daemonSeq.get(shownId) ?? 0) : 0] as const,
    )
    .catch((e: Error) => `cache: ${e.message}`);
type Row = { n: number; phase: "live" | "quiet" | "reload"; settledMs: number; shownMs: number; bytesDown: number; genKBps: number; classes: Record<string, { n: number; b: number }>; drops: number; kept: number; bytesUp?: number; wsDown?: number; httpBytes?: number; httpRequests?: number; cachedMs?: number; classesUp?: Record<string, { n: number; b: number }>; metrics?: Record<string, unknown> };
const rows: Row[] = [];
const shownId = liveIds[Math.min(opt.tabs, liveIds.length) - 1];
const MB = (n: number) => (n / 2 ** 20).toFixed(2);
async function reconnect(n: number, phase: Row["phase"]) {
  const up0 = proxy.stats.upgrades;
  const down0 = proxy.stats.down;
  const lines0 = daemonLog.length;
  for (const k of Object.keys(cls)) delete cls[k];
  for (const k of Object.keys(clsUp)) delete clsUp[k];
  const g0 = gen.bytes;
  const http0 = { ...http };
  const reload = phase === "reload";
  if (reload) pageSeq.clear();
  const m0 = opt.metrics ? await sample().catch(() => undefined) : undefined;
  if (opt.metrics && !reload) await page.evaluate(() => ((window as unknown as { __perf: { lt: number[]; paint: number[] } }).__perf.lt.length = 0, (window as unknown as { __perf: { lt: number[]; paint: number[] } }).__perf.paint.length = 0)).catch(() => {});
  const t0 = Date.now();
  const target = shownId ? (daemonSeq.get(shownId) ?? 0) : 0;
  listReplyAt = 0;
  firstSeen.length = 0;
  if (reload) await page.evaluate(() => delete (window as unknown as { __cachedMs?: number }).__cachedMs).catch(() => {});
  // PERF_CPU_PROFILE=<file>: a CPU profile of the first reload row (navigation until the shown tab caught up), for Chrome DevTools.
  const profile = reload && process.env.PERF_CPU_PROFILE && !rows.some((r) => r.phase === "reload");
  if (profile) await cdp.send("Profiler.enable").then(() => cdp.send("Profiler.setSamplingInterval", { interval: 200 })).then(() => cdp.send("Profiler.start"));
  if (reload) void page.reload({ waitUntil: "commit" }).catch(() => {});
  else proxy.cut();
  // shownMs: the list reply arrived and the shown tab holds every event the daemon had at the cut.
  let shownMs = -1;
  const shown = (async () => {
    while (Date.now() - t0 < 90_000) {
      if (listReplyAt && (!shownId || (pageSeq.get(shownId) ?? 0) >= target)) return (shownMs = Date.now() - t0);
      await sleep(100);
    }
  })();
  const settledMs = await settled(up0);
  await shown;
  if (profile) writeFileSync(process.env.PERF_CPU_PROFILE!, JSON.stringify((await cdp.send("Profiler.stop")).profile));
  const secs = (Date.now() - t0) / 1000;
  const fresh = daemonLog.slice(lines0);
  const cachedMs = reload ? await page.evaluate(() => (window as unknown as { __cachedMs?: number }).__cachedMs ?? -1).catch(() => -1) : undefined;
  if (reload) console.log(`  first paint: ${JSON.stringify(await page.evaluate(() => (window as unknown as { __diag?: object }).__diag).catch(() => undefined))}`);
  const sum = (c: Record<string, { b: number }>) => Object.values(c).reduce((a, v) => a + v.b, 0);
  const row: Row = { n, phase, settledMs, shownMs, bytesDown: proxy.stats.down - down0, genKBps: (gen.bytes - g0) / secs / 1024, classes: structuredClone(cls), drops: fresh.filter((l) => /no pong .*dropped/.test(l)).length, kept: fresh.filter((l) => /no pong .*kept/.test(l)).length };
  if (reload) Object.assign(row, { bytesUp: sum(clsUp), wsDown: sum(cls), httpBytes: http.bytes - http0.bytes, httpRequests: http.n - http0.n, cachedMs, classesUp: structuredClone(clsUp) });
  if (opt.metrics) {
    const m1 = await sample().catch(() => undefined);
    const pp = await page.evaluate(() => (window as unknown as { __perf?: { lt: number[]; paint: number[] } }).__perf).catch(() => undefined);
    const fcp = reload ? await page.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? -1).catch(() => -1) : undefined;
    const events = (cls["event live"]?.n ?? 0) + (cls["event replay"]?.n ?? 0);
    const lt = pp?.lt ?? [];
    row.metrics = {
      heapMB: m1 ? r1(m1.JSHeapUsedSize! / 2 ** 20) : -1,
      events,
      taskMsPerEvent: m0 && m1 && events ? r1(((m1.TaskDuration! - m0.TaskDuration!) * 1000) / events) : -1,
      scriptMsPerEvent: m0 && m1 && events ? r1(((m1.ScriptDuration! - m0.ScriptDuration!) * 1000) / events) : -1,
      taskMs: m0 && m1 ? Math.round((m1.TaskDuration! < m0.TaskDuration! ? m1.TaskDuration! : m1.TaskDuration! - m0.TaskDuration!) * 1000) : -1, // reload rows: counters restart with the new document
      longTasks: lt.length,
      longTaskTotalMs: Math.round(lt.reduce((a, v) => a + v, 0)),
      longTaskMaxMs: Math.round(Math.max(0, ...lt)),
      paintN: pp?.paint.length ?? 0,
      paintP50: r1(pct(pp?.paint ?? [], 0.5)),
      paintP95: r1(pct(pp?.paint ?? [], 0.95)),
      ...(reload ? { fcpMs: Math.round(fcp as number) } : {}),
    };
    console.log(`  metrics: ${JSON.stringify(row.metrics)}`);
  }
  rows.push(row);
  if (reload) console.log(`  reload: WebSocket ${MB(row.wsDown!)}MB down + ${MB(row.bytesUp!)}MB up, HTTP ${MB(row.httpBytes!)}MB (${row.httpRequests} requests, info only), cachedMs ${cachedMs! < 0 ? "-" : cachedMs}`);
  const sec = (ms: number) => (ms < 0 ? ">90s" : `${(ms / 1000).toFixed(1)}s`);
  console.log(`reconnect ${n} (${phase}): shown ${sec(shownMs)}, settled ${sec(settledMs)}, ${MB(row.bytesDown)}MB down, drops ${row.drops}, kept ${row.kept}`);
  const rank = shownId ? firstSeen.indexOf(shownId) : -1;
  console.log(`  feed order: shown tab is ${rank < 0 ? "not seen" : `#${rank + 1}`} of ${firstSeen.length} sessions with events`);
  console.log(`  live generation (harness client, all ${liveIds.length} live sessions): ${row.genKBps.toFixed(0)} KB/s; link ${opt.kbps / 8} KB/s`);
  for (const [k, v] of Object.entries(row.classes).sort((a, b) => b[1].b - a[1].b)) console.log(`  ${k.padEnd(40)} ${String(v.n).padStart(6)} msgs ${MB(v.b).padStart(7)} MB`);
  for (const [k, v] of Object.entries(row.classesUp ?? {}).sort((a, b) => b[1].b - a[1].b)) console.log(`  ${k.padEnd(40)} ${String(v.n).padStart(6)} msgs ${MB(v.b).padStart(7)} MB`);
}
for (let n = 1; n <= opt.reconnects; n++) await reconnect(n, "live");
if (opt.quiet > 0) {
  // Wait until the turns ended (the harness client receives nothing for 5 s) and the page caught up, then reconnect with nothing changed.
  let last = gen.bytes;
  let idle = 0;
  for (let t = 0; t < 600 && idle < 10; t++) {
    await sleep(500);
    idle = gen.bytes === last ? idle + 1 : 0;
    last = gen.bytes;
  }
  console.log(`harness: turns ${idle >= 10 ? "ended" : "still running"}, ${opt.quiet} quiet reconnects`);
  for (let n = 1; n <= opt.quiet; n++) await reconnect(opt.reconnects + n, "quiet");
}
let postStream: Record<string, number> | undefined;
if (opt.metrics) {
  // Turns ended: heap before and after a forced GC (what the page retains after the stream).
  let last = gen.bytes;
  let idle = 0;
  for (let t = 0; t < 600 && idle < 10; t++) {
    await sleep(500);
    idle = gen.bytes === last ? idle + 1 : 0;
    last = gen.bytes;
  }
  await linkIdle();
  const before = await sample();
  await cdp.send("HeapProfiler.collectGarbage");
  const after = await sample();
  postStream = { heapMB: r1(before.JSHeapUsedSize! / 2 ** 20), heapAfterGcMB: r1(after.JSHeapUsedSize! / 2 ** 20), domNodes: after.Nodes!, jsListeners: after.JSEventListeners! };
  console.log(`harness: post-stream ${JSON.stringify(postStream)}`);
  if (opt.domTree) console.log(`harness: DOM by subtree (nodes >= 300)\n${await page.evaluate(DOM_TREE)}`);
  if (process.env.PERF_DOM_DUMP)
    writeFileSync(process.env.PERF_DOM_DUMP, await page.evaluate(`[document.querySelector('[data-testid="session-item"]')?.closest("li")?.outerHTML, ...[...document.querySelectorAll('[role="log"] [data-index]')].slice(0, 6).map((e) => e.outerHTML)].join("\\n\\n=====\\n\\n")`));
}
if (opt.reload > 0) {
  // Reload rows need the turns ended too (a reload row measures what a reload costs, not live traffic).
  if (opt.quiet === 0) {
    let last = gen.bytes;
    let idle = 0;
    for (let t = 0; t < 600 && idle < 10; t++) {
      await sleep(500);
      idle = gen.bytes === last ? idle + 1 : 0;
      last = gen.bytes;
    }
    console.log(`harness: turns ${idle >= 10 ? "ended" : "still running"}, ${opt.reload} reloads`);
  } else console.log(`harness: ${opt.reload} reloads`);
  // First time the shown tab's timeline is in the DOM while the status is not "connected" (performance.now() is relative to the navigation start).
  // A string, not a function: tsx (esbuild keepNames) wraps named arrows in `__name(...)`, which does not exist in the page, so a serialized function throws.
  // A MutationObserver (microtask after each DOM change), not a rAF loop: the socket can open between a commit and the next frame; the question is what the DOM held.
  await context.addInitScript(`(() => {
    const d = (window.__diag = {});
    const mo = new MutationObserver(() => {
      const st = document.querySelector('[data-testid="connection-status"]')?.getAttribute("data-status");
      const tl = !!document.querySelector('[data-testid="user-message"]:not([data-pending]), [data-testid="assistant-text"]');
      if (st === "connected") d.connectedMs ??= Math.round(performance.now());
      if (tl && d.timelineMs === undefined) (d.timelineMs = Math.round(performance.now())), (d.statusAtTimeline = st ?? "none");
      if (window.__cachedMs === undefined && st !== "connected" && tl) window.__cachedMs = Math.round(performance.now());
      if (d.timelineMs !== undefined && d.connectedMs !== undefined) mo.disconnect();
    });
    mo.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-status"] });
  })();`);
  for (let n = 1; n <= opt.reload; n++) {
    // A "nothing changed" reload needs a settled page and cache: the page drained its backlog, and the debounced cache saves (2 s quiet, 5 s gap) landed.
    const idle = await linkIdle();
    await sleep(SAVE_SETTLE_MS);
    console.log(`harness: page idle after ${(idle / 1000).toFixed(1)}s (+${SAVE_SETTLE_MS / 1000}s for the cache saves); ${await cacheSummary()}`);
    await reconnect(opt.reconnects + opt.quiet + n, "reload");
  }
}

// Missed events: after the last reconnect the page's last seq of every followed live session equals the harness client's (turns must have ended).
await sleep(3000);
const missed = liveIds.filter((id) => pageSeq.has(id) && pageSeq.get(id) !== daemonSeq.get(id)).map((id) => ({ id, page: pageSeq.get(id), daemon: daemonSeq.get(id) }));
console.log(missed.length ? `MISSED EVENTS in ${missed.length} sessions: ${JSON.stringify(missed.slice(0, 5))}` : `no missed events (${[...pageSeq.keys()].filter((id) => liveIds.includes(id)).length} followed live sessions checked)`);

const drops = daemonLog.filter((l) => /no pong .*dropped/.test(l));
const report = { label: opt.label, opts: opt, postStream, rows, missed, drops: drops.length, daemonLines: daemonLog.filter((l) => /no pong|closed/.test(l)).slice(-60), pageLines: pageLines.slice(-60) };
mkdirSync(opt.reportDir, { recursive: true });
writeFileSync(join(opt.reportDir, `perf-${opt.label}.json`), JSON.stringify(report, null, 2));
console.log(`\n n | phase | shown s | settled s | MB down | gen KB/s | drops | kept\n${rows.map((r) => `${String(r.n).padStart(2)} | ${r.phase.padEnd(5)} | ${(r.shownMs / 1000).toFixed(1).padStart(7)} | ${(r.settledMs / 1000).toFixed(1).padStart(9)} | ${MB(r.bytesDown).padStart(7)} | ${r.genKBps.toFixed(0).padStart(8)} | ${String(r.drops).padStart(5)} | ${r.kept}`).join("\n")}\ntotal drops: ${drops.length}`);
if (rows.some((r) => r.phase === "reload")) console.log(`\nreload rows\n n | cachedMs | shown s | settled s | WS KB down | WS KB up | HTTP KB (info)\n${rows.filter((r) => r.phase === "reload").map((r) => `${String(r.n).padStart(2)} | ${(r.cachedMs! < 0 ? "-" : String(r.cachedMs)).padStart(8)} | ${(r.shownMs / 1000).toFixed(1).padStart(7)} | ${(r.settledMs / 1000).toFixed(1).padStart(9)} | ${(r.wsDown! / 1024).toFixed(1).padStart(10)} | ${(r.bytesUp! / 1024).toFixed(1).padStart(8)} | ${(r.httpBytes! / 1024).toFixed(1).padStart(8)}`).join("\n")}`);

await browser.close();
proxy.close();
daemon.close();
rmSync(run, { recursive: true, force: true });
process.exit(missed.length ? 2 : drops.length ? 1 : 0);
