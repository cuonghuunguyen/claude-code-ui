// @module-tag user-visible
// MCP servers dialog requests (docs/spec.md "Config dialogs"): live or config query, redaction, CLI argv, config.changed.
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { Options, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ServerMessage } from "@claude-ui/protocol";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL } from "@claude-ui/protocol";
import { createDaemon } from "../src/server.ts";
import { fakeQuery } from "./fake-query.ts";

const webRoot = mkdtempSync(join(tmpdir(), "web-"));
const project = realpathSync(mkdtempSync(join(tmpdir(), "mcp-")));
// No session ever runs here: every query in it is a config query.
const quiet = realpathSync(mkdtempSync(join(tmpdir(), "mcp-quiet-")));
const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";

/** As `mcpServerStatus()` answers, with secrets in config and full tool entries. */
const statuses = [
  { name: "ctx", status: "connected", scope: "user", config: { type: "http", url: "https://u:SECRET@mcp.example/mcp?key=SECRET&team=SECRET#top", headers: { Authorization: "Bearer SECRET" } }, tools: [{ name: "search", description: "Search docs", annotations: { readOnly: true, openWorld: true } }, { name: "drop", annotations: { destructive: true } }] },
  { name: "broken", status: "failed", scope: "project", error: "Connection closed", config: { type: "stdio", command: "false", args: ["--token", "SECRET"], env: { API_KEY: "SECRET" } } },
  { name: "drive", status: "needs-auth", scope: "claudeai", config: { type: "claudeai-proxy", url: "https://claude.ai/x", id: "mcprs_1" } },
  { name: "spaced", status: "failed", scope: "user", config: { type: "http", url: "https://user:SECRET@exa mple.com/x?token=SECRET" } },
  { name: "spaceuser", status: "failed", scope: "user", config: { type: "http", url: "https://SECRET us:p@host/x?k=SECRET" } },
  { name: "spaceonly", status: "failed", scope: "user", config: { type: "http", url: "https://SECRET us@host/" } },
  { name: "encoded", status: "failed", scope: "user", config: { type: "http", url: "https://u%20x:p%40SECRET@host/" } },
  { name: "atpass", status: "failed", scope: "user", config: { type: "http", url: "https://u:SECRET@x@host/" } },
  { name: "colonpass", status: "failed", scope: "user", config: { type: "http", url: "https://u:SE:CRET@host/" } },
  { name: "quotepass", status: "failed", scope: "user", config: { type: "http", url: "https://u:SE'CRET@host/" } },
  { name: "nlpass", status: "failed", scope: "user", config: { type: "http", url: "https://u:SE\nCRET@host/" } },
  { name: "host", status: "connected", source: "sdk", config: { type: "sdk", name: "host" } },
  { name: "noconfig", status: "pending" },
];
type Call = { call: string; args: unknown[]; options: Options };
const mcpCalls: Call[] = [];
const started: Options[] = [];
const closedQueries: Options[] = [];
/** Set: the next toggles reject, as the CLI does when the server it just enabled cannot connect. */
let toggleError: string | undefined;
/** Set: the authorization server refuses claude-ui's redirect address. */
let refuseRedirect = false;
/** The `state` of the next sign-ins. */
let oauthState = "s";

function mcpQuery(args: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  const options = args.options ?? {};
  started.push(options);
  const q = fakeQuery(args);
  const rec = (call: string, answer: (...a: unknown[]) => unknown = () => undefined) =>
    async (...a: unknown[]) => (mcpCalls.push({ call, args: a, options }), answer(...a));
  const close = q.close;
  return Object.assign(q, {
    mcpServerStatus: rec("mcpServerStatus", () => structuredClone(statuses)),
    toggleMcpServer: rec("toggleMcpServer", () => {
      if (toggleError) throw new Error(toggleError);
    }),
    reconnectMcpServer: rec("reconnectMcpServer"),
    mcpAuthenticate: rec("mcpAuthenticate", (_n, redirectUri) => {
      if (redirectUri && refuseRedirect) throw new Error("redirect_uri not allowed");
      return { authUrl: `https://auth.example/authorize?state=${oauthState}${redirectUri ? `&redirect_uri=${encodeURIComponent(String(redirectUri))}` : ""}`, requiresUserAction: true, callbackExpected: true };
    }),
    mcpClearAuth: rec("mcpClearAuth"),
    mcpSubmitOAuthCallbackUrl: rec("mcpSubmitOAuthCallbackUrl", (_n, url) => {
      if (!String(url).includes("code=")) throw new Error("Invalid callback URL — no authorization code, or it belongs to a different sign-in attempt (state mismatch). The flow is still open; retry");
    }),
    close: () => (closedQueries.push(options), close()),
  });
}

