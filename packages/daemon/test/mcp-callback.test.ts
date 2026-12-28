// @module-tag user-visible contract
// The callback page of an MCP sign-in (docs/spec.md "Config dialogs", "Security"): which addresses get it, which requests it accepts, what it shows.
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { ClientMessage, ServerMessage } from "@claude-ui/protocol";
import { createMcpCallbacks, redirectBase } from "../src/mcp-callback.ts";

const BASE = "https://box.example.com/mcp/callback";
let clock = 1_000_000;
const flows = createMcpCallbacks({ now: () => clock });
const http = createServer((req, res) => flows.serve(req, res));
await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
const { port } = http.address() as AddressInfo;
afterAll(() => void http.close());

type Got = { status: number; headers: Record<string, unknown>; body: string };
const get = (path: string, headers: Record<string, string> = {}, method = "GET") =>
  new Promise<Got>((resolve, reject) => {
    const req = httpRequest({ port, host: "127.0.0.1", path, method, headers }, (res) => {
      let body = "";
      res.on("data", (d) => (body += d));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });

const reply = (result: unknown): ServerMessage => ({ type: "reply", reqId: "r", result }) as ServerMessage;
const msg = (name: string, extra: object = {}) => ({ type: "mcp.authenticate", reqId: "r", cwd: "/p", name, ...extra }) as Extract<ClientMessage, { type: "mcp.authenticate" }>;

/** A flow that waits for `state`; `later` records what the Engine gets after the browser came back. */
async function waiting(state: string, o: { answer?: (m: ClientMessage) => ServerMessage; suffix?: string } = {}) {
  const redirectUri = BASE + (o.suffix ?? "");
  const run = vi.fn(async () => reply({ requiresUserAction: true, authUrl: `https://auth.example/a?state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}` }));
  const later = vi.fn(async (m: ClientMessage) => o.answer?.(m) ?? reply(m.type === "mcp.reconnect" ? { servers: [{ name: "ctx", status: "connected" }] } : {}));
  const r = (await flows.start(msg(`s-${state}`), BASE, "local", run, later)) as { result: { callback?: string } };
  return { id: r.result.callback!, run, later };
}

describe("the callback address", () => {
  it.each([
    ["https://box.example.com", "https://box.example.com/mcp/callback"],
    ["https://box.example.com:8443", "https://box.example.com:8443/mcp/callback"],
    ["http://127.0.0.1:4319", "http://127.0.0.1:4319/mcp/callback"],
    ["http://[::1]:4319", "http://[::1]:4319/mcp/callback"],
    ["http://192.0.2.7:4319", undefined],
    [undefined, undefined],
    ["null", undefined],
  ])("only an https origin, or http on this machine, gets one (%s)", (origin, base) => {
    expect(redirectBase(origin)).toBe(base);
  });
});

describe("the callback page", () => {
  it("takes a waiting state once: the Engine gets the stored address with the query, a second visit changes nothing", async () => {
    const f = await waiting("s1", { suffix: "/cb1" });
    const first = await get("/mcp/callback/cb1?code=abc&state=s1", { host: "evil.example", "x-forwarded-host": "evil.example", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" });
    expect(first.status).toBe(200);
    expect(first.body).toContain("Signed in. You can close this tab.");
    expect(f.later.mock.calls[0]![0]).toMatchObject({ type: "mcp.oauthCallback", cwd: "/p", name: "s-s1", callbackUrl: `${BASE}/cb1?code=abc&state=s1` });
    expect(f.later.mock.calls[1]![0]).toMatchObject({ type: "mcp.reconnect", name: "s-s1" });
    expect(flows.result(f.id)).toEqual({ state: "done" });
    expect((await get("/mcp/callback/cb1?code=abc&state=s1")).status).toBe(400);
    expect(f.later).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["an unknown state", "/mcp/callback?code=x&state=nope", {}, "GET", 400],
    ["no state", "/mcp/callback?code=x", {}, "GET", 400],
    ["two states", "/mcp/callback?code=x&state=S&state=S", {}, "GET", 400],
    ["code and error", "/mcp/callback?code=x&error=y&state=S", {}, "GET", 400],
    ["another path", "/mcp/callback/other?code=x&state=S", {}, "GET", 400],
    ["a POST", "/mcp/callback?code=x&state=S", {}, "POST", 405],
    ["a HEAD", "/mcp/callback?code=x&state=S", {}, "HEAD", 405],
    ["a script's request", "/mcp/callback?code=x&state=S", { "sec-fetch-mode": "no-cors" }, "GET", 400],
    ["a frame", "/mcp/callback?code=x&state=S", { "sec-fetch-dest": "iframe" }, "GET", 400],
  ] as const)("answers %s with an error and changes nothing", async (label, path, headers, method, status) => {
    const state = `k-${label.replaceAll(/\W/g, "")}`;
    const f = await waiting(state);
    const r = await get(path.replaceAll("=S", `=${state}`), headers, method);
    expect(r.status).toBe(status);
    expect(f.later).not.toHaveBeenCalled();
    expect(flows.result(f.id)).toEqual({ state: "waiting" });
    expect((await get(`/mcp/callback?code=x&state=${state}`)).status).toBe(200);
  });

  it("forgets a flow after five minutes", async () => {
    const f = await waiting("old");
    clock += 5 * 60_000 + 1;
    expect((await get("/mcp/callback?code=x&state=old")).body).toContain("not valid or has expired");
    expect(flows.result(f.id)).toEqual({ state: "expired" });
    expect(f.later).not.toHaveBeenCalled();
  });

  it("shows nothing of the query and forbids scripts, frames, referrer and storage", async () => {
    await waiting("x1");
    const r = await get(`/mcp/callback?error=${encodeURIComponent("<script>alert(1)</script>")}&state=x1`);
    expect(r.body).not.toContain("script");
    expect(r.body).not.toContain("x1");
    expect(r.headers).toMatchObject({ "cache-control": "no-store", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
  });

  it("ends a refused sign-in as denied, without a reconnect", async () => {
    const f = await waiting("d1", { answer: () => ({ type: "error", reqId: "", code: "mcp_failed", message: "OAuth error: access_denied" }) });
    expect((await get("/mcp/callback?error=access_denied&state=d1")).body).toContain("cancelled");
    expect(flows.result(f.id)).toEqual({ state: "denied" });
    expect(f.later).toHaveBeenCalledTimes(1);
  });

  it("never carries the code or the state in a failure", async () => {
    const f = await waiting("secretstate", { answer: () => ({ type: "error", reqId: "", code: "mcp_failed", message: "bad code c/d c%2Fd for secretstate\nmore" }) });
    await get("/mcp/callback?code=c%2Fd&state=secretstate");
    expect(flows.result(f.id)).toEqual({ state: "failed", error: "bad code *** *** for ***" });
  });

  it("is failed when the server still needs a sign-in after the reconnect", async () => {
    const f = await waiting("n1", { answer: (m) => reply(m.type === "mcp.reconnect" ? { servers: [{ name: "s-n1", status: "needs-auth", error: "no token" }] } : {}) });
    await get("/mcp/callback?code=x&state=n1");
    expect(flows.result(f.id)).toEqual({ state: "failed", error: "no token" });
  });

  it("ends an older waiting flow of the same server", async () => {
    const a = await waiting("dup");
    const run = async () => reply({ requiresUserAction: true, authUrl: `https://auth.example/a?state=dup2&redirect_uri=${encodeURIComponent(BASE)}` });
    await flows.start(msg("s-dup"), BASE, "local", run, a.later);
    expect(flows.result(a.id)).toEqual({ state: "expired" });
  });
});

describe("a sign-in with a pasted address", () => {
  const later = async () => reply({});
  const authUrl = (redirect: string, state = "&state=p1") => `https://auth.example/a?redirect_uri=${encodeURIComponent(redirect)}${state}`;

  it("never takes a redirect address from the browser", async () => {
    const run = vi.fn(async () => reply({ requiresUserAction: true }));
    await flows.start(msg("a", { redirectUri: "https://evil.example/mcp/callback" }), undefined, "local", run, later);
    expect(run).toHaveBeenCalledWith(msg("a"));
  });

  it("is what the user gets when the Engine's redirect is not ours", async () => {
    const answer = reply({ requiresUserAction: true, authUrl: authUrl("http://localhost:1/callback") });
    const run = vi.fn(async () => answer);
    expect(await flows.start(msg("b"), BASE, "local", run, later)).toBe(answer);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("starts again without the page when there is no state, and when the user asks to paste", async () => {
    const run = vi.fn(async () => reply({ requiresUserAction: true, authUrl: authUrl(BASE, "") }));
    await flows.start(msg("c"), BASE, "local", run, later);
    expect(run).toHaveBeenLastCalledWith(msg("c", { manual: true }));
    const paste = vi.fn(async () => reply({ requiresUserAction: true }));
    await flows.start(msg("d", { manual: true }), BASE, "local", paste, later);
    expect(paste).toHaveBeenCalledWith(msg("d", { manual: true }));
  });
});
