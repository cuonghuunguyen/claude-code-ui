// One WebSocket per tab, reconnected with backoff. Requests resolve on the reply with the same reqId; events go to onEvent.
// onOpen runs after every (re)connect, so the caller resubscribes there with its last seq and logEpoch.
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type ClientMessage, type CodexAccountResult, type Engine, type Event, type PlanUsage, type ServerMessage, type SessionsSearchResult } from "@claude-ui/protocol";
import { storedToken } from "./pairing.ts";
import { stallLog } from "./stall-log.ts";
import { browserWakeEvents, type WakeEvents } from "./wake.ts";

export type Request = ClientMessage extends infer M ? (M extends ClientMessage ? Omit<M, "reqId"> : never) : never;

type FsChanged = Extract<ServerMessage, { type: "fs.changed" }>;
type SearchResultMessage = Extract<ServerMessage, { type: "sessions.search.result" }>;
/** The server messages that stream before the reply of their request, tagged with its `reqId`. */
type StreamMessage = Extract<ServerMessage, { type: "sessions.search.result" | "project.clone.progress" }>;
export type CloneProgressMessage = Extract<ServerMessage, { type: "project.clone.progress" }>;
export type TerminalMessage = Extract<ServerMessage, { type: "terminal.output" | "terminal.exit" | "terminal.opened" }>;

/** "unauthorized": the daemon rejected this browser's token (or it has none); no redial until it is paired. */
/** A daemon `error` reply; `code` as the daemon sent it (e.g. unknown_session). */
export type RequestError = Error & { code?: string; size?: number };

export type ConnectionStatus = "connected" | "reconnecting" | "offline" | "unauthorized";

/** Failed attempts in a row after which the header shows offline; retries continue at the capped delay. */
const OFFLINE_AFTER = 5;

/** A socket open after the page was hidden at least this long is probed with a ping on wake: the OS may have dropped the connection without telling the page. */
const PROBE_AFTER_MS = 10_000;
const PROBE_TIMEOUT_MS = 1_000;
/** One drain task applies received messages for at most this long, then yields so the page can paint, take input and read its socket. */
const DRAIN_BUDGET_MS = 8;
/** How long after the socket opened to wait for `daemon_hello` before onOpen runs without it. */
const HELLO_WAIT_MS = 1_000;
export type DaemonHello = Extract<ServerMessage, { type: "daemon_hello" }> extends infer H ? Omit<H & object, "type"> : never;

export const backoffMs = (attempt: number) => Math.min(10_000, 500 * 2 ** attempt);