const cliCalls: { args: string[]; cwd: string }[] = [];
const cliResult = { code: 0, stdout: "", stderr: "" };
const HOLD_MS = 300;
const http = createDaemon({
  webRoot,
  roots: [webRoot, project, quiet],
  query: mcpQuery as never,
  token,
  cli: async (args, cwd) => (cliCalls.push({ args, cwd }), { ...cliResult }),
  configHoldMs: HOLD_MS,
  hostnames: ["box.example.com"],
});
await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
const { port } = http.address() as AddressInfo;
afterAll(() => void http.close());

/** `remote`: a browser that reaches the daemon as `box.example.com` over this scheme. */
function client(remote?: "http" | "https") {
  const at = remote ? { origin: `${remote}://box.example.com`, headers: { host: "box.example.com" } } : { origin: `http://127.0.0.1:${port}` };
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], at);
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
  const waitFor = (pred: (m: ServerMessage) => boolean) =>
    new Promise<ServerMessage>((resolve) => {
      const t = setInterval(() => {
        const m = inbox.find(pred);
        if (m) clearInterval(t), resolve(m);
      }, 5);
    });
  const request = async (msg: object) => {
    const reqId = Math.random().toString(36);
    ws.send(JSON.stringify({ ...msg, reqId }));
    return (await waitFor((m) => (m.type === "reply" || m.type === "error") && m.reqId === reqId)) as { type: string; result?: unknown; code?: string; message?: string };
  };
  return new Promise<{ ws: WebSocket; request: typeof request; inbox: ServerMessage[] }>((resolve) => ws.once("open", () => resolve({ ws, request, inbox })));
}

