// @module-tag user-visible
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import WebSocket from "ws";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL } from "@claude-ui/protocol";
import { createDaemon } from "../src/server.ts";
import { createSettings } from "../src/settings.ts";
import { createVoiceEngine } from "../src/voice-engine.ts";
import { fakeQuery } from "./fake-query.ts";

const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const root = realpathSync(mkdtempSync(join(tmpdir(), "voice-")));
writeFileSync(join(root, "index.html"), "<h1>app</h1>");
const cache = join(root, "cache");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const body: Record<string, string> = { "https://x/engine": "wasm bytes", "https://x/vi": "tampered", "https://x/en": "en model" };
const voice = createVoiceEngine({
  root: cache,
  fetch: (async (u: string) => (body[u] === undefined ? new Response("", { status: 404 }) : new Response(body[u]))) as never,
  parts: (lang) => [
    { file: "tinyasr.wasm", label: "the speech engine", url: "https://x/engine", sha256: sha("wasm bytes") },
    { file: `${lang}.tzf.gz`, label: `the ${lang} model`, url: `https://x/${lang}`, sha256: sha(`${lang} model`) },
  ],
});
const http = createDaemon({ webRoot: root, roots: [root], query: fakeQuery as never, token, appSettings: createSettings(), voice });
await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
const ws = new WebSocket(`${origin.replace("http", "ws")}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin });
await new Promise((r) => ws.once("open", r));
afterAll(() => (ws.close(), void http.close()));

let seq = 0;
const install = (lang: string) =>
  new Promise<{ type: string; result?: { base: string }; code?: string; message?: string }>((resolve) => {
    const reqId = `v${++seq}`;
    const on = (d: unknown) => {
      const m = JSON.parse(String(d));
      if (m.reqId === reqId) (ws.off("message", on), resolve(m));
    };
    ws.on("message", on);
    ws.send(JSON.stringify({ type: "voice.install", lang, reqId }));
  });

it("voice.install downloads the engine of the language, and the browser gets the files from the daemon", async () => {
  const { result } = await install("en");
  const wasm = await fetch(`${origin}${result!.base}tinyasr.wasm`);
  expect([wasm.status, wasm.headers.get("content-type"), await wasm.text()]).toEqual([200, "application/wasm", "wasm bytes"]);
  expect(await (await fetch(`${origin}${result!.base}en.tzf.gz`)).text()).toBe("en model");
  // Nothing but the engine files, and no other site's page.
  for (const path of ["other.txt", "..%2f..%2findex.html", "", "vi.tzf.gz"]) expect((await fetch(`${origin}${result!.base}${path}`)).status, path).toBe(404);
  expect((await fetch(`${origin}${result!.base}tinyasr.wasm`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
});

it("a model that does not match its checksum is refused, not kept and not served; the next try can succeed", async () => {
  const bad = await install("vi");
  expect(bad).toMatchObject({ type: "error", code: "voice_failed" });
  expect(bad.message).toContain("does not match its checksum");
  expect(readdirSync(cache, { recursive: true }).filter((f) => String(f).includes("vi.tzf"))).toEqual([]);
  body["https://x/vi"] = "vi model";
  const { result } = await install("vi");
  expect(await (await fetch(`${origin}${result!.base}vi.tzf.gz`)).text()).toBe("vi model");
});

it("an unknown language is a bad request", async () => {
  expect(await install("../x")).toMatchObject({ type: "error", code: "bad_request" });
});