export function connect(opts: {
  url?: string;
  /** Pairing token; defaults to the one this browser stored (pairing.ts). */
  token?: string;
  onEvent?: (e: Event) => void;
  /** Consecutive events applied in one task: one call per drain, in arrival order (a non-event message in between ends the batch). Preferred over `onEvent` when both are given. */
  onEvents?: (events: Event[]) => void;
  /** Another tab (or this one) renamed, archived or deleted a session. */
  onSessionsChanged?: (m: Extract<ServerMessage, { type: "sessions.changed" }>) => void;
  /** Account plan usage, on connect and on each change; null = no plan limits. */
  onPlanUsage?: (u: PlanUsage | null) => void;
  /** Plan usage of one Claude account (`key`: `""` Default, `"cli"`, a token account id), on connect and on each change; the meter of a Project that overrides the account reads it (GH-900). */
  onAccountUsage?: (key: string, u: PlanUsage | null) => void;
  /** Plan usage of the login of an Engine other than Claude, on connect and on each change; null = none to show. */
  onEngineUsage?: (engine: Engine, u: PlanUsage | null, side?: string) => void;
  /** A config write (e.g. an MCP server added) in a project: an open config dialog of it refreshes. */
  onConfigChanged?: (m: Extract<ServerMessage, { type: "config.changed" }>) => void;
  /** A Scheduled task or one of its runs changed. */
  onScheduleChanged?: () => void;
  /** OpenCode read a changed provider set (login, logout): its model list is stale. */
  onProvidersChanged?: (engine: Engine) => void;
  /** The login of Codex changed, or a sign-in of it ended. */
  onCodexAccount?: (r: CodexAccountResult, side?: string) => void;
  /** Another client changed the app settings. */
  onSettingsChanged?: (m: Extract<ServerMessage, { type: "settings_changed" }>) => void;
  /** A newer claude-ui and the update under way (update.tsx). */
  onUpdate?: (m: Extract<ServerMessage, { type: "update_available" | "update_state" }>) => void;
  /** The daemon runs older code than is on disk (stale-toast.tsx). */
  onStale?: (note: string) => void;
  /** The daemon's machine slept during a run (GH-518). */
  onSlept?: (m: Extract<ServerMessage, { type: "daemon_slept" }>) => void;
  /** Assistant `ui_open`: open that place (the help slice wires it). */
  onAssistantOpen?: (m: Extract<ServerMessage, { type: "assistant.open" }>) => void;
  /** A connection is ready: the daemon's `daemon_hello`, or `undefined` when none came within HELLO_WAIT_MS (older daemon). Once per connection. */
  onOpen?: (hello: DaemonHello | undefined) => void;
  onStatus?: (s: ConnectionStatus) => void;
  /** Test seam: replaces the browser's visibilitychange / pageshow / online (wake.ts). Returns the unsubscribe. */
  wakeEvents?: WakeEvents;
  /** Test seams of the wake probe (docs/spec.md "Reconnect"). */
  probeAfterMs?: number;
  probeTimeoutMs?: number;
  /** Test seams of the batched apply: the clock of the 8 ms drain budget, and the stall log the counters go to. */
  now?: () => number;
  stall?: Pick<typeof stallLog, "message" | "lag30">;
}) {
  const url = opts.url ?? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
  const fsListeners = new Set<(m: FsChanged) => void>();
  const terminalListeners = new Set<(m: TerminalMessage) => void>();
  const streams = new Map<string, (m: StreamMessage) => void>();
  const pending = new Map<string, { resolve: (r: unknown) => void; reject: (e: Error) => void }>();
  let ws: WebSocket | undefined;
  let isOpen = false;
  let closed = false;
  let unauthorized = false;
  let hiddenAt: number | undefined;
  let probing = false;
  /** The current socket reported error or close; its readyState can lag behind (a browser fires error first). */
  let sockDown = false;
  /** A wake came while a dial was in flight: if that dial fails, redial at once instead of sitting out the backoff. */
  let wokeWhileDialing = false;
  let failures = 0;
  /** Why the last socket went down: logged in the console now, sent to the daemon log once the next socket opens. */
  let lastDrop: string | undefined;
  const stall = opts.stall ?? stallLog;
  const clock = opts.now ?? (() => performance.now());
  /** Received since this socket opened: the page's side of a drop, sent with the reconnect note. */
  let since = { msgs: 0, bytes: 0, parseMs: 0 };
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
  const noteDrop = (why: string) => {
    const lag = stall.lag30();
    lastDrop = `${new Date().toISOString()} ${why}; page: lag max ${seconds(lag.max)} total ${seconds(lag.total)} (30s), msgs ${since.msgs} (${(since.bytes / 2 ** 20).toFixed(1)}MB) parse ${Math.round(since.parseMs)}ms since open`;
    console.warn("claude-ui: socket down:", lastDrop);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Fires onOpen for the current socket (once); undefined when the socket is down. */
  let announce: ((hello?: DaemonHello) => void) | undefined;
  let helloTimer: ReturnType<typeof setTimeout> | undefined;
  let markOpen!: () => void;
  let ready = new Promise<void>((r) => (markOpen = r));

  const token = "token" in opts ? opts.token : storedToken();
  const protocols = token ? [WS_PROTOCOL, TOKEN_PROTOCOL_PREFIX + token] : [WS_PROTOCOL];

  // A rejected upgrade closes before open like a down daemon (the browser hides the HTTP status), so ask the daemon over HTTP.
  // Unreachable daemon = not an auth failure.
  const rejectsToken = () =>
    fetch(new URL("/auth", url.replace(/^ws/, "http")), { headers: token ? { authorization: `Bearer ${token}` } : {} }).then(
      (r) => r.status === 401,
      () => false,
    );

  /** The socket stops being current (down, or abandoned by a probe): reject what waits on it and make requests wait for the next one. */
  function markDown() {
    clearTimeout(helloTimer);
    announce = undefined;
    if (isOpen) ready = new Promise<void>((r) => (markOpen = r));
    isOpen = false;
    for (const p of pending.values()) p.reject(new Error("disconnected"));
    pending.clear();
  }

  /** Messages received and not yet applied. Each socket message is its own task, so applying them there renders the page once per event of a replay. */
  let queue: { sock: WebSocket; data: string }[] = [];
  let head = 0;
  let drainScheduled = false;
  // A MessageChannel task: setTimeout is clamped to 4 ms and later, requestAnimationFrame stops while the page is hidden.
  const channel = typeof MessageChannel === "undefined" ? undefined : new MessageChannel();
  const postDrain = () => (channel ? channel.port2.postMessage(0) : void setTimeout(drain, 0));
  if (channel) {
    channel.port1.onmessage = () => drain();
    (channel.port1 as unknown as { unref?: () => void }).unref?.();
  }
  function scheduleDrain() {
    if (drainScheduled) return;
    drainScheduled = true;
    postDrain();
  }
  const guard = (what: string, f: () => void) => {
    try {
      f();
    } catch (err) {
      console.error(`claude-ui: ${what} failed:`, err);
    }
  };

  /** Applies one message that is not an event. True when it settled a request (its continuation must run before later messages). */
  function dispatch(m: Exclude<ServerMessage, Event>): boolean {
    if (m.type === "daemon_hello") return announce?.({ daemonId: m.daemonId, logEpoch: m.logEpoch }), false;
    if (m.type === "fs.changed") return fsListeners.forEach((l) => l(m)), false;
    if (m.type === "terminal.output" || m.type === "terminal.exit" || m.type === "terminal.opened") return terminalListeners.forEach((l) => l(m)), false;
    if (m.type === "sessions.changed") return opts.onSessionsChanged?.(m), false;
    if (m.type === "plan_usage") return opts.onPlanUsage?.(m.usage), false;
    if (m.type === "account_usage") return opts.onAccountUsage?.(m.key, m.usage), false;
    if (m.type === "engine_usage") return opts.onEngineUsage?.(m.engine, m.usage), false;
    if (m.type === "side.engine_usage") return opts.onEngineUsage?.(m.engine, m.usage, m.side), false;
    if (m.type === "config.changed") return opts.onConfigChanged?.(m), false;
    if (m.type === "schedule.changed") return opts.onScheduleChanged?.(), false;
    if (m.type === "settings_changed") return opts.onSettingsChanged?.(m), false;
    if (m.type === "opencode.providersChanged") return opts.onProvidersChanged?.("opencode"), false;
    if (m.type === "codex.account") return opts.onCodexAccount?.({ account: m.account, login: m.login }), false;
    if (m.type === "side.codex.account") return opts.onCodexAccount?.({ account: m.account, login: m.login }, m.side), false;
    if (m.type === "update_available" || m.type === "update_state") return opts.onUpdate?.(m), false;
    if (m.type === "daemon_stale") return opts.onStale?.(m.note), false;
    if (m.type === "daemon_slept") return opts.onSlept?.(m), false;
    if (m.type === "assistant.open") return opts.onAssistantOpen?.(m), false;
    // For a Hub daemon only (docs/spec.md "Peer links"); a browser never attaches.
    if (m.type === "peer.request") return false;
    if (m.type === "sessions.search.result" || m.type === "project.clone.progress") return streams.get(m.reqId)?.(m), false;
    const p = m.reqId ? pending.get(m.reqId) : undefined;
    // A reply that arrives after its socket went down: markDown already rejected the request.
    if (!p) return sockDown || console.error("daemon error", m), false;
    pending.delete(m.reqId!);
    m.type === "reply" ? p.resolve(m.result) : p.reject(Object.assign(new Error(m.message), { code: m.code, size: m.size }));
    return true;
  }

  /** One task: parse and apply in arrival order until the queue is empty, the budget is spent or a request settled; then the next task goes on. */
  function drain() {
    drainScheduled = false;
    const start = clock();
    let events: Event[] = [];
    const flush = () => {
      if (!events.length) return;
      const batch = events;
      events = [];
      guard("event handler", () => (opts.onEvents ? opts.onEvents(batch) : batch.forEach((e) => opts.onEvent?.(e))));
    };
    while (head < queue.length) {
      const { sock, data } = queue[head++]!;
      // A socket that closed or was replaced: its resync is void, the next one resubscribes from the last applied seq.
      if (sock !== ws || sockDown) continue;
      const t0 = clock();
      let parsed: ServerMessage;
      try {
        parsed = JSON.parse(data);
      } catch (err) {
        console.error("claude-ui: bad message from the daemon:", err);
        continue;
      }
      const m = parsed;
      const t1 = clock();
      since.msgs++;
      // Characters, not bytes: counting bytes would double the work per message; the MB figures are approximate.
      const bytes = data.length;
      since.bytes += bytes;
      since.parseMs += t1 - t0;
      stall.message(bytes, t1 - t0);
      let settled = false;
      if (m.type === "event") events.push(m);
      else (flush(), guard("message handler", () => (settled = dispatch(m))));
      if (settled || clock() - start >= DRAIN_BUDGET_MS) break;
    }
    flush();
    if (head < queue.length) return scheduleDrain();
    queue = [];
    head = 0;
  }

  function dial() {
    if (closed || unauthorized) return;
    // One socket at a time: a timer, a wake and a close handler may all ask.
    if (ws && !sockDown && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;
    clearTimeout(timer);
    timer = undefined;
    const sock = new WebSocket(url, protocols);
    ws = sock;
    sockDown = false;
    // A socket that is no longer the current one (replaced after a wake) must not touch the state.
    const current = () => sock === ws;
    let openedAt = 0;
    sock.addEventListener("open", () => {
      if (!current()) return;
      isOpen = true;
      failures = 0;
      wokeWhileDialing = false;
      openedAt = Date.now();
      since = { msgs: 0, bytes: 0, parseMs: 0 };
      markOpen();
      if (lastDrop) {
        const note = typeof document === "undefined" ? lastDrop : `${lastDrop}; ${navigator.onLine ? "online" : "offline"}, ${document.visibilityState}`;
        lastDrop = undefined;
        request({ type: "ping", note }).catch(() => {});
      }
      opts.onStatus?.("connected");
      let announced = false;
      announce = (hello) => {
        if (announced || closed || !current()) return;
        announced = true;
        clearTimeout(helloTimer);
        opts.onOpen?.(hello);
      };
      helloTimer = setTimeout(() => announce?.(undefined), HELLO_WAIT_MS);
    });
    sock.addEventListener("message", (ev) => {
      if (!current()) return;
      queue.push({ sock, data: ev.data });
      scheduleDrain();
    });
    // Node's WebSocket fires only error on a rejected upgrade, a browser error then close: handle the first, once.
    let down = false;
    const onDown = async (ev: { type: string; code?: number }) => {
      if (down || !current()) return;
      down = true;
      sockDown = true;
      const wasOpen = isOpen;
      if (wasOpen && !closed) noteDrop(`${ev.type}${ev.code ? ` code ${ev.code}` : ""} after ${Math.round((Date.now() - openedAt) / 1000)}s open`);
      markDown();
      if (closed) return;
      if (!wasOpen && (await rejectsToken())) {
        if (!current()) return;
        unauthorized = true;
        return opts.onStatus?.("unauthorized");
      }
      // A wake may have dialed again while the probe above was in flight.
      if (closed || !current()) return;
      if (wokeWhileDialing) {
        wokeWhileDialing = false;
        failures = 0;
        opts.onStatus?.("reconnecting");
        return dial();
      }
      opts.onStatus?.(failures >= OFFLINE_AFTER ? "offline" : "reconnecting");
      timer = setTimeout(dial, backoffMs(failures++));
    };
    sock.addEventListener("error", onDown);
    sock.addEventListener("close", onDown);
  }
  dial();

  /** The phone woke, the tab came back or the network returned (wake.ts): do not sit out the backoff, and check an open socket that may be dead. */
  function wake(force = false) {
    if (closed || unauthorized) return;
    const hidFor = hiddenAt === undefined ? 0 : Date.now() - hiddenAt;
    hiddenAt = undefined;
    const sock = ws;
    if (!sock || sockDown || sock.readyState === WebSocket.CLOSED || sock.readyState === WebSocket.CLOSING) {
      failures = 0;
      wokeWhileDialing = false;
      return dial();
    }
    if (sock.readyState === WebSocket.CONNECTING) wokeWhileDialing = true;
    if (sock.readyState !== WebSocket.OPEN || probing || !(force || hidFor >= (opts.probeAfterMs ?? PROBE_AFTER_MS))) return;
    probing = true;
    request({ type: "ping" }, { timeoutMs: opts.probeTimeoutMs ?? PROBE_TIMEOUT_MS })
      .catch((e: Error) => {
        // Only silence is a zombie; "disconnected" is the normal down path already running.
        if (closed || sock !== ws || e.message !== "timed out") return;
        noteDrop(`no ping reply in ${opts.probeTimeoutMs ?? PROBE_TIMEOUT_MS}ms after hidden ${Math.round(hidFor / 1000)}s`);
        ws = undefined;
        sock.close();
        markDown();
        opts.onStatus?.("reconnecting");
        failures = 0;
        dial();
      })
      .finally(() => (probing = false));
  }
  const stopWakeEvents = (opts.wakeEvents ?? browserWakeEvents)((force) => wake(force), () => (hiddenAt = Date.now()));

  async function send<T>(msg: Request, reqId: string, expired = () => false, onSent?: () => void): Promise<T> {
    await ready;
    if (expired()) throw new Error("timed out");
    if (ws?.readyState !== WebSocket.OPEN) throw new Error("disconnected");
    ws.send(JSON.stringify({ ...msg, reqId }));
    onSent?.();
    return new Promise<T>((resolve, reject) => pending.set(reqId, { resolve: resolve as (r: unknown) => void, reject }));
  }

  let lastReqId = 0;
  /** Waits for a connection; rejects if it drops before the reply, or with "timed out" after `timeoutMs` (waiting for the connection included). `onSent`: called right after the request is written to the socket. */
  function request<T>(msg: Request, { timeoutMs, onSent }: { timeoutMs?: number; onSent?: () => void } = {}): Promise<T> {
    // A counter, not crypto.randomUUID(): that needs a secure context, and --lan serves plain http://<LAN IP>.
    const reqId = String(++lastReqId);
    if (!timeoutMs) return send<T>(msg, reqId, undefined, onSent);
    let t: ReturnType<typeof setTimeout>;
    let expired = false;
    const timeout = new Promise<never>((_, reject) => (t = setTimeout(() => (expired = true, pending.delete(reqId), reject(new Error("timed out"))), timeoutMs)));
    // A request that timed out waiting for the connection is not sent on reconnect.
    return Promise.race([send<T>(msg, reqId, () => expired, onSent), timeout]).finally(() => clearTimeout(t));
  }

  function stream<T, M extends StreamMessage = StreamMessage>(msg: Request, onMessage: (m: M) => void) {
    const reqId = String(++lastReqId);
    streams.set(reqId, onMessage as (m: StreamMessage) => void);
    return send<T>(msg, reqId).finally(() => streams.delete(reqId));
  }

  return {
    request,
    /** Checks the socket now: a silent one is dropped and redialed, a live one is left alone. */
    probe() {
      wake(true);
    },
    /** A request whose stream messages (those with its reqId: sessions.search.result, project.clone.progress) go to `onMessage` until the reply. No timeout: a clone runs as long as it needs. */
    stream,
    /** `stream` of a `sessions.search`. */
    search(msg: Extract<Request, { type: "sessions.search" }>, onResult: (m: SearchResultMessage) => void) {
      return stream<SessionsSearchResult, SearchResultMessage>(msg, onResult);
    },
    /** Listens for `fs.changed` of the files this connection watches (`fs.watch`); returns the unsubscribe. */
    onFsChanged(l: (m: FsChanged) => void) {
      fsListeners.add(l);
      return () => void fsListeners.delete(l);
    },
    /** Listens for output and exits of the terminals this connection attached; returns the unsubscribe. */
    onTerminal(l: (m: TerminalMessage) => void) {
      terminalListeners.add(l);
      return () => void terminalListeners.delete(l);
    },
    close() {
      closed = true;
      clearTimeout(timer);
      stopWakeEvents();
      channel?.port1.close();
      ws?.close();
    },
  };
}