const configQueries = () => started.filter((o) => o.cwd === quiet);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("mcp.*", () => {
  it("lists a live session's servers from its query, without sdk servers, servers without config, headers, env or tool descriptions", async () => {
    const c = await client();
    const { result } = (await c.request({ type: "session.create", cwd: project })) as unknown as { result: { session: { id: string } } };
    const id = result.session.id;
    await c.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    await c.request({ type: "session.prompt", sessionId: id, text: "hi" });
    const r = await c.request({ type: "mcp.list", cwd: project, sessionId: id });
    expect(mcpCalls.at(-1)).toMatchObject({ call: "mcpServerStatus", options: { sessionId: id } });
    expect(r.result).toEqual({
      servers: [
        // Query-string values and a password in the URL may be tokens too.
        { name: "ctx", status: "connected", scope: "user", config: { type: "http", url: "https://u:***@mcp.example/mcp?key=***&team=***#top" }, tools: [{ name: "search", readOnly: true }, { name: "drop", destructive: true }] },
        { name: "broken", status: "failed", scope: "project", error: "Connection closed", config: { type: "stdio", command: "false" } },
        { name: "drive", status: "needs-auth", scope: "claudeai", config: { type: "claudeai-proxy", url: "https://claude.ai/x" } },
        // Unparsable URL: no userinfo, no query.
        { name: "spaced", status: "failed", scope: "user", config: { type: "http", url: "https://exa mple.com/x" } },
        // Userinfo the URL parser rewrites (a space) is dropped whole; percent-encoded userinfo and odd passwords keep the masked shape.
        { name: "spaceuser", status: "failed", scope: "user", config: { type: "http", url: "https://host/x?k=***" } },
        { name: "spaceonly", status: "failed", scope: "user", config: { type: "http", url: "https://host/" } },
        { name: "encoded", status: "failed", scope: "user", config: { type: "http", url: "https://u%20x:***@host/" } },
        { name: "atpass", status: "failed", scope: "user", config: { type: "http", url: "https://u:***@host/" } },
        { name: "colonpass", status: "failed", scope: "user", config: { type: "http", url: "https://u:***@host/" } },
        { name: "quotepass", status: "failed", scope: "user", config: { type: "http", url: "https://u:***@host/" } },
        { name: "nlpass", status: "failed", scope: "user", config: { type: "http", url: "https://u:***@host/" } },
      ],
    });
    expect(JSON.stringify(r)).not.toContain("SECRET");
    c.ws.close();
  });

  it("without a live query starts one config query in the cwd, reuses it, and closes it after the hold", async () => {
    const c = await client();
    const before = configQueries().length;
    await c.request({ type: "mcp.list", cwd: quiet });
    await c.request({ type: "mcp.list", cwd: quiet, sessionId: "not-a-session" });
    expect(configQueries().length).toBe(before + 1);
    const q = configQueries().at(-1)!;
    expect(q).toMatchObject({ persistSession: false, settings: { disableAllHooks: true } });
    expect(closedQueries).not.toContain(q);
    await sleep(HOLD_MS + 100);
    expect(closedQueries).toContain(q);
    // The next request starts a new one.
    await c.request({ type: "mcp.list", cwd: quiet });
    expect(configQueries().length).toBe(before + 2);
    c.ws.close();
  });

  it("drops the held config query after a successful add or remove, so the next list sees the new config", async () => {
    const c = await client();
    await c.request({ type: "mcp.list", cwd: quiet });
    const before = configQueries().length;
    await c.request({ type: "mcp.add", cwd: quiet, name: "fresh", scope: "local", config: { transport: "http", url: "https://x.example/mcp", headers: [] } });
    const stale = configQueries().at(-1)!;
    expect(closedQueries).toContain(stale);
    await c.request({ type: "mcp.list", cwd: quiet });
    expect(configQueries().length).toBe(before + 1);
    await c.request({ type: "mcp.remove", cwd: quiet, name: "fresh", scope: "local" });
    await c.request({ type: "mcp.list", cwd: quiet });
    expect(configQueries().length).toBe(before + 2);
    c.ws.close();
  });

  it("an add or remove does not end an OAuth flow waiting on the held config query: its callback still reaches that query", async () => {
    const c = await client();
    await sleep(HOLD_MS + 100);
    const before = configQueries().length;
    await c.request({ type: "mcp.authenticate", cwd: quiet, name: "ctx" });
    const flow = configQueries().at(-1)!;
    expect(configQueries().length).toBe(before + 1);
    await c.request({ type: "mcp.add", cwd: quiet, name: "other", scope: "local", config: { transport: "http", url: "https://x.example/mcp", headers: [] } });
    expect(closedQueries).not.toContain(flow);
    // The next list reads the new config from a fresh query.
    await c.request({ type: "mcp.list", cwd: quiet });
    expect(configQueries().length).toBe(before + 2);
    await c.request({ type: "mcp.oauthCallback", cwd: quiet, name: "ctx", callbackUrl: "http://localhost:5555/callback?code=x&state=s" });
    expect(mcpCalls.at(-1)).toMatchObject({ call: "mcpSubmitOAuthCallbackUrl", options: flow });
    // The flow is over: its query closes.
    expect(closedQueries).toContain(flow);
    c.ws.close();
    await sleep(HOLD_MS + 100);
  });

  it("the waiting dialog's polls keep a detached OAuth flow alive past the hold: its callback still reaches that query", async () => {
    // Fake timers: the hold windows are advanced by hand, so machine load cannot stretch them.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
    const c = await client();
    await vi.advanceTimersByTimeAsync(HOLD_MS + 100);
    await c.request({ type: "mcp.authenticate", cwd: quiet, name: "ctx" });
    const flow = configQueries().at(-1)!;
    await c.request({ type: "mcp.add", cwd: quiet, name: "other2", scope: "local", config: { transport: "http", url: "https://x.example/mcp", headers: [] } });
    // Polls of the dialog go to the new held query for longer than one hold.
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(HOLD_MS / 2);
      await c.request({ type: "mcp.list", cwd: quiet });
    }
    expect(closedQueries).not.toContain(flow);
    await c.request({ type: "mcp.oauthCallback", cwd: quiet, name: "ctx", callbackUrl: "http://localhost:5555/callback?code=x&state=s" });
    expect(mcpCalls.at(-1)).toMatchObject({ call: "mcpSubmitOAuthCallbackUrl", options: flow });
    c.ws.close();
    await vi.advanceTimersByTimeAsync(HOLD_MS + 100);
    } finally {
      vi.useRealTimers();
    }
  });

  it("toggles and reconnects a server and replies the fresh list", async () => {
    const c = await client();
    const t = await c.request({ type: "mcp.toggle", cwd: project, name: "broken", enabled: false });
    expect(mcpCalls.at(-2)).toMatchObject({ call: "toggleMcpServer", args: ["broken", false] });
    expect(mcpCalls.at(-1)!.call).toBe("mcpServerStatus");
    expect((t.result as unknown as { servers: unknown[] }).servers).toHaveLength(statuses.length - 2);
    await c.request({ type: "mcp.reconnect", cwd: project, name: "broken" });
    expect(mcpCalls.at(-2)).toMatchObject({ call: "reconnectMcpServer", args: ["broken"] });
    // A toggle that rejects but was saved (the server cannot connect) replies the list; one that was not saved is an error.
    toggleError = "Connection closed";
    try {
      const saved = await c.request({ type: "mcp.toggle", cwd: project, name: "broken", enabled: true });
      expect((saved.result as unknown as { servers: { name: string; status: string }[] }).servers).toContainEqual(expect.objectContaining({ name: "broken", status: "failed" }));
      expect(await c.request({ type: "mcp.toggle", cwd: project, name: "ctx", enabled: false })).toMatchObject({ type: "error", message: "Connection closed" });
    } finally {
      toggleError = undefined;
    }
    c.ws.close();
  });

  it("authenticates: HTTP through the CLI, a claude.ai connector by its connectors page without asking the CLI", async () => {
    const c = await client();
    expect((await c.request({ type: "mcp.authenticate", cwd: project, name: "ctx" })).result).toEqual({ authUrl: "https://auth.example/authorize?state=s", requiresUserAction: true });
    expect(mcpCalls.at(-1)).toMatchObject({ call: "mcpAuthenticate", args: ["ctx"] });
    const n = mcpCalls.length;
    expect((await c.request({ type: "mcp.authenticate", cwd: project, name: "drive" })).result).toEqual({ authUrl: "https://claude.ai/customize/connectors", requiresUserAction: true });
    expect(mcpCalls.slice(n).map((x) => x.call)).not.toContain("mcpAuthenticate");
    expect(await c.request({ type: "mcp.authenticate", cwd: project, name: "broken" })).toMatchObject({ type: "error", message: 'Server type "stdio" does not support authentication' });
    expect(await c.request({ type: "mcp.authenticate", cwd: project, name: "nope" })).toMatchObject({ type: "error", message: 'Server "nope" not found' });
    // A connector the CLI leaves out of one status answer (reloading after a toggle) keeps the type of the last list.
    const drive = statuses.splice(2, 1)[0]!;
    try {
      expect((await c.request({ type: "mcp.authenticate", cwd: project, name: "drive" })).result).toEqual({ authUrl: "https://claude.ai/customize/connectors", requiresUserAction: true });
    } finally {
      statuses.splice(2, 0, drive);
    }
    c.ws.close();
  });

  it("submits a pasted callback URL and clears authentication of HTTP/SSE servers only", async () => {
    const c = await client();
    expect(await c.request({ type: "mcp.oauthCallback", cwd: project, name: "ctx", callbackUrl: "http://localhost:5555/callback?code=x&state=s" })).toMatchObject({ type: "reply" });
    expect(mcpCalls.at(-1)).toMatchObject({ call: "mcpSubmitOAuthCallbackUrl", args: ["ctx", "http://localhost:5555/callback?code=x&state=s"] });
    expect(await c.request({ type: "mcp.oauthCallback", cwd: project, name: "ctx", callbackUrl: "http://localhost:5555/callback" })).toMatchObject({ type: "error", message: expect.stringContaining("Invalid callback URL") });
    expect(await c.request({ type: "mcp.clearAuth", cwd: project, name: "ctx" })).toMatchObject({ type: "reply" });
    expect(mcpCalls.at(-1)).toMatchObject({ call: "mcpClearAuth", args: ["ctx"] });
    expect(await c.request({ type: "mcp.clearAuth", cwd: project, name: "drive" })).toMatchObject({ type: "error", message: "Cannot clear authentication for claudeai-proxy servers (uses session cookies)" });
    c.ws.close();
  });

  it("adds and removes servers with the CLI in the project cwd and tells every connection", async () => {
    const a = await client();
    const b = await client();
    const stdio = { transport: "stdio", command: "npx", args: ["-y", "pkg"], env: ["API_KEY=1", "B=2"] };
    expect(await a.request({ type: "mcp.add", cwd: project, name: "tools", scope: "local", config: stdio })).toMatchObject({ type: "reply", result: {} });
    expect(cliCalls.at(-1)).toEqual({ cwd: project, args: ["mcp", "add", "--scope", "local", "--transport", "stdio", "--env", "API_KEY=1", "--env", "B=2", "--", "tools", "npx", "-y", "pkg"] });
    await new Promise((r) => setTimeout(r, 20));
    expect(b.inbox).toContainEqual({ type: "config.changed", kind: "mcp", cwd: project });
    await a.request({ type: "mcp.add", cwd: project, name: "web", scope: "user", config: { transport: "http", url: "https://x.example/mcp", headers: ["Authorization: Bearer t"] } });
    expect(cliCalls.at(-1)!.args).toEqual(["mcp", "add", "--scope", "user", "--transport", "http", "--header", "Authorization: Bearer t", "--", "web", "https://x.example/mcp"]);
    await a.request({ type: "mcp.add", cwd: project, name: "old", scope: "project", config: { transport: "sse", url: "https://x.example/sse", headers: [] } });
    expect(cliCalls.at(-1)!.args).toEqual(["mcp", "add", "--scope", "project", "--transport", "sse", "--", "old", "https://x.example/sse"]);
    expect(await a.request({ type: "mcp.remove", cwd: project, name: "tools", scope: "local" })).toMatchObject({ type: "reply" });
    expect(cliCalls.at(-1)!.args).toEqual(["mcp", "remove", "--scope", "local", "--", "tools"]);
    a.ws.close();
    b.ws.close();
  });

  it("refuses a bad name, scope or config, a cwd outside the roots, and reports the CLI's error", async () => {
    const c = await client();
    const n = cliCalls.length;
    const http = { transport: "http", url: "https://x.example/mcp", headers: [] };
    expect(await c.request({ type: "mcp.add", cwd: project, name: "a b", scope: "local", config: http })).toMatchObject({ type: "error", code: "bad_request" });
    expect(await c.request({ type: "mcp.add", cwd: project, name: "ok", scope: "global", config: http })).toMatchObject({ type: "error", code: "bad_request" });
    expect(await c.request({ type: "mcp.add", cwd: project, name: "ok", scope: "local", config: { transport: "http", url: "", headers: [] } })).toMatchObject({ type: "error", code: "bad_request" });
    expect(await c.request({ type: "mcp.add", cwd: project, name: "ok", scope: "local", config: { transport: "stdio", command: "x", args: [], env: ["NOVALUE"] } })).toMatchObject({ type: "error", code: "bad_request" });
    expect(await c.request({ type: "mcp.remove", cwd: "/etc", name: "ok", scope: "local" })).toMatchObject({ type: "error", code: "cwd_not_allowed" });
    expect(await c.request({ type: "mcp.list", cwd: "/etc" })).toMatchObject({ type: "error", code: "cwd_not_allowed" });
    // Outside the roots the reply does not tell whether the path exists; inside them a deleted folder gets its own hint.
    expect(await c.request({ type: "mcp.list", cwd: "/etc/no-such-dir" })).toMatchObject({ type: "error", code: "cwd_not_allowed", message: "not a directory inside the allowlisted roots: /etc/no-such-dir" });
    expect(await c.request({ type: "mcp.list", cwd: join(project, "gone", "deeper") })).toMatchObject({ type: "error", code: "bad_cwd" });
    expect(cliCalls.length).toBe(n);
    Object.assign(cliResult, { code: 1, stderr: "MCP server ok already exists in local config\nmore" });
    expect(await c.request({ type: "mcp.add", cwd: project, name: "ok", scope: "local", config: http })).toMatchObject({ type: "error", message: "MCP server ok already exists in local config" });
    Object.assign(cliResult, { code: 0, stderr: "" });
    c.ws.close();
  });

  const CALLBACK = "https://box.example.com/mcp/callback";
  /** The sign-in page sends the browser to the callback page of the daemon. */
  // Not `fetch`: it sends `sec-fetch-mode: cors`, which the page refuses.
  const comeBack = (query: string) =>
    new Promise<string>((resolve) =>
      get(`http://127.0.0.1:${port}/mcp/callback?${query}`, (res) => {
        let body = "";
        res.on("data", (d) => (body += d));
        res.on("end", () => resolve(body));
      }),
    );
  const submitted = () => mcpCalls.filter((x) => x.call === "mcpSubmitOAuthCallbackUrl");

  it("a browser on another machine over HTTPS signs in without a pasted address", async () => {
    await sleep(HOLD_MS + 100);
    oauthState = "remote1";
    const c = await client("https");
    const r = (await c.request({ type: "mcp.authenticate", cwd: quiet, name: "ctx", redirectUri: "https://evil.example/mcp/callback" })).result as { callback: string; authUrl: string };
    const start = mcpCalls.at(-1)!;
    expect(start).toMatchObject({ call: "mcpAuthenticate", args: ["ctx", CALLBACK, { redirectUriOnly: true }] });
    // Longer than the hold, without any poll: a phone suspends the tab.
    await sleep(HOLD_MS * 2);
    expect(await comeBack("code=abc&state=remote1")).toContain("Signed in");
    expect(submitted().at(-1)).toMatchObject({ args: ["ctx", `${CALLBACK}?code=abc&state=remote1`], options: start.options });
    // The fake's list still says needs-auth for no server of this name.
    expect((await c.request({ type: "mcp.authResult", id: r.callback })).result).toEqual({ state: "done" });
    expect(closedQueries).toContain(start.options);
    c.ws.close();
  });

  it.each(["plain HTTP", "a client ID", "a refused address"])("keeps the pasted address for %s", async (why) => {
    oauthState = `paste-${why.length}`;
    const c = await client(why === "plain HTTP" ? "http" : "https");
    const config = statuses[0]!.config as { oauth?: object };
    if (why === "a client ID") config.oauth = { clientId: "abc" };
    refuseRedirect = why === "a refused address";
    try {
      const r = (await c.request({ type: "mcp.authenticate", cwd: project, name: "ctx" })).result;
      expect(r).toEqual({ authUrl: `https://auth.example/authorize?state=${oauthState}`, requiresUserAction: true });
      expect(mcpCalls.at(-1)).toMatchObject({ call: "mcpAuthenticate", args: ["ctx"] });
    } finally {
      delete config.oauth;
      refuseRedirect = false;
      c.ws.close();
    }
  });

  it("gives the callback to the process that started the sign-in, also when a session started since", { tags: ["regression"] }, async () => {
    oauthState = "before-session";
    const c = await client("https");
    await c.request({ type: "mcp.authenticate", cwd: project, name: "ctx" });
    const start = mcpCalls.at(-1)!;
    const { result } = (await c.request({ type: "session.create", cwd: project })) as unknown as { result: { session: { id: string } } };
    await c.request({ type: "session.prompt", sessionId: result.session.id, text: "hi" });
    await c.request({ type: "mcp.oauthCallback", cwd: project, sessionId: result.session.id, name: "ctx", callbackUrl: "http://localhost:5555/callback?code=x&state=before-session" });
    expect(submitted().at(-1)!.options).toBe(start.options);
    c.ws.close();
  });
});
