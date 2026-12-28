// The callback page of an MCP sign-in (docs/spec.md "Config dialogs", "Security"): the sign-in page returns to the Hub, which hands the address to the
// Engine that started the flow. The Engine stays the OAuth client. Flows live in memory; the query of a callback is never logged or kept.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:net";
import type { ClientMessage, McpAuthState, ServerMessage } from "@claude-ui/protocol";

export const CALLBACK_PATH = "/mcp/callback";
export const FLOW_MS = 5 * 60_000;
const RESULT_MS = 10 * 60_000;
const FINISH_MS = 90_000;
const MAX_FLOWS = 50;
const ERROR_MAX = 200;

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const allowed = (u: URL) => u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK.has(u.hostname));

/** Undefined = the sign-in page cannot return here. `origin`: the checked Origin of the WebSocket. */
export function redirectBase(origin: string | undefined): string | undefined {
  if (!origin || !URL.canParse(origin)) return undefined;
  const u = new URL(origin);
  return allowed(u) ? u.origin + CALLBACK_PATH : undefined;
}

/** A Side checks what its Hub sent: same scheme and host rule, the path exactly `CALLBACK_PATH`, no user info, query or hash. */
export function isRedirectBase(v: unknown): v is string {
  if (typeof v !== "string" || !URL.canParse(v)) return false;
  const u = new URL(v);
  return allowed(u) && u.href === v && v === u.origin + CALLBACK_PATH;
}

/** `redirect_uri` and `state` of an authUrl when the redirect is `base` or `base/<id>`; undefined = another redirect. */
export function ours(authUrl: string | undefined, base: string): { redirectUri: string; state?: string } | undefined {
  if (!authUrl || !URL.canParse(authUrl)) return undefined;
  const q = new URL(authUrl).searchParams;
  const redirectUri = q.get("redirect_uri");
  if (!redirectUri || !(redirectUri === base || (redirectUri.startsWith(`${base}/`) && /^[\w-]{1,64}$/.test(redirectUri.slice(base.length + 1))))) return undefined;
  const state = q.get("state");
  return { redirectUri, ...(state && { state }) };
}

/** A free port of 127.0.0.1 for an Engine's own callback listener. */
export const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

/** An Engine can listen on `port` of 127.0.0.1, or something does already (it then does not listen itself). */
export const loopbackPortUsable = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = createServer();
    s.once("error", (e: NodeJS.ErrnoException) => resolve(e.code === "EADDRINUSE"));
    s.listen({ port, host: "127.0.0.1", exclusive: true }, () => s.close(() => resolve(true)));
  });

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "cross-origin-opener-policy": "same-origin",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

const page = (title: string, text: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
  `<style>:root{color-scheme:light dark}body{margin:0;padding:15vh 24px;font:16px/1.5 system-ui,sans-serif;background:#fff;color:#1a1a1a;text-align:center}` +
  `main{max-width:28rem;margin:0 auto}h1{font-size:1.25rem}@media(prefers-color-scheme:dark){body{background:#131010;color:#ececec}}</style></head>` +
  `<body><main><h1>${title}</h1><p>${text}</p></main></body></html>`;

const PAGES = {
  done: page("Signed in", "Signed in. You can close this tab."),
  denied: page("Sign-in cancelled", "The sign-in was cancelled. You can close this tab and try again in claude-ui."),
  failed: page("Sign-in failed", "The sign-in failed. claude-ui shows the reason."),
  neutral: page("Link not valid", "This sign-in link is not valid or has expired. Start the sign-in again in claude-ui."),
};

type Authenticate = Extract<ClientMessage, { type: "mcp.authenticate" }>;
type Request = (m: ClientMessage) => Promise<ServerMessage>;
type Flow = { id: string; key: string; redirectUri: string; expires: number; finish(url: string, query: URLSearchParams): Promise<McpAuthState> };

/** The text of an Engine without the code and the state of the callback. */
function redacted(text: string, query: URLSearchParams, raw: string) {
  const values = ["code", "state"].flatMap((k) => [query.get(k), new RegExp(`(?:^|&)${k}=([^&]*)`).exec(raw)?.[1]]);
  let out = text;
  for (const v of values) if (v) out = out.replaceAll(v, "***");
  return out.split("\n")[0]!.slice(0, ERROR_MAX);
}

export function createMcpCallbacks(o: { now?: () => number; flowMs?: number } = {}) {
  const now = o.now ?? Date.now;
  const flowMs = o.flowMs ?? FLOW_MS;
  /** The waiting flows by their OAuth state. */
  const waiting = new Map<string, Flow>();
  /** By flow id, what `mcp.authResult` answers. */
  const results = new Map<string, McpAuthState & { until: number }>();

  const end = (id: string, state: McpAuthState) => results.set(id, { ...state, until: now() + RESULT_MS });
  function prune() {
    for (const [state, f] of waiting)
      if (now() > f.expires) {
        waiting.delete(state);
        end(f.id, { state: "expired" });
      }
    for (const [id, r] of results) if (now() > r.until) results.delete(id);
  }

  async function finishFlow(msg: Authenticate, later: Request, url: string, query: URLSearchParams): Promise<McpAuthState> {
    const { cwd, sessionId, engine, name } = msg;
    const at = { cwd, ...(sessionId !== undefined && { sessionId }), ...(engine !== undefined && { engine }), name, reqId: "" };
    const raw = url.slice(url.indexOf("?") + 1);
    const failed = (message?: string): McpAuthState => ({ state: "failed", ...(message && { error: redacted(message, query, raw) }) });
    const sent = await later({ type: "mcp.oauthCallback", ...at, callbackUrl: url });
    const error = query.get("error");
    // The address of a refusal only ends the Engine's flow.
    if (error !== null) return error === "access_denied" ? { state: "denied" } : failed(/^[a-z_]{1,64}$/.test(error) ? error : undefined);
    if (sent.type === "error") return failed(sent.message);
    const listed = await later({ type: "mcp.reconnect", ...at });
    if (listed.type === "error") return failed(listed.message);
    const row = (listed.type === "reply" ? (listed.result as { servers?: { name: string; status: string; error?: string }[] } | null)?.servers : undefined)?.find((s) => s.name === name);
    return row && (row.status === "needs-auth" || row.status === "failed") ? failed(row.error) : { state: "done" };
  }

  async function start(msg: Authenticate, base: string | undefined, side: string, run: Request, later: Request): Promise<ServerMessage> {
    const { redirectUri: _drop, ...clean } = msg;
    prune();
    const key = JSON.stringify([side, clean.engine ?? "", clean.cwd, clean.name]);
    for (const [state, f] of waiting)
      if (f.key === key) {
        waiting.delete(state);
        end(f.id, { state: "expired" });
      }
    if (!base || clean.manual) return run(clean);
    const r = await run({ ...clean, redirectUri: base });
    if (r.type !== "reply") return r;
    const result = r.result as { authUrl?: string };
    const hit = ours(result?.authUrl, base);
    if (!hit) return r;
    // Without a state (a pushed authorization request), or one that waits already, the page cannot tell the flows apart.
    if (!hit.state || waiting.has(hit.state)) return run({ ...clean, manual: true });
    if (waiting.size >= MAX_FLOWS) {
      const [state, oldest] = waiting.entries().next().value!;
      waiting.delete(state);
      end(oldest.id, { state: "expired" });
    }
    const id = randomBytes(16).toString("hex");
    waiting.set(hit.state, { id, key, redirectUri: hit.redirectUri, expires: now() + flowMs, finish: (url, query) => finishFlow(clean, later, url, query) });
    results.set(id, { state: "waiting", until: now() + flowMs + RESULT_MS });
    return { ...r, result: { ...result, callback: id } };
  }

  function result(id: unknown): McpAuthState {
    prune();
    const r = typeof id === "string" ? results.get(id) : undefined;
    if (!r) return { state: "expired" };
    const { until: _until, ...state } = r;
    return state;
  }

  /** The flow this request completes, taken out before anything is awaited. */
  function take(req: IncomingMessage): { flow: Flow; raw: string; query: URLSearchParams } | undefined {
    const mode = req.headers["sec-fetch-mode"];
    const dest = req.headers["sec-fetch-dest"];
    if ((mode && mode !== "navigate") || (dest && dest !== "document")) return undefined;
    const at = req.url ?? "";
    const cut = at.indexOf("?");
    if (cut < 0 || at.length > 8192) return undefined;
    const raw = at.slice(cut + 1);
    const query = new URLSearchParams(raw);
    const states = query.getAll("state");
    if (states.length !== 1 || query.getAll("code").length + query.getAll("error").length !== 1) return undefined;
    prune();
    const flow = waiting.get(states[0]!);
    if (!flow || at.slice(0, cut) !== new URL(flow.redirectUri).pathname) return undefined;
    waiting.delete(states[0]!);
    return { flow, raw, query };
  }

  /** `GET /mcp/callback[/<id>]`; the caller checks the Host. */
  function serve(req: IncomingMessage, res: ServerResponse) {
    // HEAD too: a link checker must not use up a flow.
    if (req.method !== "GET") return void res.writeHead(405, { allow: "GET" }).end();
    const hit = take(req);
    if (!hit) return void res.writeHead(400, HEADERS).end(PAGES.neutral);
    const { flow, raw, query } = hit;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<McpAuthState>((r) => (timer = setTimeout(() => r({ state: "failed" }), FINISH_MS)));
    void Promise.race([flow.finish(`${flow.redirectUri}?${raw}`, query), late])
      .catch((): McpAuthState => ({ state: "failed" }))
      .then((state) => {
        clearTimeout(timer);
        end(flow.id, state);
        res.writeHead(200, HEADERS).end(PAGES[state.state === "done" || state.state === "denied" ? state.state : "failed"]);
      });
  }

  return { start, result, serve };
}
